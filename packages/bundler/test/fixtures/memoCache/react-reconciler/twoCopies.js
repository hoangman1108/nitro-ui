export function useMemoCache(current) {
  return {
    memoCache: {
      data: current.data.map(function (array) {
        return array.slice()
      }),
      index: 0,
    },
  }
}

export function useOtherMemoCache(current) {
  return { memoCache: { data: current.data.map((array) => array.slice()), index: 0 } }
}
