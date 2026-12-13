"use strict";

const panel = document.querySelector("#panel");
const url = new URL(location.href);
const id = Number(url.searchParams.get("auto"));
const station = Number.isInteger(id) && id >= 1 && id <= 9999 ? id : 1;
document.querySelector("#station").textContent = String(station).padStart(2, "0");

const key = "mini-auto-terminal-" + station;
const oldKey = "mini-auto-dar-" + station;
const validTicket = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
let ticket, receipt, retry, clock, offset = 0, busy = false;
let legacy = false;
let cars = 1;
const linked = new URLSearchParams(url.hash.slice(1)).get("k");
if (validTicket.test(linked) && /^\d{10}$/.test(url.searchParams.get("vs"))) {
  ticket = linked;
  legacy = true;
} else {
  try {
    ticket = localStorage.getItem(key);
    if (!validTicket.test(ticket)) {
      ticket = JSON.parse(localStorage.getItem(oldKey))?.ticket;
      legacy = validTicket.test(ticket);
    }
  } catch {}
}
if (!validTicket.test(ticket)) ticket = crypto.randomUUID();

function remember() {
  try {
    localStorage.setItem(key, ticket);
    localStorage.removeItem(oldKey);
  } catch {}
}
function clearLink() {
  if (!url.searchParams.has("vs") && !url.hash) return;
  url.searchParams.delete("vs");
  url.hash = "";
  history.replaceState(null, "", url);
}
function button(action, label, style = "primary") {
  return '<button class="'+style+'" data-action="'+action+'">'+label+'</button>';
}
function time(seconds) {
  return [Math.floor(seconds/60), seconds%60].map(n => String(n).padStart(2,"0")).join(":");
}
function carLabel() {
  return receipt.cars === 2 ? "2 auta" : "1 auto";
}
function price() {
  return new Intl.NumberFormat("cs-CZ").format(receipt.amount) + " Kč";
}
function stopTimers() {
  clearTimeout(retry);
  clearInterval(clock);
}
function show(message = "") {
  stopTimers();
  const ref = '<div class="reference"><small>Variabilní symbol</small><strong>'+receipt.vs+'</strong></div>';
  document.body.classList.toggle("active", Boolean(receipt.end || receipt.readyToStart || receipt.requested));
  if (receipt.end) {
    panel.innerHTML = '<h2>Jízda začala!</h2><p>'+carLabel()+' · zbývající čas</p><div class="clock" role="timer"></div><progress aria-label="Zbývající čas"></progress>'+button("confirm-finish","Ukončit jízdu","secondary")+ref;
    const progress = panel.querySelector("progress");
    progress.max = receipt.rideSeconds;
    function tick() {
      const seconds = Math.max(0, Math.ceil((receipt.end-Date.now()-offset)/1000));
      if (seconds === 0) {
        clearInterval(clock);
        panel.innerHTML = '<h2>Čas vypršel.</h2><p>Ukončete jízdu a vraťte ovladač.</p>'+button("new","Další jízda")+ref;
        return;
      }
      panel.querySelector(".clock").textContent = time(seconds);
      progress.value = seconds;
    }
    clock = setInterval(tick, 250);
    tick();
  } else if (receipt.readyToStart) {
    panel.innerHTML = '<small>Platba potvrzena</small><h2>Máte v ruce ovladač?</h2><p>'+carLabel()+' · čas jízdy '+time(receipt.rideSeconds)+'. Odpočet spustíte tlačítkem.</p>'+button("start","Spustit jízdu")+ref+'<p role="status"></p>';
  } else if (receipt.payload && !receipt.requested) {
    const choices = [1,2].map(n => '<button class="choice" data-action="cars" data-count="'+n+'" aria-pressed="'+(receipt.cars===n)+'">'+(n===1?'1 auto':'2 auta')+'</button>').join("");
    panel.innerHTML = '<h2>'+receipt.minutes+' minut jízdy · '+price()+'</h2><div class="choices" role="group" aria-label="Počet aut">'+choices+'</div><img class="qr" alt="QR kód pro platbu za jízdu">'+button("check","Platbu jsem odeslal")+
      '<details class="transfer"><summary>Údaje pro ruční převod</summary><dl><dt>Číslo účtu</dt><dd class="account"></dd><dt>Částka</dt><dd>'+price()+'</dd><dt>Variabilní symbol</dt><dd>'+receipt.vs+'</dd></dl></details>';
    panel.querySelector(".account").textContent = receipt.account;
    panel.querySelector(".qr").src = "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(window.miniAutoQR(receipt.payload));
  } else {
    panel.innerHTML = '<h2>Ověření platby</h2><p role="status"></p>'+ref+button("check","Ověřit znovu")+button("leave","Nová platba","secondary");
    message ||= receipt.issue || "Čekáme na připsání platby. Další kontrola proběhne za minutu.";
    retry = setTimeout(()=>run("check"),60000);
  }
  if (message && panel.querySelector('[role="status"]')) panel.querySelector('[role="status"]').textContent = message;
}
function cashForm(message = "") {
  stopTimers();
  panel.innerHTML = '<h2>Obsluha</h2><p>'+carLabel()+' · '+receipt.minutes+' minut · '+price()+'</p><label>PIN obsluhy<input class="cash-pin" type="password" inputmode="numeric" autocomplete="off"></label><p role="status"></p>'+button("cash","Potvrdit hotovost")+button("price-form","Nastavení ceny","secondary")+button("back","Zpět","secondary");
  panel.querySelector('[role="status"]').textContent = message;
  panel.querySelector("input").focus();
}
function priceForm(message = "") {
  panel.innerHTML = '<h2>Cena za 10 minut</h2><label>Jedno auto (Kč)<input class="cash-pin" id="unit-price" type="number" min="1" max="4999999" step="1" required></label><p>Pro dvě auta se cena zdvojnásobí. Nová cena platí pro nově vystavené platby na všech stanovištích.</p><label>PIN obsluhy<input class="cash-pin" id="operator-pin" type="password" inputmode="numeric" autocomplete="off"></label><p role="status"></p>'+button("price","Uložit cenu")+button("back","Zpět","secondary");
  panel.querySelector("#unit-price").value = receipt.amount / receipt.cars;
  panel.querySelector('[role="status"]').textContent = message;
}
async function request(action, pin, price) {
  const response = await fetch("api.php?action="+action, {
    method:"POST", cache:"no-store", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({ticket,station,cars,pin,price,revision:receipt?.revision ?? 0})
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
async function run(action, pin, price) {
  if (busy) return;
  busy = true;
  stopTimers();
  if (action === "check") {
    receipt.requested = true;
    show("Ověřujeme platbu u Fio banky…");
    stopTimers();
  }
  panel.querySelectorAll("button").forEach(b=>b.disabled=true);
  try {
    if (action === "price") {
      await request(action,pin,price);
      ticket = crypto.randomUUID();
      remember();
      receipt = await request("create");
    } else {
      receipt = await request(action,pin);
    }
    if (action === "finish") {
      ticket = crypto.randomUUID();
      cars = 1;
      remember();
      receipt = await request("create");
    }
    cars = receipt.cars;
    if (legacy && receipt.payload && receipt.minutes !== 10) {
      ticket = crypto.randomUUID();
      receipt = await request("create");
    }
    legacy = false;
    remember();
    clearLink();
    offset = receipt.now-Date.now();
    show();
  } catch (error) {
    if (action === "price" && error.message === "403") {
      priceForm("PIN nebyl přijat.");
    } else if (action === "cash" && error.message === "403") {
      cashForm("PIN nebyl přijat. Po pěti chybných pokusech vyčkejte pět minut.");
    } else if (action === "check" && receipt) {
      show("Spojení se nezdařilo. Ověření stejné platby zopakujeme za minutu.");
    } else if (action === "start" && receipt) {
      show("Spojení se přerušilo. Stiskněte znovu Spustit jízdu pro ověření stavu.");
    } else {
      panel.innerHTML = '<h2>Platbu se nepodařilo načíst</h2><p>Po obnovení spojení můžete načtení zopakovat.</p>'+button("retry","Zkusit znovu")+(legacy && error.message === "404" ? button("new","Nová platba","secondary") : "");
    }
  } finally { busy = false; }
}
function begin() {
  receipt = null;
  if (!legacy) remember();
  panel.innerHTML = '<h2>Připravujeme QR platbu…</h2>';
  run(legacy ? "resume" : "create");
}
document.querySelector("#model-name").addEventListener("click",()=>{
  if (!busy && receipt?.payload && panel.querySelector(".qr")) cashForm();
});
panel.addEventListener("click",event=>{
  const action = event.target.closest("button")?.dataset.action;
  if (!action || busy) return;
  if (action === "cars") {
    const count = Number(event.target.closest("button").dataset.count);
    if (count === cars) return;
    cars = count;
    ticket = crypto.randomUUID();
    return begin();
  }
  if (action === "confirm-finish") {
    stopTimers();
    panel.innerHTML = '<h2>Ukončit jízdu dříve?</h2><p>Zbývající čas propadne a terminál připraví novou platbu.</p>'+button("finish","Ano, ukončit jízdu")+button("back","Pokračovat v jízdě","secondary");
    return;
  }
  if (action === "price-form") return priceForm();
  if (action === "price") {
    const amount = panel.querySelector("#unit-price");
    if (!amount.reportValidity()) return;
    const field = panel.querySelector("#operator-pin");
    if (!field.value) return field.focus();
    return run("price",field.value,amount.valueAsNumber);
  }
  if (action === "back") return show();
  if (action === "retry") return begin();
  if (action === "leave") {
    stopTimers();
    panel.innerHTML = '<h2>Připravit novou platbu?</h2><p>Pokud jste již zaplatili, zůstaňte u ověření. Pro ruční dohledání si poznamenejte variabilní symbol <strong>'+receipt.vs+'</strong>.</p>'+button("back","Zůstat u ověření")+button("new","Připravit novou platbu","secondary");
    return;
  }
  if (action === "new") {
    cars = 1;
    legacy = false;
    clearLink();
    ticket = crypto.randomUUID();
    return begin();
  }
  if (action === "cash") {
    const field = panel.querySelector("input");
    if (!field.value) return field.focus();
    const pin = field.value;
    field.value = "";
    return run("cash",pin);
  }
  run(action);
});
begin();
