import Cocoa
import SwiftUI
import UniformTypeIdentifiers

// ============================================================================
// MARK: - Native macOS Vibrancy & Design System
// ============================================================================

struct VisualEffectView: NSViewRepresentable {
    var material: NSVisualEffectView.Material
    var blendingMode: NSVisualEffectView.BlendingMode

    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.material = material
        view.blendingMode = blendingMode
        view.state = .active
        return view
    }

    func updateNSView(_ nsView: NSVisualEffectView, context: Context) {
        nsView.material = material
        nsView.blendingMode = blendingMode
    }
}

enum KitePalette {
    static let canvas = Color(red: 0.028, green: 0.031, blue: 0.042)
    static let sidebar = Color(red: 0.052, green: 0.056, blue: 0.070)
    static let surface = Color.white.opacity(0.038)
    static let surfaceElevated = Color(red: 0.082, green: 0.088, blue: 0.106)
    static let hairline = Color.white.opacity(0.08)
    static let hairlineSubtle = Color.white.opacity(0.055)
    static let accent = Color(red: 0.36, green: 0.76, blue: 0.98)
}

struct WindowChromeConfigurator: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        DispatchQueue.main.async {
            if let window = view.window {
                window.titlebarAppearsTransparent = true
                window.titleVisibility = .hidden
                window.styleMask.insert(.fullSizeContentView)
                window.backgroundColor = NSColor(red: 0.028, green: 0.031, blue: 0.042, alpha: 1.0)
                window.isOpaque = true
            }
        }
        return view
    }

    func updateNSView(_ nsView: NSView, context: Context) {}
}

struct KiteShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let w = rect.width
        let h = rect.height
        path.move(to: CGPoint(x: w * 0.50, y: h * 0.04))
        path.addLine(to: CGPoint(x: w * 0.92, y: h * 0.38))
        path.addLine(to: CGPoint(x: w * 0.50, y: h * 0.96))
        path.addLine(to: CGPoint(x: w * 0.08, y: h * 0.38))
        path.closeSubpath()
        return path
    }
}

struct KiteEmblem: View {
    var size: CGFloat = 18
    var isAnimated: Bool = false
    @State private var pulse: Bool = false

    var body: some View {
        ZStack {
            KiteShape()
                .stroke(Color.white.opacity(0.92), lineWidth: max(1.2, size * 0.085))
                .frame(width: size, height: size)
            Path { p in
                p.move(to: CGPoint(x: size * 0.50, y: size * 0.06))
                p.addLine(to: CGPoint(x: size * 0.50, y: size * 0.94))
                p.move(to: CGPoint(x: size * 0.10, y: size * 0.38))
                p.addLine(to: CGPoint(x: size * 0.90, y: size * 0.38))
            }
            .stroke(Color.white.opacity(0.35), lineWidth: max(0.8, size * 0.055))
            .frame(width: size, height: size)
        }
        .scaleEffect(isAnimated && pulse ? 1.08 : 1.0)
        .opacity(isAnimated && pulse ? 0.65 : 1.0)
        .onAppear {
            guard isAnimated else { return }
            withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) {
                pulse = true
            }
        }
    }
}

// ============================================================================
// MARK: - Data Models
// ============================================================================

enum ApprovalMode: String, CaseIterable, Codable, Identifiable {
    case plan = "plan"
    case safeDefault = "default"
    case autoEdit = "auto_edit"
    case yolo = "yolo"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .plan: return "Plan (Read-Only Architect)"
        case .safeDefault: return "Default (Ask Approval)"
        case .autoEdit: return "Auto-Edit Files"
        case .yolo: return "YOLO (Full Autonomous Agent)"
        }
    }

    var shortLabel: String {
        switch self {
        case .plan: return "Plan"
        case .safeDefault: return "Ask"
        case .autoEdit: return "Auto-Edit"
        case .yolo: return "Autonomous"
        }
    }

    var badgeColor: Color {
        switch self {
        case .plan: return .cyan
        case .safeDefault: return .gray
        case .autoEdit: return .blue
        case .yolo: return .green
        }
    }
}

enum AuthStatus: Equatable {
    case checking
    case authenticatedGoogle
    case authenticatedApiKey
    case unauthenticated
}

struct ToolCallRecord: Identifiable, Codable, Equatable {
    var id: String
    var name: String
    var parametersJSON: String
    var status: String // "running" | "success" | "error"
    var output: String
    var timestamp: Date

    var iconName: String {
        let n = name.lowercased()
        if n.contains("shell") || n.contains("run") || n.contains("bash") { return "terminal" }
        if n.contains("write") || n.contains("edit") || n.contains("replace") { return "pencil.line" }
        if n.contains("read") || n.contains("list") || n.contains("glob") || n.contains("grep") { return "doc.text.magnifyingglass" }
        if n.contains("web") || n.contains("search") || n.contains("fetch") { return "globe" }
        return "puzzlepiece.extension"
    }

    var targetSummary: String {
        guard let data = parametersJSON.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return ""
        }
        for key in ["file_path", "path", "TargetFile", "command", "CommandLine", "query", "url", "pattern"] {
            if let val = obj[key] as? String, !val.isEmpty {
                return String(val.prefix(64))
            }
        }
        return ""
    }
}

struct TurnStatsRecord: Codable, Equatable {
    var totalTokens: Int
    var inputTokens: Int
    var outputTokens: Int
    var cachedTokens: Int
    var durationMs: Int
    var toolCalls: Int
}

struct ChatMessageRecord: Identifiable, Codable, Equatable {
    var id: UUID = UUID()
    var role: String // "user" | "assistant" | "system"
    var content: String
    var timestamp: Date = Date()
    var toolCalls: [ToolCallRecord] = []
    var stats: TurnStatsRecord? = nil
    var modelUsed: String? = nil
    var isError: Bool = false
    var needsAuthAction: Bool = false
}

struct ChatThread: Identifiable, Codable, Equatable {
    var id: UUID = UUID()
    var title: String
    var cliSessionId: String? = nil
    var workspacePath: String
    var includeDirectories: [String] = []
    var model: String = ""
    var approvalMode: ApprovalMode = .yolo
    var useSandbox: Bool = false
    var useWorktree: Bool = false
    var pinned: Bool = false
    var messages: [ChatMessageRecord] = []
    var createdAt: Date = Date()
    var updatedAt: Date = Date()
}

struct MCPServerItem: Identifiable, Equatable {
    var id: String { name }
    var name: String
    var transportSummary: String
    var detail: String
}

enum WorkspaceSection: String, CaseIterable, Identifiable {
    case chat = "Agent"
    case mcp = "MCP"
    case skills = "Skills"
    case settings = "Auth & CLI"

    var id: String { rawValue }

    var icon: String {
        switch self {
        case .chat: return "sparkles"
        case .mcp: return "network"
        case .skills: return "puzzlepiece.extension"
        case .settings: return "key.fill"
        }
    }
}

// ============================================================================
// MARK: - ViewModel / CLI Process Engine
// ============================================================================

@MainActor
final class GeminiCodeStore: ObservableObject {
    @Published var threads: [ChatThread] = []
    @Published var activeThreadId: UUID? = nil
    @Published var activeSection: WorkspaceSection = .chat

    // Auth & Runtime State
    @Published var authStatus: AuthStatus = .checking
    @Published var geminiBinaryPath: String = "/opt/homebrew/bin/gemini"
    @Published var cliVersion: String = "v0.74"
    @Published var customGeminiApiKey: String = ""
    @Published var googleCloudProjectId: String = ""
    @Published var availableModels: [String] = [
        "",
        "gemini-2.5-pro",
        "gemini-3.5-flash",
        "gemini-3.1-flash-lite",
        "gemini-3.1-pro-preview",
        "gemini-3-flash-preview",
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
        "gemini-2.5-flash"
    ]

    // Streaming turn state
    @Published var isRunning: Bool = false
    @Published var liveAssistantText: String = ""
    @Published var liveToolCalls: [ToolCallRecord] = []
    @Published var liveStatusLine: String = ""
    @Published var liveStderrWarning: String = ""
    @Published var runElapsedSeconds: Int = 0

    // Antigravity-style Workspace Inspector & Bottom Terminal Drawer
    @Published var showTerminalDrawer: Bool = false
    @Published var showChangesSheet: Bool = false
    @Published var gitStatusOutput: String = ""
    @Published var gitDiffOutput: String = ""
    @Published var terminalLog: String = "Gemini Code Integrated Shell — runs in your active workspace directory.\n"
    @Published var isTerminalBusy: Bool = false

    // MCP & Skills
    @Published var mcpServers: [MCPServerItem] = []
    @Published var mcpCliListOutput: String = ""
    @Published var skillsOutput: String = ""
    @Published var extensionsOutput: String = ""
    @Published var cliSessionsOutput: String = ""

    private var runningProcess: Process? = nil
    private var stdoutRemainder: String = ""
    private var elapsedTimer: Timer? = nil

    private let appSupportDir: URL
    private let threadsFileURL: URL
    private let prefsFileURL: URL
    private let geminiSettingsURL: URL

    init() {
        let fm = FileManager.default
        let base = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        appSupportDir = base.appendingPathComponent("GeminiCode", isDirectory: true)
        try? fm.createDirectory(at: appSupportDir, withIntermediateDirectories: true)
        threadsFileURL = appSupportDir.appendingPathComponent("threads.json")
        prefsFileURL = appSupportDir.appendingPathComponent("prefs.json")
        geminiSettingsURL = fm.homeDirectoryForCurrentUser
            .appendingPathComponent(".gemini", isDirectory: true)
            .appendingPathComponent("settings.json")

        detectGeminiBinary()
        loadPrefs()
        syncAuthSettingsToCLI()
        loadThreads()
        loadMCPSettings()

        if threads.isEmpty {
            createNewThread()
        } else if activeThreadId == nil {
            activeThreadId = threads.first?.id
        }

        Task {
            await checkAuthStatus()
            await probeCLIVersionAndModels()
        }
    }

    var activeThread: ChatThread? {
        guard let id = activeThreadId else { return threads.first }
        return threads.first(where: { $0.id == id }) ?? threads.first
    }

    func updateActiveThread(_ block: (inout ChatThread) -> Void) {
        guard let id = activeThread?.id,
              let idx = threads.firstIndex(where: { $0.id == id }) else { return }
        block(&threads[idx])
        threads[idx].updatedAt = Date()
        saveThreads()
    }

    // MARK: Fast Auth Status Check (< 15ms, never hangs)

