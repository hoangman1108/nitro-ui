import { flattenChildren, type SwiftUIElement } from './components'
import type { JSXElement } from './jsx-runtime'
import { SwiftUITree, type SwiftUIControlNode, type SwiftUINode, type SwiftUIStackNode } from './specs/SwiftUITree.nitro'

/** Nodes that refer to their children by index. */
function hasChildren(node: SwiftUINode): node is SwiftUIStackNode | SwiftUIControlNode {
  return 'children' in node
}

function isElementArray(element: JSXElement): element is ReadonlyArray<SwiftUIElement> {
  return Array.isArray(element)
}

/** Flattens an element tree into the node table native code reads. Children come before their parent. */
export function flattenTree(element: JSXElement): { nodes: SwiftUINode[]; root: number } {
  // A fragment at the root becomes a VStack, like SwiftUI's implicit stack.
  let root: SwiftUIElement
  if (isElementArray(element)) {
    root = { node: { axis: 'vertical', alignment: 'center', children: [], modifiers: {} }, children: flattenChildren(element) }
  } else {
    root = element
  }
  const nodes: SwiftUINode[] = []
  function append(current: SwiftUIElement): number {
    const children = current.children.map(append)
    let node: SwiftUINode
    if (hasChildren(current.node)) {
      node = { ...current.node, children: children }
    } else {
      node = current.node
    }
    nodes.push(node)
    return nodes.length - 1
  }
  const index = append(root)
  return { nodes: nodes, root: index }
}

/** Creates the native tree for an element, ready to hand to another Nitro module. */
export function createSwiftUITree(element: JSXElement): SwiftUITree {
  const { nodes, root } = flattenTree(element)
  return new SwiftUITree(nodes, root)
}
