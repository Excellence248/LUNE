package app.lune.shell

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** The Lune site this app shows and checks for new messages. */
object Lune {
    const val HOST = "lune-testapp.vercel.app"
    const val BASE = "https://$HOST"

    // Notification channels: the phone's Settings → Notifications → Lune lists these, so people can tune each.
    const val CHANNEL_MESSAGES = "messages"
    const val CHANNEL_ACTIVITY = "activity"
    const val CHANNEL_CALLS = "calls"
    const val CHANNEL_CONNECTION = "connection"

    fun createChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannels(listOf(
            NotificationChannel(CHANNEL_MESSAGES, "Messages", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "New chat and group messages"
                setShowBadge(true)
            },
            NotificationChannel(CHANNEL_ACTIVITY, "Activity", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Likes, replies, follows and mentions"
                setShowBadge(true)
            },
            NotificationChannel(CHANNEL_CALLS, "Calls", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Incoming voice and video calls"
                setShowBadge(false)
            },
            NotificationChannel(CHANNEL_CONNECTION, "Connection", NotificationManager.IMPORTANCE_MIN).apply {
                description = "Keeps Lune connected so messages arrive instantly"
                setShowBadge(false)
            },
        ))
    }

    /**
     * The site's sign-in cookie, read on the main thread (the safe place for CookieManager). Null when
     * nobody is signed in on this phone.
     */
    fun sessionCookie(): String? {
        if (Looper.myLooper() == Looper.getMainLooper()) return CookieManager.getInstance().getCookie(BASE)?.takeIf { it.isNotBlank() }
        var cookie: String? = null
        val done = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post {
            cookie = try { CookieManager.getInstance().getCookie(BASE) } catch (_: Throwable) { null }
            done.countDown()
        }
        done.await(5, TimeUnit.SECONDS)
        return cookie?.takeIf { it.isNotBlank() }
    }

    /**
     * The number on the app icon. Huawei and Honor launchers have their own call for it; other launchers
     * show the count from the notifications themselves.
     */
    fun setBadge(context: Context, count: Int) {
        val extras = Bundle().apply {
            putString("package", context.packageName)
            putString("class", ComponentName(context, MainActivity::class.java).className)
            putInt("badgenumber", count.coerceAtLeast(0))
        }
        for (authority in listOf("com.huawei.android.launcher.settings", "com.hihonor.android.launcher.settings")) {
            try {
                context.contentResolver.call(Uri.parse("content://$authority/badge/"), "change_badge", null, extras)
            } catch (_: Throwable) {
                // Not this phone's launcher.
            }
        }
    }
}
