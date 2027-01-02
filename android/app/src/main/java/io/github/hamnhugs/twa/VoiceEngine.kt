package io.github.hamnhugs.twa

import android.content.Context
import com.k2fsa.sherpa.onnx.FeatureConfig
import com.k2fsa.sherpa.onnx.KeywordSpotter
import com.k2fsa.sherpa.onnx.KeywordSpotterConfig
import com.k2fsa.sherpa.onnx.OfflineMoonshineModelConfig
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OnlineModelConfig
import com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig
import com.k2fsa.sherpa.onnx.SileroVadModelConfig
import com.k2fsa.sherpa.onnx.SpeakerEmbeddingExtractor
import com.k2fsa.sherpa.onnx.SpeakerEmbeddingExtractorConfig
import com.k2fsa.sherpa.onnx.Vad
import com.k2fsa.sherpa.onnx.VadModelConfig

/**
 * The on-device speech stack (sherpa-onnx 2.0.4), loaded once per process
 * from the APK's assets (android/fetch-voice-assets.sh puts them there):
 *
 *  - [kws]  keyword spotter for "activate hands free mode" (zipformer 3.3M)
 *  - [vad]  Silero VAD: where a spoken turn starts and ends
 *  - [asr]  Moonshine Tiny (2026 quantized): the turn's words
 *  - [speaker] CAM++ (voxceleb): whose voice it was. Loaded only when somebody
 *           has asked for their voice to be known (VoicePrint.kt)
 *
 * Settings match the desktop tests recorded in docs/native-hands-free: 36/36
 * wake phrases caught and 0 false triggers in 96 near-miss sentences at
 * :1.5/#0.35; Moonshine at 4.1% word error on spoken book questions.
 *
 * Used only from the service's audio thread — none of these are thread-safe.
 */
class VoiceEngine private constructor(context: Context) {
    private val am = context.assets

    val kws = KeywordSpotter(
        am,
        KeywordSpotterConfig(
            featConfig = FeatureConfig(sampleRate = SAMPLE_RATE, featureDim = 80),
            modelConfig = OnlineModelConfig(
                transducer = OnlineTransducerModelConfig(
                    encoder = "voice/kws/encoder.int8.onnx",
                    decoder = "voice/kws/decoder.int8.onnx",
                    joiner = "voice/kws/joiner.int8.onnx",
                ),
                tokens = "voice/kws/tokens.txt",
                numThreads = 1,
                provider = "cpu",
                modelType = "zipformer2",
            ),
            maxActivePaths = 4,
            keywordsFile = "voice/kws/keywords.txt",
            keywordsScore = 1.5f,
            keywordsThreshold = 0.35f,
            numTrailingBlanks = 1,
        ),
    )

    val vad = Vad(
        am,
        VadModelConfig(
            sileroVadModelConfig = SileroVadModelConfig(
                model = "voice/silero_vad.onnx",
                threshold = 0.5f,
                // How long a pause ends the turn. Web Speech's own endpointing
                // felt about this quick; 0.8–1.0 s both kept "Okay, activate
                // hands-free mode please." in one piece in testing.
                minSilenceDuration = 0.9f,
                minSpeechDuration = 0.25f,
                windowSize = 512,
                maxSpeechDuration = 30f,
            ),
            sampleRate = SAMPLE_RATE,
            numThreads = 1,
            provider = "cpu",
        ),
    )

    /**
     * The same VAD, stricter, for someone talking over the reply. The phone's
     * own voice comes back into the mic, so it must sound surer (0.8) and
     * last longer (0.35 s) before it counts; the page then fades the voice,
     * listens, and carries on if it was nothing.
     */
    val bargeVad = Vad(
        am,
        VadModelConfig(
            sileroVadModelConfig = SileroVadModelConfig(
                model = "voice/silero_vad.onnx",
                threshold = 0.8f,
                minSilenceDuration = 0.3f,
                minSpeechDuration = 0.35f,
                windowSize = 512,
                maxSpeechDuration = 30f,
            ),
            sampleRate = SAMPLE_RATE,
            numThreads = 1,
            provider = "cpu",
        ),
    )

    val asr = OfflineRecognizer(
        am,
        OfflineRecognizerConfig(
            featConfig = FeatureConfig(sampleRate = SAMPLE_RATE, featureDim = 80),
            modelConfig = OfflineModelConfig(
                moonshine = OfflineMoonshineModelConfig(
                    encoder = "voice/asr/encoder_model.ort",
                    mergedDecoder = "voice/asr/decoder_model_merged.ort",
                ),
                tokens = "voice/asr/tokens.txt",
                numThreads = 2,
                provider = "cpu",
            ),
        ),
    )

    private val speaker by lazy {
        SpeakerEmbeddingExtractor(am, SpeakerEmbeddingExtractorConfig(model = "voice/speaker.onnx", numThreads = 2, debug = false, provider = "cpu"))
    }

    /** What this voice is like, as numbers; null when it is too short to say. */
    fun voice(samples: FloatArray): FloatArray? {
        val stream = speaker.createStream()
        return try {
            stream.acceptWaveform(samples, SAMPLE_RATE)
            stream.inputFinished()
            if (speaker.isReady(stream)) speaker.compute(stream) else null
        } finally {
            stream.release()
        }
    }

    /** Words in one finished turn ("" for noise). */
    fun transcribe(samples: FloatArray): String {
        val stream = asr.createStream()
        return try {
            stream.acceptWaveform(samples, SAMPLE_RATE)
            asr.decode(stream)
            val text = asr.getResult(stream).text.trim()
            // A cough can decode to a lone "." — that's not a turn.
            if (text.any { it.isLetterOrDigit() }) text else ""
        } finally {
            stream.release()
        }
    }

    companion object {
        const val SAMPLE_RATE = 16000

        @Volatile private var instance: VoiceEngine? = null

        /** Loads on first use (~1 s); call from a background thread. */
        fun get(context: Context): VoiceEngine =
            instance ?: synchronized(this) {
                instance ?: VoiceEngine(context.applicationContext).also { instance = it }
            }
    }
}
