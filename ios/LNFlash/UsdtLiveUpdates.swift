import ActivityKit
import CryptoKit
import Foundation
import Security

extension PaymentFlight {
    static func resumeUsdtObservers() {
        if #available(iOS 16.2, *) { Task { @MainActor in UsdtLiveUpdates.shared.resume() } }
    }

    @objc(followUsdt:amountMinor:stage:receiptId:endpoint:wallet:address:network:hideAmount:resolve:reject:)
    func followUsdt(_ key: String, amountMinor: NSNumber, stage: NSNumber, receiptId: String, endpoint: String,
                    wallet: String, address: String, network: String, hideAmount: Bool,
                    resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        guard #available(iOS 16.2, *), isLowerHex(key, 64), isLowerHex(receiptId, 64),
              (1...1_000_000_000_000_000).contains(amountMinor.int64Value), (-1...1).contains(stage.intValue),
              amountMinor.doubleValue == Double(amountMinor.int64Value), network == "ETHEREUM",
              !wallet.isEmpty, wallet.utf8.count <= 128, address.hasPrefix("0x"), isLowerHex(String(address.dropFirst(2)).lowercased(), 40),
              UsdtLiveUpdateContract.endpointURL(endpoint) != nil,
              UsdtLiveUpdateContract.saleKey(endpoint: endpoint, receiptId: receiptId) == key else {
            reject("flight_unavailable", "Lock screen updates are unavailable.", nil)
            return
        }
        Task { @MainActor in
            do {
                try await UsdtFlightTracker.shared.followUsdt(key, amountMinor.intValue, stage.intValue, receiptId, endpoint, hideAmount)
                resolve("")
            } catch { reject("flight_unavailable", "Could not follow this payment.", nil) }
        }
    }

    @objc(stopAllUsdt:reject:)
    func stopAllUsdt(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        Task { @MainActor in
            if #available(iOS 16.2, *) { await UsdtFlightTracker.shared.closeSession() }
            resolve("")
        }
    }

    @objc(stopUsdt:resolve:reject:)
    func stopUsdt(_ key: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        guard isLowerHex(key, 64) else { reject("flight_unavailable", "Invalid payment.", nil); return }
        Task { @MainActor in
            if #available(iOS 16.2, *) {
                UsdtLiveUpdates.shared.withdraw(key, close: true)
                for activity in Activity<UsdtFlightAttributes>.activities where activity.attributes.saleKey == key {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
            resolve("")
        }
    }
}

@available(iOS 16.2, *)
@MainActor
private final class UsdtFlightTracker {
    static let shared = UsdtFlightTracker()
    private var sessionGeneration = 0

    func closeSession() async {
        sessionGeneration &+= 1
        let activities = Activity<UsdtFlightAttributes>.activities
        let keys = Set(UsdtConsentVault.keys()).union(activities.map { $0.attributes.saleKey })
        for key in keys { UsdtLiveUpdates.shared.withdraw(key, close: true) }
        for activity in activities { await activity.end(nil, dismissalPolicy: .immediate) }
    }

    /// Flash: show the foreground status, then make sure the activity's push
    /// token is enrolled. Only a newly started activity waits for (and requires)
    /// Flash's acceptance; an existing follow enrols or re-enrols in the background.
    func followUsdt(_ key: String, _ amountMinor: Int, _ stage: Int, _ receiptId: String, _ endpoint: String, _ hideAmount: Bool) async throws {
        let generation = sessionGeneration
        try await serially(key) {
            guard generation == self.sessionGeneration, ActivityAuthorizationInfo().areActivitiesEnabled else { throw CocoaError(.userCancelled) }
            let live = UsdtLiveUpdates.shared
            guard let standing = live.reconcile(key) else { throw CocoaError(.fileReadNoPermission) }
            // Dismissed by the shopper or the system, or stopped: a later status never brings it back.
            if standing == .closed { return }
            let exists = Activity<UsdtFlightAttributes>.activities.contains { $0.attributes.saleKey == key }
            if !exists, stage < UsdtFlightAttributes.usdtTerminalStage, !UsdtTerminalLedger.contains(key) {
                guard live.admitStart(key), await live.settle(key) else { throw CocoaError(.userCancelled) }
            }
            guard generation == self.sessionGeneration else { throw CocoaError(.userCancelled) }
            guard let shown = try await self.showUsdt(key, amountMinor, stage, hideAmount: hideAmount) else {
                live.withdraw(key, close: true)   // terminal flower already shown
                return
            }
            guard generation == self.sessionGeneration else {
                live.withdraw(key, close: true)
                await shown.activity.end(nil, dismissalPolicy: .immediate)
                throw CocoaError(.userCancelled)
            }
            // Terminal: no further pushes are needed. Idempotent.
            if UsdtTerminalLedger.contains(key) {
                live.withdraw(key, close: true)
                return
            }
            guard shown.created else {
                live.adopt(key, receiptId, endpoint, shown.activity)
                return
            }
            guard live.begin(key, receiptId, endpoint, shown.activity),
                  await live.awaitEnrollment(key, shown.activity.id), generation == self.sessionGeneration else {
                await live.abandon(key, shown.activity)
                throw CocoaError(.userCancelled)
            }
        }
    }

