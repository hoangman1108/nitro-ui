import type { Plugin } from 'rolldown'

// Entries that install globals when they are imported.
const runtimeEntries = new Set(['nitro-ui-runtime', 'nitro-ui-runtime/core', 'nitro-networking/globals'])

/** The dev client installs the runtime before app.js runs, so a second copy would replace its console. */
export const clientRuntime: Plugin = {
  name: 'client-runtime',
  resolveId(source) {
    return runtimeEntries.has(source) ? '\0client-runtime' : null
  },
  load(id) {
    return id === '\0client-runtime' ? '' : null
  },
}
