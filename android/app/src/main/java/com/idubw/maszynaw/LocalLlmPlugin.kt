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
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors

/**
 * Runs the Qwen model on the phone (llama.cpp through the Llamatik library).
 *
 * The GGUF file is not bundled in the APK. For testing, copy it with:
 *   adb push qwen.gguf /sdcard/Android/data/com.idubw.maszynaw/files/models/qwen.gguf
 *
 * JS API (see src/Shared/Native/NativeLocalLlm.ts):
 *   getStatus()                        -> { modelPath, modelPresent, loaded }
 *   loadModel()                        -> loads the model once (later calls return immediately)
 *   generate({ prompt })               -> streams "token" events, resolves with { text }
 *   cancel()                           -> stops the current generation
 *   downloadModel({ url?, expectedSha256? }) -> downloads GGUF with optional SHA-256 verification
 */
@CapacitorPlugin(name = "LocalLlm")
class LocalLlmPlugin : Plugin() {

    companion object {
        private const val TAG = "LocalLlm"
        private const val MODEL_FILE_NAME = "qwen.gguf"
        private const val MODEL_URL = "https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf"
        // Leave empty to disable SHA-256 verification until the hash is set.
        private const val EXPECTED_SHA256 = "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517"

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

    @Volatile
    private var cancelGenerationRequested = false

    private val downloadExecutor = Executors.newSingleThreadExecutor()

    @Volatile
    private var cancelDownloadRequested = false

    private val serviceStateLock = Any()
    private var isDownloading = false
    private var isGenerating = false
    private var lastDownloadPercent = -1

    private fun startDownloadNotification() {
        synchronized(serviceStateLock) {
            isDownloading = true
            lastDownloadPercent = -1
            AssistantForegroundService.showDownload(context, progress = -1)
        }
    }

    private fun updateDownloadNotification(percent: Int) {
        synchronized(serviceStateLock) {
            if (!isDownloading) return
            lastDownloadPercent = percent
            AssistantForegroundService.showDownload(
                context,
                text = "Pobrano $percent%",
                progress = percent
            )
        }
    }

    private fun finishDownloadNotification(downloadDone: Boolean) {
        synchronized(serviceStateLock) {
            isDownloading = false
            lastDownloadPercent = -1
            if (downloadDone) {
                AssistantForegroundService.finishWithReplyReady(
                    context,
                    title = "Model pobrany",
                    text = "Lokalny model asystenta jest gotowy do użycia.",
                    stopService = !isGenerating
                )
            }
            if (isGenerating) {
                AssistantForegroundService.showGenerating(context)
            } else if (!downloadDone) {
                AssistantForegroundService.stop(context)
            }
        }
    }

    private fun startGeneratingNotification(text: String? = null) {
        synchronized(serviceStateLock) {
            isGenerating = true
            AssistantForegroundService.showGenerating(context, text = text)
        }
    }

    private fun finishGeneratingNotification(replyReady: Boolean) {
        synchronized(serviceStateLock) {
            isGenerating = false
            if (replyReady) {
                AssistantForegroundService.finishWithReplyReady(
                    context,
                    stopService = !isDownloading
                )
            }
            if (isDownloading) {
                val percent = lastDownloadPercent
                val text = if (percent >= 0) "Pobrano $percent%" else null
                AssistantForegroundService.showDownload(context, text = text, progress = percent)
            } else if (!replyReady) {
                AssistantForegroundService.stop(context)
            }
        }
    }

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
            val needsLoad = !loaded
            if (needsLoad) {
                startGeneratingNotification("Ładowanie modelu…")
            }
            try {
                ensureLoaded()
                call.resolve()
            } catch (error: Exception) {
                call.reject(error.message ?: "MODEL_LOAD_FAILED", error)
            } finally {
                if (needsLoad) {
                    finishGeneratingNotification(replyReady = false)
                }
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

        cancelGenerationRequested = false

        executor.execute {
            var replyReady = false
            startGeneratingNotification(
                if (!loaded) "Ładowanie modelu…" else "Generowanie odpowiedzi w tle…"
            )
            try {
                if (!loaded) {
                    ensureLoaded()
                    startGeneratingNotification("Generowanie odpowiedzi w tle…")
                }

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
                    replyReady = !cancelGenerationRequested
                    val result = JSObject()
                    result.put("text", answer.toString())
                    call.resolve(result)
                }
            } catch (error: Exception) {
                Log.e(TAG, "Generation failed", error)
                call.reject(error.message ?: "GENERATION_FAILED", error)
            } finally {
                finishGeneratingNotification(replyReady)
            }
        }
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        // Called from the JS thread while the executor is busy generating.
        cancelGenerationRequested = true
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
        if (!result) throw IllegalStateException("MODEL_INIT_FAILED: ${file.absolutePath}")
        loaded = true
    }

