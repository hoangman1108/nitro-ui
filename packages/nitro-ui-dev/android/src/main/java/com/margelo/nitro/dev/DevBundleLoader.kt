package com.margelo.nitro.dev

import android.content.Context
import com.margelo.nitroui.runtime.BundleStore
import com.margelo.nitroui.runtime.StoredBundle
import java.io.EOFException
import java.io.File
import java.io.IOException
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.Future
import org.json.JSONObject

/**
 * Loads Debug scripts into local files so Hermes can map them without a JS string copy.
 *
 * It keeps the last bundle each server sent. A cold start asks the server for the version of each file. It runs the
 * stored bundle without downloading when every file is current, downloads only the files that changed otherwise, and
 * runs the stored bundle as an offline bundle when the server doesn't answer.
 */
internal class DevBundleLoader(context: Context) {
  private companion object {
    // The manifest never waits for a build, so a healthy server answers in milliseconds. Refused connections fail at
    // once; this bounds addresses that drop packets, such as a LAN IP that changed.
    const val MANIFEST_TIMEOUT = 2_000
  }

  /** [version] is the response's ETag, without quotes. */
  private class Response(val status: Int, val version: String?)

  private val store: BundleStore
  // Downloads a bundle's files at once.
  private val fileDownloads = Executors.newCachedThreadPool()

  init {
    val directory = context.cacheDir.resolve("NitroUIDev")
    // Bundles saved before the store existed have no versions to check against the server.
    directory.resolve("Bundles").deleteRecursively()
    directory.resolve("Downloads").deleteRecursively()
    store = BundleStore(directory.resolve("Store"), BundleStore.appBuild(context))
    // No runtime maps staged files yet, so downloads an earlier load never stored can go.
    store.removeStagingFolders()
  }

  /** Every server's stored bundle, newest first. */
  fun storedBundles(): List<StoredBundle> = store.all()

  fun load(serverURL: String): DevBundleLoad {
    val stored = store.current(serverURL)
    val versions = try {
      currentVersions(serverURL, stored)
    } catch (error: IOException) {
      return openOffline(serverURL, stored, error)
    }
    val unchanged = DevBundleFile.entries.filter { file ->
      versions[file.fileName] != null && versions[file.fileName] == stored?.versions?.get(file.fileName)
    }
    if (stored != null && unchanged.size == DevBundleFile.entries.size) {
      return DevBundleLoad.Ready(serverURL, stored.file(DevBundleFile.CLIENT), stored.file(DevBundleFile.APP), DevBundleOrigin.Stored(stored))
    }
    // The server answered, so a failed download is reported instead of running the stored bundle.
    return download(serverURL, unchanged, stored)
  }

  /**
   * Stores downloaded files once the app has run them. A stored bundle that ran is marked as running on this build, so
   * it can run offline after a native rebuild.
   */
  fun save(load: DevBundleLoad.Ready) {
    when (val origin = load.origin) {
      is DevBundleOrigin.Stored -> store.markRunsOnThisBuild(origin.bundle)
      is DevBundleOrigin.Offline -> Unit
      is DevBundleOrigin.Downloaded -> {
        val download = origin.download
        val bundleID = load.bundleID
        // An older dev server sends no versions, so its bundle isn't stored.
        if (bundleID == null || DevBundleFile.entries.any { file -> file.fileName !in download.versions }) return
        store.install(download.staging, bundleID, load.serverURL, download.versions, download.reused)
      }
    }
  }

  /**
   * The version of each file the server would send now. A 304 means every stored file is current. A file left out has
   * an unknown version, as on an older dev server.
   */
  private fun currentVersions(serverURL: String, stored: StoredBundle?): Map<String, String> {
    val connection = URL("$serverURL/manifest?platform=android").openConnection() as HttpURLConnection
    connection.connectTimeout = MANIFEST_TIMEOUT
    connection.readTimeout = MANIFEST_TIMEOUT
    connection.useCaches = false
    if (stored != null) connection.setRequestProperty("If-None-Match", "\"${stored.id}\"")
    try {
      return when (connection.responseCode) {
        HttpURLConnection.HTTP_NOT_MODIFIED -> stored?.versions.orEmpty()
        HttpURLConnection.HTTP_OK -> {
          val manifest = runCatching { JSONObject(connection.inputStream.bufferedReader().use { it.readText() }) }.getOrNull()
            ?: return emptyMap()
          runCatching {
            val versions = manifest.getJSONObject("versions")
            versions.keys().asSequence().associateWith { name -> versions.getString(name) }
          }.getOrDefault(emptyMap())
        }
        // An older dev server answers 404.
        else -> emptyMap()
      }
    } catch (error: IOException) {
      if (isUnreachable(error)) throw error
      // The download reports any other failure.
      return emptyMap()
    } finally {
      connection.disconnect()
    }
  }

