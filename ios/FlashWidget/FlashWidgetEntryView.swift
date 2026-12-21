//
//  FlashWidgetEntryView.swift
//  FlashWidget
//
//  SwiftUI views for the price widget: Home Screen small / medium / large and
//  Lock Screen circular / rectangular / inline.
//
//  The look follows the success screens: the 0.9.5 film's glossy 3D bolt
//  (FlashBolt, the same render as the app icon), the price in the logo's
//  glossy gold with the green body set down and to the left, and a chart that
//  runs from Flash green into gold, with a soft glow and a lit end point, on a
//  deep night card lit gold from the bolt's corner.
//

import WidgetKit
import SwiftUI

// MARK: - Deep links

enum DeepLink {
  // Namespaced under widget/ so the paths can never match the ":payment"
  // username route in the RN linking config. widget/home is deliberately
  // unmapped: it opens the app without deep-navigating anywhere.
  static let scan = URL(string: "flash://widget/scan")!
  static let receive = URL(string: "flash://widget/receive")!
  static let sendHome = URL(string: "flash://widget/home")!
}

// MARK: - Design tokens

enum FlashDesign {
  /// The bolt's gold face, light to deep, as the success titles draw it.
  static let goldTop = Color(red: 1.0, green: 0.965, blue: 0.76)
  static let goldMid = Color(red: 1.0, green: 0.878, blue: 0.4)
  static let goldDeep = Color(red: 1.0, green: 0.76, blue: 0.1)
  /// The bolt's green body.
  static let green = Color(red: 0.17, green: 0.83, blue: 0.5)
  static let greenDeep = Color(red: 0.07, green: 0.63, blue: 0.31)
  static let positive = Color(red: 0.23, green: 0.88, blue: 0.56)
  static let negative = Color(red: 1.0, green: 0.42, blue: 0.48)

  static let nightTop = Color(red: 0.07, green: 0.094, blue: 0.13)
  static let nightBottom = Color(red: 0.027, green: 0.035, blue: 0.05)

  static let label = Color.white.opacity(0.55)
  static let muted = Color.white.opacity(0.5)

  static let goldText = LinearGradient(
    colors: [goldTop, goldMid, goldDeep],
    startPoint: .top,
    endPoint: .bottom
  )
}

// MARK: - Main entry view

struct FlashWidgetEntryView: View {
  var entry: PriceEntry
  @Environment(\.widgetFamily) var family

  var body: some View {
    let model = PriceModel(snapshot: entry.snapshot, history: entry.history)
    switch family {
    case .systemSmall:
      SmallWidget(model: model).homeScreenBackground()
    case .systemLarge:
      LargeWidget(model: model).homeScreenBackground()
    case .systemMedium:
      MediumWidget(model: model).homeScreenBackground()
    default:
      if #available(iOSApplicationExtension 16.0, *) {
        LockScreenWidget(model: model, family: family)
      } else {
        MediumWidget(model: model).homeScreenBackground()
      }
    }
  }
}

// MARK: - Backgrounds

/// Deep night card, lit gold from the bolt's corner and green from below.
struct NightBackdrop: View {
  var body: some View {
    ZStack {
      LinearGradient(
        colors: [FlashDesign.nightTop, FlashDesign.nightBottom],
        startPoint: .top,
        endPoint: .bottom
      )
      RadialGradient(
        colors: [FlashDesign.goldDeep.opacity(0.22), FlashDesign.goldDeep.opacity(0)],
        center: .topTrailing,
        startRadius: 0,
        endRadius: 220
      )
      RadialGradient(
        colors: [FlashDesign.green.opacity(0.16), FlashDesign.green.opacity(0)],
        center: .bottomLeading,
        startRadius: 0,
        endRadius: 240
      )
      // A glassy top edge.
      LinearGradient(
        colors: [Color.white.opacity(0.07), Color.white.opacity(0)],
        startPoint: .top,
        endPoint: UnitPoint(x: 0.5, y: 0.18)
      )
    }
  }
}

