// Kite Studio for Gemini — Manifest V3 Service Worker (stateless, storage-backed)

async function callKiteMcp(mcpUrl, method, params) {
  const cleanUrl = String(mcpUrl || "").trim();
  if (!cleanUrl) {
    return {
      ok: false,
      error: "No Kite MCP URL configured. Click the Kite extension icon to paste your URL.",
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
      const res = await callKiteMcp(kiteMcpUrl, "tools/call", {
        name: message.toolName,
        arguments: message.args || {},
      });
      sendResponse(res);
      return;
    }

    if (message?.type === "KITE_TEST_CONNECTION") {
      const url = String(message.url || "").trim();
      const initRes = await callKiteMcp(url, "initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "kite-gemini-extension", version: "1.0.0" },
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