  private fun download(serverURL: String, unchanged: List<DevBundleFile>, stored: StoredBundle?): DevBundleLoad {
    val staging = store.makeStagingFolder()
    val reused = if (stored == null) emptyMap() else unchanged.associateWith { file -> stored.file(file) }
    fun location(file: DevBundleFile) = reused[file] ?: staging.resolve(file.fileName)

    // The files download at once.
    val pending = DevBundleFile.entries.filter { file -> file !in reused }
      .associateWith { file -> fileDownloads.submit<Response> { fetch(serverURL, file, staging.resolve(file.fileName)) } }
    val responses = pending.mapValues { (_, response) -> await(response) }

    val client = responses[DevBundleFile.CLIENT]
    if (client != null && client.status != HttpURLConnection.HTTP_OK) {
      throw IOException("$serverURL/${DevBundleFile.CLIENT.fileName} returned HTTP ${client.status}")
    }
    val app = responses[DevBundleFile.APP]
    // The dev server answers a failed build with HTTP 500 and a JSON description.
    if (app != null && app.status == HttpURLConnection.HTTP_INTERNAL_ERROR) {
      val error = JSONObject(location(DevBundleFile.APP).readText())
      return DevBundleLoad.BuildError(serverURL, location(DevBundleFile.CLIENT), error.getString("title"), error.getString("message"))
    }
    if (app != null && app.status != HttpURLConnection.HTTP_OK) {
      throw IOException("$serverURL/${DevBundleFile.APP.fileName} returned HTTP ${app.status}")
    }

    val versions = buildMap {
      for (file in reused.keys) stored?.versions?.get(file.fileName)?.let { version -> put(file.fileName, version) }
      for ((file, response) in responses) response.version?.let { version -> put(file.fileName, version) }
    }
    val download = DevBundleDownload(staging, versions, reused.mapKeys { (file, _) -> file.fileName })
    return DevBundleLoad.Ready(serverURL, location(DevBundleFile.CLIENT), location(DevBundleFile.APP), DevBundleOrigin.Downloaded(download))
  }

  /** Runs the stored bundle when the server can't be reached and the bundle runs on this build. */
  private fun openOffline(serverURL: String, stored: StoredBundle?, error: IOException): DevBundleLoad {
    if (stored == null || store.runsOnThisBuild(stored) == false) throw error
    return DevBundleLoad.Ready(serverURL, stored.file(DevBundleFile.CLIENT), stored.file(DevBundleFile.APP), DevBundleOrigin.Offline(stored))
  }

  private fun fetch(serverURL: String, file: DevBundleFile, destination: File): Response {
    // The app bundle can wait for a build, while the client is ready at once.
    val (url, timeout) = when (file) {
      DevBundleFile.CLIENT -> URL("$serverURL/${file.fileName}") to 8_000
      DevBundleFile.APP -> URL("$serverURL/${file.fileName}?platform=android") to 60_000
    }
    val connection = url.openConnection() as HttpURLConnection
    connection.connectTimeout = timeout
    connection.readTimeout = timeout
    connection.useCaches = false
    try {
      val status = connection.responseCode
      val body = if (status < 400) connection.inputStream else connection.errorStream
      body.use { input -> destination.outputStream().use { output -> input.copyTo(output) } }
      return Response(status, connection.getHeaderField("ETag")?.removePrefix("W/")?.trim('"'))
    } finally {
      connection.disconnect()
    }
  }

  private fun await(response: Future<Response>): Response =
    try {
      response.get()
    } catch (error: ExecutionException) {
      throw error.cause as? IOException ?: IOException(error.cause)
    }

  // The errors that mean the server can't be reached. `adb reverse` without a server closes the connection right away,
  // which HttpURLConnection reports as an IOException caused by an EOFException.
  private fun isUnreachable(error: IOException): Boolean =
    error is ConnectException || error is SocketTimeoutException || error is UnknownHostException ||
      error is NoRouteToHostException || error.cause is EOFException
}
