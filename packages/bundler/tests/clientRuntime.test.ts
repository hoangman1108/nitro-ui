import { expect, test } from 'bun:test'
import { rolldown } from 'rolldown'
import { clientRuntime } from '../src/clientRuntime'

test.each(['nitro-ui-runtime', 'nitro-ui-runtime/core', 'nitro-networking/globals'])('the app bundle does not install the globals of %s again', async (runtimeEntry) => {
  const bundle = await rolldown({
    input: 'app',
    plugins: [clientRuntime, {
      name: 'app',
      resolveId(source) {
        return source === 'app' ? '\0app' : null
      },
      load(id) {
        return id === '\0app' ? `import '${runtimeEntry}'\nconsole.log('app')` : null
      },
    }],
  })
  const { output } = await bundle.generate({ format: 'esm' })
  expect(output[0].moduleIds.filter((id) => id.includes('/packages/'))).toEqual([])
  expect(output[0].code).toContain("console.log(\"app\")")
})
