"use strict";
(() => {
  const channel = "POCKET_RAVE_PAGE_BRIDGE_V1";
  window.addEventListener("message", (event) => {
    const request = event.data;
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      request?.channel !== channel ||
      request.type !== "GET_PLAYBACK" ||
      typeof request.id !== "string" ||
      !/^rave-[0-9]+$/.test(request.id)
    )
      return;
    chrome.runtime.sendMessage({ type: "RAVE_PAGE_GET_PLAYBACK" }).then(
      (payload) => {
        window.postMessage({ channel, type: "PLAYBACK", id: request.id, payload }, location.origin);
      },
      () => {
        window.postMessage(
          {
            channel,
            type: "PLAYBACK",
            id: request.id,
            error: "Reîncarcă extensia și pagina Pocket Rave.",
          },
          location.origin,
        );
      },
    );
  });
})();
