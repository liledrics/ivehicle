import Foundation
import Security
#if canImport(iVehicleDomain) // separate module only in the SwiftPM build
import iVehicleDomain
#endif

enum APIConfig {
    /// Máy chủ demo trên Render (service `ivehicle`, xem docs/report-kit/BAN-GIAO.md).
    static let productionURL = URL(string: "https://ivehicle.onrender.com")!

    /// Debug: backend chạy trên máy Mac này (`npm run dev`). Release: máy chủ thật.
    /// Thử bản Debug với máy chủ thật mà không sửa code: Scheme → Run → Arguments, thêm `-APIBaseURL https://…` (UserDefaults đọc tham số này).
    static var baseURL: URL? {
        if let override = UserDefaults.standard.string(forKey: "APIBaseURL"), let url = URL(string: override), url.scheme == "https" || url.host == "127.0.0.1" || url.host == "localhost" {
            return url
        }
        #if DEBUG && targetEnvironment(simulator)
        return URL(string: "http://127.0.0.1:8080")
        #elseif DEBUG
        // shortcut: a real iPhone reaches this Mac by its Bonjour name (`scutil --get LocalHostName`) on the same Wi‑Fi; backend must run with HOST=0.0.0.0
        return URL(string: "http://edrics-Mac.local:8080")
        #else
        return productionURL
        #endif
    }
}

struct APIError: LocalizedError, Equatable {
    let status: Int
    let message: String
    var errorDescription: String? { message }

    /// Network failures (server down, no internet, timeout) as a message people can act on; status 0 = no response.
    static func unreachable(_ error: URLError) -> APIError {
        switch error.code {
        case .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed:
            return APIError(status: 0, message: "Không có kết nối mạng. Kiểm tra Wi‑Fi hoặc dữ liệu di động rồi thử lại.")
        case .timedOut:
            return APIError(status: 0, message: "Máy chủ iVehicle phản hồi quá lâu. Vui lòng thử lại.")
        default:
            #if DEBUG
            return APIError(status: 0, message: "Không kết nối được máy chủ iVehicle. Hãy chạy backend: mở thư mục backend và gõ npm run dev.")
            #else
            return APIError(status: 0, message: "Không kết nối được máy chủ iVehicle. Vui lòng thử lại sau.")
            #endif
        }
    }
}

/// Thin JSON client for the iVehicle API (see backend/README.md).
final class APIClient: Sendable {
    let baseURL: URL
    private let session: URLSession
    init(baseURL: URL, session: URLSession = .shared) { self.baseURL = baseURL; self.session = session }

    func send<Response: Decodable>(_ method: String, _ path: String, token: String?, body: (any Encodable)? = nil, as: Response.Type = Response.self) async throws -> Response {
        try Self.decoder.decode(Response.self, from: await raw(method, path, token: token, body: body))
    }

    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = try? Date(text, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)) { return date }
            if let date = try? Date(text, strategy: .iso8601) { return date }
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Not an ISO 8601 date: \(text)"))
        }
        return decoder
    }()

    /// Raw response body, e.g. an image.
    func data(_ path: String, token: String?) async throws -> Data { try await raw("GET", path, token: token, body: nil) }

    /// Server-sent events: yields each `data:` payload until the server or the network ends the stream (then it throws or finishes).
    func events(_ path: String, token: String?) async throws -> AsyncThrowingCompactMapSequence<AsyncLineSequence<URLSession.AsyncBytes>, Data> {
        var request = URLRequest(url: baseURL.appending(path: path), timeoutInterval: 60) // the server pings every 25 s
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        let (bytes, response): (URLSession.AsyncBytes, URLResponse)
        do { (bytes, response) = try await session.bytes(for: request) }
        catch let error as URLError where error.code != .cancelled { throw APIError.unreachable(error) }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw APIError(status: status, message: "Lỗi máy chủ (\(status))") }
        return bytes.lines.compactMap { $0.hasPrefix("data: ") ? Data($0.dropFirst(6).utf8) : nil }
    }

    /// For endpoints whose body we don't need (e.g. 204 No Content).
    func perform(_ method: String, _ path: String, token: String?, body: (any Encodable)? = nil) async throws { _ = try await raw(method, path, token: token, body: body) }

    private func raw(_ method: String, _ path: String, token: String?, body: (any Encodable)?) async throws -> Data {
        var request = URLRequest(url: baseURL.appending(path: path), timeoutInterval: 20)
        request.httpMethod = method
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .iso8601
            request.httpBody = try encoder.encode(body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let data: Data, response: URLResponse
        do { (data, response) = try await session.data(for: request) }
        catch let error as URLError where error.code != .cancelled { throw APIError.unreachable(error) }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let message = (try? JSONDecoder().decode([String: String].self, from: data))?["error"] ?? "Lỗi máy chủ (\(status))"
            throw APIError(status: status, message: message)
        }
        return data
    }
}

