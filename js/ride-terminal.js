import { TerminalApi } from "./terminal-api.js";
import { TicketSession } from "./ticket-session.js";

function button(action, label, style = "primary") {
  return '<button class="' + style + '" data-action="' + action + '">' + label + "</button>";
}
function time(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export class RideTerminal {
  constructor(panel, modelButton) {
    this.panel = panel;
    this.session = new TicketSession(new URL(location.href));
    this.api = new TerminalApi();
    this.receipt = null;
    this.busy = false;
    this.offset = 0;
    panel.addEventListener("click", (event) => this.handleClick(event));
    modelButton.addEventListener("click", () => {
      if (!this.busy && this.receipt?.payload && panel.querySelector(".qr")) this.cashForm();
    });
  }

  request(action, pin, price) {
    const { ticket, station, cars } = this.session;
    return this.api.send(action, {
      ticket,
      station,
      cars,
      pin,
      price,
      revision: this.receipt?.revision ?? 0,
    });
  }
  carLabel() {
    return this.receipt.cars === 2 ? "2 auta" : "1 auto";
  }
  price() {
    return new Intl.NumberFormat("cs-CZ").format(this.receipt.amount) + " Kč";
  }
  stopTimers() {
    clearTimeout(this.retry);
    clearInterval(this.clock);
  }
  show(message = "") {
    this.stopTimers();
    const ref =
      '<div class="reference"><small>Variabilní symbol</small><strong>' +
      this.receipt.vs +
      "</strong></div>";
    document.body.classList.toggle(
      "active",
      Boolean(this.receipt.end || this.receipt.readyToStart || this.receipt.requested),
    );
    if (this.receipt.end) {
      this.showCountdown(ref);
    } else if (this.receipt.readyToStart) {
      this.showStart(ref);
    } else if (this.receipt.payload && !this.receipt.requested) {
      this.showQuote();
    } else {
      this.panel.innerHTML =
        '<h2>Ověření platby</h2><p role="status"></p>' +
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
      "<h2>Jízda začala!</h2><p>" +
      this.carLabel() +
      ' · zbývající čas</p><div class="clock" role="timer"></div><progress aria-label="Zbývající čas"></progress>' +
      button("confirm-finish", "Ukončit jízdu", "secondary") +
      ref;
    const progress = this.panel.querySelector("progress");
    progress.max = this.receipt.rideSeconds;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((this.receipt.end - Date.now() - this.offset) / 1000));
      if (seconds === 0) {
        clearInterval(this.clock);
        this.panel.innerHTML =
          "<h2>Čas vypršel.</h2><p>Ukončete jízdu a vraťte ovladač.</p>" +
          button("new", "Další jízda") +
          ref;
        return;
      }
      this.panel.querySelector(".clock").textContent = time(seconds);
      progress.value = seconds;
    };
    this.clock = setInterval(tick, 250);
    tick();
  }

  showStart(ref) {
    this.panel.innerHTML =
      "<small>Platba potvrzena</small><h2>Máte v ruce ovladač?</h2><p>" +
      this.carLabel() +
      " · čas jízdy " +
      time(this.receipt.rideSeconds) +
      ". Odpočet spustíte tlačítkem.</p>" +
      button("start", "Spustit jízdu") +
      ref +
      '<p role="status"></p>';
  }

  showQuote() {
    const choices = [1, 2]
      .map(
        (n) =>
          '<button class="choice" data-action="cars" data-count="' +
          n +
          '" aria-pressed="' +
          (this.receipt.cars === n) +
          '">' +
          (n === 1 ? "1 auto" : "2 auta") +
          "</button>",
      )
      .join("");
    this.panel.innerHTML =
      "<h2>" +
      this.receipt.minutes +
      ' minut jízdy · <span class="ride-price">' +
      this.price() +
      '</span></h2><div class="choices" role="group" aria-label="Počet aut">' +
      choices +
      '</div><img class="qr" alt="QR kód pro platbu za jízdu">' +
      button("check", "Platbu jsem odeslal") +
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

  cashForm(message = "") {
    this.stopTimers();
    this.panel.innerHTML =
      "<h2>Obsluha</h2><p>" +
      this.carLabel() +
      " · " +
      this.receipt.minutes +
      " minut · " +
      this.price() +
      '</p><label>PIN obsluhy<input class="cash-pin" type="password" inputmode="numeric" autocomplete="off"></label><p role="status"></p>' +
      button("cash", "Potvrdit hotovost") +
      button("price-form", "Nastavení ceny", "secondary") +
      button("back", "Zpět", "secondary");
    this.panel.querySelector('[role="status"]').textContent = message;
    this.panel.querySelector("input").focus();
  }
  priceForm(message = "") {
    this.panel.innerHTML =
      '<h2>Cena za 10 minut</h2><label>Jedno auto (Kč)<input class="cash-pin" id="unit-price" type="number" min="1" max="4999999" step="1" required></label><p>Pro dvě auta se cena zdvojnásobí. Nová cena platí pro nově vystavené platby na všech stanovištích.</p><label>PIN obsluhy<input class="cash-pin" id="operator-pin" type="password" inputmode="numeric" autocomplete="off"></label><p role="status"></p>' +
      button("price", "Uložit cenu") +
      button("back", "Zpět", "secondary");
    this.panel.querySelector("#unit-price").value = this.receipt.amount / this.receipt.cars;
    this.panel.querySelector('[role="status"]').textContent = message;
  }
  async run(action, pin, unitPrice) {
    if (this.busy) return;
    this.busy = true;
    this.stopTimers();
    if (action === "check") {
      this.receipt.requested = true;
      this.show("Ověřujeme platbu u Fio banky…");
      this.stopTimers();
    }
    this.panel.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      if (action === "price") {
        await this.request(action, pin, unitPrice);
        this.session.ticket = crypto.randomUUID();
        this.session.save();
        this.receipt = await this.request("create");
      } else {
        this.receipt = await this.request(action, pin);
      }
      if (action === "finish") {
        this.session.ticket = crypto.randomUUID();
        this.session.cars = 1;
        this.session.save();
        this.receipt = await this.request("create");
      }
      this.session.cars = this.receipt.cars;
      if (this.session.legacy && this.receipt.payload && this.receipt.minutes !== 10) {
        this.session.ticket = crypto.randomUUID();
        this.receipt = await this.request("create");
      }
      this.session.legacy = false;
      this.session.save();
      this.session.clearLink();
      this.offset = this.receipt.now - Date.now();
      this.show();
    } catch (error) {
      if (action === "price" && error.message === "403") {
        this.priceForm("PIN nebyl přijat.");
      } else if (action === "cash" && error.message === "403") {
        this.cashForm("PIN nebyl přijat. Po pěti chybných pokusech vyčkejte pět minut.");
      } else if (action === "check" && this.receipt) {
        this.show("Spojení se nezdařilo. Ověření stejné platby zopakujeme za minutu.");
      } else if (action === "start" && this.receipt) {
        this.show("Spojení se přerušilo. Stiskněte znovu Spustit jízdu pro ověření stavu.");
      } else {
        this.panel.innerHTML =
          "<h2>Platbu se nepodařilo načíst</h2><p>Po obnovení spojení můžete načtení zopakovat.</p>" +
          button("retry", "Zkusit znovu") +
          (this.session.legacy && error.message === "404"
            ? button("new", "Nová platba", "secondary")
            : "");
      }
    } finally {
      this.busy = false;
    }
  }
  begin() {
    this.receipt = null;
    if (!this.session.legacy) this.session.save();
    this.panel.innerHTML = "<h2>Připravujeme QR platbu…</h2>";
    return this.run(this.session.legacy ? "resume" : "create");
  }
  handleClick(event) {
    const action = event.target.closest("button")?.dataset.action;
    if (!action || this.busy) return;
    if (action === "cars") {
      const count = Number(event.target.closest("button").dataset.count);
      if (count === this.session.cars) return;
      this.session.cars = count;
      this.session.ticket = crypto.randomUUID();
      return this.begin();
    }
    if (action === "confirm-finish") {
      this.stopTimers();
      this.panel.innerHTML =
        "<h2>Ukončit jízdu dříve?</h2><p>Zbývající čas propadne a terminál připraví novou platbu.</p>" +
        button("finish", "Ano, ukončit jízdu") +
        button("back", "Pokračovat v jízdě", "secondary");
      return;
    }
    if (action === "price-form") return this.priceForm();
    if (action === "price") {
      const amount = this.panel.querySelector("#unit-price");
      if (!amount.reportValidity()) return;
      const field = this.panel.querySelector("#operator-pin");
      if (!field.value) return field.focus();
      return this.run("price", field.value, amount.valueAsNumber);
    }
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
      this.session.cars = 1;
      this.session.legacy = false;
      this.session.clearLink();
      this.session.ticket = crypto.randomUUID();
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
