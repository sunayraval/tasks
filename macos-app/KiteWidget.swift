import Cocoa
import WebKit

final class HUDPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

final class DraggableWebView: WKWebView {
    private var isDraggingWindow = false
    private var dragStartMouse: NSPoint = .zero
    private var dragStartOrigin: NSPoint = .zero

    override func mouseDown(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
        // Top 46pt header bar (excluding the right-side 96pt action buttons) OR Option-click anywhere
        let inHeaderDragZone = pt.y >= bounds.height - 46 && pt.x <= bounds.width - 96
        let optionHeld = event.modifierFlags.contains(.option)

        if inHeaderDragZone || optionHeld {
            isDraggingWindow = true
            dragStartMouse = NSEvent.mouseLocation
            dragStartOrigin = window?.frame.origin ?? .zero
            return
        }
        isDraggingWindow = false
        super.mouseDown(with: event)
    }

    override func mouseDragged(with event: NSEvent) {
        if isDraggingWindow, let win = window {
            let cur = NSEvent.mouseLocation
            let dx = cur.x - dragStartMouse.x
            let dy = cur.y - dragStartMouse.y
            win.setFrameOrigin(NSPoint(x: round(dragStartOrigin.x + dx), y: round(dragStartOrigin.y + dy)))
            return
        }
        super.mouseDragged(with: event)
    }

    override func mouseUp(with event: NSEvent) {
        if isDraggingWindow {
            isDraggingWindow = false
            return
        }
        super.mouseUp(with: event)
    }
}

@MainActor
final class KiteAppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler {
    private var statusItem: NSStatusItem!
    private var panel: HUDPanel!
    private var glassView: NSVisualEffectView!
    private var webView: DraggableWebView!
    private var statusMenu: NSMenu!
    private var desktopModeItem: NSMenuItem!
    private var floatingModeItem: NSMenuItem!