private extension View {
  @ViewBuilder
  func homeScreenBackground() -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      containerBackground(for: .widget) { NightBackdrop() }
    } else {
      background(NightBackdrop())
    }
  }
}

// MARK: - Price model

/// Everything the views show, worked out once per entry.
///
/// The one-month history is used only for its shape (chart, percent change,
/// low and high relative to now). Absolute values come from the current price
/// in the person's display currency, so the chart's own unit never shows.
struct PriceModel {
  let snapshot: PriceSnapshot
  let history: [PricePoint]

  init(snapshot: PriceSnapshot, history: [PricePoint]) {
    self.snapshot = snapshot
    self.history = validPriceHistory(history)
  }

  var hasPrice: Bool { snapshot.hasPrice }
  var price: String { snapshot.hasPrice ? snapshot.formattedPrice : "—" }
  var wholePrice: String { snapshot.hasPrice ? formatMoney(snapshot.btcPrice, digits: 0) : "—" }

  var change: PriceChange? { computePriceChange(history) }

  /// Price change over the chart, in the display currency.
  var changeAmount: String? {
    guard snapshot.hasPrice, let first = history.first?.price, let last = history.last?.price,
          first > 0, last > 0 else { return nil }
    let then = snapshot.btcPrice * first / last
    return formatMoney(abs(snapshot.btcPrice - then), digits: 0)
  }

  /// Low and high over the chart, in the display currency.
  var range: (low: String, high: String)? {
    let prices = history.map(\.price)
    guard snapshot.hasPrice, let last = prices.last, let lo = prices.min(), let hi = prices.max(),
          last > 0 else { return nil }
    let scale = snapshot.btcPrice / last
    return (formatMoney(lo * scale, digits: 0), formatMoney(hi * scale, digits: 0))
  }

  /// Where the price sits between the month's low (0) and high (1).
  var rangePosition: Double? {
    let prices = history.map(\.price)
    guard let last = prices.last, let lo = prices.min(), let hi = prices.max(), hi > lo else {
      return nil
    }
    return (last - lo) / (hi - lo)
  }

  /// "97K", "15.3M": for the round Lock Screen widget.
  var compactPrice: String {
    guard snapshot.hasPrice else { return "—" }
    let v = snapshot.btcPrice
    let (n, unit): (Double, String) =
      v >= 1_000_000_000 ? (v / 1_000_000_000, "B") :
      v >= 1_000_000 ? (v / 1_000_000, "M") :
      v >= 1_000 ? (v / 1_000, "K") : (v, "")
    let digits = n >= 100 || unit.isEmpty ? 0 : 1
    return "\(String(format: "%.\(digits)f", n))\(unit)"
  }

  func formatMoney(_ value: Double, digits: Int) -> String {
    let formatter = NumberFormatter()
    formatter.numberStyle = .decimal
    formatter.maximumFractionDigits = digits
    formatter.minimumFractionDigits = digits
    let number = formatter.string(from: NSNumber(value: value)) ?? "—"
    return "\(snapshot.currencySymbol)\(number)"
  }
}

// MARK: - Price change computation

struct PriceChange {
  let percent: Double
  let label: String
  let isPositive: Bool
}

func computePriceChange(_ history: [PricePoint]) -> PriceChange? {
  let valid = validPriceHistory(history)
  guard let first = valid.first?.price, let last = valid.last?.price, first > 0 else {
    return nil
  }
  let pct = ((last / first) - 1) * 100
  return PriceChange(
    percent: pct,
    label: "\(String(format: "%.1f", abs(pct)))%",
    isPositive: pct >= 0
  )
}

func validPriceHistory(_ history: [PricePoint]) -> [PricePoint] {
  let valid = history
    .filter { $0.price.isFinite && $0.price > 0 && $0.timestamp.isFinite }
    .sorted { $0.timestamp < $1.timestamp }

  guard valid.count > 1 else { return valid }

  let prices = valid.map(\.price)
  guard let minPrice = prices.min(), let maxPrice = prices.max(), minPrice > 0 else {
    return []
  }

  return maxPrice / minPrice <= 20 ? valid : []
}

