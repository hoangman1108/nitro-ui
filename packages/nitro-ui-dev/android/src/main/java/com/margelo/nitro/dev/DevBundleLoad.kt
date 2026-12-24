package com.margelo.nitro.dev

import com.margelo.nitroui.runtime.StoredBundle
import java.io.File

/** The scripts of a Debug bundle. */
internal enum class DevBundleFile(val fileName: String) {
  CLIENT("client.js"),
  APP("app.js"),
  ;

  companion object {
    /** The bundle's ID is its app script's version, which also covers the client. */
    fun bundleID(versions: Map<String, String>): String? = versions[APP.fileName]
  }
}

internal fun StoredBundle.file(file: DevBundleFile): File = this.file(file.fileName)

/** Where a ready bundle's scripts came from. */
sealed interface DevBundleOrigin {
  /** The stored bundle, which the server confirmed is current. */
  class Stored(val bundle: StoredBundle) : DevBundleOrigin

  /** The stored bundle, because the server didn't answer. */
  class Offline(val bundle: StoredBundle) : DevBundleOrigin

  /** Files downloaded into a staging folder, stored once the app has run them. */
  class Downloaded(val download: DevBundleDownload) : DevBundleOrigin
}

/** Files downloaded into a staging folder of the bundle store. */
class DevBundleDownload(
  val staging: File,
  /** The version of each file. An older dev server sends none, so its bundle isn't stored. */
  val versions: Map<String, String>,
  /** Files the download skipped because the stored bundle has them. */
  val reused: Map<String, File>,
)

/** The scripts a Debug runtime runs, from the server or from the bundle stored for it. */
sealed interface DevBundleLoad {
  val serverURL: String
  val client: File

  /** Missing for a build error, and for a download from an older dev server, which sends no versions. */
  val bundleID: String?
  val isOffline: Boolean

  class Ready(override val serverURL: String, override val client: File, val app: File, val origin: DevBundleOrigin) : DevBundleLoad {
    override val bundleID: String?
      get() = when (origin) {
        is DevBundleOrigin.Stored -> origin.bundle.id
        is DevBundleOrigin.Offline -> origin.bundle.id
        is DevBundleOrigin.Downloaded -> DevBundleFile.bundleID(origin.download.versions)
      }

    override val isOffline: Boolean get() = origin is DevBundleOrigin.Offline
  }

  class BuildError(override val serverURL: String, override val client: File, val title: String, val message: String) :
    DevBundleLoad {
    override val bundleID: String? get() = null
    override val isOffline: Boolean get() = false
  }
}
