package io.github.hamnhugs.twa

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * Whose voice was that?
 *
 * The person reads a few sentences once ("Only answer my voice" in Settings).
 * The speaker model turns each into a list of numbers that is close for one
 * voice and far for another; their average is kept. From then on every turn
 * goes to the page with how close it was (-1 to 1), how long and how loud.
 *
 * The page decides what to do with that (src/lib/whoSpoke.ts), so the rules
 * can be tuned without a new app. Nothing here leaves the phone: the page only
 * ever gets the three numbers, and the file is in a folder that Android does
 * not back up.
 */
object VoicePrint {
    private const val TAG = "VoicePrint"
    private const val FILE = "voiceprint.json"
    /** Less than this says too little about a voice to learn from. */
    private const val LEARN_SECONDS = 1.5f
    /** Sentences needed before there is a voice to know. */
    private const val LEARN_AT_LEAST = 3
    /** Two sentences further apart than this were not read by one person. */
    private const val SAME_PERSON = 0.35f
    /** How much one "that was me" moves what is known. */
    private const val NUDGE = 0.2f

    private var known: FloatArray? = null
    /** How loud they were while it learned, in dB below full scale. */
    private var knownDb = 0f
    private var loaded = false
    private var learning: MutableList<Pair<FloatArray, Float>>? = null
    private var last: FloatArray? = null

    private fun file(ctx: Context) = File(ctx.noBackupFilesDir, FILE)

    @Synchronized
    private fun load(ctx: Context) {
        if (loaded) return
        loaded = true
        try {
            val f = file(ctx)
            if (!f.exists()) return
            val o = JSONObject(f.readText())
            val v = o.getJSONArray("voice")
            known = FloatArray(v.length()) { v.getDouble(it).toFloat() }
            knownDb = o.optDouble("db", 0.0).toFloat()
        } catch (e: Exception) { Log.w(TAG, "could not read it", e) }
    }

    private fun save(ctx: Context) {
        val v = known ?: return
        val a = JSONArray()
        for (x in v) a.put(x.toDouble())
        file(ctx).writeText(JSONObject().put("voice", a).put("db", knownDb.toDouble()).toString())
    }

    @Synchronized
    fun on(ctx: Context): Boolean { load(ctx); return known != null }

    /** One finished turn. Null when nobody asked for voices to be told apart. */
    fun hear(ctx: Context, engine: VoiceEngine, samples: FloatArray): JSONObject? {
        val wanted = synchronized(this) { load(ctx); known != null || learning != null }
        if (!wanted) return null
        val seconds = samples.size.toFloat() / VoiceEngine.SAMPLE_RATE
        val db = loudness(samples)
        val out = JSONObject().put("seconds", seconds.toDouble()).put("db", db.toDouble())
        // Outside the lock: this is the slow part.
        val v = try { engine.voice(samples)?.let(::unit) } catch (e: Throwable) { Log.w(TAG, "no voice", e); null }
        synchronized(this) {
            last = v
            learning?.let {
                if (v != null && seconds >= LEARN_SECONDS) it.add(v to db)
                out.put("learned", it.size)
            }
            val k = known
            if (k != null && v != null && k.size == v.size) out.put("score", dot(k, v).toDouble()).put("myDb", knownDb.toDouble())
        }
        return out
    }

    @Synchronized
    fun learn() { learning = mutableListOf() }

    @Synchronized
    fun stopLearning() { learning = null }

    /** Keep what was read. Returns why not, or null when it worked. */
    @Synchronized
    fun keep(ctx: Context): String? {
        val got = learning ?: return "short"
        if (got.size < LEARN_AT_LEAST) return "short"
        for (i in got.indices) for (j in 0 until i) {
            if (dot(got[i].first, got[j].first) < SAME_PERSON) { learning = mutableListOf(); return "mixed" }
        }
        known = unit(FloatArray(got[0].first.size) { k -> got.sumOf { it.first[k].toDouble() }.toFloat() })
        knownDb = got.map { it.second }.average().toFloat()
        learning = null
        loaded = true
        return try { save(ctx); null } catch (e: Exception) { Log.w(TAG, "could not save it", e); "save" }
    }

    /** "That was me": the last turn belongs to this voice too. */
    @Synchronized
    fun thatWasMe(ctx: Context) {
        load(ctx)
        val k = known ?: return
        val v = last ?: return
        if (k.size != v.size) return
        known = unit(FloatArray(k.size) { k[it] * (1 - NUDGE) + v[it] * NUDGE })
        last = null // one tap, one nudge
        try { save(ctx) } catch (e: Exception) { Log.w(TAG, "could not save it", e) }
    }

    @Synchronized
    fun forget(ctx: Context) {
        known = null
        last = null
        learning = null
        loaded = true
        file(ctx).delete()
    }

    private fun dot(a: FloatArray, b: FloatArray): Float {
        var s = 0f
        for (i in a.indices) s += a[i] * b[i]
        return s
    }

    private fun unit(v: FloatArray): FloatArray {
        val n = sqrt(dot(v, v))
        return if (n > 0f) FloatArray(v.size) { v[it] / n } else v
    }

    /** dB below full scale: near 0 is shouting into the mic, -60 is a hush. */
    internal fun loudness(samples: FloatArray): Float {
        if (samples.isEmpty()) return -90f
        var s = 0.0
        for (x in samples) s += x * x
        return (10 * log10(s / samples.size + 1e-9)).toFloat()
    }
}
