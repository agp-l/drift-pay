import { RideTerminal } from "./ride-terminal.js?v=6";
import { TicketSession } from "./ticket-session.js?v=3";

import { OperatorSettings } from "./operator-settings.js";

function secondsLeft(ride) {
  return Math.max(0, Math.ceil((ride.receipt.end - Date.now() - ride.offset) / 1000));
}
function quoted(ride) {
  return Boolean(ride.receipt?.payload && !ride.receipt.requested);
}
function available(ride) {
  return quoted(ride) || Boolean(ride.receipt?.end && !secondsLeft(ride));
}

export class TwoCarTerminal {
  constructor(panel, modelButton, settings) {
    this.panel = panel;
    this.grid = document.querySelector("#race-clocks");
    this.board = this.grid.parentElement;
    this.startButton = document.querySelector("#race-start");
    this.status = document.querySelector("#race-status");
    this.startButton.addEventListener("click", () => this.startRace());
    this.settings = settings;
    document.querySelector("#sign-price").textContent = new Intl.NumberFormat("cs-CZ").format(settings.price) + " Kč";
    this.notice = document.querySelector("#track-notice");
    this.capacity = settings.capacity ?? 2;
    this.settingsDialog = new OperatorSettings(this);
    // After a capacity decrease, recover issued tickets so paid rides can finish.
    let count = this.capacity;
    const url = new URL(location.href);
    for (let slot = count + 1; slot <= 12; slot++) {
      const session = new TicketSession(url, slot);
      try { if (localStorage.getItem(session.key)) count = slot; } catch {}
    }
    this.rides = Array.from({length: Number.isInteger(count) && count >= 1 && count <= 12 ? count : 2}, (_, i) => {
      const view = document.createElement("div");
      view.className = "ride-view";
      panel.append(view);
      return new RideTerminal(view, new TicketSession(new URL(location.href), i + 1), this);
    });
    this.checkout = this.rides[0];
    modelButton.addEventListener("click", () => {
      const current = this.checkout;
      if (current && !current.panel.hidden && !current.busy && current.panel.querySelector(".qr")) current.cashForm();
      else this.settingsDialog.open();
    });
  }

  prepareReload(updated) {
    this.rides.forEach((ride, index) => {
      if (ride.busy || !quoted(ride)) return;
      if (index >= updated.capacity) {
        try {
          localStorage.removeItem(ride.session.key);
          localStorage.removeItem(ride.session.key + "-selection");
        } catch {}
        return;
      }
      const invalidPair = ride.session.cars === 2 && (index ^ 1) >= updated.capacity;
      if (updated.price !== this.settings.price || invalidPair) {
        ride.session.ticket = crypto.randomUUID();
        if (invalidPair) ride.session.cars = 1;
        ride.session.save();
      }
    });
  }

  label(ride) { return "Auto " + (this.rides.indexOf(ride) + 1); }
  partner(ride) { return this.rides[this.rides.indexOf(ride) ^ 1]; }
  pairLabel(ride) {
    const first = 2 * Math.floor(this.rides.indexOf(ride) / 2) + 1;
    return "Auta " + first + " a " + (first + 1);
  }
  pairAction(ride) {
    return this.capacity === 2 ? "Zaplatit obě auta společně" : "Zaplatit společně · " + this.pairLabel(ride);
  }
  isJoint(ride) {
    return ride?.session.cars === 2 && !ride.retiredEmpty &&
      !(this.rides.indexOf(ride) >= this.capacity && quoted(ride)) &&
      !(ride.receipt?.end && !secondsLeft(ride));
  }
  canOperate(ride) { return !ride.panel.hidden && !this.starting; }
  canJoin(ride) {
    const other = this.partner(ride);
    return other && this.rides.indexOf(other) < this.capacity && !other.busy && available(other) && !this.isJoint(other);
  }
  ready() {
    return this.rides.filter(ride => !ride.panel.hidden && ride.receipt?.readyToStart && !ride.busy);
  }

