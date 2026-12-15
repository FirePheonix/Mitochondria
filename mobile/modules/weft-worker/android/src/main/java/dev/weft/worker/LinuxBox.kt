package dev.weft.worker

import android.content.Context
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * The phone's Linux box: an Ubuntu filesystem that jobs run inside through
 * proot (see docs/linux-box.md). This downloads it, has the worker verify and
 * unpack it, and removes it again.
 *
 * Downloading happens here (the platform's TLS, no extra Rust dependency);
 * checking the hash and unpacking happen in `libweftworker.so box install`.
 */
object LinuxBox {
  // Ubuntu Base 24.04.5 for arm64, from Ubuntu's own CDN. The hash is pinned
  // here: a changed file is refused, however it got changed.
  const val ROOTFS_URL = "https://cdimage.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.5-base-arm64.tar.gz"
  const val ROOTFS_SHA256 = "a91d5a93010193712d346d761372b7c9db6dfcf093893161c64ca107f05914f2"
  private const val MIN_FREE_BYTES = 600L * 1024 * 1024

  @Volatile private var phase = "idle" // idle | downloading | verifying | unpacking | removing | failed
  @Volatile private var bytesDone = 0L
  @Volatile private var bytesTotal = 0L
  @Volatile private var files = 0L
  @Volatile private var error: String? = null
  @Volatile private var cancelled = false
  @Volatile private var worker: Thread? = null

  private fun nativeDir(ctx: Context) = File(ctx.applicationInfo.nativeLibraryDir)
  fun proot(ctx: Context) = File(nativeDir(ctx), "libproot.so")
  fun loader(ctx: Context) = File(nativeDir(ctx), "libproot-loader.so")
  private fun boxDir(ctx: Context) = File(ctx.filesDir, "worker/box")
  private fun archive(ctx: Context) = File(ctx.filesDir, "worker/box-download.tar.gz")

  /** This build of the app carries proot. */
  fun supported(ctx: Context) = proot(ctx).exists() && loader(ctx).exists() && WeftWorkerService.binary(ctx).exists()

  fun installed(ctx: Context) = File(boxDir(ctx), "ready").exists()

  fun state(ctx: Context): Map<String, Any?> = mapOf(
    "supported" to supported(ctx),
    "installed" to installed(ctx),
    "phase" to phase,
    "bytesDone" to bytesDone.toDouble(),
    "bytesTotal" to bytesTotal.toDouble(),
    "files" to files.toDouble(),
    "error" to error,
  )

  /** Worker flags that switch the box backend on. */
  fun workerFlags(ctx: Context): List<String> =
    if (supported(ctx)) listOf("--proot", proot(ctx).path, "--proot-loader", loader(ctx).path) else emptyList()

  private fun busy() = worker?.isAlive == true

  fun install(ctx: Context) {
    if (busy()) return
    if (!supported(ctx)) return fail("This build of the app has no Linux box support.")
    val app = ctx.applicationContext
    cancelled = false
    error = null
    bytesDone = 0
    bytesTotal = 0
    files = 0
    worker = thread(name = "weft-box-install") {
      try {
        val dest = archive(app)
        dest.parentFile?.mkdirs()
        if (app.filesDir.usableSpace < MIN_FREE_BYTES) {
          throw IllegalStateException("Not enough free storage: the Linux box needs about 600 MB while installing.")
        }
        phase = "downloading"
        download(dest)
        if (cancelled) throw InterruptedException()
        phase = "verifying"
        runWorker(app, listOf("box", "install", "--archive", dest.path, "--sha256", ROOTFS_SHA256, "--dir", boxDir(app).path)) { line ->
          when {
            line.startsWith("verifying") -> phase = "verifying"
            line.startsWith("unpacking") -> { phase = "unpacking"; files = line.substringAfter(' ').trim().toLongOrNull() ?: files }
            line.startsWith("done") -> files = line.substringAfter(' ').trim().toLongOrNull() ?: files
          }
        }
        dest.delete()
        phase = "idle"
        // The worker offers the box backend only when it starts with one.
        WeftWorkerService.restartWorker()
      } catch (e: InterruptedException) {
        archive(app).delete()
        phase = "idle"
      } catch (e: Exception) {
        archive(app).delete()
        fail(e.message ?: e.toString())
      }
    }
  }

  fun cancel() {
    cancelled = true
    worker?.interrupt()
  }

  /** Delete the filesystem and everything installed into it. */
  fun remove(ctx: Context) {
    if (busy()) return
    val app = ctx.applicationContext
    error = null
    worker = thread(name = "weft-box-remove") {
      try {
        phase = "removing"
        // Restart first so the worker stops offering the box (and any job running
        // inside it, which would lose its files, ends with it).
        WeftWorkerService.restartWorker()
        runWorker(app, listOf("box", "remove", "--dir", boxDir(app).path)) {}
        phase = "idle"
        WeftWorkerService.restartWorker()
      } catch (e: Exception) {
        fail(e.message ?: e.toString())
      }
    }
  }

  /** Disk the box takes, in MB. Walks the whole tree: call it when asked, not on a timer. */
  fun sizeMb(ctx: Context): Int {
    var out = 0
    runWorker(ctx, listOf("box", "status", "--dir", boxDir(ctx).path, "--proot", proot(ctx).path)) { line ->
      if (line.startsWith("size_mb")) out = line.substringAfter(' ').trim().toIntOrNull() ?: 0
    }
    return out
  }

  private fun fail(message: String) {
    error = message
    phase = "failed"
    WeftWorkerService.log("linux box: $message")
  }

  private fun download(dest: File) {
    val part = File(dest.path + ".part")
    var url = URL(ROOTFS_URL)
    var conn: HttpURLConnection? = null
    for (hop in 0..4) {
      conn = (url.openConnection() as HttpURLConnection).apply {
        connectTimeout = 20_000
        readTimeout = 30_000
        instanceFollowRedirects = false
      }
      val code = conn.responseCode
      if (code in 300..399) {
        val next = conn.getHeaderField("Location") ?: throw IllegalStateException("redirect without a location")
        conn.disconnect()
        url = URL(url, next)
        // Never follow a redirect to plain http.
        if (url.protocol != "https") throw IllegalStateException("refusing a redirect to ${url.protocol}")
        continue
      }
      if (code != 200) throw IllegalStateException("The download failed (HTTP $code).")
      break
    }
    val c = conn ?: throw IllegalStateException("The download failed.")
    bytesTotal = c.contentLengthLong.coerceAtLeast(0)
    c.inputStream.use { input ->
      part.outputStream().use { out ->
        val buf = ByteArray(128 * 1024)
        while (true) {
          if (cancelled) throw InterruptedException()
          val n = input.read(buf)
          if (n < 0) break
          out.write(buf, 0, n)
          bytesDone += n
        }
      }
    }
    if (!part.renameTo(dest)) throw IllegalStateException("Couldn't save the download.")
  }

  /** Run `libweftworker.so <args>`, feeding each output line to [onLine]; throws on failure. */
  private fun runWorker(ctx: Context, args: List<String>, onLine: (String) -> Unit) {
    val exe = WeftWorkerService.binary(ctx)
    val pb = ProcessBuilder(listOf(exe.path) + args).redirectErrorStream(true)
    pb.environment()["HOME"] = ctx.filesDir.path
    val p = pb.start()
    var last = ""
    p.inputStream.bufferedReader().forEachLine { line ->
      if (line.isNotBlank()) last = line
      onLine(line)
    }
    val code = p.waitFor()
    if (code != 0) throw IllegalStateException(last.ifEmpty { "weft-worker exited with code $code" }.removePrefix("Error: "))
  }
}
