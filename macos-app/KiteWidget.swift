import Cocoa
import WebKit
import Carbon.HIToolbox

private var globalHotKeyHandlerRef: EventHandlerRef?
private var globalHotKeyRef: EventHotKeyRef?
private weak var globalKiteDelegate: KiteAppDelegate?

final class HUDPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

final class DraggableWebView: WKWebView {
    var allowSurfaceDrag: Bool = false
    var onDragMove: ((NSWindow, NSPoint) -> NSPoint)?
    var onDragEnd: ((NSWindow) -> Void)?
    private var isDraggingWindow = false
    private var dragStartMouse: NSPoint = .zero
    private var dragStartOrigin: NSPoint = .zero

    override func mouseDown(with event: NSEvent) {
        let pt = convert(event.locationInWindow, from: nil)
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
            let raw = NSPoint(x: round(dragStartOrigin.x + dx), y: round(dragStartOrigin.y + dy))
            let target = onDragMove?(win, raw) ?? raw
            win.setFrameOrigin(target)
            return
        }
        super.mouseDragged(with: event)
    }

    override func mouseUp(with event: NSEvent) {
        if isDraggingWindow {
            isDraggingWindow = false
            if let win = window {
                onDragEnd?(win)
            }
            return
        }
        super.mouseUp(with: event)
    }
}

struct WidgetSpec {
    let type: String
    let width: CGFloat
    let height: CGFloat
    let isPill: Bool
}

let KITE_WIDGET_SPECS: [String: WidgetSpec] = [
    "overview":      WidgetSpec(type: "overview",      width: 300, height: 245, isPill: false),
    "flight":        WidgetSpec(type: "flight",        width: 172, height: 172, isPill: false),
    "next_up":       WidgetSpec(type: "next_up",       width: 172, height: 172, isPill: false),
    "grades":        WidgetSpec(type: "grades",        width: 172, height: 172, isPill: false),
    "journey":       WidgetSpec(type: "journey",       width: 172, height: 172, isPill: false),
    "velocity":      WidgetSpec(type: "velocity",      width: 172, height: 172, isPill: false),
    "today":         WidgetSpec(type: "today",         width: 316, height: 168, isPill: false),
    "my_day":        WidgetSpec(type: "my_day",        width: 336, height: 152, isPill: false),
    "flo_recall":    WidgetSpec(type: "flo_recall",    width: 304, height: 166, isPill: false),
    "mail":          WidgetSpec(type: "mail",          width: 304, height: 158, isPill: false),
    "now_playing":   WidgetSpec(type: "now_playing",   width: 280, height: 52,  isPill: true),
    "quick_capture": WidgetSpec(type: "quick_capture", width: 332, height: 52,  isPill: true),
]

final class WidgetInstance {
    let type: String
    let panel: HUDPanel
    let glassView: NSVisualEffectView
    let webView: DraggableWebView

    init(type: String, panel: HUDPanel, glassView: NSVisualEffectView, webView: DraggableWebView) {
        self.type = type
        self.panel = panel
        self.glassView = glassView
        self.webView = webView
    }
}

@MainActor
final class KiteAppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler {
    private var statusItem: NSStatusItem!
    private var statusMenu: NSMenu!
    private var desktopModeItem: NSMenuItem!
    private var floatingModeItem: NSMenuItem!
    private var snapToGridItem: NSMenuItem!
    private var showFlightMenuBarItem: NSMenuItem!

    private var widgets: [String: WidgetInstance] = [:]
    private var panelToType: [ObjectIdentifier: String] = [:]
    private var webViewToType: [ObjectIdentifier: String] = [:]

    private var galleryPanel: HUDPanel?
    private var galleryWebView: WKWebView?
    private var spotlightPanel: HUDPanel?
    private var spotlightWebView: WKWebView?

    private var kiteOrigin: String = "https://kite.sunayraval.com"
    private var kiteToken: String = ""
    private var isFloatingMode: Bool = false
    private var snapToGridEnabled: Bool = false
    private var showFlightInMenuBar: Bool = true
    private var lastFlightPayload: (isFlight: Bool, origin: String, dest: String, progress: CGFloat, clock: String, landed: Bool, tooltip: String) = (false, "", "", 0, "", false, "Kite Widgets")
    private var widgetsHidden: Bool = false
    private var enabledTypes: [String] = ["overview"]

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        globalKiteDelegate = self
        loadConfig()
        setupStatusBar()
        spawnEnabledWidgets()
        setupSleepObservers()
        registerGlobalSpotlightHotKey()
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
        snapToGridEnabled = defaults.bool(forKey: "kiteSnapToGrid")
        if defaults.object(forKey: "kiteShowFlightInMenuBar") != nil {
            showFlightInMenuBar = defaults.bool(forKey: "kiteShowFlightInMenuBar")
        } else {
            showFlightInMenuBar = true
        }

