package com.idubw.maszynaw

import android.Manifest
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "NativeAssistantService",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class AssistantServicePlugin : Plugin() {

    @PluginMethod
    fun ensurePermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            getPermissionState("notifications") == PermissionState.GRANTED
        ) {
            call.resolve(JSObject().put("granted", true))
            return
        }

        requestPermissionForAlias("notifications", call, "notificationPermissionCallback")
    }

    @PermissionCallback
    private fun notificationPermissionCallback(call: PluginCall) {
        val granted = getPermissionState("notifications") == PermissionState.GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun showDownload(call: PluginCall) {
        AssistantForegroundService.showDownload(
            context = context,
            title = call.getString("title"),
            text = call.getString("text"),
            progress = call.getInt("progress") ?: -1
        )
        call.resolve()
    }

    @PluginMethod
    fun showGenerating(call: PluginCall) {
        AssistantForegroundService.showGenerating(
            context = context,
            title = call.getString("title"),
            text = call.getString("text")
        )
        call.resolve()
    }

    @PluginMethod
    fun finishWithReplyReady(call: PluginCall) {
        AssistantForegroundService.finishWithReplyReady(
            context = context,
            title = call.getString("title"),
            text = call.getString("text")
        )
        call.resolve()
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        AssistantForegroundService.stop(context)
        call.resolve()
    }
}