import type { BindingClientHmrUpdate } from 'rolldown/experimental'

type HmrUpdate = BindingClientHmrUpdate['update']

// Messages the dev server sends to the client.
// `bundleID` identifies the app bundle the server would send now, and is missing while that bundle fails to build.
export type Connected = { type: 'Connected'; clientId: string; bundleID?: string }
export type DevMenuCommand = { type: 'ToggleDevMenu' }
export type BuildError = { type: 'BuildError'; title: string; message: string }
// The server keeps patch source maps to symbolicate stack traces.
export type Patch = Omit<Extract<HmrUpdate, { type: 'Patch' }>, 'sourcemap' | 'sourcemapFilename'>
export type Update = Patch | Extract<HmrUpdate, { type: 'FullReload' }> | BuildError

// Console output the client sends to the dev server.
export type ConsoleLog = { level: 'log' | 'info' | 'debug' | 'warn' | 'error'; message: string }

// GET /manifest lists the version of each file the server would send now, which is also its ETag, so the app
// downloads only what changed. app.js is missing while the server has no current, successful build.
// The app bundle's version is the bundle ID: Connected reports it, and the app stores bundles under it. It covers the
// dev client too, which runs with the app bundle.
export type Manifest = { versions: { 'client.js': string; 'app.js'?: string } }
