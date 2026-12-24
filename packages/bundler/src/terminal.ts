import { env, stdin, stdout } from 'node:process'
import { emitKeypressEvents, type Key } from 'node:readline'
import { buildAndOpenAndroid, openAndroid } from './android/open'
import { buildIOS, lastIOSBuild, type IOSProject } from './ios/build'
import { installIOS, openIOS } from './ios/open'
import { devServerURL } from './config'

// The NitroUI logo in braille. The mark is brand orange; the wordmark keeps the
// terminal's own text colour, so it reads on dark and light backgrounds.
const logoRows: [mark: string, wordmark: string][] = [
  ['       ⠤⠬⠭⠭⠭⠭⠭⠤⠤⠤⠬⠭⠭⠥', ''],
  ['  ⠤⠤⠤⠬⠍⠉⠩⠭⠭⠍⠩⠭⠭⠭⠭⠉⠁⠈⠁', ''],
  ['       ⠈⠉⠭⠥⠄⠠⠭⠭⠍', '  ⠐⣶⣄  ⠒⡖⠂⠰⠆ ⣀           ⢲⡖⠂ ⠐⢲⠂⠒⣶⠒'],
  ['         ⠤⠭⠥⠍⠉', '     ⡇⠙⢷⡄ ⡇ ⢺⡇⠘⣿⠛⠋⢺⡗⠛⢣⡞⠉⠉⢳⡄⢸⡇   ⢸  ⣿'],
  ['        ⠉⠉', '         ⡇  ⠻⣦⡇ ⢸⡇ ⣿  ⢸⡇ ⢸⡇  ⢸⡇⠸⣇   ⡼  ⣿'],
  ['', '                  ⠐⠓⠂  ⠈⠃ ⠚⠓ ⠛⠒⠊⠚⠓⠂ ⠙⠒⠒⠋  ⠙⠓⠒⠚⠁ ⠒⠛⠒'],
]

const color = stdout.isTTY === true && env.NO_COLOR === undefined

function orange(text: string) {
  return color === true && text !== '' ? `\x1b[38;2;255;90;11m${text}\x1b[39m` : text
}

function logo() {
  return logoRows.map(([mark, wordmark]) => orange(mark) + wordmark).join('\n')
}

export function startTerminal(
  root: string,
  ios: IOSProject,
  actions: { reload(): void; toggleDevMenu(): void; close(): Promise<void> },
) {
  const controller = new AbortController()
  let building = false

  function help() {
    console.log(`
${logo()}

  ${orange('›')} NitroUI waiting on ${devServerURL}

  i        Build and open iOS
  shift+i  Open iOS without building
  a        Build and open Android
  shift+a  Open Android without building
  r        Reload apps
  m        Toggle dev menu
  c        Clear terminal
  ?        Show help
  q        Quit (or Ctrl+C)
`)
  }

  // Quit stops the build and log readers, then restores terminal input.
  async function stop() {
    if (controller.signal.aborted === true) return
    controller.abort()
    stdin.off('keypress', onKey)
    if (stdin.isTTY === true) stdin.setRawMode(false)
    stdin.pause()
    await actions.close()
    process.exit(0)
  }

  async function onKey(text: string, key: Key) {
    if (text === 'q' || (key.ctrl === true && key.name === 'c')) return stop()
    if (text === 'c') console.clear()
    if (text === '?' || text === 'c') return help()
    if (text === 'r') {
      actions.reload()
      console.log('Reload requested.')
    }
    if (text === 'm' || text === 'M') return actions.toggleDevMenu()
    if (['i', 'I', 'a', 'A'].includes(text) === false || building === true) return
    building = true
    try {
      if (text === 'i') {
        const build = await buildIOS(root, ios, controller.signal)
        await installIOS(build, controller.signal)
        await openIOS(build, controller.signal)
      } else if (text === 'I') await openIOS(await lastIOSBuild(root, ios, controller.signal), controller.signal)
      else if (text === 'a') await buildAndOpenAndroid(root, controller.signal)
      else await openAndroid(root, controller.signal)
    } catch (error) {
      if (controller.signal.aborted === false) console.error(error)
    } finally {
      building = false
    }
  }

  if (stdin.isTTY === true) {
    emitKeypressEvents(stdin)
    stdin.setRawMode(true)
    stdin.on('keypress', onKey)
    stdin.resume()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  help()
}