    override fun handleOnDestroy() {
        cancelGenerationRequested = true
        cancelDownloadRequested = true
        synchronized(serviceStateLock) {
            isDownloading = false
            isGenerating = false
            lastDownloadPercent = -1
        }
        AssistantForegroundService.stop(context)
        executor.shutdownNow()
        if (loaded) {
            try {
                LlamaBridge.shutdown()
            } catch (_: Exception) {
            }
            loaded = false
        }
        downloadExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun downloadModel(call: PluginCall) {
        val urlString = call.getString("url")?.takeIf { it.isNotBlank() } ?: MODEL_URL
        val expectedSha256 = call.getString("expectedSha256")
            ?.trim()
            ?.lowercase()
            ?.takeIf { it.isNotEmpty() }
            ?: EXPECTED_SHA256.lowercase()
        cancelDownloadRequested = false

        downloadExecutor.execute {
            val target = modelFile()
            if (target.isFile && target.length() > 0L) {
                val result = JSObject()
                result.put("modelPath", target.absolutePath)
                result.put("size", target.length())
                call.resolve(result)
                return@execute
            }

            startDownloadNotification()
            var downloadDone = false

            val partFile = File(target.parentFile, "$MODEL_FILE_NAME.part")
            var activeConn: HttpURLConnection? = null
            try {
                var currentUrl = URL(urlString)
                var redirects = 0
                while (true) {
                    val c = (currentUrl.openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 15_000
                        readTimeout = 30_000
                    }
                    activeConn = c
                    val code = c.responseCode
                    if (code in listOf(301, 302, 303, 307, 308)) {
                        val location = c.getHeaderField("Location")
                            ?: throw IllegalStateException("REDIRECT_WITHOUT_LOCATION")
                        c.disconnect()
                        activeConn = null
                        if (++redirects > 5) throw IllegalStateException("TOO_MANY_REDIRECTS")
                        currentUrl = URL(currentUrl, location)
                        continue
                    }
                    if (code !in 200..299) {
                        throw IllegalStateException("HTTP_$code")
                    }
                    break
                }

                val connection = activeConn ?: throw IllegalStateException("NO_CONNECTION")
                val total = connection.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
                val digest = if (expectedSha256.isNotEmpty()) MessageDigest.getInstance("SHA-256") else null
                var downloaded = 0L
                var lastPercent = -1

                connection.inputStream.use { input ->
                    FileOutputStream(partFile).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            if (cancelDownloadRequested) {
                                throw IllegalStateException("DOWNLOAD_CANCELLED")
                            }
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            digest?.update(buffer, 0, read)
                            downloaded += read

                            val percent = if (total > 0) ((downloaded * 100) / total).toInt() else -1
                            if (percent != lastPercent && percent >= 0) {
                                lastPercent = percent
                                val event = JSObject()
                                event.put("downloaded", downloaded)
                                event.put("total", total)
                                event.put("percent", percent)
                                notifyListeners("downloadProgress", event)
                                updateDownloadNotification(percent)
                            }
                        }
                    }
                }

                if (downloaded == 0L || (total > 0 && downloaded != total)) {
                    throw IllegalStateException("INCOMPLETE_DOWNLOAD: $downloaded/$total")
                }
                if (digest != null) {
                    val actualSha256 = digest.digest().joinToString("") { "%02x".format(it) }
                    if (actualSha256 != expectedSha256) {
                        throw IllegalStateException("SHA256_MISMATCH")
                    }
                }
                if (target.exists()) target.delete()
                if (!partFile.renameTo(target)) {
                    throw IllegalStateException("RENAME_FAILED")
                }

                downloadDone = true
                val result = JSObject()
                result.put("modelPath", target.absolutePath)
                result.put("size", target.length())
                call.resolve(result)
            } catch (error: Exception) {
                partFile.delete()
                Log.e(TAG, "Download failed", error)
                call.reject(error.message ?: "DOWNLOAD_FAILED", error)
            } finally {
                activeConn?.disconnect()
                finishDownloadNotification(downloadDone)
            }
        }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        cancelDownloadRequested = true
        call.resolve()
    }

    @PluginMethod
    fun deleteModel(call: PluginCall) {
        cancelDownloadRequested = true
        executor.execute {
            if (loaded) {
                try {
                    LlamaBridge.shutdown()
                } catch (_: Exception) {
                }
                loaded = false
            }
            val target = modelFile()
            File(target.parentFile, "$MODEL_FILE_NAME.part").delete()
            val deleted = !target.exists() || target.delete()
            val result = JSObject()
            result.put("deleted", deleted)
            call.resolve(result)
        }
    }
}