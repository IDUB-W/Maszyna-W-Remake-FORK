package com.idubw.maszynaw

import android.util.Log
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.llamatik.core.platform.GenStream
import com.llamatik.core.platform.LlamaBridge
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors

/**
 * Runs the Qwen model on the phone (llama.cpp through the Llamatik library).
 *
 * The GGUF file is not bundled in the APK. For testing, copy it with:
 *   adb push qwen.gguf /sdcard/Android/data/com.idubw.maszynaw/files/models/qwen.gguf
 *
 * JS API (see src/Shared/Native/NativeLocalLlm.ts):
 *   getStatus()            -> { modelPath, modelPresent, loaded }
 *   loadModel()            -> loads the model once (later calls return immediately)
 *   generate({ prompt })   -> streams "token" events, resolves with { text }
 *   cancel()               -> stops the current generation
 */
@CapacitorPlugin(name = "LocalLlm")
class LocalLlmPlugin : Plugin() {

    companion object {
        private const val TAG = "LocalLlm"
        private const val MODEL_FILE_NAME = "qwen.gguf"

        // Answers are max 3 sentences (~100 tokens), so 160 leaves headroom without long rambles.
        private const val MAX_TOKENS = 160
        // Prompt (question + 3 trimmed fragments) is ~600 tokens, so 2048 is plenty.
        private const val CONTEXT_LENGTH = 2048

        // Qwen non-thinking mode: an empty reasoning block makes the model answer directly.
        private const val EMPTY_THINK_BLOCK = "<think>\n\n</think>\n\n"
    }

    // One background thread: model loading and generation never run in parallel.
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    private var loaded = false

    private fun modelFile(): File {
        val directory = context.getExternalFilesDir("models") ?: File(context.filesDir, "models")
        directory.mkdirs()
        return File(directory, MODEL_FILE_NAME)
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val file = modelFile()
        val result = JSObject()
        result.put("modelPath", file.absolutePath)
        result.put("modelPresent", file.isFile && file.length() > 0)
        result.put("loaded", loaded)
        call.resolve(result)
    }

    @PluginMethod
    fun loadModel(call: PluginCall) {
        executor.execute {
            try {
                ensureLoaded()
                call.resolve()
            } catch (error: Exception) {
                call.reject(error.message ?: "MODEL_LOAD_FAILED", error)
            }
        }
    }

    @PluginMethod
    fun generate(call: PluginCall) {
        val userPrompt = call.getString("prompt").orEmpty()
        if (userPrompt.isBlank()) {
            call.reject("EMPTY_PROMPT")
            return
        }

        executor.execute {
            try {
                ensureLoaded()

                val templated = LlamaBridge.applyChatTemplate(
                    messages = listOf("user" to userPrompt),
                    addAssistantPrefix = true,
                ) ?: userPrompt
                val prompt = if (templated.trimEnd().endsWith("</think>")) templated else templated + EMPTY_THINK_BLOCK

                Log.d(TAG, "Prompt: ${prompt.length} chars, ends with: ${prompt.takeLast(60).replace("\n", "\\n")}")
                val started = System.currentTimeMillis()
                var tokens = 0

                val answer = StringBuilder()
                var failure: String? = null
                val finished = CountDownLatch(1)

                LlamaBridge.generateStream(
                    prompt = prompt,
                    callback = object : GenStream {
                        override fun onDelta(text: String) {
                            tokens++
                            if (tokens == 1 || tokens % 20 == 0) {
                                Log.d(TAG, "Token #$tokens after ${System.currentTimeMillis() - started} ms: $text")
                            }
                            answer.append(text)
                            val event = JSObject()
                            event.put("text", text)
                            notifyListeners("token", event)
                        }

                        override fun onComplete() {
                            Log.d(TAG, "onComplete: $tokens tokens in ${System.currentTimeMillis() - started} ms")
                            finished.countDown()
                        }

                        override fun onError(msg: String) {
                            Log.e(TAG, "onError: $msg")
                            failure = msg
                            finished.countDown()
                        }
                    },
                )

                Log.d(TAG, "generateStream returned after ${System.currentTimeMillis() - started} ms, tokens so far: $tokens")
                finished.await()

                val error = failure
                if (error != null) {
                    call.reject(error)
                } else {
                    val result = JSObject()
                    result.put("text", answer.toString())
                    call.resolve(result)
                }
            } catch (error: Exception) {
                Log.e(TAG, "Generation failed", error)
                call.reject(error.message ?: "GENERATION_FAILED", error)
            }
        }
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        // Called from the JS thread while the executor is busy generating.
        try {
            LlamaBridge.nativeCancelGenerate()
        } catch (_: Exception) {
            // Nothing is running.
        }
        call.resolve()
    }

    private fun ensureLoaded() {
        if (loaded) {
            return
        }

        val file = modelFile()
        if (!file.isFile || file.length() == 0L) {
            throw IllegalStateException("MODEL_MISSING: ${file.absolutePath}")
        }

        LlamaBridge.updateGenerateParams(
            // Qwen's recommended non-thinking sampling. Greedy decoding (temperature 0) made the
            // 0.8B model fall into loops like "A, S, A, S, ..." on the phone.
            temperature = 0.7f,
            maxTokens = MAX_TOKENS,
            topP = 0.8f,
            topK = 20,
            repeatPenalty = 1.15f,
            contextLength = CONTEXT_LENGTH,
            numThreads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4),
            useMmap = true,
            flashAttention = false,
            gpuLayers = 0,
            batchSize = 512,
        )
        Log.d(TAG, "Loading model ${file.absolutePath} (${file.length() / 1_000_000} MB)")
        val started = System.currentTimeMillis()
        val result = LlamaBridge.initGenerateModel(file.absolutePath)
        Log.d(TAG, "Model loaded in ${System.currentTimeMillis() - started} ms, result=$result")
        loaded = true
    }

    override fun handleOnDestroy() {
        executor.shutdownNow()
        if (loaded) {
            try {
                LlamaBridge.shutdown()
            } catch (_: Exception) {
            }
            loaded = false
        }
        super.handleOnDestroy()
    }
}