// MARK: - The bolt

struct FlashBolt: View {
  var height: CGFloat

  var body: some View {
    Image("FlashBolt")
      .resizable()
      .fullColorWhenTinted()
      .scaledToFit()
      .frame(height: height)
      .shadow(color: FlashDesign.goldDeep.opacity(0.35), radius: height * 0.3)
      .shadow(color: Color.black.opacity(0.45), radius: 3, x: 0, y: 2)
      .accessibilityHidden(true)
  }
}

private extension Image {
  /// Keep the bolt's own colours on a tinted iOS 18 Home Screen.
  /// Returns `some View`: newer SDKs type `widgetAccentedRenderingMode` as a
  /// View modifier, so returning `Image` stops the widget compiling there.
  @ViewBuilder
  func fullColorWhenTinted() -> some View {
    if #available(iOSApplicationExtension 18.0, *) {
      self.widgetAccentedRenderingMode(.fullColor)
    } else {
      self
    }
  }
}

// MARK: - Glossy price

/// The price in the logo's dress: glossy gold, green body down and to the left.
struct GlossyPrice: View {
  let text: String
  let value: Double
  var size: CGFloat

  var body: some View {
    Text(text)
      .font(.system(size: size, weight: .heavy, design: .rounded))
      .monospacedDigit()
      .foregroundStyle(FlashDesign.goldText)
      .shadow(color: FlashDesign.greenDeep, radius: 0, x: -size * 0.05, y: size * 0.05)
      .minimumScaleFactor(0.4)
      .allowsTightening(true)
      .lineLimit(1)
      .layoutPriority(1)
      .numericTransition(value)
  }
}

private extension View {
  @ViewBuilder
  func numericTransition(_ value: Double) -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      contentTransition(.numericText(value: value))
    } else {
      self
    }
  }
}

struct WidgetLabel: View {
  let text: String

  var body: some View {
    Text(text.uppercased())
      .font(.system(size: 11, weight: .semibold, design: .rounded))
      .kerning(0.7)
      .foregroundColor(FlashDesign.label)
      .lineLimit(1)
  }
}

// MARK: - Change pill

struct ChangePill: View {
  let change: PriceChange
  var amount: String? = nil

  var body: some View {
    let tint = change.isPositive ? FlashDesign.positive : FlashDesign.negative
    HStack(spacing: 4) {
      Image(systemName: change.isPositive ? "arrowtriangle.up.fill" : "arrowtriangle.down.fill")
        .font(.system(size: 8, weight: .bold))
      Text(amount.map { "\($0) · \(change.label)" } ?? change.label)
        .font(.system(size: 11, weight: .bold, design: .rounded))
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      Text("30D")
        .font(.system(size: 9, weight: .semibold, design: .rounded))
        .opacity(0.7)
    }
    .foregroundColor(tint)
    .padding(.horizontal, 8)
    .padding(.vertical, 3)
    .background(Capsule().fill(tint.opacity(0.16)))
    .overlay(Capsule().strokeBorder(tint.opacity(0.28), lineWidth: 1))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      "\(change.isPositive ? "Up" : "Down") \(change.label) in 30 days"
    )
  }
}

// MARK: - Chart

/// Flash green into gold, a soft glow under the line, a fill that fades to
/// nothing, and a lit dot where the price is now.
struct GlowChart: View {
  let points: [PricePoint]
  var lineWidth: CGFloat = 2.5
  var showsDot = true

  private let line = LinearGradient(
    colors: [FlashDesign.green, Color(red: 0.6, green: 0.88, blue: 0.29), FlashDesign.goldMid],
    startPoint: .leading,
    endPoint: .trailing
  )

