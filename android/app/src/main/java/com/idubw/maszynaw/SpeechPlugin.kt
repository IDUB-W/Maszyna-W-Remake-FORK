package com.idubw.maszynaw

import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.Locale
import java.util.UUID

@CapacitorPlugin(name = "NativeSpeech")
class SpeechPlugin : Plugin() {

    private var tts: TextToSpeech? = null
    private var ready = false
    private var currentUtteranceId: String? = null

    override fun load() {
        tts = TextToSpeech(context.applicationContext) { status ->
            activity?.runOnUiThread {
                val engine = tts
                ready = status == TextToSpeech.SUCCESS && engine != null

                if (ready && engine != null) {
                    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {}

                        override fun onDone(utteranceId: String?) {
                            notifySpeechEnded(utteranceId)
                        }

                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) {
                            notifySpeechEnded(utteranceId)
                        }

                        override fun onError(utteranceId: String?, errorCode: Int) {
                            notifySpeechEnded(utteranceId)
                        }

                        override fun onStop(utteranceId: String?, interrupted: Boolean) {
                            notifySpeechEnded(utteranceId)
                        }
                    })
                }
            }
        }
    }

    private fun notifySpeechEnded(utteranceId: String?) {
        activity?.runOnUiThread {
            if (utteranceId != null && utteranceId == currentUtteranceId) {
                currentUtteranceId = null
                notifyListeners("speechEnded", JSObject())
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

            val utteranceId = UUID.randomUUID().toString()
            currentUtteranceId = utteranceId

            val status = engine.speak(
                text,
                TextToSpeech.QUEUE_FLUSH,
                null,
                utteranceId
            )

            if (status == TextToSpeech.SUCCESS) {
                call.resolve()
            } else {
                if (currentUtteranceId == utteranceId) {
                    currentUtteranceId = null
                }
                call.reject("TTS_ERROR")
            }
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        activity.runOnUiThread {
            currentUtteranceId = null
            tts?.stop()
            call.resolve()
        }
    }

    override fun handleOnDestroy() {
        ready = false
        currentUtteranceId = null
        tts?.stop()
        tts?.shutdown()
        tts = null
        super.handleOnDestroy()
    }
}