    func checkAuthStatus() async {
        let trimmedKey = customGeminiApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedKey.isEmpty {
            authStatus = .authenticatedApiKey
            return
        }
        if let envKey = ProcessInfo.processInfo.environment["GEMINI_API_KEY"],
           !envKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            authStatus = .authenticatedApiKey
            return
        }
        if !googleCloudProjectId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            authStatus = .authenticatedGoogle
            return
        }
        if let envProj = ProcessInfo.processInfo.environment["GOOGLE_CLOUD_PROJECT"],
           !envProj.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            authStatus = .authenticatedGoogle
            return
        }

        let oauthFile = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".gemini/oauth_creds.json").path
        if FileManager.default.fileExists(atPath: oauthFile) {
            authStatus = .authenticatedGoogle
            return
        }

        // Check macOS Keychain for gemini-cli-oauth without blocking UI
        let kcStatus = await withCheckedContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                let proc = Process()
                proc.executableURL = URL(fileURLWithPath: "/usr/bin/security")
                proc.arguments = ["find-generic-password", "-s", "gemini-cli-oauth"]
                proc.standardOutput = Pipe()
                proc.standardError = Pipe()
                do {
                    try proc.run()
                    proc.waitUntilExit()
                    continuation.resume(returning: proc.terminationStatus == 0)
                } catch {
                    continuation.resume(returning: false)
                }
            }
        }
        authStatus = kcStatus ? .authenticatedGoogle : .unauthenticated
    }

    // MARK: Environment & Binary Discovery

    func buildEnvironment() -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        var pathParts = [
            "/opt/homebrew/bin",
            "/opt/homebrew/sbin",
            "/usr/local/bin",
            "\(home)/.npm-global/bin",
            "\(home)/.local/bin",
            "/usr/bin",
            "/bin",
            "/usr/sbin",
            "/sbin"
        ]
        let nvmDir = "\(home)/.nvm/versions/node"
        if let versions = try? FileManager.default.contentsOfDirectory(atPath: nvmDir),
           let latest = versions.sorted().last {
            pathParts.insert("\(nvmDir)/\(latest)/bin", at: 0)
        }
        if let existing = env["PATH"], !existing.isEmpty {
            pathParts.append(existing)
        }
        env["PATH"] = pathParts.joined(separator: ":")
        env["HOME"] = home
        env["TERM"] = "xterm-256color"
        env["NO_COLOR"] = "1"
        let trimmedKey = customGeminiApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedProj = googleCloudProjectId.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedKey.isEmpty {
            env["GEMINI_API_KEY"] = trimmedKey
            env.removeValue(forKey: "GOOGLE_GENAI_USE_GCA")
        } else if !trimmedProj.isEmpty {
            env["GOOGLE_CLOUD_PROJECT"] = trimmedProj
            env["GOOGLE_GENAI_USE_GCA"] = "true"
        }
        return env
    }

    func detectGeminiBinary() {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        var candidates = [
            "/opt/homebrew/bin/gemini",
            "/usr/local/bin/gemini",
            "\(home)/.npm-global/bin/gemini",
            "\(home)/.local/bin/gemini"
        ]
        let nvmDir = "\(home)/.nvm/versions/node"
        if let versions = try? FileManager.default.contentsOfDirectory(atPath: nvmDir),
           let latest = versions.sorted().last {
            candidates.insert("\(nvmDir)/\(latest)/bin/gemini", at: 0)
        }
        for path in candidates where fm.isExecutableFile(atPath: path) {
            geminiBinaryPath = path
            return
        }
    }

    func probeCLIVersionAndModels() async {
        async let verOut = runQuickCommand([geminiBinaryPath, "--version"], cwd: nil)
        async let modelsOut = runQuickCommand([geminiBinaryPath, "--list-models"], cwd: nil)
        let clean = (await verOut).trimmingCharacters(in: .whitespacesAndNewlines)
        cliVersion = clean.isEmpty ? "Not found" : "v\(clean)"

        let rawModels = await modelsOut
        var parsed: [String] = [""]
        for line in rawModels.components(separatedBy: .newlines) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("gemini-"),
               let spaceIdx = trimmed.firstIndex(of: " ") {
                let modelId = String(trimmed[..<spaceIdx])
                if !parsed.contains(modelId) {
                    parsed.append(modelId)
                }
            }
        }
        let extraKnown = [
            "gemini-2.5-pro",
            "gemini-3.5-flash",
            "gemini-3.1-flash-lite",
            "gemini-3.1-pro-preview",
            "gemini-3-flash-preview",
            "gemini-3.8-flash",
            "gemini-3.5-flash-lite",
            "gemini-2.5-flash"
        ]
        for m in extraKnown where !parsed.contains(m) {
            parsed.append(m)
        }
        availableModels = parsed
    }

    // MARK: Persistence

    func loadThreads() {
        guard let data = try? Data(contentsOf: threadsFileURL),
              let decoded = try? JSONDecoder().decode([ChatThread].self, from: data) else {
            return
        }
        threads = decoded
        activeThreadId = decoded.first?.id
    }

    func saveThreads() {
        guard let data = try? JSONEncoder().encode(threads) else { return }
        try? data.write(to: threadsFileURL, options: .atomic)
    }

    func loadPrefs() {
        guard let data = try? Data(contentsOf: prefsFileURL),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: String] else {
            return
        }
        if let k = dict["geminiApiKey"] {
            customGeminiApiKey = k
        }
        if let p = dict["googleCloudProjectId"] {
            googleCloudProjectId = p
        }
        if let bin = dict["geminiBinaryPath"], !bin.isEmpty,
           FileManager.default.isExecutableFile(atPath: bin) {
            geminiBinaryPath = bin
        }
    }

    func savePrefs() {
        let dict: [String: String] = [
            "geminiApiKey": customGeminiApiKey,
            "googleCloudProjectId": googleCloudProjectId,
            "geminiBinaryPath": geminiBinaryPath
        ]
        if let data = try? JSONSerialization.data(withJSONObject: dict, options: [.prettyPrinted]) {
            try? data.write(to: prefsFileURL, options: .atomic)
        }
        syncAuthSettingsToCLI()
        Task { await checkAuthStatus() }
    }

    // MARK: Thread Management

    func createNewThread(workspace: String? = nil) {
        stopActiveRun()
        let defaultDir = workspace
            ?? activeThread?.workspacePath
            ?? FileManager.default.homeDirectoryForCurrentUser.path
        let thread = ChatThread(
            title: "New Session",
            cliSessionId: nil,
            workspacePath: defaultDir,
            model: activeThread?.model ?? "",
            approvalMode: activeThread?.approvalMode ?? .yolo
        )
        threads.insert(thread, at: 0)
        activeThreadId = thread.id
        activeSection = .chat
        saveThreads()
    }

    func deleteThread(_ id: UUID) {
        if activeThreadId == id { stopActiveRun() }
        threads.removeAll(where: { $0.id == id })
        if threads.isEmpty {
            createNewThread()
        } else if activeThreadId == id {
            activeThreadId = threads.first?.id
        }
        saveThreads()
    }

    func togglePinThread(_ id: UUID) {
        guard let idx = threads.firstIndex(where: { $0.id == id }) else { return }
        threads[idx].pinned.toggle()
        saveThreads()
    }

    func renameThread(_ id: UUID, newTitle: String) {
        let trimmed = newTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let idx = threads.firstIndex(where: { $0.id == id }) else { return }
        threads[idx].title = trimmed
        saveThreads()
    }

    func pickWorkspaceFolder() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = "Select Workspace"
        if panel.runModal() == .OK, let url = panel.url {
            updateActiveThread { t in
                t.workspacePath = url.path
                t.cliSessionId = nil
            }
        }
    }

    func addIncludeDirectory() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.allowsMultipleSelection = true
        panel.prompt = "Include Context Folder"
        if panel.runModal() == .OK {
            let paths = panel.urls.map { $0.path }
            updateActiveThread { t in
                for p in paths where !t.includeDirectories.contains(p) {
                    t.includeDirectories.append(p)
                }
            }
        }
    }

    // MARK: Antigravity Git Changes & Checkpoints Inspector

    func refreshWorkspaceChanges() {
        guard let cwd = activeThread?.workspacePath else { return }
        showChangesSheet = true
        Task {
            async let st = runQuickCommand(["/usr/bin/git", "status", "--short"], cwd: cwd)
            async let df = runQuickCommand(["/usr/bin/git", "diff", "--no-color"], cwd: cwd)
            gitStatusOutput = await st
            gitDiffOutput = await df
        }
    }

    // MARK: Streaming Gemini CLI Execution (`--output-format stream-json`)

    func stopActiveRun() {
        elapsedTimer?.invalidate()
        elapsedTimer = nil
        if let proc = runningProcess, proc.isRunning {
            proc.interrupt()
            DispatchQueue.global().asyncAfter(deadline: .now() + 0.35) {
                if proc.isRunning { proc.terminate() }
            }
        }
        runningProcess = nil
        if isRunning {
            if !liveAssistantText.isEmpty || !liveToolCalls.isEmpty {
                let partial = ChatMessageRecord(
                    role: "assistant",
                    content: liveAssistantText.isEmpty ? "_Stopped._" : liveAssistantText + "\n\n_(Stopped)_",
                    toolCalls: liveToolCalls
                )
                updateActiveThread { t in t.messages.append(partial) }
            }
            isRunning = false
            liveAssistantText = ""
            liveToolCalls = []
            liveStatusLine = ""
            runElapsedSeconds = 0
        }
    }

    func sendPrompt(_ rawPrompt: String, attachedPaths: [String] = []) {
        var promptText = rawPrompt.trimmingCharacters(in: .whitespacesAndNewlines)
        if !attachedPaths.isEmpty {
            let refs = attachedPaths.map { "@\($0)" }.joined(separator: " ")
            promptText = promptText.isEmpty ? "Inspect \(refs)" : "\(refs)\n\(promptText)"
        }
        guard !promptText.isEmpty, !isRunning, let thread = activeThread else { return }

        let threadId = thread.id
        let userMsg = ChatMessageRecord(role: "user", content: promptText)

        updateActiveThread { t in
            if t.messages.isEmpty && t.title == "New Session" {
                let cleanTitle = promptText.replacingOccurrences(of: "\n", with: " ").prefix(46)
                t.title = String(cleanTitle)
            }
            t.messages.append(userMsg)
        }

        isRunning = true
        liveAssistantText = ""
        liveToolCalls = []
        liveStatusLine = "Starting agent…"
        liveStderrWarning = ""
        stdoutRemainder = ""
        runElapsedSeconds = 0

        elapsedTimer?.invalidate()
        elapsedTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.runElapsedSeconds += 1
            }
        }

        var args: [String] = [
            "-o", "stream-json",
            "--skip-trust",
            "--approval-mode", thread.approvalMode.rawValue
        ]
        if !thread.model.isEmpty {
            args.append(contentsOf: ["-m", thread.model])
        }
        if let sid = thread.cliSessionId, !sid.isEmpty {
            args.append(contentsOf: ["--resume", sid])
        }
        if thread.useSandbox {
            args.append("--sandbox")
        }
        if thread.useWorktree {
            args.append("--worktree")
        }
        for inc in thread.includeDirectories {
            args.append(contentsOf: ["--include-directories", inc])
        }
        args.append(contentsOf: ["-p", promptText])

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: geminiBinaryPath)
        proc.arguments = args
        proc.environment = buildEnvironment()

        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: thread.workspacePath, isDirectory: &isDir), isDir.boolValue {
            proc.currentDirectoryURL = URL(fileURLWithPath: thread.workspacePath)
        } else {
            proc.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
        }

        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe
        let inPipe = Pipe()
        try? inPipe.fileHandleForWriting.close()
        proc.standardInput = inPipe

        var capturedModel: String? = thread.model.isEmpty ? nil : thread.model
        var capturedStats: TurnStatsRecord? = nil
        var capturedErrorMsg: String? = nil
        var triggeredAuthPrompt = false

        outPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            Task { @MainActor [weak self] in
                guard let self = self else { return }
                // CRITICAL: Detect interactive Google OAuth consent prompt immediately so CLI never hangs!
                if chunk.contains("Opening authentication page in your browser") ||
                   chunk.contains("Do you want to continue? [Y/n]") {
                    triggeredAuthPrompt = true
                    self.authStatus = .unauthenticated
                    if proc.isRunning { proc.terminate() }
                    return
                }
                self.consumeStreamJsonChunk(
                    chunk,
                    threadId: threadId,
                    onModel: { m in capturedModel = m },
                    onStats: { s in capturedStats = s },
                    onError: { e in capturedErrorMsg = e }
                )
            }
        }

        errPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            let meaningful = chunk
                .components(separatedBy: .newlines)
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { line in
                    !line.isEmpty &&
                    !line.hasPrefix("YOLO mode is enabled") &&
                    !line.hasPrefix("Loaded cached credentials")
                }
                .joined(separator: "\n")
            guard !meaningful.isEmpty else { return }
            Task { @MainActor [weak self] in
                if meaningful.contains("Please set an Auth method") ||
                   meaningful.contains("Opening authentication page") ||
                   meaningful.contains("no longer supported for Gemini Code Assist for individuals") {
                    triggeredAuthPrompt = true
                    self?.authStatus = .unauthenticated
                }
                self?.liveStderrWarning = String(meaningful.suffix(420))
            }
        }

        proc.terminationHandler = { [weak self] finishedProc in
            outPipe.fileHandleForReading.readabilityHandler = nil
            errPipe.fileHandleForReading.readabilityHandler = nil
            let remainingData = outPipe.fileHandleForReading.readDataToEndOfFile()
            let remainingStr = String(data: remainingData, encoding: .utf8) ?? ""

            Task { @MainActor [weak self] in
                guard let self = self else { return }
                self.elapsedTimer?.invalidate()
                self.elapsedTimer = nil

                if !remainingStr.isEmpty && !triggeredAuthPrompt {
                    self.consumeStreamJsonChunk(
                        remainingStr + "\n",
                        threadId: threadId,
                        onModel: { m in capturedModel = m },
                        onStats: { s in capturedStats = s },
                        onError: { e in capturedErrorMsg = e }
                    )
                }

                guard self.isRunning else { return }

                var finalContent = self.liveAssistantText.trimmingCharacters(in: .whitespacesAndNewlines)
                var isErr = false
                var needsAuth = triggeredAuthPrompt

                if triggeredAuthPrompt {
                    isErr = true
                    finalContent = "Gemini CLI requires a **Gemini API Key** (free from Google AI Studio at `https://aistudio.google.com/apikey`) or a **Google Cloud Project ID** for Enterprise/Workspace accounts — Google retired personal OAuth (`oauth-personal`) on this CLI client."
                } else if let errMsg = capturedErrorMsg, !errMsg.isEmpty {
                    isErr = true
                    finalContent = finalContent.isEmpty ? "**CLI Error:** \(errMsg)" : "\(finalContent)\n\n**Error:** \(errMsg)"
                    if errMsg.lowercased().contains("auth") { needsAuth = true }
                } else if finishedProc.terminationStatus != 0 && finalContent.isEmpty {
                    isErr = true
                    finalContent = self.liveStderrWarning.isEmpty
                        ? "Gemini CLI exited with code \(finishedProc.terminationStatus)."
                        : self.liveStderrWarning
                    if finalContent.lowercased().contains("auth") { needsAuth = true }
                }

                if !finalContent.isEmpty || !self.liveToolCalls.isEmpty {
                    let msg = ChatMessageRecord(
                        role: "assistant",
                        content: finalContent.isEmpty ? "_Completed tool execution._" : finalContent,
                        toolCalls: self.liveToolCalls,
                        stats: capturedStats,
                        modelUsed: capturedModel,
                        isError: isErr,
                        needsAuthAction: needsAuth
                    )
                    if let idx = self.threads.firstIndex(where: { $0.id == threadId }) {
                        self.threads[idx].messages.append(msg)
                        self.threads[idx].updatedAt = Date()
                        self.saveThreads()
                    }
                }

                self.isRunning = false
                self.liveAssistantText = ""
                self.liveToolCalls = []
                self.liveStatusLine = ""
                self.runElapsedSeconds = 0
                self.runningProcess = nil
            }
        }

        do {
            try proc.run()
            runningProcess = proc
        } catch {
            elapsedTimer?.invalidate()
            elapsedTimer = nil
            isRunning = false
            liveStatusLine = ""
            let errRecord = ChatMessageRecord(
                role: "assistant",
                content: "Failed to launch `\(geminiBinaryPath)`: \(error.localizedDescription)",
                isError: true
            )
            updateActiveThread { t in t.messages.append(errRecord) }
        }
    }

    private func consumeStreamJsonChunk(
        _ chunk: String,
        threadId: UUID,
        onModel: (String) -> Void,
        onStats: (TurnStatsRecord) -> Void,
        onError: (String) -> Void
    ) {
        stdoutRemainder += chunk
        while let nlRange = stdoutRemainder.range(of: "\n") {
            let line = String(stdoutRemainder[..<nlRange.lowerBound])
                .trimmingCharacters(in: .whitespacesAndNewlines)
            stdoutRemainder = String(stdoutRemainder[nlRange.upperBound...])
            guard !line.isEmpty, line.first == "{",
                  let data = line.data(using: .utf8),
                  let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let type = obj["type"] as? String else {
                continue
            }

            switch type {
            case "init":
                if let sid = obj["session_id"] as? String, !sid.isEmpty,
                   let idx = threads.firstIndex(where: { $0.id == threadId }) {
                    threads[idx].cliSessionId = sid
                    saveThreads()
                }
                if let m = obj["model"] as? String, !m.isEmpty {
                    onModel(m)
                    liveStatusLine = "\(m) · ready"
                }

            case "message":
                let role = (obj["role"] as? String) ?? ""
                if role == "assistant", let content = obj["content"] as? String {
                    let isDelta = (obj["delta"] as? Bool) ?? true
                    if isDelta { liveAssistantText += content } else { liveAssistantText = content }
                    liveStatusLine = "Writing response…"
                }

            case "tool_use":
                let toolName = (obj["tool_name"] as? String) ?? "tool"
                let toolId = (obj["tool_id"] as? String) ?? UUID().uuidString
                var paramsPretty = "{}"
                if let params = obj["parameters"],
                   let pData = try? JSONSerialization.data(withJSONObject: params, options: [.prettyPrinted]),
                   let pStr = String(data: pData, encoding: .utf8) {
                    paramsPretty = pStr
                }
                let record = ToolCallRecord(
                    id: toolId,
                    name: toolName,
                    parametersJSON: paramsPretty,
                    status: "running",
                    output: "",
                    timestamp: Date()
                )
                liveToolCalls.append(record)
                liveStatusLine = "Running \(toolName)…"

            case "tool_result":
                let toolId = (obj["tool_id"] as? String) ?? ""
                let status = (obj["status"] as? String) ?? "success"
                var output = (obj["output"] as? String) ?? ""
                if let errDict = obj["error"] as? [String: Any],
                   let errMsg = errDict["message"] as? String, output.isEmpty {
                    output = errMsg
                }
                if let idx = liveToolCalls.lastIndex(where: { $0.id == toolId || toolId.isEmpty }) {
                    liveToolCalls[idx].status = status
                    liveToolCalls[idx].output = output
                }
                liveStatusLine = "Reasoning…"

            case "error":
                if let msg = obj["message"] as? String {
                    onError(msg)
                } else if let errDict = obj["error"] as? [String: Any],
                          let msg = errDict["message"] as? String {
                    onError(msg)
                }

            case "result":
                if let status = obj["status"] as? String, status == "error",
                   let errDict = obj["error"] as? [String: Any],
                   let msg = errDict["message"] as? String {
                    onError(msg)
                    if msg.lowercased().contains("session"),
                       let idx = threads.firstIndex(where: { $0.id == threadId }) {
                        threads[idx].cliSessionId = nil
                        saveThreads()
                    }
                }
                if let statsObj = obj["stats"] as? [String: Any] {
                    onStats(TurnStatsRecord(
                        totalTokens: (statsObj["total_tokens"] as? Int) ?? 0,
                        inputTokens: (statsObj["input_tokens"] as? Int) ?? 0,
                        outputTokens: (statsObj["output_tokens"] as? Int) ?? 0,
                        cachedTokens: (statsObj["cached"] as? Int) ?? 0,
                        durationMs: (statsObj["duration_ms"] as? Int) ?? 0,
                        toolCalls: (statsObj["tool_calls"] as? Int) ?? liveToolCalls.count
                    ))
                }

            default:
                break
            }
        }
    }

    // MARK: MCP Servers (`~/.gemini/settings.json`)

    func loadMCPSettings() {
        var items: [MCPServerItem] = []
        if let data = try? Data(contentsOf: geminiSettingsURL),
           let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let servers = root["mcpServers"] as? [String: [String: Any]] {
            for (name, cfg) in servers.sorted(by: { $0.key < $1.key }) {
                if let httpUrl = (cfg["httpUrl"] as? String) ?? (cfg["url"] as? String) {
                    items.append(MCPServerItem(name: name, transportSummary: "StreamableHTTP", detail: httpUrl))
                } else if let cmd = cfg["command"] as? String {
                    let args = (cfg["args"] as? [String])?.joined(separator: " ") ?? ""
                    items.append(MCPServerItem(name: name, transportSummary: "stdio", detail: "\(cmd) \(args)".trimmingCharacters(in: .whitespaces)))
                } else {
                    items.append(MCPServerItem(name: name, transportSummary: "custom", detail: "Configured"))
                }
            }
        }
        mcpServers = items
    }

    func upsertHTTPMCPServer(name: String, url: String, bearerToken: String) {
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanUrl = url.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanName.isEmpty, !cleanUrl.isEmpty else { return }

        var root = readGeminiSettingsRoot()
        var servers = (root["mcpServers"] as? [String: Any]) ?? [:]
        var entry: [String: Any] = ["httpUrl": cleanUrl]
        let trimmedToken = bearerToken.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedToken.isEmpty {
            let authVal = trimmedToken.lowercased().hasPrefix("bearer ") ? trimmedToken : "Bearer \(trimmedToken)"
            entry["headers"] = ["Authorization": authVal]
        }
        servers[cleanName] = entry
        root["mcpServers"] = servers
        writeGeminiSettingsRoot(root)
        loadMCPSettings()
    }

    func upsertStdioMCPServer(name: String, command: String, argsText: String) {
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanCmd = command.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanName.isEmpty, !cleanCmd.isEmpty else { return }

        let parsedArgs = argsText.split(whereSeparator: { $0.isWhitespace }).map(String.init)
        var root = readGeminiSettingsRoot()
        var servers = (root["mcpServers"] as? [String: Any]) ?? [:]
        servers[cleanName] = ["command": cleanCmd, "args": parsedArgs]
        root["mcpServers"] = servers
        writeGeminiSettingsRoot(root)
        loadMCPSettings()
    }

    func removeMCPServer(name: String) {
        var root = readGeminiSettingsRoot()
        var servers = (root["mcpServers"] as? [String: Any]) ?? [:]
        servers.removeValue(forKey: name)
        root["mcpServers"] = servers
        writeGeminiSettingsRoot(root)
        loadMCPSettings()
    }

    func syncAuthSettingsToCLI() {
        var root = readGeminiSettingsRoot()
        var security = (root["security"] as? [String: Any]) ?? [:]
        var auth = (security["auth"] as? [String: Any]) ?? [:]
        let trimmedKey = customGeminiApiKey.trimmingCharacters(in: .whitespacesAndNewlines)

        if !trimmedKey.isEmpty {
            if (auth["selectedType"] as? String) != "gemini-api-key" {
                auth["selectedType"] = "gemini-api-key"
                security["auth"] = auth
                root["security"] = security
                writeGeminiSettingsRoot(root)
            }
        } else if (auth["selectedType"] as? String) == "oauth-personal" {
            // Google retired personal GCA OAuth on this CLI client; clear stale setting so env vars work.
            auth.removeValue(forKey: "selectedType")
            if auth.isEmpty { security.removeValue(forKey: "auth") } else { security["auth"] = auth }
            if security.isEmpty { root.removeValue(forKey: "security") } else { root["security"] = security }
            writeGeminiSettingsRoot(root)
        }
    }

    private func readGeminiSettingsRoot() -> [String: Any] {
        guard let data = try? Data(contentsOf: geminiSettingsURL),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return [:]
        }
        return root
    }

    private func writeGeminiSettingsRoot(_ root: [String: Any]) {
        let dir = geminiSettingsURL.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        if let data = try? JSONSerialization.data(withJSONObject: root, options: [.prettyPrinted, .sortedKeys]) {
            try? data.write(to: geminiSettingsURL, options: .atomic)
        }
    }

    func refreshMCPStatusFromCLI() async {
        mcpCliListOutput = "Checking MCP servers via `gemini mcp list`…"
        mcpCliListOutput = await runQuickCommand([geminiBinaryPath, "mcp", "list"], cwd: activeThread?.workspacePath)
    }

    // MARK: Skills & Extensions

    func refreshSkillsAndExtensions() async {
        async let sk = runQuickCommand([geminiBinaryPath, "skills", "list", "--all"], cwd: activeThread?.workspacePath)
        async let ex = runQuickCommand([geminiBinaryPath, "--list-extensions"], cwd: activeThread?.workspacePath)
        async let ss = runQuickCommand([geminiBinaryPath, "--list-sessions"], cwd: activeThread?.workspacePath)
        skillsOutput = await sk
        extensionsOutput = await ex
        cliSessionsOutput = await ss
    }

    func installSkill(source: String) async {
        let trimmed = source.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        _ = await runQuickCommand([geminiBinaryPath, "skills", "install", trimmed], cwd: activeThread?.workspacePath)
        await refreshSkillsAndExtensions()
    }

    // MARK: Integrated Shell & One-Click Google OAuth Launcher

    func launchInteractiveGoogleLoginInTerminal() {
        let proj = googleCloudProjectId.trimmingCharacters(in: .whitespacesAndNewlines)
        let envPrefix = proj.isEmpty
            ? "GOOGLE_GENAI_USE_GCA=true"
            : "GOOGLE_CLOUD_PROJECT=\"\(proj)\" GOOGLE_GENAI_USE_GCA=true"
        let script = """
        tell application "Terminal"
            activate
            do script "export PATH=/opt/homebrew/bin:/usr/local/bin:$PATH; \(envPrefix) \(geminiBinaryPath)"
        end tell
        """
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
        proc.arguments = ["-e", script]
        try? proc.run()

        // Poll briefly so Gemini Code updates to "Connected" as soon as OAuth completes!
        Task {
            for _ in 0..<24 {
                try? await Task.sleep(nanoseconds: 2_500_000_000)
                await checkAuthStatus()
                if authStatus != .unauthenticated { break }
            }
        }
    }

    func runShellCommandInTab(_ commandLine: String) {
        let cmd = commandLine.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cmd.isEmpty, !isTerminalBusy else { return }
        isTerminalBusy = true
        showTerminalDrawer = true
        let cwd = activeThread?.workspacePath ?? FileManager.default.homeDirectoryForCurrentUser.path
        terminalLog += "\n$ \(cmd)\n"

        Task {
            let out = await runQuickCommand(["/bin/zsh", "-c", cmd], cwd: cwd)
            terminalLog += out.isEmpty ? "(done)\n" : "\(out)\n"
            isTerminalBusy = false
        }
    }

    func runQuickCommand(_ argv: [String], cwd: String?) async -> String {
        guard let first = argv.first else { return "" }
        let env = buildEnvironment()
        return await withCheckedContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                let proc = Process()
                proc.executableURL = URL(fileURLWithPath: first)
                proc.arguments = Array(argv.dropFirst())
                proc.environment = env
                if let c = cwd, FileManager.default.fileExists(atPath: c) {
                    proc.currentDirectoryURL = URL(fileURLWithPath: c)
                }
                let pipe = Pipe()
                proc.standardOutput = pipe
                proc.standardError = pipe
                let inPipe = Pipe()
                try? inPipe.fileHandleForWriting.close()
                proc.standardInput = inPipe

                do {
                    try proc.run()
                    let data = pipe.fileHandleForReading.readDataToEndOfFile()
                    proc.waitUntilExit()
                    let text = String(data: data, encoding: .utf8) ?? ""
                    continuation.resume(returning: text.trimmingCharacters(in: .whitespacesAndNewlines))
                } catch {
                    continuation.resume(returning: "Error: \(error.localizedDescription)")
                }
            }
        }
    }
}

