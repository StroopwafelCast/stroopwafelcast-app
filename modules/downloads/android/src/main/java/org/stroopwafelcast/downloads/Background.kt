package org.stroopwafelcast.downloads

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import kotlin.concurrent.thread
import kotlin.math.roundToInt

/**
 * Keeps the transfers going with the app in the background or closed, with a notification. On Android 14 and later a
 * user-initiated data transfer job: it may run for hours, waits for Wi-Fi for each transfer not allowed mobile data,
 * and is started again by the system after it lost the network or the phone restarted. Before that, WorkManager with a
 * foreground service. Either way one [TransferRunner] at a time.
 */
object Background {
  private const val JOB_ID = 51_701
  private const val WORK = "downloads"
  const val CHANNEL = "downloads"
  const val NOTIFICATION_ID = 51_701

  /** The network the job was last scheduled for: any (a transfer may use mobile data), or Wi-Fi only. */
  @Volatile private var scheduledAny: Boolean? = null

  /** Whether the active network is metered (mobile data). */
  fun onMetered(context: Context): Boolean {
    val manager = context.getSystemService(ConnectivityManager::class.java) ?: return false
    val caps = manager.getNetworkCapabilities(manager.activeNetwork ?: return false) ?: return false
    return !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
  }

  /**
   * Makes sure the transfers run: schedules the job (the app is in front: Android only accepts one then) unless one is
   * at work already for the right network: any when a transfer may use mobile data, else Wi-Fi only (one that may
   * was added or allowed: the job is scheduled anew, and carries on where it was).
   */
  fun schedule(context: Context) {
    val store = TransferStore.of(context)
    if (!store.hasWork()) return
    val metered = store.anyMetered()
    if (TransferRunner.running.get() && (metered == scheduledAny || !metered)) return
    scheduledAny = metered
    if (Build.VERSION.SDK_INT >= 34) {
      val scheduler = context.getSystemService(JobScheduler::class.java)
      val estimate = store.all().filter { it.status == "waiting" || it.status == "running" }
        .sumOf { if (it.total > 0) it.total - it.bytes else 1_000_000_000L }
      val job = JobInfo.Builder(JOB_ID, ComponentName(context, TransferJobService::class.java))
        .setUserInitiated(true)
        .setRequiredNetworkType(if (metered) JobInfo.NETWORK_TYPE_ANY else JobInfo.NETWORK_TYPE_UNMETERED)
        .setEstimatedNetworkBytes(estimate.coerceAtLeast(1), 0)
        .setPersisted(true)
        .build()
      scheduler.schedule(job) // replaces a job waiting with the same id (a running one is stopped first)
    } else {
      val request = OneTimeWorkRequestBuilder<TransferWorker>()
        .setConstraints(Constraints.Builder().setRequiredNetworkType(if (metered) NetworkType.CONNECTED else NetworkType.UNMETERED).build())
        .build()
      WorkManager.getInstance(context)
        .enqueueUniqueWork(WORK, if (TransferRunner.running.get()) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP, request)
    }
  }

  fun channel(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val manager = context.getSystemService(NotificationManager::class.java)
    if (manager.getNotificationChannel(CHANNEL) == null) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW))
    }
  }

  /** "Title", "45% · 2 of 5", with a bar; without a transfer, "Downloading". */
  fun notification(context: Context, t: Transfer?, place: Int = 0, count: Int = 0): Notification {
    channel(context)
    // A tap opens the app's Downloads tab (its link, which the app's router handles; the app is singleTask).
    val downloads = Intent(Intent.ACTION_VIEW, Uri.parse("stroopwafelcast://downloads")).setPackage(context.packageName)
    val open = PendingIntent.getActivity(context, 0, downloads, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val fraction = when {
      t == null -> null
      t.growing && t.duration > 0 -> (t.seconds / t.duration).coerceIn(0.0, 1.0)
      !t.growing && t.total > 0 -> (t.bytes.toDouble() / t.total).coerceIn(0.0, 1.0)
      else -> null
    }
    val text = listOfNotNull(
      when {
        t?.waiting == "server" -> "Waiting for the server"
        fraction != null -> "${(fraction * 100).roundToInt()}%"
        else -> null
      },
      if (count > 1) "$place of $count" else null,
    ).joinToString(" · ")
    return NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle(t?.title ?: "Downloading")
      .setContentText(text.ifEmpty { null })
      .setProgress(1000, ((fraction ?: 0.0) * 1000).roundToInt(), fraction == null)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setContentIntent(open)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .build()
  }
}

/** Android 14 and later: the user-initiated data transfer job. */
@RequiresApi(34)
class TransferJobService : JobService() {
  @Volatile private var runner: TransferRunner? = null
  private var lastShown = 0L

  override fun onStartJob(params: JobParameters): Boolean {
    if (TransferRunner.running.get()) return false // one runner at a time
    setNotification(params, Background.NOTIFICATION_ID, Background.notification(this, null), JOB_END_NOTIFICATION_POLICY_REMOVE)
    val r = TransferRunner(this) { t, place, count ->
      val now = System.currentTimeMillis()
      if (now - lastShown >= 1000) {
        lastShown = now
        setNotification(params, Background.NOTIFICATION_ID, Background.notification(this, t, place, count), JOB_END_NOTIFICATION_POLICY_REMOVE)
      }
    }
    runner = r
    thread(name = "downloads") {
      val done = r.run()
      // Stopped by the system: it starts the job again itself (onStopJob said so).
      if (!r.stopped) jobFinished(params, !done)
    }
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean {
    runner?.stop()
    return TransferStore.of(this).hasWork()
  }
}

/** Before Android 14: a worker in a foreground service. */
class TransferWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  @Volatile private var runner: TransferRunner? = null
  private var lastShown = 0L

  override fun doWork(): Result {
    if (TransferRunner.running.get()) return Result.success()
    setForegroundAsync(info(Background.notification(applicationContext, null))).get()
    val r = TransferRunner(applicationContext) { t, place, count ->
      val now = System.currentTimeMillis()
      if (now - lastShown >= 1000) {
        lastShown = now
        setForegroundAsync(info(Background.notification(applicationContext, t, place, count)))
      }
    }
    runner = r
    val done = r.run()
    return if (done || isStopped) Result.success() else Result.retry()
  }

  override fun onStopped() {
    runner?.stop()
  }

  private fun info(notification: Notification) =
    if (Build.VERSION.SDK_INT >= 29) {
      ForegroundInfo(Background.NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    } else ForegroundInfo(Background.NOTIFICATION_ID, notification)
}
