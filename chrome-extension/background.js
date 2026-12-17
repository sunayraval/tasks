// Widgets for Gemini — Manifest V3 Service Worker
// Uses chrome.storage.session for a short 20s read cache so scrolled/re-mounted
// widgets paint instantaneously without flickering, invalidated on any write tool.

const READ_TOOLS = new Set([
  "open_kite_studio",
  "get_kite_overview",
  "check_canvas",
  "list_tasks",
  "get_my_day",
  "get_academics",
  "get_my_journey",
  "get_my_flo",
  "get_prowrite",
  "get_productivity_stats",
]);

async function callKiteMcp(mcpUrl, method, params) {
  const cleanUrl = String(mcpUrl || "").trim();
  if (!cleanUrl) {
    return {
      ok: false,
      error: "No Kite MCP URL configured. Click the Widgets for Gemini icon to paste your URL.",
    };
  }

  try {
    const resp = await fetch(cleanUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method,
        params: params || {},
      }),
    });

    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data) {
      return {
        ok: false,
        error: data?.error?.message || `HTTP ${resp.status} from Kite MCP`,
      };
    }
    if (data.error) {
      return { ok: false, error: data.error.message || "MCP error" };
    }
    return { ok: true, result: data.result };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error calling Kite MCP",
    };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message?.type === "KITE_MCP_CALL") {
      const { kiteMcpUrl = "" } = await chrome.storage.local.get("kiteMcpUrl");
      const toolName = String(message.toolName || "");
      const args = message.args || {};

      // Fast 20s session cache for initial studio reads (prevents flicker on scroll remounts)
      if (READ_TOOLS.has(toolName) && chrome.storage?.session) {
        const cached = await chrome.storage.session.get("wfgSnapshotCache");
        const entry = cached?.wfgSnapshotCache;
        if (
          entry &&
          entry.url === kiteMcpUrl &&
          Date.now() - entry.ts < 20000 &&
          entry.res?.ok
        ) {
          sendResponse(entry.res);
          return;
        }
      }

      const res = await callKiteMcp(kiteMcpUrl, "tools/call", {
        name: toolName,
        arguments: args,
      });

      if (chrome.storage?.session) {
        if (res.ok && res.result?.structuredContent?.workspace) {
          await chrome.storage.session.set({
            wfgSnapshotCache: { url: kiteMcpUrl, ts: Date.now(), res },
          });
        } else if (!READ_TOOLS.has(toolName)) {
          await chrome.storage.session.remove("wfgSnapshotCache");
        }
      }

      sendResponse(res);
      return;
    }

    if (message?.type === "KITE_TEST_CONNECTION") {
      const url = String(message.url || "").trim();
      const initRes = await callKiteMcp(url, "initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "widgets-for-gemini", version: "1.1.0" },
      });
      if (!initRes.ok) {
        sendResponse(initRes);
        return;
      }
      const toolsRes = await callKiteMcp(url, "tools/list", {});
      const toolCount = Array.isArray(toolsRes.result?.tools)
        ? toolsRes.result.tools.length
        : 0;
      sendResponse({
        ok: true,
        serverVersion: initRes.result?.serverInfo?.version || "3.0.0",
        toolCount,
      });
      return;
    }

    sendResponse({ ok: false, error: "Unknown message type" });
  })();
  return true;
});