/// Session token in the Keychain, readable only on this device after first unlock.
struct KeychainTokenStore: Sendable {
    var service = "com.ivehicle.customer.session"
    private var query: [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "api"] }

    func load() -> String? {
        var result: AnyObject?
        guard SecItemCopyMatching(query.merging([kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]) { $1 } as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    func save(_ token: String) {
        delete()
        SecItemAdd(query.merging([kSecValueData as String: Data(token.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
    }
    func delete() { SecItemDelete(query as CFDictionary) }
}

// MARK: - Wire format (camelCase JSON from backend/src/app.ts)

/// API enums use the Swift case names ("car", "wontStart"…), not the Vietnamese raw values.
extension CaseIterable {
    var apiName: String { "\(self)" }
    init?(apiName: String) {
        guard let match = Self.allCases.first(where: { "\($0)" == apiName }) else { return nil }
        self = match
    }
}

struct APIUser: Decodable { let id: UUID; let email: String?; let displayName: String; let role: String; let phone: String? } // phone: optional for an older server
struct APISession: Decodable { let token: String; let user: APIUser }

struct APIVehicle: Codable {
    var id: UUID?; var plateNumber: String; var vin: String?; var manufacturer: String; var model: String; var modelYear: Int
    var vehicleType: String; var propulsionType: String; var carSegment: String?; var odometer: Int; var isPrimary: Bool?
    var createdAt: Date?; var updatedAt: Date?

    init(_ v: Vehicle) {
        plateNumber = v.plateNumber; vin = v.vin; manufacturer = v.manufacturer; model = v.model; modelYear = v.modelYear
        vehicleType = v.vehicleType.apiName; propulsionType = v.propulsionType.apiName; carSegment = v.carSegment?.apiName; odometer = v.odometer
    }
    func domain(ownerID: UUID) -> Vehicle {
        Vehicle(id: id ?? UUID(), ownerID: ownerID, plateNumber: plateNumber, vin: vin ?? "", manufacturer: manufacturer, model: model, modelYear: modelYear,
                vehicleType: VehicleType(apiName: vehicleType) ?? .car, propulsionType: PropulsionType(apiName: propulsionType) ?? .gasoline,
                odometer: odometer, isPrimary: isPrimary ?? false, createdAt: createdAt ?? .now, updatedAt: updatedAt ?? .now, carSegment: carSegment.flatMap(CarSegment.init(apiName:)))
    }
}

struct APIMaintenance: Decodable {
    let id: UUID; let vehicleId: UUID; let title: String; let performedAt: Date; let odometer: Int; let intervalDays: Int; let intervalKm: Int; let costVnd: Int
    var domain: MaintenanceRecord { MaintenanceRecord(id: id, vehicleID: vehicleId, title: title, performedAt: performedAt, odometer: odometer, intervalDays: intervalDays, intervalKilometres: intervalKm, costVND: Decimal(costVnd)) }
}

struct APIExpense: Decodable {
    let id: UUID; let vehicleId: UUID; let title: String; let amountVnd: Int; let spentAt: Date
    var domain: Expense { var e = Expense(vehicleID: vehicleId, title: title, amountVND: Decimal(amountVnd), date: spentAt); e.id = id; return e }
}

struct APIActivity: Decodable {
    let id: UUID; let vehicleId: UUID; let kind: String; let title: String; let detail: String; let occurredAt: Date
    var domain: ActivityEvent { var a = ActivityEvent(vehicleID: vehicleId, kind: ActivityEvent.Kind(rawValue: kind) ?? .maintenance, title: title, detail: detail, occurredAt: occurredAt); a.id = id; return a }
}

struct APIProposal: Decodable {
    struct Line: Decodable { let id: UUID; let title: String; let kind: String; let quantity: Int; let unitPriceVnd: Int }
    let id: UUID; let vehicleId: UUID; let component: String; let condition: String; let severity: String; let recommendation: String; let decision: String; let lines: [Line]
    var domain: RepairProposal {
        RepairProposal(id: id, vehicleID: vehicleId, component: component, condition: condition, severity: Severity(apiName: severity) ?? .monitor, recommendation: recommendation,
                       lines: lines.map { QuoteLine(id: $0.id, title: $0.title, kind: QuoteLine.Kind(rawValue: $0.kind) ?? .part, quantity: Decimal($0.quantity), unitPriceVND: Decimal($0.unitPriceVnd)) },
                       decision: RepairProposal.Decision(rawValue: decision) ?? .pending)
    }
}

struct APIBooking: Decodable {
    let id: UUID; let code: String; let vehicleId: UUID; let packageId: String; let branchId: String; let startsAt: Date; let priceVnd: Int; let status: String; let packageTitle: String; let branchName: String
    func domain(packages: [ServicePackage], branches: [ServiceBranch]) -> Booking {
        let package = packages.first { $0.id == packageId } ?? ServicePackage(id: packageId, title: packageTitle, detail: "", priceVND: Decimal(priceVnd))
        let branch = branches.first { $0.id == branchId } ?? ServiceBranch(id: branchId, name: branchName, address: "", openingHour: 8, closingHour: 18)
        var booking = Booking(code: code, vehicleID: vehicleId, package: package, branch: branch, startsAt: startsAt)
        booking.id = id; booking.status = status
        return booking
    }
}

struct APIRescue: Decodable {
    struct Branch: Decodable { let id: String; let name: String }
    struct Technician: Decodable { let displayName: String; let phone: String? } // phone only while the job runs
    struct Event: Decodable { let status: String; let note: String; let occurredAt: Date }
    struct Part: Decodable { let name: String; let quantity: Int; let totalVnd: Int }
    struct Photo: Decodable { let id: UUID }
    struct Van: Decodable { let name: String; let plateNumber: String; let latitude: Double?; let longitude: Double?; let locatedAt: Date? }
    let id: UUID; let vehicleId: UUID; let problem: String; let status: String; let createdAt: Date
    let estimateVnd: Int; let afterHours: Bool; let distanceKm: Double; let branch: Branch?; let technician: Technician?; let events: [Event]
    let latitude: Double?; let longitude: Double?; let parts: [Part]; let photos: [Photo]; let rescueVehicle: Van?
    struct Quote: Decodable { struct Line: Decodable { let kind: String; let title: String; let quantity: Int; let unitPriceVnd: Int }; let version: Int; let status: String; let lines: [Line]; let totalVnd: Int; let note: String }
    // Optional so an older server still decodes.
    let etaMinutes: Int?; let currentQuote: Quote?; let amountDueVnd: Int?; let paidVnd: Int?; let paymentStatus: String?
    struct Review: Decodable { let stars: Int }
    let review: Review?
    var domain: RescueJob {
        var job = RescueJob(id: id, vehicleID: vehicleId, problem: RescueProblem(apiName: problem) ?? .other, status: status, estimateVND: Decimal(estimateVnd), branchName: branch?.name,
                  technicianName: technician?.displayName, createdAt: createdAt, events: events.map { .init(status: $0.status, note: $0.note, occurredAt: $0.occurredAt) },
                  latitude: latitude, longitude: longitude, parts: parts.map { .init(name: $0.name, quantity: $0.quantity, totalVND: Decimal($0.totalVnd)) }, photoIDs: photos.map(\.id),
                  rescueVehicle: rescueVehicle.map { .init(name: $0.name, plateNumber: $0.plateNumber, latitude: $0.latitude, longitude: $0.longitude, locatedAt: $0.locatedAt) })
        job.etaMinutes = etaMinutes; job.technicianPhone = technician?.phone; job.reviewStars = review?.stars
        job.quote = currentQuote.map { q in .init(version: q.version, status: q.status, lines: q.lines.map { .init(kind: $0.kind, title: $0.title, quantity: $0.quantity, totalVND: Decimal($0.quantity * $0.unitPriceVnd)) }, totalVND: Decimal(q.totalVnd), note: q.note) }
        job.amountDueVND = amountDueVnd.map { Decimal($0) }; job.paidVND = paidVnd.map { Decimal($0) }; job.paymentStatus = paymentStatus
        return job
    }
}
