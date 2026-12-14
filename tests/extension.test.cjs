"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  folder = path.join(root, "ChromeSync");
const manifest = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8"));
const config = JSON.parse(fs.readFileSync(path.join(root, "extension-config.json"), "utf8"));
const crypto = require("node:crypto");
const expected = Array.from(
  crypto
    .createHash("sha256")
    .update(Buffer.from(manifest.key, "base64"))
    .digest("hex")
    .slice(0, 32),
  (c) => String.fromCharCode(97 + parseInt(c, 16)),
).join("");
assert.equal(config.extensionId, expected);
assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "storage"]);
assert.deepEqual(manifest.host_permissions, ["http://127.0.0.1:8765/*"]);
assert.ok(!JSON.stringify(manifest).includes("<all_urls>"));
assert.deepEqual(manifest.content_scripts, [
  {
    matches: manifest.externally_connectable.matches,
    js: ["page-bridge.js"],
    run_at: "document_start",
  },
]);
const content = fs.readFileSync(path.join(folder, "content.js"), "utf8"),
  background = fs.readFileSync(path.join(folder, "background.js"), "utf8");
new vm.Script(content);
new vm.Script(background);
async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}
(async () => {
  let timerCallback = null,
    ad = false,
    hasMedia = true;
  const messages = [],
    events = new Map(),
    media = {
      currentTime: 12.4,
      duration: 240,
      paused: false,
      ended: false,
      seeking: false,
      readyState: 4,
      muted: false,
      volume: 1,
      playbackRate: 1,
    };
  const contentScope = vm.createContext({
    document: {
      title: "Test Song - YouTube",
      querySelector(selector) {
        if (selector === "video.html5-main-video") return hasMedia ? media : null;
        if (selector === ".html5-video-player.ad-showing") return ad ? {} : null;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener: (name, fn) => events.set(name, fn),
      removeEventListener: (name) => events.delete(name),
    },
    navigator: {
      mediaSession: { metadata: { title: "Test Song", artist: "Test Artist" } },
    },
    location: {
      hostname: "www.youtube.com",
      href: "https://www.youtube.com/watch?v=abcdefghijk&privateToken=NOT_SENT",
    },
    URL,
    setInterval: (fn) => {
      timerCallback = fn;
      return 1;
    },
    clearInterval() {
      timerCallback = null;
    },
    chrome: {
      runtime: {
        id: expected,
        sendMessage: async (message) => {
          messages.push(message);
          return { ok: true };
        },
        onMessage: {
          addListener: (fn) => {
            contentScope.messageListener = fn;
          },
        },
      },
    },
  });
  vm.runInContext(content, contentScope);
  await flush();
  assert.equal(messages.at(-1).payload.position, 12.4);
  assert.equal(messages.at(-1).payload.title, "Test Song");
  assert.equal(messages.at(-1).payload.artist, "Test Artist");
  assert.equal(
    messages.at(-1).payload.duration,
    240,
    "The extension reads total duration from the media player",
  );
  assert.equal(messages.at(-1).payload.videoId, "abcdefghijk");
  assert.ok(!JSON.stringify(messages).includes("privateToken"));
  media.paused = true;
  media.currentTime = 20;
  events.get("pause")();
  await flush();
  assert.equal(messages.at(-1).payload.paused, true);
  assert.equal(messages.at(-1).payload.position, 20);
  media.currentTime = 3;
  events.get("seeked")();
  await flush();
  assert.equal(messages.at(-1).payload.position, 3);
  media.playbackRate = 2;
  events.get("ratechange")();
  await flush();
  assert.equal(messages.at(-1).payload.rate, 2);
  ad = true;
  timerCallback();
  await flush();
  assert.equal(messages.at(-1).payload.ad, true);
  hasMedia = false;
  timerCallback();
  await flush();
  assert.equal(messages.at(-1).payload.active, false);
  contentScope.messageListener({ type: "RAVE_STOP" }, { id: expected }, () => {});
  assert.equal(timerCallback, null);
  assert.equal(events.size, 0);

  const state = {},
    outbound = [],
    injected = [],
    badges = [],
    handlers = {};
  const running = new Map();
  const chrome = {
    runtime: {
      id: expected,
      onMessage: {
        addListener: (fn) => {
          handlers.message = fn;
        },
      },
      onMessageExternal: {
        addListener: (fn) => {
          handlers.external = fn;
        },
      },
    },
    action: {
      onClicked: {
        addListener: (fn) => {
          handlers.click = fn;
        },
      },
      setBadgeText: async (info) => badges.push(info),
      setTitle: async () => {},
    },
    storage: {
      session: {
        get: async (key) =>
          Array.isArray(key)
            ? Object.fromEntries(key.map((k) => [k, state[k]]))
            : { [key]: state[key] },
        set: async (value) => Object.assign(state, value),
        remove: async (key) => {
          for (const k of Array.isArray(key) ? key : [key]) delete state[k];
        },
      },
    },
    scripting: {
      executeScript: async (info) => {
        injected.push(info);
        running.set(info.target.tabId, true);
      },
    },
    tabs: {
      sendMessage: async (id, message) => {
        if (message.type === "RAVE_PING") return { running: running.get(id) || false };
        if (message.type === "RAVE_STOP") running.set(id, false);
        return {};
      },
      onRemoved: {
        addListener: (fn) => {
          handlers.removed = fn;
        },
      },
    },
  };
  const worker = vm.createContext({
    chrome,
    AbortSignal,
    URL,
    fetch: async (url, options) => {
      assert.equal(url, "http://127.0.0.1:8765/api/playback");
      assert.equal(options.headers["X-Pocket-Rave-Extension"], expected);
      outbound.push(JSON.parse(options.body));
      return { ok: true };
    },
  });
  vm.runInContext(background, worker);
  await handlers.click({
    id: 11,
    url: "https://www.youtube.com/watch?v=abcdefghijk",
  });
  assert.equal(state.activeTabId, 11);
  assert.equal(injected.length, 1);
  function message(tabId, payload) {
    return new Promise((resolve) => {
      const result = handlers.message(
        { type: "RAVE_PLAYBACK", payload },
        { id: expected, tab: { id: tabId }, frameId: 0 },
        resolve,
      );
      if (result !== true) resolve(null);
    });
  }
  await message(12, { active: true, position: 999 });
  assert.equal(outbound.length, 0, "Unselected tabs cannot send position");
  await message(11, {
    active: true,
    position: 5,
    duration: 200,
    paused: false,
    rate: 1,
    title: "Test",
    artist: "Artist",
    site: "youtube.com",
    sampledAt: 1,
    privateToken: "NOT_SENT",
  });
  assert.equal(outbound.at(-1).position, 5);
  assert.ok(!JSON.stringify(outbound).includes("privateToken"));
  await handlers.click({
    id: 12,
    url: "https://www.youtube.com/watch?v=zzzzzzzzzzz",
  });
  assert.equal(state.activeTabId, 12);
  assert.equal(running.get(11), false);
  const count = outbound.length;
  await message(11, { active: true, position: 33 });
  assert.equal(outbound.length, count);
  await handlers.click({
    id: 12,
    url: "https://www.youtube.com/watch?v=zzzzzzzzzzz",
  });
  assert.equal(state.activeTabId, undefined);
  assert.equal(outbound.at(-1).active, false);
  console.log(
    "PASS: fixed extension ID, minimal permissions, media position/pause/seek/rate, no raw URL, ad/missing-player states, selected-tab binding and toggle-off.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
