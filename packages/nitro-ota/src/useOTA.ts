import { useCallback, useEffect, useRef, useState } from 'react'
import { OTA, type OTAClient } from './otaClient'
import type { NativeOTAState } from './specs/OTANative.nitro'
import type { OTAInstallResult, UpdatePlan } from './types'

export type OTAStatus = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'up-to-date' | 'error'

export interface UseOTAOptions {
  client?: OTAClient
  /**
   * Automatically confirm the running OTA release healthy when this hook mounts.
   * Defaults to false so apps confirm explicitly after their root screen finishes mounting
   * and do not disarm the crash watchdog prematurely.
   */
  autoConfirm?: boolean
  /** Automatically check for updates once on mount. Defaults to false. */
  checkOnMount?: boolean
  /** Automatically download and stage when an update is found. Defaults to false. */
  autoDownload?: boolean
  /** Automatically reload immediately when a `forceUpdate` release finishes staging. Defaults to false. */
  reloadOnForceUpdate?: boolean
}

export interface UseOTAResult {
  status: OTAStatus
  state: NativeOTAState | undefined
  plan: UpdatePlan | undefined
  installResult: OTAInstallResult | undefined
  error: Error | undefined
  checkForUpdate: () => Promise<UpdatePlan | undefined>
  downloadUpdate: (targetPlan?: UpdatePlan) => Promise<OTAInstallResult | undefined>
  reload: () => void
  confirmReady: () => boolean
}

function toError(caught: unknown): Error {
  if (caught instanceof Error) return caught
  return new Error(String(caught))
}

export function useOTA(options: UseOTAOptions = {}): UseOTAResult {
  const client = options.client ?? OTA
  const autoConfirm = options.autoConfirm === true
  const checkOnMount = options.checkOnMount === true
  const autoDownload = options.autoDownload === true
  const reloadOnForceUpdate = options.reloadOnForceUpdate === true

  const [status, setStatus] = useState<OTAStatus>('idle')
  const [state, setState] = useState<NativeOTAState | undefined>(() => {
    try {
      return client.getState()
    } catch {
      return undefined
    }
  })
  const [plan, setPlan] = useState<UpdatePlan | undefined>(undefined)
  const [installResult, setInstallResult] = useState<OTAInstallResult | undefined>(undefined)
  const [error, setError] = useState<Error | undefined>(undefined)

  const planRef = useRef<UpdatePlan | undefined>(undefined)
  const isMountedRef = useRef(true)
  const checkedClientRef = useRef<OTAClient | undefined>(undefined)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  const confirmReady = useCallback(() => {
    const confirmed = client.confirmReady()
    if (isMountedRef.current) {
      const current = client.getState()
      setState(current)
    }
    return confirmed
  }, [client])

  const reload = useCallback(() => {
    client.reload()
  }, [client])

  const downloadUpdate = useCallback(
    async (targetPlan?: UpdatePlan): Promise<OTAInstallResult | undefined> => {
      const resolved = targetPlan ?? planRef.current
      if (resolved === undefined || resolved.kind === 'noop') return undefined
      if (isMountedRef.current) {
        setStatus('downloading')
        setError(undefined)
      }
      try {
        const result = await client.downloadAndStage(resolved)
        if (isMountedRef.current) {
          setInstallResult(result)
          setState(client.getState())
          const nextStatus: OTAStatus = result.applied ? 'ready' : 'up-to-date'
          setStatus(nextStatus)
        }
        if (result.applied && reloadOnForceUpdate && (resolved.kind === 'rollback' || resolved.forceUpdate)) {
          client.reload()
        }
        return result
      } catch (caught) {
        if (isMountedRef.current) {
          setError(toError(caught))
          setStatus('error')
        }
        return undefined
      }
    },
    [client, reloadOnForceUpdate],
  )

  const checkForUpdate = useCallback(async (): Promise<UpdatePlan | undefined> => {
    if (isMountedRef.current) {
      setStatus('checking')
      setError(undefined)
    }
    try {
      const nextPlan = await client.checkForUpdate()
      planRef.current = nextPlan
      if (isMountedRef.current) {
        setPlan(nextPlan)
      }
      if (nextPlan.kind === 'noop') {
        if (isMountedRef.current) {
          const current = client.getState()
          setState(current)
          const staged = current?.stagedReleaseId
          const nextStatus: OTAStatus = staged ? 'ready' : 'up-to-date'
          setStatus(nextStatus)
        }
      } else {
        if (isMountedRef.current) {
          setStatus('available')
        }
        if (autoDownload) {
          await downloadUpdate(nextPlan)
        }
      }
      return nextPlan
    } catch (caught) {
      if (isMountedRef.current) {
        setError(toError(caught))
        setStatus('error')
      }
      return undefined
    }
  }, [autoDownload, client, downloadUpdate])

  useEffect(() => {
    if (autoConfirm) {
      try {
        confirmReady()
      } catch {
        // Ignore if native module is unavailable in host-only environments.
      }
    }
    if (checkOnMount && checkedClientRef.current !== client) {
      checkedClientRef.current = client
      void checkForUpdate()
    }
  }, [autoConfirm, checkOnMount, checkForUpdate, client, confirmReady])

  return {
    status: status,
    state: state,
    plan: plan,
    installResult: installResult,
    error: error,
    checkForUpdate: checkForUpdate,
    downloadUpdate: downloadUpdate,
    reload: reload,
    confirmReady: confirmReady,
  }
}
