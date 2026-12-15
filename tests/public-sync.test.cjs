"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const { origin, extensionId, allowedOrigins } = JSON.parse(
  fs.readFileSync(path.join(root, "public-site.json"), "utf8"),
);
assert.ok(
  typeof origin === "string" && origin.startsWith("https://"),
  "The real public HTTPS origin must be configured",
);
const manifest = JSON.parse(fs.readFileSync(path.join(root, "ChromeSync/manifest.json"), "utf8"));
assert.deepEqual(
  manifest.externally_connectable.matches,
  allowedOrigins.map((url) => url + "/*"),
);
assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "storage"]);
assert.ok(!JSON.stringify(manifest).includes("<all_urls>"));
for (const icon of Object.values(manifest.icons))
  assert.ok(fs.existsSync(path.join(root, "ChromeSync", icon)));
const html = fs.readFileSync(path.join(root, "dist/index.html"), "utf8");
assert.ok(
  !html.includes("/api/playback") &&
    !html.includes("/api/youtube-title") &&
    !html.includes("127.0.0.1"),
);
assert.match(fs.readFileSync(path.join(root, "dist/app.js"), "utf8"), /PocketRaveSync.read/);
assert.match(html, /favicon.svg/);
assert.match(html, /syncSourceClip/);
const code = fs.readFileSync(path.join(root, "ChromeSync/background.js"), "utf8");
const bridgeCode = fs.readFileSync(path.join(root, "dist/public-sync.js"), "utf8");
const state = {},
  handlers = {},
  badges = [],
  network = [];
let clock = 1000000,
  localAvailable = true;
