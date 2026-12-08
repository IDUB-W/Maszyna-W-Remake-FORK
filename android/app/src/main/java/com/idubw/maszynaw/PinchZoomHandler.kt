package com.idubw.maszynaw

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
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
                currentScale *= detector.scaleFactor
                currentScale = currentScale.coerceIn(minScale, maxScale)

                // Przekazujemy aktualną skalę i punkt skupienia gestu do warstwy React/JS
                val js = """
                    window.dispatchEvent(new CustomEvent('nativePinchZoom', {
                        detail: { scale: $currentScale, focusX: ${detector.focusX}, focusY: ${detector.focusY} }
                    }));
                """.trimIndent()

                webView.post {
                    webView.evaluateJavascript(js, null)
                }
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