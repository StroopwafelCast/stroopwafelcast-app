package org.stroopwafelcast.mediacaps

import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecList
import android.os.Build
import android.view.Display
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * What this phone decodes and shows, for the app's playback plan (src/lib/plan.ts): the video decoders by MIME type
 * (the largest size and every profile any of them takes, and whether one is in hardware), the audio decoders' MIME
 * types, and the screen's HDR formats.
 */
class MediaCapsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MediaCaps")

    Function("getCapabilities") {
      val video = mutableMapOf<String, MutableMap<String, Any>>()
      val audio = sortedSetOf<String>()
      for (info in MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos) {
        if (info.isEncoder) continue
        val hardware =
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) info.isHardwareAccelerated
          else !info.name.startsWith("OMX.google.") && !info.name.startsWith("c2.android.")
        for (type in info.supportedTypes) {
          val mime = type.lowercase()
          val caps = try { info.getCapabilitiesForType(type) } catch (e: IllegalArgumentException) { continue }
          if (mime.startsWith("audio/")) {
            audio.add(mime)
            continue
          }
          val sizes = caps.videoCapabilities ?: continue
          val entry = video.getOrPut(mime) {
            mutableMapOf("maxWidth" to 0, "maxHeight" to 0, "profiles" to sortedSetOf<Int>(), "hardware" to false)
          }
          entry["maxWidth"] = maxOf(entry["maxWidth"] as Int, sizes.supportedWidths.upper)
          entry["maxHeight"] = maxOf(entry["maxHeight"] as Int, sizes.supportedHeights.upper)
          @Suppress("UNCHECKED_CAST")
          (entry["profiles"] as MutableSet<Int>).addAll(caps.profileLevels.map { it.profile })
          entry["hardware"] = (entry["hardware"] as Boolean) || hardware
        }
      }

      val context = appContext.reactContext
      val display = (context?.getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager)?.getDisplay(Display.DEFAULT_DISPLAY)
      @Suppress("DEPRECATION")
      val hdr = display?.hdrCapabilities?.supportedHdrTypes?.toList()?.mapNotNull {
        when (it) {
          Display.HdrCapabilities.HDR_TYPE_DOLBY_VISION -> "dolby-vision"
          Display.HdrCapabilities.HDR_TYPE_HDR10 -> "hdr10"
          Display.HdrCapabilities.HDR_TYPE_HLG -> "hlg"
          Display.HdrCapabilities.HDR_TYPE_HDR10_PLUS -> "hdr10+"
          else -> null
        }
      } ?: emptyList()

      mapOf(
        "video" to video.mapValues { (_, v) -> v + ("profiles" to (v["profiles"] as Set<*>).toList()) },
        "audio" to audio.toList(),
        "hdr" to hdr,
      )
    }
  }
}
