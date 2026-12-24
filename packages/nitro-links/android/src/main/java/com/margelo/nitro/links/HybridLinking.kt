package com.margelo.nitro.links

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import com.margelo.nitro.core.Promise

class HybridLinking : HybridLinkingSpec() {
  companion object : HybridLinkingSpec.Companion {
    private lateinit var context: Context

    internal fun initialize(context: Context) {
      this.context = context.applicationContext
    }

    private fun viewIntent(url: String): Intent {
      val uri = Uri.parse(url)
      val normalized = uri.normalizeScheme()
      return Intent(Intent.ACTION_VIEW, normalized)
    }

    override fun canOpenURL(url: String): Promise<Boolean> {
      if (url.isEmpty()) {
        val error = IllegalArgumentException("Expected a non-empty URL.")
        return Promise.rejected(error)
      }
      val intent = viewIntent(url)
      val handler = intent.resolveActivity(context.packageManager)
      return Promise.resolved(handler != null)
    }

    override fun openSettings(): Promise<Unit> {
      val uri = Uri.parse("package:${context.packageName}")
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri)
      return launch(intent, "Could not open app settings.")
    }

    override fun openURL(url: String): Promise<Unit> {
      val intent = viewIntent(url)
      return launch(intent, "No app could open $url.")
    }

    private fun launch(intent: Intent, message: String): Promise<Unit> {
      // The application context has no task of its own.
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      return try {
        context.startActivity(intent)
        Promise.resolved(Unit)
      } catch (error: ActivityNotFoundException) {
        val failure = IllegalArgumentException(message, error)
        Promise.rejected(failure)
      }
    }
  }
}
