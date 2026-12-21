//
//  PaymentFlight.swift
//  LNFlash
//
//  React Native native module for the live status of on-chain payments
//  (app/live-status/payment-flight.ts), after Flash POS's PaymentFlight.
//  It starts, updates and ends one Live Activity per payment, and applies
//  the app's rule a second time: an ended activity never changes, and a
//  stage never goes back, so a late or repeated update cannot show a wrong
//  state. Updates for the original Bitcoin flights come from the app.
//  USDT follows also register for server delivery in UsdtLiveUpdates.swift.
//

import ActivityKit
import Foundation

@objc(PaymentFlight)
final class PaymentFlight: NSObject {
  private var flightObserver: NSObjectProtocol?

  override init() {
    super.init()
    flightObserver = NotificationCenter.default.addObserver(
      forName: Notification.Name("UIApplicationDidBecomeActiveNotification"), object: nil, queue: nil
    ) { _ in PaymentFlight.resumeUsdtObservers() }
    PaymentFlight.resumeUsdtObservers()
  }

  deinit { if let flightObserver { NotificationCenter.default.removeObserver(flightObserver) } }

  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(isEnabled:rejecter:)
  func isEnabled(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    if #available(iOS 16.2, *) {
      resolve(ActivityAuthorizationInfo().areActivitiesEnabled)
    } else {
      resolve(false)
    }
  }

  @objc(track:attributes:stage:outcome:note:choice:resolver:rejecter:)
  func track(
    _ key: String,
    attributes: NSDictionary,
    stage: NSNumber,
    outcome: NSNumber,
    note: String?,
    choice: Bool,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard #available(iOS 16.2, *) else {
      reject("flight_unavailable", "Lock screen updates are unavailable.", nil)
      return
    }
    guard key.utf8.count == 64, key.allSatisfy({ "0123456789abcdef".contains($0) }),
          (-1...3).contains(stage.intValue), (0...3).contains(outcome.intValue),
          let parsed = PaymentFlightTracker.attributes(key, attributes) else {
      reject("flight_unavailable", "Lock screen updates are unavailable.", nil)
      return
    }
    Task { @MainActor in
      do {
        let line = (note ?? "").isEmpty ? nil : String((note ?? "").prefix(120))
        try await PaymentFlightTracker.shared.track(
          parsed, stage.intValue, outcome.intValue, note: line,
          choice: choice && parsed.choiceLabels != nil)
        resolve("")
      } catch {
        reject("flight_unavailable", "Could not show the lock screen update.", error)
      }
    }
  }
}

@available(iOS 16.2, *)
@MainActor
final class PaymentFlightTracker {
  static let shared = PaymentFlightTracker()
  /// app/live-status/flight-state.ts: FINISHED_STAYS_S and STALE_AFTER_MS.
  static let finishedStays: TimeInterval = 300
  static let staleAfter: TimeInterval = 15 * 60

  nonisolated static func attributes(_ key: String, _ data: NSDictionary) -> PaymentFlightAttributes? {
    guard let direction = (data["direction"] as? NSNumber)?.intValue, (0...1).contains(direction),
          let amountText = data["amountText"] as? String,
          let caption = data["caption"] as? String,
          let lines = data["lines"] as? [String], lines.count == 9,
          let colors = data["colors"] as? [String], colors.count == 3 else { return nil }
    let choiceLabels = (data["choiceLabels"] as? [String]).flatMap { $0.count == 2 ? $0 : nil }
    return PaymentFlightAttributes(
      flightKey: key, direction: direction, amountText: amountText,
      caption: caption, lines: lines, colors: colors, choiceLabels: choiceLabels)
  }

  func track(
    _ attributes: PaymentFlightAttributes, _ stage: Int, _ outcome: Int,
    note: String? = nil, choice: Bool = false
  ) async throws {
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { throw CocoaError(.userCancelled) }
    let now = Date()
    func content(folded: Bool) -> ActivityContent<PaymentFlightAttributes.ContentState> {
      ActivityContent(
        state: PaymentFlightAttributes.ContentState(
          stage: stage, outcome: outcome,
          note: outcome == 0 ? note : nil, choice: outcome == 0 && choice ? true : nil,
          folded: folded ? true : nil),
        staleDate: outcome == 0 ? now.addingTimeInterval(Self.staleAfter) : nil)
    }
    if let existing = Activity<PaymentFlightAttributes>.activities.first(where: {
      $0.attributes.flightKey == attributes.flightKey
    }) {
      let current = existing.content.state
      guard current.outcome == 0, stage >= current.stage else { return }
      // The bird beats its wings when it reaches a new flower, or the last one.
      let beat = stage > current.stage || outcome == 1
      if outcome == 0 {
        await existing.update(content(folded: beat))
        if beat { settleWing(existing, stage) }
      } else {
        await existing.end(content(folded: beat), dismissalPolicy: .after(now.addingTimeInterval(Self.finishedStays)))
      }
      return
    }
    // Never start an activity that has already ended.
    guard outcome == 0 else { return }
    let activity = try Activity.request(attributes: attributes, content: content(folded: stage >= 0), pushType: nil)
    if stage >= 0 { settleWing(activity, stage) }
  }

  /// Flash POS: after the beat, rest the wings, unless the status moved on.
  /// Best effort: if iOS suspends the app first, the bird stays mid-beat.
  private func settleWing(_ activity: Activity<PaymentFlightAttributes>, _ stage: Int) {
    Task {
      try? await Task.sleep(nanoseconds: 1_900_000_000)
      let state = activity.content.state
      guard activity.activityState == .active, state.outcome == 0, state.stage == stage,
            state.folded == true else { return }
      var resting = state
      resting.folded = nil
      await activity.update(ActivityContent(state: resting, staleDate: activity.content.staleDate))
    }
  }
}
