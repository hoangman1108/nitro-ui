import { ScopeTracker, walk } from 'oxc-walker'
import type { Plugin } from 'rolldown'
import type { ESTree } from 'rolldown/utils'
import { publicEnvPrefix } from './env'

const languages = ['js', 'jsx', 'ts', 'tsx'] as const

/**
 * Fails the build when code assigns or deletes `process.env.NITRO_PUBLIC_*`. The build replaces every read of a key
 * that a `.env` file sets with its value, so a write would be ignored by later reads instead of failing. A parameter or
 * variable named `process` is not the environment and may be written.
 */
export function publicEnvWrites(): Plugin {
  return {
    name: 'public-env-writes',
    transform: {
      filter: { code: publicEnvPrefix, moduleType: [...languages] },
      handler(code, _id, meta) {
        const lang = languages.find((language) => language === meta.moduleType)
        if (lang === undefined) return null
        let program: ESTree.Program
        try {
          program = this.parse(code, { lang: lang })
        } catch {
          // Rolldown parses the module next and reports the syntax error with its location.
          return null
        }
        const context = this
        const scopes = new ScopeTracker({ preserveExitedScopes: true })
        // The first walk collects every declaration, so a `var` declared later already counts.
        walk(program, { scopeTracker: scopes })
        scopes.freeze()
        walk(program, {
          scopeTracker: scopes,
          enter(node) {
            const target = writeTarget(node)
            if (target === undefined || scopes.isDeclared('process')) return
            for (const write of publicEnvTargets(target)) {
              context.error(`process.env.${write.key} can't be assigned or deleted, because the build replaces its reads with the value from the app's .env files. Use a local variable instead.`, write.start)
            }
          },
        })
        return null
      },
    },
  }
}

/** The assignment target, updated value or deleted property of a node that writes. */
function writeTarget(node: ESTree.Node): ESTree.Node | undefined {
  switch (node.type) {
    case 'AssignmentExpression':
      return node.left
    case 'UpdateExpression':
      return node.argument
    case 'UnaryExpression':
      return node.operator === 'delete' ? node.argument : undefined
    case 'ForInStatement':
    case 'ForOfStatement':
      return node.left
    default:
      return undefined
  }
}

/** The public env reads a target writes, including those inside destructuring patterns. */
function publicEnvTargets(target: ESTree.Node): { key: string; start: number }[] {
  switch (target.type) {
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
    case 'TSTypeAssertion':
      return publicEnvTargets(target.expression)
    case 'ObjectPattern':
      return target.properties.flatMap((property) => publicEnvTargets(property.type === 'Property' ? property.value : property))
    case 'ArrayPattern':
      return target.elements.flatMap((element) => element === null ? [] : publicEnvTargets(element))
    case 'AssignmentPattern':
      return publicEnvTargets(target.left)
    case 'RestElement':
      return publicEnvTargets(target.argument)
    case 'MemberExpression': {
      const key = publicEnvKey(target)
      return key === undefined ? [] : [{ key: key, start: target.start }]
    }
    default:
      return []
  }
}

/** The key of `process.env.NITRO_PUBLIC_*`, also written as `process.env['NITRO_PUBLIC_*']`. */
function publicEnvKey(node: ESTree.MemberExpression): string | undefined {
  const key = memberName(node)
  if (key === undefined || key.startsWith(publicEnvPrefix) === false) return undefined
  const env = node.object
  if (env.type !== 'MemberExpression' || memberName(env) !== 'env') return undefined
  if (env.object.type !== 'Identifier' || env.object.name !== 'process') return undefined
  return key
}

function memberName(node: ESTree.MemberExpression): string | undefined {
  if (node.computed) return node.property.type === 'Literal' && typeof node.property.value === 'string' ? node.property.value : undefined
  return node.property.type === 'Identifier' ? node.property.name : undefined
}
