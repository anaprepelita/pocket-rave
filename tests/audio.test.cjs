"use strict";
const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "dist/index.html"), "utf8");
assert.match(html, /src="\/app.js"/);
const workletSource = fs.readFileSync(path.join(root, "dist/rave-worklet.js"), "utf8");
const appSource = fs.readFileSync(path.join(root, "dist/app.js"), "utf8");
new vm.Script(workletSource);
new vm.Script(appSource);
function processor() {
  let Class;
  const frames = [];
  class AudioWorkletProcessor {
    constructor() {
      this.port = {
        postMessage: (frame) => frames.push(frame),
        onmessage: null,
      };
    }
  }
  const scope = vm.createContext({
    sampleRate: 48000,
    AudioWorkletProcessor,
    registerProcessor: (name, cls) => {
      assert.equal(name, "rave-audio");
      Class = cls;
    },
  });
  vm.runInContext(workletSource, scope);
  return { node: new Class(), frames };
}
function feed(instance, seconds, sample) {
  const count = Math.ceil((seconds * 48000) / 128);
  const output = [[new Float32Array(128)]];
  for (let block = 0; block < count; block++) {
    const input = Float32Array.from({ length: 128 }, (_, i) => sample((block * 128 + i) / 48000));
    assert.equal(instance.node.process([[input]], output), true);
    assert.ok(
      output[0][0].every((v) => v === 0),
      "No duplicate audible output",
    );
  }
}
const silent = processor();
feed(silent, 0.6, () => 0);
assert.ok(silent.frames.length >= 17);
assert.ok(
  silent.frames.every(
    (f) => f.level === 0 && f.bass === 0 && f.counter === 0 && f.wave.every((v) => v === 0),
  ),
);
const bass = processor(),
  treble = processor();
feed(bass, 1, (t) => 0.3 * Math.sin(2 * Math.PI * 80 * t));
feed(treble, 1, (t) => 0.3 * Math.sin(2 * Math.PI * 9000 * t));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
assert.ok(
  mean(bass.frames.slice(-10).map((f) => f.bass)) >
    2 * mean(treble.frames.slice(-10).map((f) => f.bass)),
  "Bass filter rejects treble",
);
assert.ok(bass.frames.some((f) => f.wave.some((v) => v < 100) && f.wave.some((v) => v > 155)));
const drums = processor();
feed(drums, 4, (t) => {
  const phase = t % 0.5;
  return 0.6 * Math.exp(-phase * 23) * Math.sin(2 * Math.PI * 85 * t);
});
const events = drums.frames.at(-1).counter;
assert.ok(events >= 6 && events <= 9, "Bass onsets detected: " + events);
for (const f of [...bass.frames, ...treble.frames, ...drums.frames]) {
  assert.equal(f.wave.length, 48);
  assert.ok([f.level, f.bass, ...f.wave].every((v) => Number.isInteger(v) && v >= 0 && v <= 255));
}

const mid = processor();
feed(mid, 1, (t) => 0.3 * Math.sin(2 * Math.PI * 1200 * t));
const peakBand = (frame) => {
  const bands = frame.wave.filter((_, i) => i % 3 === 0);
  return bands.indexOf(Math.max(...bands));
};
assert.equal(peakBand(bass.frames.at(-1)), 2, "80 Hz raises the low-frequency bar");
assert.equal(peakBand(mid.frames.at(-1)), 10, "1200 Hz raises the matching middle bar");
assert.equal(peakBand(treble.frames.at(-1)), 15, "High tone raises the treble bar");
for (const frame of [...bass.frames, ...mid.frames, ...drums.frames]) {
  for (let i = 0; i < 16; i++) {
    assert.equal(frame.wave[i * 3], frame.wave[i * 3 + 1]);
    assert.equal(frame.wave[i * 3], frame.wave[i * 3 + 2]);
  }
}

const encoderScope = require("../src/core/protocol.mjs");
const packet = encoderScope.encodeFrame(drums.frames[10]);
assert.equal(packet.length, 57);
assert.deepEqual(Array.from(packet.slice(0, 3)), [0xa5, 0x5a, 53]);
assert.throws(() => encoderScope.encodeFrame({ ...drums.frames[0], level: 256 }));

const documentIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]));
function browserHarness({
  audio = true,
  deferResume = false,
  moduleError = null,
  captureError = null,
  holdAck = false,
} = {}) {
  const elements = new Map(),
    writes = [],
    timeoutJobs = [],
    intervalJobs = [];
  let finishResume = null,
    captureCalls = 0,
    fakeClock = 1000;
  function element(id) {
    if (!id.startsWith("created-")) assert.ok(documentIds.has(id), "Unknown DOM element: " + id);
    if (elements.has(id)) return elements.get(id);
    const e = {
      children: [],
      appendChild(child) {
        this.children.push(child);
      },
      replaceChildren(...children) {
        this.children = children;
      },
      id,
      textContent: "",
      value: id === "sensitivity" ? "1" : "0",
      disabled: false,
      style: {},
      classList: { toggle() {} },
      listeners: {},
      addEventListener(type, fn) {
        this.listeners[type] = fn;
      },
    };
    if (id === "wave") {
      e.width = 900;
      e.height = 180;
      e.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
    }
    elements.set(id, e);
    return e;
  }
  let waiting = null,
    cancelled = false,
    released = 0,
    closed = false,
    workletNode = null,
    ctxClosed = false;
  const inbox = [];
  const reader = {
    read: () =>
      new Promise((resolve) => {
        if (inbox.length) resolve(inbox.shift());
        else if (cancelled) resolve({ done: true });
        else waiting = resolve;
      }),
    cancel: async () => {
      cancelled = true;
      if (waiting) {
        waiting({ done: true });
        waiting = null;
      }
    },
    releaseLock() {
      released++;
    },
  };
  function incoming(line) {
    const item = { value: new TextEncoder().encode(line + "\n"), done: false };
    if (waiting) {
      const callback = waiting;
      waiting = null;
      callback(item);
    } else inbox.push(item);
  }
  let confirmedFrames = 0;
  const serialWriter = {
    write: async (data) => {
      if (data[0] === 0xa5) {
        const bytes = Array.from(data);
        writes.push(bytes);
        assert.equal(bytes.length, 57);
        assert.equal(bytes[1], 0x5a);
        assert.equal(bytes[2], 53);
        let checksum = 0;
        for (let i = 2; i < 56; i++) checksum ^= bytes[i];
        assert.equal(bytes[56], checksum);
        if (!holdAck) incoming("ACK," + bytes[3] + "," + ++confirmedFrames);
      } else {
        const text = new TextDecoder().decode(data);
        writes.push(text);
        if (text === "H\n") incoming("POCKET_RAVE_AUDIO_V3");
      }
    },
    abort: async () => {},
    releaseLock() {},
  };
  const serialPort = {
    open: async () => {},
    setSignals: async (signals) => {
      assert.equal(signals.dataTerminalReady, true);
      assert.equal(signals.requestToSend, true);
    },
    writable: { getWriter: () => serialWriter },
    readable: { getReader: () => reader },
    close: async () => {
      closed = true;
    },
  };
  const tracks = [{ stop() {}, addEventListener() {} }];
  const audioStream = {
    getAudioTracks: () => (audio ? tracks : []),
    getTracks: () => tracks,
  };
  class AudioContext {
    constructor() {
      this.audioWorklet = {
        addModule: async () => {
          if (moduleError) throw moduleError;
        },
      };
      this.destination = {};
    }
    resume = () =>
      deferResume
        ? new Promise((resolve) => {
            finishResume = resolve;
          })
        : Promise.resolve();
    createMediaStreamSource = () => ({ connect() {}, disconnect() {} });
    close = async () => {
      ctxClosed = true;
    };
  }
  class AudioWorkletNode {
    constructor() {
      this.port = { postMessage() {}, onmessage: null };
      workletNode = this;
    }
    connect() {}
    disconnect() {}
  }
  const sandbox = {
    document: {
      getElementById: element,
      createElement: (tag) => element("created-" + tag + "-" + elements.size),
      head: { appendChild() {} },
    },
    navigator: {
      serial: { requestPort: async () => serialPort, addEventListener() {} },
      mediaDevices: {
        getDisplayMedia: async () => {
          captureCalls++;
          if (captureError) throw captureError;
          return audioStream;
        },
      },
    },
    window: {
      isSecureContext: true,
      AudioWorkletNode,
      location: { origin: "http://127.0.0.1:8765", protocol: "http:" },
    },
    AudioContext,
    AudioWorkletNode,
    MediaStream: class {
      constructor(t) {
        this.tracks = t;
      }
    },
    Blob: class {},
    URL,
    URLSearchParams,
    AbortSignal,
    Response,
    fetch: async () => {
      throw Error("Unexpected network request");
    },
    TextEncoder,
    TextDecoder,
    requestAnimationFrame: () => {},
    queueMicrotask,
    performance: { now: () => fakeClock },
    setInterval: (fn) => {
      intervalJobs.push(fn);
      return intervalJobs.length;
    },
    clearInterval() {},
    setTimeout: (fn) => {
      timeoutJobs.push(fn);
      return timeoutJobs.length;
    },
    clearTimeout() {},
  };
  const scope = vm.createContext(sandbox);
  scope.window.PocketRaveSync = {
    read: async () => {
      const response = await scope.fetch("/api/playback");
      return response.json();
    },
  };
  vm.runInContext(appSource, scope);
  return {
    scope,
    elements,
    writes,
    incoming,
    advance(ms) {
      fakeClock += ms;
    },
    get workletNode() {
      return workletNode;
    },
    endSerial() {
      if (waiting) {
        const finish = waiting;
        waiting = null;
        finish({ done: true });
      } else inbox.push({ done: true });
    },
    get captureCalls() {
      return captureCalls;
    },
    resumeAudio() {
      finishResume();
    },
    get ctxClosed() {
      return ctxClosed;
    },
    get closed() {
      return closed;
    },
    get released() {
      return released;
    },
  };
}
async function flush() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}
(async () => {
  const h = browserHarness();
  await vm.runInContext("connectSerial()", h.scope);
  await flush();
  assert.equal(vm.runInContext("ready", h.scope), true, "Firmware handshake");
  assert.equal(h.elements.get("capture").disabled, false);
  await vm.runInContext("startAudio()", h.scope);
  assert.equal(
    h.elements.get("trackStatus").hidden,
    true,
    "Bare mode works without extension installation prompts",
  );
  h.workletNode.port.onmessage({ data: drums.frames[10] });
  await flush();
  assert.ok(
    h.writes.some(
      (message) =>
        Array.isArray(message) &&
        message.length === packet.length &&
        message.every((v, i) => v === packet[i]),
    ),
    "Actual DSP frame reaches serial writer",
  );
  await vm.runInContext("stopAudio()", h.scope);
  await flush();
  assert.ok(h.writes.includes("X\n"));
  assert.equal(h.ctxClosed, true);
  await vm.runInContext("disconnectSerial()", h.scope);
  assert.equal(h.closed, true);
  assert.equal(h.released, 1);
  const bad = browserHarness({ audio: false });
  await vm.runInContext("connectSerial()", bad.scope);
  await flush();
  await vm.runInContext("startAudio()", bad.scope);
  await flush();
  assert.match(bad.elements.get("notice").textContent, /Share tab audio/);
  assert.equal(bad.ctxClosed, true);
  assert.equal(bad.elements.get("capture").disabled, false, "Capture can be retried");
  await vm.runInContext("disconnectSerial()", bad.scope);
  const activation = browserHarness({ deferResume: true });
  await vm.runInContext("connectSerial()", activation.scope);
  await flush();
  const starting = vm.runInContext("startAudio()", activation.scope);
  assert.equal(activation.captureCalls, 1, "Capture requested immediately, before resume resolves");
  activation.resumeAudio();
  await starting;
  await vm.runInContext("disconnectSerial()", activation.scope);
  for (const options of [
    {
      moduleError: Object.assign(new Error("Module loading failed"), {
        name: "SecurityError",
      }),
    },
    {
      captureError: Object.assign(new Error("No transient activation"), {
        name: "InvalidStateError",
      }),
    },
  ]) {
    const failure = browserHarness(options);
    await vm.runInContext("connectSerial()", failure.scope);
    await flush();
    await vm.runInContext("startAudio()", failure.scope);
    const issue = options.moduleError || options.captureError;
    assert.ok(failure.elements.get("notice").textContent.includes(issue.name));
    assert.ok(failure.elements.get("notice").textContent.includes(issue.message));
    assert.equal(failure.elements.get("capture").disabled, false);
    await vm.runInContext("disconnectSerial()", failure.scope);
  }

  assert.match(html, /<option value="0">Bare<\/option>/);
  assert.match(html, /<option value="1">Bare cu versuri<\/option>/);

  assert.ok(!html.includes("voKrWPk1iUw"), "No fixed song in controller");
  const parsed = vm.runInContext(
    'parseLyricText("[00:01.00]Salut lume\\n[00:03.50]Alta linie")',
    h.scope,
  );
  assert.equal(parsed.timed, true);
  assert.equal(parsed.pages[0].at, 1000);
  assert.equal(parsed.pages[1].at, 3500);
  const accented = vm.runInContext('oledAscii("Frère fête şi țară — œuf")', h.scope);
  assert.equal(accented, "Frere fete si tara - oeuf");
  const offset = vm.runInContext('parseLyricText("[offset:-250]\\n[00:01.5]Text")', h.scope);
  assert.equal(offset.pages[0].at, 1250);
  for (const text of ["Versuri fără timpi", "", "[ar:Artist]", "[00:99.00]Invalid"]) {
    h.scope.invalidLyrics = text;
    assert.throws(() => vm.runInContext("parseLyricText(invalidLyrics)", h.scope), /timpi/);
  }
  for (const id of ["lyricsInput", "lyricsFile", "applyLyrics", "clearLyrics"])
    assert.ok(!html.includes('id="' + id + '"'), "Manual controls removed: " + id);
  const longText = Array.from({ length: 200 }, (_, i) => "word" + i).join(" ");
  h.scope.longLrc = "[00:00.00]" + longText;
  const wrapped = vm.runInContext("parseLyricText(longLrc)", h.scope);
  assert.equal(wrapped.pages.flatMap((page) => Array.from(page.lines)).join(" "), longText);
  assert.ok(
    wrapped.pages.every(
      (page) => page.lines.length <= 3 && page.lines.every((line) => line.length <= 21),
    ),
  );

  const controlled = browserHarness({ holdAck: true });
  await vm.runInContext("connectSerial()", controlled.scope);
  await flush();
  await vm.runInContext("startAudio()", controlled.scope);
  const binaryWrites = () => controlled.writes.filter(Array.isArray);
  controlled.workletNode.port.onmessage({ data: drums.frames[10] });
  await flush();
  controlled.workletNode.port.onmessage({ data: drums.frames[11] });
  controlled.workletNode.port.onmessage({ data: drums.frames[12] });
  await flush();
  assert.equal(binaryWrites().length, 1, "Only one unacknowledged packet");
  controlled.incoming("ACK,0,1");
  await flush();
  assert.equal(binaryWrites().length, 2, "Latest audio sent after ACK");
  assert.deepEqual(binaryWrites()[1], Array.from(encoderScope.encodeFrame(drums.frames[12], 1)));
  controlled.incoming("ACK,1,2");
  await flush();
  controlled.workletNode.port.onmessage({ data: drums.frames[13] });
  await flush();
  assert.equal(binaryWrites().length, 3, "Writer resumes after idle ACK");
  controlled.advance(701);
  controlled.workletNode.port.onmessage({ data: drums.frames[14] });
  await flush();
  assert.equal(binaryWrites().length, 4, "Missing ACK does not freeze the transport");
  controlled.incoming("ACK,2,3");
  await flush();
  assert.equal(vm.runInContext("inFlight.id", controlled.scope), 3, "Late ACK ignored");
  controlled.incoming("ACK,3,4");
  await flush();
  assert.match(controlled.elements.get("serialStatus").textContent, /Placa primește audio/);
  controlled.elements.get("visualMode").value = "1";
  controlled.elements.get("visualMode").listeners.change();
  await flush();
  assert.ok(controlled.writes.includes("M,1\n"), "Combined mode command sent");
  for (const mode of ["2", "3"]) {
    assert.match(html, new RegExp('<option value="' + mode + '">'));
    controlled.elements.get("visualMode").value = mode;
    controlled.elements.get("visualMode").listeners.change();
    vm.runInContext('applyLyricsText("[00:00.00]Text de test")', controlled.scope);
    await flush();
    assert.ok(
      controlled.writes.includes("M," + mode + "\n"),
      "New mode command reaches the firmware: " + mode,
    );
    assert.equal(
      controlled.elements.get("lyricsPanel").hidden,
      false,
      "Lyrics controls remain visible in mode " + mode,
    );
    const page = controlled.writes
      .filter((message) => typeof message === "string" && message.startsWith("L,"))
      .at(-1);
    assert.ok(
      Buffer.from(page.slice(2).trim(), "hex").toString("ascii").includes("Text de test"),
      "Lyrics are sent in mode " + mode,
    );
  }
  controlled.elements.get("visualMode").value = "0";
  controlled.elements.get("visualMode").listeners.change();
  assert.equal(
    controlled.elements.get("lyricsPanel").hidden,
    true,
    "Bars-only mode hides lyric controls",
  );

  await vm.runInContext("disconnectSerial()", controlled.scope);

  const lyricsHarness = browserHarness();
  await vm.runInContext("connectSerial()", lyricsHarness.scope);
  await flush();
  await vm.runInContext("startAudio()", lyricsHarness.scope);
  lyricsHarness.elements.get("visualMode").value = "1";
  lyricsHarness.elements.get("visualMode").listeners.change();
  vm.runInContext(
    'applyLyricsText("[00:00.00]Prima linie\\n[00:01.00]A doua linie","test.lrc")',
    lyricsHarness.scope,
  );
  await flush();
  const textPages = () =>
    lyricsHarness.writes.filter(
      (message) => typeof message === "string" && message.startsWith("L,"),
    );
  const decodeLines = (message) => {
    assert.equal(message.length, 129);
    const text = Buffer.from(message.slice(2).trim(), "hex").toString("ascii");
    assert.equal(text.length, 63);
    return [text.slice(0, 21).trim(), text.slice(21, 42).trim(), text.slice(42, 63).trim()];
  };
  assert.equal(decodeLines(textPages().at(-1))[0], "Prima linie");
  lyricsHarness.advance(1001);
  vm.runInContext("tickLyrics()", lyricsHarness.scope);
  await flush();
  assert.equal(decodeLines(textPages().at(-1))[0], "A doua linie");
  assert.equal(lyricsHarness.elements.get("syncedLyrics").hidden, false);
  assert.equal(lyricsHarness.elements.get("lyricTime").textContent, "0:01.00");
  assert.equal(lyricsHarness.elements.get("lyricPreview").textContent, "A doua linie");
  await vm.runInContext("disconnectSerial()", lyricsHarness.scope);

  const autoHarness = browserHarness();
  await vm.runInContext("connectSerial()", autoHarness.scope);
  await flush();
  await vm.runInContext("startAudio()", autoHarness.scope);
  autoHarness.elements.get("visualMode").value = "1";
  autoHarness.elements.get("visualMode").listeners.change();
  const originalStream = vm.runInContext("stream", autoHarness.scope);
  autoHarness.advance(6500);
  const serviceRecord = {
    id: 42,
    trackName: "Test Song",
    artistName: "Test Artist",
    albumName: "Test album",
    duration: 240,
    syncedLyrics:
      "[00:00.00]First test line\n[00:05.00]Second test line\n[00:10.00]Third test line",
  };
  const requests = [];
  autoHarness.scope.fetch = async (url, options) => {
    requests.push(String(url));
    if (String(url).startsWith("/api/youtube-title"))
      return new Response(
        JSON.stringify({
          title: "Test Artist - Test Song (Official Audio)",
          author: "Test Artist",
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    assert.ok(options.headers["Lrclib-Client"].includes("PocketRave"));
    return new Response(JSON.stringify([serviceRecord]), {
      headers: { "Content-Type": "application/json" },
    });
  };
  vm.runInContext('setTrackSearch("Test Song","Test Artist")', autoHarness.scope);
  await vm.runInContext("searchTimedLyrics()", autoHarness.scope);
  await flush();
  assert.ok(requests.some((url) => url.includes("lrclib.net/api/search")));
  assert.equal(vm.runInContext("lyricDocument.timed", autoHarness.scope), true);
  assert.equal(
    vm.runInContext("stream", autoHarness.scope),
    originalStream,
    "Metadata lookup does not stop the music tab capture",
  );
  assert.equal(autoHarness.captureCalls, 1);
  assert.equal(
    vm.runInContext("lyricPosition()", autoHarness.scope),
    6500,
    "Applying lyrics preserves the running audio clock",
  );
  const automaticPages = () =>
    autoHarness.writes.filter((message) => typeof message === "string" && message.startsWith("L,"));
  const textOf = (message) => Buffer.from(message.slice(2).trim(), "hex").toString("ascii").trim();
  assert.ok(textOf(automaticPages().at(-1)).startsWith("Second test line"));
  vm.runInContext("pauseLyrics()", autoHarness.scope);
  autoHarness.advance(1000);
  assert.equal(
    vm.runInContext("lyricPosition()", autoHarness.scope),
    6500,
    "Pausing preserves the lyric position",
  );
  assert.ok(
    !html.includes("iframe_api") &&
      !html.includes("youtubePlayer") &&
      !html.includes("Alege fila Pocket Rave"),
    "No embedded player or request to share this controller",
  );
  await vm.runInContext("disconnectSerial()", autoHarness.scope);

  const limited = browserHarness();
  let attempts = 0;
  limited.scope.fetch = async () => {
    attempts++;
    return new Response("Rate limited", {
      status: 429,
      headers: { "Retry-After": "20" },
    });
  };
  vm.runInContext('setTrackSearch("Unknown test song","Test artist")', limited.scope);
  await vm.runInContext("searchTimedLyrics()", limited.scope);
  await vm.runInContext("searchTimedLyrics()", limited.scope);
  assert.equal(attempts, 1, "Retry-After prevents repeated requests");
  assert.match(limited.elements.get("lookupStatus").textContent, /ocupat/);
  const missing = browserHarness();
  missing.scope.fetch = async () =>
    new Response(
      JSON.stringify([
        {
          id: 7,
          trackName: "Unsynced",
          plainLyrics: "Original test text",
          syncedLyrics: null,
        },
      ]),
      { headers: { "Content-Type": "application/json" } },
    );
  vm.runInContext('setTrackSearch("Unsynced")', missing.scope);
  await vm.runInContext("searchTimedLyrics()", missing.scope);
  assert.match(
    missing.elements.get("lookupStatus").textContent,
    /Nu sunt disponibile versuri cu timpi/,
  );
  assert.equal(
    vm.runInContext("lyricDocument.pages.length", missing.scope),
    0,
    "Unsynced text is not advertised as synced",
  );

  const sourceHarness = browserHarness();
  await vm.runInContext("connectSerial()", sourceHarness.scope);
  await flush();
  await vm.runInContext("startAudio()", sourceHarness.scope);
  sourceHarness.elements.get("visualMode").value = "1";
  sourceHarness.elements.get("visualMode").listeners.change();
  vm.runInContext(
    'applyLyricsText("[00:00.00]First line\\n[00:05.00]Second line\\n[00:10.00]Third line")',
    sourceHarness.scope,
  );
  let sample = {
    active: true,
    position: 6,
    duration: 200,
    paused: true,
    rate: 1,
    title: "",
    artist: "",
    site: "youtube.com",
    sampledAt: Date.now(),
    receivedAt: Date.now(),
  };
  sourceHarness.scope.fetch = async () =>
    new Response(JSON.stringify(sample), {
      headers: { "Content-Type": "application/json" },
    });
  await vm.runInContext("pollSourceClock(true)", sourceHarness.scope);
  await flush();
  assert.equal(vm.runInContext("lyricPosition()", sourceHarness.scope), 6000);
  sourceHarness.advance(5000);
  assert.equal(
    vm.runInContext("lyricPosition()", sourceHarness.scope),
    6000,
    "Remote pause freezes text",
  );
  sample = {
    ...sample,
    position: 11,
    receivedAt: Date.now(),
    sampledAt: Date.now(),
  };
  await vm.runInContext("pollSourceClock(true)", sourceHarness.scope);
  await flush();
  assert.equal(
    vm.runInContext("lyricPosition()", sourceHarness.scope),
    11000,
    "Remote seek updates text",
  );
  sample = {
    ...sample,
    position: 2,
    receivedAt: Date.now(),
    sampledAt: Date.now(),
  };
  await vm.runInContext("pollSourceClock(true)", sourceHarness.scope);
  assert.equal(
    vm.runInContext("lyricPosition()", sourceHarness.scope),
    2000,
    "Remote backwards seek",
  );
  sourceHarness.scope.sampleForRate = {
    position: 5,
    duration: 200,
    paused: false,
    rate: 2,
    sampledAt: 1000,
  };
  assert.equal(
    vm.runInContext("playbackMilliseconds(sampleForRate,2000)", sourceHarness.scope),
    7000,
  );
  sample = { active: false };
  await vm.runInContext("pollSourceClock(true)", sourceHarness.scope);
  assert.equal(
    vm.runInContext("lyricPosition()", sourceHarness.scope),
    2000,
    "Lost source freezes instead of drifting",
  );
  await vm.runInContext("disconnectSerial()", sourceHarness.scope);
  const closedUsb = browserHarness();
  await vm.runInContext("connectSerial()", closedUsb.scope);
  await flush();
  closedUsb.endSerial();
  await flush();
  await flush();
  assert.equal(
    vm.runInContext("ready", closedUsb.scope),
    false,
    "A normally ended USB stream cannot leave a false connected state",
  );
  assert.equal(closedUsb.closed, true);
  assert.equal(closedUsb.elements.get("capture").disabled, true);
  const youtubeMetadata = browserHarness();
  await vm.runInContext("connectSerial()", youtubeMetadata.scope);
  await flush();
  youtubeMetadata.scope.window.PocketRaveSync.read = async () => ({
    active: true,
    position: 58,
    duration: 237,
    rate: 1,
    paused: false,
    title: "50 Cent - Just A Lil Bit (Lyrics)",
    artist: "Big CJ",
    site: "www.youtube.com",
    videoId: "abcdefghijk",
    sampledAt: Date.now(),
    receivedAt: Date.now(),
  });
  await vm.runInContext("startAudio()", youtubeMetadata.scope);
  await flush();
  let songPacket = youtubeMetadata.writes
    .filter((m) => typeof m === "string" && m.startsWith("N,"))
    .at(-1)
    .trim()
    .split(",");
  assert.equal(Buffer.from(songPacket[1], "hex").toString("ascii").trim(), "Just A Lil Bit");
  assert.equal(
    Buffer.from(songPacket[2], "hex").toString("ascii").trim(),
    "50 Cent",
    "The actual title artist replaces the YouTube uploader",
  );
  assert.ok(!youtubeMetadata.elements.get("trackStatus").textContent.includes("Big CJ"));
  youtubeMetadata.scope.youtubeUnknown = {
    active: true,
    site: "youtube.com",
    title: "Some song (Official Audio)",
    artist: "Uploader channel",
  };
  assert.equal(
    vm.runInContext("resolveTrackMetadata(youtubeUnknown).artist", youtubeMetadata.scope),
    "",
    "A channel is not used as a fallback artist",
  );
  assert.equal(
    vm.runInContext("resolveTrackMetadata(youtubeUnknown).title", youtubeMetadata.scope),
    "Some song",
  );
  youtubeMetadata.scope.youtubeLive = {
    active: true,
    site: "youtube.com",
    title: "Queen – Somebody To Love (Live)",
    artist: "Uploader",
  };
  assert.equal(
    vm.runInContext("resolveTrackMetadata(youtubeLive).title", youtubeMetadata.scope),
    "Somebody To Love (Live)",
    "Version information is preserved",
  );
  youtubeMetadata.scope.musicMetadata = {
    active: true,
    site: "music.youtube.com",
    title: "Some song",
    artist: "Catalog artist",
  };
  assert.equal(
    vm.runInContext("resolveTrackMetadata(musicMetadata).artist", youtubeMetadata.scope),
    "Catalog artist",
  );
  const topicCases = [
    [
      {
        active: true,
        site: "youtube.com",
        title: "Some song",
        artist: "50 Cent - Topic",
      },
      { title: "Some song", artist: "50 Cent" },
    ],
    [
      {
        active: true,
        site: "youtube.com",
        title: "50 Cent - Some song - Topic (Lyrics)",
        artist: "Uploader",
      },
      { title: "Some song", artist: "50 Cent" },
    ],
    [
      {
        active: true,
        site: "music.youtube.com",
        title: "Some song – Topic",
        artist: "Artist — Topic",
      },
      { title: "Some song", artist: "Artist" },
    ],
    [
      {
        active: true,
        site: "youtube.com",
        title: "Some song",
        artist: "Various Artists - Topic",
      },
      { title: "Some song", artist: "" },
    ],
    [
      {
        active: true,
        site: "youtube.com",
        title: "Topic - Breaking Me",
        artist: "Topic - Topic",
      },
      { title: "Breaking Me", artist: "Topic" },
    ],
    [
      {
        active: true,
        site: "music.youtube.com",
        title: "Hot Topic",
        artist: "Topic",
      },
      { title: "Hot Topic", artist: "Topic" },
    ],
  ];
  for (const [input, expected] of topicCases) {
    youtubeMetadata.scope.topicSample = input;
    const result = vm.runInContext("resolveTrackMetadata(topicSample)", youtubeMetadata.scope);
    assert.equal(result.title, expected.title);
    assert.equal(result.artist, expected.artist);
  }
  youtubeMetadata.scope.window.PocketRaveSync.read = async () => ({
    active: true,
    position: 0,
    duration: 200,
    rate: 1,
    paused: false,
    title: "Some song",
    artist: "50 Cent - Topic",
    site: "www.youtube.com",
    sampledAt: Date.now(),
    receivedAt: Date.now(),
  });
  await vm.runInContext("pollSourceClock(true)", youtubeMetadata.scope);
  await flush();
  songPacket = youtubeMetadata.writes
    .filter((m) => typeof m === "string" && m.startsWith("N,"))
    .at(-1)
    .trim()
    .split(",");
  assert.equal(
    Buffer.from(songPacket[2], "hex").toString("ascii").trim(),
    "50 Cent",
    "The OLED packet does not contain the Topic channel suffix",
  );
  await vm.runInContext("disconnectSerial()", youtubeMetadata.scope);
  await flush();
  // Metadata is independent of lyrics mode and manual/automatic lyric timing.
  const metadataHarness = browserHarness();
  await vm.runInContext("connectSerial()", metadataHarness.scope);
  await flush();
  let trackSample = {
    active: true,
    position: 10,
    duration: 240,
    paused: false,
    rate: 1,
    title: "Muzică în pixeli",
    artist: "Ștefan Test",
    site: "example.test",
    videoId: "",
    sampledAt: Date.now(),
    receivedAt: Date.now(),
  };
  metadataHarness.scope.window.PocketRaveSync.read = async () => trackSample;
  const trackMessages = () =>
    metadataHarness.writes.filter((m) => typeof m === "string" && m.startsWith("N,"));
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  assert.equal(
    trackMessages().length,
    0,
    "No song identity reaches the board before audio sharing",
  );
  vm.runInContext("syncFromTab=false", metadataHarness.scope);
  await vm.runInContext("startAudio()", metadataHarness.scope);
  await flush();
  assert.equal(
    trackMessages().length,
    1,
    "The selected music source sends metadata in Bare mode with manual lyric timing",
  );
  const decodeField = (hex) => Buffer.from(hex, "hex").toString("ascii");
  let fields = trackMessages().at(-1).trim().split(",");
  assert.equal(fields.length, 4);
  assert.equal(fields[1].length, 84);
  assert.equal(fields[2].length, 84);
  assert.equal(fields[3], "240");
  assert.match(metadataHarness.elements.get("trackStatus").textContent, /4:00 \(240 s\)/);
  assert.equal(decodeField(fields[1]).trim(), "Muzica in pixeli");
  assert.equal(decodeField(fields[2]).trim(), "Stefan Test");
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  assert.equal(
    trackMessages().length,
    1,
    "Repeated playback samples do not restart the OLED title card",
  );
  trackSample = {
    ...trackSample,
    title: "New song with a long title that must wrap across more than two display lines",
    artist: "",
  };
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  assert.equal(trackMessages().length, 2, "A new song updates the OLED");
  fields = trackMessages().at(-1).trim().split(",");
  assert.ok(
    decodeField(fields[1]).trim().endsWith("..."),
    "Long titles are bounded to two readable OLED lines",
  );
  assert.equal(
    decodeField(fields[2]).trim(),
    "Artist indisponibil",
    "Missing artist is not guessed from a channel or title",
  );
  assert.ok(
    trackMessages().every((m) => m.length >= 174 && m.length <= 179),
    "Metadata stays below the firmware's 256-byte receive buffer",
  );
  trackSample = { ...trackSample, duration: 0 };
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  assert.equal(trackMessages().at(-1).trim().split(",")[3], "0");
  assert.match(metadataHarness.elements.get("trackStatus").textContent, /Durată indisponibilă/);
  trackSample = { ...trackSample, duration: 252.9 };
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  assert.equal(
    trackMessages().at(-1).trim().split(",")[3],
    "252",
    "Duration is refreshed when the player supplies it after loading",
  );
  assert.match(metadataHarness.elements.get("trackStatus").textContent, /4:12 \(252 s\)/);
  for (const duration of [-1, Infinity, NaN, 604801]) {
    metadataHarness.scope.durationForTest = duration;
    const encoded = vm.runInContext(
      'encodeTrackInfo("Test title","Test artist",durationForTest)',
      metadataHarness.scope,
    );
    assert.equal(encoded.trim().split(",")[3], "0", "Invalid durations do not reach the firmware");
  }
  trackSample = { ...trackSample, ad: true };
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  assert.equal(
    metadataHarness.writes.at(-1),
    "N\n",
    "Advertisements clear song metadata instead of displaying it",
  );
  trackSample = {
    ...trackSample,
    ad: false,
    title: "Back to music",
    artist: "Test artist",
  };
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  const messagesBeforeStop = trackMessages().length;
  await vm.runInContext("stopAudio()", metadataHarness.scope);
  await flush();
  assert.equal(metadataHarness.elements.get("trackStatus").hidden, true);
  await vm.runInContext("startAudio()", metadataHarness.scope);
  await flush();
  assert.equal(
    trackMessages().length,
    messagesBeforeStop + 1,
    "Sharing again shows the same song once more",
  );
  trackSample = { active: false };
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  assert.equal(metadataHarness.writes.at(-1), "N\n", "A lost source clears outdated song identity");
  assert.match(metadataHarness.elements.get("trackStatus").textContent, /aceeași filă/);
  metadataHarness.scope.window.PocketRaveSync.read = async () => {
    throw Error("Extension missing");
  };
  await vm.runInContext("pollSourceClock(true)", metadataHarness.scope);
  await flush();
  assert.match(metadataHarness.elements.get("trackStatus").textContent, /Extension missing/);
  assert.equal(
    vm.runInContext("Boolean(stream)", metadataHarness.scope),
    true,
    "Missing metadata leaves audio capture running",
  );
  await vm.runInContext("disconnectSerial()", metadataHarness.scope);
  await flush();
  const clipHarness = browserHarness();
  await vm.runInContext("connectSerial()", clipHarness.scope);
  await flush();
  let clipSample = {
    active: true,
    position: 5,
    duration: 200,
    rate: 1,
    paused: true,
    title: "Artist - Song (Lyrics)",
    artist: "Uploader channel",
    site: "www.youtube.com",
    videoId: "abcdefghijk",
    sampledAt: Date.now(),
    receivedAt: Date.now(),
  };
  clipHarness.scope.window.PocketRaveSync.read = async () => clipSample;
  vm.runInContext("syncFromTab=false", clipHarness.scope);
  await vm.runInContext("startAudio()", clipHarness.scope);
  await flush();
  clipHarness.elements.get("visualMode").value = "1";
  clipHarness.elements.get("visualMode").listeners.change();
  clipHarness.scope.clipLyrics = "[00:00.00]First line\n[00:05.00]Second line";
  vm.runInContext("applyLyricsText(clipLyrics)", clipHarness.scope);
  await flush();
  assert.equal(clipHarness.elements.get("sourceClip").hidden, false);
  assert.equal(clipHarness.elements.get("sourceClipTitle").textContent, "Song");
  assert.equal(clipHarness.elements.get("sourceClipArtist").textContent, "Artist");
  assert.equal(
    clipHarness.elements.get("sourceClipImage").src,
    "https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg",
  );
  assert.equal(clipHarness.elements.get("syncSourceClip").disabled, false);
  const clipStream = vm.runInContext("stream", clipHarness.scope);
  await clipHarness.elements.get("syncSourceClip").listeners.click();
  await flush();
  assert.equal(vm.runInContext("syncFromTab", clipHarness.scope), true);
  assert.equal(vm.runInContext("lyricPosition()", clipHarness.scope), 5000);
  assert.equal(vm.runInContext("stream", clipHarness.scope), clipStream);
  assert.equal(clipHarness.captureCalls, 1);
  assert.match(
    clipHarness.elements.get("sourceClipStatus").textContent,
    /urmăresc timpul acestui clip/,
  );
  clipSample = { ...clipSample, videoId: "zzzzzzzzzzz" };
  await clipHarness.elements.get("syncSourceClip").listeners.click();
  await flush();
  assert.equal(
    vm.runInContext("clipSynchronized", clipHarness.scope),
    false,
    "Changing the source cannot finish the old synchronization",
  );
  assert.equal(vm.runInContext("sourceClip.videoId", clipHarness.scope), "zzzzzzzzzzz");
  clipSample = { ...clipSample, videoId: "not-a-video-id" };
  await vm.runInContext("pollSourceClock(true)", clipHarness.scope);
  await flush();
  assert.equal(
    clipHarness.elements.get("sourceClip").hidden,
    false,
    "An active source with known metadata keeps its synchronization card without a video ID",
  );
  assert.equal(
    clipHarness.elements.get("sourceClipImage").src,
    "http://127.0.0.1:8765/assets/audio-source.svg",
    "Missing video IDs use a neutral image, not a guessed video thumbnail",
  );
  vm.runInContext("applyLyricsText(clipLyrics)", clipHarness.scope);
  await clipHarness.elements.get("syncSourceClip").listeners.click();
  await flush();
  assert.equal(
    vm.runInContext("clipSynchronized", clipHarness.scope),
    true,
    "The known player clock can synchronize without a video ID",
  );
  assert.equal(vm.runInContext("lyricPosition()", clipHarness.scope), 5000);
  await vm.runInContext("stopAudio()", clipHarness.scope);
  await flush();
  assert.equal(clipHarness.elements.get("sourceClip").hidden, true);
  await vm.runInContext("disconnectSerial()", clipHarness.scope);
  const oneCard = browserHarness();
  await vm.runInContext("connectSerial()", oneCard.scope);
  await flush();
  vm.runInContext("syncFromTab=false", oneCard.scope);
  const cardSample = {
    active: true,
    position: 5,
    duration: 209,
    rate: 1,
    paused: true,
    title: "The Neighbourhood - A Little Death",
    artist: "Uploader",
    site: "youtube.com",
    videoId: "abcdefghijk",
    sampledAt: Date.now(),
    receivedAt: Date.now(),
  };
  oneCard.scope.window.PocketRaveSync.read = async () => cardSample;
  await vm.runInContext("startAudio()", oneCard.scope);
  await flush();
  oneCard.elements.get("visualMode").value = "1";
  oneCard.elements.get("visualMode").listeners.change();
  assert.equal(vm.runInContext("lyricDocument.timed", oneCard.scope), false);
  assert.equal(
    oneCard.elements.get("syncSourceClip").disabled,
    false,
    "The clip is clickable before timed lyrics are loaded",
  );
  let cardRequests = 0;
  const selectedLyrics = "[00:00.00]First line\n[00:05.00]Second line";
  const alternatives = [
    {
      id: 200,
      trackName: "A Little Death",
      artistName: "The Neighbourhood",
      duration: 190,
      syncedLyrics: "[00:00.00]Wrong version",
    },
    {
      id: 202,
      trackName: "A Little Death",
      artistName: "The Neighbourhood",
      duration: 210,
      syncedLyrics: "[00:00.00]Other version",
    },
    {
      id: 201,
      trackName: "A Little Death",
      artistName: "The Neighbourhood",
      duration: 209,
      syncedLyrics: selectedLyrics,
    },
    {
      id: 203,
      trackName: "A Little Death",
      artistName: "The Neighbourhood",
      duration: 209,
      syncedLyrics: selectedLyrics,
    },
    {
      id: 204,
      trackName: "A Little Death",
      artistName: "Another artist",
      duration: 209,
      syncedLyrics: "[00:00.00]Wrong artist",
    },
  ];
  oneCard.scope.fetch = async () => {
    cardRequests++;
    return new Response(JSON.stringify(alternatives), {
      headers: { "Content-Type": "application/json" },
    });
  };
  const sharedStream = vm.runInContext("stream", oneCard.scope);
  await oneCard.elements.get("syncSourceClip").listeners.click();
  await flush();
  assert.equal(cardRequests, 1);
  assert.equal(vm.runInContext("lyricDocument.timed", oneCard.scope), true);
  assert.equal(
    vm.runInContext(
      "lyricDocument.pages.map(page => page.lines.join(' ')).join(' ')",
      oneCard.scope,
    ),
    "First line Second line",
    "Closest matching duration is selected despite duplicate results",
  );
  assert.equal(vm.runInContext("lyricPosition()", oneCard.scope), 5000);
  assert.equal(vm.runInContext("stream", oneCard.scope), sharedStream);
  assert.equal(oneCard.captureCalls, 1);
  assert.match(oneCard.elements.get("sourceClipStatus").textContent, /urmăresc timpul/);
  assert.ok(
    !html.includes('id="lookupResults"') &&
      !html.includes('id="lyricsEarlier"') &&
      !html.includes('id="lyricsLater"'),
  );
  assert.ok(!html.includes('<details class="extension-help"'));
  await vm.runInContext("disconnectSerial()", oneCard.scope);
  await flush();

  const recoveredSource = browserHarness();
  await vm.runInContext("connectSerial()", recoveredSource.scope);
  await flush();
  recoveredSource.elements.get("visualMode").value = "1";
  recoveredSource.elements.get("visualMode").listeners.change();
  let recoveredSample = { ...cardSample, sampledAt: Date.now(), receivedAt: Date.now() };
  recoveredSource.scope.window.PocketRaveSync.read = async () => recoveredSample;
  recoveredSource.scope.fetch = async () =>
    new Response(JSON.stringify(alternatives), { headers: { "Content-Type": "application/json" } });
  await vm.runInContext("startAudio()", recoveredSource.scope);
  await flush();
  assert.equal(vm.runInContext("lyricDocument.timed", recoveredSource.scope), true);
  recoveredSample = { active: false, reason: "EXPIRED" };
  await vm.runInContext("pollSourceClock(true)", recoveredSource.scope);
  await flush();
  assert.equal(vm.runInContext("lyricDocument.pages.length", recoveredSource.scope), 0);
  recoveredSample = { ...cardSample, sampledAt: Date.now(), receivedAt: Date.now() };
  await vm.runInContext("pollSourceClock(true)", recoveredSource.scope);
  await flush();
  assert.equal(
    vm.runInContext("lyricDocument.timed", recoveredSource.scope),
    true,
    "A returning source must reload its timed lyrics after a temporary interruption",
  );
  await vm.runInContext("disconnectSerial()", recoveredSource.scope);
  const noIdCard = browserHarness();
  await vm.runInContext("connectSerial()", noIdCard.scope);
  await flush();
  let noIdSample = { ...cardSample, videoId: "" };
  noIdCard.scope.window.PocketRaveSync.read = async () => ({
    ...noIdSample,
    sampledAt: Date.now(),
    receivedAt: Date.now(),
  });
  noIdCard.scope.fetch = async () =>
    new Response(JSON.stringify(alternatives), { headers: { "Content-Type": "application/json" } });
  vm.runInContext("syncFromTab=false", noIdCard.scope);
  await vm.runInContext("startAudio()", noIdCard.scope);
  await flush();
  noIdCard.elements.get("visualMode").value = "1";
  noIdCard.elements.get("visualMode").listeners.change();
  assert.equal(
    noIdCard.elements.get("sourceClip").hidden,
    false,
    "Metadata alone is sufficient to show the real active source card",
  );
  assert.equal(noIdCard.elements.get("sourceClipTitle").textContent, "A Little Death");
  assert.equal(noIdCard.elements.get("syncSourceClip").disabled, false);
  await noIdCard.elements.get("syncSourceClip").listeners.click();
  await flush();
  assert.equal(vm.runInContext("lyricDocument.timed", noIdCard.scope), true);
  assert.equal(vm.runInContext("lyricPosition()", noIdCard.scope), 5000);
  assert.equal(noIdCard.captureCalls, 1);
  noIdSample = { ...noIdSample, title: "Artist - Another Song", duration: 220 };
  await vm.runInContext("pollSourceClock(true)", noIdCard.scope);
  await flush();
  assert.equal(
    vm.runInContext("clipSynchronized", noIdCard.scope),
    false,
    "Changed metadata invalidates the previous source binding",
  );
  assert.equal(noIdCard.elements.get("sourceClipTitle").textContent, "Another Song");
  noIdSample = { active: false };
  await vm.runInContext("pollSourceClock(true)", noIdCard.scope);
  await flush();
  assert.equal(
    noIdCard.elements.get("sourceClip").hidden,
    true,
    "A disconnected source is not presented as a current clip",
  );
  await vm.runInContext("disconnectSerial()", noIdCard.scope);
  console.log(
    "PASS: source cards and timed lookup work with title/artist/player clock but no video ID; no video is guessed; source changes still invalidate synchronization",
  );

  for (const mode of ["1", "2", "3"]) {
    const lyricsMode = browserHarness();
    await vm.runInContext("connectSerial()", lyricsMode.scope);
    await flush();
    lyricsMode.elements.get("visualMode").value = mode;
    lyricsMode.elements.get("visualMode").listeners.change();
    lyricsMode.scope.window.PocketRaveSync.read = async () => ({
      ...cardSample,
      sampledAt: Date.now(),
      receivedAt: Date.now(),
    });
    lyricsMode.scope.fetch = async () =>
      new Response(JSON.stringify(alternatives), {
        headers: { "Content-Type": "application/json" },
      });
    await vm.runInContext("startAudio()", lyricsMode.scope);
    await flush();
    assert.equal(
      vm.runInContext("lyricDocument.timed", lyricsMode.scope),
      true,
      "Timed lookup runs in lyrics mode " + mode,
    );
    assert.equal(
      lyricsMode.elements.get("sourceClip").hidden,
      false,
      "Clip card is available in lyrics mode " + mode,
    );
    assert.equal(lyricsMode.elements.get("lyricsPanel").hidden, false);
    const capture = vm.runInContext("stream", lyricsMode.scope);
    await lyricsMode.elements.get("syncSourceClip").listeners.click();
    await flush();
    assert.equal(vm.runInContext("lyricPosition()", lyricsMode.scope), 5000);
    assert.equal(lyricsMode.elements.get("lyricPreview").textContent, "Second line");
    assert.equal(lyricsMode.elements.get("lyricTime").textContent, "0:05.00");
    assert.equal(
      vm.runInContext("stream", lyricsMode.scope),
      capture,
      "Mode synchronization preserves shared audio",
    );
    assert.equal(lyricsMode.captureCalls, 1);
    await vm.runInContext("disconnectSerial()", lyricsMode.scope);
  }
  console.log(
    "PASS: four mode commands; all lyrics layouts support LRC lookup, clip card, source-clock synchronization and preserved audio capture",
  );

  // Delayed async work must not revive data after stop, clear, or source changes.
  const delayedSource = browserHarness();
  await vm.runInContext("connectSerial()", delayedSource.scope);
  await flush();
  await vm.runInContext("startAudio()", delayedSource.scope);
  await flush();
  let finishSource;
  delayedSource.scope.window.PocketRaveSync.read = () =>
    new Promise((resolve) => {
      finishSource = resolve;
    });
  const pendingSource = vm.runInContext("pollSourceClock(true)", delayedSource.scope);
  await flush();
  await vm.runInContext("stopAudio()", delayedSource.scope);
  await flush();
  const writesAfterStop = delayedSource.writes.length;
  finishSource({
    ...cardSample,
    sampledAt: Date.now(),
    receivedAt: Date.now(),
  });
  await pendingSource;
  await flush();
  assert.equal(vm.runInContext("sourceClip", delayedSource.scope), null);
  assert.equal(vm.runInContext("sharedClock", delayedSource.scope), null);
  assert.equal(delayedSource.elements.get("trackStatus").hidden, true);
  assert.equal(
    delayedSource.writes.length,
    writesAfterStop,
    "Late metadata must not write to the board after stop",
  );
  await vm.runInContext("disconnectSerial()", delayedSource.scope);

  const delayedLyrics = browserHarness();
  let finishLyrics;
  delayedLyrics.scope.fetch = () =>
    new Promise((resolve) => {
      finishLyrics = resolve;
    });
  vm.runInContext('setTrackSearch("Test Song","Test Artist")', delayedLyrics.scope);
  const pendingLyrics = vm.runInContext("searchTimedLyrics()", delayedLyrics.scope);
  await flush();
  await vm.runInContext("stopAudio()", delayedLyrics.scope);
  finishLyrics(
    new Response(JSON.stringify([serviceRecord]), {
      headers: { "Content-Type": "application/json" },
    }),
  );
  await pendingLyrics;
  await flush();
  assert.equal(
    vm.runInContext("lyricDocument.pages.length", delayedLyrics.scope),
    0,
    "Stop cancels a late lyrics response",
  );
  assert.equal(vm.runInContext("lyricsSearchBusy", delayedLyrics.scope), false);

  const sharedStop = browserHarness();
  await vm.runInContext("connectSerial()", sharedStop.scope);
  await flush();
  await vm.runInContext("startAudio()", sharedStop.scope);
  await flush();
  let finishClose;
  vm.runInContext("context", sharedStop.scope).close = () =>
    new Promise((resolve) => {
      finishClose = resolve;
    });
  const firstStop = vm.runInContext("stopAudio()", sharedStop.scope);
  const secondStop = vm.runInContext("stopAudio()", sharedStop.scope);
  assert.equal(firstStop, secondStop, "Concurrent stops share a single teardown task");
  const disconnectDuringStop = vm.runInContext("disconnectSerial()", sharedStop.scope);
  await flush();
  assert.equal(sharedStop.closed, false, "USB is not released before audio teardown finishes");
  finishClose();
  await firstStop;
  await secondStop;
  await disconnectDuringStop;
  await flush();
  assert.equal(sharedStop.closed, true);
  console.log(
    "PASS: concurrent stop/disconnect waits for the same audio teardown and releases USB only after context closure",
  );

  const delayedPicker = browserHarness();
  await vm.runInContext("connectSerial()", delayedPicker.scope);
  await flush();
  let finishPicker,
    pickerCalls = 0,
    stoppedTracks = 0;
  delayedPicker.scope.navigator.mediaDevices.getDisplayMedia = () => {
    pickerCalls++;
    return new Promise((resolve) => {
      finishPicker = resolve;
    });
  };
  const pendingPicker = vm.runInContext("startAudio()", delayedPicker.scope);
  await flush();
  await vm.runInContext("startAudio()", delayedPicker.scope);
  assert.equal(pickerCalls, 1, "A repeated click cannot open a second capture picker");
  await vm.runInContext("disconnectSerial()", delayedPicker.scope);
  await flush();
  finishPicker({
    getTracks: () => [
      {
        stop() {
          stoppedTracks++;
        },
      },
    ],
  });
  await pendingPicker;
  await flush();
  assert.equal(stoppedTracks, 1, "A picker completed after disconnect releases its captured track");
  assert.equal(vm.runInContext("stream", delayedPicker.scope), null);
  assert.equal(vm.runInContext("capturePending", delayedPicker.scope), false);
  assert.equal(delayedPicker.closed, true);
  console.log(
    "PASS: stopped capture rejects late metadata, stopped lyrics requests stay cancelled, duplicate pickers are blocked and late captured tracks are released",
  );

  console.log(
    "PASS: one clickable clip loads the closest matching timed lyrics, handles duplicates without a result list, syncs the live position and preserves capture",
  );
  console.log(
    "PASS: exact source clip thumbnail, artist/title, timed-lyrics click synchronization, capture preservation, source-change guard and missing-ID fallback",
  );
  console.log(
    "PASS: OLED track metadata in both clock modes; ASCII, bounded fields, title wrapping, deduplication, song changes, missing artist, ad/source clearing and reshare",
  );
  console.log(
    "PASS: DSP silence, bass rejection, real wave samples, " +
      events +
      " drum onsets; packet bounds; UI/serial handshake; live transport; stop/release; capture activation before async resume; exact capture/worklet diagnostics; binary ACK backpressure, stale ACKs, latest-frame selection, both modes; 16 spectral bands; read-only timed lyrics and rejection of untimed text, offsets, ASCII encoding, live page timing; automatic timed lookup from a music tab, preserved capture/clock, metadata validation, rate limits, missing timings and real-tab clock pause/seek/rate/staleness.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
