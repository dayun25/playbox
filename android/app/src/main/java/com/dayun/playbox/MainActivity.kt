package com.dayun.playbox

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import java.util.Locale

class MainActivity : AppCompatActivity(), SensorEventListener {

    private lateinit var webView: WebView
    private var sensorManager: SensorManager? = null
    private var accelerometer: Sensor? = null
    private var accelActive = false
    private var lastAccelEmitMs = 0L

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        sensorManager = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        accelerometer = sensorManager?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#FFFBF0"))
            overScrollMode = WebView.OVER_SCROLL_NEVER
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                useWideViewPort = true
                loadWithOverviewMode = true
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    val local = assetLoader.shouldInterceptRequest(request.url)
                    if (local != null) return local
                    if (request.isForMainFrame || request.url.scheme != "https") {
                        return WebResourceResponse("text/plain", "UTF-8", null)
                    }
                    return null
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val uri: Uri = request.url
                    if (uri.scheme == "https" && uri.authority == "appassets.androidplatform.net"
                        && uri.path == "/assets/www/index.html") {
                        return false
                    }
                    if (!request.isForMainFrame || uri.scheme != "https" || !request.hasGesture()) return true
                    return try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                        true
                    } catch (_: Exception) {
                        true
                    }
                }
            }
            addJavascriptInterface(AndroidBridge(), "__DAYUN_ANDROID__")
        }

        setContentView(webView)
        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        if (accelActive) {
            registerAccel()
        }
    }

    override fun onPause() {
        super.onPause()
        unregisterAccel()
        webView.onPause()
    }

    override fun onDestroy() {
        unregisterAccel()
        webView.removeJavascriptInterface("__DAYUN_ANDROID__")
        webView.destroy()
        super.onDestroy()
    }

    private fun registerAccel() {
        val sm = sensorManager ?: return
        val acc = accelerometer ?: return
        sm.unregisterListener(this)
        sm.registerListener(this, acc, SensorManager.SENSOR_DELAY_GAME)
    }

    private fun unregisterAccel() {
        sensorManager?.unregisterListener(this)
    }

    override fun onSensorChanged(event: SensorEvent?) {
        if (!accelActive || event == null || event.sensor.type != Sensor.TYPE_ACCELEROMETER) return
        val now = System.currentTimeMillis()
        if (now - lastAccelEmitMs < 24L) return
        lastAccelEmitMs = now

        // 归一化到 [-1, +1] 重力 g 单位，z 轴取反与微信小程序加速度计约定保持一致（前倾低头 z -> +1 答对）
        val gx = event.values[0] / 9.80665f
        val gy = event.values[1] / 9.80665f
        val gz = -event.values[2] / 9.80665f
        val js = String.format(
            Locale.US,
            "window.__onDayunAccel && window.__onDayunAccel(%.4f,%.4f,%.4f);",
            gx,
            gy,
            gz
        )
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
        // no-op
    }

    private fun applyFullscreenBars(fullscreen: Boolean) {
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (fullscreen) {
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun triggerVibrate(kind: String) {
        val ms = when (kind) {
            "finish" -> 320L
            "correct" -> 60L
            "skip" -> 35L
            else -> 20L
        }
        val amp = when (kind) {
            "finish" -> 220
            "correct" -> 180
            else -> 110
        }
        try {
            val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (vibrator?.hasVibrator() == true) {
                vibrator.vibrate(VibrationEffect.createOneShot(ms, amp))
            }
        } catch (_: Exception) {
            // ignore
        }
    }

    inner class AndroidBridge {

        @JavascriptInterface
        fun setOrientation(mode: String) {
            runOnUiThread {
                if (mode == "landscape") {
                    requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    applyFullscreenBars(true)
                } else {
                    requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    applyFullscreenBars(false)
                }
            }
        }

        @JavascriptInterface
        fun setKeepScreenOn(enabled: Boolean) {
            runOnUiThread {
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
        }

        @JavascriptInterface
        fun vibrate(kind: String) {
            triggerVibrate(kind)
        }

        @JavascriptInterface
        fun startAccelerometer() {
            runOnUiThread {
                accelActive = true
                registerAccel()
            }
        }

        @JavascriptInterface
        fun stopAccelerometer() {
            runOnUiThread {
                accelActive = false
                unregisterAccel()
            }
        }

        @JavascriptInterface
        fun shareText(text: String) {
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, text)
                    }
                    startActivity(Intent.createChooser(intent, "分享到"))
                } catch (_: Exception) {
                    // ignore
                }
            }
        }
    }
}