// ============================================================================
// MARK: - Rich Markdown, Diff & Code Block Renderer
// ============================================================================

enum RichSegment: Identifiable {
    case prose(id: Int, text: String)
    case code(id: Int, language: String, code: String)

    var id: Int {
        switch self {
        case .prose(let i, _): return i
        case .code(let i, _, _): return i
        }
    }
}

func parseRichMarkdownSegments(_ raw: String) -> [RichSegment] {
    var result: [RichSegment] = []
    let lines = raw.components(separatedBy: "\n")
    var idx = 0
    var segId = 0
    var proseBuffer: [String] = []

    func flushProse() {
        let joined = proseBuffer.joined(separator: "\n").trimmingCharacters(in: .newlines)
        if !joined.isEmpty {
            result.append(.prose(id: segId, text: joined))
            segId += 1
        }
        proseBuffer.removeAll()
    }

    while idx < lines.count {
        let line = lines[idx]
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        if trimmed.hasPrefix("```") {
            flushProse()
            let lang = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            idx += 1
            var codeLines: [String] = []
            while idx < lines.count && !lines[idx].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                codeLines.append(lines[idx])
                idx += 1
            }
            if idx < lines.count { idx += 1 }
            result.append(.code(id: segId, language: lang, code: codeLines.joined(separator: "\n")))
            segId += 1
        } else {
            proseBuffer.append(line)
            idx += 1
        }
    }
    flushProse()
    return result
}

