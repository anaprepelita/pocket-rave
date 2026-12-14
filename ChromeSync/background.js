"use strict";
const PUBLIC_ORIGINS = new Set([
  "https://pocketrave.ana-prepelita.workers.dev",
  "https://pocketrave-anabanana.ana-prepelita.workers.dev",
  "https://late-dream-1467.ana-prepelita.workers.dev",
  "https://pocket-rave-ana.rollinglamb128.chatgpt.site",
]);
let selectionAttempt = 0;
const endpoint = "http://127.0.0.1:8765/api/playback";
async function badge(tabId, text, title) {
  await chrome.action.setBadgeText({ tabId, text });
  if (title) await chrome.action.setTitle({ tabId, title });
}
async function forward(payload) {
  const session = await chrome.storage.session.get("publicSeenAt");
  if (Date.now() - (session.publicSeenAt || 0) < 15000) return;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Pocket-Rave-Extension": chrome.runtime.id,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) throw Error("Serverul local nu acceptă datele.");
}
function sanitizePlayback(input) {
  if (input?.active === false) return { active: false };
  if (
    input?.active !== true ||
    !Number.isFinite(input.position) ||
    input.position < 0 ||
    input.position > 604800 ||
    !Number.isFinite(input.duration) ||
    input.duration < 0 ||
    input.duration > 604800 ||
    !Number.isFinite(input.rate) ||
    input.rate < 0.0625 ||
    input.rate > 16 ||
    typeof input.paused !== "boolean"
  )
    return null;
  const text = (value) =>
    String(value || "")
      .replace(/[\u0000-\u001f]/g, "")
      .slice(0, 300);
  const now = Date.now();
  return {
    active: true,
    position: input.position,
    duration: input.duration,
    rate: input.rate,
    paused: input.paused,
    title: text(input.title),
    artist: text(input.artist),
    site: text(input.site),
    videoId: /^[A-Za-z0-9_-]{11}$/.test(input.videoId || "") ? input.videoId : "",
    ad: input.ad === true,
    sampledAt:
      Number.isFinite(input.sampledAt) && Math.abs(now - input.sampledAt) < 5000
        ? input.sampledAt
        : now,
    receivedAt: now,
  };
}
async function readSelectedPlayback() {
  await chrome.storage.session.set({ publicSeenAt: Date.now() });
  const session = await chrome.storage.session.get([
    "activeTabId",
    "playbackState",
    "playbackTabId",
  ]);
  const state = session.playbackState;
  if (!Number.isInteger(session.activeTabId))
    return { active: false, reason: "NO_SOURCE", extensionReady: true };
  if (session.playbackTabId !== session.activeTabId || !state?.active)
    return { active: false, reason: "NO_PLAYER", extensionReady: true };
  if (Date.now() - state.receivedAt >= 5000)
    return { active: false, reason: "EXPIRED", extensionReady: true };
  return { ...state, extensionReady: true };
}
async function stopSelected(id) {
  await chrome.storage.session.remove(["activeTabId", "playbackState", "playbackTabId"]);
  try {
    await badge(id, "", "Sincronizează fila muzicii cu Pocket Rave");
  } catch {}
  try {
    await chrome.tabs.sendMessage(id, { type: "RAVE_STOP" });
  } catch {}
  try {
    await forward({ active: false });
  } catch {}
}
chrome.action.onClicked.addListener(async (tab) => {
  let url;
  try {
    url = new URL(tab.url);
  } catch {}
  if (
    !Number.isInteger(tab.id) ||
    !url ||
    !["https:", "http:"].includes(url.protocol) ||
    ["127.0.0.1", "localhost"].includes(url.hostname) ||
    PUBLIC_ORIGINS.has(url.origin)
  ) {
    if (Number.isInteger(tab.id))
      await badge(tab.id, "?", "Deschide fila cu melodia, apoi apasă extensia.");
    return;
  }
  const attempt = ++selectionAttempt;
  const session = await chrome.storage.session.get("activeTabId");
  if (session.activeTabId === tab.id) {
    try {
      const answer = await chrome.tabs.sendMessage(tab.id, {
        type: "RAVE_PING",
      });
      if (answer?.running) {
        await stopSelected(tab.id);
        return;
      }
    } catch {}
  } else if (Number.isInteger(session.activeTabId)) await stopSelected(session.activeTabId);
  await chrome.storage.session.set({ activeTabId: tab.id });
  try {
    await badge(tab.id, "...", "Aștept datele playerului din această filă.");
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"],
    });
  } catch {
    const current = await chrome.storage.session.get("activeTabId");
    if (current.activeTabId === tab.id && attempt === selectionAttempt) {
      await chrome.storage.session.remove(["activeTabId", "playbackState", "playbackTabId"]);
      await badge(tab.id, "ERR", "Nu am putut citi playerul din această filă.");
    }
  }
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type === "RAVE_PAGE_GET_PLAYBACK") {
    let origin;
    try {
      origin = new URL(sender.url || sender.tab?.url).origin;
    } catch {
      return;
    }
    if (
      sender.id !== chrome.runtime.id ||
      !sender.tab ||
      sender.frameId !== 0 ||
      !PUBLIC_ORIGINS.has(origin)
    )
      return;
    readSelectedPlayback().then(reply, () =>
      reply({ active: false, reason: "READ_FAILED", extensionReady: true }),
    );
    return true;
  }
  if (
    message?.type !== "RAVE_PLAYBACK" ||
    sender.id !== chrome.runtime.id ||
    !sender.tab ||
    sender.frameId !== 0
  )
    return;
  (async () => {
    const session = await chrome.storage.session.get("activeTabId");
    if (sender.tab.id !== session.activeTabId) return { ok: false };
    const payload = sanitizePlayback(message.payload);
    if (!payload) return { ok: false };
    await chrome.storage.session.set({
      playbackState: payload,
      playbackTabId: sender.tab.id,
    });
    const current = await chrome.storage.session.get("activeTabId");
    if (current.activeTabId !== sender.tab.id) return { ok: false };
    await badge(
      sender.tab.id,
      payload.active ? "ON" : "?",
      "Pocket Rave: " +
        (payload.active ? "sincronizare activă" : "nu găsesc un player audio/video"),
    );
    try {
      await forward(payload);
    } catch {}
    return { ok: true };
  })().then(reply, () => reply({ ok: false }));
  return true;
});
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  let origin;
  try {
    origin = new URL(sender.url).origin;
  } catch {
    return;
  }
  if (
    !PUBLIC_ORIGINS.has(origin) ||
    (sender.frameId !== undefined && sender.frameId !== 0) ||
    message?.type !== "RAVE_GET_PLAYBACK"
  )
    return;
  readSelectedPlayback().then(reply, () =>
    reply({ active: false, reason: "READ_FAILED", extensionReady: true }),
  );
  return true;
});
chrome.tabs.onRemoved.addListener(async (id) => {
  const session = await chrome.storage.session.get("activeTabId");
  if (session.activeTabId === id) await stopSelected(id);
});
