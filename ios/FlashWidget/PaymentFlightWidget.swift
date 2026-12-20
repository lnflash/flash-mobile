//
//  PaymentFlightWidget.swift
//  FlashWidgetExtension
//
//  The lock screen and Dynamic Island view of an on-chain payment's live
//  status, the same widget shape as Flash POS's PaymentFlightWidget: a title,
//  four steps and a caption. When the app has not refreshed it for a while
//  (the app sets a stale date), the caption says to open Flash.
//

import ActivityKit
import SwiftUI
import WidgetKit

@available(iOS 16.2, *)
struct PaymentFlightWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: PaymentFlightAttributes.self) { context in
      PaymentFlightCard(context: context)
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.bottom) {
          PaymentFlightCard(context: context)
        }
      } compactLeading: {
        Image(systemName: PaymentFlightLook.symbol(context.attributes, context.state))
          .foregroundColor(PaymentFlightLook.tint(context.attributes, context.state))
      } compactTrailing: {
        Text(PaymentFlightLook.steps(context.state))
          .font(.caption2.monospacedDigit())
      } minimal: {
        Image(systemName: PaymentFlightLook.symbol(context.attributes, context.state))
          .foregroundColor(PaymentFlightLook.tint(context.attributes, context.state))
      }
    }
  }
}

@available(iOS 16.2, *)
private struct PaymentFlightCard: View {
  let context: ActivityViewContext<PaymentFlightAttributes>

  var body: some View {
    let attributes = context.attributes
    let state = context.state
    let tint = PaymentFlightLook.tint(attributes, state)
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Image(systemName: PaymentFlightLook.symbol(attributes, state))
          .foregroundColor(tint)
        Text(PaymentFlightLook.title(attributes, state))
          .font(.headline)
          .lineLimit(1)
        Spacer(minLength: 8)
        if !attributes.amountText.isEmpty {
          Text(attributes.amountText)
            .font(.subheadline.weight(.semibold))
            .lineLimit(1)
            .privacySensitive()
        }
      }
      HStack(spacing: 4) {
        ForEach(0..<4, id: \.self) { index in
          Capsule()
            .fill(index < PaymentFlightLook.filled(state) ? tint : Color.secondary.opacity(0.3))
            .frame(height: 4)
        }
      }
      .accessibilityHidden(true)
      if let note = state.note, !note.isEmpty, state.outcome == 0 {
        Text(note)
          .font(.subheadline)
          .lineLimit(2)
      }
      if state.choice == true, state.outcome == 0,
         let labels = attributes.choiceLabels, labels.count == 2,
         let claim = PaymentFlightLook.depositLink("claim", attributes.flightKey),
         let wait = PaymentFlightLook.depositLink("wait", attributes.flightKey) {
        HStack(spacing: 8) {
          Link(destination: claim) {
            Text(labels[0])
              .font(.subheadline.weight(.semibold))
              .frame(maxWidth: .infinity)
              .padding(.vertical, 6)
              .background(Capsule().fill(tint))
              .foregroundColor(.white)
          }
          Link(destination: wait) {
            Text(labels[1])
              .font(.subheadline.weight(.semibold))
              .frame(maxWidth: .infinity)
              .padding(.vertical, 6)
              .background(Capsule().stroke(tint, lineWidth: 1.5))
          }
        }
      }
      Text(context.isStale && state.outcome == 0
        ? PaymentFlightLook.line(attributes, 8)
        : attributes.caption)
        .font(.caption)
        .foregroundColor(.secondary)
        .lineLimit(1)
    }
  }
}

@available(iOS 16.2, *)
enum PaymentFlightLook {
  /// app/live-status/deposit-alerts.ts parseDepositLink: flash://deposit/claim?f=<key>.
  static func depositLink(_ choice: String, _ key: String) -> URL? {
    URL(string: "flash://deposit/\(choice)?f=\(key)")
  }

  static func line(_ attributes: PaymentFlightAttributes, _ index: Int) -> String {
    attributes.lines.indices.contains(index) ? attributes.lines[index] : ""
  }

  static func title(_ attributes: PaymentFlightAttributes, _ state: PaymentFlightAttributes.ContentState) -> String {
    if state.outcome == 0 { return line(attributes, max(-1, min(3, state.stage)) + 1) }
    return line(attributes, 4 + max(1, min(3, state.outcome)))
  }

  /// Steps filled: none while waiting, all four on success.
  static func filled(_ state: PaymentFlightAttributes.ContentState) -> Int {
    state.outcome == 1 ? 4 : max(0, min(3, state.stage) + 1)
  }

  static func steps(_ state: PaymentFlightAttributes.ContentState) -> String {
    "\(filled(state))/4"
  }

  static func symbol(_ attributes: PaymentFlightAttributes, _ state: PaymentFlightAttributes.ContentState) -> String {
    switch state.outcome {
    case 1: return "checkmark.circle.fill"
    case 2: return "xmark.circle.fill"
    case 3: return "clock.fill"
    default: return attributes.direction == 0 ? "arrow.up.right.circle.fill" : "arrow.down.left.circle.fill"
    }
  }

  static func tint(_ attributes: PaymentFlightAttributes, _ state: PaymentFlightAttributes.ContentState) -> Color {
    color(attributes.colors, state.outcome == 2 ? 1 : state.outcome == 3 ? 2 : 0)
  }

  static func color(_ list: [String], _ index: Int) -> Color {
    guard list.indices.contains(index) else { return .accentColor }
    let hex = list[index].trimmingCharacters(in: CharacterSet(charactersIn: "#"))
    guard hex.count == 6, let value = UInt32(hex, radix: 16) else { return .accentColor }
    return Color(
      red: Double((value >> 16) & 0xFF) / 255,
      green: Double((value >> 8) & 0xFF) / 255,
      blue: Double(value & 0xFF) / 255
    )
  }
}
