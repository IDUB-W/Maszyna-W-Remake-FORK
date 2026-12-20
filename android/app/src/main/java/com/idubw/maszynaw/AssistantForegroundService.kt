package com.idubw.maszynaw

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

class AssistantForegroundService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: run {
            stopSelf(startId)
            return START_NOT_STICKY
        }

        ensureChannels(this)

        when (action) {
            ACTION_SHOW_DOWNLOAD -> {
                val title = intent.getStringExtra(EXTRA_TITLE) ?: DEFAULT_DOWNLOAD_TITLE
                val text = intent.getStringExtra(EXTRA_TEXT) ?: DEFAULT_DOWNLOAD_TEXT
                val progress = intent.getIntExtra(EXTRA_PROGRESS, -1)
                promoteOrUpdate(buildDownloadNotification(this, title, text, progress))
            }

            ACTION_SHOW_GENERATING -> {
                val title = intent.getStringExtra(EXTRA_TITLE) ?: DEFAULT_GENERATING_TITLE
                val text = intent.getStringExtra(EXTRA_TEXT) ?: DEFAULT_GENERATING_TEXT
                promoteOrUpdate(buildGeneratingNotification(this, title, text))
            }

            else -> {
                stopSelf(startId)
                return START_NOT_STICKY
            }
        }

        if (stopRequested) {
            stopRequested = false
            isRunning = false
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            stopSelf(startId)
        }

        return START_NOT_STICKY
    }

    private fun promoteOrUpdate(notification: Notification) {
        if (!isRunning) {
            val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            } else {
                0
            }
            ServiceCompat.startForeground(this, NOTIFICATION_FOREGROUND_ID, notification, fgsType)
            isRunning = true
        } else {
            notifyIfPermitted(this, NOTIFICATION_FOREGROUND_ID, notification)
        }
    }

    override fun onDestroy() {
        isRunning = false
        stopRequested = false
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_STATUS_ID = "assistant_status"
        private const val CHANNEL_READY_ID = "assistant_reply_ready"

        private const val NOTIFICATION_FOREGROUND_ID = 1001
        private const val NOTIFICATION_READY_ID = 1002

        private const val ACTION_SHOW_DOWNLOAD = "com.idubw.maszynaw.action.SHOW_DOWNLOAD"
        private const val ACTION_SHOW_GENERATING = "com.idubw.maszynaw.action.SHOW_GENERATING"

        private const val EXTRA_TITLE = "extra_title"
        private const val EXTRA_TEXT = "extra_text"
        private const val EXTRA_PROGRESS = "extra_progress"

        private const val DEFAULT_DOWNLOAD_TITLE = "Pobieranie modelu asystenta"
        private const val DEFAULT_DOWNLOAD_TEXT = "Trwa pobieranie pliku modelu…"
        private const val DEFAULT_GENERATING_TITLE = "Asystent AI pracuje"
        private const val DEFAULT_GENERATING_TEXT = "Generowanie odpowiedzi w tle…"
        private const val DEFAULT_READY_TITLE = "Odpowiedź gotowa"
        private const val DEFAULT_READY_TEXT = "Dotknij, aby wrócić do czatu."

        @Volatile
        private var isRunning = false

        @Volatile
        private var stopRequested = false

        @Volatile
        private var isAppInForeground = false

        @JvmStatic
        fun setAppInForeground(context: Context, inForeground: Boolean) {
            isAppInForeground = inForeground
            if (inForeground) {
                NotificationManagerCompat.from(context.applicationContext)
                    .cancel(NOTIFICATION_READY_ID)
            }
        }

        fun showDownload(
            context: Context,
            title: String? = null,
            text: String? = null,
            progress: Int = -1
        ) {
            val appContext = context.applicationContext
            ensureChannels(appContext)
            val resolvedTitle = title?.takeIf { it.isNotBlank() } ?: DEFAULT_DOWNLOAD_TITLE
            val resolvedText = text?.takeIf { it.isNotBlank() } ?: DEFAULT_DOWNLOAD_TEXT

            if (isRunning && !stopRequested) {
                notifyIfPermitted(
                    appContext,
                    NOTIFICATION_FOREGROUND_ID,
                    buildDownloadNotification(appContext, resolvedTitle, resolvedText, progress)
                )
                return
            }

            stopRequested = false
            val intent = Intent(appContext, AssistantForegroundService::class.java).apply {
                action = ACTION_SHOW_DOWNLOAD
                putExtra(EXTRA_TITLE, resolvedTitle)
                putExtra(EXTRA_TEXT, resolvedText)
                putExtra(EXTRA_PROGRESS, progress)
            }
            startSafely(appContext, intent)
        }

        fun showGenerating(
            context: Context,
            title: String? = null,
            text: String? = null
        ) {
            val appContext = context.applicationContext
            ensureChannels(appContext)
            val resolvedTitle = title?.takeIf { it.isNotBlank() } ?: DEFAULT_GENERATING_TITLE
            val resolvedText = text?.takeIf { it.isNotBlank() } ?: DEFAULT_GENERATING_TEXT

            if (isRunning && !stopRequested) {
                notifyIfPermitted(
                    appContext,
                    NOTIFICATION_FOREGROUND_ID,
                    buildGeneratingNotification(appContext, resolvedTitle, resolvedText)
                )
                return
            }

            stopRequested = false
            val intent = Intent(appContext, AssistantForegroundService::class.java).apply {
                action = ACTION_SHOW_GENERATING
                putExtra(EXTRA_TITLE, resolvedTitle)
                putExtra(EXTRA_TEXT, resolvedText)
            }
            startSafely(appContext, intent)
        }

        fun finishWithReplyReady(
            context: Context,
            title: String? = null,
            text: String? = null,
            stopService: Boolean = true
        ) {
            val appContext = context.applicationContext
            ensureChannels(appContext)
            if (!isAppInForeground) {
                val resolvedTitle = title?.takeIf { it.isNotBlank() } ?: DEFAULT_READY_TITLE
                val resolvedText = text?.takeIf { it.isNotBlank() } ?: DEFAULT_READY_TEXT
                notifyIfPermitted(
                    appContext,
                    NOTIFICATION_READY_ID,
                    buildReadyNotification(appContext, resolvedTitle, resolvedText)
                )
            }
            if (stopService) {
                stop(appContext)
            }
        }

        fun stop(context: Context) {
            val appContext = context.applicationContext
            stopRequested = true
            if (isRunning) {
                appContext.stopService(Intent(appContext, AssistantForegroundService::class.java))
            }
        }

        private fun startSafely(context: Context, intent: Intent) {
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (error: IllegalStateException) {
                android.util.Log.e("AssistantFGS", "startForegroundService failed", error)
            }
        }

        private fun ensureChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                return
            }
            val manager = ContextCompat.getSystemService(context, NotificationManager::class.java)
                ?: return

            val statusChannel = NotificationChannel(
                CHANNEL_STATUS_ID,
                "Status asystenta AI",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Pobieranie modelu i generowanie odpowiedzi w tle"
                setShowBadge(false)
            }

            val readyChannel = NotificationChannel(
                CHANNEL_READY_ID,
                "Gotowa odpowiedź AI",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Powiadomienie o zakończeniu generowania odpowiedzi"
            }

            manager.createNotificationChannel(statusChannel)
            manager.createNotificationChannel(readyChannel)
        }

        private fun notifyIfPermitted(
            context: Context,
            notificationId: Int,
            notification: Notification
        ) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
            ) {
                NotificationManagerCompat.from(context).notify(notificationId, notification)
            }
        }

        private fun createOpenAppPendingIntent(context: Context): PendingIntent {
            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            return PendingIntent.getActivity(context, 0, openIntent, flags)
        }

        private fun buildDownloadNotification(
            context: Context,
            title: String,
            text: String,
            progress: Int
        ): Notification {
            val determinate = progress in 0..100
            return NotificationCompat.Builder(context, CHANNEL_STATUS_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(createOpenAppPendingIntent(context))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setProgress(if (determinate) 100 else 0, if (determinate) progress else 0, !determinate)
                .build()
        }

        private fun buildGeneratingNotification(
            context: Context,
            title: String,
            text: String
        ): Notification {
            return NotificationCompat.Builder(context, CHANNEL_STATUS_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(createOpenAppPendingIntent(context))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setProgress(0, 0, true)
                .build()
        }

        private fun buildReadyNotification(
            context: Context,
            title: String,
            text: String
        ): Notification {
            return NotificationCompat.Builder(context, CHANNEL_READY_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(createOpenAppPendingIntent(context))
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .build()
        }
    }
}