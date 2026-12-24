import { Linking } from 'nitro-links'
import { expect } from 'nitro-ui-harness'

const operations = 256
const unhandledURL = 'nitroui-linking-unhandled://release-harness'

export async function prepareLinkingCanOpenURL() {
  const results: boolean[] = []
  return {
    run: async () => {
      for (let operation = 0; operation < operations; operation++) {
        const handled = await Linking.canOpenURL(unhandledURL)
        results.push(handled)
      }
    },
    verify: () => {
      expect(results.length).toBe(operations)
      for (const result of results) expect(result).toBe(false)
    },
  }
}
