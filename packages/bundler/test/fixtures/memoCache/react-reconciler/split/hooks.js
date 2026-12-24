// Implements useMemoCache.
export function useCache(current) {
  return {
    memoCache: {
      data: current.data.map(function (array) {
        return array.slice()
      }),
      index: 0,
    },
  }
}
