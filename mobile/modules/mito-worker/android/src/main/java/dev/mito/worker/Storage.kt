package dev.mito.worker

import android.content.Context
import android.system.Os
import android.system.OsConstants
import java.io.File

/**
 * What Mitochondria keeps on this phone, and clearing it. The folders, snapshots and
 * Linux box caches are measured and cleared by `libmitoworker.so clean`; the
 * app's own cache folder is handled here. Nothing is followed through a link.
 */
object Storage {
  private fun dataDir(ctx: Context) = File(ctx.filesDir, "worker")

  /** The running worker lists its jobs in `worker/running`; jobs use the cache folder as TMPDIR. */
  private fun jobsRunning(ctx: Context): Boolean =
    try {
      File(dataDir(ctx), "running").readLines().any { it.isNotBlank() && !it.startsWith("#") }
    } catch (e: Exception) {
      false
    }

  private fun isLink(f: File): Boolean =
    try {
      OsConstants.S_ISLNK(Os.lstat(f.path).st_mode)
    } catch (e: Exception) {
      false
    }

  private fun sizeOf(f: File): Long =
    if (isLink(f)) 0L else if (f.isFile) f.length() else (f.listFiles() ?: emptyArray()).sumOf { sizeOf(it) }

  private fun wipe(f: File) {
    if (!isLink(f) && f.isDirectory) f.listFiles()?.forEach { wipe(it) }
    f.delete()
  }

  /**
   * [kinds] empty means everything. "app-cache" is this app's cache folder;
   * every other name goes to the worker. With [dryRun] nothing is deleted.
   * Returns the worker's JSON line and the app cache numbers.
   */
  fun run(ctx: Context, kinds: List<String>, dryRun: Boolean): Map<String, Any?> {
    val workerKinds = kinds.filter { it != "app-cache" }
    var json = ""
    if (kinds.isEmpty() || workerKinds.isNotEmpty()) {
      val args = mutableListOf("clean", "--json", "--data-dir", dataDir(ctx).path, "--box-dir", File(dataDir(ctx), "box").path)
      if (dryRun) args += "--dry-run"
      if (workerKinds.isNotEmpty()) {
        args += "--what"
        args += workerKinds.joinToString(",")
      }
      LinuxBox.runWorker(ctx, args) { line -> if (line.startsWith("{")) json = line }
    }
    val inUse = jobsRunning(ctx)
    val before = (sizeOf(ctx.cacheDir) / (1024 * 1024)).toInt()
    val clear = !dryRun && !inUse && (kinds.isEmpty() || kinds.contains("app-cache"))
    if (clear) ctx.cacheDir.listFiles()?.forEach { wipe(it) }
    return mapOf(
      "json" to json,
      "appCacheMb" to (if (clear) 0 else before),
      "appCacheInUse" to inUse,
      "appCacheFreedMb" to (if (clear) before else 0),
    )
  }
}
