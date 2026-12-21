//
//  PaymentFlightAttributes.swift
//  LNFlash and FlashWidgetExtension (both targets)
//
//  The Live Activity of one on-chain payment, as Flash POS's
//  PaymentFlightAttributes. The app (PaymentFlight.swift) starts and moves
//  it; the widget extension (PaymentFlightWidget.swift) draws it. The words
//  and colours come from the app (app/live-status), so the extension holds
//  no strings of its own.
//

import ActivityKit
import Foundation

@available(iOS 16.2, *)
struct PaymentFlightAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// -1 waiting, 0 sent, 1 seen, 2 in a block, 3 done.
    let stage: Int
    /// 0 live, 1 success, 2 failure, 3 timeout.
    let outcome: Int
    /// A line under the title that can change, such as a deposit's claim fee.
    var note: String? = nil
    /// Deposits: show the Claim now / Wait links.
    var choice: Bool? = nil
    /// The hummingbird's wing beat when it reaches a new flower (Flash POS).
    var folded: Bool? = nil
  }

  /// A one-way key (SHA-256 hex). No address, amount or id.
  let flightKey: String
  /// 0 send, 1 receive.
  let direction: Int
  let amountText: String
  let caption: String
  /// Nine lines: stage -1, 0, 1, 2, 3, then success, failure, timeout, stale.
  let lines: [String]
  /// #RRGGBB: accent, failure, timeout.
  let colors: [String]
  /// Deposits: "Claim now" and "Wait", for a claim fee over the usual limit.
  var choiceLabels: [String]? = nil
}
