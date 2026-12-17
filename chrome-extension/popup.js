const GEMINI_SAVED_INFO_RULE = `When I ask about my tasks, schedule, grades, exams, study notes, essays, or journeys, use my connected Kite app automatically and check my Kite rules first. Whenever an interactive visual widget would help (for Kite data, recipes/timers, checklists, unit conversions, quizzes, stopwatches, or breathing), call list_ui_blocks to see available widgets and place the exact marker on its own line right where it belongs.`;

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
