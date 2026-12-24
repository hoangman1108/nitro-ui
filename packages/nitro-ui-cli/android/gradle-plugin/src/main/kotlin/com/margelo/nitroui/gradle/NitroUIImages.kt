package com.margelo.nitroui.gradle

import com.android.ide.common.vectordrawable.Svg2Vector
import java.io.File
import org.gradle.api.DefaultTask
import org.gradle.api.GradleException
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.tasks.InputDirectory
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.TaskAction

abstract class NitroUIImages : DefaultTask() {
  @get:InputDirectory abstract val inputDirectory: DirectoryProperty
  @get:OutputDirectory abstract val outputDirectory: DirectoryProperty

  @TaskAction fun generate() {
    val input = inputDirectory.get().asFile
    val output = outputDirectory.get().asFile
    project.delete(output)
    project.copy { copy ->
      copy.from(input) { source -> source.include("drawable-*/**", "font/**") }
      copy.into(output)
    }
    // The native renderer resolves bundled assets by name at runtime, and so does code that uses app plugins' resources.
    val keep = sortedSetOf("@drawable/nitro_image_*", "@drawable/nitro_webp_*", "@font/nitro_font_*")
    val copied = project.fileTree(output) { tree -> tree.include("drawable-*/*", "font/*") }
    for (file in copied.files) {
      val name = file.name.substringBefore('.')
      if (name.startsWith("nitro_")) continue
      val type = if (file.parentFile.name == "font") "font" else "drawable"
      keep.add("@$type/$name")
    }
    val raw = File(output, "raw")
    raw.mkdirs()
    val keepFile = File(raw, "com_margelo_nitroui_assets.xml")
    keepFile.writeText(
      """
      <resources xmlns:tools="http://schemas.android.com/tools"
          tools:keep="${keep.joinToString(",")}" />
      """.trimIndent(),
    )
    val drawables = File(output, "drawable")
    drawables.mkdirs()
    val vectorDirectory = File(input, "svg")
    val vectors = project.fileTree(vectorDirectory) { tree -> tree.include("*.svg") }
    val sources = vectors.files.sortedBy { it.name }
    for (source in sources) {
      val destination = File(drawables, "${source.nameWithoutExtension}.xml")
      val stream = destination.outputStream()
      stream.use {
        val path = source.toPath()
        val diagnostics = Svg2Vector.parseSvgToXml(path, it)
        if (diagnostics.isBlank() == false) throw GradleException("Cannot convert ${source.name}:\n$diagnostics")
      }
    }
  }
}
