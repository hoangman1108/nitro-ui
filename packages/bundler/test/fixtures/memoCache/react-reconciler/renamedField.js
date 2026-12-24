// A reconciler that keeps the copy but stores the cache under another field name.
export function useMemoCache(current) {
  return {
    compilerCache: {
      data: current.data.map(function (array) {
        return array.slice()
      }),
      index: 0,
    },
  }
}
