"use strict";
(() => {
  const extensionId = "legakoinbnnbkkohdgmbfllcenbmpgdk";
  function readRuntime() {
    return new Promise((resolve, reject) => {
      const runtime = window.chrome?.runtime;
      if (!runtime?.sendMessage) {
        reject(Error("Instalează sau reîncarcă extensia Pocket Rave Sync, apoi reîncarcă pagina."));
        return;
      }
      let finished = false;
      const timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          reject(Error("Extensia nu răspunde. Reîncarcă extensia și pagina."));
        }
      }, 1500);
      try {
        runtime.sendMessage(extensionId, { type: "RAVE_GET_PLAYBACK" }, (response) => {
          const error = runtime.lastError;
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          if (error || !response?.extensionReady) {
            reject(
              Error("Instalează sau reîncarcă extensia Pocket Rave Sync pentru această pagină."),
            );
            return;
          }
          resolve(response);
        });
      } catch {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          reject(Error("Nu am putut comunica cu extensia Pocket Rave Sync."));
        }
      }
    });
  }
  let requestSequence = 0;
  function readPageBridge() {
    return new Promise((resolve, reject) => {
      const origin = window.location?.origin;
      if (!origin) {
        reject(Error("Reîncarcă pagina Pocket Rave."));
        return;
      }
      const id = "rave-" + ++requestSequence,
        channel = "POCKET_RAVE_PAGE_BRIDGE_V1";
      let finished = false;
      function finish(error, payload) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        window.removeEventListener("message", receive);
        if (error) reject(error);
        else resolve(payload);
      }
      function receive(event) {
        const response = event.data;
        if (
          event.source !== window ||
          event.origin !== origin ||
          response?.channel !== channel ||
          response.type !== "PLAYBACK" ||
          response.id !== id
        )
          return;
        if (response.error || !response.payload?.extensionReady) {
          finish(Error(response.error || "Reîncarcă extensia Pocket Rave Sync."));
          return;
        }
        finish(null, response.payload);
      }
      const timer = setTimeout(
        () =>
          finish(
            Error(
              "Pagina nu primește date de la extensie. Reîncarcă extensia și pagina Pocket Rave.",
            ),
          ),
        1500,
      );
      window.addEventListener("message", receive);
      window.postMessage({ channel, type: "GET_PLAYBACK", id }, origin);
    });
  }
  async function read() {
    try {
      return await readRuntime();
    } catch (error) {
      if (typeof window.postMessage !== "function" || typeof window.addEventListener !== "function")
        throw error;
      return readPageBridge();
    }
  }
  window.PocketRaveSync = { read, extensionId };
})();