    /// Monotonic: a stale or duplicate status never moves the bird backwards or
    /// replays a flutter, and the terminal flutter plays at most once per checkout,
    /// including after the ended activity has been dismissed. nil when the
    /// terminal flower was already shown.
    private func showUsdt(_ key: String, _ amountMinor: Int, _ stage: Int, hideAmount: Bool) async throws
        -> (activity: Activity<UsdtFlightAttributes>, created: Bool)? {
        let terminal = UsdtFlightAttributes.usdtTerminalStage
        if UsdtTerminalLedger.contains(key) { return nil }
        let beat = stage >= 0
        let content = ActivityContent(state: UsdtFlightAttributes.ContentState(stage: stage, cents: 0, folded: beat), staleDate: nil)
        if let existing = Activity<UsdtFlightAttributes>.activities.first(where: { $0.attributes.saleKey == key }) {
            guard existing.attributes.amountMinor == (hideAmount ? nil : amountMinor) else {
                if hideAmount { await existing.end(nil, dismissalPolicy: .immediate); UsdtLiveUpdates.shared.withdraw(key, close: true) }
                throw CocoaError(.fileReadCorruptFile)
            }
            // A push may already have delivered the terminal flower.
            if existing.content.state.stage >= terminal { UsdtTerminalLedger.insert(key) }
            guard existing.activityState == .active, stage > existing.content.state.stage else {
                return (existing, false)
            }
            if stage == terminal { UsdtTerminalLedger.insert(key) }
            await existing.update(content)
            if beat { settleWing(existing, stage, 0, terminal: terminal) }
            return (existing, false)
        }
        guard stage < terminal else { return nil }
        let attributes = UsdtFlightAttributes(saleKey: key, amountMinor: hideAmount ? nil : amountMinor)
        let activity = try Activity.request(attributes: attributes, content: content, pushType: .token)
        if stage == terminal { UsdtTerminalLedger.insert(key) }
        if beat { settleWing(activity, stage, 0, terminal: terminal) }
        return (activity, true)
    }

    // One USDT operation per sale at a time, so the checkout screen and the
    // background watcher can never both start an activity for the same sale.
    private var queues: [String: (Int, Task<Void, Never>)] = [:]
    private var queueSerial = 0
    private func serially(_ key: String, _ body: @escaping @MainActor () async throws -> Void) async throws {
        let previous = queues[key]?.1
        queueSerial += 1
        let mine = queueSerial
        let work = Task<Error?, Never> { @MainActor in
            await previous?.value
            do { try await body(); return nil } catch { return error }
        }
        queues[key] = (mine, Task { @MainActor in _ = await work.value })
        let failure = await work.value
        if queues[key]?.0 == mine { queues[key] = nil }
        if let failure { throw failure }
    }


