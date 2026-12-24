import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { walk } from 'oxc-walker'
import { RolldownMagicString, type Plugin } from 'rolldown'
import type { ESTree } from 'rolldown/utils'
import type { BundlerPluginFactory } from 'nitro-ui-bundler'

type Lang = 'js' | 'jsx' | 'ts' | 'tsx'
const weights = new Set([100, 200, 300, 400, 500, 600, 700])
const styles = new Set(['outlined', 'rounded', 'sharp'])
const symbolNamePattern = /^[a-z0-9_]+$/

interface SymbolRequest {
  name: string
  fill: boolean
  weight: number
  style: string
}

/**
 * Replaces each `{ materialSymbol: 'name' }` image source with an import of the icon's SVG,
 * so the build packages only the icons the app uses, as vectors on both platforms.
 */
const materialSymbols: BundlerPluginFactory = (context) => {
  // Widget extensions draw symbols natively and cannot load renderer image assets.
  if (context.target === 'widget') return null

  // Each weight is its own package. 400 ships with this one; the app installs the others it uses.
  const packageDirectories = new Map<number, string>()
  function packageDirectory(weight: number): string | undefined {
    const known = packageDirectories.get(weight)
    if (known !== undefined) return known
    const specifier = `@material-symbols/svg-${weight}/package.json`
    let manifest: string
    try {
      manifest = Bun.resolveSync(specifier, context.root)
    } catch {
      try {
        manifest = Bun.resolveSync(specifier, import.meta.dir)
      } catch {
        return undefined
      }
    }
    const directory = dirname(manifest)
    packageDirectories.set(weight, directory)
    return directory
  }

  const plugin: Plugin = {
    name: 'material-symbols',
    transform: {
      filter: { code: 'materialSymbol', moduleType: ['js', 'jsx', 'ts', 'tsx'] },
      handler(code, _id, meta) {
        const lang = parseLang(meta.moduleType)
        if (lang === undefined) return null
        let program: ESTree.Program
        try {
          program = this.parse(code, { lang: lang })
        } catch {
          // Rolldown parses the module next and reports the syntax error with its location.
          return null
        }
        const pluginContext = this
        const fail: (message: string, position: number) => never = (message, position) => pluginContext.error(message, position)
        const output = new RolldownMagicString(code)
        const imports = new Map<string, string>()
        walk(program, {
          enter(node) {
            if (node.type !== 'ObjectExpression' || !hasMaterialSymbolKey(node)) return
            const request = readRequest(node, (message) => fail(message, node.start))
            if (!symbolNamePattern.test(request.name)) {
              fail(`There is no Material Symbol named "${request.name}". Find names at https://fonts.google.com/icons.`, node.start)
            }
            const directory = packageDirectory(request.weight)
            if (directory === undefined) {
              fail(`Material Symbols with weight ${request.weight} need the @material-symbols/svg-${request.weight} package. Add it to the app's dependencies.`, node.start)
            }
            const filename = request.fill ? `${request.name}-fill.svg` : `${request.name}.svg`
            const path = join(directory, request.style, filename)
            if (!existsSync(path)) {
              fail(`There is no Material Symbol named "${request.name}". Find names at https://fonts.google.com/icons.`, node.start)
            }
            let local = imports.get(path)
            if (local === undefined) {
              local = `__materialSymbol${imports.size}`
              imports.set(path, local)
            }
            output.overwrite(node.start, node.end, local)
            this.skip()
          },
        })
        if (imports.size === 0) return null
        const declarations = Array.from(imports, ([path, local]) => `import ${local} from ${JSON.stringify(path)};`)
        // One line, so the source map keeps every original line where it was.
        output.prepend(declarations.join(' '))
        return { code: output }
      },
    },
  }
  return plugin
}

export default materialSymbols

function parseLang(moduleType: string): Lang | undefined {
  switch (moduleType) {
    case 'js':
    case 'jsx':
    case 'ts':
    case 'tsx':
      return moduleType
    default:
      return undefined
  }
}

function propertyName(key: ESTree.PropertyKey): string | undefined {
  if (key.type === 'Identifier') return key.name
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value
  return undefined
}

function hasMaterialSymbolKey(node: ESTree.ObjectExpression): boolean {
  return node.properties.some(property => property.type === 'Property' && !property.computed && propertyName(property.key) === 'materialSymbol')
}

function readRequest(node: ESTree.ObjectExpression, fail: (message: string) => never): SymbolRequest {
  const request: SymbolRequest = { name: '', fill: false, weight: 400, style: 'outlined' }
  for (const property of node.properties) {
    if (property.type !== 'Property' || property.computed || property.kind !== 'init' || property.method) {
      fail('Write a Material Symbol source as an object literal with only materialSymbol, fill, weight and style, so the build can include the icon.')
    }
    const key = propertyName(property.key)
    const value = property.value
    const literal = value.type === 'Literal' ? value.value : undefined
    switch (key) {
      case 'materialSymbol':
        if (typeof literal !== 'string') fail('Pass the Material Symbol name as a string literal, such as { materialSymbol: \'star\' }, so the build can include the icon.')
        request.name = literal
        break
      case 'fill':
        if (typeof literal !== 'boolean') fail('Pass fill as true or false directly, so the build can include the icon.')
        request.fill = literal
        break
      case 'weight':
        if (typeof literal !== 'number' || !weights.has(literal)) fail('Pass weight as a number literal: 100, 200, 300, 400, 500, 600 or 700.')
        request.weight = literal
        break
      case 'style':
        if (typeof literal !== 'string' || !styles.has(literal)) fail('Pass style as \'outlined\', \'rounded\' or \'sharp\'.')
        request.style = literal
        break
      default:
        fail(`A Material Symbol source doesn't accept "${key ?? 'this property'}". Use materialSymbol, fill, weight and style.`)
    }
  }
  return request
}
