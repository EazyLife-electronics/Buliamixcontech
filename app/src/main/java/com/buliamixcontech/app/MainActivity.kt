package com.buliamixcontech.app

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.pm.PackageManager
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.util.Log
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.DownloadListener
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import android.webkit.CookieManager

class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var loadingBar: ProgressBar
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    private inner class LauncherBridge {
        // The website calls this from a background thread, so everything is moved to the main thread first.
        @JavascriptInterface
        fun setSeasonalIcon(eventId: String?) {
            val id = eventId.orEmpty()
            runOnUiThread {
                if (!::webView.isInitialized) return@runOnUiThread
                val current = webView.url?.let(Uri::parse) ?: return@runOnUiThread
                if (current.scheme != "https" || current.host != SITE_HOST) return@runOnUiThread
                SeasonalIconSync.onWebReport(applicationContext, id)
            }
        }
    }


    private val filePicker = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileCallback
        fileCallback = null
        if (callback != null) {
            val data = result.data
            val uris = if (result.resultCode == RESULT_OK && data != null) {
                // Some Android document providers return multiple selections in ClipData
                // without setting Intent.data. Parse both forms explicitly so WebView
                // receives the selected files when the picker closes.
                val selected = LinkedHashSet<Uri>()
                data.clipData?.let { clip ->
                    for (index in 0 until clip.itemCount) {
                        clip.getItemAt(index).uri?.let { selected.add(it) }
                    }
                }
                data.data?.let { selected.add(it) }
                if (selected.isNotEmpty()) selected.toTypedArray()
                else WebChromeClient.FileChooserParams.parseResult(result.resultCode, data)
            } else null
            Log.d("BuliamixFilePicker", "Picker result=\u0024{result.resultCode}, selected=\u0024{uris?.size ?: 0}, hasData=\u0024{data != null}, hasClipData=\u0024{data?.clipData != null}")
            callback.onReceiveValue(uris)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SeasonalIconSync.schedule(this)
        SeasonalIconSync.announceLast(this)          // debug app only: shows the result of the last icon check
        window.statusBarColor = Color.rgb(3, 36, 31)
        window.navigationBarColor = Color.rgb(3, 36, 31)

        val frame = FrameLayout(this)
        frame.setBackgroundColor(Color.rgb(244, 251, 249))

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.rgb(244, 251, 249))
            settings.javaScriptEnabled = true
            addJavascriptInterface(LauncherBridge(), "BuliamixLauncher")
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.loadsImagesAutomatically = true
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(false)
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.allowFileAccess = false
            settings.allowContentAccess = true
            settings.userAgentString = settings.userAgentString + " BuliamixAndroid/1.0"
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val uri = request.url
                    val host = uri.host.orEmpty()
                    if (uri.scheme == "https" &&
                        (host == SITE_HOST || host.endsWith(".github.io"))
                    ) return false

                    if (uri.scheme == "http" || uri.scheme == "https" ||
                        uri.scheme == "mailto" || uri.scheme == "tel"
                    ) {
                        openExternal(uri)
                        return true
                    }
                    return true
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    loadingBar.visibility = View.VISIBLE
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    loadingBar.visibility = View.GONE
                }

                override fun onReceivedError(
                    view: WebView,
                    request: WebResourceRequest,
                    error: WebResourceError
                ) {
                    if (request.isForMainFrame) showOfflinePage()
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onProgressChanged(view: WebView?, newProgress: Int) {
                    loadingBar.progress = newProgress
                    loadingBar.visibility = if (newProgress >= 100) View.GONE else View.VISIBLE
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    callback: ValueCallback<Array<Uri>>?,
                    params: FileChooserParams?
                ): Boolean {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = callback
                    return try {
                        val intent = params?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            type = "*/*"
                            addCategory(Intent.CATEGORY_OPENABLE)
                        }
                        filePicker.launch(intent)
                        true
                    } catch (_: ActivityNotFoundException) {
                        fileCallback = null
                        Toast.makeText(this@MainActivity, "No file picker is available.", Toast.LENGTH_SHORT).show()
                        false
                    }
                }
            }
            setDownloadListener(DownloadListener { url, _, contentDisposition, mimeType, _ ->
                val uri = Uri.parse(url)
                openExternal(uri)
            })
        }

        loadingBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = false
            max = 100
            progress = 0
            progressTintList = android.content.res.ColorStateList.valueOf(Color.rgb(25, 220, 200))
            progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Color.TRANSPARENT)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(3),
                Gravity.TOP
            )
        }
        frame.addView(webView)
        frame.addView(loadingBar)
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        setContentView(frame)
        ViewCompat.requestApplyInsets(frame)

        if (savedInstanceState == null) {
            webView.loadUrl(HOME_URL)
        } else {
            webView.restoreState(savedInstanceState)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }


    private fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No app is available to open this link.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun showOfflinePage() {
        val html = """
            <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>body{font:16px system-ui;background:#F4FBF9;color:#07100E;padding:32px;text-align:center}
            h2{color:#03241F}button{background:#03241F;color:white;border:0;border-radius:9px;padding:12px 20px;font:inherit}</style>
            </head><body><h2>Buliamix Contech is temporarily unavailable</h2>
            <p>Please check your internet connection and try again.</p>
            <button onclick="location.href='$HOME_URL'">Try again</button></body></html>
        """.trimIndent()
        webView.loadDataWithBaseURL(HOME_URL, html, "text/html", "UTF-8", null)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        if (::webView.isInitialized) {
            webView.stopLoading()
            webView.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private const val HOME_URL = "https://raw.githack.com/EazyLife-electronics/Buliamixcontech/main/index.html"
        private const val SITE_HOST = "raw.githack.com"
    }
}
