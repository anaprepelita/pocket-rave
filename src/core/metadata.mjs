export function stripYouTubeTopic(text) {
  return String(text || "")
    .replace(/\s*[-–—]\s*Topic\s*$/i, "")
    .trim();
}

export function resolveTrackMetadata(state) {
  const site = String(state?.site || "").toLowerCase();
  if (!state?.active || !/(^|\.)youtube\.com$/.test(site)) return state;
  const rawArtist = String(state.artist || "").trim(),
    cleanArtist = stripYouTubeTopic(rawArtist);
  let videoTitle = String(state.title || "")
    .replace(/\s*-\s*YouTube$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const suffix =
    /\s*[\[(](?:lyrics?|lyric video|official(?: music)? video|official audio|official|audio|clip officiel|hd|4k)[\])]\s*$/i;
  let previous;
  do {
    previous = videoTitle;
    videoTitle = stripYouTubeTopic(videoTitle).replace(suffix, "").trim();
  } while (videoTitle !== previous);
  if (site === "music.youtube.com") return { ...state, title: videoTitle, artist: cleanArtist };
  const parts = videoTitle.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  const topicArtist =
    rawArtist !== cleanArtist && !/^(?:various artists|artistes divers)$/i.test(cleanArtist)
      ? cleanArtist
      : "";
  // Artist-specific Topic channels name the artist; other uploaders are not used as artists.
  return {
    ...state,
    title: parts ? stripYouTubeTopic(parts[2]) : videoTitle,
    artist: parts ? stripYouTubeTopic(parts[1]) : topicArtist,
  };
}

export function clipSourceKey(state) {
  if (!state?.active || state.ad) return "";
  if (/^[A-Za-z0-9_-]{11}$/.test(state.videoId || ""))
    return JSON.stringify(["video", state.site, state.videoId]);
  const title = String(state.title || "").trim();
  if (!title) return "";
  // Older source readers can supply a real player clock without a video ID.
  return JSON.stringify([
    "media",
    state.site,
    title,
    state.artist || "",
    Math.round(Number(state.duration) || 0),
  ]);
}

export function sourceLookupKey(sample) {
  return [
    sample.site,
    sample.videoId,
    sample.title,
    sample.artist,
    Math.round(Number(sample.duration) || 0),
  ].join("|");
}

export function playbackMilliseconds(sample, now) {
  const elapsed = sample.paused ? 0 : Math.max(0, now - sample.sampledAt) * sample.rate;
  const position = sample.position * 1000 + elapsed;
  return Math.max(0, sample.duration > 0 ? Math.min(position, sample.duration * 1000) : position);
}
