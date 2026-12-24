internal import NitroModules
public import UIKit

extension UIColor {
  public convenience init(rgba: some BinaryFloatingPoint) throws {
    guard let value = UInt32(exactly: rgba) else {
      throw RuntimeError("Invalid color \(rgba): expected an integer between 0 and 0xffffffff in 0xRRGGBBAA format.")
    }
    self.init(rgba: value)
  }

  public convenience init(rgba: UInt32) {
    self.init(red: CGFloat((rgba >> 24) & 0xff) / 255,
              green: CGFloat((rgba >> 16) & 0xff) / 255,
              blue: CGFloat((rgba >> 8) & 0xff) / 255,
              alpha: CGFloat(rgba & 0xff) / 255)
  }
}
