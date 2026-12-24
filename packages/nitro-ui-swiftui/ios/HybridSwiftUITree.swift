import Foundation
internal import NitroModules

private struct SwiftUITreeError: Error, CustomStringConvertible {
  let description: String
}

/// Holds a view tree that JavaScript described. ``SwiftUITreeView`` draws it.
final class HybridSwiftUITree: HybridSwiftUITreeSpec {
  let nodes: [SwiftUINode]
  let root: Double

  init(nodes: [SwiftUINode], root: Double) throws {
    // `flattenTree` appends children before their parent, which also prevents cycles in release builds.
    for (index, node) in nodes.enumerated() {
      let children: [Double]
      switch node {
      case .first(let stack): children = stack.children
      case .sixth(let control): children = control.children
      default: continue
      }
      for child in children {
        guard let childIndex = Int(exactly: child), childIndex >= 0, childIndex < index else {
          throw SwiftUITreeError(description: "SwiftUI node \(index) refers to child \(child), which is not before it")
        }
      }
    }
    guard let rootIndex = Int(exactly: root), nodes.indices.contains(rootIndex) else {
      throw SwiftUITreeError(description: "The SwiftUI tree's root \(root) is not one of its \(nodes.count) nodes")
    }
    self.nodes = nodes
    self.root = root
    try super.init()
  }
}
