package dev.mito.worker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.json.JSONObject

/**
 * Shares this phone: runs the Mitochondria worker as a child process while the
 * person has sharing switched on, restarts it if it exits, keeps the CPU and
 * Wi-Fi awake, and tells the worker the battery level through a small file
 * (apps may not read /sys/class/power_supply themselves).
 *
 * The worker is a native executable packaged as libmitoworker.so, because
 * Android only lets apps execute files from their native library directory.
 */
class MitoWorkerService : Service() {
  companion object {
    private const val CHANNEL = "mito-sharing"
    private const val NOTIFICATION_ID = 7070
    private const val PREFS = "mito-worker"
    private val ANSI = Regex("\u001B\\[[0-9;]*[A-Za-z]")

    @Volatile var state: String = "stopped"
    @Volatile var lastError: String? = null
    @Volatile var startedAt: Long = 0
    @Volatile var restarts: Int = 0
    @Volatile private var current: Process? = null
    @Volatile private var intentionalRestart = false
    private val lines = ArrayDeque<String>()

    fun binary(ctx: Context) = File(ctx.applicationInfo.nativeLibraryDir, "libmitoworker.so")

    fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun isEnabled(ctx: Context) = prefs(ctx).getBoolean("enabled", false)

    /**
     * Switch sharing on, or change its settings while it is on: the running
     * worker picks those up from the settings file, so its jobs carry on.
     */
    fun start(ctx: Context, coordinator: String, token: String, name: String, minBattery: Double, onlyCharging: Boolean, shareMemMb: Double, remoteShare: Boolean) {
      val p = prefs(ctx)
      val otherNetwork = p.getString("coordinator", null) != coordinator || p.getString("token", null) != token || p.getString("name", null) != name
      writeSettings(ctx, minBattery, onlyCharging, shareMemMb, remoteShare)
      p.edit()
        .putBoolean("enabled", true)
        .putString("coordinator", coordinator)
        .putString("token", token)
        .putString("name", name)
        .putFloat("minBattery", minBattery.toFloat())
        .putBoolean("onlyCharging", onlyCharging)
        .putFloat("shareMemMb", shareMemMb.toFloat())
        .putBoolean("remoteShare", remoteShare)
        .apply()
      val intent = Intent(ctx, MitoWorkerService::class.java)
      if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(intent) else ctx.startService(intent)
      // Where it connects is fixed when it starts.
      if (otherNetwork) restartWorker()
    }

    private fun settingsFile(ctx: Context) = File(ctx.filesDir, "worker-settings.json")

    /** What the worker applies while it runs. No share_mem_mb: keep the limit it has. */
    private fun writeSettings(ctx: Context, minBattery: Double, onlyCharging: Boolean, shareMemMb: Double, remoteShare: Boolean) {
      val json = JSONObject()
        .put("min_battery", minBattery)
        .put("only_charging", onlyCharging)
        .put("remote_share", remoteShare)
      if (shareMemMb >= 0) json.put("share_mem_mb", shareMemMb.toLong())
      runCatching {
        val tmp = File(ctx.filesDir, "worker-settings.json.tmp")
        tmp.writeText(json.toString())
        if (!tmp.renameTo(settingsFile(ctx))) throw IOException("could not replace the settings file")
      }.onFailure { log("could not save the sharing settings: ${it.message}") }
    }

    fun stop(ctx: Context) {
      prefs(ctx).edit().putBoolean("enabled", false).apply()
      ctx.stopService(Intent(ctx, MitoWorkerService::class.java))
    }

    /** Stop sharing and forget which network this phone was lending to. */
    fun forget(ctx: Context) {
      stop(ctx)
      prefs(ctx).edit()
        .remove("coordinator")
        .remove("token")
        .remove("name")
        .apply()
    }

    /**
     * Relaunch the worker process so it starts with the current settings (for
     * instance once the Linux box is installed). The service stays up, so this
     * works while the app is in the background.
     */
    fun restartWorker() {
      // Not running (sharing is off): nothing to restart, and a stale flag
      // would hide the next real crash.
      val child = current ?: return
      intentionalRestart = true
      child.destroy()
    }

    fun status(): Map<String, Any?> = mapOf(
      "state" to state,
      "error" to lastError,
      "startedAt" to startedAt.toDouble(),
      "restarts" to restarts,
      "lastLine" to synchronized(lines) { lines.lastOrNull() },
    )

    fun logs(): List<String> = synchronized(lines) { lines.toList() }

    internal fun log(line: String) {
      val clean = line.replace(ANSI, "").trimEnd()
      if (clean.isEmpty()) return
      synchronized(lines) {
        lines.addLast(clean)
        while (lines.size > 400) lines.removeFirst()
      }
    }
  }

