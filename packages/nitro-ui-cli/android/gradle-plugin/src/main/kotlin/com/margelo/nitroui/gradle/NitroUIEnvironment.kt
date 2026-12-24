package com.margelo.nitroui.gradle

import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import java.io.ByteArrayOutputStream
import javax.inject.Inject
import org.gradle.api.provider.Property
import org.gradle.api.provider.ValueSource
import org.gradle.api.provider.ValueSourceParameters
import org.gradle.process.ExecOperations

/**
 * The app's public `.env` values for one build mode. It runs `nitro-ui env` so Gradle and the JavaScript bundle read
 * the files with the same loader. Gradle obtains it again on every build, so edits to `.env` files take effect.
 */
abstract class NitroUIEnvironment : ValueSource<Map<String, String>, NitroUIEnvironment.Parameters> {
  interface Parameters : ValueSourceParameters {
    val bun: Property<String>
    val cli: Property<String>
    val root: Property<String>
    val production: Property<Boolean>
    /** Replaces the `.env` files in the app root when set. */
    val envFile: Property<String>
  }

  @get:Inject abstract val execOperations: ExecOperations

  override fun obtain(): Map<String, String> {
    val output = ByteArrayOutputStream()
    val arguments = mutableListOf(parameters.cli.get(), "env", "--root", parameters.root.get())
    if (parameters.production.get()) arguments.add("--release")
    val envFile = parameters.envFile.orNull
    if (envFile != null) arguments.addAll(listOf("--env-file", envFile))
    execOperations.exec { spec ->
      spec.executable(parameters.bun.get())
      spec.args(arguments)
      spec.workingDir(parameters.root.get())
      spec.standardOutput = output
    }
    val json = output.toString(Charsets.UTF_8)
    val type = object : TypeToken<Map<String, String>>() {}.type
    val values: Map<String, String> = Gson().fromJson(json, type)
    return HashMap(values)
  }
}