        if let savedTypes = defaults.stringArray(forKey: "kiteEnabledWidgets"), !savedTypes.isEmpty {
            let valid = savedTypes.filter { KITE_WIDGET_SPECS[$0] != nil }
            if !valid.isEmpty {
                enabledTypes = valid
            }
        }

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

    private func persistEnabledTypes() {
        UserDefaults.standard.set(enabledTypes, forKey: "kiteEnabledWidgets")
    }

    private func widgetURL(for type: String, authFragment: String? = nil) -> URL {
        let base = kiteOrigin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        var urlStr = "\(base)/widget?transparent=1&type=\(type)"
        if !kiteToken.isEmpty {
            let encoded = kiteToken.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? kiteToken
            urlStr += "&token=\(encoded)"
        }
        if let frag = authFragment, !frag.isEmpty {
            urlStr += "#\(frag)"
        }
        return URL(string: urlStr) ?? URL(string: "https://kite.sunayraval.com/widget?transparent=1&type=\(type)")!
    }

    private func galleryURL() -> URL {
        let base = kiteOrigin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let csv = enabledTypes.joined(separator: ",")
        return URL(string: "\(base)/widget/gallery?enabled=\(csv)") ?? URL(string: "https://kite.sunayraval.com/widget/gallery")!
    }

    private func makeRoundedMaskImage(cornerRadius: CGFloat) -> NSImage {
        let r = max(4, cornerRadius)
        let edgeLength = 2.0 * r + 2.0
        let maskImage = NSImage(size: NSSize(width: edgeLength, height: edgeLength), flipped: false) { rect in
            let bezierPath = NSBezierPath(roundedRect: rect, xRadius: r, yRadius: r)
            NSColor.black.set()
            bezierPath.fill()
            return true
        }
        maskImage.capInsets = NSEdgeInsets(top: r, left: r, bottom: r, right: r)
        maskImage.resizingMode = .stretch
        return maskImage
    }

