package com.idubw.maszynaw

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import android.webkit.WebView
import kotlin.math.sqrt

class ShakeHandler(
    context: Context,
    private val webView: WebView
) : SensorEventListener {

    private val sensorManager =
        context.getSystemService(Context.SENSOR_SERVICE) as SensorManager

    private val accelerometer =
        sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

    private val shakeThreshold = 2.5f
    private val cooldown = 2000L
    private var lastShake = -cooldown
    private var lastPeak = 0L
    private val requiredPeaks = 3
    private var peakCount = 0
    private var aboveThreshold = false

    fun start() {
        lastPeak = 0L
        peakCount = 0
        aboveThreshold = false

        accelerometer?.let {
            sensorManager.registerListener(
                this,
                it,
                SensorManager.SENSOR_DELAY_GAME
            )
        }
    }

    fun stop() {
        sensorManager.unregisterListener(this)
    }

    override fun onSensorChanged(event: SensorEvent) {
        val x = event.values[0]
        val y = event.values[1]
        val z = event.values[2]

        val acceleration = sqrt(x * x + y * y + z * z) /
                SensorManager.GRAVITY_EARTH

        if (acceleration < 1.4f) {
            aboveThreshold = false
        }

        if (acceleration < shakeThreshold || aboveThreshold) return

        aboveThreshold = true
        val now = SystemClock.elapsedRealtime()

        if (now - lastShake < cooldown) return

        if (now - lastPeak > 700L) {
            peakCount = 0
        }

        peakCount++
        lastPeak = now

        if (peakCount >= requiredPeaks) {
            lastShake = now
            lastPeak = 0L
            peakCount = 0

            webView.evaluateJavascript(
                "window.__onNativeShake?.()",
                null
            )
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
}