struct MarkdownBlockView: View {
    let content: String
    var onRunInTerminal: ((String) -> Void)? = nil
    @State private var copiedBlockId: Int? = nil

    var body: some View {
        let segments = parseRichMarkdownSegments(content)
        VStack(alignment: .leading, spacing: 10) {
            ForEach(segments) { seg in
                switch seg {
                case .prose(_, let text):
                    ProseLinesView(text: text)
                case .code(let blockId, let lang, let code):
                    VStack(alignment: .leading, spacing: 0) {
                        HStack {
                            Text(lang.isEmpty ? "code" : lang.lowercased())
                                .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                                .foregroundColor(.white.opacity(0.5))
                            Spacer()
                            if let runner = onRunInTerminal,
                               ["sh", "bash", "zsh", "shell", ""].contains(lang.lowercased()) &&
                               !code.contains("\n\n") && code.count < 300 {
                                Button {
                                    runner(code)
                                } label: {
                                    Label("Run", systemImage: "play.fill")
                                        .font(.system(size: 10.5, weight: .medium))
                                }
                                .buttonStyle(.plain)
                                .foregroundColor(.cyan)
                                .padding(.trailing, 8)
                            }
                            Button {
                                NSPasteboard.general.clearContents()
                                NSPasteboard.general.setString(code, forType: .string)
                                copiedBlockId = blockId
                                DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                                    if copiedBlockId == blockId { copiedBlockId = nil }
                                }
                            } label: {
                                Label(
                                    copiedBlockId == blockId ? "Copied" : "Copy",
                                    systemImage: copiedBlockId == blockId ? "checkmark" : "doc.on.doc"
                                )
                                .font(.system(size: 10.5, weight: .medium))
                            }
                            .buttonStyle(.plain)
                            .foregroundColor(.white.opacity(0.65))
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(Color.white.opacity(0.05))

                        ScrollView(.horizontal, showsIndicators: false) {
                            if lang.lowercased() == "diff" {
                                DiffLinesView(diff: code)
                                    .padding(10)
                            } else {
                                Text(code)
                                    .font(.system(size: 12.5, design: .monospaced))
                                    .foregroundColor(Color(white: 0.93))
                                    .textSelection(.enabled)
                                    .padding(12)
                            }
                        }
                    }
                    .background(Color.black.opacity(0.5))
                    .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 11, style: .continuous)
                            .stroke(Color.white.opacity(0.10), lineWidth: 1)
                    )
                }
            }
        }
    }
}

struct DiffLinesView: View {
    let diff: String

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            ForEach(Array(diff.components(separatedBy: "\n").enumerated()), id: \.offset) { _, line in
                let bg: Color = line.hasPrefix("+") && !line.hasPrefix("+++")
                    ? Color.green.opacity(0.16)
                    : line.hasPrefix("-") && !line.hasPrefix("---")
                    ? Color.red.opacity(0.16)
                    : Color.clear
                let fg: Color = line.hasPrefix("+") && !line.hasPrefix("+++")
                    ? Color.green.opacity(0.95)
                    : line.hasPrefix("-") && !line.hasPrefix("---")
                    ? Color.red.opacity(0.95)
                    : line.hasPrefix("@@")
                    ? Color.cyan.opacity(0.85)
                    : Color(white: 0.78)
                Text(line.isEmpty ? " " : line)
                    .font(.system(size: 11.5, design: .monospaced))
                    .foregroundColor(fg)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 1)
                    .background(bg)
            }
        }
        .textSelection(.enabled)
    }
}

struct ProseLinesView: View {
    let text: String

    var body: some View {
        let lines = text.components(separatedBy: "\n")
        VStack(alignment: .leading, spacing: 5) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, rawLine in
                let trimmed = rawLine.trimmingCharacters(in: .whitespaces)
                if trimmed.isEmpty {
                    Spacer().frame(height: 3)
                } else if trimmed.hasPrefix("### ") {
                    inlineMarkdownText(String(trimmed.dropFirst(4)))
                        .font(.system(size: 14.5, weight: .semibold))
                        .foregroundColor(.white)
                        .padding(.top, 4)
                } else if trimmed.hasPrefix("## ") {
                    inlineMarkdownText(String(trimmed.dropFirst(3)))
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(.white)
                        .padding(.top, 6)
                } else if trimmed.hasPrefix("# ") {
                    inlineMarkdownText(String(trimmed.dropFirst(2)))
                        .font(.system(size: 18, weight: .bold))
                        .foregroundColor(.white)
                        .padding(.top, 6)
                } else if trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") {
                    let leadingSpaces = rawLine.prefix(while: { $0 == " " }).count
                    HStack(alignment: .firstTextBaseline, spacing: 7) {
                        Text(leadingSpaces >= 2 ? "◦" : "•")
                            .foregroundColor(.white.opacity(0.5))
                        inlineMarkdownText(String(trimmed.dropFirst(2)))
                            .font(.system(size: 13.5))
                            .foregroundColor(Color(white: 0.90))
                    }
                    .padding(.leading, CGFloat(min(leadingSpaces, 12)) * 6)
                } else {
                    inlineMarkdownText(rawLine)
                        .font(.system(size: 13.5))
                        .foregroundColor(Color(white: 0.90))
                        .lineSpacing(3)
                }
            }
        }
        .textSelection(.enabled)
    }

    private func inlineMarkdownText(_ str: String) -> Text {
        if let attr = try? AttributedString(
            markdown: str,
            options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        ) {
            return Text(attr)
        }
        return Text(str)
    }
}

// ============================================================================
// MARK: - Antigravity-Style Tool Call Card
// ============================================================================

