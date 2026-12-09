package com.idubw.maszynaw

import android.speech.tts.TextToSpeech
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.Locale

@CapacitorPlugin(name = "NativeSpeech")
class SpeechPlugin : Plugin() {

    private var tts: TextToSpeech? = null
    private var ready = false

    override fun load() {
        tts = TextToSpeech(context.applicationContext) { status ->
            activity.runOnUiThread {
                ready = status == TextToSpeech.SUCCESS
            }
        }
    }

    @PluginMethod
    fun speak(call: PluginCall) {
        val text = call.getString("text").orEmpty()
        val language = call.getString("language") ?: "pl"

        activity.runOnUiThread {
            val engine = tts

            if (!ready || engine == null) {
                call.reject("TTS_NOT_READY")
                return@runOnUiThread
            }

            if (text.isBlank()) {
                call.reject("EMPTY_TEXT")
                return@runOnUiThread
            }

            if (text.length > TextToSpeech.getMaxSpeechInputLength()) {
                call.reject("TEXT_TOO_LONG")
                return@runOnUiThread
            }

            val locale = Locale.forLanguageTag(language)
            val result = engine.setLanguage(locale)

            if (result < 0) {
                call.reject("LANGUAGE_UNAVAILABLE")
                return@runOnUiThread
            }

            val status = engine.speak(
                text,
                TextToSpeech.QUEUE_FLUSH,
                null,
                "maszyna-w-speech"
            )

            if (status == TextToSpeech.SUCCESS) {
                call.resolve()
            } else {
                call.reject("TTS_ERROR")
            }
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        activity.runOnUiThread {
            tts?.stop()
            call.resolve()
        }
    }

    override fun handleOnDestroy() {
        ready = false
        tts?.stop()
        tts?.shutdown()
        tts = null
        super.handleOnDestroy()
    }
}