import ActivityKit
import CryptoKit
import Foundation
import Security

@objc(PaymentFlight)
final class PaymentFlight: NSObject {
    private var activeObserver: NSObjectProtocol?

    override init() {
        super.init()
        // A followed USDT sale outlives the process: reattach its token and
        // dismissal observers and finish any pending consent request on launch
        // and whenever the app becomes active again.
        activeObserver = NotificationCenter.default.addObserver(
            forName: Notification.Name("UIApplicationDidBecomeActiveNotification"), object: nil, queue: nil) { _ in
            PaymentFlight.resumeLiveUpdates()
        }
        PaymentFlight.resumeLiveUpdates()
    }

    deinit {
        if let activeObserver { NotificationCenter.default.removeObserver(activeObserver) }
    }

    private static func resumeLiveUpdates() {
        Task { @MainActor in
            if #available(iOS 16.2, *) { UsdtLiveUpdates.shared.resume() }
        }
    }

    @objc static func requiresMainQueueSetup() -> Bool { false }
    @objc static func startPreviewRehearsal() {
        guard #available(iOS 16.2, *), Bundle.main.bundleIdentifier == "com.flash.pos.preview",
              ProcessInfo.processInfo.arguments.contains("-FlashWingRehearsal"),
              let key = UserDefaults.standard.string(forKey: "FlashWingRehearsal"),
              key.count == 64, key.allSatisfy({ "0123456789abcdef".contains($0) }) else { return }
        Task { @MainActor in
            try? await PaymentFlightTracker.shared.track(key, 0, -1, 0)
        }
    }

    @objc(dismissWaiting:resolve:reject:)
    func dismissWaiting(_ key: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        Task { @MainActor in
            if #available(iOS 16.2, *) {
                let matching = Activity<PaymentFlightAttributes>.activities.filter { $0.attributes.saleKey == key }
                for activity in matching where activity.content.state.stage < 0 {
                    // Withdraw before ending, so the dismissal observer sees a withdrawal already under way.
                    if activity.attributes.isUsdt { UsdtLiveUpdates.shared.withdraw(key, close: true) }
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
                // Already gone (e.g. swiped away while the app was not running). A no-op unless followed.
                if matching.isEmpty { UsdtLiveUpdates.shared.withdraw(key, close: true) }
            }
            resolve("")
        }
    }

    @objc(track:sats:stage:cents:resolve:reject:)
    func track(_ key: String, sats: NSNumber, stage: NSNumber, cents: NSNumber,
               resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        guard #available(iOS 16.2, *), key.utf8.count == 64, key.allSatisfy({ "0123456789abcdef".contains($0) }),
              (1...2_100_000_000_000_000).contains(sats.intValue), (-1...3).contains(stage.intValue),
              cents.intValue >= 0, stage.intValue == 3 || cents.intValue == 0 else {
            reject("flight_unavailable", "Lock screen updates are unavailable.", nil)
            return
        }
        Task { @MainActor in
            do {
                try await PaymentFlightTracker.shared.track(key, sats.intValue, stage.intValue, cents.intValue)
                resolve("")
            } catch { reject("flight_unavailable", "Could not show the lock screen update.", error) }
        }
    }

    /// USDT, private preview only: `key` is SHA-256 of the scoped receipt and the
    /// receipt never reaches native code. The push token goes only to the lab
    /// relay. Stage -1 awaiting, 0 detected, 1 paid. Amount in minor units.
    @objc(trackUsdt:amountMinor:stage:resolve:reject:)
    func trackUsdt(_ key: String, amountMinor: NSNumber, stage: NSNumber,
                   resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        guard #available(iOS 16.2, *), key.utf8.count == 64, key.allSatisfy({ "0123456789abcdef".contains($0) }),
              (1...1_000_000_000_000_000).contains(amountMinor.int64Value),
              (-1...1).contains(stage.intValue) else {
            reject("flight_unavailable", "Lock screen updates are unavailable.", nil)
            return
        }
        Task { @MainActor in
            do {
                try await PaymentFlightTracker.shared.trackUsdt(key, amountMinor.intValue, stage.intValue)
                resolve("")
            } catch { reject("flight_unavailable", "Could not show the lock screen update.", error) }
        }
    }