struct ToolCallCardView: View {
    let tool: ToolCallRecord
    @State private var expanded: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.easeInOut(duration: 0.15)) { expanded.toggle() }
            } label: {
                HStack(spacing: 8) {
                    if tool.status == "running" {
                        ProgressView().controlSize(.mini).scaleEffect(0.75)
                    } else if tool.status == "error" {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundColor(.red)
                            .font(.system(size: 11.5))
                    } else {
                        Image(systemName: "checkmark.circle.fill")
                            .foregroundColor(.green)
                            .font(.system(size: 11.5))
                    }

                    Image(systemName: tool.iconName)
                        .font(.system(size: 11))
                        .foregroundColor(.cyan.opacity(0.85))

                    Text(tool.name)
                        .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                        .foregroundColor(.white.opacity(0.92))

                    if !tool.targetSummary.isEmpty {
                        Text(tool.targetSummary)
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundColor(.white.opacity(0.45))
                            .lineLimit(1)
                    }

                    Spacer()

                    Image(systemName: expanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 9.5))
                        .foregroundColor(.white.opacity(0.35))
                }
                .padding(.horizontal, 11)
                .padding(.vertical, 7)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if expanded {
                Divider().background(Color.white.opacity(0.08))
                VStack(alignment: .leading, spacing: 6) {
                    Text(tool.parametersJSON)
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(.white.opacity(0.72))
                        .textSelection(.enabled)
                        .lineLimit(8)

                    if !tool.output.isEmpty {
                        Divider().background(Color.white.opacity(0.06))
                        ScrollView {
                            if tool.output.contains("@@") || tool.output.contains("\n+") {
                                DiffLinesView(diff: String(tool.output.prefix(4000)))
                            } else {
                                Text(tool.output.prefix(3500))
                                    .font(.system(size: 11, design: .monospaced))
                                    .foregroundColor(tool.status == "error" ? .red.opacity(0.9) : .green.opacity(0.85))
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .textSelection(.enabled)
                            }
                        }
                        .frame(maxHeight: 170)
                    }
                }
                .padding(11)
                .background(Color.black.opacity(0.35))
            }
        }
        .background(Color.white.opacity(0.04))
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(Color.white.opacity(0.08), lineWidth: 1)
        )
    }
}

// ============================================================================
// MARK: - Main Window View (Liquid Glass Sidebar + Detail + Terminal Drawer)
// ============================================================================

struct MainWindowView: View {
    @ObservedObject var store: GeminiCodeStore
    @State private var searchQuery: String = ""
    @State private var renamingThreadId: UUID? = nil
    @State private var renameText: String = ""
    @State private var sidebarVisible: Bool = true

