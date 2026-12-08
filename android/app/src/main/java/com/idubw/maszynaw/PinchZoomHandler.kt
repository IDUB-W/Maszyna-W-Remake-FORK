package com.idubw.maszynaw

import android.annotation.SuppressLint
import android.content.Context
import android.view.ScaleGestureDetector
import android.webkit.WebView

class PinchZoomHandler(
    context: Context,
    private val webView: WebView
) {
    private var currentScale = 1.0f
    private val minScale = 1.0f
    private val maxScale = 3.0f

    private val scaleDetector = ScaleGestureDetector(
        context,
        object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                currentScale = (currentScale * detector.scaleFactor).coerceIn(minScale, maxScale)
                val nx = detector.focusX / webView.width.coerceAtLeast(1)
                val ny = detector.focusY / webView.height.coerceAtLeast(1)

                webView.evaluateJavascript("window.__onNativeZoom?.($currentScale,$nx,$ny)", null)
                return true
            }
        }
    )

    @SuppressLint("ClickableViewAccessibility")
    fun attach() {
        webView.settings.apply {
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
        }

        webView.setOnTouchListener { _, event ->
            scaleDetector.onTouchEvent(event)
            false
        }
    }
}