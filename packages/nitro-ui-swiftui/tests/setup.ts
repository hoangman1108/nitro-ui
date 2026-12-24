// nitro-core needs its native side as soon as it loads. The tests never create a HybridObject.
Object.defineProperty(globalThis, 'NitroModulesProxy', {
  value: {
    getHybridClass() {
      return class {}
    },
  },
})