    private func settleWing(_ activity: Activity<UsdtFlightAttributes>, _ stage: Int, _ cents: Int, terminal: Int = 3) {
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_900_000_000)
            guard activity.activityState == .active, activity.content.state.stage == stage,
                  activity.content.state.folded == true else { return }
            let resting = ActivityContent(state: UsdtFlightAttributes.ContentState(stage: stage, cents: cents, folded: false), staleDate: nil)
            if stage == terminal {
                await activity.end(resting, dismissalPolicy: .after(Date().addingTimeInterval(300)))
            } else {
                await activity.update(resting)
            }
        }
    }

}

/// Durable record of USDT checkouts whose terminal flower has been shown. Holds
/// only correlation hashes, never a receipt. Bounded to the most recent keys.
private enum UsdtTerminalLedger {
    private static let name = "PaymentFlight.usdtTerminal.v1"
    private static let limit = 64
    static func contains(_ key: String) -> Bool {
        (UserDefaults.standard.stringArray(forKey: name) ?? []).contains(key)
    }
    static func insert(_ key: String) {
        var keys = UserDefaults.standard.stringArray(forKey: name) ?? []
        guard !keys.contains(key) else { return }
        keys.append(key)
        UserDefaults.standard.set(Array(keys.suffix(limit)), forKey: name)
    }
}


private func isLowerHex(_ value: String, _ count: Int) -> Bool {
    value.utf8.count == count && value.utf8.allSatisfy { (0x30...0x39).contains($0) || (0x61...0x66).contains($0) }
}

private func lowerHex<S: Sequence>(_ bytes: S) -> String where S.Element == UInt8 {
    bytes.map { String(format: "%02x", $0) }.joined()
}

// MARK: - USDT lock-screen consent (Flash backend)

/// The fixed request. Only the two public Flash GraphQL origins, byte for byte:
/// the sale key is derived from the exact string.
private enum UsdtLiveUpdateContract {
    static let mutation = "mutation PosUsdtLiveUpdateConsent($input:PosUsdtLiveUpdateConsentInput!)"
        + "{posUsdtLiveUpdateConsent(input:$input){accepted}}"
    static let endpoints: Set<String> = ["https://api.test.flashapp.me/graphql", "https://api.flashapp.me/graphql"]
    static let maxBody = 65_536

    static func endpointURL(_ raw: String) -> URL? {
        guard endpoints.contains(raw), let url = URL(string: raw), url.absoluteString == raw,
              url.scheme == "https", url.user == nil, url.password == nil, url.port == nil,
              url.query == nil, url.fragment == nil, url.path == "/graphql",
              let host = url.host, host == "api.flashapp.me" || host == "api.test.flashapp.me" else { return nil }
        return url
    }

    /// SHA-256("flash.pos.usdt-flight.v1\n" + endpoint + "\n" + receiptId), lowercase hex.
    static func saleKey(endpoint: String, receiptId: String) -> String {
        lowerHex(SHA256.hash(data: Data(("flash.pos.usdt-flight.v1\n" + endpoint + "\n" + receiptId).utf8)))
    }

    static func outcome(_ data: Data) -> ConsentOutcome {
        guard data.count <= maxBody, let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            return .retry(after: 0)   // not GraphQL (e.g. a captive portal): try again later
        }
        if let errors = json["errors"] as? [Any], !errors.isEmpty {
            let codes = errors.compactMap { (($0 as? [String: Any])?["extensions"] as? [String: Any])?["code"] as? String }
            if codes.contains(where: { ["RATE_LIMITED", "TOO_MANY_REQUESTS", "TOO_MANY_REQUEST"].contains($0) }) {
                return .retry(after: 30)
            }
            if codes.contains(where: { ["INTERNAL_SERVER_ERROR", "SERVICE_UNAVAILABLE", "TIMEOUT"].contains($0) }) {
                return .retry(after: 0)
            }
            return .refused
        }
        guard let payload = (json["data"] as? [String: Any])?["posUsdtLiveUpdateConsent"] as? [String: Any],
              let accepted = payload["accepted"] as? Bool else { return .refused }
        return accepted ? .accepted : .refused
    }
}

private enum ConsentOutcome: Equatable { case accepted, refused, retry(after: TimeInterval) }
private enum ConsentAction: String, Codable { case enroll = "ENROLL", withdraw = "WITHDRAW" }

