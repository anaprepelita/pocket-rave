export function oledAscii(text) {
  return String(text ?? "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/œ/g, "oe")
    .replace(/Œ/g, "OE")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e\n]/g, "?");
}

export function wrapLyricPages(text) {
  const words = oledAscii(text).trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (let word of words) {
    if (word.length > 21) {
      if (line) {
        lines.push(line);
        line = "";
      }
      while (word.length > 21) {
        lines.push(word.slice(0, 21));
        word = word.slice(21);
      }
    }
    if (!word) continue;
    if (!line) line = word;
    else if (line.length + 1 + word.length <= 21) line += " " + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  const pages = [];
  for (let i = 0; i < lines.length; i += 3) pages.push(lines.slice(i, i + 3));
  return pages;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(Number(seconds))) return "";
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
}

/** Retain the source cue's precision rather than showing an estimated page time. */
export function formatLyricTimestamp(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return "";
  const remainder = Math.floor(milliseconds) % 1000;
  const fraction =
    remainder % 10 === 0
      ? String(remainder / 10).padStart(2, "0")
      : String(remainder).padStart(3, "0");
  return formatDuration(milliseconds / 1000) + "." + fraction;
}