  var body: some View {
    GeometryReader { geo in
      let pts = chartPoints(in: geo.size)
      if pts.count > 1, let last = pts.last {
        ZStack {
          AreaShape(points: pts)
            .fill(
              LinearGradient(
                colors: [FlashDesign.goldDeep.opacity(0.26), FlashDesign.green.opacity(0)],
                startPoint: .top,
                endPoint: .bottom
              )
            )
          LineShape(points: pts)
            .stroke(line, style: StrokeStyle(lineWidth: lineWidth * 2.4, lineCap: .round, lineJoin: .round))
            .blur(radius: lineWidth * 1.3)
            .opacity(0.55)
          LineShape(points: pts)
            .stroke(line, style: StrokeStyle(lineWidth: lineWidth, lineCap: .round, lineJoin: .round))
          if showsDot {
            Circle()
              .fill(FlashDesign.goldMid.opacity(0.28))
              .frame(width: lineWidth * 6, height: lineWidth * 6)
              .position(last)
            Circle()
              .fill(FlashDesign.goldMid)
              .overlay(Circle().stroke(Color.white, lineWidth: lineWidth * 0.5))
              .frame(width: lineWidth * 3, height: lineWidth * 3)
              .position(last)
          }
        }
      } else {
        Path { p in
          p.move(to: CGPoint(x: 0, y: geo.size.height * 0.6))
          p.addLine(to: CGPoint(x: geo.size.width, y: geo.size.height * 0.6))
        }
        .stroke(Color.white.opacity(0.12), style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
      }
    }
    .accessibilityHidden(true)
  }

  private func chartPoints(in size: CGSize) -> [CGPoint] {
    let valid = validPriceHistory(points)
    guard valid.count > 1, size.width > 0, size.height > 0 else { return [] }
    let prices = valid.map(\.price)
    guard let lo = prices.min(), let hi = prices.max() else { return [] }

    let top = size.height * 0.14
    let bottom = size.height * 0.08
    // Room for the end dot's halo on the right.
    let right = showsDot ? lineWidth * 4 : 0
    let h = max(size.height - top - bottom, 1)
    let w = max(size.width - right, 1)
    let span = max(hi - lo, hi * 0.004)
    let lastIndex = CGFloat(valid.count - 1)

    return valid.enumerated().map { i, point in
      CGPoint(
        x: CGFloat(i) / lastIndex * w,
        y: top + CGFloat(1 - (point.price - lo) / span) * h
      )
    }
  }
}

private struct LineShape: Shape {
  let points: [CGPoint]
  func path(in rect: CGRect) -> Path { SmoothPath.line(points) }
}

private struct AreaShape: Shape {
  let points: [CGPoint]

  func path(in rect: CGRect) -> Path {
    guard let first = points.first, let last = points.last else { return Path() }
    var path = SmoothPath.line(points)
    path.addLine(to: CGPoint(x: last.x, y: rect.maxY))
    path.addLine(to: CGPoint(x: first.x, y: rect.maxY))
    path.closeSubpath()
    return path
  }
}

/// Catmull-Rom through the points, as Bezier curves.
private enum SmoothPath {
  static func line(_ points: [CGPoint]) -> Path {
    var path = Path()
    guard let first = points.first else { return path }
    path.move(to: first)
    guard points.count > 2 else {
      if points.count == 2 { path.addLine(to: points[1]) }
      return path
    }
    for i in 0..<(points.count - 1) {
      let p0 = points[max(i - 1, 0)]
      let p1 = points[i]
      let p2 = points[i + 1]
      let p3 = points[min(i + 2, points.count - 1)]
      path.addCurve(
        to: p2,
        control1: CGPoint(x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6),
        control2: CGPoint(x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6)
      )
    }
    return path
  }
}

// MARK: - Glass action button

private struct GlassAction: View {
  let title: String
  let systemImage: String
  let tint: Color
  let url: URL
  var stacked = false