private struct ConsentInput: Encodable {
    // Route to the Flash Mobile APNs topic. An older POS-only API rejects this field.
    let client = "FLASH_MOBILE"
    let action: String
    let receiptId: String
    let saleKey: String
    let activityId: String
    let tokenSequence: Int
    let pushToken: String?   // ENROLL only; omitted for WITHDRAW
}

private struct ConsentRequest: Encodable {
    struct Variables: Encodable { let input: ConsentInput }
    let operationName = "PosUsdtLiveUpdateConsent"
    let query = UsdtLiveUpdateContract.mutation
    let variables: Variables
}

/// Redirects are refused (the 3xx is then treated as a refusal), and no
/// credential challenge is ever answered. TLS validation is the system default.
private final class RefuseRedirects: NSObject, URLSessionTaskDelegate {
    static let shared = RefuseRedirects()
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust {
            completionHandler(.performDefaultHandling, nil)
        } else {
            completionHandler(.cancelAuthenticationChallenge, nil)
        }
    }
}

/// Keychain record for one followed sale, so a restarted process can reattach,
/// retry with the same sequence and withdraw. Holds the receipt only while an
/// enrolment may be live, and never the push token (only its digest).
private struct UsdtConsent: Codable {
    var endpoint: String
    var serial: Int
    var sequence = 0                     // last tokenSequence assigned; never reused for new work
    var receiptId: String? = nil
    var activityId: String? = nil
    var tokenDigest: String? = nil
    var action: ConsentAction? = nil     // the request carrying `sequence`
    var pending = false                  // that request is not yet answered
    var accepted = false
    var everSent = false                 // an ENROLL for this activity left the device
    var closed = false                   // dismissed/stopped/terminal: never re-enrol this sale

    mutating func forget() { receiptId = nil; activityId = nil; tokenDigest = nil; everSent = false }
}

private enum VaultRead { case found(UsdtConsent), absent, unavailable }

private enum UsdtConsentVault {
    static let service = "com.lnflash.usdt-live-update.v1"
    static let limit = 64

