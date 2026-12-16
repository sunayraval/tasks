import Cocoa
import SwiftUI
import UniformTypeIdentifiers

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
        case .plan: return "Plan (Read-Only)"
        case .safeDefault: return "Default"
        case .autoEdit: return "Auto-Edit"
        case .yolo: return "YOLO (Full Agent)"
        }
    }

    var shortLabel: String {
        switch self {
        case .plan: return "Plan"
        case .safeDefault: return "Default"
        case .autoEdit: return "Auto-Edit"
        case .yolo: return "YOLO"
        }
    }

    var badgeColor: Color {
        switch self {
        case .plan: return .cyan
        case .safeDefault: return .gray
        case .autoEdit: return .blue
        case .yolo: return .orange
        }
    }
}

struct ToolCallRecord: Identifiable, Codable, Equatable {
    var id: String
    var name: String
    var parametersJSON: String
    var status: String // "running" | "success" | "error"
    var output: String
    var timestamp: Date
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
    case mcp = "MCP Servers"
    case skills = "Skills & Extensions"
    case terminal = "Terminal & Auth"

    var id: String { rawValue }

    var icon: String {
        switch self {
        case .chat: return "sparkles"
        case .mcp: return "network"
        case .skills: return "puzzlepiece.extension"
        case .terminal: return "terminal"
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

    // Streaming turn state
    @Published var isRunning: Bool = false
    @Published var liveAssistantText: String = ""
    @Published var liveToolCalls: [ToolCallRecord] = []
    @Published var liveStatusLine: String = ""
    @Published var liveStderrWarning: String = ""

    // Settings & Auth
    @Published var geminiBinaryPath: String = "/opt/homebrew/bin/gemini"
    @Published var cliVersion: String = "Checking…"
    @Published var customGeminiApiKey: String = ""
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

    // MCP State
    @Published var mcpServers: [MCPServerItem] = []
    @Published var mcpCliListOutput: String = ""

    // Skills & Extensions State
    @Published var skillsOutput: String = ""
    @Published var extensionsOutput: String = ""
    @Published var cliSessionsOutput: String = ""

    // Built-in Shell / Raw CLI Output
    @Published var terminalLog: String = "Gemini Code Integrated Shell Ready.\nType any `gemini ...` or shell command below.\n"
    @Published var isTerminalBusy: Bool = false

    private var runningProcess: Process? = nil
    private var stdoutRemainder: String = ""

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
        ensureDefaultAuthSettings()
        loadThreads()
        loadMCPSettings()

        if threads.isEmpty {
            createNewThread()
        } else if activeThreadId == nil {
            activeThreadId = threads.first?.id
        }

        Task {
            await probeCLIVersion()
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
        // Include NVM node bin if present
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
        if !trimmedKey.isEmpty {
            env["GEMINI_API_KEY"] = trimmedKey
        } else {
            // Tell headless Gemini CLI (-p) to use the signed-in Google OAuth (GCA) credentials!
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
        if let versions = try? fm.contentsOfDirectory(atPath: nvmDir),
           let latest = versions.sorted().last {
            candidates.insert("\(nvmDir)/\(latest)/bin/gemini", at: 0)
        }
        for path in candidates where fm.isExecutableFile(atPath: path) {
            geminiBinaryPath = path
            return
        }
    }

    func probeCLIVersion() async {
        async let verOut = runQuickCommand([geminiBinaryPath, "--version"], cwd: nil)
        async let modelsOut = runQuickCommand([geminiBinaryPath, "--list-models"], cwd: nil)
        let clean = (await verOut).trimmingCharacters(in: .whitespacesAndNewlines)
        cliVersion = clean.isEmpty ? "Not found" : "v\(clean)"

        let rawModels = await modelsOut
        var parsed: [String] = [""]
        for line in rawModels.components(separatedBy: .newlines) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            // Matches lines like `gemini-3.5-flash (gemini-3.5-flash)`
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
        if let bin = dict["geminiBinaryPath"], !bin.isEmpty,
           FileManager.default.isExecutableFile(atPath: bin) {
            geminiBinaryPath = bin
        }
    }

    func savePrefs() {
        let dict: [String: String] = [
            "geminiApiKey": customGeminiApiKey,
            "geminiBinaryPath": geminiBinaryPath
        ]
        if let data = try? JSONSerialization.data(withJSONObject: dict, options: [.prettyPrinted]) {
            try? data.write(to: prefsFileURL, options: .atomic)
        }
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
        if activeThreadId == id {
            stopActiveRun()
        }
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
                // Changing workspace resets CLI session UUID since Gemini CLI scopes sessions per project directory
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

    // MARK: Streaming Gemini CLI Execution (`--output-format stream-json`)

    func stopActiveRun() {
        if let proc = runningProcess, proc.isRunning {
            proc.interrupt()
            DispatchQueue.global().asyncAfter(deadline: .now() + 0.4) {
                if proc.isRunning { proc.terminate() }
            }
        }
        runningProcess = nil
        if isRunning {
            if !liveAssistantText.isEmpty || !liveToolCalls.isEmpty {
                let partial = ChatMessageRecord(
                    role: "assistant",
                    content: liveAssistantText.isEmpty ? "_Stopped by user._" : liveAssistantText + "\n\n_(Stopped)_",
                    toolCalls: liveToolCalls
                )
                updateActiveThread { t in
                    t.messages.append(partial)
                }
            }
            isRunning = false
            liveAssistantText = ""
            liveToolCalls = []
            liveStatusLine = ""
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
                let cleanTitle = promptText
                    .replacingOccurrences(of: "\n", with: " ")
                    .prefix(46)
                t.title = String(cleanTitle)
            }
            t.messages.append(userMsg)
        }

        isRunning = true
        liveAssistantText = ""
        liveToolCalls = []
        liveStatusLine = "Starting Gemini CLI…"
        liveStderrWarning = ""
        stdoutRemainder = ""

        // Build exact Gemini CLI arguments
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
        // Provide non-TTY closed stdin so CLI never blocks waiting for interactive stdin
        let inPipe = Pipe()
        try? inPipe.fileHandleForWriting.close()
        proc.standardInput = inPipe

        var capturedModel: String? = thread.model.isEmpty ? nil : thread.model
        var capturedStats: TurnStatsRecord? = nil
        var capturedErrorMsg: String? = nil

        outPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            Task { @MainActor [weak self] in
                guard let self = self else { return }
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
            let meaningfulLines = chunk
                .components(separatedBy: .newlines)
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { line in
                    !line.isEmpty &&
                    !line.hasPrefix("YOLO mode is enabled") &&
                    !line.hasPrefix("Loaded cached credentials")
                }
            let filtered = meaningfulLines.joined(separator: "\n")
            guard !filtered.isEmpty else { return }
            Task { @MainActor [weak self] in
                self?.liveStderrWarning = String(filtered.suffix(360))
            }
        }

        proc.terminationHandler = { [weak self] finishedProc in
            outPipe.fileHandleForReading.readabilityHandler = nil
            errPipe.fileHandleForReading.readabilityHandler = nil
            let remainingData = outPipe.fileHandleForReading.readDataToEndOfFile()
            let remainingStr = String(data: remainingData, encoding: .utf8) ?? ""

            Task { @MainActor [weak self] in
                guard let self = self else { return }
                if !remainingStr.isEmpty {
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

                if let errMsg = capturedErrorMsg, !errMsg.isEmpty {
                    isErr = true
                    if finalContent.isEmpty {
                        finalContent = "**CLI Error:** \(errMsg)"
                    } else {
                        finalContent += "\n\n**Error:** \(errMsg)"
                    }
                } else if finishedProc.terminationStatus != 0 && finalContent.isEmpty {
                    isErr = true
                    let stderrFallback = self.liveStderrWarning.isEmpty
                        ? "Gemini CLI exited with code \(finishedProc.terminationStatus). If you haven't authenticated yet, open the **Terminal & Auth** tab to sign in with Google or set a GEMINI_API_KEY."
                        : self.liveStderrWarning
                    finalContent = stderrFallback
                }

                if !finalContent.isEmpty || !self.liveToolCalls.isEmpty {
                    let msg = ChatMessageRecord(
                        role: "assistant",
                        content: finalContent.isEmpty ? "_Completed tool execution._" : finalContent,
                        toolCalls: self.liveToolCalls,
                        stats: capturedStats,
                        modelUsed: capturedModel,
                        isError: isErr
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
                self.runningProcess = nil
            }
        }

        do {
            try proc.run()
            runningProcess = proc
        } catch {
            isRunning = false
            liveStatusLine = ""
            let errRecord = ChatMessageRecord(
                role: "assistant",
                content: "Failed to launch `\(geminiBinaryPath)`: \(error.localizedDescription)",
                isError: true
            )
            updateActiveThread { t in
                t.messages.append(errRecord)
            }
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
                    // Save session_id ONLY if this wasn't already a failed resume; keep synced
                    threads[idx].cliSessionId = sid
                    saveThreads()
                }
                if let m = obj["model"] as? String, !m.isEmpty {
                    onModel(m)
                    liveStatusLine = "Connected · \(m)"
                }

            case "message":
                let role = (obj["role"] as? String) ?? ""
                if role == "assistant", let content = obj["content"] as? String {
                    let isDelta = (obj["delta"] as? Bool) ?? true
                    if isDelta {
                        liveAssistantText += content
                    } else {
                        liveAssistantText = content
                    }
                    liveStatusLine = "Streaming response…"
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
                liveStatusLine = "Thinking…"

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
                    // If resume session failed because session expired, clear cliSessionId so retry works cleanly
                    if msg.lowercased().contains("session"),
                       let idx = threads.firstIndex(where: { $0.id == threadId }) {
                        threads[idx].cliSessionId = nil
                        saveThreads()
                    }
                }
                if let statsObj = obj["stats"] as? [String: Any] {
                    let st = TurnStatsRecord(
                        totalTokens: (statsObj["total_tokens"] as? Int) ?? 0,
                        inputTokens: (statsObj["input_tokens"] as? Int) ?? 0,
                        outputTokens: (statsObj["output_tokens"] as? Int) ?? 0,
                        cachedTokens: (statsObj["cached"] as? Int) ?? 0,
                        durationMs: (statsObj["duration_ms"] as? Int) ?? 0,
                        toolCalls: (statsObj["tool_calls"] as? Int) ?? liveToolCalls.count
                    )
                    onStats(st)
                }

            default:
                break
            }
        }
    }

    // MARK: MCP Servers (`~/.gemini/settings.json` + `gemini mcp`)

    func loadMCPSettings() {
        var items: [MCPServerItem] = []
        if let data = try? Data(contentsOf: geminiSettingsURL),
           let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let servers = root["mcpServers"] as? [String: [String: Any]] {
            for (name, cfg) in servers.sorted(by: { $0.key < $1.key }) {
                if let httpUrl = (cfg["httpUrl"] as? String) ?? (cfg["url"] as? String) {
                    items.append(MCPServerItem(
                        name: name,
                        transportSummary: "StreamableHTTP",
                        detail: httpUrl
                    ))
                } else if let cmd = cfg["command"] as? String {
                    let args = (cfg["args"] as? [String])?.joined(separator: " ") ?? ""
                    items.append(MCPServerItem(
                        name: name,
                        transportSummary: "stdio",
                        detail: "\(cmd) \(args)".trimmingCharacters(in: .whitespaces)
                    ))
                } else {
                    items.append(MCPServerItem(
                        name: name,
                        transportSummary: "custom",
                        detail: "Configured in ~/.gemini/settings.json"
                    ))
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
        var entry: [String: Any] = [
            "httpUrl": cleanUrl
        ]
        let trimmedToken = bearerToken.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedToken.isEmpty {
            let authVal = trimmedToken.lowercased().hasPrefix("bearer ")
                ? trimmedToken
                : "Bearer \(trimmedToken)"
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

        let parsedArgs = argsText
            .split(whereSeparator: { $0.isWhitespace })
            .map(String.init)

        var root = readGeminiSettingsRoot()
        var servers = (root["mcpServers"] as? [String: Any]) ?? [:]
        servers[cleanName] = [
            "command": cleanCmd,
            "args": parsedArgs
        ]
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

    func ensureDefaultAuthSettings() {
        var root = readGeminiSettingsRoot()
        var security = (root["security"] as? [String: Any]) ?? [:]
        var auth = (security["auth"] as? [String: Any]) ?? [:]
        if (auth["selectedType"] as? String)?.isEmpty ?? true {
            auth["selectedType"] = "oauth-personal"
            security["auth"] = auth
            root["security"] = security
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

    // MARK: Skills, Extensions & Sessions Subcommands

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

    // MARK: Integrated Shell & Interactive Google OAuth Launcher

    func launchInteractiveGoogleLoginInTerminal() {
        let script = """
        tell application "Terminal"
            activate
            do script "export PATH=/opt/homebrew/bin:/usr/local/bin:$PATH; \(geminiBinaryPath)"
        end tell
        """
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
        proc.arguments = ["-e", script]
        try? proc.run()
    }

    func runShellCommandInTab(_ commandLine: String) {
        let cmd = commandLine.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cmd.isEmpty, !isTerminalBusy else { return }
        isTerminalBusy = true
        let cwd = activeThread?.workspacePath ?? FileManager.default.homeDirectoryForCurrentUser.path
        terminalLog += "\n$ \(cmd)\n"

        Task {
            let out = await runQuickCommand(["/bin/zsh", "-c", cmd], cwd: cwd)
            terminalLog += out.isEmpty ? "(completed with no output)\n" : "\(out)\n"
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
// MARK: - Rich Markdown + Code Block Renderer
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
                                .font(.system(size: 11, weight: .semibold, design: .monospaced))
                                .foregroundColor(.white.opacity(0.55))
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
                                .foregroundColor(.cyan.opacity(0.85))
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
                        .padding(.vertical, 7)
                        .background(Color.white.opacity(0.05))

                        ScrollView(.horizontal, showsIndicators: false) {
                            Text(code)
                                .font(.system(size: 12.5, design: .monospaced))
                                .foregroundColor(Color(white: 0.93))
                                .textSelection(.enabled)
                                .padding(12)
                        }
                    }
                    .background(Color.black.opacity(0.55))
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
                            .foregroundColor(.white.opacity(0.55))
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
// MARK: - Tool Call Disclosure Card
// ============================================================================

struct ToolCallCardView: View {
    let tool: ToolCallRecord
    @State private var expanded: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.easeInOut(duration: 0.15)) {
                    expanded.toggle()
                }
            } label: {
                HStack(spacing: 8) {
                    if tool.status == "running" {
                        ProgressView()
                            .controlSize(.mini)
                            .scaleEffect(0.8)
                    } else if tool.status == "error" {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundColor(.red)
                            .font(.system(size: 12))
                    } else {
                        Image(systemName: "checkmark.circle.fill")
                            .foregroundColor(.green)
                            .font(.system(size: 12))
                    }

                    Text(tool.name)
                        .font(.system(size: 12, weight: .medium, design: .monospaced))
                        .foregroundColor(.white.opacity(0.9))

                    Spacer()

                    Text(tool.status == "running" ? "running" : tool.status)
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundColor(.white.opacity(0.45))

                    Image(systemName: expanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10))
                        .foregroundColor(.white.opacity(0.4))
                }
                .padding(.horizontal, 11)
                .padding(.vertical, 7)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if expanded {
                Divider().background(Color.white.opacity(0.08))
                VStack(alignment: .leading, spacing: 6) {
                    Text("ARGUMENTS")
                        .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                        .foregroundColor(.white.opacity(0.4))
                    Text(tool.parametersJSON)
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundColor(.white.opacity(0.75))
                        .textSelection(.enabled)
                        .lineLimit(10)

                    if !tool.output.isEmpty {
                        Text("OUTPUT")
                            .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                            .foregroundColor(.white.opacity(0.4))
                            .padding(.top, 2)
                        ScrollView {
                            Text(tool.output.prefix(3000))
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundColor(tool.status == "error" ? .red.opacity(0.9) : .green.opacity(0.85))
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .textSelection(.enabled)
                        }
                        .frame(maxHeight: 160)
                    }
                }
                .padding(11)
                .background(Color.black.opacity(0.35))
            }
        }
        .background(Color.white.opacity(0.035))
        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(Color.white.opacity(0.09), lineWidth: 1)
        )
    }
}

// ============================================================================
// MARK: - Main Window Views
// ============================================================================

struct MainWindowView: View {
    @ObservedObject var store: GeminiCodeStore
    @State private var searchQuery: String = ""
    @State private var renamingThreadId: UUID? = nil
    @State private var renameText: String = ""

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
        NavigationSplitView {
            // LEFT SIDEBAR
            VStack(spacing: 0) {
                // Brand + New Session
                VStack(spacing: 10) {
                    HStack(spacing: 8) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(
                                    LinearGradient(
                                        colors: [Color(red: 0.30, green: 0.52, blue: 0.98), Color(red: 0.62, green: 0.38, blue: 0.98)],
                                        startPoint: .topLeading,
                                        endPoint: .bottomTrailing
                                    )
                                )
                                .frame(width: 26, height: 26)
                            Image(systemName: "sparkles")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundColor(.white)
                        }
                        VStack(alignment: .leading, spacing: 1) {
                            Text("Gemini Code")
                                .font(.system(size: 13.5, weight: .semibold))
                                .foregroundColor(.white)
                            Text("CLI \(store.cliVersion)")
                                .font(.system(size: 10, design: .monospaced))
                                .foregroundColor(.white.opacity(0.45))
                        }
                        Spacer()
                        Button {
                            store.createNewThread()
                        } label: {
                            Image(systemName: "square.and.pencil")
                                .font(.system(size: 13.5, weight: .medium))
                                .foregroundColor(.white.opacity(0.85))
                                .padding(6)
                                .background(Color.white.opacity(0.08))
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .help("New Agent Session (⌘N)")
                    }

                    // Mode Switcher (Agent / MCP / Skills / Terminal)
                    VStack(spacing: 3) {
                        ForEach(WorkspaceSection.allCases) { sec in
                            let active = store.activeSection == sec
                            Button {
                                store.activeSection = sec
                                if sec == .mcp {
                                    store.loadMCPSettings()
                                    Task { await store.refreshMCPStatusFromCLI() }
                                } else if sec == .skills {
                                    Task { await store.refreshSkillsAndExtensions() }
                                }
                            } label: {
                                HStack(spacing: 9) {
                                    Image(systemName: sec.icon)
                                        .font(.system(size: 12.5))
                                        .frame(width: 16)
                                        .foregroundColor(active ? .white : .white.opacity(0.5))
                                    Text(sec.rawValue)
                                        .font(.system(size: 12.5, weight: active ? .semibold : .regular))
                                        .foregroundColor(active ? .white : .white.opacity(0.68))
                                    Spacer()
                                    if sec == .mcp && !store.mcpServers.isEmpty {
                                        Text("\(store.mcpServers.count)")
                                            .font(.system(size: 10, design: .monospaced))
                                            .foregroundColor(.white.opacity(0.6))
                                            .padding(.horizontal, 6)
                                            .padding(.vertical, 1)
                                            .background(Color.white.opacity(0.09))
                                            .clipShape(Capsule())
                                    }
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(active ? Color.white.opacity(0.11) : Color.clear)
                                .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(12)

                Divider().background(Color.white.opacity(0.08))

                // Sessions Search + List
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        Image(systemName: "magnifyingglass")
                            .font(.system(size: 11))
                            .foregroundColor(.white.opacity(0.35))
                        TextField("Search sessions…", text: $searchQuery)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12))
                            .foregroundColor(.white)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 6)
                    .background(Color.white.opacity(0.05))
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .padding(.horizontal, 12)
                    .padding(.top, 10)

                    Text("SESSIONS")
                        .font(.system(size: 10, weight: .semibold, design: .monospaced))
                        .foregroundColor(.white.opacity(0.35))
                        .padding(.horizontal, 16)
                        .padding(.top, 4)

                    ScrollView {
                        LazyVStack(spacing: 3) {
                            ForEach(filteredThreads) { t in
                                let isSelected = store.activeThread?.id == t.id && store.activeSection == .chat
                                HStack(spacing: 6) {
                                    if renamingThreadId == t.id {
                                        TextField("Title", text: $renameText, onCommit: {
                                            store.renameThread(t.id, newTitle: renameText)
                                            renamingThreadId = nil
                                        })
                                        .textFieldStyle(.plain)
                                        .font(.system(size: 12))
                                        .foregroundColor(.white)
                                    } else {
                                        Button {
                                            store.activeThreadId = t.id
                                            store.activeSection = .chat
                                        } label: {
                                            VStack(alignment: .leading, spacing: 2) {
                                                HStack(spacing: 4) {
                                                    if t.pinned {
                                                        Image(systemName: "pin.fill")
                                                            .font(.system(size: 9))
                                                            .foregroundColor(.cyan)
                                                    }
                                                    Text(t.title)
                                                        .font(.system(size: 12.5, weight: isSelected ? .semibold : .regular))
                                                        .foregroundColor(isSelected ? .white : .white.opacity(0.75))
                                                        .lineLimit(1)
                                                }
                                                Text((t.workspacePath as NSString).abbreviatingWithTildeInPath)
                                                    .font(.system(size: 10, design: .monospaced))
                                                    .foregroundColor(.white.opacity(0.35))
                                                    .lineLimit(1)
                                            }
                                            .frame(maxWidth: .infinity, alignment: .leading)
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 7)
                                .background(isSelected ? Color.white.opacity(0.11) : Color.clear)
                                .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                                .contextMenu {
                                    Button(t.pinned ? "Unpin" : "Pin") {
                                        store.togglePinThread(t.id)
                                    }
                                    Button("Rename") {
                                        renameText = t.title
                                        renamingThreadId = t.id
                                    }
                                    Divider()
                                    Button("Delete", role: .destructive) {
                                        store.deleteThread(t.id)
                                    }
                                }
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.bottom, 12)
                    }
                }
            }
            .frame(minWidth: 235, idealWidth: 255)
            .background(Color(red: 0.05, green: 0.06, blue: 0.08))
        } detail: {
            // RIGHT MAIN STAGE
            ZStack {
                Color(red: 0.035, green: 0.04, blue: 0.055)
                    .ignoresSafeArea()

                switch store.activeSection {
                case .chat:
                    AgentChatStageView(store: store)
                case .mcp:
                    MCPManagerView(store: store)
                case .skills:
                    SkillsExtensionsView(store: store)
                case .terminal:
                    TerminalAuthView(store: store)
                }
            }
        }
        .preferredColorScheme(.dark)
    }
}

// ============================================================================
// MARK: - Section 1: Agent Chat Stage
// ============================================================================

struct AgentChatStageView: View {
    @ObservedObject var store: GeminiCodeStore
    @State private var draft: String = ""
    @State private var attachedFiles: [String] = []
    @State private var showSlashMenu: Bool = false

    private let slashCommands: [(cmd: String, desc: String)] = [
        ("/init", "Analyze workspace and generate a GEMINI.md guide"),
        ("/memory show", "Inspect loaded GEMINI.md instructional memory"),
        ("/compress", "Compress conversation context to save tokens"),
        ("/tools", "List active tools available in this session"),
        ("/mcp", "Inspect connected MCP servers and tools")
    ]

    var body: some View {
        VStack(spacing: 0) {
            // Top CLI Controls Bar
            if let thread = store.activeThread {
                HStack(spacing: 10) {
                    // Workspace Folder Pill
                    Button {
                        store.pickWorkspaceFolder()
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: "folder.fill")
                                .font(.system(size: 11))
                                .foregroundColor(.cyan)
                            Text((thread.workspacePath as NSString).abbreviatingWithTildeInPath)
                                .font(.system(size: 11.5, weight: .medium, design: .monospaced))
                                .lineLimit(1)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Color.white.opacity(0.06))
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .help("Change working directory (⌘O)")

                    // Extra context folders (+dir)
                    Button {
                        store.addIncludeDirectory()
                    } label: {
                        HStack(spacing: 3) {
                            Image(systemName: "plus.rectangle.on.folder")
                                .font(.system(size: 11))
                            if !thread.includeDirectories.isEmpty {
                                Text("+\(thread.includeDirectories.count)")
                                    .font(.system(size: 10.5, design: .monospaced))
                            }
                        }
                        .foregroundColor(.white.opacity(0.65))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 5)
                        .background(Color.white.opacity(0.05))
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .help("Add --include-directories multi-folder context")

                    Spacer()

                    // Model Picker (-m)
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
                        HStack(spacing: 4) {
                            Image(systemName: "cpu")
                                .font(.system(size: 11))
                            Text(thread.model.isEmpty ? "Auto Model" : thread.model)
                                .font(.system(size: 11.5, weight: .medium))
                            Image(systemName: "chevron.down")
                                .font(.system(size: 9))
                        }
                        .foregroundColor(.white.opacity(0.8))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Color.white.opacity(0.06))
                        .clipShape(Capsule())
                    }
                    .menuStyle(.borderlessButton)
                    .fixedSize()

                    // Approval Mode Picker (--approval-mode)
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
                            Circle()
                                .fill(thread.approvalMode.badgeColor)
                                .frame(width: 6, height: 6)
                            Text(thread.approvalMode.shortLabel)
                                .font(.system(size: 11.5, weight: .semibold))
                            Image(systemName: "chevron.down")
                                .font(.system(size: 9))
                        }
                        .foregroundColor(.white)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Color.white.opacity(0.08))
                        .clipShape(Capsule())
                    }
                    .menuStyle(.borderlessButton)
                    .fixedSize()
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 10)
                .background(Color.white.opacity(0.02))

                Divider().background(Color.white.opacity(0.07))
            }

            // Conversation Scroll Area
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        if let thread = store.activeThread {
                            if thread.messages.isEmpty && !store.isRunning {
                                EmptyAgentHeroView(
                                    workspacePath: thread.workspacePath,
                                    mcpCount: store.mcpServers.count,
                                    onQuickPrompt: { p in
                                        store.sendPrompt(p)
                                    },
                                    onOpenMCP: {
                                        store.activeSection = .mcp
                                    }
                                )
                                .padding(.top, 44)
                            } else {
                                ForEach(thread.messages) { msg in
                                    MessageRowView(
                                        msg: msg,
                                        onRunInTerminal: { cmd in
                                            store.activeSection = .terminal
                                            store.runShellCommandInTab(cmd)
                                        }
                                    )
                                }
                            }
                        }

                        // Live Streaming Turn
                        if store.isRunning {
                            VStack(alignment: .leading, spacing: 10) {
                                HStack(spacing: 8) {
                                    ProgressView()
                                        .controlSize(.small)
                                    Text(store.liveStatusLine.isEmpty ? "Working…" : store.liveStatusLine)
                                        .font(.system(size: 11.5, design: .monospaced))
                                        .foregroundColor(.cyan.opacity(0.9))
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
                            .padding(14)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.white.opacity(0.025))
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                        }

                        Color.clear
                            .frame(height: 1)
                            .id("BOTTOM_ANCHOR")
                    }
                    .padding(.horizontal, 24)
                    .padding(.vertical, 18)
                    .frame(maxWidth: 880)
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

            // Bottom Composer
            VStack(spacing: 8) {
                if showSlashMenu {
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
                                        .lineLimit(1)
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(Color.white.opacity(0.06))
                                .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                            }
                            .buttonStyle(.plain)
                        }
                        Spacer()
                    }
                }

                if !attachedFiles.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(attachedFiles, id: \.self) { path in
                                HStack(spacing: 5) {
                                    Image(systemName: "doc.fill")
                                        .font(.system(size: 10))
                                        .foregroundColor(.cyan)
                                    Text((path as NSString).lastPathComponent)
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundColor(.white.opacity(0.85))
                                    Button {
                                        attachedFiles.removeAll(where: { $0 == path })
                                    } label: {
                                        Image(systemName: "xmark")
                                            .font(.system(size: 9, weight: .bold))
                                            .foregroundColor(.white.opacity(0.5))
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

                HStack(alignment: .bottom, spacing: 10) {
                    // Attach @file / @folder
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
                            .font(.system(size: 14, weight: .medium))
                            .foregroundColor(.white.opacity(0.6))
                            .frame(width: 30, height: 30)
                            .background(Color.white.opacity(0.06))
                            .clipShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .help("Attach files or folders via Gemini CLI @path syntax")

                    // Slash commands toggle
                    Button {
                        showSlashMenu.toggle()
                    } label: {
                        Text("/")
                            .font(.system(size: 13, weight: .bold, design: .monospaced))
                            .foregroundColor(showSlashMenu ? .black : .white.opacity(0.65))
                            .frame(width: 30, height: 30)
                            .background(showSlashMenu ? Color.white : Color.white.opacity(0.06))
                            .clipShape(Circle())
                    }
                    .buttonStyle(.plain)
                    .help("CLI Slash Commands")

                    TextField("Ask Gemini Code anything — edit files, run commands, or query Kite MCP…", text: $draft, axis: .vertical)
                        .textFieldStyle(.plain)
                        .font(.system(size: 13.5))
                        .foregroundColor(.white)
                        .lineLimit(1...7)
                        .padding(.vertical, 6)
                        .onSubmit {
                            if !NSEvent.modifierFlags.contains(.shift) {
                                submitPrompt()
                            }
                        }

                    if store.isRunning {
                        Button {
                            store.stopActiveRun()
                        } label: {
                            Image(systemName: "stop.fill")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundColor(.black)
                                .frame(width: 32, height: 32)
                                .background(Color.white)
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .help("Stop running CLI turn (⌘.)")
                    } else {
                        Button {
                            submitPrompt()
                        } label: {
                            Image(systemName: "arrow.up")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundColor(.black)
                                .frame(width: 32, height: 32)
                                .background(
                                    (draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && attachedFiles.isEmpty)
                                        ? Color.white.opacity(0.25)
                                        : Color.white
                                )
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && attachedFiles.isEmpty)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(Color(red: 0.08, green: 0.09, blue: 0.12))
                .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .stroke(Color.white.opacity(0.12), lineWidth: 1)
                )
            }
            .padding(.horizontal, 24)
            .padding(.bottom, 16)
            .padding(.top, 6)
            .frame(maxWidth: 880)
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
    let workspacePath: String
    let mcpCount: Int
    let onQuickPrompt: (String) -> Void
    let onOpenMCP: () -> Void

    private let starters: [(title: String, prompt: String, icon: String)] = [
        ("Pull my Kite Overview", "Use my Kite MCP server to get my full Kite overview, open tasks, and today's schedule.", "sparkles"),
        ("Explore this codebase", "Map out the architecture and key files in this workspace directory.", "folder.badge.gearshape"),
        ("Run & verify build", "Check git status and run a quick build or type-check in this project.", "terminal"),
        (" Essay & Brag Sheet context", "Pull my ProWrite writings and Personal Brag Sheet from Kite MCP and help me brainstorm.", "doc.text.magnifyingglass")
    ]

    var body: some View {
        VStack(spacing: 22) {
            VStack(spacing: 8) {
                ZStack {
                    Circle()
                        .fill(Color.white.opacity(0.06))
                        .frame(width: 52, height: 52)
                    Image(systemName: "sparkles")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundColor(.white)
                }
                Text("Gemini Code")
                    .font(.system(size: 24, weight: .semibold))
                    .foregroundColor(.white)
                Text("Full native macOS studio for Gemini CLI — shell tools, file edits, multi-dir context, and MCP servers.")
                    .font(.system(size: 13))
                    .foregroundColor(.white.opacity(0.5))
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: 480)

                Button(action: onOpenMCP) {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(mcpCount > 0 ? Color.green : Color.orange)
                            .frame(width: 6, height: 6)
                        Text(mcpCount > 0 ? "\(mcpCount) MCP Server\(mcpCount == 1 ? "" : "s") Connected" : "Connect your Kite MCP Key →")
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundColor(.white.opacity(0.8))
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(Color.white.opacity(0.06))
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
            }

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                ForEach(starters, id: \.title) { item in
                    Button {
                        onQuickPrompt(item.prompt)
                    } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack(spacing: 6) {
                                Image(systemName: item.icon)
                                    .font(.system(size: 12))
                                    .foregroundColor(.cyan)
                                Text(item.title)
                                    .font(.system(size: 12.5, weight: .semibold))
                                    .foregroundColor(.white)
                            }
                            Text(item.prompt)
                                .font(.system(size: 11.5))
                                .foregroundColor(.white.opacity(0.45))
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                        }
                        .padding(13)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.white.opacity(0.035))
                        .clipShape(RoundedRectangle(cornerRadius: 13, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 13, style: .continuous)
                                .stroke(Color.white.opacity(0.08), lineWidth: 1)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
            .frame(maxWidth: 640)
        }
        .frame(maxWidth: .infinity)
    }
}

struct MessageRowView: View {
    let msg: ChatMessageRecord
    var onRunInTerminal: ((String) -> Void)? = nil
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
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(msg.isError ? Color.red.opacity(0.08) : Color.white.opacity(0.025))
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(msg.isError ? Color.red.opacity(0.28) : Color.white.opacity(0.06), lineWidth: 1)
            )
        }
    }
}

// ============================================================================
// MARK: - Section 2: Visual MCP Servers Manager (1-Click Kite MCP!)
// ============================================================================

struct MCPManagerView: View {
    @ObservedObject var store: GeminiCodeStore
    @State private var kiteUrl: String = "https://tasks-sunayraval.vercel.app/api/mcp"
    @State private var kiteKey: String = ""

    @State private var customMode: String = "http" // "http" | "stdio"
    @State private var customName: String = ""
    @State private var customUrlOrCmd: String = ""
    @State private var customAuthOrArgs: String = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("MCP Servers")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundColor(.white)
                        Text("Directly manages `~/.gemini/settings.json` so every chat in Gemini Code & Gemini CLI has live tools.")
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

                // 1-CLICK KITE MCP CONNECTOR CARD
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

                    Text("Paste your Kite `/api/mcp` URL and the `kt_mcp_...` key from Kite Settings → Sync & Alerts to pull all your tasks, schedule, Flo courses, and ProWrite essays/brag sheet.")
                        .font(.system(size: 12))
                        .foregroundColor(.white.opacity(0.55))

                    HStack(spacing: 10) {
                        TextField("https://your-kite-domain/api/mcp", text: $kiteUrl)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(9)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))

                        SecureField("kt_mcp_...", text: $kiteKey)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(9)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))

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
                                .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                        }
                        .buttonStyle(.plain)
                        .disabled(kiteUrl.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
                .padding(16)
                .background(Color.cyan.opacity(0.06))
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .stroke(Color.cyan.opacity(0.25), lineWidth: 1)
                )

                // CONFIGURED SERVERS LIST
                VStack(alignment: .leading, spacing: 10) {
                    Text("CONFIGURED SERVERS (\(store.mcpServers.count))")
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .foregroundColor(.white.opacity(0.4))

                    if store.mcpServers.isEmpty {
                        Text("No MCP servers configured yet.")
                            .font(.system(size: 12.5))
                            .foregroundColor(.white.opacity(0.45))
                            .padding(.vertical, 8)
                    } else {
                        ForEach(store.mcpServers) { item in
                            HStack {
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack(spacing: 8) {
                                        Text(item.name)
                                            .font(.system(size: 13.5, weight: .semibold))
                                            .foregroundColor(.white)
                                        Text(item.transportSummary)
                                            .font(.system(size: 10, design: .monospaced))
                                            .foregroundColor(.cyan)
                                            .padding(.horizontal, 7)
                                            .padding(.vertical, 2)
                                            .background(Color.cyan.opacity(0.14))
                                            .clipShape(Capsule())
                                    }
                                    Text(item.detail)
                                        .font(.system(size: 11.5, design: .monospaced))
                                        .foregroundColor(.white.opacity(0.5))
                                }
                                Spacer()
                                Button(role: .destructive) {
                                    store.removeMCPServer(name: item.name)
                                } label: {
                                    Image(systemName: "trash")
                                        .foregroundColor(.red.opacity(0.8))
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(13)
                            .background(Color.white.opacity(0.04))
                            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        }
                    }
                }

                // ADD ANY CUSTOM MCP SERVER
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
                        TextField("Server name (e.g. github)", text: $customName)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, design: .monospaced))
                            .padding(9)
                            .background(Color.black.opacity(0.45))
                            .clipShape(RoundedRectangle(cornerRadius: 9))
                            .frame(width: 170)

