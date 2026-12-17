// Widgets for Gemini — Content Script (gemini.google.com)
// Detects ❖🪁[block|key=val]🪁❖ markers even when Gemini splits emojis across DOM spans/imgs,
// and replaces them inline with crisp, auto-resizing localized interactive widgets.
(() => {
  if (window.__WIDGETS_FOR_GEMINI_LOADED__) return;
  window.__WIDGETS_FOR_GEMINI_LOADED__ = true;

  const VALID_BLOCKS = new Set([
    // Kite MCP workspace blocks
    "flight",
    "tasks",
    "my_day",
    "grades",
    "exams",
    "flashcards",
    "prowrite",
    "journey",
    "stats",
    "overview",
    "academics",
    "flo",
    // Everyday standalone interactive widgets
    "timer",
    "stopwatch",
    "checklist",
    "counter",
    "unit",
    "quiz",
    "breathe",
    "decision",
  ]);

  // Match ❖🪁[...]🪁❖ even if invisible variation selectors (FE0F) or spaces sneak in
  const MARKER_RE = /❖\s*🪁\uFE0F?\s*\[([^\]]+)\]\s*🪁\uFE0F?\s*❖/g;
  const iframeRegistry = new Map();
  let frameCounter = 0;

  function parseBlockSpec(specStr) {
    const parts = String(specStr || "")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return null;
    const block = parts[0].toLowerCase().replace(/\s+/g, "_");
    if (!VALID_BLOCKS.has(block)) return null;
    const params = {};
    for (let i = 1; i < parts.length; i++) {
      const eq = parts[i].indexOf("=");
      if (eq > 0) {
        params[parts[i].slice(0, eq).trim().toLowerCase()] = parts[i].slice(eq + 1).trim();
      }
    }
    return { block, params };
  }

  function createBlockIframe(block, params = {}, isDrawer = false) {
    const frameId = `wfg-frame-${++frameCounter}`;
    const qs = new URLSearchParams();
    if (isDrawer) {
      qs.set("tab", "overview");
    } else {
      qs.set("block", block);
      for (const [k, v] of Object.entries(params)) {
        if (v) qs.set(k, v);
      }
    }
    qs.set("frameId", frameId);

    const iframe = document.createElement("iframe");
    iframe.src = chrome.runtime.getURL(`studio.html?${qs.toString()}`);
    iframe.dataset.kiteFrameId = frameId;
    iframe.style.cssText = isDrawer
      ? "width:100%;height:100%;border:0;background:#080a0f;display:block;"
      : "width:100%;height:240px;min-height:84px;max-height:760px;border:0;border-radius:16px;background:transparent;display:block;margin:8px 0;transition:height 0.16s ease;";
    iframeRegistry.set(frameId, iframe);
    return iframe;
  }

  // Extract visible text including <img alt="🪁"> emojis if Gemini replaces emoji with img tags
  function getNormalizedText(el) {
    let out = "";
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        out += child.nodeValue || "";
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName === "IMG") {
          out += child.getAttribute("alt") || "";
        } else {
          out += getNormalizedText(child);
        }
      }
    }
    return out;
  }

  function hasMarker(str) {
    MARKER_RE.lastIndex = 0;
    return MARKER_RE.test(str);
  }

  function scanForWidgets() {
    // 1) Element-level scan: handles split text nodes, <span> wrappers, and <img alt="🪁">!
    const candidates = document.querySelectorAll("p, li, div, span, code-block, pre");
    for (const el of candidates) {
      if (el.dataset.wfgProcessed) continue;
      if (el.closest('[contenteditable="true"], textarea, input, .wfg-host')) continue;

      const rawText = getNormalizedText(el);
      if (!rawText.includes("❖") || !rawText.includes("[") || !hasMarker(rawText)) {
        continue;
      }

      // Only act on the INNERMOST element that contains the full marker
      let childHasFullMarker = false;
      for (const child of el.children) {
        if (hasMarker(getNormalizedText(child))) {
          childHasFullMarker = true;
          break;
        }
      }
      if (childHasFullMarker) continue;

      MARKER_RE.lastIndex = 0;
      const foundSpecs = [];
      let m;
      while ((m = MARKER_RE.exec(rawText)) !== null) {
        const spec = parseBlockSpec(m[1]);
        if (spec) foundSpecs.push({ raw: m[0], spec });
      }
      if (foundSpecs.length === 0) continue;

      el.dataset.wfgProcessed = "1";

      // Check if the element is basically just the marker(s) (most common case!)
      const leftoverText = rawText.replace(MARKER_RE, "").trim();
      if (!leftoverText) {
        el.replaceChildren();
        el.classList.add("wfg-host");
        for (const item of foundSpecs) {
          el.appendChild(createBlockIframe(item.spec.block, item.spec.params, false));
        }
      } else {
        // Mixed paragraph: keep the prose text and mount widgets cleanly right underneath
        const cleanProse = rawText.replace(MARKER_RE, "").replace(/\s{2,}/g, " ").trim();
        el.textContent = cleanProse;
        const wrap = document.createElement("div");
        wrap.className = "wfg-host";
        for (const item of foundSpecs) {
          wrap.appendChild(createBlockIframe(item.spec.block, item.spec.params, false));
        }
        el.insertAdjacentElement("afterend", wrap);
      }
    }

    // 2) Fallback: also catch ```kite-ui / Code snippet blocks with bare block name
    const codeNodes = document.querySelectorAll("code-block, pre");
    for (const node of codeNodes) {
      if (node.dataset.wfgProcessed) continue;
      if (node.tagName === "PRE" && node.closest("code-block")) continue;
      const codeEl = node.querySelector("code") || node;
      const raw = (codeEl.textContent || "").trim();
      if (!raw || raw.length > 180) continue;

      const headerEl = node.querySelector(".code-block-decoration span, .language-label, .header span");
      const headerText = (headerEl?.textContent || "").trim().toLowerCase();
      if (headerText && headerText !== "code snippet" && !headerText.includes("kite")) continue;

      const spec = parseBlockSpec(raw);
      if (!spec) continue;

      node.dataset.wfgProcessed = "1";
      const wrap = document.createElement("div");
      wrap.className = "wfg-host";
      wrap.appendChild(createBlockIframe(spec.block, spec.params, false));
      node.style.display = "none";
      node.insertAdjacentElement("afterend", wrap);
    }
  }

  // Subtle floating bottom-right full Kite Studio drawer
  function mountFloatingDrawer() {
    if (document.getElementById("wfg-fab-root")) return;
    const root = document.createElement("div");
    root.id = "wfg-fab-root";

    const fab = document.createElement("button");
    fab.type = "button";
    fab.textContent = "❖ Widgets";
    fab.style.cssText =
      "position:fixed;right:20px;bottom:20px;z-index:2147483640;display:inline-flex;align-items:center;gap:6px;padding:8px 13px;border-radius:999px;border:1px solid rgba(255,255,255,0.14);background:rgba(10,12,18,0.92);color:#f8fafc;font:600 12px/1 -apple-system,BlinkMacSystemFont,sans-serif;cursor:pointer;backdrop-filter:blur(12px);box-shadow:0 8px 28px rgba(0,0,0,0.45);";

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
          drawer.appendChild(createBlockIframe("overview", {}, true));
          mounted = true;
        }
        drawer.style.display = "block";
      }
    });

    root.appendChild(drawer);
    root.appendChild(fab);
    document.body.appendChild(root);
  }

  window.addEventListener("message", (event) => {
    const data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "KITE_STUDIO_RESIZE" && data.frameId) {
      const iframe = iframeRegistry.get(data.frameId);
      if (iframe && typeof data.height === "number" && data.height > 40) {
        const clamped = Math.min(760, Math.max(84, Math.ceil(data.height) + 8));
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

  let scanTimer = null;
  const observer = new MutationObserver(() => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      requestAnimationFrame(scanForWidgets);
    }, 180);
  });

  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  mountFloatingDrawer();
  scanForWidgets();
})();
