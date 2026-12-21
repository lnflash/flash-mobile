import ActivityKit
import Foundation

@available(iOS 16.2, *)
struct PaymentFlightAttributes: ActivityAttributes {
    // Unchanged wire format. Existing Bitcoin activities and relay push payloads
    // ({stage, cents, folded?, singleStroke?}) decode exactly as before. USDT uses
    // the same fields: stage -1 awaiting, 0 detected, 1 paid (terminal); cents 0.
    struct ContentState: Codable, Hashable {
        let stage: Int
        let cents: Int
        var folded: Bool? = nil
        var singleStroke: Bool? = nil
    }
    let saleKey: String
    let sats: Int
    // Added for USDT. Optional `var`s decode as nil from activities started by
    // earlier builds, which therefore remain Bitcoin flights.
    var rail: String? = nil
    /// USDT amount in minor units (cents). Never shown in sats.
    var amountMinor: Int? = nil

    var isUsdt: Bool { rail == PaymentFlightAttributes.usdtRail }
    static let usdtRail = "usdt"
    static let usdtTerminalStage = 1
}
