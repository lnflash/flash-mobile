//
//  Provider.swift
//  FlashWidget
//
//  Supplies timeline entries to WidgetKit. Each refresh reads the last snapshot
//  the app wrote, refreshes 30-day history, then attempts a live price refresh.
//

import WidgetKit
import SwiftUI

struct PriceEntry: TimelineEntry {
  let date: Date
  let snapshot: PriceSnapshot
  let history: [PricePoint]

  /// A made-up month for the gallery and placeholders: only its shape shows.
  static let sampleHistory: [PricePoint] = {
    let shape: [Double] = [
      93.3, 93.9, 93.1, 94.6, 95.2, 94.8, 95.9, 96.4, 95.7, 95.1, 94.3, 94.9,
      94.6, 95.3, 94.8, 94.2, 94.5, 93.9, 94.4, 94.1, 93.6, 94.2, 95.4, 96.1,
      95.6, 96.3, 96.9, 96.5, 97.0, 97.2,
    ]
    let start = Date().addingTimeInterval(-30 * 86_400).timeIntervalSince1970
    return shape.enumerated().map { i, v in
      PricePoint(price: v * 1_000, timestamp: start + Double(i) * 86_400)
    }
  }()
}

struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> PriceEntry {
    PriceEntry(
      date: Date(),
      snapshot: PriceSnapshot(
        btcPrice: 97214,
        currencyCode: "USD",
        currencySymbol: "$",
        fractionDigits: 2,
        timestamp: Date().timeIntervalSince1970
      ),
      history: PriceEntry.sampleHistory
    )
  }

  func getSnapshot(in context: Context, completion: @escaping (PriceEntry) -> Void) {
    // The widget gallery shows this before the app has ever run: give it a
    // month to draw so people see the widget as it will look.
    var snapshot = SharedStore.readPrice()
    var history = SharedStore.readHistory()
    if context.isPreview && (!snapshot.hasPrice || history.count < 2) {
      let sample = placeholder(in: context)
      if !snapshot.hasPrice { snapshot = sample.snapshot }
      if history.count < 2 { history = sample.history }
    }
    completion(PriceEntry(date: Date(), snapshot: snapshot, history: history))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<PriceEntry>) -> Void) {
    let previous = SharedStore.readPrice()
    let nextRefresh = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date().addingTimeInterval(900)

    // Always refresh the authoritative one-month history. Older builds may
    // have cached mixed-unit data, which makes the chart and percent change
    // explode until the cache is overwritten.
    PriceService.fetchHistory { _ in
      PriceService.fetch(
        currencyCode: previous.currencyCode,
        fractionDigits: previous.fractionDigits,
        symbol: previous.currencySymbol,
        previous: previous
      ) { snapshot in
        let entry = PriceEntry(date: Date(), snapshot: snapshot, history: SharedStore.readHistory())
        completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
      }
    }
  }
}