    var filteredThreads: [ChatThread] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return store.threads
            .filter { q.isEmpty || $0.title.lowercased().contains(q) }
            .sorted {
                if $0.pinned != $1.pinned { return $0.pinned && !$1.pinned }
                return $0.updatedAt > $1.updatedAt
            }
    }

    var body: some View {
        HStack(spacing: 0) {
            if sidebarVisible {
                // SEAMLESS KITE OBSIDIAN SIDEBAR
                VStack(spacing: 0) {
                    // Top bar aligned with macOS traffic lights
                    HStack(spacing: 8) {
                        Spacer().frame(width: 68) // Clearance for traffic lights
                        Spacer()
                        Button {
                            withAnimation(.easeInOut(duration: 0.18)) {
                                sidebarVisible.toggle()
                            }
                        } label: {
                            Image(systemName: "sidebar.left")
                                .font(.system(size: 13, weight: .medium))
                                .foregroundColor(.white.opacity(0.55))
                                .frame(width: 28, height: 28)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .help("Hide Sidebar")

                        Button {
                            store.createNewThread()
                        } label: {
                            Image(systemName: "square.and.pencil")
                                .font(.system(size: 13, weight: .medium))
                                .foregroundColor(.white.opacity(0.75))
                                .frame(width: 28, height: 28)
                                .background(Color.white.opacity(0.06))
                                .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .help("New Session (⌘N)")
                    }
                    .padding(.horizontal, 12)
                    .padding(.top, 10)
                    .padding(.bottom, 10)

                    // Brand Identity Row
                    HStack(spacing: 9) {
                        KiteEmblem(size: 16)
                        Text("Gemini Code")
                            .font(.system(size: 13.5, weight: .semibold))
                            .foregroundColor(.white.opacity(0.95))
                        Spacer()
                        HStack(spacing: 4) {
                            Circle()
                                .fill(
                                    store.authStatus == .unauthenticated
                                        ? Color.orange
                                        : store.authStatus == .checking
                                        ? Color.gray
                                        : KitePalette.accent
                                )
                                .frame(width: 5, height: 5)
                            Text(store.authStatus == .unauthenticated ? "Setup" : store.cliVersion)
                                .font(.system(size: 10, design: .monospaced))
                                .foregroundColor(.white.opacity(0.4))
                        }
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(Color.white.opacity(0.04))
                        .clipShape(Capsule())
                    }
                    .padding(.horizontal, 14)
                    .padding(.bottom, 12)

                    // Minimal Search Input
                    HStack(spacing: 7) {
                        Image(systemName: "magnifyingglass")
                            .font(.system(size: 11))
                            .foregroundColor(.white.opacity(0.32))
                        TextField("Search…", text: $searchQuery)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12))
                            .foregroundColor(.white)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .background(Color.white.opacity(0.04))
                    .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 9, style: .continuous)
                            .stroke(KitePalette.hairlineSubtle, lineWidth: 1)
                    )
                    .padding(.horizontal, 12)
                    .padding(.bottom, 10)

                    // Sessions List
                    ScrollView(showsIndicators: false) {
                        LazyVStack(spacing: 2) {
                            ForEach(filteredThreads) { t in
                                let isSelected = store.activeThread?.id == t.id && store.activeSection == .chat
                                HStack(spacing: 6) {
                                    if renamingThreadId == t.id {
                                        TextField("Title", text: $renameText, onCommit: {
                                            store.renameThread(t.id, newTitle: renameText)
                                            renamingThreadId = nil
                                        })
                                        .textFieldStyle(.plain)
                                        .font(.system(size: 12.5))
                                        .foregroundColor(.white)
                                    } else {
                                        Button {
                                            store.activeThreadId = t.id
                                            store.activeSection = .chat
                                        } label: {
                                            VStack(alignment: .leading, spacing: 2) {
                                                HStack(spacing: 5) {
                                                    if t.pinned {
                                                        Image(systemName: "pin.fill")
                                                            .font(.system(size: 8.5))
                                                            .foregroundColor(KitePalette.accent)
                                                    }
                                                    Text(t.title)
                                                        .font(.system(size: 12.5, weight: isSelected ? .medium : .regular))
                                                        .foregroundColor(isSelected ? .white : .white.opacity(0.68))
                                                        .lineLimit(1)
                                                }
                                                Text((t.workspacePath as NSString).abbreviatingWithTildeInPath)
                                                    .font(.system(size: 10, design: .monospaced))
                                                    .foregroundColor(.white.opacity(0.3))
                                                    .lineLimit(1)
                                            }
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 8)
                                .background(isSelected ? Color.white.opacity(0.08) : Color.clear)
                                .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                                        .stroke(isSelected ? Color.white.opacity(0.08) : Color.clear, lineWidth: 1)
                                )
                                .contextMenu {
                                    Button(t.pinned ? "Unpin" : "Pin") { store.togglePinThread(t.id) }
                                    Button("Rename") {
                                        renameText = t.title
                                        renamingThreadId = t.id
                                    }
                                    Divider()
                                    Button("Delete", role: .destructive) { store.deleteThread(t.id) }
                                }
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.bottom, 12)
                    }

                    // Clean Bottom Utility Dock (Linear / Kite style)
                    Rectangle()
                        .fill(KitePalette.hairlineSubtle)
                        .frame(height: 1)

                    VStack(spacing: 2) {
                        sidebarDockRow(
                            icon: "network",
                            label: "MCP Servers",
                            badge: store.mcpServers.isEmpty ? nil : "\(store.mcpServers.count)",
                            isActive: store.activeSection == .mcp
                        ) {
                            store.activeSection = .mcp
                            store.loadMCPSettings()
                            Task { await store.refreshMCPStatusFromCLI() }
                        }

                        sidebarDockRow(
                            icon: "puzzlepiece.extension",
                            label: "Skills & CLI",
                            badge: nil,
                            isActive: store.activeSection == .skills
                        ) {
                            store.activeSection = .skills
                            Task { await store.refreshSkillsAndExtensions() }
                        }

                        sidebarDockRow(
                            icon: "terminal",
                            label: "Terminal",
                            badge: "⌘J",
                            isActive: store.showTerminalDrawer
                        ) {
                            withAnimation(.easeInOut(duration: 0.18)) {
                                store.showTerminalDrawer.toggle()
                            }
                        }

                        sidebarDockRow(
                            icon: "key",
                            label: "Auth & Settings",
                            badge: store.authStatus == .unauthenticated ? "!" : nil,
                            badgeColor: .orange,
                            isActive: store.activeSection == .settings
                        ) {
                            store.activeSection = .settings
                        }
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 8)
                }
                .frame(width: 244)
                .background(KitePalette.sidebar)

                Rectangle()
                    .fill(KitePalette.hairlineSubtle)
                    .frame(width: 1)
            }

            // MAIN STAGE + COLLAPSIBLE TERMINAL DRAWER
            VStack(spacing: 0) {
                ZStack {
                    // Deep Obsidian Canvas with ultra-subtle Kite top ambient glow
                    KitePalette.canvas
                        .overlay(
                            RadialGradient(
                                colors: [Color.white.opacity(0.028), Color.clear],
                                center: UnitPoint(x: 0.5, y: 0.0),
                                startRadius: 20,
                                endRadius: 520
                            )
                        )
                        .ignoresSafeArea()

                    switch store.activeSection {
                    case .chat:
                        AgentChatStageView(
                            store: store,
                            sidebarVisible: $sidebarVisible
                        )
                    case .mcp:
                        MCPManagerView(store: store)
                            .padding(.top, 20)
                    case .skills:
                        SkillsExtensionsView(store: store)
                            .padding(.top, 20)
                    case .settings:
                        AuthSettingsView(store: store)
                            .padding(.top, 20)
                    }
                }

                if store.showTerminalDrawer {
                    Rectangle().fill(KitePalette.hairline).frame(height: 1)
                    BottomTerminalDrawer(store: store)
                        .frame(height: 210)
                }
            }
        }
        .background(WindowChromeConfigurator())
        .ignoresSafeArea()
        .sheet(isPresented: $store.showChangesSheet) {
            WorkspaceDiffSheet(store: store)
        }
        .preferredColorScheme(.dark)
    }

    @ViewBuilder
    private func sidebarDockRow(
        icon: String,
        label: String,
        badge: String?,
        badgeColor: Color = .white.opacity(0.35),
        isActive: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 9) {
                Image(systemName: icon)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundColor(isActive ? .white : .white.opacity(0.48))
                    .frame(width: 16)
                Text(label)
                    .font(.system(size: 12, weight: isActive ? .medium : .regular))
                    .foregroundColor(isActive ? .white : .white.opacity(0.65))
                Spacer()
                if let badge = badge {
                    Text(badge)
                        .font(.system(size: 10, weight: .medium, design: .monospaced))
                        .foregroundColor(badgeColor)
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .background(isActive ? Color.white.opacity(0.08) : Color.clear)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// ============================================================================
// MARK: - Section 1: Agent Chat Stage
// ============================================================================

struct AgentChatStageView: View {
    @ObservedObject var store: GeminiCodeStore
    @Binding var sidebarVisible: Bool
    @State private var draft: String = ""
    @State private var attachedFiles: [String] = []
    @State private var showSlashMenu: Bool = false
    @State private var inlineApiKey: String = ""
    @State private var isDropTargeted: Bool = false

    private let slashCommands: [(cmd: String, desc: String)] = [
        ("/init", "Analyze workspace & generate GEMINI.md"),
        ("/memory show", "Inspect loaded GEMINI.md context"),
        ("/compress", "Compress history to save tokens"),
        ("/tools", "List active tools in this session"),
        ("/mcp", "Inspect connected MCP servers")
    ]

    var body: some View {
        VStack(spacing: 0) {
            // Single Unified Top Bar (replaces double macOS chrome)
            if let thread = store.activeThread {
                HStack(spacing: 8) {
                    if !sidebarVisible {
                        Spacer().frame(width: 68)
                        Button {
                            withAnimation(.easeInOut(duration: 0.18)) { sidebarVisible = true }
                        } label: {
                            Image(systemName: "sidebar.left")
                                .font(.system(size: 13, weight: .medium))
                                .foregroundColor(.white.opacity(0.6))
                                .frame(width: 28, height: 28)
                                .background(KitePalette.surface)
                                .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .help("Show Sidebar")
                    }

                    Button { store.pickWorkspaceFolder() } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "folder")
                                .font(.system(size: 11))
                                .foregroundColor(.white.opacity(0.55))
                            Text((thread.workspacePath as NSString).abbreviatingWithTildeInPath)
                                .font(.system(size: 11.5, weight: .medium, design: .monospaced))
                                .foregroundColor(.white.opacity(0.82))
                                .lineLimit(1)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(KitePalette.surface)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(KitePalette.hairlineSubtle, lineWidth: 1))
                    }
                    .buttonStyle(.plain)

                    Button { store.addIncludeDirectory() } label: {
                        HStack(spacing: 3) {
                            Image(systemName: "plus")
                                .font(.system(size: 10.5, weight: .medium))
                            if !thread.includeDirectories.isEmpty {
                                Text("\(thread.includeDirectories.count)")
                                    .font(.system(size: 10.5, design: .monospaced))
                            }
                        }
                        .foregroundColor(.white.opacity(0.55))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 5)
                        .background(KitePalette.surface)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(KitePalette.hairlineSubtle, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .help("Include additional directories (--include-directories)")

                    Button { store.refreshWorkspaceChanges() } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "arrow.triangle.branch")
                                .font(.system(size: 10))
                            Text("Changes")
                                .font(.system(size: 11, weight: .medium))
                        }
                        .foregroundColor(.white.opacity(0.6))
                        .padding(.horizontal, 9)
                        .padding(.vertical, 5)
                        .background(KitePalette.surface)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(KitePalette.hairlineSubtle, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .help("Inspect git status & live diff in this workspace")

                    Spacer()

                    // Model Picker
                    Menu {
                        ForEach(store.availableModels, id: \.self) { m in
                            Button {
                                store.updateActiveThread { $0.model = m }
                            } label: {
                                HStack {
                                    Text(m.isEmpty ? "Auto (CLI Default)" : m)
                                    if thread.model == m { Image(systemName: "checkmark") }
                                }
                            }
                        }
                    } label: {
                        HStack(spacing: 5) {
                            Text(thread.model.isEmpty ? "Auto" : thread.model)
                                .font(.system(size: 11.5, weight: .medium))
                            Image(systemName: "chevron.down")
                                .font(.system(size: 8.5, weight: .semibold))
                                .foregroundColor(.white.opacity(0.45))
                        }
                        .foregroundColor(.white.opacity(0.8))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(KitePalette.surface)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(KitePalette.hairlineSubtle, lineWidth: 1))
                    }
                    .menuStyle(.borderlessButton)
                    .fixedSize()

                    // Approval / Sandbox / Worktree Menu
                    Menu {
                        ForEach(ApprovalMode.allCases) { mode in
                            Button {
                                store.updateActiveThread { $0.approvalMode = mode }
                            } label: {
                                HStack {
                                    Text(mode.label)
                                    if thread.approvalMode == mode { Image(systemName: "checkmark") }
                                }
                            }
                        }
                        Divider()
                        Toggle("Sandbox (--sandbox)", isOn: Binding(
                            get: { thread.useSandbox },
                            set: { val in store.updateActiveThread { $0.useSandbox = val } }
                        ))
                        Toggle("Git Worktree (--worktree)", isOn: Binding(
                            get: { thread.useWorktree },
                            set: { val in store.updateActiveThread { $0.useWorktree = val } }
                        ))
                    } label: {
                        HStack(spacing: 5) {
                            Circle().fill(thread.approvalMode.badgeColor).frame(width: 5.5, height: 5.5)
                            Text(thread.approvalMode.shortLabel)
                                .font(.system(size: 11.5, weight: .medium))
                            Image(systemName: "chevron.down")
                                .font(.system(size: 8.5, weight: .semibold))
                                .foregroundColor(.white.opacity(0.45))
                        }
                        .foregroundColor(.white.opacity(0.85))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(KitePalette.surface)
                        .clipShape(Capsule())
                        .overlay(Capsule().stroke(KitePalette.hairlineSubtle, lineWidth: 1))
                    }
                    .menuStyle(.borderlessButton)
                    .fixedSize()
                }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 10)

                Rectangle().fill(KitePalette.hairlineSubtle).frame(height: 1)
            }

            // Instant Auth Onboarding Banner (shown immediately if CLI has no API key or Cloud Project)
            if store.authStatus == .unauthenticated {
                HStack(spacing: 12) {
                    Image(systemName: "key")
                        .foregroundColor(.white.opacity(0.75))
                        .font(.system(size: 13.5))
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Connect Gemini API Key")
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundColor(.white)
                        Text("Paste a free AI Studio key or set a Cloud Project in Settings.")
                            .font(.system(size: 11))
                            .foregroundColor(.white.opacity(0.5))
                    }
                    Spacer()

                    Button {
                        if let url = URL(string: "https://aistudio.google.com/apikey") {
                            NSWorkspace.shared.open(url)
                        }
                    } label: {
                        Label("Get Free Key", systemImage: "arrow.up.right")
                            .font(.system(size: 11, weight: .medium))
                            .foregroundColor(.white.opacity(0.85))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(Color.white.opacity(0.07))
                            .clipShape(Capsule())
                            .overlay(Capsule().stroke(KitePalette.hairline, lineWidth: 1))
                    }
                    .buttonStyle(.plain)

                    SecureField("Paste AIza… key", text: $inlineApiKey)
                        .textFieldStyle(.plain)
                        .font(.system(size: 11.5, design: .monospaced))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .frame(width: 165)
                        .background(Color.black.opacity(0.4))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(
                            RoundedRectangle(cornerRadius: 8)
                                .stroke(KitePalette.hairline, lineWidth: 1)
                        )
                        .onSubmit {
                            let k = inlineApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
                            if !k.isEmpty {
                                store.customGeminiApiKey = k
                                store.savePrefs()
                                inlineApiKey = ""
                            }
                        }

                    Button("Connect") {
                        let k = inlineApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
                        if !k.isEmpty {
                            store.customGeminiApiKey = k
                            store.savePrefs()
                            inlineApiKey = ""
                        } else {
                            store.activeSection = .settings
                        }
                    }
                    .buttonStyle(.plain)
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundColor(.black)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Color.white)
                    .clipShape(Capsule())
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 10)
                .background(Color.white.opacity(0.03))
                Rectangle().fill(KitePalette.hairlineSubtle).frame(height: 1)
            }

            // Conversation Scroll Area
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        if let thread = store.activeThread {
                            if thread.messages.isEmpty && !store.isRunning {
                                EmptyAgentHeroView(
                                    mcpCount: store.mcpServers.count,
                                    onQuickPrompt: { p in store.sendPrompt(p) },
                                    onOpenMCP: { store.activeSection = .mcp }
                                )
                                .padding(.top, 36)
                            } else {
                                ForEach(thread.messages) { msg in
                                    MessageRowView(
                                        msg: msg,
                                        onRunInTerminal: { cmd in
                                            store.runShellCommandInTab(cmd)
                                        },
                                        onTriggerSignIn: {
                                            store.activeSection = .settings
                                        }
                                    )
                                }
                            }
                        }

                        if store.isRunning {
                            VStack(alignment: .leading, spacing: 10) {
                                HStack(spacing: 8) {
                                    KiteEmblem(size: 13, isAnimated: true)
                                    Text(store.liveStatusLine.isEmpty ? "Working…" : store.liveStatusLine)
                                        .font(.system(size: 11.5, design: .monospaced))
                                        .foregroundColor(KitePalette.accent)
                                        .lineLimit(1)
                                    Spacer()
                                    Text("\(store.runElapsedSeconds)s")
                                        .font(.system(size: 10.5, design: .monospaced))
                                        .foregroundColor(.white.opacity(0.38))
                                }

                                if !store.liveToolCalls.isEmpty {
                                    VStack(spacing: 6) {
                                        ForEach(store.liveToolCalls) { tc in
                                            ToolCallCardView(tool: tc)
                                        }
                                    }
                                }

                                if !store.liveAssistantText.isEmpty {
                                    MarkdownBlockView(content: store.liveAssistantText)
                                }
                            }
                            .padding(.vertical, 6)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }

                        Color.clear.frame(height: 1).id("BOTTOM_ANCHOR")
                    }
                    .padding(.horizontal, 24)
                    .padding(.vertical, 24)
                    .frame(maxWidth: 720)
                    .frame(maxWidth: .infinity)
                }
                .onChange(of: store.liveAssistantText) {
                    proxy.scrollTo("BOTTOM_ANCHOR", anchor: .bottom)
                }
                .onChange(of: store.liveToolCalls.count) {
                    proxy.scrollTo("BOTTOM_ANCHOR", anchor: .bottom)
                }
                .onChange(of: store.activeThread?.messages.count) {
                    withAnimation(.easeOut(duration: 0.2)) {
                        proxy.scrollTo("BOTTOM_ANCHOR", anchor: .bottom)
                    }
                }
            }

            // Bottom Composer (supports drag-and-drop files/images!)
            VStack(spacing: 8) {
                if showSlashMenu {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(slashCommands, id: \.cmd) { item in
                                Button {
                                    draft = item.cmd + " "
                                    showSlashMenu = false
                                } label: {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(item.cmd)
                                            .font(.system(size: 11, weight: .semibold, design: .monospaced))
                                            .foregroundColor(.cyan)
                                        Text(item.desc)
                                            .font(.system(size: 10))
                                            .foregroundColor(.white.opacity(0.5))
                                    }
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 6)
                                    .background(Color.white.opacity(0.06))
                                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }

                if !attachedFiles.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(attachedFiles, id: \.self) { path in
                                HStack(spacing: 5) {
                                    Image(systemName: "doc.fill").font(.system(size: 10)).foregroundColor(.cyan)
                                    Text((path as NSString).lastPathComponent)
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundColor(.white.opacity(0.85))
                                    Button {
                                        attachedFiles.removeAll(where: { $0 == path })
                                    } label: {
                                        Image(systemName: "xmark").font(.system(size: 9, weight: .bold)).foregroundColor(.white.opacity(0.5))
                                    }
                                    .buttonStyle(.plain)
                                }
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(Color.white.opacity(0.08))
                                .clipShape(Capsule())
                            }
                        }
                    }
                }

                // 2-Tier Floating Kite Composer
                VStack(spacing: 10) {
                    TextField("Message Gemini Code…", text: $draft, axis: .vertical)
                        .textFieldStyle(.plain)
                        .font(.system(size: 14))
                        .foregroundColor(.white)
                        .lineLimit(1...8)
                        .padding(.horizontal, 16)
                        .padding(.top, 14)
                        .onSubmit {
                            if !NSEvent.modifierFlags.contains(.shift) {
                                submitPrompt()
                            }
                        }

                    HStack(spacing: 8) {
                        Button {
                            let panel = NSOpenPanel()
                            panel.canChooseFiles = true
                            panel.canChooseDirectories = true
                            panel.allowsMultipleSelection = true
                            panel.prompt = "Attach @Context"
                            if panel.runModal() == .OK {
                                for u in panel.urls where !attachedFiles.contains(u.path) {
                                    attachedFiles.append(u.path)
                                }
                            }
                        } label: {
                            Image(systemName: "paperclip")
                                .font(.system(size: 12.5, weight: .medium))
                                .foregroundColor(.white.opacity(0.55))
                                .frame(width: 28, height: 28)
                                .background(Color.white.opacity(0.05))
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .help("Attach files or folders")

                        Button { showSlashMenu.toggle() } label: {
                            Text("/")
                                .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                                .foregroundColor(showSlashMenu ? .black : .white.opacity(0.55))
                                .frame(width: 28, height: 28)
                                .background(showSlashMenu ? Color.white : Color.white.opacity(0.05))
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .help("Slash commands")

                        if !store.mcpServers.isEmpty {
                            HStack(spacing: 4) {
                                Circle().fill(Color.green.opacity(0.85)).frame(width: 5, height: 5)
                                Text("\(store.mcpServers.count) MCP")
                                    .font(.system(size: 10.5, design: .monospaced))
                                    .foregroundColor(.white.opacity(0.4))
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(Color.white.opacity(0.035))
                            .clipShape(Capsule())
                        }

                        Spacer()

                        if store.isRunning {
                            Button { store.stopActiveRun() } label: {
                                Image(systemName: "stop.fill")
                                    .font(.system(size: 10.5, weight: .bold))
                                    .foregroundColor(.black)
                                    .frame(width: 30, height: 30)
                                    .background(Color.white)
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)
                        } else {
                            let isEmpty = draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && attachedFiles.isEmpty
                            Button { submitPrompt() } label: {
                                Image(systemName: "arrow.up")
                                    .font(.system(size: 12.5, weight: .bold))
                                    .foregroundColor(isEmpty ? .white.opacity(0.35) : .black)
                                    .frame(width: 30, height: 30)
                                    .background(isEmpty ? Color.white.opacity(0.08) : Color.white)
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)
                            .disabled(isEmpty)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.bottom, 10)
                }
                .background(KitePalette.surfaceElevated)
                .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .stroke(
                            isDropTargeted
                                ? AnyShapeStyle(KitePalette.accent)
                                : AnyShapeStyle(
                                    LinearGradient(
                                        colors: [Color.white.opacity(0.14), Color.white.opacity(0.05)],
                                        startPoint: .top,
                                        endPoint: .bottom
                                    )
                                ),
                            lineWidth: isDropTargeted ? 1.5 : 1
                        )
                )
                .shadow(color: Color.black.opacity(0.45), radius: 22, x: 0, y: 8)
            }
            .padding(.horizontal, 24)
            .padding(.bottom, 22)
            .padding(.top, 4)
            .frame(maxWidth: 720)
        }
        .onDrop(of: [.fileURL], isTargeted: $isDropTargeted) { providers in
            for provider in providers {
                _ = provider.loadObject(ofClass: URL.self) { url, _ in
                    guard let path = url?.path else { return }
                    DispatchQueue.main.async {
                        if !attachedFiles.contains(path) {
                            attachedFiles.append(path)
                        }
                    }
                }
            }
            return true
        }
    }

    private func submitPrompt() {
        let text = draft
        let files = attachedFiles
        draft = ""
        attachedFiles = []
        showSlashMenu = false
        store.sendPrompt(text, attachedPaths: files)
    }
}

