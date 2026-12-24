import type { ESTree } from 'rolldown/utils'

/** The value inside parentheses and TypeScript assertions, such as `globalThis` in `(globalThis as Polyfilled)`. */
export function withoutTypes(node: ESTree.Node): ESTree.Node {
  switch (node.type) {
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return withoutTypes(node.expression)
    default:
      return node
  }
}
