package dev.mito.worker

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MitoWorkerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("Mitochondria: the app is not ready yet")

  override fun definition() = ModuleDefinition {
    Name("MitoWorker")

    /** The worker binary is inside this build of the app. */
    Function("isSupported") { MitoWorkerService.binary(context).exists() }

    /** Sharing is switched on (it resumes after the app or phone restarts). */
    Function("isEnabled") { MitoWorkerService.isEnabled(context) }

    Function("deviceName") { Build.MODEL ?: "Android phone" }

    Function("start") { coordinator: String, token: String, name: String, minBattery: Double, onlyCharging: Boolean, shareMemMb: Double, remoteShare: Boolean ->
      MitoWorkerService.start(context, coordinator, token, name, minBattery, onlyCharging, shareMemMb, remoteShare)
    }

    Function("stop") { MitoWorkerService.stop(context) }

    /** Sign-out: stop the worker and clear the stored coordinator and token. */
    Function("forget") { MitoWorkerService.forget(context) }

    Function("status") { MitoWorkerService.status() }

    Function("logs") { MitoWorkerService.logs() }

    // ----- the Linux box ---------------------------------------------------
    Function("boxState") { LinuxBox.state(context) }
    Function("boxInstall") { LinuxBox.install(context) }
    Function("boxCancel") { LinuxBox.cancel() }
    Function("boxRemove") { LinuxBox.remove(context) }
    AsyncFunction("boxSizeMb") { LinuxBox.sizeMb(context) }

    // ----- storage ---------------------------------------------------------
    /** What could be cleared, without deleting anything. */
    AsyncFunction("cleanPreview") { Storage.run(context, emptyList(), true) }
    /** Clear these kinds (workspaces, snapshots, box-packages, box-tmp, app-cache). */
    AsyncFunction("clean") { kinds: List<String> -> Storage.run(context, kinds, false) }

    Function("notificationsAllowed") {
      Build.VERSION.SDK_INT < 33 ||
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    }

    Function("requestNotifications") {
      if (Build.VERSION.SDK_INT >= 33) {
        appContext.currentActivity?.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7070)
      }
    }

    /** Android won't pause the app to save battery. */
    Function("batteryUnrestricted") {
      val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    Function("requestBatteryUnrestricted") {
      val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
  }
}