  private var process: Process? = null
  private var supervisor: Thread? = null
  @Volatile private var stopping = false
  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null
  private var batteryReceiver: BroadcastReceiver? = null
  private val batteryFile by lazy { File(filesDir, "battery.json") }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!isEnabled(this)) {
      stopSelf()
      return START_NOT_STICKY
    }
    goForeground("Starting…")
    if (supervisor == null) {
      stopping = false
      acquireLocks()
      watchBattery()
      supervisor = thread(name = "mito-worker-supervisor") { supervise() }
    }
    return START_STICKY
  }

  override fun onDestroy() {
    stopping = true
    process?.let { p ->
      p.destroy()
      thread(name = "mito-worker-kill") {
        val done = if (Build.VERSION.SDK_INT >= 26) p.waitFor(8, TimeUnit.SECONDS) else false
        if (!done) p.destroyForcibly()
      }
    }
    supervisor?.interrupt()
    supervisor = null
    batteryReceiver?.let { runCatching { unregisterReceiver(it) } }
    batteryReceiver = null
    wakeLock?.let { if (it.isHeld) it.release() }
    wifiLock?.let { if (it.isHeld) it.release() }
    state = "stopped"
    super.onDestroy()
  }

  private fun supervise() {
    var backoff = 2_000L
    while (!stopping) {
      val p = prefs(this)
      val exe = binary(this)
      if (!exe.exists()) {
        state = "failed"
        lastError = "This build of the app has no worker inside it."
        log(lastError!!)
        updateNotification("Can't share: the worker is missing")
        return
      }
      val dataDir = File(filesDir, "worker").apply { mkdirs() }
      val cmd = mutableListOf(
        exe.path,
        "--coordinator", p.getString("coordinator", "") ?: "",
        "--data-dir", dataDir.path,
        "--name", p.getString("name", Build.MODEL) ?: Build.MODEL,
        "--max-jobs", "2",
        "--min-battery", p.getFloat("minBattery", 30f).toString(),
        "--no-docker",
      )
      if (p.getBoolean("onlyCharging", false)) cmd += "--only-charging"
      // -1 passes nothing, so the worker keeps the limit it saved (one set from another device, say).
      val shareMem = p.getFloat("shareMemMb", -1f)
      if (shareMem > 0f) cmd += listOf("--share-mem", "${shareMem.toLong()}M") else if (shareMem == 0f) cmd += listOf("--share-mem", "0")
      if (!p.getBoolean("remoteShare", true)) cmd += "--no-remote-share"
      cmd += LinuxBox.workerFlags(this)

      state = "starting"
      val began = System.currentTimeMillis()
      try {
        val pb = ProcessBuilder(cmd).redirectErrorStream(true).directory(dataDir)
        val env = pb.environment()
        env["HOME"] = filesDir.path
        env["TMPDIR"] = cacheDir.path
        env["PATH"] = "/system/bin:/system/xbin:/vendor/bin"
        env["MITO_BATTERY_FILE"] = batteryFile.path
        env["MITO_SETTINGS_FILE"] = settingsFile(this).path
        // The token goes in the environment, not argv: argv is world-readable in /proc/<pid>/cmdline.
        env["MITO_TOKEN"] = p.getString("token", "") ?: ""
        env["RUST_LOG"] = "info"
        env["NO_COLOR"] = "1"
        val child = pb.start()
        process = child
        current = child
        startedAt = began
        state = "running"
        lastError = null
        updateNotification("Sharing this phone with your devices")
        child.inputStream.bufferedReader().forEachLine { log(it) }
        val code = child.waitFor()
        if (stopping) break
        if (intentionalRestart) {
          intentionalRestart = false
          lastError = null
          log("restarting the worker with new settings")
          backoff = 500L
        } else {
          lastError = "The worker stopped (exit code $code)."
          log(lastError!!)
        }
      } catch (e: InterruptedException) {
        break
      } catch (e: Exception) {
        if (stopping) break
        lastError = e.message ?: e.toString()
        log("could not start the worker: $lastError")
      } finally {
        process = null
        current = null
      }

      if (System.currentTimeMillis() - began > 60_000) backoff = 2_000L
      state = "restarting"
      restarts += 1
      updateNotification("Reconnecting…")
      try {
        Thread.sleep(backoff)
      } catch (e: InterruptedException) {
        break
      }
      backoff = (backoff * 2).coerceAtMost(60_000L)
    }
    state = "stopped"
  }

  private fun acquireLocks() {
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mito:worker").apply {
      setReferenceCounted(false)
      acquire()
    }
    val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    @Suppress("DEPRECATION")
    wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "mito:worker").apply {
      setReferenceCounted(false)
      acquire()
    }
  }

  private fun watchBattery() {
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) = writeBattery(intent)
    }
    batteryReceiver = receiver
    // ACTION_BATTERY_CHANGED is sticky: registering returns the current level.
    registerReceiver(receiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.let { writeBattery(it) }
  }

  private fun writeBattery(intent: Intent) {
    val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
    val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
    if (level < 0 || scale <= 0) return
    val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
    val plugged = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0)
    val charging = plugged != 0 || status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
    val percent = level * 100.0 / scale
    runCatching {
      val tmp = File(filesDir, "battery.json.tmp")
      tmp.writeText("{\"percent\": $percent, \"charging\": $charging}")
      tmp.renameTo(batteryFile)
    }
  }

  private fun goForeground(text: String) {
    val n = notification(text)
    if (Build.VERSION.SDK_INT >= 34) {
      startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
      startForeground(NOTIFICATION_ID, n)
    }
  }

  private fun updateNotification(text: String) {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    runCatching { nm.notify(NOTIFICATION_ID, notification(text)) }
  }

  private fun notification(text: String): Notification {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL, "Sharing this phone", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Shown while Mitochondria runs jobs from your other devices"
          setShowBadge(false)
        },
      )
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
    return builder
      .setContentTitle("Mitochondria")
      .setContentText(text)
      .setSmallIcon(applicationInfo.icon)
      .setOngoing(true)
      .setContentIntent(open)
      .build()
  }
}
