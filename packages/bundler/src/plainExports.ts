import { walk } from 'oxc-walker'
import { RolldownMagicString } from 'rolldown'
import { parseSync, type ESTree } from 'rolldown/utils'

interface ExportGetter {
  statement: ESTree.ExpressionStatement
  name: string
  value: ESTree.Expression
}

/** A chunk-level binding that the chunk exports through at least one getter. */
interface ExportedBinding {
  getters: ExportGetter[]
  /** Where assignments to the binding start. Each one is repeated on `exports`. */
  assignments: number[]
  /** End of the last top-level declaration that gives the binding its value while the chunk is evaluated. */
  declaredBy: number
  /** Set when the binding has a write that isn't repeated on `exports`, so importers have to keep reading the binding. */
  keepsGetter: boolean
}

/**
 * Turns the export getters of a Rolldown CommonJS chunk into data properties.
 *
 * Rolldown exports each binding as `Object.defineProperty(exports, "View", { enumerable: true, get: function() { return View } })`,
 * because most bindings get their value later, when a lazy `init_*()` wrapper runs. Hermes doesn't cache reads of accessor
 * properties, so every `require_framework.View` in application bytecode takes the slow property lookup and calls the getter.
 *
 * A data property is cached. To keep it current, every assignment to an exported binding also assigns the export, as TypeScript
 * and Babel do for CommonJS: `View = value` becomes `exports.View = View = value`. A binding with a write that can't be
 * repeated this way, such as `count++` or a destructuring assignment, keeps its getter.
 *
 * An export is then visible as soon as its binding is assigned, which can be before the chunk has finished evaluating.
 */
export function plainExports(fileName: string, code: string, exportNames: string[]): string {
  // Without parentheses nodes, `(View) = value` is an assignment to an identifier like any other.
  const parsed = parseSync(fileName, code, { lang: 'js', sourceType: 'commonjs', preserveParens: false })
  const [parseError] = parsed.errors
  if (parseError !== undefined) throw new Error(`Rolldown emitted ${fileName}, which doesn't parse: ${parseError.message}`)
  const program = parsed.program

  const bindings = new Map<string, ExportedBinding>()
  const exported = new Set<string>()
  for (const statement of program.body) {
    const plain = plainExportName(statement)
    if (plain !== undefined) exported.add(plain)
    if (isModuleExportsAssignment(statement)) exported.add('default')
    const getter = exportGetter(statement, fileName)
    if (getter === undefined) continue
    exported.add(getter.name)
    // A getter that reads something other than a binding, such as another chunk's export, stays as it is.
    // Assignment to __proto__ would call the inherited setter on the loader's exports object.
    if (getter.name === '__proto__' || getter.value.type !== 'Identifier') continue
    const binding = bindings.get(getter.value.name)
    if (binding === undefined) bindings.set(getter.value.name, { getters: [getter], assignments: [], declaredBy: 0, keepsGetter: false })
    else binding.getters.push(getter)
  }
  // Everything below relies on knowing how the chunk exports each name.
  for (const name of exportNames) {
    if (!exported.has(name)) throw new Error(`Rolldown exported ${JSON.stringify(name)} from ${fileName} in a form the release bundler doesn't know. Update plainExports for this Rolldown version.`)
  }
  if (bindings.size === 0) return code

  const topLevel = new Set<ESTree.Node>(program.body)
  const tracked = new Set(bindings.keys())
  tracked.add('exports')
  tracked.add('eval')
  const scopes = chunkScopes(program, tracked)
  // `eval` and `with` can assign a binding without naming it.
  let hasDynamicScope = false
  let functionDepth = 0
  /** The exported binding `name` refers to here, unless a parameter or variable with the same name hides it. */
  const exportedBinding = (name: string, position: number) => {
    const binding = bindings.get(name)
    if (binding === undefined || scopes.isLocal(name, position)) return undefined
    return binding
  }
  const keepGetters = (target: ESTree.Node) => {
    const names = targetNames(target)
    if (names === undefined) {
      hasDynamicScope = true
      return
    }
    for (const name of names) {
      const binding = exportedBinding(name, target.start)
      if (binding !== undefined) binding.keepsGetter = true
    }
  }
  walk(program, {
    enter(node, parent) {
      switch (node.type) {
        case 'Program':
          // The chunk's own `exports` is a parameter of the function the chunk loader wraps around this code.
          if (scopes.declared.has('exports')) hasDynamicScope = true
          // Only a binding this chunk declares has all of its assignments in this code.
          for (const [name, binding] of bindings) {
            if (!scopes.declared.has(name)) binding.keepsGetter = true
          }
          break
        case 'WithStatement':
          hasDynamicScope = true
          break
        case 'CallExpression':
          // Only the global `eval` runs code in this scope. A parameter or function with that name is an ordinary call.
          if (node.callee.type === 'Identifier' && node.callee.name === 'eval' && !scopes.declared.has('eval') && !scopes.isLocal('eval', node.start)) hasDynamicScope = true
          break
        case 'AssignmentExpression': {
          if (node.left.type !== 'Identifier') {
            keepGetters(node.left)
            break
          }
          const binding = exportedBinding(node.left.name, node.left.start)
          if (binding === undefined) break
          // Inside a function with its own `exports`, such as a wrapped CommonJS module, the chunk's object is out of reach.
          if (scopes.isLocal('exports', node.start)) binding.keepsGetter = true
          else binding.assignments.push(node.start)
          break
        }
        case 'UpdateExpression':
          keepGetters(node.argument)
          break
        case 'ForInStatement':
        case 'ForOfStatement':
          if (node.left.type !== 'VariableDeclaration') keepGetters(node.left)
          break
        case 'VariableDeclaration': {
          const isLoopTarget = parent !== null && (parent.type === 'ForInStatement' || parent.type === 'ForOfStatement') && parent.left === node
          for (const declarator of node.declarations) {
            // `var name` assigns nothing. `let name` does, and the binding can't be read before it.
            if (declarator.init === null && node.kind === 'var' && !isLoopTarget) continue
            if (!topLevel.has(node)) {
              keepGetters(declarator.id)
              continue
            }
            for (const name of targetNames(declarator.id) ?? []) {
              const binding = exportedBinding(name, declarator.start)
              if (binding !== undefined) binding.declaredBy = Math.max(binding.declaredBy, node.end)
            }
          }
          break
        }
        case 'ClassDeclaration': {
          if (node.id === null) break
          const binding = exportedBinding(node.id.name, node.id.start)
          if (binding === undefined) break
          if (topLevel.has(node)) binding.declaredBy = Math.max(binding.declaredBy, node.end)
          else binding.keepsGetter = true
          break
        }
        case 'FunctionDeclaration': {
          // A top-level function declaration has its value before any statement runs. In a block of a script that
          // isn't in strict mode, it also assigns the chunk-level variable of the same name when the block runs.
          const binding = node.id === null ? undefined : bindings.get(node.id.name)
          if (binding !== undefined && functionDepth === 0 && !topLevel.has(node)) binding.keepsGetter = true
          functionDepth++
          break
        }
        case 'FunctionExpression':
        case 'ArrowFunctionExpression':
          functionDepth++
          break
      }
    },
    leave(node) {
      if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') functionDepth--
    },
  })
  if (hasDynamicScope) return code

  const output = new RolldownMagicString(code)
  for (const [local, binding] of bindings) {
    if (binding.keepsGetter) continue
    // The data property takes the binding's value where the getter was defined, so the declarations have to run first.
    if (binding.getters.some(getter => getter.statement.start < binding.declaredBy)) continue
    const targets = binding.getters.map(getter => `${exportReference(getter.name)} = `).join('')
    for (const getter of binding.getters) output.overwrite(getter.statement.start, getter.statement.end, `${exportReference(getter.name)} = ${local};`)
    for (const start of binding.assignments) output.appendLeft(start, targets)
  }
  return output.toString()
}

