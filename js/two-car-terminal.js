import { RideTerminal } from "./ride-terminal.js?v=2";
import { TicketSession } from "./ticket-session.js?v=2";

function secondsLeft(ride) {
  return Math.max(0, Math.ceil((ride.receipt.end - Date.now() - ride.offset) / 1000));
}

function available(ride) {
  if (ride.busy || !ride.receipt) return false;
  return Boolean(ride.receipt.payload && !ride.receipt.requested) ||
    Boolean(ride.receipt.end && secondsLeft(ride) === 0);
}

function status(ride) {
  const receipt = ride.receipt;
  if (!receipt) return ride.busy ? "Načítání…" : "Ověřit stav";
  if (receipt.end) {
    const seconds = secondsLeft(ride);
    return seconds ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") : "Dokončeno";
  }
  if (receipt.readyToStart) return "Připraveno";
  if (receipt.requested || receipt.issue) return "Ověření platby";
  return "Volné";
}

export class TwoCarTerminal {
  constructor(panel, modelButton) {
    this.tabs = Array.from(panel.querySelectorAll(".car-tabs button"));
    this.rides = Array.from(panel.querySelectorAll(".ride-view"), (view, index) =>
      new RideTerminal(view, new TicketSession(new URL(location.href), index + 1), this));
    this.selected = 0;
    this.tabs.forEach((tab, index) => tab.addEventListener("click", () => {
      this.selected = index;
      this.update();
    }));
    modelButton.addEventListener("click", () => {
      const current = this.visibleRide();
      if (!current.busy && current.panel.querySelector(".qr")) current.cashForm();
    });
  }

  label(ride) {
    return "Auto " + (this.rides.indexOf(ride) + 1);
  }

  jointRide() {
    return this.rides.find(ride => ride.session.cars === 2 &&
      !(ride.receipt?.end && secondsLeft(ride) === 0));
  }

  visibleRide() {
    return this.jointRide() || this.rides[this.selected];
  }

  canOperate(ride) {
    return this.visibleRide() === ride;
  }

  canJoin(ride) {
    const other = this.rides.find(candidate => candidate !== ride);
    return available(other) && !this.jointRide();
  }

  update() {
    const joint = this.jointRide();
    const visible = this.visibleRide();
    this.rides.forEach((ride, index) => {
      const tab = this.tabs[index];
      const state = joint ? "Společně · " + status(joint) : status(ride);
      const caption = tab.querySelector("span");
      if (caption.textContent !== state) caption.textContent = state;
      tab.disabled = Boolean(joint);
      tab.setAttribute("aria-pressed", String(Boolean(joint) || this.selected === index));
      ride.panel.hidden = ride !== visible;
      const group = ride.panel.querySelector('[data-action="cars"][data-count="2"]');
      if (group) group.disabled = ride.busy || (ride.session.cars !== 2 && !this.canJoin(ride));
    });
    const receipt = visible.receipt;
    document.body.classList.toggle("active", Boolean(receipt?.end || receipt?.readyToStart || receipt?.requested));
  }

  async begin() {
    this.selected = Math.max(0, this.rides.findIndex(ride => ride.session.cars === 2));
    await Promise.all(this.rides.map(ride => ride.begin()));
    this.update();
    // Update both summaries even while the other payment or operator form is open.
    setInterval(() => this.update(), 500);
  }
}