    private static func query(_ account: String?) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
        if let account { q[kSecAttrAccount as String] = account }
        return q
    }

    static func read(_ key: String) -> VaultRead {
        var q = query(key)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        switch SecItemCopyMatching(q as CFDictionary, &out) {
        case errSecSuccess:
            guard let data = out as? Data, let record = try? JSONDecoder().decode(UsdtConsent.self, from: data) else {
                return .unavailable
            }
            return .found(record)
        case errSecItemNotFound: return .absent
        default: return .unavailable   // e.g. before first unlock
        }
    }

    @discardableResult
    static func save(_ key: String, _ record: UsdtConsent) -> Bool {
        guard let data = try? JSONEncoder().encode(record) else { return false }
        let attributes: [String: Any] = [kSecValueData as String: data,
                                         kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = SecItemUpdate(query(key) as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            return SecItemAdd(query(key).merging(attributes) { $1 } as CFDictionary, nil) == errSecSuccess
        }
        return status == errSecSuccess
    }

    static func keys() -> [String] {
        var q = query(nil)
        q[kSecReturnAttributes as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitAll
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let items = out as? [[String: Any]] else { return [] }
        return items.compactMap { $0[kSecAttrAccount as String] as? String }.filter { isLowerHex($0, 64) }
    }

    static func nextSerial() -> Int {
        let name = "PaymentFlight.usdtConsentSerial.v1"
        let next = UserDefaults.standard.integer(forKey: name) + 1
        UserDefaults.standard.set(next, forKey: name)
        return next
    }

    /// Drops the oldest finished records beyond the limit. A record that may
    /// still owe a withdrawal is never dropped.
    static func prune() {
        let all = keys()
        guard all.count > limit else { return }
        let finished = all.compactMap { key -> (String, Int)? in
            guard case .found(let r) = read(key), !r.pending, r.receiptId == nil else { return nil }
            return (key, r.serial)
        }.sorted { $0.1 < $1.1 }
        for (key, _) in finished.prefix(all.count - limit) { SecItemDelete(query(key) as CFDictionary) }
    }
}

/// Enrols and withdraws Live Activity push tokens with Flash.
///
/// tokenSequence starts at 1 and increases with each new token and each
/// withdrawal; a retry resends the same request with the same sequence. All
/// timing uses the monotonic clock, so changing the device clock cannot lift a
/// rate cap or reorder requests. Nothing here is logged.
@available(iOS 16.2, *)
@MainActor
private final class UsdtLiveUpdates {
    static let shared = UsdtLiveUpdates()
    enum Standing { case open, closed }

    private let session: URLSession
    private var drives: [String: Task<Void, Never>] = [:]
    private var watched = Set<String>()
    private var sends: [(key: String, at: TimeInterval)] = []
    private var starts: [String: [TimeInterval]] = [:]
    private var notBefore: TimeInterval = 0
    private static var now: TimeInterval { ProcessInfo.processInfo.systemUptime }

    private init() {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never
        config.urlCredentialStorage = nil
        config.waitsForConnectivity = false
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 15
        session = URLSession(configuration: config, delegate: RefuseRedirects.shared, delegateQueue: nil)
    }

    // MARK: Lifecycle

    func resume() {
        for key in UsdtConsentVault.keys() { _ = reconcile(key) }
    }

    /// Brings one sale's record in line with its activity. nil when the
    /// Keychain cannot be read yet.
    func reconcile(_ key: String) -> Standing? {
        switch UsdtConsentVault.read(key) {
        case .unavailable: return nil
        case .absent: return .open
        case .found(let record):
            if record.receiptId != nil, record.action != .withdraw, let id = record.activityId {
                guard let activity = liveActivity(id, key) else {
                    // Dismissed or ended while no observer ran (e.g. the process was gone).
                    withdraw(key, close: true)
                    return .closed
                }
                attach(key, activity)
            }
            if record.pending { drive(key) }
            return record.closed ? .closed : .open
        }
    }

    /// A new activity for an explicit follow. Fails if the record cannot be kept.
    func begin(_ key: String, _ receiptId: String, _ endpoint: String, _ activity: Activity<UsdtFlightAttributes>) -> Bool {
        guard UUID(uuidString: activity.id) != nil else { return false }
        var record: UsdtConsent
        switch UsdtConsentVault.read(key) {
        case .unavailable: return false
        case .absent: record = UsdtConsent(endpoint: endpoint, serial: UsdtConsentVault.nextSerial())
        case .found(let existing): record = existing
        }
        guard !record.closed, !record.pending else { return false }
        bind(&record, receiptId, endpoint, activity.id)
        guard UsdtConsentVault.save(key, record) else { return false }
        UsdtConsentVault.prune()
        attach(key, activity)
        return true
    }

    /// An already-followed sale whose activity exists (e.g. after a restart or
    /// an upgrade): enrol in the background if it is not yet.
    func adopt(_ key: String, _ receiptId: String, _ endpoint: String, _ activity: Activity<UsdtFlightAttributes>) {
        guard liveActivity(activity.id, key) != nil, UUID(uuidString: activity.id) != nil else { return }
        switch UsdtConsentVault.read(key) {
        case .unavailable: return
        case .absent:
            var record = UsdtConsent(endpoint: endpoint, serial: UsdtConsentVault.nextSerial())
            bind(&record, receiptId, endpoint, activity.id)
            guard UsdtConsentVault.save(key, record) else { return }
        case .found(var record):
            guard !record.closed else { return }
            if record.receiptId == nil || record.activityId != activity.id {
                guard !(record.pending && record.action == .withdraw) else { return }   // let it finish first
                bind(&record, receiptId, endpoint, activity.id)
                guard UsdtConsentVault.save(key, record) else { return }
            }
        }
        attach(key, activity)
    }

    private func bind(_ record: inout UsdtConsent, _ receiptId: String, _ endpoint: String, _ activityId: String) {
        record.endpoint = endpoint
        record.receiptId = receiptId
        record.activityId = activityId
        record.tokenDigest = nil
        record.action = nil
        record.pending = false
        record.accepted = false
        record.everSent = false
    }

    /// Waits for Flash to accept the first token of a new activity.
    func awaitEnrollment(_ key: String, _ activityId: String) async -> Bool {
        let deadline = Self.now + 25
        while Self.now < deadline {
            guard case .found(let r) = UsdtConsentVault.read(key), r.activityId == activityId,
                  r.action != .withdraw, !r.closed else { return false }
            if r.action == .enroll {
                if !r.pending { return r.accepted }
                if drives[key] == nil { return false }   // retries exhausted
            }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
        return false
    }

    /// Lets an earlier withdrawal for this sale finish before a new activity enrols.
    func settle(_ key: String) async -> Bool {
        let deadline = Self.now + 12
        while true {
            switch UsdtConsentVault.read(key) {
            case .unavailable: return false
            case .absent: return true
            case .found(let r):
                guard r.pending && r.action == .withdraw else { return true }
                if drives[key] == nil || Self.now >= deadline { return false }
            }
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
    }

    /// Initial follow failed: withdraw anything that may have reached Flash and
    /// remove the activity. Not `closed`, so a later follow may try again.
    func abandon(_ key: String, _ activity: Activity<UsdtFlightAttributes>) async {
        withdraw(key, close: false)
        await activity.end(nil, dismissalPolicy: .immediate)
    }

    /// Idempotent: a withdrawal already under way keeps its sequence.
    func withdraw(_ key: String, close: Bool) {
        guard case .found(var record) = UsdtConsentVault.read(key) else { return }
        if close { record.closed = true }
        if record.action != .withdraw {
            if record.everSent, record.receiptId != nil, record.activityId != nil {
                record.sequence += 1
                record.action = .withdraw
                record.pending = true
                record.accepted = false
            } else {
                // No enrolment ever left the device: nothing to withdraw.
                record.forget()
                record.action = nil
                record.pending = false
            }
        }
        guard UsdtConsentVault.save(key, record) else { return }
        if record.pending { drive(key) }
    }

    // MARK: Observation

    private func liveActivity(_ activityId: String?, _ key: String) -> Activity<UsdtFlightAttributes>? {
        Activity<UsdtFlightAttributes>.activities.first {
            $0.id == activityId && $0.attributes.saleKey == key &&
                ($0.activityState == .active || $0.activityState == .stale)
        }
    }

    private func attach(_ key: String, _ activity: Activity<UsdtFlightAttributes>) {
        if let token = activity.pushToken { tokenArrived(key, activity, token) }
        let id = activity.id
        guard watched.insert(id).inserted else { return }
        Task { @MainActor in
            for await token in activity.pushTokenUpdates { self.tokenArrived(key, activity, token) }
        }
        Task { @MainActor in
            for await state in activity.activityStateUpdates {
                if state == .ended || state == .dismissed { self.activityEnded(key, id) }
            }
            self.watched.remove(id)
        }
    }

    /// Initial token or rotation: a new token always takes a new sequence.
    private func tokenArrived(_ key: String, _ activity: Activity<UsdtFlightAttributes>, _ token: Data) {
        guard (1...256).contains(token.count), liveActivity(activity.id, key) != nil,
              case .found(var record) = UsdtConsentVault.read(key), !record.closed, record.receiptId != nil,
              record.activityId == activity.id, record.action != .withdraw else { return }
        let digest = lowerHex(SHA256.hash(data: token))
        if digest == record.tokenDigest {
            if record.pending { drive(key) }
            return
        }
        record.sequence += 1
        record.tokenDigest = digest
        record.action = .enroll
        record.pending = true
        record.accepted = false
        guard UsdtConsentVault.save(key, record) else { return }
        drive(key)
    }

    private func activityEnded(_ key: String, _ activityId: String) {
        guard case .found(let record) = UsdtConsentVault.read(key), record.activityId == activityId,
              record.action != .withdraw else { return }
        withdraw(key, close: true)
    }

    // MARK: Delivery

    /// Client caps per sale: 3 new activities per 10 minutes, 10 s apart.
    func admitStart(_ key: String) -> Bool {
        let now = Self.now
        var times = (starts[key] ?? []).filter { now - $0 < 600 }
        defer { starts[key] = times }
        guard times.count < 3, times.last.map({ now - $0 >= 10 }) ?? true else { return false }
        times.append(now)
        return true
    }

    /// Client caps on requests: 8 per sale per 10 minutes, 20 per minute overall,
    /// and any pause Flash asked for. Returns the wait, or nil to send now.
    private func admitSend(_ key: String) -> TimeInterval? {
        let now = Self.now
        if notBefore > now { return notBefore - now }
        sends.removeAll { now - $0.at >= 600 }
        let mine = sends.filter { $0.key == key }
        if mine.count >= 8, let first = mine.first { return 600 - (now - first.at) }
        let minute = sends.filter { now - $0.at < 60 }
        if minute.count >= 20, let first = minute.first { return 60 - (now - first.at) }
        sends.append((key: key, at: now))
        return nil
    }

    private func drive(_ key: String) {
        guard drives[key] == nil else { return }
        drives[key] = Task { @MainActor in
            await self.run(key)
            self.drives[key] = nil
        }
    }

    /// Sends the record's pending request until answered. Transient failures
    /// back off (2, 4, 8 s) and leave it pending for the next activation.
    private func run(_ key: String) async {
        var failures = 0
        var turns = 0
        while failures < 4, turns < 16 {
            turns += 1
            guard case .found(var record) = UsdtConsentVault.read(key), record.pending, let action = record.action,
                  let receiptId = record.receiptId, let activityId = record.activityId,
                  let url = UsdtLiveUpdateContract.endpointURL(record.endpoint) else { return }
            var token: String?
            if action == .enroll {
                guard let activity = liveActivity(activityId, key) else {
                    withdraw(key, close: true)   // gone before its token was enrolled
                    continue
                }
                guard let data = activity.pushToken else { return }   // pushTokenUpdates restarts this
                let digest = lowerHex(SHA256.hash(data: data))
                if digest != record.tokenDigest {
                    tokenArrived(key, activity, data)
                    continue
                }
                token = lowerHex(data)
            }
            if let wait = admitSend(key) {
                try? await Task.sleep(nanoseconds: UInt64(min(max(wait, 1), 600) * 1_000_000_000))
                continue
            }
            let sequence = record.sequence
            if action == .enroll, !record.everSent {
                record.everSent = true   // from now on a failure must be followed by WITHDRAW
                guard UsdtConsentVault.save(key, record) else { return }
            }
            let outcome = await send(url, ConsentInput(action: action.rawValue, receiptId: receiptId, saleKey: key,
                                                       activityId: activityId, tokenSequence: sequence, pushToken: token))
            guard case .found(var latest) = UsdtConsentVault.read(key), latest.pending,
                  latest.sequence == sequence, latest.action == action else {
                failures = 0   // superseded by newer work, which the next turn sends
                continue
            }
            switch outcome {
            case .accepted, .refused:
                latest.pending = false
                latest.accepted = outcome == .accepted
                if action == .withdraw { latest.forget() }
                UsdtConsentVault.save(key, latest)
            case .retry(let after):
                failures += 1
                guard failures < 4 else { return }
                let backoff = max(Double(1 << failures), after)
                try? await Task.sleep(nanoseconds: UInt64(min(backoff, 300) * 1_000_000_000))
            }
        }
    }

    private func send(_ url: URL, _ input: ConsentInput) async -> ConsentOutcome {
        guard let body = try? JSONEncoder().encode(ConsentRequest(variables: .init(input: input))) else { return .refused }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        request.httpMethod = "POST"
        request.httpShouldHandleCookies = false
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = body
        let result: (Data, URLResponse)
        do { result = try await session.data(for: request, delegate: RefuseRedirects.shared) } catch { return .retry(after: 0) }
        let (data, response) = result
        guard let http = response as? HTTPURLResponse, http.url?.absoluteString == url.absoluteString else { return .refused }
        let outcome: ConsentOutcome
        switch http.statusCode {
        case 200: outcome = UsdtLiveUpdateContract.outcome(data)
        case 429: outcome = .retry(after: min(max(Double(http.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 30, 1), 300))
        case 408, 500...599: outcome = .retry(after: 0)
        default: outcome = .refused   // includes a refused redirect
        }
        if case .retry(let after) = outcome, after > 0 { notBefore = max(notBefore, Self.now + after) }
        return outcome
    }
}
