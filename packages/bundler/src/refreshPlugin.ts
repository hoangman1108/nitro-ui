import type { Plugin } from 'rolldown'
import { transform } from 'rolldown/utils'

// Matches app files that can contain React components, hooks, or explicit memoization.
export const reactSourceFilter = {
  id: {
    include: /\.[tj]sx?(?:\?.*)?$/,
    exclude: /[\\/]node_modules[\\/]/,
  },
  code: /forwardRef|memo|\b(?:[A-Z]|use[A-Z0-9])/,
} as const

export function stripQuery(id: string): string {
  const queryIndex = id.indexOf('?')
  if (queryIndex === -1) return id
  return id.slice(0, queryIndex)
}

export function wrapRefreshOutput<MapType extends { mappings: string }>(
  id: string,
  code: string,
  map: MapType | undefined,
): { code: string; map: MapType | undefined } {
  if (code.includes('$RefreshReg$') === false && code.includes('$RefreshSig$') === false) {
    return { code: code, map: map }
  }
  if (map == null) throw new Error('React Refresh transform did not return a source map.')
  return {
    code: `const $RefreshReg$ = (type, name) => globalThis.__reactRefresh.register(type, ${JSON.stringify(id)} + ' ' + name);\nconst $RefreshSig$ = globalThis.__reactRefresh.createSignatureFunctionForTransform;\n${code}`,
    // The two refresh declarations precede the mapped transform output.
    map: { ...map, mappings: `;;${map.mappings}` },
  }
}

export const refreshPlugin: Plugin = {
  name: 'nitro-react-refresh',
  transform: {
    filter: reactSourceFilter,
    async handler(source, id) {
      // React uses component IDs and hook signatures to decide which state survives.
      const { code, map, errors } = await transform(stripQuery(id), source, {
        sourcemap: true,
        jsx: { runtime: 'automatic', development: true, refresh: true },
      })
      const error = errors[0]
      if (error != null) this.error(error)
      return wrapRefreshOutput(id, code, map)
    },
  },
}
