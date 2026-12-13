import { RideTerminal } from "./ride-terminal.js?v=3";
import { TicketSession } from "./ticket-session.js?v=2";

function secondsLeft(ride) {
  return Math.max(0, Math.ceil((ride.receipt.end - Date.now() - ride.offset) / 1000));
}

function quoted(ride) {
  return Boolean(ride.receipt?.payload && !ride.receipt.requested);
}

function expired(ride) {
  return ride.receipt?.end && secondsLeft(ride) === 0;
}

export class TwoCarTerminal {
  constructor(panel, modelButton) {
    this.clocks = document.querySelector("#race-clocks");
    this.rides = Array.from(panel.querySelectorAll(".ride-view"), (view, index) =>
      new RideTerminal(view, new TicketSession(new URL(location.href), index + 1), this));
    this.checkout = this.rides[0];
    modelButton.addEventListener("click", () => {
      const current = this.checkout;
      if (current && !current.panel.hidden && !current.busy && current.panel.querySelector(".qr")) {
        current.cashForm();
      }
    });
  }

  label(ride) {
    return "Auto " + (this.rides.indexOf(ride) + 1);
  }

  jointRide() {
    return this.rides.find(ride => ride.session.cars === 2 && !expired(ride));
  }

  canOperate(ride) {
    return !ride.panel.hidden;
  }

  canJoin(ride) {
    const other = this.rides.find(candidate => candidate !== ride);
    return !this.jointRide() && !other.busy && (quoted(other) || expired(other));
  }

  update() {
    const joint = this.jointRide();
    const eligible = joint ? [joint] : this.rides;
    // Finish verification and hand over the controller before offering a new QR.
    const awaitingStart = eligible.some(ride => ride.receipt && !ride.receipt.end && !quoted(ride));
    const offers = awaitingStart ? [] : eligible.filter(quoted);
    if (!offers.includes(this.checkout)) this.checkout = offers[0];
    let running = 0;
    this.rides.forEach((ride, index) => {
      const allowed = eligible.includes(ride);
      const clock = this.clocks.children[index];
      const seconds = allowed && ride.receipt?.end ? secondsLeft(ride) : 0;
      clock.hidden = seconds === 0;
      if (seconds > 0) {
        running++;
        const label = ride.carLabel();
        const value = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        if (clock.firstElementChild.textContent !== label) clock.firstElementChild.textContent = label;
        if (clock.lastElementChild.textContent !== value) clock.lastElementChild.textContent = value;
      }
      ride.panel.hidden = !allowed || (quoted(ride) && ride !== this.checkout);
      // Put payment first; the large timers stay above it even when the page scrolls.
      ride.panel.style.order = ride.receipt?.end ? "1" : "0";
      const together = ride.panel.querySelector('[data-action="cars"][data-count="2"]');
      if (together) together.hidden = !this.canJoin(ride);
    });
    this.clocks.hidden = running === 0;
    document.body.classList.toggle("active", running > 0 || awaitingStart);
  }

  async begin() {
    await Promise.all(this.rides.map(ride => ride.begin()));
    if (this.rides.every(quoted)) this.checkout = this.rides[0];
    this.update();
    setInterval(() => this.update(), 250);
  }
}
