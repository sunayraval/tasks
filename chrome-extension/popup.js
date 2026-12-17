const GEMINI_SAVED_INFO_RULE = `Whenever you use @Kite tools or I ask to see my Kite dashboard, tasks, My Day schedule, Canvas grades, study vault, or ProWrite essays, append this exact fenced code block at the end of your reply (pick tab: "overview", "my_day", "tasks", "academics", "flo", or "prowrite") so my Kite Studio Chrome extension renders the live interactive widget inline:
\`\`\`kite-ui
{"tab": "overview"}
\`\`\``;

const urlInput = document.getElementById("mcp-url");
const saveBtn = document.getElementById("save-btn");
const copyRuleBtn = document.getElementById("copy-rule-btn");
const statusEl = document.getElementById("status");
const badgeEl = document.getElementById("badge");

function setBadge(text, cls) {
  badgeEl.textContent = text;
  badgeEl.className = cls ? `pill ${cls}` : "pill";
}

async function init() {
  const { kiteMcpUrl = "" } = await chrome.storage.local.get("kiteMcpUrl");
  if (kiteMcpUrl) {
    urlInput.value = kiteMcpUrl;
    setBadge("Saved", "ok");
  }
}

saveBtn.addEventListener("click", async () => {
  const url = urlInput.value.trim();
  if (!url) {
    statusEl.textContent = "Paste your https://kite.sunayraval.com/api/mcp/kt_mcp_... URL first.";
    return;
  }
  statusEl.textContent = "Testing Kite MCP connection…";
  setBadge("Testing…", "");
  await chrome.storage.local.set({ kiteMcpUrl: url });

  const res = await chrome.runtime.sendMessage({
    type: "KITE_TEST_CONNECTION",
    url,
  });

  if (res?.ok) {
    setBadge(`v${res.serverVersion} · ${res.toolCount} tools`, "ok");
    statusEl.textContent = "Connected! Reload gemini.google.com to use live interactive Kite widgets.";
  } else {
    setBadge("Error", "err");
    statusEl.textContent = res?.error || "Could not connect to Kite MCP.";
  }
});

copyRuleBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(GEMINI_SAVED_INFO_RULE);
    statusEl.textContent = "Copied! Paste into gemini.google.com → Settings → Instructions for Gemini.";
  } catch {
    statusEl.textContent = "Could not access clipboard.";
  }
});

init();