                        TextField(
                            customMode == "http" ? "https://server.com/mcp" : "Command (e.g. npx)",
                            text: $customUrlOrCmd
                        )
                        .textFieldStyle(.plain)
                        .font(.system(size: 12, design: .monospaced))
                        .padding(9)
                        .background(Color.black.opacity(0.45))
                        .clipShape(RoundedRectangle(cornerRadius: 9))

                        TextField(
                            customMode == "http" ? "Optional Bearer token" : "Args (e.g. -y @modelcontextprotocol/server-filesystem ~)",
                            text: $customAuthOrArgs
                        )
                        .textFieldStyle(.plain)
                        .font(.system(size: 12, design: .monospaced))
                        .padding(9)
                        .background(Color.black.opacity(0.45))
                        .clipShape(RoundedRectangle(cornerRadius: 9))

                        Button {
                            if customMode == "http" {
                                store.upsertHTTPMCPServer(
                                    name: customName,
                                    url: customUrlOrCmd,
                                    bearerToken: customAuthOrArgs
                                )
                            } else {
                                store.upsertStdioMCPServer(
                                    name: customName,
                                    command: customUrlOrCmd,
                                    argsText: customAuthOrArgs
                                )
                            }
                            customName = ""
                            customUrlOrCmd = ""
                            customAuthOrArgs = ""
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
                .padding(15)
                .background(Color.white.opacity(0.03))
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))

                if !store.mcpCliListOutput.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("LIVE `gemini mcp list` DIAGNOSTICS")
                            .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                            .foregroundColor(.white.opacity(0.4))
                        Text(store.mcpCliListOutput)
                            .font(.system(size: 11.5, design: .monospaced))
                            .foregroundColor(.white.opacity(0.75))
                            .textSelection(.enabled)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.black.opacity(0.5))
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                }
            }
            .padding(26)
            .frame(maxWidth: 880)
            .frame(maxWidth: .infinity)
        }
    }
}

