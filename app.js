"use strict";
const panel=document.querySelector("#panel");
const id=Number(new URLSearchParams(location.search).get("auto"));
const station=Number.isInteger(id)&&id>=1&&id<=9999?id:1;
document.querySelector("#station").textContent=String(station).padStart(2,"0");
const key="mini-auto-dar-"+station;
let config={rate:10,options:[5,10,15],ready:false}, minutes=5, ticket="", receipt=null;
let retry, clock, offset=0, busy=false;
const money=n=>new Intl.NumberFormat("cs-CZ").format(n)+" Kč";
function save(){try{localStorage.setItem(key,JSON.stringify({ticket,receipt,minutes}));}catch{}}
function button(action,label,style="primary"){return '<button class="'+style+'" data-action="'+action+'">'+label+'</button>';}
const copy={
  heading:"Vyberte délku jízdy",
  donate:"Zaplatit QR kódem",
  reference:"Označení platby / variabilní symbol"
};
function select(info=""){
  clearTimeout(retry);clearInterval(clock);document.body.classList.remove("active");
  panel.innerHTML='<h2>'+copy.heading+'</h2><p>1 minuta jízdy za '+money(config.rate)+'. Maximálně 15 minut.</p><div class="choices" role="group" aria-label="Délka jízdy a částka">'+
    config.options.map(m=>'<button class="choice" data-min="'+m+'" aria-pressed="'+(minutes===m)+'"><strong>'+money(m*config.rate)+'</strong><span>'+m+' min</span></button>').join("")+
    '</div><div class="summary"><span>Celkem k úhradě</span><b>'+money(minutes*config.rate)+'</b></div>'+
    (config.ready?button("create",copy.donate):'<p role="status">'+(info||'QR platba je momentálně nedostupná.')+'</p>'+button("load","Zkusit znovu","secondary"));
}
function reference(){
  return '<div class="reference"><small>'+copy.reference+'</small><strong>'+receipt.vs+'</strong></div>';
}
function displayTime(seconds){
  return String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
}
function show(message=""){
  clearTimeout(retry);clearInterval(clock);document.body.classList.add("active");
  const ref=reference();const end=receipt.end;
  if(end){
    const tick=()=>{
      const seconds=Math.max(0,Math.ceil((end-(Date.now()+offset))/1000));
      if(!seconds){
        clearInterval(clock);panel.innerHTML='<h2>Čas vypršel.</h2><p>Ukončete jízdu a vraťte ovladač.</p>'+ref+button("reset","Zpět na začátek");return;
      }
      panel.querySelector(".clock").textContent=displayTime(seconds);
      panel.querySelector("progress").value=seconds;
    };
    panel.innerHTML='<h2>Jízda začala!</h2><p>Zbývající čas</p><div class="clock" role="timer"></div><progress aria-label="Zbývající čas" max="'+(receipt.rideSeconds ?? receipt.minutes*60)+'"></progress>'+ref;
    clock=setInterval(tick,250);tick();
  }else if(receipt.readyToStart){
    panel.innerHTML='<small>Platba potvrzena</small><h2>Máte v ruce ovladač?</h2><p>Čas jízdy: <strong>'+displayTime(receipt.rideSeconds)+'</strong>. Až budete připraveni, spusťte jízdu.</p>'+
      button("start","Spustit jízdu")+'<p role="status"></p>'+ref;
    panel.querySelector('[role="status"]').textContent=message;
  }else if(!receipt.requested&&receipt.qr){
    panel.innerHTML='<h2>QR platba · '+money(receipt.amount)+'</h2><p>Naskenujte QR kód v mobilním bankovnictví. Čas jízdy se vypočítá z přijaté částky, nejvýše na 15 minut.</p><img class="qr" alt="QR kód pro bankovní převod">'+ref+button("check","Platbu jsem odeslal")+button("leave","Zpět na výběr","secondary");
    panel.querySelector(".qr").src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(receipt.qr);
  }else{
    panel.innerHTML='<h2>Ověření platby</h2><p role="status" id="status"></p>'+ref+button("check","Ověřit znovu")+button("leave","Zpět na výběr","secondary");
    panel.querySelector("#status").textContent=message||receipt.issue||"Připsání zatím není potvrzené. Další kontrola proběhne za minutu. Pro ruční dohledání ukažte obsluze variabilní symbol.";
    if(receipt.requested)retry=setTimeout(()=>run("check"),60000);
  }

}

async function request(action){
  const res=await fetch("api.php?action="+action,action==="config"?{cache:"no-store"}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ticket,station,minutes}),cache:"no-store"});
  if(!res.ok)throw Error(String(res.status));const data=await res.json();
  if(data.payload)data.qr=window.miniAutoQR(data.payload);
  return data;
}
async function run(action){
  if(busy)return;
  busy=true;clearTimeout(retry);
  try{
    if(action==="load"){
      config=await request("config");if(!config.options.includes(minutes))minutes=config.options[0];select();return;
    }
    if(!ticket){ticket=crypto.randomUUID();save();}
    if(action==="check"&&receipt){receipt.requested=true;save();show("Ověřujeme připsání platby u banky…");panel.querySelectorAll("button").forEach(b=>b.disabled=true);}
    else panel.querySelectorAll("button").forEach(b=>b.disabled=true);
    receipt=await request(action);offset=receipt.now-Date.now();save();show();
  }catch{
    if(action==="start" && receipt){show("Spojení se přerušilo. Stiskněte tlačítko znovu pro ověření startu.");}
    else if(receipt){show("Spojení se nezdařilo. Variabilní symbol zůstává stejný. Kontrolu můžete opakovat.");}
    else if(action==="load"){config.ready=false;select();}
    else{
      panel.innerHTML='<h2>Spojení se nezdařilo</h2><p>Po obnovení spojení se vrátíme ke stejné platbě.</p>'+button("recover","Zkusit znovu")+button("reset","Zpět na výběr","secondary");
    }
  }finally{busy=false;}
}
function reset(){clearTimeout(retry);clearInterval(clock);ticket="";receipt=null;try{localStorage.removeItem(key)}catch{}select();run("load");}
panel.addEventListener("click",event=>{
  const b=event.target.closest("button");if(!b||busy)return;
  if(b.dataset.min){minutes=Number(b.dataset.min);select();panel.querySelector('[data-min="'+minutes+'"]').focus();return;}
  const action=b.dataset.action;
  if(action==="leave"){
    clearTimeout(retry);panel.innerHTML='<h2>Vrátit se na výběr času?</h2><p>Pro případné dohledání si poznamenejte označení.</p>'+reference()+button("stay","Zůstat u platby")+button("reset","Označení mám, zpět na výběr","secondary");return;
  }
  if(action==="stay")return show();
  if(action==="reset")return reset();
  run(action==="recover"?(receipt?"resume":"create"):action);
});
try{const saved=JSON.parse(localStorage.getItem(key));if(saved?.ticket){ticket=saved.ticket;receipt=saved.receipt;minutes=saved.minutes;}}catch{}
if(receipt && /^\d{10}$/.test(receipt.vs)){
  receipt.end=null;receipt.qr=null;
  show("Obnovujeme stav platby…");run("resume");
}
else if(ticket){run("create");}
else{select("Načítáme délky jízdy…");run("load");}
