let urlScheme: string | undefined

/** Sets the app's URL scheme from `scheme` in app.json. The generated widget bundle calls this. */
export function configureURLScheme(scheme: string | undefined): void {
  urlScheme = scheme
}

const schemePattern = /^[A-Za-z][A-Za-z0-9+.-]*:/

/**
 * Makes a URL absolute, as WidgetKit needs: `/events/42` and `events/42` become `myapp://events/42`
 * with the app's scheme. Checking here names the widget instead of dropping the link on device.
 */
export function absoluteURL(url: string, where: string, what = 'URL'): string {
  if (schemePattern.test(url)) return url
  if (urlScheme === undefined) {
    throw new Error(`${where} has the ${what} "${url}", which has no scheme. Use an absolute URL, such as myapp://path, or set scheme in app.json to use paths.`)
  }
  const path = url.replace(/^\/+/, '')
  return `${urlScheme}://${path}`
}
