
package com.idubw.maszynaw

import android.Manifest
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "NativeSpeechRecognition",
    permissions = [
        Permission(
            alias = "microphone",
            strings = [Manifest.permission.RECORD_AUDIO]
        )
    ]
)
class SpeechRecognitionPlugin : Plugin() {

    private var speechRecognizer: SpeechRecognizer? = null
    private var isListening = false

    @PluginMethod
    fun startListening(call: PluginCall) {
        val language = getLanguageTag(call)

        if (language == null) {
            call.reject("UNSUPPORTED_LANGUAGE")
            return
        }

        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias(
                "microphone",
                call,
                "microphonePermissionCallback"
            )
            return
        }

        startRecognition(call, language)
    }

    @PermissionCallback
    private fun microphonePermissionCallback(call: PluginCall) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            val language = getLanguageTag(call)

            if (language == null) {
                call.reject("UNSUPPORTED_LANGUAGE")
                return
            }

            startRecognition(call, language)
        } else {
            call.reject("MICROPHONE_PERMISSION_DENIED")
        }
    }

    private fun getLanguageTag(call: PluginCall): String? {
        return when (call.getString("language") ?: "pl") {
            "pl" -> "pl-PL"
            "en" -> "en-US"
            else -> null
        }
    }

    private fun startRecognition(call: PluginCall, language: String) {
        activity.runOnUiThread {
            if (isListening) {
                call.reject("ALREADY_LISTENING")
                return@runOnUiThread
            }

            if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                call.reject("SPEECH_RECOGNITION_UNAVAILABLE")
                return@runOnUiThread
            }

            try {
                val recognizer = SpeechRecognizer.createSpeechRecognizer(context)
                speechRecognizer = recognizer

                recognizer.setRecognitionListener(
                    object : RecognitionListener {

                        override fun onReadyForSpeech(params: Bundle?) {
                            notifyListeners("listeningStarted", JSObject())
                        }

                        override fun onBeginningOfSpeech() {}

                        override fun onRmsChanged(rmsdB: Float) {}

                        override fun onBufferReceived(buffer: ByteArray?) {}

                        override fun onEndOfSpeech() {}

                        override fun onResults(results: Bundle?) {
                            val transcript = results
                                ?.getStringArrayList(
                                    SpeechRecognizer.RESULTS_RECOGNITION
                                )
                                ?.firstOrNull()
                                .orEmpty()

                            notifyListeners(
                                "result",
                                JSObject().apply {
                                    put("transcript", transcript)
                                }
                            )

                            finishRecognition()
                        }

                        override fun onPartialResults(
                            partialResults: Bundle?
                        ) {
                            val transcript = partialResults
                                ?.getStringArrayList(
                                    SpeechRecognizer.RESULTS_RECOGNITION
                                )
                                ?.firstOrNull()
                                .orEmpty()

                            notifyListeners(
                                "partialResult",
                                JSObject().apply {
                                    put("transcript", transcript)
                                }
                            )
                        }

                        override fun onError(error: Int) {
                            notifyListeners(
                                "error",
                                JSObject().apply {
                                    put("code", error)
                                    put("message", getErrorMessage(error))
                                }
                            )

                            finishRecognition()
                        }

                        override fun onEvent(
                            eventType: Int,
                            params: Bundle?
                        ) {}
                    }
                )

                val intent = Intent(
                    RecognizerIntent.ACTION_RECOGNIZE_SPEECH
                ).apply {
                    putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                    )
                    putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE,
                        language
                    )
                    putExtra(
                        RecognizerIntent.EXTRA_PARTIAL_RESULTS,
                        true
                    )
                    putExtra(
                        RecognizerIntent.EXTRA_MAX_RESULTS,
                        1
                    )
                }

                isListening = true
                recognizer.startListening(intent)
                call.resolve()

            } catch (e: Exception) {
                finishRecognition()
                call.reject("SPEECH_RECOGNITION_START_FAILED")
            }
        }
    }

    @PluginMethod
    fun stopListening(call: PluginCall) {
        activity.runOnUiThread {
            try {
                if (isListening) {
                    speechRecognizer?.stopListening()
                }

                call.resolve()
            } catch (e: Exception) {
                call.reject("SPEECH_RECOGNITION_STOP_FAILED")
            }
        }
    }

    @PluginMethod
    fun cancelListening(call: PluginCall) {
        activity.runOnUiThread {
            speechRecognizer?.cancel()
            finishRecognition()
            call.resolve()
        }
    }

    private fun finishRecognition() {
        speechRecognizer?.destroy()
        speechRecognizer = null
        isListening = false

        notifyListeners("listeningEnded", JSObject())
    }

    private fun getErrorMessage(error: Int): String {
        return when (error) {
            SpeechRecognizer.ERROR_AUDIO -> "AUDIO_ERROR"
            SpeechRecognizer.ERROR_CLIENT -> "CLIENT_ERROR"
            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                "INSUFFICIENT_PERMISSIONS"
            SpeechRecognizer.ERROR_NETWORK -> "NETWORK_ERROR"
            SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                "NETWORK_TIMEOUT"
            SpeechRecognizer.ERROR_NO_MATCH -> "NO_MATCH"
            SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "RECOGNIZER_BUSY"
            SpeechRecognizer.ERROR_SERVER -> "SERVER_ERROR"
            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "SPEECH_TIMEOUT"
            SpeechRecognizer.ERROR_TOO_MANY_REQUESTS ->
                "TOO_MANY_REQUESTS"
            else -> "UNKNOWN_ERROR"
        }
    }

    override fun handleOnDestroy() {
        Handler(Looper.getMainLooper()).post {
            speechRecognizer?.cancel()
            finishRecognition()
        }

        super.handleOnDestroy()
    }
}
