package com.margelo.nitroui.gradle

import com.android.build.api.artifact.SingleArtifact
import com.android.build.api.dsl.ApplicationExtension
import com.android.build.api.variant.ApplicationAndroidComponentsExtension
import com.android.build.api.variant.BuildConfigField
import com.android.build.api.variant.LibraryAndroidComponentsExtension
import com.google.gson.Gson
import com.google.gson.GsonBuilder
import java.io.File
import java.io.Serializable
import org.gradle.api.JavaVersion
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.api.file.FileTreeElement
import org.gradle.api.specs.Spec
import org.jetbrains.kotlin.gradle.dsl.KotlinAndroidProjectExtension

class NitroUIAppPlugin : Plugin<Project> {
  override fun apply(project: Project) {
    project.pluginManager.withPlugin("com.android.application") {
      configureApp(project)
    }
    project.pluginManager.withPlugin("com.android.library") {
      configureRuntime(project)
    }
  }

  private fun configDirectory(project: Project): File {
    val configuredPath = project.extensions.extraProperties.get("nitroUIConfigDirectory")
    val configPath = requireNotNull(configuredPath)
    return project.file(configPath)
  }

  private fun readConfiguration(configDirectory: File): AppConfiguration {
    val configurationFile = File(configDirectory, "packages.json")
    val reader = configurationFile.reader()
    val gson = Gson()
    return reader.use { gson.fromJson(it, AppConfiguration::class.java) }
  }

  private fun configureApp(project: Project) {
    val configDirectory = configDirectory(project)
    val config = readConfiguration(configDirectory)
    val applicationRoot = project.file(config.projectRoot)
    val cliFile = File(config.cliDirectory, "src/cli.ts")
    val abiProperty = project.providers.gradleProperty("nitroUIAbis")
    val abiList = abiProperty.getOrElse("arm64-v8a,x86_64")
    val abis = abiList.split(',')
    val android = project.extensions.getByType(ApplicationExtension::class.java)
    android.defaultConfig.ndk.abiFilters.addAll(abis)
    val sharedLibraries = listOf("**/libc++_shared.so", "**/libfbjni.so")
    android.packaging.jniLibs.pickFirsts.addAll(sharedLibraries)
    android.androidResources.noCompress.add("main.js")
    android.compileOptions.sourceCompatibility = JavaVersion.VERSION_17
    android.compileOptions.targetCompatibility = JavaVersion.VERSION_17
    val kotlin = project.extensions.getByType(KotlinAndroidProjectExtension::class.java)
    kotlin.jvmToolchain(17)
    // Public `.env` values reach native code as BuildConfig fields and manifest placeholders.
    android.buildFeatures.buildConfig = true
    val components = project.extensions.getByType(ApplicationAndroidComponentsExtension::class.java)
    val selector = components.selector()
    val variants = selector.all()
    components.onVariants(variants) { variant ->
      val capitalized = variant.name.replaceFirstChar { it.uppercase() }
      val environment = project.providers.of(NitroUIEnvironment::class.java) { source ->
        source.parameters.bun.set(config.bun)
        source.parameters.cli.set(cliFile.absolutePath)
        source.parameters.root.set(applicationRoot.absolutePath)
        source.parameters.production.set(bundlesForProduction(android, variant.buildType, variant.debuggable))
        if (config.envFile != null) source.parameters.envFile.set(config.envFile)
      }
      // Gson writes JSON string literals, which are also valid Java string literals.
      val literals = GsonBuilder().disableHtmlEscaping().create()
      val fields = environment.map { values ->
        values.mapValues { (_, value) ->
          val field: BuildConfigField<out Serializable> = BuildConfigField("String", literals.toJson(value), null)
          field
        }
      }
      variant.buildConfigFields?.putAll(fields)
      variant.manifestPlaceholders.putAll(environment)
      val apkDirectory = variant.artifacts.get(SingleArtifact.APK)
      val artifactLoader = variant.artifacts.getBuiltArtifactsLoader()
      val metadataFile = File(configDirectory, "apks/${variant.name}.json")
      project.tasks.register("record${capitalized}NitroUIApk", NitroUIApk::class.java) { task ->
        task.dependsOn("assemble${capitalized}")
        task.inputDirectory.set(apkDirectory)
        task.loader.set(artifactLoader)
        task.outputFile.set(metadataFile)
      }
    }
  }

