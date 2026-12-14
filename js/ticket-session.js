const validTicket = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export class TicketSession {
  constructor(url, slot = 1) {
    this.url = url;
    const id = Number(url.searchParams.get("auto"));
    this.station = Number.isInteger(id) && id >= 1 && id <= 9999 ? id : 1;
    this.key = "mini-auto-terminal-" + this.station + (slot === 1 ? "" : slot === 2 ? "-second" : "-car-" + slot);
    this.oldKey = slot === 1 ? "mini-auto-dar-" + this.station : null;
    this.slot = slot;
    this.cars = 1;
    this.slots = [slot];
    this.legacy = false;

    const linked = new URLSearchParams(url.hash.slice(1)).get("k");
    if (slot === 1 && validTicket.test(linked) && /^\d{10}$/.test(url.searchParams.get("vs"))) {
      this.ticket = linked;
      this.legacy = true;
      return;
    }
    try {
      this.ticket = localStorage.getItem(this.key);
      if (validTicket.test(this.ticket)) {
        const saved = JSON.parse(localStorage.getItem(this.key + "-selection"));
        if (saved?.ticket === this.ticket) this.restoreSelection(saved);
      } else if (this.oldKey) {
        this.ticket = JSON.parse(localStorage.getItem(this.oldKey))?.ticket;
        this.legacy = validTicket.test(this.ticket);
      }
    } catch {
      /* The terminal can also run without persistent browser storage. */
    }
    if (!validTicket.test(this.ticket)) this.ticket = crypto.randomUUID();
  }

  restoreSelection(selection) {
    const count = selection.cars;
    const slots = selection.slots;
    if (Number.isInteger(count) && count >= 1 && count <= 12 &&
        Array.isArray(slots) && slots.length === count && slots.includes(this.slot) &&
        slots.every(slot => Number.isInteger(slot) && slot >= 1 && slot <= 12) &&
        new Set(slots).size === count) {
      this.cars = count;
      this.slots = slots;
      return;
    }
    // Early two-car receipts stored the count alone and paired adjacent slots.
    this.cars = count === 2 && slots == null ? 2 : 1;
    this.slots = this.cars === 2 ? [this.slot, ((this.slot - 1) ^ 1) + 1] : [this.slot];
  }

  newTicket(slots = [this.slot]) {
    this.ticket = crypto.randomUUID();
    this.legacy = false;
    this.restoreSelection({cars: slots.length, slots});
    this.save();
  }

  forget() {
    try {
      localStorage.removeItem(this.key);
      localStorage.removeItem(this.key + "-selection");
    } catch {
      // The in-memory terminal also works when persistent storage is disabled.
    }
  }

  save() {
    try {
      localStorage.setItem(this.key, this.ticket);
      localStorage.setItem(
        this.key + "-selection",
        JSON.stringify({ ticket: this.ticket, cars: this.cars, slots: this.slots }),
      );
      if (this.oldKey) localStorage.removeItem(this.oldKey);
    } catch {
      /* In-memory state still supports the current ride. */
    }
  }

  clearLink() {
    if (!this.url.searchParams.has("vs") && !this.url.hash) return;
    this.url.searchParams.delete("vs");
    this.url.hash = "";
    history.replaceState(null, "", this.url);
  }
}
