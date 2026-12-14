/** @typedef {{ at: number, cueAt: number, lines: string[] }} LyricPage */
/** @typedef {{ pages: LyricPage[], duration: number, timed: boolean }} LyricDocument */
import { oledAscii, wrapLyricPages } from "./display.mjs";

export function parseLyricText(text) {
  if (typeof text !== "string") throw Error("Versurile trebuie să fie text LRC.");
  if (text.length > 100000) throw Error("Fișierul este prea mare pentru versuri.");
  const cues = [];
  const offsetMatch = text.match(/\[offset:([+-]?\d+)\]/i);
  const offset = offsetMatch ? Number(offsetMatch[1]) : 0;
  if (!Number.isSafeInteger(offset) || Math.abs(offset) > 604800000)
    throw Error("Ajustarea timpilor LRC nu este validă.");
  for (const rawLine of text.split(/\r?\n/)) {
    const tags = [...rawLine.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const content = rawLine.replace(/\[[^\]]*\]/g, "").trim();
    for (const tag of tags) {
      if (Number(tag[2]) >= 60) continue;
      const fraction = Number((tag[3] || "").padEnd(3, "0"));
      cues.push({
        time: Math.max(0, (Number(tag[1]) * 60 + Number(tag[2])) * 1000 + fraction + offset),
        text: content,
      });
    }
  }
  if (!cues.length) throw Error("Versurile nu conțin timpi de sincronizare valizi.");
  const pages = [];
  let duration = 0;
  cues.sort((a, b) => a.time - b.time);
  const merged = [];
  for (const cue of cues) {
    if (merged.length && merged.at(-1).time === cue.time) merged.at(-1).text += " " + cue.text;
    else merged.push({ ...cue });
  }
  merged.forEach((cue, i) => {
    const interval = Math.max(1, (merged[i + 1]?.time ?? cue.time + 5000) - cue.time);
    const wrapped = wrapLyricPages(cue.text);
    if (!wrapped.length) pages.push({ at: cue.time, cueAt: cue.time, lines: [] });
    else
      wrapped.forEach((lines, j) =>
        pages.push({ at: cue.time + (interval * j) / wrapped.length, cueAt: cue.time, lines }),
      );
    duration = cue.time + interval;
  });
  return { pages, duration, timed: true };
}

export function normalizedTrack(value) {
  return oledAscii(value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function chooseClockRecord(records, title, artist, duration, allowSwapped) {
  const directMatch = (record) =>
    normalizedTrack(record.trackName) === normalizedTrack(title) &&
    normalizedTrack(record.artistName) === normalizedTrack(artist);
  const matching = records.filter((record) => {
    const swapped =
      allowSwapped &&
      normalizedTrack(record.trackName) === normalizedTrack(artist) &&
      normalizedTrack(record.artistName) === normalizedTrack(title);
    return (
      (directMatch(record) || swapped) &&
      (!duration || Math.abs(Number(record.duration) - duration) <= 2)
    );
  });
  if (!matching.length) return null;
  if (
    !duration &&
    new Set(matching.map((record) => String(record.syncedLyrics).replace(/\r\n?/g, "\n").trim()))
      .size > 1
  )
    return null;
  matching.sort(
    (a, b) =>
      Number(directMatch(b)) - Number(directMatch(a)) ||
      (duration
        ? Math.abs(Number(a.duration) - duration) - Math.abs(Number(b.duration) - duration)
        : 0) ||
      Number(a.id) - Number(b.id),
  );
  return matching[0];
}

/** Ignore malformed service records without trusting optional fields. */
export function validLyricRecords(records) {
  if (!Array.isArray(records)) throw Error("Lista de melodii nu este validă.");
  return records
    .slice(0, 200)
    .filter(
      (record) =>
        record &&
        typeof record === "object" &&
        Number.isSafeInteger(record.id) &&
        record.id > 0 &&
        (record.syncedLyrics === null ||
          record.syncedLyrics === undefined ||
          (typeof record.syncedLyrics === "string" && record.syncedLyrics.length <= 100000)),
    );
}

/** Find the current OLED page, including backward seeks, without modifying the document. */
export function findLyricPage(document, position) {
  if (
    !document.timed ||
    !Number.isFinite(position) ||
    position < 0 ||
    position >= document.duration
  )
    return null;
  let low = 0,
    high = document.pages.length - 1,
    current = null;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const page = document.pages[middle];
    if (page.at <= position) {
      current = page;
      low = middle + 1;
    } else high = middle - 1;
  }
  return current;
}
