// Kite Studio for Gemini — Content Script (gemini.google.com)
// Renders localized single-purpose Kite UI blocks wherever Gemini outputs ❖🪁[block]🪁❖
// (plus keeps the floating Kite Studio drawer in the bottom-right corner).
(() => {
  if (window.__KITE_GEMINI_EXT_LOADED__) return;
  window.__KITE_GEMINI_EXT_LOADED__ = true;

  const VALID_BLOCKS = new Set([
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
  ]);

  const MARKER_RE = /❖🪁\[([^\]]+)\]🪁❖/g;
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
    const frameId = `kite-frame-${++frameCounter}`;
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
      : "width:100%;height:260px;min-height:92px;max-height:760px;border:0;border-radius:16px;background:transparent;display:block;margin:8px 0;transition:height 0.16s ease;";
    iframeRegistry.set(frameId, iframe);
    return iframe;
  }

  function scanForInlineMarkers() {
    // 1) Scan paragraphs, list items, divs inside Gemini responses for ❖🪁[block|k=v]🪁❖
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const val = node.nodeValue || "";
          if (!val.includes("❖🪁[") || !val.includes("]🪁❖")) {
            return NodeFilter.FILTER_REJECT;
          }
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          // Never replace inside the user's editable composer / input
          if (parent.closest('[contenteditable="true"], textarea, input')) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    const matches = [];
    let cur;
    while ((cur = walker.nextNode())) {
      matches.push(cur);
    }

    for (const textNode of matches) {
      const parent = textNode.parentNode;
      if (!parent) continue;
      const text = textNode.nodeValue || "";
      MARKER_RE.lastIndex = 0;
      let lastIdx = 0;
      let m;
      const frag = document.createDocumentFragment();
      let replacedAny = false;

      while ((m = MARKER_RE.exec(text)) !== null) {
        const spec = parseBlockSpec(m[1]);
        if (!spec) continue;
        replacedAny = true;
        if (m.index > lastIdx) {
          frag.appendChild(document.createTextNode(text.slice(lastIdx, m.index)));
        }
        const wrap = document.createElement("div");
        wrap.className = "kite-inline-widget-host";
        wrap.appendChild(createBlockIframe(spec.block, spec.params, false));
        frag.appendChild(wrap);
        lastIdx = m.index + m[0].length;
      }

      if (replacedAny) {
        if (lastIdx < text.length) {
          frag.appendChild(document.createTextNode(text.slice(lastIdx)));
        }
        parent.replaceChild(frag, textNode);
      }
    }

    // 2) Fallback: also catch legacy ```kite-ui / Code snippet blocks if Gemini ever outputs one
    const codeNodes = document.querySelectorAll("code-block, pre");
    for (const node of codeNodes) {
      if (node.dataset.kiteProcessed) continue;
      if (node.tagName === "PRE" && node.closest("code-block")) continue;
      const codeEl = node.querySelector("code") || node;
      const raw = (codeEl.textContent || "").trim();
      if (!raw || raw.length > 180) continue;

      // Check if it contains a ❖🪁[...]🪁❖ marker inside a code block or bare block name
      let spec = null;
      const markerInside = raw.match(/❖🪁\[([^\]]+)\]🪁❖/);
      if (markerInside) {
        spec = parseBlockSpec(markerInside[1]);
      } else {
        const headerEl = node.querySelector(".code-block-decoration span, .language-label, .header span");
        const headerText = (headerEl?.textContent || "").trim().toLowerCase();
        if (!headerText || headerText === "code snippet" || headerText.includes("kite")) {
          spec = parseBlockSpec(raw);
        }
      }
      if (!spec) continue;

      node.dataset.kiteProcessed = "1";
      const wrap = document.createElement("div");
      wrap.className = "kite-inline-widget-host";
      wrap.appendChild(createBlockIframe(spec.block, spec.params, false));
      node.style.display = "none";
      node.insertAdjacentElement("afterend", wrap);
    }
  }

  // Subtle floating bottom-right full Kite Studio drawer
  function mountFloatingDrawer() {
    if (document.getElementById("kite-fab-root")) return;
    const root = document.createElement("div");
    root.id = "kite-fab-root";

    const fab = document.createElement("button");
    fab.type = "button";
    fab.textContent = "🪁 Kite";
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
        const clamped = Math.min(760, Math.max(84, Math.ceil(data.height) + 6));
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
      requestAnimationFrame(scanForInlineMarkers);
    }, 200);
  });

  observer.observe(document.body, { childList: true, subtree: true });
  mountFloatingDrawer();
  scanForInlineMarkers();
})();