    /// USDT on Flash: called only for a sale the shopper chose to follow. Shows
    /// or advances the activity from the foreground (authoritative) status and
    /// enrols its push token with Flash. A newly started follow resolves only once
    /// Flash accepted the enrolment; otherwise the activity is removed and this
    /// rejects. Errors carry no receipt, token, URL or server detail.
    @objc(followUsdt:amountMinor:stage:receiptId:endpoint:resolve:reject:)
    func followUsdt(_ key: String, amountMinor: NSNumber, stage: NSNumber, receiptId: String, endpoint: String,
                    resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        guard #available(iOS 16.2, *), isLowerHex(key, 64), isLowerHex(receiptId, 64),
              (1...1_000_000_000_000_000).contains(amountMinor.int64Value), (-1...1).contains(stage.intValue),
              UsdtLiveUpdateContract.endpointURL(endpoint) != nil,
              UsdtLiveUpdateContract.saleKey(endpoint: endpoint, receiptId: receiptId) == key else {
            reject("flight_unavailable", "Lock screen updates are unavailable.", nil)
            return
        }
        Task { @MainActor in
            do {
                try await PaymentFlightTracker.shared.followUsdt(key, amountMinor.intValue, stage.intValue, receiptId, endpoint)
                resolve("")
            } catch { reject("flight_unavailable", "Lock screen updates are unavailable.", nil) }
        }
    }

    /// Reattach followed sales after a restart. Idempotent.
    @objc(resumeUsdt:reject:)
    func resumeUsdt(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        PaymentFlight.resumeLiveUpdates()
        resolve("")
    }
}

@available(iOS 16.2, *)
@MainActor
private final class PaymentFlightTracker {
    static let shared = PaymentFlightTracker()
    private var observing = Set<String>()
    func track(_ key: String, _ sats: Int, _ stage: Int, _ cents: Int) async throws {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { throw CocoaError(.userCancelled) }
        let beat = sats > 0 && stage >= 0
        let content = ActivityContent(state: PaymentFlightAttributes.ContentState(stage: stage, cents: cents, folded: beat), staleDate: nil)
        let activity: Activity<PaymentFlightAttributes>
        if let existing = Activity<PaymentFlightAttributes>.activities.first(where: { $0.attributes.saleKey == key }) {
            activity = existing
            guard existing.attributes.sats == sats else { throw CocoaError(.fileReadCorruptFile) }
            if stage > existing.content.state.stage {
                await existing.update(content)
                if beat { settleWing(existing, stage, cents) }
            }
        } else {
            let attributes = PaymentFlightAttributes(saleKey: key, sats: sats)
            activity = try Activity.request(attributes: attributes, content: content, pushType: .token)
            if beat { settleWing(activity, stage, cents) }
        }
        observeToken(activity, key)
    }

    /// Private preview: local activity plus the lab relay. A public build never
    /// starts a follow here, since without Flash enrolment it could not stay current.
    func trackUsdt(_ key: String, _ amountMinor: Int, _ stage: Int) async throws {
        try await serially(key) {
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { throw CocoaError(.userCancelled) }
            guard let shown = try await self.showUsdt(key, amountMinor, stage, create: isPreviewBundle) else { return }
            self.observeToken(shown.activity, key)
        }
    }

