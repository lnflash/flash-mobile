//
//  FlashWidget.swift
//  FlashWidget
//
//  Widget configuration — ties the TimelineProvider (Provider) to the SwiftUI
//  views (FlashWidgetEntryView): Home Screen small / medium / large and, on
//  iOS 16+, the Lock Screen's circular, rectangular and inline spots.
//

import WidgetKit
import SwiftUI

struct FlashWidget: Widget {
  let kind: String = "FlashWidget"

  private var families: [WidgetFamily] {
    var families: [WidgetFamily] = [.systemSmall, .systemMedium, .systemLarge]
    if #available(iOSApplicationExtension 16.0, *) {
      families += [.accessoryCircular, .accessoryRectangular, .accessoryInline]
    }
    return families
  }

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: Provider()) { entry in
      FlashWidgetEntryView(entry: entry)
    }
    .configurationDisplayName("Bitcoin Price")
    .description("The Bitcoin price and its month, from Flash.")
    .supportedFamilies(families)
    .fullBleedContent()
  }
}

private extension WidgetConfiguration {
  /// The views lay out their own insets so the chart can run to the edges.
  func fullBleedContent() -> some WidgetConfiguration {
    if #available(iOSApplicationExtension 17.0, *) {
      return self.contentMarginsDisabled()
    } else {
      return self
    }
  }
}
