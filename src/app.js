import { formatDuration, formatLyricTimestamp } from "./core/display.mjs";
import {
  parseLyricText,
  chooseClockRecord,
  validLyricRecords,
  findLyricPage,
} from "./core/lyrics.mjs";
import {
  resolveTrackMetadata,
  clipSourceKey,
  sourceLookupKey,
  playbackMilliseconds,
} from "./core/metadata.mjs";
import { encodeFrame, encodeLyricPage, encodeTrackInfo } from "./core/protocol.mjs";

const $ = (id) => document.getElementById(id);
const encoder = new TextEncoder();
let port = null,
  reader = null,
  writer = null,
  readTask = null,
  drainTask = null;
let ready = false,
  closing = false,
  connecting = false;
let controlQueue = [],
  latestFrame = null,
  helloTimer = null,
  helloTimeout = null;
let inFlight = null,
  nextFrameId = 0;
let stream = null,
  context = null,
  source = null,
  audioNode = null,
  stoppingAudio = null;
let lastFrame = { level: 0, bass: 0, counter: 0, wave: new Array(48).fill(0) };
let lastSoundAt = 0,
  quietNotice = false;
// An async result may update the UI only while its capture session is current.
let captureSession = 0,
  capturePending = false;

let searchGeneration = 0,
  lookupBlockedUntil = 0;
let lyricSourceKey = null;
let trackSearchTitle = "",
  trackSearchArtist = "",
  lyricsSearchBusy = false,
  activeLyricsLookup = null;
// Mode IDs are shared with the Arduino firmware: 0 bars, 1 bars/lyrics/header,
// 2 lyrics only, 3 bars/lyrics without header.
function isLyricsMode() {
  return ["1", "2", "3"].includes($("visualMode").value);
}

// Track identity and timed-lyrics lookup.
function setTrackSearch(title, artist = "") {
  trackSearchTitle = String(title || "")
    .trim()
    .slice(0, 200);
  trackSearchArtist = String(artist || "")
    .trim()
    .slice(0, 200);
}
const lyricSearchCache = new Map();

function refreshCaptureHint() {
  $("captureHelp").textContent =
    "Alege fila în care asculți melodia și bifează Share tab audio, apoi Share.";
  if (!stream) $("capture").textContent = "Alege fila cu muzică";
}
async function lrclibSearch(params) {
  if (Date.now() < lookupBlockedUntil)
    throw Error(
      "Serviciul este ocupat. Reîncearcă peste " +
        Math.ceil((lookupBlockedUntil - Date.now()) / 1000) +
        " secunde.",
    );
  const query = params.toString(),
    cached = lyricSearchCache.get(query);
  if (cached && Date.now() - cached.at < 600000) return cached.records;
  const response = await fetch("https://lrclib.net/api/search?" + query, {
    headers: {
      "Lrclib-Client": "PocketRave/1.1 (https://pocketrave.ana-prepelita.workers.dev/)",
    },
    signal: AbortSignal.timeout(12000),
  });
  if (response.status === 429 || response.status === 503) {
    const header = response.headers.get("Retry-After");
    let seconds = Number(header);
    if (!Number.isFinite(seconds) || seconds <= 0)
      seconds = Math.max(1, (Date.parse(header) - Date.now()) / 1000) || 30;
    lookupBlockedUntil = Date.now() + seconds * 1000 * (1 + Math.random() * 0.2);
    throw Error(
      "Serviciul de versuri este ocupat. Reîncearcă peste " + Math.ceil(seconds) + " secunde.",
    );
  }
  if (!response.ok) throw Error("Căutarea versurilor a eșuat (" + response.status + ").");
  if (!(response.headers.get("Content-Type") || "").includes("json"))
    throw Error("Serviciul a trimis un răspuns neașteptat.");
  const records = await response.json();
  const safe = validLyricRecords(records);
  if (lyricSearchCache.size >= 20 && !lyricSearchCache.has(query))
    lyricSearchCache.delete(lyricSearchCache.keys().next().value);
  lyricSearchCache.set(query, { at: Date.now(), records: safe });
  return safe;
}

