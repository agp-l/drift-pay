"use strict";

const panel = document.querySelector("#panel");
import("./js/ride-terminal.js")
  .then(({ RideTerminal }) => {
    const terminal = new RideTerminal(panel, document.querySelector("#model-name"));
    terminal.begin();
  })
  .catch(() => {
    panel.textContent = "Terminál se nepodařilo načíst. Obnovte prosím stránku.";
  });