struct EmptyAgentHeroView: View {
    let mcpCount: Int
    let onQuickPrompt: (String) -> Void
    let onOpenMCP: () -> Void

    private let starters: [(title: String, prompt: String, icon: String)] = [
        ("Pull Kite Overview", "Use my Kite MCP server to get my full Kite overview, open tasks, and today's schedule.", "rectangle.grid.2x2"),
        ("Map This Workspace", "Explore the architecture, key files, and git status of this directory.", "folder"),
        ("Run & Verify Build", "Check git status and run the project build or type-check.", "terminal"),
        ("Essays & Brag Sheet", "Pull my ProWrite writings and Personal Brag Sheet from Kite MCP and help me refine.", "doc.text")
    ]

    var body: some View {
        VStack(spacing: 28) {
            VStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .fill(KitePalette.surface)
                        .frame(width: 54, height: 54)
                        .overlay(
                            RoundedRectangle(cornerRadius: 16, style: .continuous)
                                .stroke(KitePalette.hairline, lineWidth: 1)
                        )
                    KiteEmblem(size: 26)
                }

                VStack(spacing: 6) {
                    Text("Gemini Code")
                        .font(.system(size: 26, weight: .medium))
                        .tracking(-0.4)
                        .foregroundColor(.white)
                    Text("Minimalist native workspace for Gemini CLI, local files, terminal, and Kite MCP.")
                        .font(.system(size: 13))
                        .foregroundColor(.white.opacity(0.48))
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: 460)
                }

                Button(action: onOpenMCP) {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(mcpCount > 0 ? Color.green : Color.orange)
                            .frame(width: 5.5, height: 5.5)
                        Text(mcpCount > 0 ? "\(mcpCount) MCP Server\(mcpCount == 1 ? "" : "s") Connected" : "Connect Kite MCP Key →")
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundColor(.white.opacity(0.75))
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(KitePalette.surface)
                    .clipShape(Capsule())
                    .overlay(Capsule().stroke(KitePalette.hairline, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                ForEach(starters, id: \.title) { item in
                    Button { onQuickPrompt(item.prompt) } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 6) {
                                Image(systemName: item.icon)
                                    .font(.system(size: 11.5))
                                    .foregroundColor(KitePalette.accent)
                                Text(item.title)
                                    .font(.system(size: 12.5, weight: .semibold))
                                    .foregroundColor(.white.opacity(0.92))
                            }
                            Text(item.prompt)
                                .font(.system(size: 11.5))
                                .foregroundColor(.white.opacity(0.42))
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                        }
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(KitePalette.surface)
                        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .stroke(KitePalette.hairline, lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
            .frame(maxWidth: 620)
        }
        .frame(maxWidth: .infinity)
    }
}

struct MessageRowView: View {
    let msg: ChatMessageRecord
    var onRunInTerminal: ((String) -> Void)? = nil
    var onTriggerSignIn: (() -> Void)? = nil
    @State private var copied = false

    var body: some View {
        if msg.role == "user" {
            HStack {
                Spacer(minLength: 60)
                Text(msg.content)
                    .font(.system(size: 13.5))
                    .foregroundColor(.white)
                    .textSelection(.enabled)
                    .padding(.horizontal, 15)
                    .padding(.vertical, 10)
                    .background(Color.white.opacity(0.10))
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
        } else {
            VStack(alignment: .leading, spacing: 10) {
                if !msg.toolCalls.isEmpty {
                    VStack(spacing: 6) {
                        ForEach(msg.toolCalls) { tc in
                            ToolCallCardView(tool: tc)
                        }
                    }
                }

                MarkdownBlockView(content: msg.content, onRunInTerminal: onRunInTerminal)

                if msg.needsAuthAction, let signIn = onTriggerSignIn {
                    HStack(spacing: 10) {
                        Button {
                            signIn()
                        } label: {
                            Label("Open Auth & API Key Setup", systemImage: "key.fill")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(.black)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 7)
                                .background(Color.white)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)

                        Button {
                            if let url = URL(string: "https://aistudio.google.com/apikey") {
                                NSWorkspace.shared.open(url)
                            }
                        } label: {
                            Label("Get Free API Key", systemImage: "arrow.up.right")
                                .font(.system(size: 12, weight: .medium))
                                .foregroundColor(.white.opacity(0.85))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(Color.white.opacity(0.08))
                                .clipShape(Capsule())
                                .overlay(Capsule().stroke(KitePalette.hairline, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                }

                HStack(spacing: 12) {
                    Button {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(msg.content, forType: .string)
                        copied = true
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { copied = false }
                    } label: {
                        Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 10.5))
                            .foregroundColor(.white.opacity(0.45))
                    }
                    .buttonStyle(.plain)

                    if let model = msg.modelUsed, !model.isEmpty {
                        Text(model)
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(.white.opacity(0.35))
                    }

                    if let st = msg.stats {
                        Text("\(st.totalTokens) tok (\(st.cachedTokens) cached) · \(String(format: "%.1fs", Double(st.durationMs) / 1000.0))")
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(.white.opacity(0.35))
                    }
                }
                .padding(.top, 2)
            }
            .padding(msg.isError ? 14 : 4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(msg.isError ? Color.red.opacity(0.08) : Color.clear)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(msg.isError ? Color.red.opacity(0.28) : Color.clear, lineWidth: 1)
            )
        }
    }
}

// ============================================================================
// MARK: - Bottom Integrated Terminal Drawer & Diff Inspector
// ============================================================================

struct BottomTerminalDrawer: View {
    @ObservedObject var store: GeminiCodeStore
    @State private var shellInput: String = ""

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Label("TERMINAL · \((store.activeThread?.workspacePath as NSString?)?.abbreviatingWithTildeInPath ?? "~")", systemImage: "terminal")
                    .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                    .foregroundColor(.white.opacity(0.55))
                Spacer()
                Button("Clear") { store.terminalLog = "" }
                    .buttonStyle(.plain)
                    .font(.system(size: 10.5))
                    .foregroundColor(.white.opacity(0.45))
                Button {
                    withAnimation(.easeInOut(duration: 0.15)) { store.showTerminalDrawer = false }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 10.5, weight: .bold))
                        .foregroundColor(.white.opacity(0.45))
                }
                .buttonStyle(.plain)
                .padding(.leading, 8)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 6)
            .background(Color.black.opacity(0.7))

            ScrollView {
                Text(store.terminalLog)
                    .font(.system(size: 11.5, design: .monospaced))
                    .foregroundColor(.green.opacity(0.88))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .textSelection(.enabled)
                    .padding(10)
            }
            .background(Color.black.opacity(0.82))

            HStack(spacing: 8) {
                Text("$")
                    .font(.system(size: 12, weight: .bold, design: .monospaced))
                    .foregroundColor(.cyan)
                TextField("Run shell or `gemini ...` command…", text: $shellInput)
                    .textFieldStyle(.plain)
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundColor(.white)
                    .onSubmit {
                        let cmd = shellInput
                        shellInput = ""
                        store.runShellCommandInTab(cmd)
                    }
                if store.isTerminalBusy {
                    ProgressView().controlSize(.mini)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(Color.black.opacity(0.9))
        }
    }
}

struct WorkspaceDiffSheet: View {
    @ObservedObject var store: GeminiCodeStore

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Workspace Changes")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(.white)
                    Text(store.activeThread?.workspacePath ?? "")
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(.white.opacity(0.45))
                }
                Spacer()
                Button("Done") { store.showChangesSheet = false }
                    .keyboardShortcut(.cancelAction)
            }

            if !store.gitStatusOutput.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("GIT STATUS")
                        .font(.system(size: 10, weight: .semibold, design: .monospaced))
                        .foregroundColor(.white.opacity(0.45))
                    Text(store.gitStatusOutput)
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundColor(.cyan)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.black.opacity(0.45))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                }
            }

            ScrollView {
                if store.gitDiffOutput.isEmpty {
                    Text("Working tree clean — no unstaged diffs.")
                        .font(.system(size: 12.5))
                        .foregroundColor(.white.opacity(0.5))
                        .padding(.top, 20)
                } else {
                    DiffLinesView(diff: store.gitDiffOutput)
                        .padding(10)
                        .background(Color.black.opacity(0.5))
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                }
            }
        }
        .padding(20)
        .frame(width: 740, height: 520)
        .background(Color(red: 0.06, green: 0.07, blue: 0.10))
    }
}

// ============================================================================
// MARK: - Section 2: MCP Manager
// ============================================================================

