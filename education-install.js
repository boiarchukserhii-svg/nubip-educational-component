"use strict";

const installButton = document.getElementById("installEducation");
let installPrompt;

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});

installButton.addEventListener("click", async () => {
  const prompt = installPrompt;
  if (!prompt) return;
  installPrompt = undefined;
  installButton.hidden = true;
  await prompt.prompt();
});

window.addEventListener("appinstalled", () => {
  installPrompt = undefined;
  installButton.hidden = true;
});

if ("serviceWorker" in navigator) {
  const banner = document.getElementById("educationUpdate");
  const updateButton = document.getElementById("updateEducation");
  const currentAssets = documentSignature(document);
  let requestedByUser = false;
  let lastCheck = 0;

  function documentSignature(page) {
    return JSON.stringify([...page.querySelectorAll("style, script:not([src]), script[src]")].map(
      node => node.getAttribute("src") ?? node.textContent
    ));
  }

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (requestedByUser) location.reload();
  });

  navigator.serviceWorker.register("./education-worker.js", {scope: "./", updateViaCache: "none"}).then(registration => {
    function showWaitingUpdate() {
      if (registration.waiting && navigator.serviceWorker.controller) banner.hidden = false;
    }

    function watchInstallingWorker() {
      registration.installing?.addEventListener("statechange", showWaitingUpdate);
    }

    showWaitingUpdate();
    watchInstallingWorker();
    registration.addEventListener("updatefound", watchInstallingWorker);
    updateButton.addEventListener("click", () => {
      if (!registration.waiting) {
        location.reload();
        return;
      }
      requestedByUser = true;
      updateButton.disabled = true;
      registration.waiting.postMessage("activate-update");
    });

    async function checkRelease() {
      if (document.hidden || !navigator.onLine || Date.now() - lastCheck < 60000) return;
      lastCheck = Date.now();
      registration.update().catch(() => {});
      try {
        const response = await fetch("./index.html", {cache: "no-store"});
        if (!response.ok) return;
        const page = new DOMParser().parseFromString(await response.text(), "text/html");
        if (page.querySelector("#updateEducation") && documentSignature(page) !== currentAssets) banner.hidden = false;
      } catch {
        // Keep the installed version available when the network is unreachable.
      }
    }

    document.addEventListener("visibilitychange", checkRelease);
    window.addEventListener("focus", checkRelease);
    window.addEventListener("online", checkRelease);
    checkRelease();
  }).catch(error => {
    console.warn("Не вдалося підключити кеш застосунку.", error);
  });
}
