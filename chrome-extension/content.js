// Widgets for Gemini — Content Script (gemini.google.com)
// Non-destructive Angular-safe mounting: hides the marker element instead of
// mutating its children, mounts a sibling .wfg-host wrapper, and self-heals if
// Angular recycles DOM nodes on scroll.
(() => {
  if (window.__WIDGETS_FOR_GEMINI_LOADED__) return;
  window.__WIDGETS_FOR_GEMINI_LOADED__ = true;

  const VALID_BLOCKS = new Set([
    "flight",
    "tasks",
    "due",
    "canvas",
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
    "timer",
    "stopwatch",
    "checklist",
    "counter",
    "unit",
    "quiz",
    "breathe",
    "decision",
  ]);

  const MARKER_RE = /❖\s*🪁\uFE0F?\s*\[([^\]]+)\]\s*🪁\uFE0F?\s*❖/g;
  const iframeRegistry = new Map();
  const heightMemory = new Map(); // specKey -> last known height (prevents scroll jump/flicker)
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
    const specKey = qs.toString();
    qs.set("frameId", frameId);

    const rememberedHeight = heightMemory.get(specKey) || 220;
    const iframe = document.createElement("iframe");
    iframe.src = chrome.runtime.getURL(`studio.html?${qs.toString()}`);
    iframe.loading = "eager";
    iframe.dataset.kiteFrameId = frameId;
    iframe.dataset.wfgSpecKey = specKey;
    iframe.style.cssText = isDrawer
      ? "width:100%;height:100%;border:0;background:#080a0f;display:block;"
      : `width:100%;max-width:100%;height:${rememberedHeight}px;min-height:84px;max-height:760px;border:0;border-radius:16px;background:transparent;display:block;margin:0;padding:0;box-sizing:border-box;contain:layout style;`;
    iframeRegistry.set(frameId, iframe);
    return iframe;
  }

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

  function computeAlignedHostStyle(anchorEl) {
    const parent = anchorEl.parentElement;
    if (!parent) {
      return "display:block;width:100%;max-width:760px;margin:10px auto;padding:0;box-sizing:border-box;";
    }
    const parentRect = parent.getBoundingClientRect();
    // Measure anchorEl (if visible) or a visible sibling paragraph/heading in the same message
    let refEl = anchorEl;
    let refRect = refEl.getBoundingClientRect();
    if (refRect.width < 120 || refRect.width >= parentRect.width - 4) {
      const sib =
        Array.from(parent.children).find(
          (c) =>
            c !== anchorEl &&
            !c.classList.contains("wfg-host") &&
            /^(P|H1|H2|H3|H4|UL|OL)$/.test(c.tagName) &&
            c.getBoundingClientRect().width > 120
        ) || null;
      if (sib) {
        refEl = sib;
        refRect = sib.getBoundingClientRect();
      }
    }

    if (refRect.width > 200 && refRect.width < parentRect.width - 12) {
      const leftGap = Math.max(0, Math.round(refRect.left - parentRect.left));
      const rightGap = Math.max(0, Math.round(parentRect.right - refRect.right));
      const widthPx = Math.round(refRect.width);
      if (Math.abs(leftGap - rightGap) <= 48) {
        return `display:block;width:100%;max-width:${widthPx}px;margin:10px auto;padding:0;box-sizing:border-box;`;
      }
      return `display:block;width:100%;max-width:${widthPx}px;margin:10px 0 10px ${leftGap}px;padding:0;box-sizing:border-box;`;
    }

    return "display:block;width:100%;max-width:760px;margin:10px auto;padding:0;box-sizing:border-box;";
  }
  function hasMountedSibling(el) {
    const next = el.nextElementSibling;
    return Boolean(next && next.classList.contains("wfg-host") && next.querySelector("iframe"));
  }

  function scanForWidgets() {
    // 1) Non-destructive element-level scan (self-heals if Angular recycles DOM on scroll)
    const candidates = document.querySelectorAll("p, li, div, span, code-block, pre");
    for (const el of candidates) {
      if (el.closest('[contenteditable="true"], textarea, input, .wfg-host')) continue;
      if (hasMountedSibling(el)) continue;

      const rawText = getNormalizedText(el);
      if (!rawText.includes("❖") || !rawText.includes("[") || !hasMarker(rawText)) {
        continue;
      }

      // Only act on the INNERMOST element containing the full marker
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
        if (spec) foundSpecs.push(spec);
      }
      if (foundSpecs.length === 0) continue;

      // Anchor on the parent <p> if this is an inline <span> inside a pure-marker paragraph
      const leftoverText = rawText.replace(MARKER_RE, "").trim();
      let anchorEl = el;
      if (
        !leftoverText &&
        el.tagName === "SPAN" &&
        el.parentElement &&
        el.parentElement.tagName === "P" &&
        !getNormalizedText(el.parentElement).replace(MARKER_RE, "").trim()
      ) {
        anchorEl = el.parentElement;
        if (hasMountedSibling(anchorEl)) continue;
      }

      const hostStyle = computeAlignedHostStyle(anchorEl);
      if (!leftoverText) {
        anchorEl.style.display = "none";
      } else if (!el.dataset.wfgProseCleaned) {
        // Hide only the marker text if mixed with prose by scrubbing text nodes safely
        el.dataset.wfgProseCleaned = "1";
        for (const child of Array.from(el.childNodes)) {
          if (child.nodeType === Node.TEXT_NODE && child.nodeValue) {
            child.nodeValue = child.nodeValue.replace(MARKER_RE, "").trim();
          }
        }
      }

      const wrap = document.createElement("div");
      wrap.className = "wfg-host";
      wrap.style.cssText = hostStyle;
      for (const spec of foundSpecs) {
        wrap.appendChild(createBlockIframe(spec.block, spec.params, false));
      }
      anchorEl.insertAdjacentElement("afterend", wrap);
    }

    // 2) Fallback: ```kite-ui / Code snippet blocks with bare block name
    const codeNodes = document.querySelectorAll("code-block, pre");
    for (const node of codeNodes) {
      if (node.tagName === "PRE" && node.closest("code-block")) continue;
      if (hasMountedSibling(node)) continue;
      const codeEl = node.querySelector("code") || node;
      const raw = (codeEl.textContent || "").trim();
      if (!raw || raw.length > 180) continue;

      const headerEl = node.querySelector(".code-block-decoration span, .language-label, .header span");
      const headerText = (headerEl?.textContent || "").trim().toLowerCase();
      if (headerText && headerText !== "code snippet" && !headerText.includes("kite")) continue;

      const spec = parseBlockSpec(raw);
      if (!spec) continue;

      node.style.display = "none";
      const wrap = document.createElement("div");
      wrap.className = "wfg-host";
      wrap.style.cssText = "width:100%;margin:6px 0;";
      wrap.appendChild(createBlockIframe(spec.block, spec.params, false));
      node.insertAdjacentElement("afterend", wrap);
    }

    // Prune disconnected iframes from registry to keep memory tiny
    for (const [id, frame] of iframeRegistry.entries()) {
      if (!frame.isConnected) iframeRegistry.delete(id);
    }
  }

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
        if (iframe.dataset.wfgSpecKey) {
          heightMemory.set(iframe.dataset.wfgSpecKey, clamped);
        }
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
  const scheduleScan = () => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      requestAnimationFrame(scanForWidgets);
    }, 180);
  };

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  // Also self-heal after scroll settles in case Gemini virtualizes offscreen messages
  window.addEventListener("scroll", scheduleScan, { passive: true, capture: true });

  mountFloatingDrawer();
  scanForWidgets();
})();
