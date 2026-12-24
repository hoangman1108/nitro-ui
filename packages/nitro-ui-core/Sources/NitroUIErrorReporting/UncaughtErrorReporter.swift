internal import NitroModulesAppleCxx
internal import CxxStdlib
public import NitroModules
internal import NitroUIErrors

public enum UncaughtErrorReporter {
  public static func report(_ source: ErrorSource, _ error: any Error) {
    let message = String(describing: error)
    let text = std.string(message)
    let exception = margelo.nitro.makeException(text)
    nitroui.UncaughtErrorReporter.report(source, exception)
  }

  /// Asset requests can fail independently of application code, e.g. while offline.
  public static func reportAssetFailure(_ error: any Error) {
    GlobalErrorHandler.reportError(source: .uiCallback, error: error)
  }
}
