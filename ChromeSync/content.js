(() => {
  const key = "__POCKET_RAVE_SYNC_V1__";
  if (globalThis[key]) {
    globalThis[key].start();
    return;
  }
  let timer = null,
    busy = false;
  const events = ["play", "pause", "seeking", "seeked", "ratechange", "timeupdate"];
  function mediaState() {
    const main = document.querySelector("video.html5-main-video");
    const candidates = main ? [main] : Array.from(document.querySelectorAll("video,audio"));
    const score = (media) =>
      (!media.paused && !media.ended ? 100 : 0) +
      (!media.muted && media.volume > 0 ? 10 : 0) +
      (media.currentTime > 0 ? 2 : 0);
    const media = candidates
      .filter((item) => item.readyState > 0 && Number.isFinite(item.currentTime))
      .sort((a, b) => score(b) - score(a))[0];
    if (!media) return { active: false };
    const meta = navigator.mediaSession?.metadata;
    const heading = document.querySelector("h1.ytd-watch-metadata");
    const title = String(meta?.title || heading?.textContent || document.title || "")
      .replace(/\s*-\s*YouTube$/i, "")
      .trim()
      .slice(0, 300);
    const artist = String(meta?.artist || "").slice(0, 300);
    let videoId = "";
    if (/(^|\.)youtube\.com$/.test(location.hostname)) {
      const id = new URL(location.href).searchParams.get("v");
      if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) videoId = id;
    }
    const ad = Boolean(document.querySelector(".html5-video-player.ad-showing"));
    return {
      active: true,
      position: media.currentTime,
      duration: Number.isFinite(media.duration) ? media.duration : 0,
      paused: Boolean(media.paused || media.ended || media.seeking || media.readyState < 3),
      rate: media.playbackRate,
      title,
      artist,
      site: location.hostname,
      videoId,
      ad,
      sampledAt: Date.now(),
    };
  }
  async function publish() {
    if (busy || !timer) return;
    busy = true;
    try {
      await chrome.runtime.sendMessage({
        type: "RAVE_PLAYBACK",
        payload: mediaState(),
      });
    } catch (error) {
      if (String(error.message).includes("context invalidated")) stop();
    } finally {
      busy = false;
    }
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    for (const event of events) document.removeEventListener(event, publish, true);
  }
  function start() {
    if (timer) return;
    timer = setInterval(publish, 250);
    for (const event of events) document.addEventListener(event, publish, true);
    publish();
  }
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "RAVE_STOP") {
      stop();
      reply({ running: false });
    }
    if (message.type === "RAVE_PING") reply({ running: Boolean(timer) });
  });
  globalThis[key] = { start, stop };
  start();
})();
