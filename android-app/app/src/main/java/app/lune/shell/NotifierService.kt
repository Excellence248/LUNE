package app.lune.shell

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant

/**
 * Lune's own notifier, for phones without Google services (Huawei): while you're signed in it asks the
 * site every 15 seconds what's new (GET /api/app/inbox) and shows it — a pop-up per chat, a ringing
 * notification for calls — and sets the number on the app icon. Android only lets it keep running as a
 * "foreground service", which shows a small silent "Lune is connected" notification. It stops by itself
 * when you sign out.
 */
class NotifierService : Service() {

    companion object {
        /** True while Lune is on screen: then the site shows new messages itself, so no pop-ups. */
        @Volatile var appVisible = false
        @Volatile private var running = false
        private const val FOREGROUND_ID = 1
        private const val CALL_ID = 2
        private const val MESSAGE_ID = 3
        // The last few lines of each conversation's pop-up, so a second message adds to it.
        private val lines = HashMap<String, ArrayDeque<String>>()

        /** Starts the notifier if someone is signed in (safe to call often). */
        fun start(context: Context) {
            if (running || Lune.sessionCookie() == null) return
            try {
                context.startForegroundService(Intent(context, NotifierService::class.java))
            } catch (_: Exception) {
                // Android refuses to start it from the background on some versions; the app starts it when opened.
            }
        }

        /** The member opened Lune: clear message pop-ups (they're reading them now). */
        fun clearMessages(context: Context) {
            synchronized(lines) {
                val manager = context.getSystemService(NotificationManager::class.java)
                for (tag in lines.keys) manager.cancel(tag, MESSAGE_ID)
                lines.clear()
            }
        }
    }

    @Volatile private var active = false
    private var worker: Thread? = null
    private val prefs by lazy { getSharedPreferences("notifier", MODE_PRIVATE) }
    private val manager by lazy { getSystemService(NotificationManager::class.java) }
    private val shown = LinkedHashSet<String>()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        Lune.createChannels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val connection = Notification.Builder(this, Lune.CHANNEL_CONNECTION)
            .setSmallIcon(R.drawable.ic_stat_lune)
            .setContentTitle("Lune is connected")
            .setContentText("New messages and calls arrive instantly")
            .setContentIntent(openApp("/messages", 0))
            .setOngoing(true)
            .setShowWhen(false)
            .build()
        if (Build.VERSION.SDK_INT >= 34) startForeground(FOREGROUND_ID, connection, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
        else startForeground(FOREGROUND_ID, connection)
        if (!active) {
            active = true
            running = true
            worker = Thread({ loop() }, "lune-notifier").apply { isDaemon = true; start() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        active = false
        running = false
        worker?.interrupt()
        super.onDestroy()
    }

    private fun loop() {
        while (active) {
            val signedIn = try { pollOnce() } catch (_: InterruptedException) { return } catch (_: Throwable) { true }
            if (!signedIn) {
                active = false
                running = false
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return
            }
            try { Thread.sleep(15_000) } catch (_: InterruptedException) { return }
        }
    }

    /** One check. Returns false when nobody is signed in any more. */
    private fun pollOnce(): Boolean {
        val cookie = Lune.sessionCookie()
        if (cookie == null) { Lune.setBadge(this, 0); return false }
        // The first time ever, only what arrives from now on (no flood of old messages).
        val since = prefs.getString("since", null) ?: Instant.now().toString()
        val connection = URL("${Lune.BASE}/api/app/inbox?since=" + URLEncoder.encode(since, "UTF-8")).openConnection() as HttpURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 20_000
        connection.setRequestProperty("Cookie", cookie)
        connection.setRequestProperty("Accept", "application/json")
        connection.setRequestProperty("Origin", Lune.BASE)
        connection.setRequestProperty("User-Agent", "LuneAndroid/${BuildConfig.VERSION_NAME}")
        try {
            when (connection.responseCode) {
                200 -> handle(JSONObject(connection.inputStream.bufferedReader().use { it.readText() }))
                401 -> {
                    Lune.setBadge(this, 0)
                    prefs.edit().remove("since").apply()
                    return false
                }
            }
        } finally {
            connection.disconnect()
        }
        return true
    }

    private fun handle(data: JSONObject) {
        data.optString("now").takeIf { it.isNotEmpty() }?.let { prefs.edit().putString("since", it).apply() }
        val unread = data.optInt("unread")
        Lune.setBadge(this, unread)

        val items = data.optJSONArray("items") ?: JSONArray()
        val byChat = LinkedHashMap<String, MutableList<JSONObject>>()
        for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            if (!shown.add(item.optString("id"))) continue
            if (!appVisible) byChat.getOrPut(item.optString("tag")) { mutableListOf() }.add(item)
        }
        while (shown.size > 300) shown.remove(shown.first())
        for ((tag, list) in byChat) notifyChat(tag, list, unread)

        val call = data.optJSONObject("call")
        if (call != null && !appVisible) ringCall(call) else if (call == null) manager.cancel(CALL_ID)
    }

    private fun notifyChat(tag: String, items: List<JSONObject>, unread: Int) {
        val latest = items.last()
        val activity = latest.optString("kind") == "activity"
        val recent = synchronized(lines) {
            val queue = lines.getOrPut(tag) { ArrayDeque() }
            for (item in items) {
                queue.addLast(item.optString("body"))
                while (queue.size > 6) queue.removeFirst()
            }
            queue.toList()
        }
        val style = if (recent.size > 1) Notification.InboxStyle().also { box -> recent.forEach { box.addLine(it) } }
        else Notification.BigTextStyle().bigText(latest.optString("body"))
        val notification = Notification.Builder(this, if (activity) Lune.CHANNEL_ACTIVITY else Lune.CHANNEL_MESSAGES)
            .setSmallIcon(R.drawable.ic_stat_lune)
            .setColor(0xFF9147F5.toInt())
            .setContentTitle(latest.optString("title"))
            .setContentText(latest.optString("body"))
            .setStyle(style)
            .setNumber(unread)
            .setCategory(if (activity) Notification.CATEGORY_SOCIAL else Notification.CATEGORY_MESSAGE)
            .setWhen(runCatching { Instant.parse(latest.optString("at")).toEpochMilli() }.getOrDefault(System.currentTimeMillis()))
            .setShowWhen(true)
            .setAutoCancel(true)
            .setContentIntent(openApp(latest.optString("url"), tag.hashCode()))
            .build()
        manager.notify(tag, MESSAGE_ID, notification)
    }

    private fun ringCall(call: JSONObject) {
        val open = openApp(call.optString("url"), CALL_ID)
        val notification = Notification.Builder(this, Lune.CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_stat_lune)
            .setColor(0xFF9147F5.toInt())
            .setContentTitle(call.optString("name"))
            .setContentText(if (call.optString("kind") == "video") "Incoming video call · tap to answer" else "Incoming voice call · tap to answer")
            .setCategory(Notification.CATEGORY_CALL)
            .setFullScreenIntent(open, true)
            .setContentIntent(open)
            .setOngoing(true)
            .setAutoCancel(true)
            .build()
        notification.flags = notification.flags or Notification.FLAG_INSISTENT // keep ringing until answered or gone
        manager.notify(CALL_ID, notification)
    }

    private fun openApp(path: String, requestCode: Int): PendingIntent {
        val intent = Intent(this, MainActivity::class.java)
            .putExtra(MainActivity.EXTRA_PATH, path)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(this, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
