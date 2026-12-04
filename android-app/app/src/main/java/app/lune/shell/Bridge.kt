package app.lune.shell

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface

/**
 * `window.LuneAndroid` for the site (see src/lib/androidApp.ts): the phone's notification switch and its
 * battery setting. It only answers while the app is showing the Lune site, never another page.
 */
class Bridge(private val activity: MainActivity) {

    @JavascriptInterface
    fun version(): String = BuildConfig.VERSION_NAME

    @JavascriptInterface
    fun notificationsEnabled(): Boolean {
        if (!activity.onLune) return false
        val allowed = Build.VERSION.SDK_INT < 33 || activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        return allowed && activity.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
    }

    /** Shows Android's "Allow notifications?" question, or the app's notification settings if it was turned down before. */
    @JavascriptInterface
    fun requestNotifications() {
        if (!activity.onLune) return
        activity.runOnUiThread {
            val needsAsking = Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            val prefs = activity.getSharedPreferences("app", android.content.Context.MODE_PRIVATE)
            val canAsk = !prefs.getBoolean("asked-notifications", false) || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
            if (needsAsking && canAsk) {
                prefs.edit().putBoolean("asked-notifications", true).apply()
                activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), MainActivity.NOTIFY_REQUEST)
            } else {
                openNotificationSettingsNow()
            }
        }
    }

    @JavascriptInterface
    fun openNotificationSettings() {
        if (!activity.onLune) return
        activity.runOnUiThread { openNotificationSettingsNow() }
    }

    private fun openNotificationSettingsNow() {
        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        try { activity.startActivity(intent) } catch (_: ActivityNotFoundException) {
            activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}")))
        }
    }

    /** True while Android may pause Lune in the background (then messages can arrive late). */
    @JavascriptInterface
    fun batteryRestricted(): Boolean {
        if (!activity.onLune) return false
        return !activity.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(activity.packageName)
    }

    @SuppressLint("BatteryLife") // Lune is sideloaded, and an instant chat app is what this is for.
    @JavascriptInterface
    fun openBatterySettings() {
        if (!activity.onLune) return
        activity.runOnUiThread {
            try {
                activity.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${activity.packageName}")))
            } catch (_: ActivityNotFoundException) {
                try { activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (_: ActivityNotFoundException) {}
            }
        }
    }
}
