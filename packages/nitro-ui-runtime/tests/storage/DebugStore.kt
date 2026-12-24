package com.margelo.nitroui.runtime

import java.io.File

fun main(args: Array<String>) {
  val root = File(args.single(), "Store")
  val store = BundleStore(root, "first")
  val server = "http://localhost:8081"
  for (id in listOf("one", "two", "three", "three")) {
    val staging = store.makeStagingFolder()
    staging.resolve("app.js").writeText(id)
    val old = store.current(server)
    val reused = mutableMapOf<String, File>()
    if (old == null) {
      staging.resolve("client.js").writeText(id)
    } else {
      reused["client.js"] = old.file("client.js")
    }
    val versions = mapOf("app.js" to id, "client.js" to "one")
    store.install(staging, id, server, versions, reused)
    val reopened = BundleStore(root, "first")
    val bundle = checkNotNull(reopened.current(server))
    check(reopened.runsOnThisBuild(bundle))
    check(bundle.id == id && bundle.versions == versions)
    check(bundle.file("client.js").readText() == "one")
    if (id == "three") {
      val source = checkNotNull(bundle.directory.parentFile)
      check(!source.resolve("one").exists())
      check(source.resolve("two").isDirectory)
    }
  }
  val updated = BundleStore(root, "second")
  val saved = checkNotNull(updated.current(server))
  check(!updated.runsOnThisBuild(saved))
  updated.markRunsOnThisBuild(saved)
  val refreshed = checkNotNull(updated.current(server))
  check(updated.runsOnThisBuild(refreshed))
  check(store.current("http://localhost:8082") == null)
  val orphan = store.makeStagingFolder()
  store.removeStagingFolders()
  check(!orphan.exists())
}