  var body: some View {
    Link(destination: url) {
      Group {
        if stacked {
          VStack(spacing: 4) { icon; label }
        } else {
          HStack(spacing: 7) { icon; label }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(
        RoundedRectangle(cornerRadius: 14, style: .continuous)
          .fill(
            LinearGradient(
              colors: [Color.white.opacity(0.13), Color.white.opacity(0.05)],
              startPoint: .top,
              endPoint: .bottom
            )
          )
      )
      .overlay(
        RoundedRectangle(cornerRadius: 14, style: .continuous)
          .strokeBorder(
            LinearGradient(
              colors: [Color.white.opacity(0.2), Color.white.opacity(0.05)],
              startPoint: .top,
              endPoint: .bottom
            ),
            lineWidth: 1
          )
      )
    }
  }

  private var icon: some View {
    Image(systemName: systemImage)
      .font(.system(size: 15, weight: .bold))
      .foregroundColor(tint)
  }

  private var label: some View {
    Text(title)
      .font(.system(size: 12, weight: .bold, design: .rounded))
      .foregroundColor(.white)
      .lineLimit(1)
      .minimumScaleFactor(0.8)
  }
}

// MARK: - Small

private struct SmallWidget: View {
  let model: PriceModel

  var body: some View {
    ZStack(alignment: .topLeading) {
      GlowChart(points: model.history, lineWidth: 2.4)
        .frame(height: 66)
        .frame(maxHeight: .infinity, alignment: .bottom)

      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .top) {
          WidgetLabel(text: "Bitcoin")
            .padding(.top, 2)
          Spacer(minLength: 4)
          FlashBolt(height: 38)
        }
        GlossyPrice(text: model.wholePrice, value: model.snapshot.btcPrice, size: 28)
          .padding(.top, -10)
        if let change = model.change {
          ChangePill(change: change)
            .padding(.top, 7)
        }
      }
      .padding(.horizontal, 15)
      .padding(.top, 13)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .widgetURL(DeepLink.sendHome)
  }
}

// MARK: - Medium

private struct MediumWidget: View {
  let model: PriceModel

  var body: some View {
    HStack(spacing: 0) {
      ZStack(alignment: .topLeading) {
        GlowChart(points: model.history, lineWidth: 2.5)
          .frame(height: 64)
          .frame(maxHeight: .infinity, alignment: .bottom)

        VStack(alignment: .leading, spacing: 0) {
          HStack(spacing: 6) {
            FlashBolt(height: 18)
            WidgetLabel(text: "Bitcoin · \(model.snapshot.currencyCode)")
          }
          GlossyPrice(text: model.price, value: model.snapshot.btcPrice, size: 31)
            .padding(.top, 8)
          if let change = model.change {
            ChangePill(change: change)
              .padding(.top, 8)
          }
        }
        .padding(.leading, 16)
        .padding(.trailing, 10)
        .padding(.top, 16)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)

      VStack(spacing: 8) {
        GlassAction(title: "Scan", systemImage: "qrcode.viewfinder", tint: FlashDesign.goldMid, url: DeepLink.scan, stacked: true)
        GlassAction(title: "Receive", systemImage: "arrow.down.to.line", tint: FlashDesign.positive, url: DeepLink.receive, stacked: true)
      }
      .frame(width: 92)
      .padding(.vertical, 12)
      .padding(.trailing, 12)
    }
    .widgetURL(DeepLink.sendHome)
  }
}

// MARK: - Large

private struct LargeWidget: View {
  let model: PriceModel

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .top) {
        VStack(alignment: .leading, spacing: 0) {
          WidgetLabel(text: "Bitcoin · \(model.snapshot.currencyCode)")
          GlossyPrice(text: model.price, value: model.snapshot.btcPrice, size: 38)
            .padding(.top, 7)
          if let change = model.change {
            ChangePill(change: change, amount: model.changeAmount)
              .padding(.top, 9)
          }
        }
        Spacer(minLength: 8)
        FlashBolt(height: 54)
      }
      .padding(.horizontal, 18)
      .padding(.top, 18)