/** Collect declarations before looking at writes, including declarations later in the same scope. */
function chunkScopes(program: ESTree.Program, tracked: ReadonlySet<string>) {
  const declared = new Set<string>()
  const locals = new Map<string, ESTree.Node[]>()
  const lexical: ESTree.Node[] = []
  const varScopes: ESTree.Node[] = []

  function declare(name: string, scope: ESTree.Node | undefined) {
    if (!tracked.has(name)) return
    if (scope === undefined) {
      declared.add(name)
      return
    }
    const regions = locals.get(name)
    if (regions === undefined) locals.set(name, [scope])
    else regions.push(scope)
  }

  function pattern(target: ESTree.Node, scope: ESTree.Node | undefined) {
    const names = targetNames(target)
    if (names === undefined) throw new Error('Unknown binding pattern in framework chunk.')
    for (const name of names) declare(name, scope)
  }

  walk(program, {
    enter(node) {
      switch (node.type) {
        case 'FunctionDeclaration':
        case 'FunctionExpression':
        case 'ArrowFunctionExpression':
          if (node.type === 'FunctionDeclaration' && node.id !== null) declare(node.id.name, lexical.at(-1))
          if (node.type === 'FunctionExpression' && node.id !== null) declare(node.id.name, node)
          if (node.type !== 'ArrowFunctionExpression') declare('arguments', node)
          for (const param of node.params) pattern(param, node)
          // Body vars are invisible to parameter initializers, including closures created there.
          if (node.body !== null) varScopes.push(node.body)
          break
        case 'StaticBlock':
          varScopes.push(node)
          lexical.push(node)
          break
        case 'BlockStatement':
        case 'SwitchStatement':
        case 'ForStatement':
        case 'ForInStatement':
        case 'ForOfStatement':
          lexical.push(node)
          break
        case 'CatchClause':
          if (node.param !== null) pattern(node.param, node)
          break
        case 'ClassDeclaration':
          if (node.id !== null) declare(node.id.name, lexical.at(-1))
          break
        case 'ClassExpression':
          if (node.id !== null) declare(node.id.name, node)
          break
        case 'VariableDeclaration': {
          const scope = node.kind === 'var' ? varScopes.at(-1) : lexical.at(-1)
          for (const declarator of node.declarations) pattern(declarator.id, scope)
          break
        }
      }
    },
    leave(node) {
      if (lexical.at(-1) === node) lexical.pop()
      if (varScopes.at(-1) === node) varScopes.pop()
    },
  })

  function isLocal(name: string, position: number) {
    const regions = locals.get(name)
    if (regions === undefined) return false
    return regions.some(scope => {
      // Only the cases share the switch's lexical environment.
      const start = scope.type === 'SwitchStatement' ? scope.discriminant.end : scope.start
      return start <= position && position < scope.end
    })
  }
  return { declared: declared, isLocal: isLocal }
}

