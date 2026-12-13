import { TerminalApi } from "./terminal-api.js";

export class OperatorSettings {
  constructor(board) {
    this.board = board;
    this.api = new TerminalApi();
    this.dialog = document.querySelector("#operator-settings");
    this.form = this.dialog.querySelector("form");
    this.dialog.querySelector("[data-close]").addEventListener("click", () => this.dialog.close());
    this.form.addEventListener("submit", event => {
      event.preventDefault();
      this.save();
    });
  }

  open() {
    this.form.elements.price.value = this.board.settings.price;
    this.form.elements.capacity.value = this.board.capacity;
    this.form.elements.pin.value = "";
    this.form.querySelector('[role="status"]').textContent = "";
    this.dialog.showModal();
  }

  async save() {
    const {price, capacity, pin} = this.form.elements;
    const message = this.form.querySelector('[role="status"]');
    const submit = this.form.querySelector('[type="submit"]');
    if (submit.disabled || !this.form.reportValidity()) return;
    submit.disabled = true;
    try {
      const updated = await this.api.send("price", {
        price: price.valueAsNumber, capacity: capacity.valueAsNumber, pin: pin.value
      });
      // Existing pending and paid tickets keep their original tariff and identifiers.
      this.board.prepareReload(updated);
      location.reload();
    } catch (error) {
      message.textContent = error.message === "403" ? "PIN nebyl přijat." : "Nastavení se nepodařilo potvrdit. Zkuste to znovu.";
    } finally {
      pin.value = "";
      submit.disabled = false;
    }
  }
}