    private var kiteOrigin: String = "https://kite.sunayraval.com"
    private var kiteToken: String = ""
    private var isFloatingMode: Bool = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        loadConfig()
        setupStatusBar()
        setupPanel()
        setupSleepObservers()
    }

    private func loadConfig() {
        let defaults = UserDefaults.standard
        if let savedOrigin = defaults.string(forKey: "kiteOrigin"), !savedOrigin.isEmpty {
            kiteOrigin = savedOrigin
        }
        if let savedToken = defaults.string(forKey: "kiteToken") {
            kiteToken = savedToken
        }
        isFloatingMode = defaults.bool(forKey: "kiteFloatingMode")

        // Allow CLI arguments or config.json inside bundle Resources to override
        if let resPath = Bundle.main.resourcePath {
            let cfgPath = (resPath as NSString).appendingPathComponent("config.json")
            if let data = try? Data(contentsOf: URL(fileURLWithPath: cfgPath)),
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: String] {
                if let url = json["origin"], !url.isEmpty {
                    kiteOrigin = url
                    defaults.set(url, forKey: "kiteOrigin")
                }
                if let tok = json["token"], !tok.isEmpty {
                    kiteToken = tok
                    defaults.set(tok, forKey: "kiteToken")
                }
            }
        }
    }

    private func widgetURL() -> URL {
        let base = kiteOrigin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        var urlStr = "\(base)/widget?transparent=1"
        if !kiteToken.isEmpty {
            let encoded = kiteToken.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? kiteToken
            urlStr += "&token=\(encoded)"
        }
        return URL(string: urlStr) ?? URL(string: "https://kite.sunayraval.com/widget?transparent=1")!
    }

    private func makeKiteMenuBarIcon() -> NSImage {
        let size = NSSize(width: 16, height: 16)
        let img = NSImage(size: size, flipped: false) { _ in
            NSColor.labelColor.setStroke()
            NSColor.labelColor.withAlphaComponent(0.22).setFill()

            // Crisp diamond kite body
            let body = NSBezierPath()
            body.move(to: NSPoint(x: 9.5, y: 15.0))   // top tip
            body.line(to: NSPoint(x: 14.5, y: 10.0))  // right wing
            body.line(to: NSPoint(x: 7.5, y: 4.5))    // bottom tip
            body.line(to: NSPoint(x: 3.5, y: 10.5))   // left wing
            body.close()
            body.lineWidth = 1.4
            body.lineJoinStyle = .round
            body.fill()
            body.stroke()

            // Subtle inner cross-spar
            let spar = NSBezierPath()
            spar.move(to: NSPoint(x: 9.5, y: 15.0))
            spar.line(to: NSPoint(x: 7.5, y: 4.5))
            spar.move(to: NSPoint(x: 3.5, y: 10.5))
            spar.line(to: NSPoint(x: 14.5, y: 10.0))
            spar.lineWidth = 0.85
            NSColor.labelColor.withAlphaComponent(0.65).setStroke()
            spar.stroke()

            // Flowing kite tail
            let tail = NSBezierPath()
            tail.move(to: NSPoint(x: 7.5, y: 4.5))
            tail.curve(
                to: NSPoint(x: 2.0, y: 1.2),
                controlPoint1: NSPoint(x: 6.5, y: 2.0),
                controlPoint2: NSPoint(x: 4.0, y: 3.2)
            )
            tail.lineWidth = 1.25
            tail.lineCapStyle = .round
            NSColor.labelColor.setStroke()
            tail.stroke()

            return true
        }
        img.isTemplate = true
        return img
    }

    private func makeFlightMenuBarImage(
        origin: String,
        dest: String,
        progress: CGFloat,
        clock: String,
        landed: Bool
    ) -> NSImage {
        let clamped = max(0.0, min(1.0, progress))
        let codeFont = NSFont.systemFont(ofSize: 11.5, weight: .semibold)
        let clockFont = NSFont.monospacedDigitSystemFont(ofSize: 11.5, weight: .medium)

        // Match current macOS menu bar appearance (light or dark)
        let isDarkBar = statusItem.button?.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
        let primaryInk: NSColor = isDarkBar ? .white : .black
        let mutedInk: NSColor = primaryInk.withAlphaComponent(0.36)
        let accentBlue: NSColor = landed
            ? NSColor(red: 0.20, green: 0.83, blue: 0.60, alpha: 1.0)
            : NSColor(red: 0.22, green: 0.74, blue: 0.98, alpha: 1.0)

        let codeAttrs: [NSAttributedString.Key: Any] = [
            .font: codeFont,
            .foregroundColor: primaryInk,
        ]
        let clockAttrs: [NSAttributedString.Key: Any] = [
            .font: clockFont,
            .foregroundColor: primaryInk.withAlphaComponent(0.88),
        ]

        let origStr = NSAttributedString(string: origin, attributes: codeAttrs)
        let destStr = NSAttributedString(string: dest, attributes: codeAttrs)
        let clockStr = NSAttributedString(string: clock, attributes: clockAttrs)

        let origW = ceil(origStr.size().width)
        let destW = ceil(destStr.size().width)
        let clockW = ceil(clockStr.size().width)
        let trackW: CGFloat = 58.0
        let height: CGFloat = 22.0
        let padX: CGFloat = 4.0
        let gap: CGFloat = 6.0

        let totalW = padX + origW + gap + trackW + gap + destW + gap + clockW + padX
        let img = NSImage(size: NSSize(width: totalW, height: height), flipped: false) { _ in
            let midY = height / 2.0

            // 1. Origin airport code (e.g. JFK)
            var x = padX
            origStr.draw(at: NSPoint(x: x, y: midY - origStr.size().height / 2.0 + 0.5))
            x += origW + gap

            // 2. Apple-style solid + dashed progress track with glowing plane indicator
            let trackStart = x
            let trackEnd = x + trackW
            let planeX = trackStart + 6.0 + clamped * (trackW - 12.0)

            // Solid completed track to the left of the plane
            if planeX - 8.0 > trackStart {
                let solid = NSBezierPath()
                solid.move(to: NSPoint(x: trackStart, y: midY))
                solid.line(to: NSPoint(x: planeX - 8.0, y: midY))
                solid.lineWidth = 1.8
                solid.lineCapStyle = .round
                primaryInk.withAlphaComponent(0.92).setStroke()
                solid.stroke()
            }

            // Dashed remaining track to the right of the plane
            if trackEnd > planeX + 8.0 {
                let dashed = NSBezierPath()
                dashed.move(to: NSPoint(x: planeX + 8.0, y: midY))
                dashed.line(to: NSPoint(x: trackEnd, y: midY))
                dashed.lineWidth = 1.5
                dashed.lineCapStyle = .round
                let pattern: [CGFloat] = [2.2, 2.8]
                dashed.setLineDash(pattern, count: 2, phase: 0)
                mutedInk.setStroke()
                dashed.stroke()
            }

            // Subtle Apple blue radial glow ring behind the plane (matches user's reference!)
            let haloRect = NSRect(x: planeX - 7.5, y: midY - 7.5, width: 15, height: 15)
            accentBlue.withAlphaComponent(0.22).setFill()
            NSBezierPath(ovalIn: haloRect).fill()

            let innerRingRect = NSRect(x: planeX - 5.2, y: midY - 5.2, width: 10.4, height: 10.4)
            accentBlue.withAlphaComponent(0.32).setFill()
            NSBezierPath(ovalIn: innerRingRect).fill()

            // Crisp SF Symbol airplane centered on the progress position
            if let planeSym = NSImage(systemSymbolName: "airplane", accessibilityDescription: nil) {
                let symConfig = NSImage.SymbolConfiguration(pointSize: 9.5, weight: .semibold)
                    .applying(NSImage.SymbolConfiguration(paletteColors: [accentBlue]))
                let styledPlane = planeSym.withSymbolConfiguration(symConfig) ?? planeSym
                let pSize = styledPlane.size
                styledPlane.draw(
                    in: NSRect(
                        x: planeX - pSize.width / 2.0,
                        y: midY - pSize.height / 2.0,
                        width: pSize.width,
                        height: pSize.height
                    ),
                    from: .zero,
                    operation: .sourceOver,
                    fraction: 1.0
                )
            } else {
                let dot = NSRect(x: planeX - 3, y: midY - 3, width: 6, height: 6)
                accentBlue.setFill()
                NSBezierPath(ovalIn: dot).fill()
            }

            x = trackEnd + gap

            // 3. Destination airport code (e.g. BOS)
            destStr.draw(at: NSPoint(x: x, y: midY - destStr.size().height / 2.0 + 0.5))
            x += destW + gap

            // 4. Monospaced countdown clock
            clockStr.draw(at: NSPoint(x: x, y: midY - clockStr.size().height / 2.0 + 0.5))

            return true
        }
        img.isTemplate = false
        return img
    }

    private func setupStatusBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let btn = statusItem.button {
            btn.image = makeKiteMenuBarIcon()
            btn.imagePosition = .imageOnly
            btn.title = ""
            btn.toolTip = "Kite Widget"
            btn.target = self
            btn.action = #selector(handleStatusBarClick(_:))
            btn.sendAction(on: [.leftMouseUp, .rightMouseUp])
        }

        statusMenu = NSMenu()

        let toggleItem = NSMenuItem(title: "Show / Hide Widget", action: #selector(togglePanelVisibility), keyEquivalent: "k")
        toggleItem.target = self
        statusMenu.addItem(toggleItem)

        statusMenu.addItem(NSMenuItem.separator())

        desktopModeItem = NSMenuItem(title: "Pin to Desktop (Wallpaper Level)", action: #selector(setDesktopMode), keyEquivalent: "")
        desktopModeItem.target = self
        desktopModeItem.state = isFloatingMode ? .off : .on
        statusMenu.addItem(desktopModeItem)

        floatingModeItem = NSMenuItem(title: "Float Above All Apps (HUD)", action: #selector(setFloatingMode), keyEquivalent: "")
        floatingModeItem.target = self
        floatingModeItem.state = isFloatingMode ? .on : .off
        statusMenu.addItem(floatingModeItem)

        statusMenu.addItem(NSMenuItem.separator())

        let reloadItem = NSMenuItem(title: "Reload Widget", action: #selector(reloadWidget), keyEquivalent: "r")
        reloadItem.target = self
        statusMenu.addItem(reloadItem)

        let openWebItem = NSMenuItem(title: "Open Full Kite Workspace", action: #selector(openFullKite), keyEquivalent: "o")
        openWebItem.target = self
        statusMenu.addItem(openWebItem)

        statusMenu.addItem(NSMenuItem.separator())

        let quitItem = NSMenuItem(title: "Quit Kite Widget", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        statusMenu.addItem(quitItem)
    }

    private func makeRoundedMaskImage(cornerRadius: CGFloat) -> NSImage {
        let edgeLength = 2.0 * cornerRadius + 2.0
        let maskImage = NSImage(size: NSSize(width: edgeLength, height: edgeLength), flipped: false) { rect in
            let bezierPath = NSBezierPath(roundedRect: rect, xRadius: cornerRadius, yRadius: cornerRadius)
            NSColor.black.set()
            bezierPath.fill()
            return true
        }
        maskImage.capInsets = NSEdgeInsets(top: cornerRadius, left: cornerRadius, bottom: cornerRadius, right: cornerRadius)
        maskImage.resizingMode = .stretch
        return maskImage
    }

    private func setupPanel() {
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let initWidth: CGFloat = 348
        let initHeight: CGFloat = 440
        let defaults = UserDefaults.standard
        let initX: CGFloat
        let initY: CGFloat
        if defaults.object(forKey: "kitePanelX") != nil && defaults.object(forKey: "kitePanelY") != nil {
            initX = CGFloat(defaults.double(forKey: "kitePanelX"))
            initY = CGFloat(defaults.double(forKey: "kitePanelY"))
        } else {
            initX = round(screenFrame.midX - initWidth / 2)
            initY = round(screenFrame.midY - initHeight / 2)
        }

        let frame = NSRect(x: initX, y: initY, width: initWidth, height: initHeight)
        panel = HUDPanel(
            contentRect: frame,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        panel.delegate = self
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.isMovableByWindowBackground = true
        panel.hidesOnDeactivate = false
        panel.ignoresMouseEvents = false
        panel.acceptsMouseMovedEvents = true
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        applyWindowLevel()

        // Native macOS Liquid Glass backdrop with true curved 28px maskImage (no rectangular edges!)
        glassView = NSVisualEffectView(frame: NSRect(origin: .zero, size: frame.size))
        glassView.autoresizingMask = [.width, .height]
        glassView.material = .hudWindow
        glassView.blendingMode = .behindWindow
        glassView.state = .active
        glassView.maskImage = makeRoundedMaskImage(cornerRadius: 28)
        glassView.wantsLayer = true
        glassView.layer?.cornerRadius = 28
        glassView.layer?.masksToBounds = true

        let contentController = WKUserContentController()
        contentController.add(self, name: "kiteStatus")
        contentController.add(self, name: "kiteResize")
        contentController.add(self, name: "kiteOpenExternal")
        contentController.add(self, name: "kiteStartDrag")

        let config = WKWebViewConfiguration()
        config.userContentController = contentController
        config.websiteDataStore = .default()
        config.suppressesIncrementalRendering = false

        webView = DraggableWebView(frame: glassView.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.setValue(false, forKey: "drawsBackground")

        glassView.addSubview(webView)
        panel.contentView = glassView
        panel.invalidateShadow()
        webView.load(URLRequest(url: widgetURL()))
        panel.orderFrontRegardless()
    }

    func windowDidMove(_ notification: Notification) {
        let f = panel.frame
        UserDefaults.standard.set(Double(f.origin.x), forKey: "kitePanelX")
        UserDefaults.standard.set(Double(f.origin.y), forKey: "kitePanelY")
    }

    private func applyWindowLevel() {
        guard panel != nil else { return }
        if isFloatingMode {
            panel.level = .floating
        } else {
            // Same layer as native macOS desktop widgets: behind all apps, 100% clickable & interactive
            let desktopWidgetLevel = Int(CGWindowLevelForKey(.desktopIconWindow))
            panel.level = NSWindow.Level(rawValue: desktopWidgetLevel)
        }
        desktopModeItem?.state = isFloatingMode ? .off : .on
        floatingModeItem?.state = isFloatingMode ? .on : .off
        UserDefaults.standard.set(isFloatingMode, forKey: "kiteFloatingMode")
    }

    private func setupSleepObservers() {
        let ws = NSWorkspace.shared.notificationCenter
        ws.addObserver(
            forName: NSWorkspace.screensDidWakeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                self?.webView?.evaluateJavaScript("document.dispatchEvent(new Event('visibilitychange'))", completionHandler: nil)
            }
        }
    }

    @objc private func handleStatusBarClick(_ sender: NSStatusBarButton) {
        guard let event = NSApp.currentEvent else {
            togglePanelVisibility()
            return
        }
        if event.type == .rightMouseUp || event.modifierFlags.contains(.control) || event.modifierFlags.contains(.option) {
            statusItem.menu = statusMenu
            statusItem.button?.performClick(nil)
            statusItem.menu = nil
        } else {
            statusItem.menu = statusMenu
            statusItem.button?.performClick(nil)
            statusItem.menu = nil
        }
    }

    @objc private func togglePanelVisibility() {
        if panel.isVisible {
            panel.orderOut(nil)
        } else {
            panel.orderFrontRegardless()
        }
    }

    @objc private func setDesktopMode() {
        isFloatingMode = false
        applyWindowLevel()
        panel.orderFrontRegardless()
    }

    @objc private func setFloatingMode() {
        isFloatingMode = true
        applyWindowLevel()
        panel.orderFrontRegardless()
    }

    @objc private func reloadWidget() {
        webView.load(URLRequest(url: widgetURL()))
    }

    @objc private func openFullKite() {
        if let url = URL(string: kiteOrigin) {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        for url in urls {
            guard url.scheme == "kitewidget", url.host == "auth" else { continue }
            if let fragment = url.fragment, !fragment.isEmpty {
                let base = kiteOrigin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                if let target = URL(string: "\(base)/widget?transparent=1#\(fragment)") {
                    webView.load(URLRequest(url: target))
                    panel.orderFrontRegardless()
                }
            }
        }
    }

    nonisolated func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let name = message.name
        let body = message.body
        Task { @MainActor in
            if name == "kiteStartDrag" {
                if let event = NSApp.currentEvent {
                    self.panel.performDrag(with: event)
                }
            } else if name == "kiteOpenExternal", let urlStr = body as? String, let url = URL(string: urlStr) {
                NSWorkspace.shared.open(url)
            } else if name == "kiteStatus" {
                var isFlight = false
                var origin = ""
                var dest = ""
                var progress: CGFloat = 0
                var clock = ""
                var landed = false
                var tooltipText = "Kite Widget"

                if let dict = body as? [String: Any] {
                    isFlight = (dict["isFlight"] as? Bool) ?? false
                    origin = (dict["origin"] as? String) ?? ""
                    dest = (dict["dest"] as? String) ?? ""
                    if let pNum = dict["progress"] as? NSNumber {
                        progress = CGFloat(truncating: pNum)
                    }
                    clock = (dict["clock"] as? String) ?? ""
                    landed = (dict["landed"] as? Bool) ?? false
                    tooltipText = (dict["tooltip"] as? String) ?? "Kite Widget"
                }

                if let btn = self.statusItem.button {
                    btn.toolTip = tooltipText
                    if isFlight && !origin.isEmpty && !dest.isEmpty {
                        // Active Focus Flight: Apple Live-Activity style track with moving airplane
                        self.statusItem.length = NSStatusItem.variableLength
                        btn.imagePosition = .imageOnly
                        btn.title = ""
                        btn.image = self.makeFlightMenuBarImage(
                            origin: origin,
                            dest: dest,
                            progress: progress,
                            clock: clock,
                            landed: landed
                        )
                    } else {
                        // Grounded: sole Kite icon only
                        self.statusItem.length = NSStatusItem.squareLength
                        btn.imagePosition = .imageOnly
                        btn.title = ""
                        btn.image = self.makeKiteMenuBarIcon()
                    }
                }
            } else if name == "kiteResize", let dict = body as? [String: Any] {
                guard let hNum = dict["height"] as? NSNumber else { return }
                let newHeight = max(44, min(780, CGFloat(truncating: hNum)))
                let wNum = dict["width"] as? NSNumber
                let newWidth = max(170, min(360, CGFloat(truncating: wNum ?? 348)))
                let oldFrame = self.panel.frame
                if abs(oldFrame.height - newHeight) < 2 && abs(oldFrame.width - newWidth) < 2 {
                    return
                }
                // Keep horizontally centered and top-anchored when collapsing/expanding
                let newX = round(oldFrame.midX - newWidth / 2)
                let newY = round(oldFrame.maxY - newHeight)
                self.panel.setFrame(NSRect(x: newX, y: newY, width: newWidth, height: newHeight), display: true, animate: false)
                let radius: CGFloat = newHeight <= 56 ? floor(newHeight / 2) : 28
                self.glassView.maskImage = self.makeRoundedMaskImage(cornerRadius: radius)
                self.glassView.layer?.cornerRadius = radius
                self.panel.invalidateShadow()
            }
        }
    }
}

let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { KiteAppDelegate() }
app.delegate = delegate
app.run()