    private func makeKiteMenuBarIcon() -> NSImage {
        let size = NSSize(width: 16, height: 16)
        let img = NSImage(size: size, flipped: false) { _ in
            NSColor.labelColor.setStroke()
            NSColor.labelColor.withAlphaComponent(0.22).setFill()

            let body = NSBezierPath()
            body.move(to: NSPoint(x: 9.5, y: 15.0))
            body.line(to: NSPoint(x: 14.5, y: 10.0))
            body.line(to: NSPoint(x: 7.5, y: 4.5))
            body.line(to: NSPoint(x: 3.5, y: 10.5))
            body.close()
            body.lineWidth = 1.4
            body.lineJoinStyle = .round
            body.fill()
            body.stroke()

            let spar = NSBezierPath()
            spar.move(to: NSPoint(x: 9.5, y: 15.0))
            spar.line(to: NSPoint(x: 7.5, y: 4.5))
            spar.move(to: NSPoint(x: 3.5, y: 10.5))
            spar.line(to: NSPoint(x: 14.5, y: 10.0))
            spar.lineWidth = 0.85
            NSColor.labelColor.withAlphaComponent(0.65).setStroke()
            spar.stroke()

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
        let height: CGFloat = 22
        let midY: CGFloat = height / 2.0

        let codeFont = NSFont.systemFont(ofSize: 11, weight: .semibold)
        let clockFont = NSFont.monospacedDigitSystemFont(ofSize: 11, weight: .medium)
        let textColor = NSColor.labelColor
        let secondaryColor = NSColor.labelColor.withAlphaComponent(0.72)

        let originStr = NSAttributedString(string: origin, attributes: [.font: codeFont, .foregroundColor: textColor])
        let destStr = NSAttributedString(string: dest, attributes: [.font: codeFont, .foregroundColor: textColor])
        let clockStr = NSAttributedString(string: clock, attributes: [.font: clockFont, .foregroundColor: secondaryColor])

        let originW = ceil(originStr.size().width)
        let destW = ceil(destStr.size().width)
        let clockW = ceil(clockStr.size().width)

        let padX: CGFloat = 4
        let gap: CGFloat = 6
        let trackW: CGFloat = 56
        let totalW = padX + originW + gap + trackW + gap + destW + (clock.isEmpty ? 0 : (7 + clockW)) + padX

        let img = NSImage(size: NSSize(width: totalW, height: height), flipped: false) { _ in
            var x = padX
            let originSize = originStr.size()
            originStr.draw(at: NSPoint(x: x, y: round((height - originSize.height) / 2.0)))
            x += originW + gap

            let trackStartX = x
            let trackEndX = x + trackW
            let planeX = trackStartX + max(6, min(trackW - 6, trackW * clamped))

            if planeX - 8 > trackStartX {
                let solid = NSBezierPath()
                solid.move(to: NSPoint(x: trackStartX, y: midY))
                solid.line(to: NSPoint(x: planeX - 8, y: midY))
                solid.lineWidth = 1.75
                solid.lineCapStyle = .round
                NSColor.labelColor.withAlphaComponent(0.92).setStroke()
                solid.stroke()
            }

            if trackEndX > planeX + 8 {
                let dashed = NSBezierPath()
                dashed.move(to: NSPoint(x: planeX + 8, y: midY))
                dashed.line(to: NSPoint(x: trackEndX, y: midY))
                dashed.lineWidth = 1.5
                dashed.lineCapStyle = .round
                dashed.setLineDash([2.2, 3.2], count: 2, phase: 0)
                NSColor.labelColor.withAlphaComponent(0.35).setStroke()
                dashed.stroke()
            }

            let accentColor = landed
                ? NSColor(calibratedRed: 0.20, green: 0.83, blue: 0.55, alpha: 1.0)
                : NSColor(calibratedRed: 0.16, green: 0.68, blue: 1.0, alpha: 1.0)

            let outerGlowRect = NSRect(x: planeX - 8.5, y: midY - 8.5, width: 17, height: 17)
            accentColor.withAlphaComponent(0.20).setFill()
            NSBezierPath(ovalIn: outerGlowRect).fill()

            let innerGlowRect = NSRect(x: planeX - 6.0, y: midY - 6.0, width: 12, height: 12)
            accentColor.withAlphaComponent(0.32).setFill()
            NSBezierPath(ovalIn: innerGlowRect).fill()

            let symbolConfig = NSImage.SymbolConfiguration(pointSize: 10.5, weight: .semibold)
            if let planeSymbol = NSImage(systemSymbolName: "airplane", accessibilityDescription: "Flight")?
                .withSymbolConfiguration(symbolConfig) {
                let pSize = planeSymbol.size
                let tinted = NSImage(size: pSize, flipped: false) { rect in
                    planeSymbol.draw(in: rect)
                    accentColor.set()
                    rect.fill(using: .sourceAtop)
                    return true
                }
                tinted.draw(
                    in: NSRect(
                        x: planeX - pSize.width / 2.0,
                        y: midY - pSize.height / 2.0,
                        width: pSize.width,
                        height: pSize.height
                    )
                )
            }

            x = trackEndX + gap
            let destSize = destStr.size()
            destStr.draw(at: NSPoint(x: x, y: round((height - destSize.height) / 2.0)))
            x += destW

            if !clock.isEmpty {
                x += 7
                let clockSize = clockStr.size()
                clockStr.draw(at: NSPoint(x: x, y: round((height - clockSize.height) / 2.0)))
            }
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
            btn.toolTip = "Kite Widgets — Click to manage desktop widgets"
            btn.target = self
            btn.action = #selector(statusItemClicked(_:))
            btn.sendAction(on: [.leftMouseUp, .rightMouseUp])
        }

        statusMenu = NSMenu()

        let galleryItem = NSMenuItem(title: "Kite Widgets… (Add & Arrange)", action: #selector(openWidgetsGallery), keyEquivalent: "e")
        galleryItem.target = self
        statusMenu.addItem(galleryItem)

        let spotlightItem = NSMenuItem(title: "Quick Capture… (⌘⇧K)", action: #selector(toggleSpotlightCapture), keyEquivalent: "")
        spotlightItem.target = self
        statusMenu.addItem(spotlightItem)

        let toggleItem = NSMenuItem(title: "Show / Hide All Widgets", action: #selector(toggleAllWidgetsVisibility), keyEquivalent: "k")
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

        snapToGridItem = NSMenuItem(title: "Auto-Snap Widgets to Grid", action: #selector(toggleSnapToGrid), keyEquivalent: "g")
        snapToGridItem.target = self
        snapToGridItem.state = snapToGridEnabled ? .on : .off
        statusMenu.addItem(snapToGridItem)

        showFlightMenuBarItem = NSMenuItem(title: "Show Flight Tracker in Menu Bar", action: #selector(toggleShowFlightInMenuBar), keyEquivalent: "f")
        showFlightMenuBarItem.target = self
        showFlightMenuBarItem.state = showFlightInMenuBar ? .on : .off
        statusMenu.addItem(showFlightMenuBarItem)

        statusMenu.addItem(NSMenuItem.separator())

        let reloadItem = NSMenuItem(title: "Reload All Widgets", action: #selector(reloadAllWidgets), keyEquivalent: "r")
        reloadItem.target = self
        statusMenu.addItem(reloadItem)

        let openWebItem = NSMenuItem(title: "Open Full Kite Workspace", action: #selector(openFullKite), keyEquivalent: "o")
        openWebItem.target = self
        statusMenu.addItem(openWebItem)

        statusMenu.addItem(NSMenuItem.separator())

        let quitItem = NSMenuItem(title: "Quit Kite Widgets", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        statusMenu.addItem(quitItem)
    }

    private func defaultOrigin(for spec: WidgetSpec, index: Int) -> NSPoint {
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let offset = CGFloat(index) * 28
        let x = round(screenFrame.midX - spec.width / 2 + offset)
        let y = round(screenFrame.midY - spec.height / 2 - offset)
        return NSPoint(x: x, y: y)
    }

    @discardableResult
    private func spawnWidget(type: String, at explicitOrigin: NSPoint? = nil) -> WidgetInstance? {
        guard let spec = KITE_WIDGET_SPECS[type] else { return nil }
        if let existing = widgets[type] {
            if let pt = explicitOrigin {
                existing.panel.setFrameOrigin(pt)
                savePosition(for: type, origin: pt)
            }
            existing.panel.orderFrontRegardless()
            return existing
        }

        let defaults = UserDefaults.standard
        let origin: NSPoint
        if let pt = explicitOrigin {
            origin = pt
        } else if defaults.object(forKey: "kiteWidgetX_\(type)") != nil && defaults.object(forKey: "kiteWidgetY_\(type)") != nil {
            origin = NSPoint(
                x: CGFloat(defaults.double(forKey: "kiteWidgetX_\(type)")),
                y: CGFloat(defaults.double(forKey: "kiteWidgetY_\(type)"))
            )
        } else {
            origin = defaultOrigin(for: spec, index: widgets.count)
        }

        let frame = NSRect(origin: origin, size: NSSize(width: spec.width, height: spec.height))
        let panel = HUDPanel(
            contentRect: frame,
            styleMask: [.borderless, .nonactivatingPanel],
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
        applyWindowLevel(to: panel)

        let radius: CGFloat = spec.isPill ? floor(spec.height / 2) : 28
        let glassView = NSVisualEffectView(frame: NSRect(origin: .zero, size: frame.size))
        glassView.autoresizingMask = [.width, .height]
        glassView.material = .hudWindow
        glassView.blendingMode = .behindWindow
        glassView.state = .active
        glassView.maskImage = makeRoundedMaskImage(cornerRadius: radius)
        glassView.wantsLayer = true
        glassView.layer?.cornerRadius = radius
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

        let webView = DraggableWebView(frame: glassView.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.setValue(false, forKey: "drawsBackground")
        webView.onDragMove = { [weak self] win, rawOrigin in
            guard let self = self, self.snapToGridEnabled else { return rawOrigin }
            return self.snapOriginToGrid(rawOrigin, size: win.frame.size, excludingType: type)
        }
        webView.onDragEnd = { [weak self] win in
            guard let self = self else { return }
            let finalOrigin = self.snapToGridEnabled
                ? self.snapOriginToGrid(win.frame.origin, size: win.frame.size, excludingType: type)
                : win.frame.origin
            win.setFrameOrigin(finalOrigin)
            self.savePosition(for: type, origin: finalOrigin)
        }

        glassView.addSubview(webView)
        panel.contentView = glassView
        panel.invalidateShadow()
        webView.load(URLRequest(url: widgetURL(for: type)))
        if !widgetsHidden {
            panel.orderFrontRegardless()
        }

        let instance = WidgetInstance(type: type, panel: panel, glassView: glassView, webView: webView)
        widgets[type] = instance
        panelToType[ObjectIdentifier(panel)] = type
        webViewToType[ObjectIdentifier(webView)] = type
        return instance
    }

    private func removeWidget(type: String) {
        guard let inst = widgets.removeValue(forKey: type) else { return }
        panelToType.removeValue(forKey: ObjectIdentifier(inst.panel))
        webViewToType.removeValue(forKey: ObjectIdentifier(inst.webView))
        inst.panel.orderOut(nil)
        inst.panel.close()
    }

    private func spawnEnabledWidgets() {
        for type in enabledTypes {
            spawnWidget(type: type)
        }
    }

    private func savePosition(for type: String, origin: NSPoint) {
        UserDefaults.standard.set(Double(origin.x), forKey: "kiteWidgetX_\(type)")
        UserDefaults.standard.set(Double(origin.y), forKey: "kiteWidgetY_\(type)")
    }

    func windowDidMove(_ notification: Notification) {
        guard let win = notification.object as? HUDPanel,
              let type = panelToType[ObjectIdentifier(win)] else { return }
        savePosition(for: type, origin: win.frame.origin)
    }

    private func applyWindowLevel(to panel: HUDPanel) {
        if isFloatingMode {
            panel.level = .floating
        } else {
            // +1 above desktopIconWindow so Finder's desktop icon plane NEVER buries or steals clicks from widgets,
            // while staying strictly beneath every normal app window!
            let desktopWidgetLevel = Int(CGWindowLevelForKey(.desktopIconWindow)) + 1
            panel.level = NSWindow.Level(rawValue: desktopWidgetLevel)
        }
    }

    private func applyWindowLevelToAll() {
        for (_, inst) in widgets {
            applyWindowLevel(to: inst.panel)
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
                self?.reloadAllWidgets()
            }
        }
        ws.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] notif in
            guard let app = notif.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
                  app.bundleIdentifier == "com.apple.finder" else { return }
            Task { @MainActor in
                guard let self = self, !self.widgetsHidden else { return }
                for (_, inst) in self.widgets {
                    inst.panel.orderFrontRegardless()
                }
            }
        }
    }

    private func registerGlobalSpotlightHotKey() {
        var eventType = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )
        let callback: EventHandlerUPP = { _, _, _ in
            Task { @MainActor in
                globalKiteDelegate?.toggleSpotlightCapture()
            }
            return noErr
        }
        InstallEventHandler(
            GetApplicationEventTarget(),
            callback,
            1,
            &eventType,
            nil,
            &globalHotKeyHandlerRef
        )
        let hotKeyID = EventHotKeyID(signature: OSType(0x4B495445), id: 1) // 'KITE'
        // Cmd + Shift + K (kVK_ANSI_K = 40)
        RegisterEventHotKey(
            UInt32(kVK_ANSI_K),
            UInt32(cmdKey | shiftKey),
            hotKeyID,
            GetApplicationEventTarget(),
            0,
            &globalHotKeyRef
        )
    }

    private func spotlightURL() -> URL {
        let base = kiteOrigin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        var urlStr = "\(base)/widget?transparent=1&type=quick_capture&spotlight=1"
        if !kiteToken.isEmpty {
            let encoded = kiteToken.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? kiteToken
            urlStr += "&token=\(encoded)"
        }
        return URL(string: urlStr) ?? URL(string: "https://kite.sunayraval.com/widget?transparent=1&type=quick_capture&spotlight=1")!
    }

    @objc func toggleSpotlightCapture() {
        if let sp = spotlightPanel, sp.isVisible {
            sp.orderOut(nil)
            return
        }
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let w: CGFloat = 440
        let h: CGFloat = 56
        let x = round(screenFrame.midX - w / 2)
        let y = round(screenFrame.minY + screenFrame.height * 0.68)

        if let existing = spotlightPanel {
            existing.setFrame(NSRect(x: x, y: y, width: w, height: h), display: true)
            existing.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            spotlightWebView?.evaluateJavaScript("window.__kiteFocusSpotlight && window.__kiteFocusSpotlight();")
            return
        }

        let panel = HUDPanel(
            contentRect: NSRect(x: x, y: y, width: w, height: h),
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        panel.delegate = self
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .popUpMenu
        panel.collectionBehavior = [.canJoinAllSpaces, .moveToActiveSpace]

        let glass = NSVisualEffectView(frame: NSRect(origin: .zero, size: NSSize(width: w, height: h)))
        glass.autoresizingMask = [.width, .height]
        glass.material = .hudWindow
        glass.blendingMode = .behindWindow
        glass.state = .active
        glass.maskImage = makeRoundedMaskImage(cornerRadius: 28)
        glass.wantsLayer = true
        glass.layer?.cornerRadius = 28
        glass.layer?.masksToBounds = true

        let ucc = WKUserContentController()
        ucc.add(self, name: "kiteSpotlightClose")
        let cfg = WKWebViewConfiguration()
        cfg.userContentController = ucc
        cfg.websiteDataStore = .default()

        let wv = WKWebView(frame: glass.bounds, configuration: cfg)
        wv.autoresizingMask = [.width, .height]
        wv.setValue(false, forKey: "drawsBackground")
        wv.load(URLRequest(url: spotlightURL()))

        glass.addSubview(wv)
        panel.contentView = glass
        panel.invalidateShadow()
        panel.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        spotlightPanel = panel
        spotlightWebView = wv
    }

    func windowDidResignKey(_ notification: Notification) {
        if let win = notification.object as? HUDPanel, win === spotlightPanel {
            win.orderOut(nil)
        }
    }

    @objc private func openWidgetsGallery() {
        if let existing = galleryPanel {
            existing.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            syncGalleryEnabledState()
            return
        }

        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let w: CGFloat = 620
        let h: CGFloat = 560
        let frame = NSRect(
            x: round(screenFrame.midX - w / 2),
            y: round(screenFrame.midY - h / 2),
            width: w,
            height: h
        )

        let panel = HUDPanel(
            contentRect: frame,
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .floating
        panel.isMovableByWindowBackground = true
        panel.collectionBehavior = [.canJoinAllSpaces]

        let glass = NSVisualEffectView(frame: NSRect(origin: .zero, size: frame.size))
        glass.autoresizingMask = [.width, .height]
        glass.material = .hudWindow
        glass.blendingMode = .behindWindow
        glass.state = .active
        glass.maskImage = makeRoundedMaskImage(cornerRadius: 24)
        glass.wantsLayer = true
        glass.layer?.cornerRadius = 24
        glass.layer?.masksToBounds = true

        let ucc = WKUserContentController()
        ucc.add(self, name: "kiteGalleryAction")

        let cfg = WKWebViewConfiguration()
        cfg.userContentController = ucc
        cfg.websiteDataStore = .default()

        let wv = WKWebView(frame: glass.bounds, configuration: cfg)
        wv.autoresizingMask = [.width, .height]
        wv.setValue(false, forKey: "drawsBackground")
        wv.load(URLRequest(url: galleryURL()))

        glass.addSubview(wv)
        panel.contentView = glass
        panel.invalidateShadow()
        panel.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        galleryPanel = panel
        galleryWebView = wv
    }

    private func syncGalleryEnabledState() {
        guard let wv = galleryWebView,
              let data = try? JSONSerialization.data(withJSONObject: enabledTypes),
              let json = String(data: data, encoding: .utf8) else { return }
        wv.evaluateJavaScript("window.__kiteUpdateEnabledWidgets && window.__kiteUpdateEnabledWidgets(\(json));")
    }

    @objc private func statusItemClicked(_ sender: Any?) {
        statusItem.menu = statusMenu
        statusItem.button?.performClick(nil)
        statusItem.menu = nil
    }

    @objc private func toggleAllWidgetsVisibility() {
        widgetsHidden.toggle()
        for (_, inst) in widgets {
            if widgetsHidden {
                inst.panel.orderOut(nil)
            } else {
                inst.panel.orderFrontRegardless()
            }
        }
    }

    // Tight Apple-style widget layout constants (exact 16pt gap, 20pt screen margin)
    private let gridGutter: CGFloat = 16
    private let gridMargin: CGFloat = 20

    private func overlapsWithGap(_ rect: NSRect, others: [NSRect]) -> Bool {
        let padded = rect.insetBy(dx: -(gridGutter - 1), dy: -(gridGutter - 1))
        return others.contains { $0.intersects(padded) }
    }

    private func snapOriginToGrid(
        _ origin: NSPoint,
        size: NSSize,
        excludingType: String? = nil
    ) -> NSPoint {
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let others: [NSRect] = widgets.compactMap { (k, v) in
            if k == excludingType { return nil }
            return v.panel.frame
        }

        let minXBound = screenFrame.minX + gridMargin
        let maxXBound = max(minXBound, screenFrame.maxX - gridMargin - size.width)
        let minYBound = screenFrame.minY + gridMargin
        let maxYBound = max(minYBound, screenFrame.maxY - gridMargin - size.height)

        func clamp(_ pt: NSPoint) -> NSPoint {
            NSPoint(
                x: round(min(max(pt.x, minXBound), maxXBound)),
                y: round(min(max(pt.y, minYBound), maxYBound))
            )
        }

        // Base 16pt grid snap anchored to top-left
        let step: CGFloat = 16
        var snappedX = minXBound + round((origin.x - minXBound) / step) * step
        let curTopY = origin.y + size.height
        let snappedTopY = (screenFrame.maxY - gridMargin) - round(((screenFrame.maxY - gridMargin) - curTopY) / step) * step
        var snappedY = snappedTopY - size.height

        // Strong magnetic alignment (within 28pt) to neighboring widgets' exact edges & 16pt gaps
        let magnet: CGFloat = 28
        var bestDx = magnet + 1
        var bestDy = magnet + 1
        for other in others {
            let xs: [CGFloat] = [
                other.minX,
                other.maxX - size.width,
                other.maxX + gridGutter,
                other.minX - gridGutter - size.width,
            ]
            for cx in xs {
                let d = abs(origin.x - cx)
                if d < bestDx {
                    bestDx = d
                    snappedX = cx
                }
            }
            let ys: [CGFloat] = [
                other.maxY - size.height,
                other.minY,
                other.minY - gridGutter - size.height,
                other.maxY + gridGutter,
            ]
            for cy in ys {
                let d = abs(origin.y - cy)
                if d < bestDy {
                    bestDy = d
                    snappedY = cy
                }
            }
        }

        let candidate = clamp(NSPoint(x: snappedX, y: snappedY))
        if !overlapsWithGap(NSRect(origin: candidate, size: size), others: others) {
            return candidate
        }

        // If overlapping, snap to the nearest non-overlapping neighbor anchor with exact 16pt gap
        var anchors: [NSPoint] = [NSPoint(x: minXBound, y: maxYBound)]
        for other in others {
            anchors.append(NSPoint(x: other.maxX + gridGutter, y: other.maxY - size.height))
            anchors.append(NSPoint(x: other.minX, y: other.minY - gridGutter - size.height))
            anchors.append(NSPoint(x: other.minX - gridGutter - size.width, y: other.maxY - size.height))
            anchors.append(NSPoint(x: other.minX, y: other.maxY + gridGutter))
            anchors.append(NSPoint(x: minXBound, y: other.minY - gridGutter - size.height))
        }
        var bestPt: NSPoint? = nil
        var bestDist = CGFloat.greatestFiniteMagnitude
        for a in anchors {
            let pt = clamp(a)
            if !overlapsWithGap(NSRect(origin: pt, size: size), others: others) {
                let dist = hypot(pt.x - origin.x, pt.y - origin.y)
                if dist < bestDist {
                    bestDist = dist
                    bestPt = pt
                }
            }
        }
        return bestPt ?? candidate
    }

    private func packAllWidgetsTopLeft() {
        let screenFrame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let minXBound = screenFrame.minX + gridMargin
        let maxXBound = screenFrame.maxX - gridMargin
        let minYBound = screenFrame.minY + gridMargin
        let maxTopY = screenFrame.maxY - gridMargin

        // Sort: tallest/largest cards first (e.g. Kite Hub), then medium/wide cards, then 1×1 squares
        let ordered = enabledTypes.compactMap { type -> (String, WidgetInstance)? in
            guard let inst = widgets[type] else { return nil }
            return (type, inst)
        }.sorted { a, b in
            let areaA = a.1.panel.frame.width * a.1.panel.frame.height
            let areaB = b.1.panel.frame.width * b.1.panel.frame.height
            if abs(areaA - areaB) > 2000 { return areaA > areaB }
            return a.0 < b.0
        }

        var placed: [NSRect] = []
        // Candidate (leftX, topY) corners — starts at top-left corner of desktop
        var anchors: [(x: CGFloat, topY: CGFloat)] = [(minXBound, maxTopY)]

        for (type, inst) in ordered {
            let size = inst.panel.frame.size
            var bestOrigin: NSPoint? = nil
            var bestScoreTopY: CGFloat = -CGFloat.greatestFiniteMagnitude
            var bestScoreX: CGFloat = CGFloat.greatestFiniteMagnitude

            for a in anchors {
                let x = round(a.x)
                let y = round(a.topY - size.height)
                if x < minXBound - 1 || x + size.width > maxXBound + 1 { continue }
                if y < minYBound - 1 || y + size.height > maxTopY + 1 { continue }
                let rect = NSRect(x: x, y: y, width: size.width, height: size.height)
                if overlapsWithGap(rect, others: placed) { continue }

                // Prefer highest topY (closest to top), then leftmost x (tight top-left pack!)
                if a.topY > bestScoreTopY + 1 || (abs(a.topY - bestScoreTopY) <= 1 && x < bestScoreX) {
                    bestScoreTopY = a.topY
                    bestScoreX = x
                    bestOrigin = NSPoint(x: x, y: y)
                }
            }

            let chosen = bestOrigin ?? NSPoint(x: minXBound, y: max(minYBound, maxTopY - size.height))
            let placedRect = NSRect(origin: chosen, size: size)
            placed.append(placedRect)

            // Add tight 16pt neighbor anchors: directly right, directly below, and flush-left below
            anchors.append((placedRect.maxX + gridGutter, placedRect.maxY))
            anchors.append((placedRect.minX, placedRect.minY - gridGutter))
            anchors.append((minXBound, placedRect.minY - gridGutter))

            inst.panel.setFrameOrigin(chosen)
            savePosition(for: type, origin: chosen)
        }
    }

    @objc private func toggleSnapToGrid() {
        snapToGridEnabled.toggle()
        snapToGridItem?.state = snapToGridEnabled ? .on : .off
        UserDefaults.standard.set(snapToGridEnabled, forKey: "kiteSnapToGrid")
        if snapToGridEnabled {
            packAllWidgetsTopLeft()
        }
    }

    private func renderMenuBarStatus() {
        guard let btn = statusItem.button else { return }
        let st = lastFlightPayload
        btn.toolTip = st.tooltip
        if showFlightInMenuBar && st.isFlight && !st.origin.isEmpty && !st.dest.isEmpty {
            statusItem.length = NSStatusItem.variableLength
            btn.imagePosition = .imageOnly
            btn.title = ""
            btn.image = makeFlightMenuBarImage(
                origin: st.origin,
                dest: st.dest,
                progress: st.progress,
                clock: st.clock,
                landed: st.landed
            )
        } else {
            statusItem.length = NSStatusItem.squareLength
            btn.imagePosition = .imageOnly
            btn.title = ""
            btn.image = makeKiteMenuBarIcon()
        }
    }

    @objc private func toggleShowFlightInMenuBar() {
        showFlightInMenuBar.toggle()
        showFlightMenuBarItem?.state = showFlightInMenuBar ? .on : .off
        UserDefaults.standard.set(showFlightInMenuBar, forKey: "kiteShowFlightInMenuBar")
        renderMenuBarStatus()
    }

    @objc private func setDesktopMode() {
        isFloatingMode = false
        applyWindowLevelToAll()
    }

    @objc private func setFloatingMode() {
        isFloatingMode = true
        applyWindowLevelToAll()
    }

    @objc private func reloadAllWidgets() {
        for (type, inst) in widgets {
            inst.webView.load(URLRequest(url: widgetURL(for: type)))
        }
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
                for (type, inst) in widgets {
                    inst.webView.load(URLRequest(url: widgetURL(for: type, authFragment: fragment)))
                    inst.panel.orderFrontRegardless()
                }
            }
        }
    }

    nonisolated func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        let name = message.name
        let body = message.body
        let senderWebView = message.webView
        Task { @MainActor in
            if name == "kiteSpotlightClose" {
                self.spotlightPanel?.orderOut(nil)
                self.reloadAllWidgets()
            } else if name == "kiteGalleryAction", let dict = body as? [String: Any], let action = dict["action"] as? String {
                if action == "close" {
                    self.galleryPanel?.orderOut(nil)
                } else if action == "reset_positions" {
                    self.packAllWidgetsTopLeft()
                } else if action == "toggle", let type = dict["type"] as? String, let on = dict["enabled"] as? Bool {
                    if on {
                        if !self.enabledTypes.contains(type) {
                            self.enabledTypes.append(type)
                            self.persistEnabledTypes()
                        }
                        self.widgetsHidden = false
                        self.spawnWidget(type: type)
                        if self.snapToGridEnabled {
                            self.packAllWidgetsTopLeft()
                        }
                    } else {
                        self.enabledTypes.removeAll { $0 == type }
                        self.persistEnabledTypes()
                        self.removeWidget(type: type)
                        if self.snapToGridEnabled {
                            self.packAllWidgetsTopLeft()
                        }
                    }
                } else if action == "drag_spawn", let type = dict["type"] as? String, let spec = KITE_WIDGET_SPECS[type] {
                    if !self.enabledTypes.contains(type) {
                        self.enabledTypes.append(type)
                        self.persistEnabledTypes()
                    }
                    self.widgetsHidden = false
                    let mouse = NSEvent.mouseLocation
                    let spawnOrigin = NSPoint(
                        x: round(mouse.x - spec.width / 2),
                        y: round(mouse.y - spec.height / 2)
                    )
                    if let inst = self.spawnWidget(type: type, at: spawnOrigin) {
                        // Temporarily float above gallery while dragging onto desktop, then restore level!
                        inst.panel.level = .popUpMenu
                        inst.panel.orderFrontRegardless()
                        if let event = NSApp.currentEvent {
                            inst.panel.performDrag(with: event)
                        }
                        self.applyWindowLevel(to: inst.panel)
                        let finalOrigin = self.snapToGridEnabled
                            ? self.snapOriginToGrid(inst.panel.frame.origin, size: inst.panel.frame.size, excludingType: type)
                            : inst.panel.frame.origin
                        inst.panel.setFrameOrigin(finalOrigin)
                        self.savePosition(for: type, origin: finalOrigin)
                    }
                }
            } else if name == "kiteStartDrag" {
                if let wv = senderWebView,
                   let type = self.webViewToType[ObjectIdentifier(wv)],
                   let inst = self.widgets[type],
                   let event = NSApp.currentEvent {
                    inst.panel.performDrag(with: event)
                    if self.snapToGridEnabled {
                        let snapped = self.snapOriginToGrid(inst.panel.frame.origin, size: inst.panel.frame.size, excludingType: type)
                        inst.panel.setFrameOrigin(snapped)
                        self.savePosition(for: type, origin: snapped)
                    }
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
                var tooltipText = "Kite Widgets"

                if let dict = body as? [String: Any] {
                    isFlight = (dict["isFlight"] as? Bool) ?? false
                    origin = (dict["origin"] as? String) ?? ""
                    dest = (dict["dest"] as? String) ?? ""
                    if let p = dict["progress"] as? NSNumber {
                        progress = CGFloat(truncating: p)
                    }
                    clock = (dict["clock"] as? String) ?? ""
                    landed = (dict["landed"] as? Bool) ?? false
                    tooltipText = (dict["tooltip"] as? String) ?? "Kite Widgets"
                }

                self.lastFlightPayload = (isFlight, origin, dest, progress, clock, landed, tooltipText)
                self.renderMenuBarStatus()
            } else if name == "kiteResize", let dict = body as? [String: Any] {
                guard let wv = senderWebView,
                      let type = self.webViewToType[ObjectIdentifier(wv)],
                      let inst = self.widgets[type],
                      let hNum = dict["height"] as? NSNumber else { return }
                let newHeight = max(44, min(780, CGFloat(truncating: hNum)))
                let wNum = dict["width"] as? NSNumber
                let fallbackW = KITE_WIDGET_SPECS[type]?.width ?? 300
                let newWidth = max(140, min(420, CGFloat(truncating: wNum ?? NSNumber(value: Double(fallbackW)))))
                let oldFrame = inst.panel.frame
                if abs(oldFrame.height - newHeight) < 2 && abs(oldFrame.width - newWidth) < 2 {
                    return
                }
                let newX = self.snapToGridEnabled ? round(oldFrame.minX) : round(oldFrame.midX - newWidth / 2)
                let newY = round(oldFrame.maxY - newHeight)
                inst.panel.setFrame(NSRect(x: newX, y: newY, width: newWidth, height: newHeight), display: true, animate: false)
                let radius: CGFloat = newHeight <= 56 ? floor(newHeight / 2) : 28
                inst.glassView.maskImage = self.makeRoundedMaskImage(cornerRadius: radius)
                inst.glassView.layer?.cornerRadius = radius
                inst.panel.invalidateShadow()
                if self.snapToGridEnabled {
                    self.packAllWidgetsTopLeft()
                }
            }
        }
    }
}

let app = NSApplication.shared
let delegate = MainActor.assumeIsolated { KiteAppDelegate() }
app.delegate = delegate
app.run()
