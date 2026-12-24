package com.margelo.nitroui.runtime

import android.content.Context
import java.io.File
import java.io.IOException
import java.util.UUID
import org.json.JSONObject

/** A bundle in a [BundleStore]. */
class StoredBundle(
  val id: String,
  /** Where the bundle came from, such as a dev server URL. */
  val source: String,
  /** The app build the bundle runs on. Another build may lack native code the bundle calls. */
  val appBuild: String,
  /** The version of each file, so an unchanged file isn't downloaded again. */
  val versions: Map<String, String>,
  val createdAt: Long,
  val directory: File,
) {
  fun file(name: String): File = directory.resolve(name)
}

/**
 * Keeps downloaded JavaScript bundles on disk, with one current bundle for each source.
 *
 * A bundle is downloaded into a staging folder and installed by renaming that folder, so a stored bundle is either
 * complete or absent. The store keeps the previous bundle of a source while a runtime may still map its files, and
 * removes older ones. [currentAppBuild] identifies the build of the app that is running.
 */
class BundleStore(val root: File, val currentAppBuild: String) {
  companion object {
    /** Identifies this build of the app. Installing another build changes it. */
    fun appBuild(context: Context): String =
      context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime.toString()
  }

  private val stagingFolders = root.resolve("Staging")

  /** The source's current bundle, or `null` when it has none or its files are missing. */
  fun current(source: String): StoredBundle? = currentBundle(sourceFolder(source))

  /** Every source's current bundle, newest first. */
  fun all(): List<StoredBundle> =
    root.listFiles { file -> file.isDirectory && file != stagingFolders }.orEmpty()
      .mapNotNull { folder -> currentBundle(folder) }
      .sortedByDescending { it.createdAt }

  /** Whether this build of the app can run the bundle. */
  fun runsOnThisBuild(bundle: StoredBundle): Boolean = bundle.appBuild == currentAppBuild

  /** Returns a new empty folder to download a bundle into, for [install]. */
  fun makeStagingFolder(): File {
    val staging = stagingFolders.resolve(UUID.randomUUID().toString())
    if (staging.mkdirs() == false) throw IOException("Could not create $staging.")
    return staging
  }

  /** Removes downloads that were never installed. Call it before any runtime maps staged files, as at launch. */
  fun removeStagingFolders() {
    stagingFolders.deleteRecursively()
  }

  /**
   * Moves a staged bundle into place and makes it the source's current bundle. [reused] names files that weren't
   * downloaded because an earlier bundle has them, which are linked into the new one.
   */
  fun install(staging: File, id: String, source: String, versions: Map<String, String>, reused: Map<String, File> = emptyMap()) {
    require(validID(id) && staging.parentFile == stagingFolders)
    val folder = sourceFolder(source)
    val target = folder.resolve(id)
    val stored = bundle(target)
    if (stored != null) {
      // The same bundle is already stored, as after a download the manifest couldn't vouch for. It just ran on this
      // build.
      staging.deleteRecursively()
      markRunsOnThisBuild(stored)
    } else {
      for ((name, file) in reused) {
        require(validID(name))
        val destination = staging.resolve(name)
        file.copyTo(destination)
      }
      writeManifest(staging, id, source, currentAppBuild, versions, System.currentTimeMillis())
    }
    val incoming = if (stored == null) staging.path else null
    val activated = BundleFiles.activate(folder.path, id, incoming)
    if (!activated) throw IOException("Could not activate bundle $id.")
  }

  /**
   * Records that a stored bundle runs on this build, as when it ran after its source confirmed it is current. Writes
   * nothing when it already does.
   */
  fun markRunsOnThisBuild(bundle: StoredBundle) {
    if (runsOnThisBuild(bundle)) return
    writeManifest(bundle.directory, bundle.id, bundle.source, currentAppBuild, bundle.versions, bundle.createdAt)
  }

  /** Percent-encodes everything but letters and digits, so a source makes one directory name. */
  private fun sourceFolder(source: String): File =
    root.resolve(
      buildString {
        for (byte in source.toByteArray()) {
          val char = byte.toInt().toChar()
          if (char in 'a'..'z' || char in 'A'..'Z' || char in '0'..'9') append(char) else append("%%%02X".format(byte.toInt() and 0xFF))
        }
      },
    )

  private fun validID(id: String): Boolean =
    id.isNotEmpty() && id != "." && id != ".." && id != "current" && '/' !in id && '\u0000' !in id

  private fun currentName(folder: File): String? {
    val pointer = folder.resolve("current")
    if (!pointer.isFile) return null
    val name = pointer.readText()
    return name.takeIf(::validID)
  }

  private fun currentBundle(folder: File): StoredBundle? = currentName(folder)?.let { name -> bundle(folder.resolve(name)) }

  private fun bundle(directory: File): StoredBundle? {
    val manifest = directory.resolve("manifest.json").takeIf { it.isFile } ?: return null
    return runCatching {
      val json = JSONObject(manifest.readText())
      if (json.getString("id") != directory.name) return null
      val versions = json.getJSONObject("versions")
      StoredBundle(
        json.getString("id"), json.getString("source"), json.getString("appBuild"),
        versions.keys().asSequence().associateWith { versions.getString(it) }, json.getLong("createdAt"), directory,
      )
    }.getOrNull()
  }

  private fun writeManifest(directory: File, id: String, source: String, appBuild: String, versions: Map<String, String>, createdAt: Long) {
    val manifest = JSONObject()
      .put("id", id)
      .put("source", source)
      .put("appBuild", appBuild)
      .put("versions", JSONObject(versions))
      .put("createdAt", createdAt)
    val file = directory.resolve("manifest.json")
    val bytes = manifest.toString().toByteArray()
    val written = BundleFiles.write(file.path, bytes)
    if (!written) throw IOException("Could not write $file.")
  }
}

// Load only when saving after execution. Lookup and the first manifest request
// can still run before Hermes has loaded.
private object BundleFiles {
  init {
    RuntimeLibrary.load()
  }

  external fun write(file: String, contents: ByteArray): Boolean
  external fun activate(folder: String, id: String, staging: String?): Boolean
}
