import type { ESTree } from 'rolldown/utils'

/** Returns the name of a property key written as an identifier or a string, such as `ios` or `'ios'`. */
export function propertyName(key: ESTree.PropertyKey) {
  if (key.type === 'Identifier') return key.name
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value
  return undefined
}
