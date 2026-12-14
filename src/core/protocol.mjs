import { oledAscii, wrapLyricPages } from "./display.mjs";

export function encodeFrame(frame, id = 0) {
  const values = [frame.level, frame.bass, frame.counter, ...frame.wave];
  if (
    !Number.isInteger(id) ||
    id < 0 ||
    id > 255 ||
    frame.wave.length !== 48 ||
    values.some((v, i) => !Number.isInteger(v) || v < 0 || v > (i === 2 ? 65535 : 255))
  ) {
    throw new Error("Cadru audio invalid.");
  }
  const bytes = new Uint8Array(57);
  bytes.set([
    0xa5,
    0x5a,
    53,
    id,
    frame.level,
    frame.bass,
    frame.counter & 255,
    (frame.counter >>> 8) & 255,
  ]);
  bytes.set(frame.wave, 8);
  let checksum = 0;
  for (let i = 2; i < 56; i++) checksum ^= bytes[i];
  bytes[56] = checksum;
  return bytes;
}

export function encodeLyricPage(lines) {
  let hex = "";
  for (let row = 0; row < 3; row++) {
    const line = oledAscii(lines[row] || "")
      .slice(0, 21)
      .padEnd(21, " ");
    for (const char of line) hex += char.charCodeAt(0).toString(16).padStart(2, "0");
  }
  return "L," + hex + "\n";
}

export function encodeTrackInfo(title, artist, duration = 0) {
  function field(text, fallback) {
    const lines = wrapLyricPages(String(text || fallback)).flat();
    if (lines.length > 2) lines[1] = lines[1].slice(0, 18) + "...";
    return [lines[0] || fallback, lines[1] || ""]
      .map((line) => line.slice(0, 21).padEnd(21, " "))
      .join("")
      .split("")
      .map((c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
      .join("");
  }
  const seconds =
    Number.isFinite(duration) && duration > 0 && duration <= 604800 ? Math.floor(duration) : 0;
  return (
    "N," +
    field(title, "Titlu indisponibil") +
    "," +
    field(artist, "Artist indisponibil") +
    "," +
    seconds +
    "\n"
  );
}