  /**
   * Whether the runtime library builds a production JavaScript bundle for this app build type. The runtime has only
   * debug and release build types, so another build type uses the first of its `matchingFallbacks` the runtime has.
   * Native code then gets the same `.env` mode as JavaScript, even for a debuggable build type that falls back to release.
   */
  private fun bundlesForProduction(android: ApplicationExtension, buildTypeName: String?, debuggable: Boolean): Boolean {
    val buildType = buildTypeName?.let { android.buildTypes.findByName(it) } ?: return debuggable == false
    val candidates = listOf(buildType.name) + buildType.matchingFallbacks
    val runtimeBuildType = candidates.firstOrNull { it == "debug" || it == "release" } ?: return debuggable == false
    return runtimeBuildType == "release"
  }

  private fun configureRuntime(project: Project) {
    val configDirectory = configDirectory(project)
    val config = readConfiguration(configDirectory)
    val applicationRoot = project.file(config.projectRoot)
    val components = project.extensions.getByType(LibraryAndroidComponentsExtension::class.java)
    val cliFile = File(config.cliDirectory, "src/cli.ts")
    val sourceDirectories = config.packages.values.toMutableList()
    sourceDirectories.add(config.cliDirectory)
    sourceDirectories.add(config.bundlerDirectory)
    for (module in config.modules) sourceDirectories.add(module.directory)
    val ancestors = generateSequence(applicationRoot) { it.parentFile }
    val candidateLocks = ancestors.map { File(it, "bun.lock") }
    val lockfiles = candidateLocks.filter { it.isFile }
    val fontSource = Spec<FileTreeElement> { entry ->
      val extension = entry.file.extension.lowercase()
      extension == "ttf" || extension == "otf"
    }

    components.onVariants { variant ->
      val capitalized = variant.name.replaceFirstChar { it.uppercase() }
      val production = variant.debuggable == false
      val ota = production && config.otaEnabled
      val variantName = variant.name
      val assetsDirectory = project.layout.buildDirectory.dir("generated/nitroUI/assets/${variant.name}")
      val imagesDirectory = project.layout.buildDirectory.dir("generated/nitroUI/images/${variant.name}")
      val resourcesDirectory = project.layout.buildDirectory.dir("generated/nitroUI/res/${variant.name}")
      val frameworkSource = project.layout.buildDirectory.file("generated/nitroUI/framework/${variant.name}/NitroUIFramework.c")
      val sourceMap = project.layout.buildDirectory.file("generated/nitroUI/sourcemaps/${variant.name}/main.hbc.map")
      val bundle = project.tasks.register("bundle${capitalized}JavaScript", NitroUIBundle::class.java) { task ->
        task.outputDirectory.set(assetsDirectory)
        task.imageDirectory.set(imagesDirectory)
        if (production) {
          task.frameworkSource.set(frameworkSource)
          task.outputs.file(sourceMap)
          task.inputs.files(File(config.hermescPath), File(config.shermesPath))
        }
        if (ota) {
          task.outputs.dir(project.layout.buildDirectory.dir("generated/nitroUI/framework/${variant.name}/ota"))
          task.inputs.file(File(configDirectory, "packages.json"))
          val androidNativeInputs = project.fileTree(config.androidProject) { tree ->
            tree.include(
              "build.gradle",
              "build.gradle.kts",
              "settings.gradle",
              "settings.gradle.kts",
              "gradle.properties",
              "**/build.gradle",
              "**/build.gradle.kts",
              "**/proguard-rules.pro",
              "**/AndroidManifest.xml",
              "**/*.kt",
              "**/*.java",
              "**/*.c",
              "**/*.cpp",
              "**/*.h",
              "**/*.hpp",
              "**/*.cmake",
              "**/CMakeLists.txt",
            )
            tree.exclude("**/build/**", ".gradle/**")
          }
          task.inputs.files(androidNativeInputs)
        }
        task.workingDir(applicationRoot)
        task.executable(config.bun)
        for (lockfile in lockfiles) {
          task.inputs.file(lockfile)
          val patches = File(lockfile.parentFile, "patches")
          val patchFiles = project.fileTree(patches)
          task.inputs.files(patchFiles)
        }
        task.inputs.property("production", production)
        // The OTA channel is baked into Release builds, so a new channel must rebundle.
        if (ota) task.inputs.property("otaChannel", System.getenv("NITRO_OTA_CHANNEL") ?: "")
        task.inputs.property("bun", config.bun)
        task.inputs.property("applicationRoot", applicationRoot.absolutePath)
        task.inputs.property("envFile", config.envFile ?: "")
        if (config.envFile != null) task.inputs.file(config.envFile)
        val appSources = project.fileTree(applicationRoot) { tree ->
          tree.include("**/*.ts", "**/*.tsx", "**/*.js", "**/*.cjs", "**/*.mjs", "**/*.json", "**/*.css", "**/*.svg", "**/*.png", "**/*.jpg", "**/*.jpeg", "**/*.webp")
          tree.include(fontSource)
          tree.include(".env", ".env.*")
          tree.exclude("node_modules/**", ".nitro/**", "android/**", "ios/**", ".git/**")
        }
        task.inputs.files(appSources)
        for (directory in sourceDirectories) {
          val sources = project.fileTree(directory) { tree ->
            tree.include("src/**", "Generated/*.ts", "nitrogen/generated/shared/javascript/**", "package.json")
            if (ota) {
              tree.include(
                "nitro.json",
                "CMakeLists.txt",
                "android/**",
                "cpp/**",
                "Sources/**",
                "Generated/**",
                "include/**",
                "nitrogen/generated/android/**",
                "nitrogen/generated/shared/**",
                "third-party/**",
              )
              tree.exclude("**/build/**", "android/.gradle/**")
            }
            tree.include(fontSource)
          }
          task.inputs.files(sources)
        }
        task.doFirst {
          val assets = task.outputDirectory.get().asFile
          val images = task.imageDirectory.get().asFile
          val destination = File(assets, "main.js")
          val arguments = mutableListOf(
            cliFile.absolutePath, "bundle", "--root", applicationRoot.absolutePath,
            "--output", destination.absolutePath, "--android-assets-dir", images.absolutePath, "--platform", "android",
          )
          if (config.envFile != null) {
            arguments.add("--env-file")
            arguments.add(config.envFile)
          }
          if (production) {
            val framework = task.frameworkSource.get().asFile
            arguments.add("--release")
            arguments.add("--static-framework-output")
            arguments.add(framework.absolutePath)
            arguments.add("--sourcemap-output")
            arguments.add(sourceMap.get().asFile.absolutePath)
          }
          if (ota) {
            arguments.add("--build-configuration")
            arguments.add(variantName)
          }
          task.setArgs(arguments)
        }
      }
      if (production) {
        val nativeBuild = checkNotNull(variant.externalNativeBuild)
        val frameworkArgument = frameworkSource.map { "-DNITRO_UI_FRAMEWORK_SOURCE=${it.asFile.absolutePath}" }
        nativeBuild.arguments.add(frameworkArgument)
        variant.lifecycleTasks.registerPreBuild(bundle)
      }
      val assets = checkNotNull(variant.sources.assets) { "NitroUI requires Android assets." }
      assets.addGeneratedSourceDirectory(bundle) { it.outputDirectory }
      val imageInput = bundle.flatMap { it.imageDirectory }
      val images = project.tasks.register("generate${capitalized}NitroUIImages", NitroUIImages::class.java) { task ->
        task.inputDirectory.set(imageInput)
        task.outputDirectory.set(resourcesDirectory)
      }
      val resources = checkNotNull(variant.sources.res) { "NitroUI requires Android resources." }
      resources.addGeneratedSourceDirectory(images) { it.outputDirectory }
    }
  }
}

private data class AppConfiguration(
  val projectRoot: String,
  val androidProject: String,
  val otaEnabled: Boolean,
  val cliDirectory: String,
  val bundlerDirectory: String,
  val bun: String,
  val hermescPath: String,
  val shermesPath: String,
  val packages: Map<String, String>,
  val modules: List<AppModule>,
  /** Set by `nitro-ui prepare --env-file` to replace the `.env` files in the app root. */
  val envFile: String?,
)

private data class AppModule(val directory: String)