// ============================================================================
// MARK: - Section 3: Skills, Extensions & Native CLI Sessions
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
                        Text("Install agent skills (`gemini skills`), inspect extensions, and view native project sessions.")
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
                .overlay(
                    RoundedRectangle(cornerRadius: 11)
                        .stroke(Color.white.opacity(0.08), lineWidth: 1)
                )
        }
    }
}

// ============================================================================
// MARK: - Section 4: Integrated Terminal & Google Auth / API Key Setup
// ============================================================================

struct TerminalAuthView: View {
    @ObservedObject var store: GeminiCodeStore
    @State private var shellInput: String = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            // Auth & Binary Card
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Authentication & CLI Runtime")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundColor(.white)
                        Text("Sign in once with your Google account (free Gemini CLI OAuth) OR provide a GEMINI_API_KEY.")
                            .font(.system(size: 12))
                            .foregroundColor(.white.opacity(0.5))
                    }
                    Spacer()
                    Button {
                        store.launchInteractiveGoogleLoginInTerminal()
                    } label: {
                        Label("Sign in with Google (Interactive CLI)", systemImage: "person.badge.key.fill")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(.black)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(Color.white)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }

                HStack(spacing: 10) {
                    SecureField("Optional GEMINI_API_KEY override (AIza…)", text: $store.customGeminiApiKey)
                        .textFieldStyle(.plain)
                        .font(.system(size: 12, design: .monospaced))
                        .padding(9)
                        .background(Color.black.opacity(0.45))
                        .clipShape(RoundedRectangle(cornerRadius: 9))

                    TextField("gemini binary path", text: $store.geminiBinaryPath)
                        .textFieldStyle(.plain)
                        .font(.system(size: 12, design: .monospaced))
                        .padding(9)
                        .background(Color.black.opacity(0.45))
                        .clipShape(RoundedRectangle(cornerRadius: 9))
                        .frame(width: 240)

                    Button {
                        store.savePrefs()
                        Task { await store.probeCLIVersion() }
                    } label: {
                        Text("Save")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 9)
                            .background(Color.white.opacity(0.12))
                            .clipShape(RoundedRectangle(cornerRadius: 9))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(16)
            .background(Color.white.opacity(0.035))
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))

            // Direct Shell Console
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("INTEGRATED ZSH & GEMINI CONSOLE")
                        .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                        .foregroundColor(.white.opacity(0.45))
                    Spacer()
                    Button("Clear") {
                        store.terminalLog = ""
                    }
                    .buttonStyle(.plain)
                    .font(.system(size: 11))
                    .foregroundColor(.white.opacity(0.5))
                }

                ScrollView {
                    Text(store.terminalLog)
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundColor(.green.opacity(0.88))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                        .padding(12)
                }
                .background(Color.black.opacity(0.65))
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(Color.white.opacity(0.09), lineWidth: 1)
                )

                HStack(spacing: 8) {
                    Text("$")
                        .font(.system(size: 13, weight: .bold, design: .monospaced))
                        .foregroundColor(.cyan)
                    TextField("Run any shell or `gemini ...` command…", text: $shellInput)
                        .textFieldStyle(.plain)
                        .font(.system(size: 12.5, design: .monospaced))
                        .foregroundColor(.white)
                        .onSubmit {
                            let cmd = shellInput
                            shellInput = ""
                            store.runShellCommandInTab(cmd)
                        }
                    if store.isTerminalBusy {
                        ProgressView().controlSize(.small)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(Color.black.opacity(0.5))
                .clipShape(RoundedRectangle(cornerRadius: 10))
            }
        }
        .padding(24)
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
                .frame(minWidth: 940, minHeight: 620)
        }
        .windowStyle(.titleBar)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New Agent Session") {
                    store.createNewThread()
                }
                .keyboardShortcut("n", modifiers: [.command])

                Button("Select Workspace Folder…") {
                    store.pickWorkspaceFolder()
                }
                .keyboardShortcut("o", modifiers: [.command])
            }
            CommandMenu("Agent") {
                Button("Stop Current Run") {
                    store.stopActiveRun()
                }
                .keyboardShortcut(".", modifiers: [.command])

                Divider()

                Button("Open MCP Servers") {
                    store.activeSection = .mcp
                }
                .keyboardShortcut("1", modifiers: [.command, .shift])

                Button("Open Skills & Extensions") {
                    store.activeSection = .skills
                }
                .keyboardShortcut("2", modifiers: [.command, .shift])

                Button("Open Terminal & Auth") {
                    store.activeSection = .terminal
                }
                .keyboardShortcut("3", modifiers: [.command, .shift])
            }
        }
    }
}
