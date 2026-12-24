import { describe, expect, it } from 'nitro-ui-harness'

describe('process.env', () => {
  it("has the public values from the app's .env file", () => {
    expect(process.env.NITRO_PUBLIC_EXAMPLE_GREETING).toBe('Hello from .env')
  })

  it('names the build mode', () => {
    expect(process.env.NODE_ENV).toBe('development')
  })
})
