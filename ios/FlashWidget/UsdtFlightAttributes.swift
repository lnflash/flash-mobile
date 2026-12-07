import ActivityKit

/// Separate from Bitcoin flights so an update sent to one rail cannot decode on the other.
@available(iOS 16.2, *)
struct UsdtFlightAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let stage: Int
        let cents: Int
        var folded: Bool?
        var singleStroke: Bool?
    }

    let saleKey: String
    /// Omitted entirely when the user has hidden balances.
    let amountMinor: Int?
    static let usdtTerminalStage = 1
}