struct MCPManagerView: View {
    @ObservedObject var store: GeminiCodeStore
    @State private var kiteUrl: String = "https://tasks-sunayraval.vercel.app/api/mcp"
    @State private var kiteKey: String = ""
    @State private var customMode: String = "http"
    @State private var customName: String = ""
    @State private var customUrlOrCmd: String = ""
    @State private var customAuthOrArgs: String = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("MCP Servers")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundColor(.white)
                        Text("Writes directly to `~/.gemini/settings.json` for Gemini Code & Gemini CLI.")
                            .font(.system(size: 12.5))
                            .foregroundColor(.white.opacity(0.5))
                    }
                    Spacer()
                    Button {
                        store.loadMCPSettings()
                        Task { await store.refreshMCPStatusFromCLI() }
                    } label: {
                        Label("Refresh", systemImage: "arrow.clockwise")
                            .font(.system(size: 12, weight: .medium))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(Color.white.opacity(0.08))
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }

                // 1-Click Kite MCP Card
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Label("1-Click Connect Kite MCP", systemImage: "paperplane.fill")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundColor(.white)
                        Spacer()
                        if store.mcpServers.contains(where: { $0.name == "kite" }) {
                            Text("Connected")
                                .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                                .foregroundColor(.green)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 3)
                                .background(Color.green.opacity(0.15))
                                .clipShape(Capsule())
                        }
                    }

                    Text("Paste your Kite `/api/mcp` URL and `kt_mcp_...` key from Kite Settings → Sync & Alerts.")
                        .font(.system(size: 12))
                        .foregroundColor(.white.opacity(0.55))

                    HStack(spacing: 10) {
                        TextField("https://your-kite-domain/api/mcp", text: $kiteUrl)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(9)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))

                        SecureField("kt_mcp_...", text: $kiteKey)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(9)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))

                        Button {
                            store.upsertHTTPMCPServer(name: "kite", url: kiteUrl, bearerToken: kiteKey)
                            kiteKey = ""
                            Task { await store.refreshMCPStatusFromCLI() }
                        } label: {
                            Text("Save Kite MCP")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(.black)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 9)
                                .background(Color.white)
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(16)
                .background(Color.cyan.opacity(0.06))
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .stroke(Color.cyan.opacity(0.25), lineWidth: 1)
                )

                // Configured Servers
                VStack(alignment: .leading, spacing: 8) {
                    Text("CONFIGURED SERVERS (\(store.mcpServers.count))")
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .foregroundColor(.white.opacity(0.4))

                    ForEach(store.mcpServers) { item in
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                HStack(spacing: 8) {
                                    Text(item.name).font(.system(size: 13.5, weight: .semibold)).foregroundColor(.white)
                                    Text(item.transportSummary)
                                        .font(.system(size: 10, design: .monospaced))
                                        .foregroundColor(.cyan)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 2)
                                        .background(Color.cyan.opacity(0.14))
                                        .clipShape(Capsule())
                                }
                                Text(item.detail).font(.system(size: 11.5, design: .monospaced)).foregroundColor(.white.opacity(0.5))
                            }
                            Spacer()
                            Button(role: .destructive) {
                                store.removeMCPServer(name: item.name)
                            } label: {
                                Image(systemName: "trash").foregroundColor(.red.opacity(0.8))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(12)
                        .background(Color.white.opacity(0.04))
                        .clipShape(RoundedRectangle(cornerRadius: 11))
                    }
                }

                // Add Custom Server
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("ADD CUSTOM MCP SERVER")
                            .font(.system(size: 11, weight: .semibold, design: .monospaced))
                            .foregroundColor(.white.opacity(0.4))
                        Spacer()
                        Picker("", selection: $customMode) {
                            Text("StreamableHTTP").tag("http")
                            Text("Local Command (stdio)").tag("stdio")
                        }
                        .pickerStyle(.segmented)
                        .frame(width: 260)
                    }

                    HStack(spacing: 8) {
                        TextField("Name", text: $customName)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(9)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))
                            .frame(width: 140)

                        TextField(customMode == "http" ? "https://server/mcp" : "Command (npx)", text: $customUrlOrCmd)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(9)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))

                        TextField(customMode == "http" ? "Optional Bearer key" : "Args", text: $customAuthOrArgs)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(9)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))

                        Button {
                            if customMode == "http" {
                                store.upsertHTTPMCPServer(name: customName, url: customUrlOrCmd, bearerToken: customAuthOrArgs)
                            } else {
                                store.upsertStdioMCPServer(name: customName, command: customUrlOrCmd, argsText: customAuthOrArgs)
                            }
                            customName = ""; customUrlOrCmd = ""; customAuthOrArgs = ""
                        } label: {
                            Text("Add")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(.black)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 9)
                                .background(Color.white)
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(14)
                .background(Color.white.opacity(0.03))
                .clipShape(RoundedRectangle(cornerRadius: 13))

                if !store.mcpCliListOutput.isEmpty {
                    DiagnosticBox(title: "LIVE `gemini mcp list`", text: store.mcpCliListOutput)
                }
            }
            .padding(26)
            .frame(maxWidth: 880)
            .frame(maxWidth: .infinity)
        }
    }
}

// ============================================================================
// MARK: - Section 3: Skills & Extensions
// ============================================================================

struct SkillsExtensionsView: View {
    @ObservedObject var store: GeminiCodeStore
    @State private var skillSource: String = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Skills, Extensions & CLI Sessions")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundColor(.white)
                        Text("Manage agent skills (`gemini skills`), extensions, and project sessions.")
                            .font(.system(size: 12.5))
                            .foregroundColor(.white.opacity(0.5))
                    }
                    Spacer()
                    Button {
                        Task { await store.refreshSkillsAndExtensions() }
                    } label: {
                        Label("Refresh", systemImage: "arrow.clockwise")
                            .font(.system(size: 12, weight: .medium))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(Color.white.opacity(0.08))
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }

                HStack(spacing: 10) {
                    TextField("Install skill from Git URL or local path…", text: $skillSource)
                        .textFieldStyle(.plain)
                        .font(.system(size: 12.5, design: .monospaced))
                        .padding(10)
                        .background(Color.black.opacity(0.45))
                        .clipShape(RoundedRectangle(cornerRadius: 10))

                    Button {
                        let src = skillSource
                        skillSource = ""
                        Task { await store.installSkill(source: src) }
                    } label: {
                        Text("Install Skill")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(.black)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .background(Color.white)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                    .buttonStyle(.plain)
                }

                DiagnosticBox(title: "DISCOVERED AGENT SKILLS (`gemini skills list --all`)", text: store.skillsOutput)
                DiagnosticBox(title: "CLI EXTENSIONS (`gemini --list-extensions`)", text: store.extensionsOutput)
                DiagnosticBox(title: "PROJECT SESSIONS (`gemini --list-sessions`)", text: store.cliSessionsOutput)
            }
            .padding(26)
            .frame(maxWidth: 880)
            .frame(maxWidth: .infinity)
        }
    }
}

struct DiagnosticBox: View {
    let title: String
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                .foregroundColor(.white.opacity(0.45))
            Text(text.isEmpty ? "Click Refresh to query CLI…" : text)
                .font(.system(size: 11.5, design: .monospaced))
                .foregroundColor(.white.opacity(0.8))
                .textSelection(.enabled)
                .padding(13)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.black.opacity(0.45))
                .clipShape(RoundedRectangle(cornerRadius: 11))
                .overlay(RoundedRectangle(cornerRadius: 11).stroke(Color.white.opacity(0.08), lineWidth: 1))
        }
    }
}

// ============================================================================
// MARK: - Section 4: Auth & CLI Runtime
// ============================================================================

struct AuthSettingsView: View {
    @ObservedObject var store: GeminiCodeStore

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                // Card 1: Google AI Studio API Key (Recommended)
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Google AI Studio API Key (Recommended)")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundColor(.white)
                            Text("Instant, free-tier compatible, and works directly with Gemini CLI without personal OAuth.")
                                .font(.system(size: 12))
                                .foregroundColor(.white.opacity(0.55))
                        }
                        Spacer()
                        Button {
                            if let url = URL(string: "https://aistudio.google.com/apikey") {
                                NSWorkspace.shared.open(url)
                            }
                        } label: {
                            Label("Get Free API Key", systemImage: "arrow.up.right")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(Color.white.opacity(0.10))
                                .clipShape(Capsule())
                                .overlay(Capsule().stroke(KitePalette.hairline, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }

                    HStack(spacing: 10) {
                        SecureField("GEMINI_API_KEY (AIza…)", text: $store.customGeminiApiKey)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(10)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))

                        Button {
                            store.savePrefs()
                            Task { await store.probeCLIVersionAndModels() }
                        } label: {
                            Text("Save & Connect")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(.black)
                                .padding(.horizontal, 16)
                                .padding(.vertical, 10)
                                .background(Color.white)
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(18)
                .background(Color.white.opacity(0.035))
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))

                // Card 2: Enterprise / Google Cloud Project
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Google Cloud / Enterprise Account")
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundColor(.white)
                            Text("Only for Workspace/Enterprise accounts — set your GOOGLE_CLOUD_PROJECT ID before signing in.")
                                .font(.system(size: 12))
                                .foregroundColor(.white.opacity(0.55))
                        }
                        Spacer()
                        Button {
                            store.savePrefs()
                            store.launchInteractiveGoogleLoginInTerminal()
                        } label: {
                            Label("Sign in with Cloud Project", systemImage: "person.badge.key.fill")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(Color.white.opacity(0.14))
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }

                    HStack(spacing: 10) {
                        TextField("GOOGLE_CLOUD_PROJECT ID (optional)", text: $store.googleCloudProjectId)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(10)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))

                        TextField("gemini binary path", text: $store.geminiBinaryPath)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(10)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))
                            .frame(width: 220)

                        Button {
                            store.savePrefs()
                            Task { await store.probeCLIVersionAndModels() }
                        } label: {
                            Text("Save")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 10)
                                .background(Color.white.opacity(0.14))
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(18)
                .background(Color.white.opacity(0.035))
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            }
            .padding(26)
            .frame(maxWidth: 880)
            .frame(maxWidth: .infinity)
        }
    }
}

// ============================================================================
// MARK: - App Entry Point
// ============================================================================

@main
struct GeminiCodeApp: App {
    @StateObject private var store = GeminiCodeStore()

    var body: some Scene {
        WindowGroup("Gemini Code") {
            MainWindowView(store: store)
                .frame(minWidth: 960, minHeight: 640)
        }
        .windowStyle(.hiddenTitleBar)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New Agent Session") { store.createNewThread() }
                    .keyboardShortcut("n", modifiers: [.command])
                Button("Select Workspace Folder…") { store.pickWorkspaceFolder() }
                    .keyboardShortcut("o", modifiers: [.command])
            }
            CommandMenu("Agent") {
                Button("Stop Current Run") { store.stopActiveRun() }
                    .keyboardShortcut(".", modifiers: [.command])
                Button("Toggle Terminal Drawer") { store.showTerminalDrawer.toggle() }
                    .keyboardShortcut("j", modifiers: [.command])
                Button("Inspect Workspace Changes") { store.refreshWorkspaceChanges() }
                    .keyboardShortcut("d", modifiers: [.command, .shift])
                Divider()
                Button("MCP Servers") { store.activeSection = .mcp }
                    .keyboardShortcut("1", modifiers: [.command, .shift])
                Button("Skills & Extensions") { store.activeSection = .skills }
                    .keyboardShortcut("2", modifiers: [.command, .shift])
                Button("Auth & CLI") { store.activeSection = .settings }
                    .keyboardShortcut("3", modifiers: [.command, .shift])
            }
        }
    }
}
