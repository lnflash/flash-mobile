import ActivityKit
import SwiftUI
import WidgetKit
import UIKit

@available(iOS 16.2, *)
struct UsdtFlightWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: UsdtFlightAttributes.self) { context in
            UsdtFlightCard(context: context)
                .activityBackgroundTint(Color(red: 0.04, green: 0.13, blue: 0.12))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.center) { UsdtFlightCard(context: context) }
            } compactLeading: {
                FlightArt(name: "flight00")
            } compactTrailing: {
                let paid = context.state.stage >= UsdtFlightAttributes.usdtTerminalStage
                Text(paid ? "✓" : "₮").accessibilityLabel(paid ? "Paid" : "USDT payment")
            } minimal: {
                FlightArt(name: "flight00")
            }
        }
    }
}

@available(iOS 16.2, *)
private struct UsdtFlightCard: View {
    let context: ActivityViewContext<UsdtFlightAttributes>
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.isLuminanceReduced) private var dimmed
    private static let flowers = ["flower0", "flower3"]
    private let titles = ["Payment detected", "Paid"]
    private let descriptions = ["Seen on Ethereum", "In your Flash account"]
    private var stage: Int { max(-1, min(UsdtFlightAttributes.usdtTerminalStage, context.state.stage)) }
    private var amount: String? {
        guard let minor = context.attributes.amountMinor, minor > 0 else { return nil }
        let value = Decimal(minor) / 100
        return value.formatted(.number.precision(.fractionLength(2))) + " USDT"
    }
    private var title: String { stage < 0 ? "Awaiting payment" : titles[stage] }
    private var detail: String { stage < 0 ? "USDT on Ethereum" : descriptions[stage] }

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline) {
                Text("FLASH · USDT").font(.caption2.weight(.heavy)).tracking(1.5).foregroundStyle(.mint)
                    .lineLimit(1).accessibilityLabel("Flash, USDT")
                Spacer(minLength: 6)
                // Amounts stay off the Always-On display and are redacted when the
                // device withholds sensitive lock screen content.
                if !dimmed, let amount {
                    Text(amount).privacySensitive().lineLimit(1).minimumScaleFactor(0.7)
                }
            }.font(.caption.bold())
            Text(title).font(.headline).lineLimit(1).minimumScaleFactor(0.75)
            HStack(spacing: 0) {
                ForEach(0..<2) { index in
                    ZStack {
                        FlightArt(name: Self.flowers[index]).frame(width: 32, height: 32)
                            .offset(x: 14, y: 8).opacity(index <= stage ? 1 : 0.38)
                        if dimmed || reduceMotion {
                            if index == stage {
                                FlightArt(name: context.state.folded == true && !reduceMotion ? "flight08" : "flight00")
                                    .aspectRatio(208.0 / 186.0, contentMode: .fit)
                                    .frame(height: 43)
                                    .offset(x: -9, y: -5)
                                    .transaction { $0.disablesAnimations = true }
                            }
                        }
                    }
                    .frame(maxWidth: .infinity).frame(height: 52)
                }
            }
            .overlay {
                if !dimmed && !reduceMotion {
                    GeometryReader { bounds in
                        let column = bounds.size.width / 2
                        if #available(iOS 17, *) {
                            PaymentBird(folded: context.state.folded == true, singleStroke: context.state.singleStroke == true)
                                .geometryGroup()
                                .position(x: column * (CGFloat(max(0, stage)) + 0.5) - 9, y: 21)
                                .animation(.easeInOut(duration: 0.22), value: stage)
                                .opacity(stage < 0 ? 0 : 1)
                        } else {
                            PaymentBird(folded: context.state.folded == true, singleStroke: context.state.singleStroke == true)
                                .position(x: column * (CGFloat(max(0, stage)) + 0.5) - 9, y: 21)
                                .opacity(stage < 0 ? 0 : 1)
                        }
                    }
                }
            }
            .accessibilityHidden(true)
            Text(detail).font(.caption2).lineLimit(2)
                .foregroundStyle(.white.opacity(0.8))
        }
        .foregroundStyle(.white).padding(.horizontal, 16).padding(.vertical, 10)
        // A Live Activity is at most 160 pt tall. Scale with Dynamic Type up to
        // the size that still fits the flower row.
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityElement(children: .combine)
        .accessibilityValue(stage < 0 ? "" : "Step \(stage + 1) of 2")
    }
}

private struct PaymentBird: View {
    let folded: Bool
    let singleStroke: Bool

    // The reference completes eight full beats in 1.64 seconds.
    private var wingAnimation: Animation {
        let stroke = Animation.easeInOut(duration: 1.64 / 16)
        return folded && !singleStroke ? stroke.repeatCount(8, autoreverses: true) : stroke
    }

    var body: some View {
        ZStack {
            FlightArt(name: "flightFarWing")
                .rotationEffect(.degrees(folded ? -61 : 0), anchor: UnitPoint(x: 0.467, y: 0.521))
                .animation(wingAnimation.delay(0.024), value: folded)
            FlightArt(name: "flightTorso")
            FlightArt(name: "flightWing")
                .rotationEffect(.degrees(folded ? -72 : 0), anchor: UnitPoint(x: 0.457, y: 0.529))
                .animation(wingAnimation, value: folded)
        }
        .frame(width: 48.1, height: 43)
    }
}

private struct FlightArt: View {
    let name: String

    var body: some View {
        if let bitmap = UIImage(named: name, in: .main, compatibleWith: nil)?.cgImage {
            Image(decorative: bitmap, scale: 3, orientation: .up)
                .resizable()
                .scaledToFit()
        }
    }
}
