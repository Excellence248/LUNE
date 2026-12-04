package app.lune.shell

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

/**
 * The Lune website, full screen. It loads the live site, so every update reaches the app at once with
 * nothing to reinstall. On top of the site the app adds what a browser can't do on a phone without
 * Google services: its own notifications (see NotifierService) and the phone's notification switch.
 */
class MainActivity : Activity() {

    companion object {
        const val EXTRA_PATH = "path"
        private const val FILE_REQUEST = 10
        private const val MEDIA_REQUEST = 11
        const val NOTIFY_REQUEST = 12
        private val NIGHT = Color.parseColor("#07050E")
    }

    lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingMedia: PermissionRequest? = null
    @Volatile var onLune = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Lune.createChannels(this)

        web = WebView(this).apply { setBackgroundColor(NIGHT) }
        val root = FrameLayout(this).apply {
            setBackgroundColor(NIGHT)
            addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        }
        // Keep the site clear of the status bar, the navigation bar and the keyboard (Android draws edge to edge).
        root.setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars())
                val keyboard = insets.getInsets(WindowInsets.Type.ime())
                view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard.bottom))
            } else {
                @Suppress("DEPRECATION")
                view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            }
            WindowInsets.CONSUMED
        }
        setContentView(root)

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(web, true)
        }
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            setSupportMultipleWindows(false)
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString LuneAndroid/${BuildConfig.VERSION_NAME}"
        }
        web.addJavascriptInterface(Bridge(this), "LuneAndroid")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.scheme == "https" && url.host == Lune.HOST) return false
                // Anything else (another site, a mail or phone link) opens in its own app.
                try { startActivity(Intent(Intent.ACTION_VIEW, url)) } catch (_: ActivityNotFoundException) {}
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                onLune = Uri.parse(url ?: "").host == Lune.HOST
            }

            override fun onPageFinished(view: WebView, url: String?) {
                onLune = Uri.parse(url ?: "").host == Lune.HOST
                CookieManager.getInstance().flush()
                // Signed in (now or earlier): make sure the notifier runs.
                NotifierService.start(this@MainActivity)
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    startActivityForResult(params.createIntent(), FILE_REQUEST)
                    true
                } catch (_: ActivityNotFoundException) {
                    fileCallback = null
                    false
                }
            }

            // Calls and voice notes: the site asks for the camera or microphone; Android asks the member.
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    if (Uri.parse(request.origin.toString()).host != Lune.HOST) { request.deny(); return@runOnUiThread }
                    val needed = request.resources.mapNotNull {
                        when (it) {
                            PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
                            PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
                            else -> null
                        }
                    }.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
                    if (needed.isEmpty()) request.grant(request.resources)
                    else { pendingMedia = request; requestPermissions(needed.toTypedArray(), MEDIA_REQUEST) }
                }
            }
        }
        web.setDownloadListener { url, _, _, _, _ ->
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: ActivityNotFoundException) {}
        }

        if (savedInstanceState != null) web.restoreState(savedInstanceState) else web.loadUrl(urlFor(intent))
        askForNotificationsOnce()
    }

    /** The page a notification or a link points at, else the home feed. */
    private fun urlFor(intent: Intent?): String {
        intent?.getStringExtra(EXTRA_PATH)?.takeIf { it.startsWith("/") }?.let { return Lune.BASE + it }
        intent?.data?.takeIf { it.scheme == "https" && it.host == Lune.HOST }?.let { return it.toString() }
        return "${Lune.BASE}/"
    }

    /** The first time Lune opens, the phone asks to allow notifications (Android 13 and later). */
    private fun askForNotificationsOnce() {
        val prefs = getSharedPreferences("app", MODE_PRIVATE)
        if (Build.VERSION.SDK_INT < 33 || prefs.getBoolean("asked-notifications", false)) return
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        prefs.edit().putBoolean("asked-notifications", true).apply()
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFY_REQUEST)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.getStringExtra(EXTRA_PATH) != null || intent.data != null) web.loadUrl(urlFor(intent))
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        NotifierService.appVisible = true
        NotifierService.clearMessages(this)
        NotifierService.start(this)
    }

    override fun onPause() {
        NotifierService.appVisible = false
        CookieManager.getInstance().flush()
        web.onPause()
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @Deprecated("Back button: go back in the site first, like a browser.")
    override fun onBackPressed() {
        if (web.canGoBack()) web.goBack() else @Suppress("DEPRECATION") super.onBackPressed()
    }

    @Deprecated("Results of the file picker.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == FILE_REQUEST) {
            fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCallback = null
            return
        }
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, results)
        when (requestCode) {
            MEDIA_REQUEST -> pendingMedia?.let { request ->
                val allowed = request.resources.filter {
                    val permission = when (it) {
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO
                        PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA
                        else -> null
                    }
                    permission == null || checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
                }
                if (allowed.isEmpty()) request.deny() else request.grant(allowed.toTypedArray())
                pendingMedia = null
            }
            NOTIFY_REQUEST -> {
                // Let the site refresh its notification setting.
                web.evaluateJavascript("window.dispatchEvent(new Event('lune-android-changed'))", null)
                NotifierService.start(this)
            }
        }
    }

    override fun onDestroy() {
        (web.parent as? FrameLayout)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }
}
