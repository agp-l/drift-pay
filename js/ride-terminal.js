import { TerminalApi } from "./terminal-api.js";

function button(action, label, style = "primary") {
  return '<button class="' + style + '" data-action="' + action + '">' + label + "</button>";
}
function time(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export class RideTerminal {
  constructor(panel, session, board) {
    this.panel = panel;
    this.session = session;
    this.board = board;
    this.api = new TerminalApi();
    this.receipt = null;
    this.busy = false;
    this.offset = 0;
    panel.addEventListener("click", (event) => this.handleClick(event));
  }

  request(action, pin) {
    const { ticket, station, cars } = this.session;
    return this.api.send(action, {
      ticket,
      station,
      cars,
      slots: this.session.slots,
      pin,
      revision: this.receipt?.revision ?? 0,
    });
  }
  carLabel() {
    return this.receipt.cars > 1 ? this.board.groupLabel(this) : this.board.label(this);
  }
  price() {
    return new Intl.NumberFormat("cs-CZ").format(this.receipt.amount) + " Kč";
  }
  stopTimers() {
    clearTimeout(this.retry);
    clearTimeout(this.clock);
  }
  show(message = "") {
    this.stopTimers();
    const ref =
      '<div class="reference"><small>Variabilní symbol</small><strong>' +
      this.receipt.vs +
      "</strong></div>";
    if (this.receipt.end) {
      this.showCountdown(ref);
    } else if (this.receipt.readyToStart) {
      this.showStart();
    } else if (this.receipt.payload && !this.receipt.requested) {
      this.showQuote();
    } else {
      this.panel.innerHTML =
        '<small>' + this.carLabel() + '</small><h2>Ověření platby</h2><p role="status"></p>' +
        ref +
        button("check", "Ověřit znovu") +
        button("leave", "Nová platba", "secondary");
      message ||=
        this.receipt.issue || "Čekáme na připsání platby. Další kontrola proběhne za minutu.";
      if (!this.receipt.manualReview) this.retry = setTimeout(() => this.run("check"), 60000);
    }
    if (message && this.panel.querySelector('[role="status"]'))
      this.panel.querySelector('[role="status"]').textContent = message;
  }
  showCountdown(ref) {
    this.panel.innerHTML =
      '<div class="race-heading"><span class="race-name">' + this.carLabel() + '</span><small>Na trati</small></div>' +
      '<strong class="race-time" role="timer"></strong>' +
      '<progress class="time-bar" aria-label="Zbývající čas jízdy" max="' + this.receipt.rideSeconds + '" value="0"></progress>' +
      button("confirm-finish", "Předčasně ukončit jízdu", "finish-ride") +
      '<div class="finish-confirm" hidden><p>Ukončit jízdu před vypršením času?</p>' +
      button("finish", "Ano, ukončit", "secondary") + button("back", "Pokračovat v jízdě", "secondary") + '</div>';
    const expire = () => {
      this.panel.innerHTML = '<div class="race-heading"><span class="race-name">' + this.carLabel() + '</span><small>čas vypršel</small></div><p>Vraťte prosím ovladač.</p>' +
        button("new", "Ukončil jsem jízdu") + ref;
      this.board.update();
    };
    const remaining = this.receipt.end - Date.now() - this.offset;
    if (remaining <= 0) expire();
    else this.clock = setTimeout(expire, remaining);
  }

  showStart() {
    this.panel.innerHTML =
      '<div class="race-heading"><span class="race-name">' + this.carLabel() + '</span><small>Zaplaceno</small></div>' +
      '<p>Máte ovladač? Čas jízdy <b>' + time(this.receipt.rideSeconds) + '</b>.</p>' +
      button("start", "Spustit jízdu") + '<p role="status"></p>';
  }

  showQuote() {
    const joint = this.receipt.cars > 1;
    this.panel.innerHTML =
      '<div class="quote-heading">' + (joint ? "Společná platba QR kódem · " : "Platba QR kódem · ") + this.carLabel() +
      (joint || this.receipt.amount !== this.board.settings.price ? ' · <b>' + this.price() + '</b>' : '') + '</div>' +
      '<img class="qr" alt="QR kód pro platbu za jízdu">' +
      '<div class="count-picker" role="group" aria-label="Počet aut"><span>Počet aut</span>' +
      Array.from({length: this.board.capacity}, (_, i) => {
        const n = i + 1;
        return '<button type="button" data-action="cars" data-count="' + n +
          '" aria-pressed="' + (n === this.session.cars) + '">' + n + '</button>';
      }).join("") + '</div>' +
      button("check", "QR platbu jsem odeslal") +
      button("cash-form", "Platba v hotovosti", "secondary") +
      '<details class="transfer"><summary>Údaje pro ruční převod</summary><dl><dt>Číslo účtu</dt><dd class="account"></dd><dt>Částka</dt><dd>' +
      this.price() +
      "</dd><dt>Variabilní symbol</dt><dd>" +
      this.receipt.vs +
      "</dd></dl></details>";
    this.panel.querySelector(".account").textContent = this.receipt.account;
    this.panel.querySelector(".qr").src =
      "data:image/svg+xml;charset=utf-8," +
      encodeURIComponent(window.miniAutoQR(this.receipt.payload));
  }

  cashForm(message = "", staff = true) {
    this.stopTimers();
    this.staffCashForm = staff;
    this.panel.innerHTML =
      (staff ? "<h2>Obsluha</h2><p>" : "<h2>Platba v hotovosti</h2><p>Předejte hotovost obsluze.</p><p>") +
      this.carLabel() +
      " · " +
      this.receipt.minutes +
      " minut · " +
      this.price() +
      '</p><label>PIN obsluhy<input class="cash-pin" type="password" inputmode="numeric" autocomplete="off"></label><p role="status"></p>' +
      button("cash", "Potvrdit hotovost") +
      (staff ? button("price-form", "Cena a počet aut", "secondary") : "") +
      button("back", "Zpět", "secondary");
    this.panel.querySelector('[role="status"]').textContent = message;
    this.panel.querySelector("input").focus();
  }
  async run(action, pin) {
    if (this.busy) return;
    this.busy = true;
    this.board.update();
    this.stopTimers();
    if (action === "check") {
      this.receipt.requested = true;
      this.show("Ověřujeme platbu u Fio banky…");
      this.stopTimers();
    }
    this.panel.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      this.receipt = await this.request(action, pin);
      if (action === "finish" && this.session.slot <= this.board.capacity) {
        this.session.newTicket();
        this.receipt = await this.request("create");
      }
      this.session.restoreSelection(this.receipt);
      if (this.session.legacy && this.receipt.payload && this.receipt.minutes !== 10) {
        this.session.newTicket(this.session.slots);
        this.receipt = await this.request("create");
      }
      this.session.legacy = false;
      this.session.save();
      if (this.session.oldKey) this.session.clearLink();
      this.offset = this.receipt.now - Date.now();
      this.show();
    } catch (error) {
      if (action === "resume" && error.message === "404" && this.session.slot > this.board.capacity) {
        this.session.forget();
        this.retiredEmpty = true;
      } else if (action === "cash" && error.message === "403") {
        this.cashForm("PIN nebyl přijat. Po pěti chybných pokusech vyčkejte pět minut.", this.staffCashForm);
      } else if (action === "check" && this.receipt) {
        this.show("Spojení se nezdařilo. Ověření stejné platby zopakujeme za minutu.");
      } else if (action === "start" && this.receipt) {
        this.show("Spojení se přerušilo. Stiskněte znovu Spustit jízdu pro ověření stavu.");
      } else {
        this.receipt = null; // Resolve an uncertain server result before offering both cars.
        this.panel.innerHTML =
          "<h2>Platbu se nepodařilo načíst</h2><p>Po obnovení spojení můžete načtení zopakovat.</p>" +
          button("retry", "Zkusit znovu") +
          (this.session.legacy && error.message === "404"
            ? button("new", "Nová platba", "secondary")
            : "");
      }
    } finally {
      this.busy = false;
      this.board.update();
    }
  }
  begin() {
    this.receipt = null;
    if (!this.session.legacy) this.session.save();
    this.panel.innerHTML = "<h2>Připravujeme QR platbu…</h2>";
    // Removed cars may finish an existing ticket, including after a lost response.
    const resumeOnly = this.session.legacy || this.session.slot > this.board.capacity;
    return this.run(resumeOnly ? "resume" : "create");
  }
  handleClick(event) {
    const action = event.target.closest("button")?.dataset.action;
    if (!action || this.busy || !this.board.canOperate(this)) return;
    if (action === "cars") {
      const count = Number(event.target.closest("button").dataset.count);
      const slots = this.board.selectableSlots(this);
      if (!Number.isInteger(count) || count < 1 || count > slots.length || count === this.session.cars) return;
      this.session.newTicket(slots.slice(0, count));
      return this.begin();
    }
    if (action === "confirm-finish") {
      event.target.closest("button").hidden = true;
      this.panel.querySelector(".finish-confirm").hidden = false;
      return;
    }
    if (action === "cash-form") return this.cashForm("", false);
    if (action === "price-form") return this.board.settingsDialog.open();
    if (action === "back") return this.show();
    if (action === "retry") return this.begin();
    if (action === "leave") {
      this.stopTimers();
      this.panel.innerHTML =
        "<h2>Připravit novou platbu?</h2><p>Pokud jste již zaplatili, zůstaňte u ověření. Pro ruční dohledání si poznamenejte variabilní symbol <strong>" +
        this.receipt.vs +
        "</strong>.</p>" +
        button("back", "Zůstat u ověření") +
        button("new", "Připravit novou platbu", "secondary");
      return;
    }
    if (action === "new") {
      if (this.session.slot > this.board.capacity) {
        this.session.forget();
        this.retiredEmpty = true;
        this.board.update();
        return;
      }
      if (this.session.oldKey) this.session.clearLink();
      this.session.newTicket();
      return this.begin();
    }
    if (action === "cash") {
      const field = this.panel.querySelector("input");
      if (!field.value) return field.focus();
      const pin = field.value;
      field.value = "";
      return this.run("cash", pin);
    }
    this.run(action);
  }
}
