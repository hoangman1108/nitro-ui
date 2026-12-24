import NitroUIAppWidgets
import SwiftUI
import WidgetKit

// `nitro-ui prepare` generates a declaration for each *.widget.tsx file.
@main
struct AppWidgets: WidgetBundle {
  var body: some Widget {
    NitroUIAppWidgets.widgets
  }
}