    /// Flash: show the foreground status, then make sure the activity's push
    /// token is enrolled. Only a newly started activity waits for (and requires)
    /// Flash's acceptance; an existing follow enrols or re-enrols in the background.
    func followUsdt(_ key: String, _ amountMinor: Int, _ stage: Int, _ receiptId: String, _ endpoint: String) async throws {
        try await serially(key) {
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { throw CocoaError(.userCancelled) }
            let live = UsdtLiveUpdates.shared
            guard let standing = live.reconcile(key) else { throw CocoaError(.fileReadNoPermission) }
            // Dismissed by the shopper or the system, or stopped: a later status never brings it back.
            if standing == .closed { return }
            let exists = Activity<PaymentFlightAttributes>.activities.contains { $0.attributes.saleKey == key }
            if !exists, stage < PaymentFlightAttributes.usdtTerminalStage, !UsdtTerminalLedger.contains(key) {
                guard live.admitStart(key), await live.settle(key) else { throw CocoaError(.userCancelled) }
            }
            guard let shown = try await self.showUsdt(key, amountMinor, stage, create: true) else {
                live.withdraw(key, close: true)   // terminal flower already shown
                return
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
                  await live.awaitEnrollment(key, shown.activity.id) else {
                await live.abandon(key, shown.activity)
                throw CocoaError(.userCancelled)
            }
        }
    }

    /// Lab relay after a restart: re-export tokens of live USDT activities.
    func reobservePreview() {
        guard isPreviewBundle else { return }
        for activity in Activity<PaymentFlightAttributes>.activities
        where activity.attributes.isUsdt && activity.activityState == .active {
            observeToken(activity, activity.attributes.saleKey)
        }
    }

    /// Monotonic: a stale or duplicate status never moves the bird backwards or
    /// replays a flutter, and the terminal flutter plays at most once per checkout,
    /// including after the ended activity has been dismissed. nil when the
    /// terminal flower was already shown.
    private func showUsdt(_ key: String, _ amountMinor: Int, _ stage: Int, create: Bool) async throws
        -> (activity: Activity<PaymentFlightAttributes>, created: Bool)? {
        let terminal = PaymentFlightAttributes.usdtTerminalStage
        if UsdtTerminalLedger.contains(key) { return nil }
        let beat = stage >= 0
        let content = ActivityContent(state: PaymentFlightAttributes.ContentState(stage: stage, cents: 0, folded: beat), staleDate: nil)
        if let existing = Activity<PaymentFlightAttributes>.activities.first(where: { $0.attributes.saleKey == key }) {
            guard existing.attributes.isUsdt, existing.attributes.amountMinor == amountMinor else {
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
        guard create else { throw CocoaError(.featureUnsupported) }
        let attributes = PaymentFlightAttributes(saleKey: key, sats: 0, rail: PaymentFlightAttributes.usdtRail,
                                                 amountMinor: amountMinor)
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

    // The token is exported only through the existing private preview authority.
    private func observeToken(_ activity: Activity<PaymentFlightAttributes>, _ key: String) {
        if let token = activity.pushToken { savePreviewEndpoint(token, for: key) }
        if observing.insert(activity.id).inserted {
            Task {
                for await token in activity.pushTokenUpdates { savePreviewEndpoint(token, for: key) }
                observing.remove(activity.id)
            }
        }
    }

    private func settleWing(_ activity: Activity<PaymentFlightAttributes>, _ stage: Int, _ cents: Int, terminal: Int = 3) {
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_900_000_000)
            guard activity.activityState == .active, activity.content.state.stage == stage,
                  activity.content.state.folded == true else { return }
            let resting = ActivityContent(state: PaymentFlightAttributes.ContentState(stage: stage, cents: cents, folded: false), staleDate: nil)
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

// The laboratory observer retrieves this per-activity endpoint across the paired
// USB connection. The app's protected directory is excluded from device backups.
@available(iOS 16.2, *)
private func savePreviewEndpoint(_ token: Data, for key: String) {
    guard Bundle.main.bundleIdentifier == "com.flash.pos.preview",
          key.count == 64, key.allSatisfy({ $0.isHexDigit }) else { return }
    do {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                appropriateFor: nil, create: true)
        var directory = base.appendingPathComponent("PaymentFlight", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        try token.map { String(format: "%02x", $0) }.joined().write(
            to: directory.appendingPathComponent(key), atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
                                               ofItemAtPath: directory.appendingPathComponent(key).path)
    } catch { /* A storage failure only disables the private USB observer. */ }
}

private let previewBundleId = "com.flash.pos.preview"
private var isPreviewBundle: Bool { Bundle.main.bundleIdentifier == previewBundleId }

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
    static let service = "com.flash.pos.usdt-live-update.v1"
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
        PaymentFlightTracker.shared.reobservePreview()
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
    func begin(_ key: String, _ receiptId: String, _ endpoint: String, _ activity: Activity<PaymentFlightAttributes>) -> Bool {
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
    func adopt(_ key: String, _ receiptId: String, _ endpoint: String, _ activity: Activity<PaymentFlightAttributes>) {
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
    func abandon(_ key: String, _ activity: Activity<PaymentFlightAttributes>) async {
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

    private func liveActivity(_ activityId: String?, _ key: String) -> Activity<PaymentFlightAttributes>? {
        Activity<PaymentFlightAttributes>.activities.first {
            $0.id == activityId && $0.attributes.saleKey == key && $0.attributes.isUsdt &&
                ($0.activityState == .active || $0.activityState == .stale)
        }
    }

    private func attach(_ key: String, _ activity: Activity<PaymentFlightAttributes>) {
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
    private func tokenArrived(_ key: String, _ activity: Activity<PaymentFlightAttributes>, _ token: Data) {
        savePreviewEndpoint(token, for: key)   // private lab relay; a no-op outside the preview bundle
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
