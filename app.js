"use strict";

const station = Number(new URL(location.href).searchParams.get("auto"));
if (Number.isInteger(station) && station >= 1 && station <= 9999) {
  document.querySelector('link[rel="manifest"]').href = "manifest.php?auto=" + station;
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    // The online terminal also works when service workers are disabled.
  });
}

const panel = document.querySelector("#panel");
import("./js/two-car-terminal.js?v=8")
  .then(async ({ TwoCarTerminal }) => {
    const response = await fetch("api.php?action=config", {cache: "no-store"});
    if (!response.ok) throw new Error("config");
    const settings = await response.json();
    const modelButton = document.querySelector("#model-name");
    const terminal = new TwoCarTerminal(panel, modelButton, settings);
    document.querySelector("#operator-shortcut").addEventListener("click", () => modelButton.click());
    return terminal.begin();
  })
  .catch(() => {
    panel.textContent = "Terminál se nepodařilo načíst. Obnovte prosím stránku.";
  });
