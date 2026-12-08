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
                var titleText = ""
                var tooltipText = "Kite Widget"
                if let dict = body as? [String: Any] {
                    titleText = (dict["title"] as? String) ?? ""
                    tooltipText = (dict["tooltip"] as? String) ?? "Kite Widget"
                } else if let text = body as? String {
                    tooltipText = "Kite · \(text.trimmingCharacters(in: .whitespaces))"
                }
                if let btn = self.statusItem.button {
                    btn.toolTip = tooltipText
                    if titleText.isEmpty {
                        // Grounded: sole Kite icon only
                        self.statusItem.length = NSStatusItem.squareLength
                        btn.imagePosition = .imageOnly
                        btn.title = ""
                    } else {
                        // Active Focus Flight: Kite icon + live flight countdown
                        self.statusItem.length = NSStatusItem.variableLength
                        btn.imagePosition = .imageLeading
                        btn.font = NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .medium)
                        btn.title = titleText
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
