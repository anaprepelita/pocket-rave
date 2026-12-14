"use strict";
const assert = require("node:assert/strict");
const {
  parseLyricText,
  findLyricPage,
  validLyricRecords,
  chooseClockRecord,
} = require("../src/core/lyrics.mjs");
const { encodeFrame, encodeLyricPage } = require("../src/core/protocol.mjs");
const { formatLyricTimestamp, oledAscii } = require("../src/core/display.mjs");
const {
  clipSourceKey,
  playbackMilliseconds,
  resolveTrackMetadata,
} = require("../src/core/metadata.mjs");

// A fast next cue must not get stuck behind artificial pagination of the previous cue.
const sentence = Array.from({ length: 35 }, (_, i) => "word" + i).join(" ");
const fast = parseLyricText("[00:00.00]" + sentence + "\n[00:00.10]Next cue\n[00:00.20]Third cue");
assert.ok(fast.pages.every((page, index) => !index || page.at >= fast.pages[index - 1].at));
assert.equal(findLyricPage(fast, 100).lines.join(" "), "Next cue");
assert.equal(findLyricPage(fast, 200).lines.join(" "), "Third cue");
assert.equal(findLyricPage(fast, 50).cueAt, 0, "Browser timestamp refers to the source LRC cue");
assert.equal(findLyricPage(fast, -1), null);
assert.equal(findLyricPage(fast, fast.duration), null);
assert.equal(
  findLyricPage(fast, 100).lines.join(" "),
  "Next cue",
  "Backward seeks use the original document",
);
assert.equal(formatLyricTimestamp(1234), "0:01.234");
assert.equal(formatLyricTimestamp(1250), "0:01.25");
assert.equal(formatLyricTimestamp(0), "0:00.00");
assert.equal(oledAscii(null), "");
for (const input of [
  null,
  "Text without timestamps",
  "[00:99.00]Bad cue",
  "[offset:" + "9".repeat(400) + "]\n[00:01.00]Text",
])
  assert.throws(() => parseLyricText(input));
const repeated = parseLyricText("[00:01.25][00:03.50]Repeated\n[00:01.25]continuation");
assert.equal(findLyricPage(repeated, 1250).lines.join(" "), "Repeated continuation");
assert.equal(findLyricPage(repeated, 3500).lines.join(" "), "Repeated");
const record = {
  id: 1,
  trackName: "Song",
  artistName: "Artist",
  duration: 200,
  syncedLyrics: "[00:00.00]Test",
};
assert.deepEqual(
  validLyricRecords([null, 7, {}, { id: -1 }, { ...record, syncedLyrics: 4 }, record]),
  [record],
);
assert.throws(() => validLyricRecords({ records: [] }));
assert.equal(
  chooseClockRecord([record, { ...record, id: 2, duration: 210 }], "Song", "Artist", 200, false).id,
  1,
);
assert.equal(chooseClockRecord([record], "Song", "Wrong artist", 200, false), null);

const frame = { level: 10, bass: 20, counter: 513, wave: Array.from({ length: 48 }, (_, i) => i) };
const packet = encodeFrame(frame, 7);
assert.deepEqual(Array.from(packet.slice(0, 8)), [0xa5, 0x5a, 53, 7, 10, 20, 1, 2]);
assert.equal(packet.length, 57);
assert.equal(
  packet[56],
  Array.from(packet.slice(2, 56)).reduce((sum, value) => sum ^ value, 0),
);
assert.equal(
  encodeLyricPage(["Țară"]),
  "L," + Buffer.from("Tara".padEnd(63, " ")).toString("hex") + "\n",
);
assert.throws(() => encodeFrame({ ...frame, bass: -1 }));
const sample = {
  active: true,
  site: "youtube.com",
  videoId: "",
  title: "Artist - Song",
  artist: "Uploader",
  duration: 200,
  position: 10,
  paused: false,
  rate: 2,
  sampledAt: 1000,
};
assert.ok(clipSourceKey(sample));
assert.notEqual(clipSourceKey(sample), clipSourceKey({ ...sample, duration: 220 }));
assert.equal(playbackMilliseconds(sample, 1500), 11000);
assert.equal(playbackMilliseconds({ ...sample, paused: true }, 1500), 10000);
assert.equal(resolveTrackMetadata(sample).artist, "Artist");
assert.equal(clipSourceKey({ ...sample, active: false }), "");
console.log(
  "PASS: pure modules cover fast LRC cues, timestamp precision, malformed records, protocol bytes/checksum, source identity and clock pause/rate",
);
