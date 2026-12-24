const saved = new Map<string, string>()

// The parts of the native classes the tests use. A tree keeps what JavaScript passed, like the native one.
const hybridClasses = new Map<string, unknown>([
  ['swiftui.SwiftUITree', class {
    constructor(readonly nodes: unknown, readonly root: unknown) {}
  }],
  ['widgets.Widgets', class {
    static saveTimeline(kind: string, family: string, json: string) {
      saved.set(`${kind}-${family}`, json)
    }
    static getSavedTimeline(kind: string, family: string) {
      return saved.get(`${kind}-${family}`)
    }
  }],
])

// nitro-core needs its native side as soon as it loads.
Object.defineProperty(globalThis, 'NitroModulesProxy', {
  value: {
    getHybridClass(name: string) {
      return hybridClasses.get(name) ?? class {}
    },
  },
})

// The bundler defines this in apps.
Object.defineProperty(globalThis, '__DEV__', { value: true })
