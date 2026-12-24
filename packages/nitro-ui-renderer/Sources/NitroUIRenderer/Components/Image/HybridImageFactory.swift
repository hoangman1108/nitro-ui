//
//  HybridImageFactory.swift
//  react-native-nitro-image
//
//  Created by Marc Rousavy on 10.06.25.
//

import Foundation
import UIKit
internal import NitroModules
internal import NitroModulesCxx

final class HybridImageFactory: HybridImageFactorySpec {

  /**
   * Create new blank Image
   */
  static func createBlankImage(width: Double, height: Double, enableAlpha: Bool, fill: Color?) throws -> any HybridImageSpec {
    // 1. Prepare image config
    let size = CGSize(width: width, height: height)
    let format = UIGraphicsImageRendererFormat()
    format.opaque = !enableAlpha
    format.scale = 1
    // 2. Create a new UIImage
    let uiImage = UIGraphicsImageRenderer(size: size, format: format).image { canvas in
      if let fill {
        // 3. If we have a fill, fill the screen with that color
        let color = fill.toUIColor()
        color.setFill()
        let wholeArea = CGRect(origin: .zero, size: size)
        canvas.fill(wholeArea)
      }
    }
    // 4. Wrap it in HybridImage
    return try HybridImage(uiImage: uiImage)
  }

  static func createBlankImageAsync(width: Double, height: Double, enableAlpha: Bool, fill: Color?) throws -> any Promise<any HybridImageSpec> {
    return .async {
      return try Self.createBlankImage(width: width, height: height, enableAlpha: enableAlpha, fill: fill)
    }
  }

  /**
   * Load Image from file path
   */
  static func loadFromFile(filePath rawFilePath: String) throws -> any HybridImageSpec {
    let filePath = rawFilePath.normalizedFilePath
    guard let uiImage = UIImage(contentsOfFile: filePath) else {
      throw RuntimeError("Failed to read image from file \"\(filePath)\"!")
    }
    return try HybridImage(uiImage: uiImage)
  }
  static func loadFromFileAsync(filePath: String) throws -> any Promise<any HybridImageSpec> {
    return .async {
      return try Self.loadFromFile(filePath: filePath)
    }
  }

  /**
   * Load Image from resources
   */
  static func loadFromResources(name: String) throws -> any HybridImageSpec {
    guard let uiImage = BundledImage.load(named: name, traits: .current) else {
      throw RuntimeError("Image \"\(name)\" cannot be found in main resource bundle!")
    }
    return try HybridImage(uiImage: uiImage)
  }
  static func loadFromResourcesAsync(name: String) throws -> any Promise<any HybridImageSpec> {
    return .async {
      return try Self.loadFromResources(name: name)
    }
  }
  static func hasResource(name: String) throws -> Bool {
    return BundledImage.hasResource(named: name, traits: .current)
  }

  /**
   * Load Image from SF Symbol Name
   */
  static func loadFromSymbol(symbolName: String, options: SymbolOptions?) throws -> any HybridImageSpec {
    let configuration = options?.toSymbolConfiguration()
    guard let uiImage = UIImage(systemName: symbolName, withConfiguration: configuration) else {
      throw RuntimeError("No Image with the symbol name \"\(symbolName)\" found!")
    }
    return try HybridImage(uiImage: uiImage)
  }

  /**
   * Load Image from the given raw ArrayBuffer data
   */
  static func loadFromRawPixelData(data: RawPixelData, allowGpu _ : Bool?) throws -> any HybridImageSpec {
    let uiImage = try UIImage(fromRawPixelData: data)
    return try HybridImage(uiImage: uiImage)
  }

  static func loadFromRawPixelDataAsync(data: RawPixelData, allowGpu: Bool?) throws -> any Promise<any HybridImageSpec> {
    let maybeBufferCopy = data.buffer.asOwning()
    let newData = RawPixelData(buffer: maybeBufferCopy,
                               width: data.width,
                               height: data.height,
                               pixelFormat: data.pixelFormat)
    return .async {
      return try Self.loadFromRawPixelData(data: newData, allowGpu: allowGpu)
    }
  }

  /**
   * Load Image from the given encoded ArrayBuffer data
   */
  static func loadFromEncodedImageData(data: ArrayBuffer) throws -> any HybridImageSpec {
    let copiedData = data.toData(copyIfNeeded: false)
    guard let uiImage = UIImage(data: copiedData) else {
      throw RuntimeError("The given ArrayBuffer could not be converted to a UIImage!")
    }
    return try HybridImage(uiImage: uiImage)
  }

  static func loadFromEncodedImageDataAsync(data: ArrayBuffer) throws -> any Promise<any HybridImageSpec> {
    let copiedData = data.toData(copyIfNeeded: true)
    return .async {
      guard let uiImage = UIImage(data: copiedData) else {
        throw RuntimeError("The given ArrayBuffer could not be converted to a UIImage!")
      }
      return try HybridImage(uiImage: uiImage)
    }
  }
}
