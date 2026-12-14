"use strict";
const fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  origin = JSON.parse(fs.readFileSync(path.join(root, "public-site.json"), "utf8")).origin;
const pageCode = fs.readFileSync(path.join(root, "dist/public-sync.js"), "utf8");
const contentCode = fs.readFileSync(path.join(root, "ChromeSync/page-bridge.js"), "utf8");
async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}
function bus() {
  const listeners = new Set(),
    messages = [];
  const window = {
    location: { origin },
    addEventListener: (type, fn) => {
      if (type === "message") listeners.add(fn);
    },
    removeEventListener: (type, fn) => {
      if (type === "message") listeners.delete(fn);
    },
    postMessage(data, target) {
      assert.equal(target, origin);
      messages.push(data);
      queueMicrotask(() => {
        for (const fn of [...listeners]) fn({ source: window, origin, data });
      });
    },
  };
  return {
    window,
    listeners,
    messages,
    emit: (event) => {
      for (const fn of [...listeners]) fn(event);
    },
  };
}
(async () => {
  const b = bus();
  let calls = 0;
  const sample = {
    active: true,
    extensionReady: true,
    title: "Song title",
    artist: "Artist name",
    duration: 252,
    position: 3,
  };
  const chrome = {
    runtime: {
      sendMessage: async (message) => {
        calls++;
        assert.equal(message.type, "RAVE_PAGE_GET_PLAYBACK");
        return sample;
      },
    },
  };
  vm.runInContext(
    contentCode,
    vm.createContext({ window: b.window, location: { origin }, chrome }),
  );
  vm.runInContext(
    pageCode,
    vm.createContext({ window: b.window, setTimeout, clearTimeout, Error }),
  );
  const response = await b.window.PocketRaveSync.read();
  assert.equal(response.title, "Song title");
  assert.equal(response.artist, "Artist name");
  assert.equal(response.duration, 252);
  assert.equal(calls, 1);
  assert.equal(b.listeners.size, 1, "The page removes its per-request listener");
  const request = {
    channel: "POCKET_RAVE_PAGE_BRIDGE_V1",
    type: "GET_PLAYBACK",
    id: "rave-999",
  };
  b.emit({ source: b.window, origin: "https://other.example", data: request });
  b.emit({ source: {}, origin, data: request });
  b.emit({
    source: b.window,
    origin,
    data: { ...request, type: "RAVE_SELECT_TAB" },
  });
  b.emit({ source: b.window, origin, data: { ...request, id: "invalid-id" } });
  await flush();
  assert.equal(calls, 1, "Only same-window, same-origin playback reads reach the extension");
  b.window.chrome = {
    runtime: {
      lastError: { message: "Could not establish connection" },
      sendMessage: (id, message, callback) => callback(),
    },
  };
  assert.equal(
    (await b.window.PocketRaveSync.read()).title,
    "Song title",
    "A rejected external connection falls back to the public content bridge",
  );
  chrome.runtime.sendMessage = async () => {
    throw Error("Extension context invalidated");
  };
  await assert.rejects(b.window.PocketRaveSync.read(), /Reîncarcă extensia și pagina/);
  const missing = bus(),
    jobs = [];
  vm.runInContext(
    pageCode,
    vm.createContext({
      window: missing.window,
      setTimeout: (fn) => {
        jobs.push(fn);
        return jobs.length;
      },
      clearTimeout() {},
      Error,
    }),
  );
  const pending = missing.window.PocketRaveSync.read();
  await flush();
  missing.emit({
    source: {},
    origin,
    data: {
      channel: "POCKET_RAVE_PAGE_BRIDGE_V1",
      type: "PLAYBACK",
      id: "rave-1",
      payload: sample,
    },
  });
  missing.emit({
    source: missing.window,
    origin: "https://other.example",
    data: {
      channel: "POCKET_RAVE_PAGE_BRIDGE_V1",
      type: "PLAYBACK",
      id: "rave-1",
      payload: sample,
    },
  });
  jobs.at(-1)();
  await assert.rejects(pending, /Pagina nu primește date/);
  assert.equal(missing.listeners.size, 0, "Timeout removes the listener even after forged replies");
  console.log(
    "PASS: public content bridge without window.chrome.runtime, external-message fallback, metadata delivery, origin/source/command checks, context errors and timeout cleanup",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
