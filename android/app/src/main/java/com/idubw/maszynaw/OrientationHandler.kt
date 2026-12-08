package com.idubw.maszynaw

import android.app.Activity
import android.content.pm.ActivityInfo

class OrientationHandler(private val activity: Activity) {

    fun attach() {
        activity.requestedOrientation =
                ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }
}