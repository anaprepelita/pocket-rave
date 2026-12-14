"use strict";
const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const root = path.resolve(__dirname, ".."),
  code = fs.readFileSync(path.join(root, "ChromeSync/background.js"), "utf8"),
  origin = JSON.parse(fs.readFileSync(path.join(root, "public-site.json"), "utf8")).origin;
async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}
function harness({ holdForward = false, holdInjection = false } = {}) {
  const state = {},
    handlers = {},
    badges = new Map();
  let releaseForward, releaseInjection, rejectInjection;
  let holdNextInjection = holdInjection;
  const chrome = {
    runtime: {
      id: "legakoinbnnbkkohdgmbfllcenbmpgdk",
      onMessage: { addListener: (fn) => (handlers.message = fn) },
      onMessageExternal: { addListener: (fn) => (handlers.external = fn) },
    },
    action: {
      onClicked: { addListener: (fn) => (handlers.click = fn) },
      setBadgeText: async ({ tabId, text }) => badges.set(tabId, text),
      setTitle: async () => {},
    },
    storage: {
      session: {
        get: async (keys) =>
          Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((k) => [k, state[k]])),
        set: async (values) => Object.assign(state, values),
        remove: async (keys) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) delete state[k];
        },
      },
    },
    scripting: {
      executeScript: async (info) => {
        if (holdNextInjection && info.target.tabId === 7) {
          holdNextInjection = false;
          await new Promise((resolve, reject) => {
            rejectInjection = reject;
            releaseInjection = resolve;
          });
        }
      },
    },
    tabs: {
      sendMessage: async () => ({ running: true }),
      onRemoved: { addListener() {} },
    },
  };
  vm.runInContext(
    code,
    vm.createContext({
      chrome,
      URL,
      AbortSignal,
      Date: { now: () => 1000000 },
      fetch: async (url, options) => {
        const payload = JSON.parse(options.body);
        if (holdForward && payload.active)
          return new Promise((resolve) => {
            releaseForward = () => resolve({ ok: true });
          });
        return { ok: true };
      },
    }),
  );
  const tab = { id: 7, url: "https://www.youtube.com/watch?v=abcdefghijk" };
  const sample = {
    active: true,
    position: 4,
    duration: 200,
    rate: 1,
    paused: false,
    title: "Test track",
    artist: "Test artist",
  };
  return {
    state,
    handlers,
    badges,
    tab,
    activate: () => handlers.click(tab),
    releaseForward: () => releaseForward(),
    releaseInjection: () => releaseInjection(),
    failInjection: () => rejectInjection(Error("Late injection failure")),
    publish: (sourceTab = tab) =>
      new Promise((resolve) =>
        handlers.message(
          { type: "RAVE_PLAYBACK", payload: sample },
          { id: chrome.runtime.id, tab: sourceTab, frameId: 0 },
          resolve,
        ),
      ),
    read: () =>
      new Promise((resolve) =>
        handlers.external(
          { type: "RAVE_GET_PLAYBACK" },
          { url: origin + "/", frameId: 0 },
          resolve,
        ),
      ),
  };
}
(async () => {
  const delayed = harness({ holdForward: true });
  await delayed.activate();
  assert.notEqual(delayed.badges.get(7), "ON", "Injection alone must not claim valid player data");
  const pending = delayed.publish();
  await flush();
  assert.equal(delayed.badges.get(7), "ON");
  const active = await delayed.read();
  assert.equal(active.title, "Test track");
  assert.equal(active.artist, "Test artist");
  await delayed.activate();
  assert.equal(delayed.badges.get(7), "");
  delayed.releaseForward();
  await pending;
  const stopped = await delayed.read();
  assert.equal(stopped.reason, "NO_SOURCE");
  assert.equal(delayed.badges.get(7), "", "A late network reply must not repaint ON after stop");
  const injection = harness({ holdInjection: true });
  const starting = injection.activate();
  await flush();
  await injection.activate();
  injection.releaseInjection();
  await starting;
  assert.equal(
    injection.badges.get(7),
    "",
    "A late script injection must not repaint ON after stop",
  );
  assert.equal((await injection.read()).reason, "NO_SOURCE");
  const failedOldSource = harness({ holdInjection: true });
  const oldActivation = failedOldSource.activate();
  await flush();
  const newTab = { id: 8, url: "https://www.youtube.com/watch?v=zzzzzzzzzzz" };
  await failedOldSource.handlers.click(newTab);
  await failedOldSource.publish(newTab);
  assert.equal((await failedOldSource.read()).active, true);
  failedOldSource.failInjection();
  await oldActivation;
  assert.equal(
    failedOldSource.state.activeTabId,
    8,
    "An old injection failure cannot clear the newly selected source",
  );
  assert.equal((await failedOldSource.read()).active, true);
  assert.equal(failedOldSource.badges.get(8), "ON");
  const sameTabFailure = harness({ holdInjection: true });
  const firstAttempt = sameTabFailure.activate();
  await flush();
  await sameTabFailure.activate();
  await sameTabFailure.activate();
  await sameTabFailure.publish();
  sameTabFailure.failInjection();
  await firstAttempt;
  assert.equal(
    sameTabFailure.state.activeTabId,
    7,
    "A failed old attempt cannot clear a later activation of the same tab",
  );
  assert.equal((await sameTabFailure.read()).active, true);
  const normal = harness();
  await normal.activate();
  assert.equal((await normal.read()).reason, "NO_PLAYER");
  await normal.publish();
  assert.equal(normal.badges.get(7), "ON");
  assert.equal((await normal.read()).active, true);
  await normal.activate();
  assert.equal(normal.badges.get(7), "");
  assert.equal((await normal.read()).reason, "NO_SOURCE");
  console.log(
    "PASS: ON requires player data; late network replies and late script injection cannot restore ON after stop; old failed attempts cannot clear later selections; active metadata and toggle-off stay consistent",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
