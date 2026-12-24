import { transform, type OxcError } from 'oxc-transform-react'
import type { Plugin } from 'rolldown'
import { parseSync } from 'rolldown/utils'
import { reactSourceFilter, stripQuery, wrapRefreshOutput } from './refreshPlugin'

export interface ReactCompilerOptions {
  /** Selects React's development JSX runtime (`react/jsx-dev-runtime`). Defaults to false. */
  development?: boolean
  /** Emits React Fast Refresh registration in the same Oxc transform pass. Defaults to false. */
  refresh?: boolean
}

function formatDiagnostic(error: OxcError): string {
  if (error.codeframe != null && error.codeframe !== '') {
    return `${error.message}\n${error.codeframe}`
  }
  return error.message
}

/** Runs the React Compiler on the app's own code. It skips files in node_modules. */
export function reactCompiler(options: ReactCompilerOptions = {}): Plugin {
  const development = options.development ?? false
  const refresh = options.refresh ?? false
  return {
    name: 'nitro-react-compiler',
    transform: {
      filter: reactSourceFilter,
      async handler(code, id) {
        const filepath = stripQuery(id)
        const result = await transform(filepath, code, {
          jsx: {
            runtime: 'automatic',
            development: development,
            refresh: refresh,
          },
          reactCompiler: true,
          sourcemap: true,
        })
        if (result.fatal) {
          // Skipping a file that doesn't parse lets Rolldown report the syntax error with its location.
          const parse = parseSync(filepath, code, { showSemanticErrors: true })
          if (parse.errors.length > 0) return
          const diagnostics = result.errors.map(formatDiagnostic).join('\n\n')
          this.error(diagnostics === '' ? 'React Compiler transform failed.' : diagnostics)
        }
        for (const error of result.errors) {
          this.warn(formatDiagnostic(error))
        }
        if (refresh) {
          return wrapRefreshOutput(id, result.code, result.map)
        }
        return {
          code: result.code,
          map: result.map,
        }
      },
    },
  }
}
