// Kite Studio for Gemini — Content Script (gemini.google.com)
(() => {
  if (window.__KITE_GEMINI_EXT_LOADED__) return;
  window.__KITE_GEMINI_EXT_LOADED__ = true;

  const VALID_TABS = new Set(["overview", "my_day", "tasks", "academics", "flo", "prowrite"]);
  const iframeRegistry = new Map();
  let frameCounter = 0;

  function createStudioIframe(tab = "overview", isDrawer = false) {
    const safeTab = VALID_TABS.has(tab) ? tab : "overview";
    const frameId = `kite-frame-${++frameCounter}`;
    const iframe = document.createElement("iframe");
    iframe.src = chrome.runtime.getURL(
      `studio.html?tab=${encodeURIComponent(safeTab)}&frameId=${encodeURIComponent(frameId)}`
    );
    iframe.dataset.kiteFrameId = frameId;
    iframe.style.cssText = isDrawer
      ? "width:100%;height:100%;border:0;background:#080a0f;display:block;"
      : "width:100%;height:460px;min-height:320px;max-height:780px;border:1px solid rgba(255,255,255,0.10);border-radius:16px;background:#080a0f;display:block;margin:10px 0;box-shadow:0 12px 36px rgba(0,0,0,0.42);transition:height 0.18s ease;";
    iframeRegistry.set(frameId, iframe);
    return iframe;
  }

  function extractTabFromCodeText(rawText) {
    const trimmed = String(rawText || "").trim();
    if (!trimmed.startsWith("{")) return "overview";
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed.tab === "string" && VALID_TABS.has(parsed.tab)) {
        return parsed.tab;
      }
    } catch {
      // fallback
    }
    return "overview";
  }

  function scanForKiteTriggers() {
    // 1. Detect ```kite-ui fenced code blocks (Angular <code-block> or plain <pre><code>)
    const codeNodes = document.querySelectorAll("code-block, pre");
    for (const node of codeNodes) {
      if (node.dataset.kiteProcessed) continue;

      const text = (node.textContent || "").trim();
      const isKiteLang =
        /\bkite-ui\b/i.test(node.querySelector(".code-block-decoration, .language-label, span")?.textContent || "") ||
        Boolean(node.querySelector("code.language-kite-ui")) ||
        (text.startsWith("kite-ui") && text.includes("{"));

      const looksLikeKiteJson =
        text.includes('"kite_ui"') ||
        (isKiteLang && text.includes("{"));

      if (!isKiteLang && !looksLikeKiteJson) continue;

      node.dataset.kiteProcessed = "1";
      const codeEl = node.querySelector("code") || node;
      const tab = extractTabFromCodeText(codeEl.textContent || "");

      const hostWrap = document.createElement("div");
      hostWrap.className = "kite-inline-widget-host";
      hostWrap.appendChild(createStudioIframe(tab, false));

      node.style.display = "none";
      node.insertAdjacentElement("afterend", hostWrap);
    }

    // 2. Auto-detect Gemini's rendered "Kite Studio —" dashboard output from @Kite open_kite_studio
    const headings = document.querySelectorAll("h3, h2");
    for (const h of headings) {
      if (h.dataset.kiteProcessed) continue;
      const txt = (h.textContent || "").trim();
      if (!txt.includes("Kite Studio —")) continue;
      h.dataset.kiteProcessed = "1";

      const hostWrap = document.createElement("div");
      hostWrap.className = "kite-inline-widget-host";
      hostWrap.appendChild(createStudioIframe("overview", false));
      h.insertAdjacentElement("beforebegin", hostWrap);
    }
  }

  // Floating bottom-right "Kite" Drawer Toggle so you can open Kite Studio anytime on gemini.google.com
  function mountFloatingDrawer() {
    if (document.getElementById("kite-fab-root")) return;

    const root = document.createElement("div");
    root.id = "kite-fab-root";

    const fab = document.createElement("button");
    fab.type = "button";
    fab.textContent = "🪁 Kite Studio";
    fab.style.cssText =
      "position:fixed;right:20px;bottom:20px;z-index:2147483640;display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:999px;border:1px solid rgba(255,255,255,0.14);background:rgba(10,12,18,0.92);color:#f8fafc;font:600 12px/1 -apple-system,BlinkMacSystemFont,sans-serif;cursor:pointer;backdrop-filter:blur(12px);box-shadow:0 8px 28px rgba(0,0,0,0.45);";

    const drawer = document.createElement("div");
    drawer.style.cssText =
      "position:fixed;right:20px;bottom:64px;width:min(760px,calc(100vw - 40px));height:min(640px,calc(100vh - 100px));z-index:2147483640;border-radius:18px;border:1px solid rgba(255,255,255,0.14);background:#080a0f;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,0.65);display:none;";

    let mounted = false;
    fab.addEventListener("click", () => {
      const open = drawer.style.display === "block";
      if (open) {
        drawer.style.display = "none";
      } else {
        if (!mounted) {
          drawer.appendChild(createStudioIframe("overview", true));
          mounted = true;
        }
        drawer.style.display = "block";
      }
    });

    root.appendChild(drawer);
    root.appendChild(fab);
    document.body.appendChild(root);
  }

  // Handle resize + send-to-Gemini-composer messages from our extension iframes
  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "KITE_STUDIO_RESIZE" && data.frameId) {
      const iframe = iframeRegistry.get(data.frameId);
      if (iframe && typeof data.height === "number" && data.height > 120) {
        const clamped = Math.min(780, Math.max(300, Math.ceil(data.height) + 12));
        iframe.style.height = `${clamped}px`;
      }
    }

    if (data.type === "KITE_GEMINI_PROMPT" && typeof data.text === "string") {
      const editor = document.querySelector(
        'rich-textarea div[contenteditable="true"], div.ql-editor[contenteditable="true"], textarea'
      );
      if (editor) {
        editor.focus();
        if (editor.tagName === "TEXTAREA") {
          editor.value = data.text;
          editor.dispatchEvent(new Event("input", { bubbles: true }));
        } else {
          editor.textContent = data.text;
          editor.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
    }
  });

  // Debounced MutationObserver so we never block Gemini's main thread
  let scanTimer = null;
  const observer = new MutationObserver(() => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      requestAnimationFrame(scanForKiteTriggers);
    }, 220);
  });

  observer.observe(document.body, { childList: true, subtree: true });
  mountFloatingDrawer();
  scanForKiteTriggers();
})();
