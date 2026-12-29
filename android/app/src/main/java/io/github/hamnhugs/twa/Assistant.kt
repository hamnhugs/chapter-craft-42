package io.github.hamnhugs.twa

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer

/**
 * BookWorm as the phone's assistant app. Entirely optional (Settings → Voice).
 *
 * Android keeps the chosen assistant's service running from boot on and lets
 * it open the microphone from the background, which no other app may do. So
 * with this chosen, the wake phrase is back by itself after a restart. The
 * assistant gesture (hold the power button) starts hands-free too. And only the
 * assistant app is given a picture of the screen ([Screenshot]).
 */
class AssistantService : VoiceInteractionService() {
    companion object {
        @Volatile var active = false
            private set
        /** The one caller Android lets open a screen from the background. */
        @Volatile var instance: AssistantService? = null
            private set

        fun isChosen(ctx: Context) = isActiveService(ctx, ComponentName(ctx, AssistantService::class.java))
    }

    override fun onReady() {
        super.onReady()
        active = true
        instance = this
        VoiceHub.init(this)
        ListenAgain.clear(this)
        VoiceHub.sync(this)
    }

    override fun onLaunchVoiceAssistFromKeyguard() { VoiceHub.wakeHeard() }

    override fun onShutdown() { active = false; instance = null; super.onShutdown() }

    override fun onDestroy() { active = false; instance = null; super.onDestroy() }
}

class AssistantSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?) = object : VoiceInteractionSession(this) {
        override fun onPrepareShow(args: Bundle?, showFlags: Int) { setUiEnabled(false) }
        override fun onShow(args: Bundle?, showFlags: Int) {
            super.onShow(args, showFlags)
            // Opened for a picture of the screen: not a wake. Closed once the
            // picture is here; closing sooner would cancel it.
            if (Screenshot.isFor(args)) return
            VoiceHub.init(this@AssistantSessionService)
            VoiceHub.wakeHeard()
            hide()
        }
        override fun onHandleScreenshot(screenshot: Bitmap?) {
            val off = userDisabledShowContext and Screenshot.NEEDS != 0
            Screenshot.arrived(this@AssistantSessionService, screenshot, off)
            hide()
        }
    }
}

/** Android requires an assistant to name a recognizer. Other apps are kept off
 *  it by selectableAsDefault="false"; anyone who calls it anyway is refused. */
class NoRecognition : RecognitionService() {
    override fun onStartListening(intent: Intent?, callback: Callback?) {
        try { callback?.error(SpeechRecognizer.ERROR_CLIENT) } catch (_: android.os.RemoteException) {}
    }
    override fun onCancel(callback: Callback?) {}
    override fun onStopListening(callback: Callback?) {}
}
