import { z } from 'zod'
import type { InteractionAction } from './scenarios/interactionTypes'

const nonnegative = z.number().nonnegative()
const count = z.number().int().nonnegative()

const reading = z.object({
  window: z.object({
    name: z.enum(['text-input', 'self-sizing-input', 'scroll', 'pan-in-scroll', 'pan-with-scroll', 'images', 'hardware-images', 'links']),
    threadId: count.positive(),
    elapsedMs: nonnegative.positive(),
    threadCpuMs: nonnegative.positive(),
    countersAvailable: z.boolean(),
    instructions: count.positive().exactOptional(),
    cycles: count.positive().exactOptional(),
    timeEnabledNs: count.exactOptional(),
    timeRunningNs: count.exactOptional(),
    counterErrno: count.exactOptional(),
  }),
  frames: z.object({
    totalFrames: count.positive(),
    jankyFrames: count,
    droppedReports: count,
    totalFrameTimeMs: nonnegative.positive(),
    deadlineOverrunMs: nonnegative,
  }),
  // Whatever else the native driver measured for this interaction.
  readings: z.record(z.string(), nonnegative),
})

export type InteractionResult = z.infer<typeof reading>

type Adb = (...command: string[]) => Promise<string>

export async function driveInteraction(adb: Adb, applicationId: string, action: InteractionAction): Promise<InteractionResult> {
  const receiver = `${applicationId}/com.margelo.nitroui.example.BenchmarkInteraction`
  const response = await adb('shell', 'am', 'broadcast', '--receiver-foreground', '-n', receiver, '--es', 'scenario', action)
  const match = /^Broadcast completed: result=(\d+), data="([A-Za-z0-9+/=]+)"$/m.exec(response)
  if (match === null || match[2] === undefined) throw new Error('Android did not return the interaction result')
  const raw = Buffer.from(match[2], 'base64')
  const message = raw.toString('utf8')
  if (match[1] !== '0') throw new Error(`Android ${action} failed: ${message.slice(0, 500)}`)
  const json: unknown = JSON.parse(message)
  const result = reading.parse(json)
  if (result.window.name !== action) throw new Error('The Android interaction name did not match the request')
  if (result.frames.jankyFrames > result.frames.totalFrames) throw new Error('Invalid SDK frame counts')
  return result
}
