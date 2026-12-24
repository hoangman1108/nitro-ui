package com.margelo.nitro.dev

import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

internal class ErrorToken(val text: String, val light: Int, val dark: Int)

internal class ErrorSource(
  val fileName: String,
  val code: String,
  val firstLine: Int,
  val line: Int,
  val column: Int,
  val editorLocation: String?,
  val tokens: List<List<ErrorToken>>,
)

internal class ErrorStackFrame(
  val name: String,
  val file: String,
  val line: Int,
  val column: Int,
  val internal: Boolean,
  val editorLocation: String?,
)

/** The dev server's `/symbolicate` response. */
internal class ErrorSymbolication(val message: String, val frames: List<ErrorStackFrame>, val source: ErrorSource?) {
  companion object {
    fun parse(text: String): ErrorSymbolication {
      val json = JSONObject(text)
      val frames = json.getJSONArray("frames").objects().map { frame ->
        ErrorStackFrame(
          frame.getString("name"),
          frame.getString("file"),
          frame.getInt("line"),
          frame.getInt("column"),
          frame.getBoolean("internal"),
          frame.nullableString("editorLocation"),
        )
      }
      val source = if (json.isNull("source")) null else {
        val source = json.getJSONObject("source")
        val tokens = source.getJSONArray("tokens").arrays().map { line ->
          line.objects().map { token -> ErrorToken(token.getString("text"), token.getInt("light"), token.getInt("dark")) }
        }
        ErrorSource(
          source.getString("fileName"),
          source.getString("code"),
          source.getInt("firstLine"),
          source.getInt("line"),
          source.getInt("column"),
          source.nullableString("editorLocation"),
          tokens,
        )
      }
      return ErrorSymbolication(json.getString("message"), frames, source)
    }
  }
}

internal class ErrorReport(val message: String, val title: String) {
  val id: UUID = UUID.randomUUID()
  var source: ErrorSource? = null
  var symbolicatedMessage: String? = null
  var occurrences = 1
  var frames: List<ErrorStackFrame> = emptyList()

  val displayMessage: String get() = symbolicatedMessage ?: message
  val isWarning: Boolean get() = title.endsWith("Warning")

  fun apply(result: ErrorSymbolication) {
    source = result.source
    symbolicatedMessage = result.message
    frames = result.frames
  }

  fun accentColor(style: DevStyle): Int = if (isWarning) style.yellow else style.pink

  val summary: String
    get() {
      val text = displayMessage.lines().takeWhile { it.trim().startsWith("at ") == false }.joinToString("\n").trim()
      // The title already says whether it's an error or a warning.
      val name = listOf("Error: ", "Warning: ").firstOrNull { text.startsWith(it) } ?: return text
      return text.removePrefix(name)
    }
}

private fun JSONArray.objects(): List<JSONObject> = List(length()) { index -> getJSONObject(index) }

private fun JSONArray.arrays(): List<JSONArray> = List(length()) { index -> getJSONArray(index) }

private fun JSONObject.nullableString(name: String): String? = if (isNull(name)) null else getString(name)