  async startRace() {
    const riders = this.ready();
    if (this.starting || riders.length < 2) return;
    this.starting = true;
    this.status.textContent = "";
    this.update();
    try {
      const result = await riders[0].api.send("raceStart", {tickets: riders.map(ride => ride.session.ticket)});
      for (const ride of riders) {
        ride.receipt.end = result.ends[ride.receipt.vs];
        ride.receipt.readyToStart = false;
        ride.offset = result.now - Date.now();
        ride.show();
      }
    } catch {
      await Promise.all(riders.map(ride => ride.run("resume")));
      if (riders.some(ride => !ride.receipt?.end)) this.status.textContent = "Společný start se nepodařilo potvrdit. Zkontrolujte stav jízd.";
    } finally {
      this.starting = false;
      this.update();
    }
  }

  update() {
    const eligible = this.rides.filter((ride, index) =>
      !ride.retiredEmpty && (index < this.capacity || !available(ride)) && !this.isJoint(this.partner(ride)));
    const offers = eligible.filter(quoted);
    const preparing = this.checkout?.busy && !this.checkout.receipt && eligible.includes(this.checkout);
    if (!preparing && !offers.includes(this.checkout)) this.checkout = offers[0];
    let trackCount = 0, checkoutCount = 0;
    this.rides.forEach(ride => {
      const r = ride.receipt;
      const onTrack = Boolean(r?.end || r?.readyToStart);
      const parent = onTrack ? this.grid : this.panel;
      if (ride.panel.parentElement !== parent) parent.append(ride.panel);
      ride.panel.hidden = !eligible.includes(ride) || (quoted(ride) && ride !== this.checkout);
      if (ride.panel.hidden) return;
      if (onTrack) trackCount++; else checkoutCount++;
      ride.panel.classList.toggle("running", Boolean(r?.end && secondsLeft(ride)));
      const clock = ride.panel.querySelector(".race-time");
      if (clock && r?.end) {
        const sec = secondsLeft(ride);
        const value = Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
        if (clock.textContent !== value) {
          clock.textContent = value;
          ride.panel.querySelector("progress").value = Math.min(sec, r.rideSeconds);
        }
      }
      const together = ride.panel.querySelector('[data-action="cars"][data-count="2"]');
      if (together) together.hidden = !this.canJoin(ride);
      const start = ride.panel.querySelector('[data-action="start"]');
      if (start) start.disabled = Boolean(this.starting || ride.busy);
    });
    this.panel.hidden = checkoutCount === 0;
    this.notice.hidden = !this.panel.hidden;
    if (!this.notice.hidden) {
      const message = eligible.some(available) ? "Další jízdu můžete připravit níže." : "Právě je obsazeno.";
      if (this.notice.textContent !== message) this.notice.textContent = message;
    }
    this.board.hidden = trackCount === 0 && !this.status.textContent;
    const ready = this.ready();
    this.startButton.hidden = ready.length < 2;
    this.startButton.disabled = Boolean(this.starting);
    const label = "Spustit společně · " + ready.map(ride => ride.carLabel()).join(" + ");
    if (this.startButton.textContent !== label) this.startButton.textContent = label;
    document.body.classList.toggle("active", trackCount > 0);
  }

  async begin() {
    await Promise.all(this.rides.map(async (ride, index) => {
      if (index >= this.capacity) {
        // Only resume saved retired slots. Do not issue new quotes for them.
        let saved = false;
        try { saved = Boolean(localStorage.getItem(ride.session.key)); } catch {}
        if (saved) await ride.run("resume");
        else ride.retiredEmpty = true;
      } else {
        await ride.begin();
        if (quoted(ride) && ride.session.cars === 2 && (index ^ 1) >= this.capacity) {
          ride.session.ticket = crypto.randomUUID();
          ride.session.cars = 1;
          await ride.begin();
        }
      }
    }));
    if (this.rides.every(quoted)) this.checkout = this.rides[0];
    this.update();
    setInterval(() => this.update(), 250);
  }
}