      GlowChart(points: model.history, lineWidth: 3)
        .frame(maxHeight: .infinity)
        .padding(.top, 6)

      if let range = model.range {
        HStack {
          Text("Low \(range.low)")
          Spacer()
          Text("30 days")
          Spacer()
          Text("High \(range.high)")
        }
        .font(.system(size: 11, weight: .semibold, design: .rounded))
        .monospacedDigit()
        .foregroundColor(FlashDesign.muted)
        .padding(.horizontal, 18)
        .padding(.top, 6)
      }

      HStack(spacing: 10) {
        GlassAction(title: "Scan to pay", systemImage: "qrcode.viewfinder", tint: FlashDesign.goldMid, url: DeepLink.scan)
        GlassAction(title: "Receive", systemImage: "arrow.down.to.line", tint: FlashDesign.positive, url: DeepLink.receive)
      }
      .frame(height: 50)
      .padding(14)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .widgetURL(DeepLink.sendHome)
  }
}

// MARK: - Lock Screen

@available(iOSApplicationExtension 16.0, *)
private struct LockScreenWidget: View {
  let model: PriceModel
  let family: WidgetFamily

  var body: some View {
    switch family {
    case .accessoryCircular:
      Gauge(value: model.rangePosition ?? 0.5) {
        Image(systemName: "bolt.fill")
      } currentValueLabel: {
        VStack(spacing: -1) {
          Image(systemName: "bolt.fill")
            .font(.system(size: 10, weight: .bold))
          Text(model.compactPrice)
            .font(.system(size: 15, weight: .bold, design: .rounded))
            .minimumScaleFactor(0.6)
            .widgetAccentable()
        }
      }
      .gaugeStyle(.accessoryCircular)
      .accessibilityLabel("Bitcoin \(model.price)")
      .lockScreenBackground()
      .widgetURL(DeepLink.sendHome)

    case .accessoryInline:
      Group {
        if let change = model.change {
          Text("\(Image(systemName: "bolt.fill")) BTC \(model.wholePrice) \(change.isPositive ? "▲" : "▼")\(change.label)")
        } else {
          Text("\(Image(systemName: "bolt.fill")) BTC \(model.wholePrice)")
        }
      }
      .lockScreenBackground()
      .widgetURL(DeepLink.sendHome)

    default:
      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: 4) {
          Image(systemName: "bolt.fill")
          Text("Bitcoin")
          if let change = model.change {
            Text("\(change.isPositive ? "▲" : "▼")\(change.label)")
              .opacity(0.75)
          }
        }
        .font(.system(size: 12, weight: .semibold, design: .rounded))
        Text(model.wholePrice)
          .font(.system(size: 22, weight: .heavy, design: .rounded))
          .monospacedDigit()
          .minimumScaleFactor(0.6)
          .lineLimit(1)
          .widgetAccentable()
        MonoSparkline(points: model.history)
          .frame(height: 16)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .lockScreenBackground()
      .widgetURL(DeepLink.sendHome)
    }
  }
}

/// One-colour line for the Lock Screen, which tints everything itself.
private struct MonoSparkline: View {
  let points: [PricePoint]

  var body: some View {
    GeometryReader { geo in
      let valid = validPriceHistory(points)
      let prices = valid.map(\.price)
      if valid.count > 1, let lo = prices.min(), let hi = prices.max() {
        let span = max(hi - lo, hi * 0.004)
        let pts = valid.enumerated().map { i, p in
          CGPoint(
            x: CGFloat(i) / CGFloat(valid.count - 1) * geo.size.width,
            y: 1.5 + CGFloat(1 - (p.price - lo) / span) * (geo.size.height - 3)
          )
        }
        LineShape(points: pts)
          .stroke(style: StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round))
      }
    }
    .accessibilityHidden(true)
  }
}

private extension View {
  @ViewBuilder
  func lockScreenBackground() -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      containerBackground(for: .widget) { Color.clear }
    } else {
      self
    }
  }
}
