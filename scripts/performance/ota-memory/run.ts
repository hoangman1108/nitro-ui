import { z } from 'zod'
import { makeFixture } from './fixture'

const args = z.tuple([z.string().min(1), z.coerce.number().int().positive().optional()])
const argv = process.argv.slice(2)
const [serial, pairs = 2] = args.parse(argv)
const app = 'com.margelo.nitroui.example.otamemory'
const component = app + '/com.margelo.nitroui.example.'
const port = 'tcp:9875'
const fixture = await makeFixture()
const { base, target, rawBytes, gzipBytes, patchBytes } = fixture.metadata

async function adb(...command: string[]) {
  const proc = Bun.spawn(['adb', '-s', serial, ...command], { stdout: 'pipe', stderr: 'inherit' })
  const stream = new Response(proc.stdout)
  const output = await stream.text()
  const status = await proc.exited
  if (status !== 0) throw new Error(`adb ${command.join(' ')} failed: ${output}`)
  return output.trim()
}

async function snapshot() {
  const output = await adb('shell', 'am', 'broadcast', '--receiver-foreground', '-n', component + 'BenchmarkSnapshot', '--ez', 'ota-memory', 'true')
  const match = /data="(\d+) (\d+) (\d+) (true|false)"/.exec(output)
  if (match === null) throw new Error(`Missing memory sample: ${output}`)
  return { pid: Number(match[1]), rssKiB: Number(match[2]), peakKiB: Number(match[3]), lowRamDevice: match[4] === 'true' }
}

async function launch(mode: 'seed' | 'full' | 'patch', pair: number) {
  const nonce = crypto.randomUUID()
  const done = Promise.withResolvers<void>()
  const message = z.object({ nonce: z.literal(nonce) })
  const complete = message.extend({
    tests: z.tuple([z.object({ status: z.literal('passed') })]),
    fileErrors: z.tuple([]),
  })
  let before: Awaited<ReturnType<typeof snapshot>> | undefined
  let after: Awaited<ReturnType<typeof snapshot>> | undefined
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const route = url.pathname
      if (route === '/config') return new Response(`${nonce} 1`)
      if (route === '/fixture') return new Response(`${mode} ${base} ${target} ${rawBytes} ${gzipBytes} ${patchBytes}`)
      if (route === '/base') return new Response(fixture.base)
      if (route === '/full') return new Response(fixture.full)
      if (route === '/patch') return new Response(fixture.patch)
      if (!['/before', '/after', '/failure', '/complete'].includes(route)) return new Response('OK')
      try {
        const body: unknown = await request.json()
        message.parse(body)
        if (route === '/before') before = await snapshot()
        if (route === '/after') after = await snapshot()
        if (route === '/failure' || route === '/complete') {
          const report = complete.safeParse(body)
          if (!report.success) {
            const details = JSON.stringify(body)
            throw new Error(details)
          }
          done.resolve()
        }
        return new Response('OK')
      } catch (error) {
        done.reject(error)
        return new Response('Failed', { status: 500 })
      }
    },
  })
  const timeoutError = new Error(`Timed out during ${mode}`)
  const timeout = setTimeout(() => done.reject(timeoutError), 90_000)
  try {
    await adb('reverse', '--no-rebind', port, `tcp:${server.port}`)
    try {
      const start = adb('shell', 'am', 'start', '-S', '-W', '-n', component + 'MainActivity')
      await Promise.all([start, done.promise])
    } finally {
      await adb('reverse', '--remove', port)
    }
  } finally {
    clearTimeout(timeout)
    await server.stop(true)
  }
  if (mode === 'seed') return
  if (before === undefined || after === undefined || before.pid !== after.pid) throw new Error('Missing matching samples')
  if (after.peakKiB <= before.peakKiB) throw new Error('Startup peak obscured the transfer peak')
  const record = {
    pair: pair, mode: mode, ...fixture.metadata, before: before, after: after,
    peakDeltaKiB: after.peakKiB - before.rssKiB,
  }
  const line = JSON.stringify(record)
  console.log(line)
}

const modes = ['full', 'patch'] as const
for (let pair = 1; pair <= pairs; pair++) {
  const order = pair % 2 === 1 ? modes : [...modes].reverse()
  for (const mode of order) {
    try {
      const cleared = await adb('shell', 'pm', 'clear', app)
      if (cleared !== 'Success') throw new Error(cleared)
      await launch('seed', pair)
      await launch(mode, pair)
    } finally {
      // The fixture is valid Hermes bytecode solely for staging. Never boot it as an app.
      await adb('shell', 'pm', 'clear', app)
    }
  }
}
