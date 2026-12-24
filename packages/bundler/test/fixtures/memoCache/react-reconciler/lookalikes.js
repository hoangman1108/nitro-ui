// Only the first property is the copy React makes. The others differ in one detail each.
export function useMemoCache(current, other) {
  return {
    memoCache: { data: current.data.map(function (array) { return array.slice() }), index: 0 },
    sliceFrom: { data: current.data.map(function (array) { return array.slice(1) }) },
    otherArray: { data: current.data.map(function (array) { return other.slice() }) },
    otherMethod: { data: current.data.filter(function (array) { return array.slice() }) },
    otherProperty: { items: current.data.map(function (array) { return array.slice() }) },
    otherSource: { data: current.items.map(function (array) { return array.slice() }) },
    twoStatements: { data: current.data.map(function (array) { other(); return array.slice() }) },
  }
}