const chrome = {
  runtime: {
    id: extensionId,
    onMessage: { addListener: (fn) => (handlers.message = fn) },
    onMessageExternal: { addListener: (fn) => (handlers.external = fn) },
  },
  action: {
    onClicked: { addListener: (fn) => (handlers.click = fn) },
    setBadgeText: async (info) => badges.push(info),
    setTitle: async () => {},
  },
  storage: {
    session: {
      get: async (keys) =>
        Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, state[key]])),
      set: async (values) => Object.assign(state, values),
      remove: async (keys) => {
        for (const key of Array.isArray(keys) ? keys : [keys]) delete state[key];
      },
    },
  },
  scripting: { executeScript: async () => {} },
  tabs: {
    sendMessage: async () => ({ running: true }),
    onRemoved: { addListener: (fn) => (handlers.remove = fn) },
  },
};
const context = vm.createContext({
  chrome,
  URL,
  AbortSignal,
  Date: { now: () => clock },
  fetch: async (url, options) => {
    network.push({ url, body: JSON.parse(options.body) });
    if (!localAvailable) throw Error("Local server stopped");
    return { ok: true };
  },
});
vm.runInContext(code, context);
function content(tabId, payload) {
  return new Promise((resolve) => {
    const accepted = handlers.message(
      { type: "RAVE_PLAYBACK", payload },
      { id: extensionId, tab: { id: tabId }, frameId: 0 },
      resolve,
    );
    if (accepted !== true) resolve(undefined);
  });
}
function external(url = origin + "/", frameId = 0, type = "RAVE_GET_PLAYBACK") {
  return new Promise((resolve) => {
    const accepted = handlers.external({ type }, { url, frameId }, resolve);
    if (accepted !== true) resolve(undefined);
  });
}
(async () => {
  assert.equal(await external("https://other.example/"), undefined);
  assert.equal(await external(origin + ".other.example/"), undefined);
  assert.equal(await external(origin + "/", 1), undefined);
  assert.equal(await external(origin + "/", 0, "RAVE_SELECT_TAB"), undefined);
  let response = await external();
  assert.equal(response.active, false);
  assert.equal(response.extensionReady, true);
  await handlers.click({ id: 9, url: origin + "/" });
  assert.equal(state.activeTabId, undefined, "Controller cannot become the music source");
  await handlers.click({
    id: 7,
    url: "https://www.youtube.com/watch?v=abcdefghijk",
  });
  assert.equal(state.activeTabId, 7);
  const sample = {
    active: true,
    position: 12,
    duration: 200,
    rate: 1,
    paused: false,
    title: "Test track",
    artist: "Test artist",
    site: "youtube.com",
    videoId: "abcdefghijk",
    sampledAt: clock,
    rawUrl: "PRIVATE_QUERY",
  };
  const before = network.length;
  assert.equal((await content(8, sample)).ok, false);
  assert.equal((await content(7, { ...sample, position: -1 })).ok, false);
  assert.equal((await content(7, sample)).ok, true);
  assert.equal(network.length, before, "Public operation does not contact a local server");
  response = await external();
  assert.equal(response.position, 12);
  assert.equal(response.paused, false);
  function internalPage(url = origin + "/", frameId = 0, id = extensionId) {
    return new Promise((resolve) => {
      const accepted = handlers.message(
        { type: "RAVE_PAGE_GET_PLAYBACK" },
        { id, url, tab: { id: 99, url }, frameId },
        resolve,
      );
      if (accepted !== true) resolve(undefined);
    });
  }
  assert.equal(await internalPage("https://other.example/"), undefined);
  assert.equal(await internalPage(origin + "/", 1), undefined);
  assert.equal(await internalPage(origin + "/", 0, "wrong-extension-id"), undefined);
  const internal = await internalPage();
  assert.equal(internal.title, "Test track");
  assert.equal(internal.artist, "Test artist");
  assert.ok(!("playbackTabId" in internal));
  assert.equal(
    state.activeTabId,
    7,
    "The public bridge can read only; it cannot change the selected music tab",
  );

  assert.ok(!JSON.stringify(response).includes("PRIVATE_QUERY"));
  assert.ok(!("playbackTabId" in response));
  clock += 1000;
  await content(7, {
    ...sample,
    position: 3,
    paused: true,
    rate: 2,
    sampledAt: clock,
  });
  response = await external();
  assert.equal(response.position, 3);
  assert.equal(response.paused, true);
  assert.equal(response.rate, 2);
  clock += 5001;
  response = await external();
  assert.equal(response.active, false, "Expired source is not returned");
  await content(7, { ...sample, sampledAt: clock });
  state.playbackTabId = 99;
  assert.equal(
    (await external()).active,
    false,
    "Cached position is bound to the selected source tab",
  );
  state.playbackTabId = 7;
  await handlers.click({
    id: 8,
    url: "https://www.youtube.com/watch?v=zzzzzzzzzzz",
  });
  assert.equal(state.activeTabId, 8);
  assert.equal((await external()).active, false);
  assert.equal((await content(7, sample)).ok, false);
  await content(8, { ...sample, sampledAt: clock });
  await handlers.remove(8);
  assert.equal((await external()).active, false);
  // The website bridge uses Chrome messaging, including useful errors and a bounded timeout.
  const window = {
    chrome: {
      runtime: {
        sendMessage: (id, message, callback) => {
          assert.equal(id, extensionId);
          assert.equal(message.type, "RAVE_GET_PLAYBACK");
          external().then(callback);
        },
      },
    },
  };
  const page = vm.createContext({ window, setTimeout, clearTimeout, Error });
  vm.runInContext(bridgeCode, page);
  assert.equal((await window.PocketRaveSync.read()).extensionReady, true);
  window.chrome.runtime.lastError = { message: "Not installed" };
  await assert.rejects(window.PocketRaveSync.read(), /Instalează/);
  delete window.chrome.runtime.lastError;
  delete window.chrome;
  await assert.rejects(window.PocketRaveSync.read(), /Instalează/);
  const jobs = [];
  const timeoutWindow = { chrome: { runtime: { sendMessage() {} } } };
  const timeoutPage = vm.createContext({
    window: timeoutWindow,
    setTimeout: (fn) => {
      jobs.push(fn);
      return 1;
    },
    clearTimeout() {},
    Error,
  });
  vm.runInContext(bridgeCode, timeoutPage);
  const pending = timeoutWindow.PocketRaveSync.read();
  jobs[0]();
  await assert.rejects(pending, /nu răspunde/);
  // Local operation remains usable when the public page is not connected.
  clock += 20000;
  localAvailable = false;
  await handlers.click({
    id: 7,
    url: "https://www.youtube.com/watch?v=abcdefghijk",
  });
  assert.equal(
    (await content(7, { ...sample, sampledAt: clock })).ok,
    true,
    "Public cached playback survives an unavailable local server",
  );
  console.log(
    "PASS: public origin allowlist, selected-tab binding, invalid payload rejection, privacy, pause/seek/rate, expiry, no loopback dependency, extension errors and timeout; local fallback remains compatible.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
