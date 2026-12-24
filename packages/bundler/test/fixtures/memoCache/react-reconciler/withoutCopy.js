// A reconciler whose useMemoCache no longer copies the cache.
export function useMemoCache(current) {
  return { memoCache: { data: current.data, index: 0 } }
}