function exportReference(name: string) {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? `exports.${name}` : `exports[${JSON.stringify(name)}]`
}

function propertyName(key: ESTree.PropertyKey) {
  if (key.type === 'Identifier') return key.name
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value
  return undefined
}

/** Recognizes a top-level `module.exports = value`, which Rolldown emits for CommonJS default-export entry chunks. */
function isModuleExportsAssignment(statement: ESTree.Statement | ESTree.Directive) {
  if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'AssignmentExpression') return false
  const target = statement.expression.left
  if (target.type !== 'MemberExpression' || target.computed) return false
  return target.object.type === 'Identifier' && target.object.name === 'module' && target.property.type === 'Identifier' && target.property.name === 'exports'
}

/** The name of a top-level `exports.name = value`, which Rolldown emits for a binding it knows is never reassigned. */
function plainExportName(statement: ESTree.Statement | ESTree.Directive) {
  if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'AssignmentExpression') return undefined
  const target = statement.expression.left
  if (target.type !== 'MemberExpression' || target.object.type !== 'Identifier' || target.object.name !== 'exports') return undefined
  if (!target.computed && target.property.type === 'Identifier') return target.property.name
  if (target.computed && target.property.type === 'Literal' && typeof target.property.value === 'string') return target.property.value
  return undefined
}

/** Reads a top-level `Object.defineProperty(exports, name, { enumerable: true, get: function() { return value } })`. */
function exportGetter(statement: ESTree.Statement | ESTree.Directive, fileName: string): ExportGetter | undefined {
  if (statement.type !== 'ExpressionStatement' || statement.expression.type !== 'CallExpression') return undefined
  const call = statement.expression
  const callee = call.callee
  if (callee.type !== 'MemberExpression' || callee.computed || callee.object.type !== 'Identifier' || callee.object.name !== 'Object') return undefined
  if (callee.property.type !== 'Identifier' || callee.property.name !== 'defineProperty') return undefined
  const [target, key, descriptor] = call.arguments
  if (target?.type !== 'Identifier' || target.name !== 'exports') return undefined
  if (key?.type !== 'Literal' || typeof key.value !== 'string' || descriptor?.type !== 'ObjectExpression') return undefined

  let get: ESTree.Expression | undefined
  let isEnumerable = false
  for (const property of descriptor.properties) {
    if (property.type !== 'Property' || property.computed || property.kind !== 'init') return undefined
    const name = propertyName(property.key)
    if (name === 'get') get = property.value
    else if (name === 'enumerable' && property.value.type === 'Literal' && property.value.value === true) isEnumerable = true
    // Any other field changes what the export is, such as a setter.
    else if (name !== 'value' || descriptor.properties.length !== 1) return unknownExport(key.value, fileName)
  }
  // `__esModule` is defined with a value.
  if (get === undefined) return undefined
  if (get.type !== 'FunctionExpression' || get.params.length > 0 || get.async || get.generator || !isEnumerable) return unknownExport(key.value, fileName)
  const [body, ...rest] = get.body?.body ?? []
  if (body?.type !== 'ReturnStatement' || body.argument === null || rest.length > 0) return unknownExport(key.value, fileName)
  return { statement: statement, name: key.value, value: body.argument }
}

function unknownExport(name: string, fileName: string): never {
  throw new Error(`Rolldown defined the export ${JSON.stringify(name)} of ${fileName} in a form the release bundler doesn't know. Update plainExports for this Rolldown version.`)
}

/** The identifiers a declaration or assignment target assigns, or undefined for a target this doesn't read. */
function targetNames(target: ESTree.Node, names: string[] = []): string[] | undefined {
  switch (target.type) {
    case 'Identifier':
      names.push(target.name)
      return names
    // Assigns a property, not a binding.
    case 'MemberExpression':
      return names
    case 'AssignmentPattern':
      return targetNames(target.left, names)
    case 'RestElement':
      return targetNames(target.argument, names)
    case 'ArrayPattern':
      for (const element of target.elements) {
        if (element !== null && targetNames(element, names) === undefined) return undefined
      }
      return names
    case 'ObjectPattern':
      for (const property of target.properties) {
        const value = property.type === 'Property' ? property.value : property
        if (targetNames(value, names) === undefined) return undefined
      }
      return names
    default:
      return undefined
  }
}