function applyTimedRecord(record) {
  if (!record.syncedLyrics || !parseLyricText(record.syncedLyrics).timed)
    throw Error("Această înregistrare nu conține timpi de sincronizare.");
  setTrackSearch(record.trackName, record.artistName);
  applyLyricsText(
    record.syncedLyrics,
    (record.artistName || "") + " — " + (record.trackName || ""),
    true,
  );
  $("lookupStatus").textContent = "Versuri cu timpi încărcate.";
}
function searchTimedLyrics(automatic = false) {
  const title = trackSearchTitle,
    artist = trackSearchArtist;
  if (!title) {
    if (!automatic) notify("Nu am identificat titlul melodiei.");
    return Promise.resolve(null);
  }
  const sourceKey = automatic ? sourceClip?.key : null;
  const key = JSON.stringify([title, artist, sourceKey, automatic]);
  if (activeLyricsLookup?.key === key) return activeLyricsLookup.promise;
  const promise = performTimedLyricsSearch(title, artist, automatic, sourceKey);
  const lookup = { key, promise };
  activeLyricsLookup = lookup;
  promise.then(
    () => {
      if (activeLyricsLookup === lookup) activeLyricsLookup = null;
    },
    () => {
      if (activeLyricsLookup === lookup) activeLyricsLookup = null;
    },
  );
  return promise;
}
async function performTimedLyricsSearch(title, artist, automatic, sourceKey) {
  const generation = ++searchGeneration;
  lyricsSearchBusy = true;
  renderSourceClip();
  $("lookupStatus").textContent = "Caut versuri pentru acest clip…";
  try {
    const params = automatic
      ? new URLSearchParams({ q: [artist, title].filter(Boolean).join(" ") })
      : new URLSearchParams({ track_name: title });
    if (artist && !automatic) params.set("artist_name", artist);
    let records = await lrclibSearch(params);
    if (!records.length && artist)
      records = await lrclibSearch(
        new URLSearchParams({ q: automatic ? title : artist + " " + title }),
      );
    if (generation !== searchGeneration) return null;
    if (sourceKey && sourceClip?.key !== sourceKey) {
      $("lookupStatus").textContent = "Fila muzicală s-a schimbat. Apasă pe noul clip.";
      return null;
    }
    const timed = records.filter(
      (record) =>
        typeof record.syncedLyrics === "string" && /\[\d{1,3}:\d{2}/.test(record.syncedLyrics),
    );
    if (!timed.length) {
      $("lookupStatus").textContent =
        "Nu sunt disponibile versuri cu timpi pentru această înregistrare.";
      return null;
    }
    const duration = sharedClockIsFresh() ? sharedClock.duration : 0;
    const selected = chooseClockRecord(timed, title, artist, duration, automatic);
    if (!selected) {
      $("lookupStatus").textContent = duration
        ? "Nu am găsit o variantă de versuri potrivită duratei acestui clip."
        : "Durata clipului nu este încă disponibilă. Pornește melodia și apasă din nou pe clip.";
      return null;
    }
    applyTimedRecord(selected);
    return selected;
  } catch (error) {
    if (generation === searchGeneration)
      $("lookupStatus").textContent =
        error.name === "TimeoutError"
          ? "Serviciul de versuri nu răspunde. Apasă din nou pe clip."
          : error.message;
    return null;
  } finally {
    if (generation === searchGeneration) {
      lyricsSearchBusy = false;
      renderSourceClip();
    }
  }
}
let syncFromTab = true,
  sharedClock = null,
  sourceWasSeen = false,
  lastSharedPosition = 0;
let sourcePolling = false,
  lastSourcePoll = -1000,
  lastSourceLookup = "";
let sourceClip = null,
  clipSynchronized = false,
  clipSyncBusy = false,
  clipSyncError = "";
let clipSyncRequest = 0;
// Source clip and synchronization lifecycle.
function cancelLyricsLookup() {
  searchGeneration++;
  activeLyricsLookup = null;
  lyricsSearchBusy = false;
  $("lookupStatus").textContent = "";
}
function resetClipSync() {
  clipSyncRequest++;
  clipSynchronized = false;
  clipSyncBusy = false;
  clipSyncError = "";
}

function updateSourceClip(state) {
  const key = clipSourceKey(state);
  const videoId = /^[A-Za-z0-9_-]{11}$/.test(state?.videoId || "") ? state.videoId : "";
  const next = key ? { ...state, key, videoId } : null;
  if (next?.key !== sourceClip?.key) {
    lastSourceLookup = "";
    resetClipSync();
    cancelLyricsLookup();
    if (lyricSourceKey) {
      lyricDocument = { pages: [], duration: 0, timed: false };
      lyricSourceKey = null;
      lastLyricKey = null;
    }
  }
  sourceClip = next;
  renderSourceClip();
  renderTimedLyrics();
}
function renderSourceClip() {
  const show = Boolean(sourceClip && isLyricsMode());
  $("sourceClip").hidden = !show;
  if (!show) {
    $("syncSourceClip").disabled = true;
    return;
  }
  $("sourceClipTitle").textContent = sourceClip.title || "Clipul identificat";
  $("sourceClipArtist").textContent = sourceClip.artist || "Artist indisponibil";
  $("sourceClipDuration").textContent =
    sourceClip.duration > 0
      ? "Durată: " + formatDuration(sourceClip.duration)
      : "Durată indisponibilă";
  const thumbnail = sourceClip.videoId
    ? "https://i.ytimg.com/vi/" + sourceClip.videoId + "/mqdefault.jpg"
    : new URL("/assets/audio-source.svg", window.location.origin).href;
  $("sourceClipImage").alt = sourceClip.videoId
    ? "Miniatura clipului identificat"
    : "Sursa audio conectată";
  if ($("sourceClipImage").src !== thumbnail) $("sourceClipImage").src = thumbnail;
  const sourceReady = ready && Boolean(stream) && sharedClockIsFresh();
  $("syncSourceClip").disabled = !sourceReady || clipSyncBusy || lyricsSearchBusy;
  $("sourceClipStatus").textContent = clipSyncBusy
    ? "Pregătesc sincronizarea…"
    : lyricsSearchBusy
      ? "Caut versuri pentru acest clip…"
      : clipSyncError ||
        (clipSynchronized
          ? "Versurile urmăresc timpul acestui clip."
          : sourceReady
            ? "Apasă pe clip pentru a încărca și sincroniza versurile."
            : "Aștept legătura cu fila melodiei.");
  $("sourceClipStatus").classList.toggle("ok", clipSynchronized && !clipSyncError);
}
async function syncSourceClip() {
  const sourceKey = sourceClip?.key;
  if (!sourceKey || !ready || !stream || clipSyncBusy || lyricsSearchBusy) return;
  const request = ++clipSyncRequest;
  clipSyncBusy = true;
  clipSyncError = "";
  renderSourceClip();
  try {
    await pollSourceClock(true);
    if (request !== clipSyncRequest) return;
    if (sourceClip?.key !== sourceKey || !sharedClockIsFresh()) {
      clipSynchronized = false;
      clipSyncError = "Fila muzicală s-a schimbat. Verifică noul clip înainte de sincronizare.";
      return;
    }
    lastSourceLookup = sourceLookupKey(sharedClock);
    if (!lyricDocument.timed || !lyricDocument.pages.length) {
      setTrackSearch(sourceClip.title, sourceClip.artist);
      await searchTimedLyrics(true);
      if (request !== clipSyncRequest) return;
      if (sourceClip?.key !== sourceKey) {
        clipSyncError = "Fila muzicală s-a schimbat. Apasă pe noul clip.";
        return;
      }
      if (!lyricDocument.timed || !lyricDocument.pages.length) {
        clipSyncError =
          $("lookupStatus").textContent || "Nu am găsit versuri cu timpi pentru acest clip.";
        return;
      }
    }
    if (!sharedClockIsFresh()) await pollSourceClock(true);
    if (request !== clipSyncRequest) return;
    if (sourceClip?.key !== sourceKey || !sharedClockIsFresh()) {
      clipSynchronized = false;
      clipSyncError = "Legătura cu acest clip s-a întrerupt. Reactivează fila melodiei.";
      return;
    }
    syncFromTab = true;
    lastSourceLookup = sourceLookupKey(sharedClock);
    lastSharedPosition = playbackMilliseconds(sharedClock, Date.now());
    lastLyricKey = null;
    tickLyrics(true);
    clipSynchronized = true;
    updateLyricsPanel();
  } catch (error) {
    if (request === clipSyncRequest)
      clipSyncError = error.message || "Sincronizarea nu a reușit. Apasă din nou pe clip.";
  } finally {
    if (request === clipSyncRequest) {
      clipSyncBusy = false;
      renderSourceClip();
    }
  }
}
let lastTrackInfoKey = "";
// Track metadata sent to the OLED.

function clearTrackInfoOnBoard(send = true) {
  const hadInfo = Boolean(lastTrackInfoKey);
  lastTrackInfoKey = "";
  if (send && hadInfo && ready) queueControl("N\n");
}
function publishTrackInfo(state) {
  if (!ready || !stream) return;
  $("trackStatus").hidden = false;
  if (!state?.active || state.ad) {
    clearTrackInfoOnBoard();
    if (!state?.ad && !sourceWasSeen && $("visualMode").value === "0") {
      $("trackStatus").hidden = true;
      return;
    }
    const sourceIssues = {
      NO_SOURCE: "Nu este selectată o filă muzicală. Apasă o dată extensia în fila melodiei.",
      NO_PLAYER: "Extensia nu găsește playerul. Reîncarcă fila melodiei și reactivează extensia.",
      EXPIRED: "Datele filei s-au oprit. Reîncarcă fila melodiei și reactivează extensia.",
    };
    $("trackStatus").textContent = state?.ad
      ? "Publicitate — aștept melodia."
      : sourceIssues[state?.reason] ||
        "Pentru titlu, artist și durată, activează extensia pe aceeași filă pe care o partajezi.";
    $("trackStatus").classList.toggle("ok", false);
    return;
  }
  const title = String(state.title || "").trim(),
    artist = String(state.artist || "").trim();
  if (!title) {
    clearTrackInfoOnBoard();
    $("trackStatus").textContent = "Fila nu oferă titlul melodiei.";
    $("trackStatus").classList.toggle("ok", false);
    return;
  }
  const duration =
    Number.isFinite(state.duration) && state.duration > 0 && state.duration <= 604800
      ? Math.floor(state.duration)
      : 0;
  const key = JSON.stringify([state.site, state.videoId, title, artist, duration]);
  if (key !== lastTrackInfoKey) {
    lastTrackInfoKey = key;
    queueControl(encodeTrackInfo(title, artist, duration));
  }
  $("trackStatus").textContent =
    title +
    " · " +
    (artist || "Artist indisponibil") +
    " · " +
    (duration ? formatDuration(duration) + " (" + duration + " s)" : "Durată indisponibilă");
  $("trackStatus").classList.toggle("ok", true);
}

function sharedClockIsFresh() {
  return Boolean(sharedClock && sharedClock.active && Date.now() - sharedClock.receivedAt < 5000);
}

async function pollSourceClock(force = false) {
  if (!ready || !stream || sourcePolling || (!force && performance.now() - lastSourcePoll < 180))
    return;
  sourcePolling = true;
  lastSourcePoll = performance.now();
  const session = captureSession,
    currentStream = stream;
  try {
    const state = resolveTrackMetadata(await window.PocketRaveSync.read());
    if (session !== captureSession || currentStream !== stream || !ready) return;
    updateSourceClip(state);
    publishTrackInfo(state);
    if (state.active && Number.isFinite(state.position) && Number.isFinite(state.sampledAt)) {
      sharedClock = state;
      sourceWasSeen = true;
      lastSharedPosition = playbackMilliseconds(state, Date.now());
      updateLyricsPanel();
      const key = sourceLookupKey(state);
      if (syncFromTab && !state.ad && state.title && isLyricsMode() && key !== lastSourceLookup) {
        lastSourceLookup = key;
        lyricDocument = { pages: [], duration: 0, timed: false };
        lastLyricKey = null;
        setTrackSearch(state.title, state.artist);
        searchTimedLyrics(true);
      }
    } else {
      sharedClock = null;
    }
    tickLyrics();
    renderSourceClip();
  } catch (error) {
    if (session !== captureSession || currentStream !== stream || !ready) return;
    sharedClock = null;
    updateSourceClip(null);
    if (stream) {
      clearTrackInfoOnBoard();
      $("trackStatus").hidden = !sourceWasSeen && $("visualMode").value === "0";
      $("trackStatus").textContent = error.message || "Reîncarcă extensia și pagina Pocket Rave.";
      $("trackStatus").classList.toggle("ok", false);
    }
  } finally {
    sourcePolling = false;
  }
}

let lyricDocument = { pages: [], duration: 0, timed: false };
let lyricElapsed = 0,
  lyricStarted = 0,
  lyricsRunning = false,
  lastLyricKey = null;
// Lyric parsing, text layout and source-clock timing.

function currentLyricPage() {
  return findLyricPage(lyricDocument, lyricPosition());
}
function renderTimedLyrics() {
  const show =
    isLyricsMode() && lyricDocument.timed && lyricDocument.pages.length > 0 && !sharedClock?.ad;
  $("syncedLyrics").hidden = !show;
  if (!show) return;
  const page = currentLyricPage();
  $("lyricTime").textContent = page ? formatLyricTimestamp(page.cueAt ?? page.at) : "";
  $("lyricPreview").textContent = page ? page.lines.join("\n") : "…";
}

function lyricPosition() {
  if (syncFromTab && sharedClockIsFresh()) {
    lastSharedPosition = playbackMilliseconds(sharedClock, Date.now());
    return Math.max(0, lastSharedPosition);
  }
  if (syncFromTab && sourceWasSeen) return Math.max(0, lastSharedPosition);
  return Math.max(0, lyricElapsed + (lyricsRunning ? performance.now() - lyricStarted : 0));
}
function tickLyrics(force = false) {
  renderTimedLyrics();
  if (!ready || !isLyricsMode()) return;
  let lines = ["Apasa clipul", "pentru sincronizare"];
  if (syncFromTab && sharedClockIsFresh() && sharedClock.ad) {
    const blank = encodeLyricPage([]);
    if (blank !== lastLyricKey) {
      lastLyricKey = blank;
      queueControl(blank);
    }
    return;
  }
  if (lyricDocument.pages.length) lines = currentLyricPage()?.lines || [];
  const message = encodeLyricPage(lines);
  if (force || message !== lastLyricKey) {
    lastLyricKey = message;
    queueControl(message);
  }
}
function updateLyricsPanel() {
  const show = isLyricsMode();
  $("lyricsPanel").hidden = !show;
  renderTimedLyrics();
  renderSourceClip();
}
function pauseLyrics() {
  lyricElapsed = Math.max(0, lyricPosition());
  lyricsRunning = false;
}
function applyLyricsText(text, name = "Versuri sincronizate", fromLookup = false) {
  const parsed = parseLyricText(text);
  if (!fromLookup) {
    cancelLyricsLookup();
    resetClipSync();
  }
  lyricDocument = parsed;
  lyricSourceKey = fromLookup ? sourceClip?.key || null : null;
  clipSynchronized = false;
  clipSyncError = "";
  if (!stream) {
    lyricElapsed = 0;
    lyricsRunning = false;
  }
  lastLyricKey = null;
  tickLyrics(true);
  updateLyricsPanel();
  $("lyricsStatus").textContent = lyricDocument.pages.length
    ? name + " · " + lyricDocument.pages.length + " pagini · " + "versuri cu timpi"
    : "Nu ai adăugat versuri.";
}
const canvas = $("wave"),
  paint = canvas.getContext("2d");
const notify = (message) => {
  $("notice").textContent = message;
};
function setStatus(id, text, good = false) {
  $(id).textContent = text;
  $(id).classList.toggle("ok", good);
}
// USB framing, acknowledgements and connection lifecycle.

function queueControl(message) {
  if (!writer) return;
  if (message.startsWith("L,"))
    controlQueue = controlQueue.filter((item) => !item.startsWith("L,"));
  if (message.startsWith("N,") || message === "N\n")
    controlQueue = controlQueue.filter((item) => !item.startsWith("N,") && item !== "N\n");
  if (controlQueue.length < 8) controlQueue.push(message);
  pump();
}
function pump() {
  if (drainTask || !writer || closing) return;
  if (!controlQueue.length && !(ready && latestFrame && !inFlight)) return;
  // Schedule after assigning drainTask, including no-work and error paths.
  drainTask = Promise.resolve()
    .then(async () => {
      try {
        while (writer && !closing) {
          let bytes;
          if (controlQueue.length) {
            bytes = encoder.encode(controlQueue.shift());
          } else if (ready && latestFrame && !inFlight) {
            const frame = latestFrame;
            latestFrame = null;
            const id = nextFrameId;
            nextFrameId = (nextFrameId + 1) & 255;
            bytes = encodeFrame(frame, id);
            inFlight = { id, sent: performance.now() };
          } else break;
          await writer.write(bytes);
        }
      } catch (error) {
        if (!closing) {
          notify("Conexiunea USB s-a întrerupt. Reconectează Arduino.");
          queueMicrotask(() => disconnectSerial());
        }
      }
    })
    .finally(() => {
      drainTask = null;
      if (!closing && writer && (controlQueue.length || (ready && latestFrame && !inFlight))) {
        queueMicrotask(pump);
      }
    });
}
function sendLiveFrame(frame) {
  if (!ready || closing) return;
  if (inFlight && performance.now() - inFlight.sent > 700) {
    inFlight = null;
    setStatus("serialStatus", "Placa nu a confirmat datele audio. Reîncerc…");
  }
  latestFrame = frame;
  pump();
}
function onSerialLine(line) {
  if (line === "POCKET_RAVE_AUDIO_V3") {
    ready = true;
    inFlight = null;
    nextFrameId = 0;
    clearInterval(helloTimer);
    clearTimeout(helloTimeout);
    setStatus("serialStatus", "Arduino conectat · aștept date audio", true);
    $("connect").textContent = "Deconectează Arduino";
    $("connect").disabled = false;
    $("capture").disabled = false;
    setStatus("audioStatus", stream ? "Sunet conectat" : "Alege fila cu melodia", Boolean(stream));
    queueControl("M," + $("visualMode").value + "\n");
    clearTrackInfoOnBoard(false);
    if (stream) pollSourceClock(true);
    updateLyricsPanel();
    lastLyricKey = null;
    tickLyrics(true);
    return;
  }
  const ack = line.match(/^ACK,(\d+),(\d+)$/);
  if (ack && inFlight && Number(ack[1]) === inFlight.id) {
    inFlight = null;
    setStatus("serialStatus", "Placa primește audio · " + ack[2] + " cadre confirmate", true);
    pump();
    return;
  }
  const nak = line.match(/^NAK,(\d+)$/);
  if (nak && inFlight && Number(nak[1]) === inFlight.id) {
    inFlight = null;
    setStatus("serialStatus", "Reîncerc trimiterea cadrului audio…");
    pump();
  }
}
async function serialReader() {
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (reader && !closing) {
      const { value, done } = await reader.read();
      if (done) {
        if (!closing) {
          ready = false;
          notify("Conexiunea USB s-a închis. Apasă din nou Conectează Arduino.");
          queueMicrotask(() => disconnectSerial());
        }
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop().slice(-1024);
      for (const line of lines) onSerialLine(line.trim());
    }
  } catch (error) {
    if (!closing) {
      notify("Placa a fost deconectată. Verifică USB-ul și reconectează.");
      queueMicrotask(() => disconnectSerial());
    }
  } finally {
    if (reader) {
      try {
        reader.releaseLock();
      } catch {}
      reader = null;
    }
  }
}
async function connectSerial() {
  if (port) {
    await disconnectSerial();
    return;
  }
  if (!("serial" in navigator)) {
    notify("Deschide acest fișier în Google Chrome sau Microsoft Edge pe calculator.");
    return;
  }
  if (connecting) return;
  connecting = true;
  $("connect").disabled = true;
  notify("");
  try {
    const selected = await navigator.serial.requestPort();
    await selected.open({ baudRate: 115200, bufferSize: 4096 });
    port = selected;
    closing = false;
    ready = false;
    await port.setSignals({ dataTerminalReady: true, requestToSend: true });
    writer = port.writable.getWriter();
    reader = port.readable.getReader();
    readTask = serialReader();
    setStatus("serialStatus", "Verific programul de pe Arduino…");
    queueControl("H\n");
    helloTimer = setInterval(() => queueControl("H\n"), 500);
    helloTimeout = setTimeout(() => {
      if (!ready) {
        notify(
          "Încarcă PocketRaveLive.ino în Arduino, apoi închide Serial Monitor și reconectează.",
        );
        disconnectSerial();
      }
    }, 7000);
  } catch (error) {
    const cancelled = error.name === "NotFoundError";
    notify(
      cancelled
        ? "Nu ai ales o placă. Poți încerca din nou."
        : "Nu pot deschide portul. Închide Serial Monitor și orice altă pagină conectată la placă.",
    );
    if (port) await disconnectSerial();
  } finally {
    connecting = false;
    if (!port || ready) $("connect").disabled = false;
  }
}
async function disconnectSerial() {
  if (closing) return;
  closing = true;
  ready = false;
  clearInterval(helloTimer);
  clearTimeout(helloTimeout);
  await stopAudio();
  latestFrame = null;
  inFlight = null;
  controlQueue = [];
  if (reader) {
    try {
      await reader.cancel();
    } catch {}
  }
  if (readTask) {
    try {
      await readTask;
    } catch {}
    readTask = null;
  }
  if (writer) {
    try {
      await writer.abort();
    } catch {}
    if (drainTask) {
      try {
        await drainTask;
      } catch {}
    }
    try {
      writer.releaseLock();
    } catch {}
    writer = null;
  }
  if (port) {
    try {
      await port.close();
    } catch {}
    port = null;
  }
  closing = false;
  connecting = false;
  $("connect").disabled = false;
  $("connect").textContent = "Conectează Arduino";
  $("capture").disabled = true;
  setStatus("serialStatus", "Placă neconectată");
  setStatus("audioStatus", "Aștept conectarea plăcii");
}
// Audio capture; the original tab remains responsible for playback.
async function startAudio() {
  if (!ready || stream || capturePending || stoppingAudio) return;
  if (
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getDisplayMedia ||
    !window.AudioWorkletNode
  ) {
    notify("Capturarea sunetului cere Chrome sau Edge pe calculator.");
    return;
  }
  capturePending = true;
  const session = ++captureSession;
  $("capture").disabled = true;
  notify("");
  let audioStage = "pregătirea sunetului";
  try {
    context = new AudioContext();
    // Both permission-sensitive calls must run directly in the click handler.
    // Do not await resume() before requesting the capture picker.
    const resumeResult = context.resume().then(
      () => null,
      (error) => error,
    );
    audioStage = "selectarea filei";
    setStatus("audioStatus", "Alege fila cu muzică în fereastra browserului…");
    const selectedStream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "browser" },
      audio: { suppressLocalAudioPlayback: false },
      preferCurrentTab: false,
      selfBrowserSurface: "exclude",
      monitorTypeSurfaces: "exclude",
      systemAudio: "exclude",
      surfaceSwitching: "exclude",
    });
    if (session !== captureSession || !ready) {
      for (const track of selectedStream.getTracks()) track.stop();
      return;
    }
    stream = selectedStream;
    audioStage = "verificarea sunetului filei";
    if (!stream.getAudioTracks().length) {
      throw new Error("NO_TAB_AUDIO");
    }
    audioStage = "pornirea sunetului";
    const resumeError = await resumeResult;
    if (session !== captureSession || !ready) return;
    if (resumeError) throw resumeError;
    audioStage = "încărcarea analizei audio";
    await context.audioWorklet.addModule("/rave-worklet.js?v=5");
    if (session !== captureSession || !ready) return;
    audioStage = "conectarea analizei audio";
    source = context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    audioNode = new AudioWorkletNode(context, "rave-audio", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    audioNode.port.postMessage({ sensitivity: Number($("sensitivity").value) });
    lastSoundAt = performance.now();
    quietNotice = false;
    audioNode.port.onmessage = (event) => {
      if (session !== captureSession) return;
      lastFrame = event.data;
      if (lastFrame.level > 2) {
        lastSoundAt = performance.now();
        if (quietNotice) {
          notify("");
          quietNotice = false;
        }
      } else if (performance.now() - lastSoundAt > 7000 && !quietNotice) {
        notify("Liniste");
        quietNotice = true;
      }
      try {
        sendLiveFrame(lastFrame);
        tickLyrics();
        pollSourceClock();
      } catch (error) {
        notify("Eroare USB: " + error.message);
      }
    };
    source.connect(audioNode);
    audioNode.connect(context.destination);
    lyricStarted = performance.now();
    lyricsRunning = true;
    lastLyricKey = null;
    tickLyrics(true);
    for (const track of stream.getTracks())
      track.addEventListener("ended", () => stopAudio(), { once: true });
    setStatus("audioStatus", "Sunetul filei este conectat", true);
    $("liveLabel").textContent = "LIVE";
    $("stop").disabled = false;
    $("capture").textContent = "Fila cu muzică este conectată";
    clearTrackInfoOnBoard();
    $("trackStatus").hidden = !sourceWasSeen && $("visualMode").value === "0";
    $("trackStatus").textContent = "Citesc titlul, artistul și durata din fila muzicii…";
    await pollSourceClock(true);
  } catch (error) {
    if (session !== captureSession) return;
    const reason =
      error.message === "NO_TAB_AUDIO"
        ? "Lipsește sunetul. Alege fila cu muzică și bifează „Share tab audio”, apoi Share."
        : error.name === "NotAllowedError"
          ? "Browserul nu a permis capturarea. Alege fila cu muzică și apasă Share."
          : error.name === "InvalidStateError"
            ? "Selectarea filei nu a pornit. Ține pagina activă și apasă din nou Alege fila cu muzică."
            : "Nu am putut porni analiza audio.";
    const detail =
      error.message === "NO_TAB_AUDIO"
        ? ""
        : "\nDetaliu: " +
          audioStage +
          " · " +
          (error.name || "Eroare") +
          ": " +
          (error.message || "fără mesaj");
    await stopAudio();
    notify(reason + detail);
  } finally {
    if (session === captureSession) capturePending = false;
  }
}
function stopAudio() {
  if (stoppingAudio) return stoppingAudio;
  stoppingAudio = releaseAudio().finally(() => {
    stoppingAudio = null;
  });
  return stoppingAudio;
}
async function releaseAudio() {
  captureSession++;
  capturePending = false;
  cancelLyricsLookup();
  resetClipSync();
  lastSourceLookup = "";
  pauseLyrics();
  sharedClock = null;
  sourceWasSeen = false;
  lastSharedPosition = 0;
  const oldStream = stream,
    oldContext = context;
  stream = null;
  context = null;
  clearTrackInfoOnBoard(false);
  $("trackStatus").hidden = true;
  updateSourceClip(null);
  if (audioNode) {
    audioNode.port.onmessage = null;
    try {
      audioNode.disconnect();
    } catch {}
    audioNode = null;
  }
  if (source) {
    try {
      source.disconnect();
    } catch {}
    source = null;
  }
  if (oldStream) for (const track of oldStream.getTracks()) track.stop();
  if (oldContext) {
    try {
      await oldContext.close();
    } catch {}
  }
  lastFrame = { level: 0, bass: 0, counter: 0, wave: new Array(48).fill(0) };
  latestFrame = null;
  inFlight = null;
  if (ready && !closing) queueControl("X\n");
  $("capture").disabled = !ready;
  $("capture").textContent = "Alege fila cu muzică";
  $("stop").disabled = true;
  $("liveLabel").textContent = "Sunet oprit";
  notify("");
  refreshCaptureHint();
  setStatus("audioStatus", ready ? "Alege fila cu melodia" : "Aștept conectarea plăcii");
}
// Canvas preview and UI events.
function drawPreview() {
  paint.clearRect(0, 0, canvas.width, canvas.height);
  paint.strokeStyle = "#2e4531";
  paint.lineWidth = 1;
  for (let x = 0; x < canvas.width; x += 60) {
    paint.beginPath();
    paint.moveTo(x, 0);
    paint.lineTo(x, 180);
    paint.stroke();
  }
  for (let i = 0; i < 16; i++) {
    const level =
      (lastFrame.wave[i * 3] + lastFrame.wave[i * 3 + 1] + lastFrame.wave[i * 3 + 2]) / 3;
    const height = (level / 255) * 155;
    const pitch = canvas.width / 16;
    paint.fillStyle = "#bdff83";
    paint.fillRect(i * pitch + 7, 170 - height, pitch - 14, height);
  }
  $("bassMeter").style.width = (lastFrame.bass / 255) * 100 + "%";
  $("frameLabel").textContent = stream
    ? lastFrame.level > 2
      ? "Sunet detectat · bas " + Math.round((lastFrame.bass / 255) * 100) + "%"
      : "Liniste"
    : "Aștept muzica";
  requestAnimationFrame(drawPreview);
}
$("connect").addEventListener("click", connectSerial);
$("capture").addEventListener("click", startAudio);
$("stop").addEventListener("click", stopAudio);
$("visualMode").addEventListener("change", () => {
  queueControl("M," + $("visualMode").value + "\n");
  updateLyricsPanel();
  lastLyricKey = null;
  tickLyrics(true);
});
$("sensitivity").addEventListener("input", () => {
  const value = Number($("sensitivity").value);
  $("gainValue").value = value.toFixed(1) + "×";
  if (audioNode) audioNode.port.postMessage({ sensitivity: value });
});
if (navigator.serial)
  navigator.serial.addEventListener("disconnect", () => {
    if (port) {
      notify("USB deconectat. Reconectează placa pentru a continua.");
      disconnectSerial();
    }
  });
if (window.location && window.location.protocol === "file:") {
  notify("Deschide pagina publică Pocket Rave în Google Chrome pe calculator.");
  $("connect").disabled = true;
} else if (!window.isSecureContext || !("serial" in navigator)) {
  notify(
    "Deschide Pocket Rave în Google Chrome pe calculator pentru conexiunea USB și partajarea sunetului.",
  );
  $("connect").disabled = true;
}

$("syncSourceClip").addEventListener("click", syncSourceClip);
setInterval(() => tickLyrics(), 100);
setInterval(() => pollSourceClock(), 250);
refreshCaptureHint();

updateLyricsPanel();

drawPreview();
