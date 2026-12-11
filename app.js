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
  heading:"Vyberte dobrovolný dar",
  intro:"Jezdit můžete i bez daru. Jako poděkování za příspěvek získáte časomíru.",
  donate:"Přispět pomocí QR kódu",
  reference:"Označení daru / variabilní symbol"
};
function select(info=""){
  clearTimeout(retry);clearInterval(clock);document.body.classList.remove("active");
  panel.innerHTML='<h2>'+copy.heading+'</h2><p>'+copy.intro+'</p><div class="choices" role="group" aria-label="Dar a délka odpočtu">'+
    config.options.map(m=>'<button class="choice" data-min="'+m+'" aria-pressed="'+(minutes===m)+'"><strong>'+money(m*config.rate)+'</strong><span>'+m+' min</span></button>').join("")+
    '</div><div class="summary"><span>Váš dar</span><b>'+money(minutes*config.rate)+'</b></div>'+
    (config.ready?button("create",copy.donate):'<p role="status">'+(info||'Příjem darů momentálně není dostupný.')+'</p>'+button("load","Zkusit znovu","secondary"));
}
function reference(){
  return '<div class="reference"><small>'+copy.reference+'</small><strong>'+receipt.vs+'</strong><span></span></div>';
}
function show(message=""){
  clearTimeout(retry);clearInterval(clock);document.body.classList.add("active");
  const ref=reference();const end=receipt.end;
  if(end){
    const tick=()=>{
      const seconds=Math.max(0,Math.ceil((end-(Date.now()+offset))/1000));
      if(!seconds){
        clearInterval(clock);panel.innerHTML='<h2>Čas vypršel.</h2><p>Ukončete jízdu. Děkujeme za podporu!</p>'+ref+button("reset","Zpět na začátek");note();return;
      }
      panel.querySelector(".clock").textContent=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
      panel.querySelector("progress").value=seconds;
    };
    panel.innerHTML='<h2>Děkujeme za dar!</h2><p>Zbývající čas</p><div class="clock" role="timer"></div><progress aria-label="Zbývající čas" max="'+receipt.minutes*60+'"></progress>'+ref;
    clock=setInterval(tick,250);tick();
  }else if(!receipt.requested&&receipt.qr){
    panel.innerHTML='<h2>Dobrovolný dar · '+money(receipt.amount)+'</h2><p>Naskenujte QR kód v mobilním bankovnictví.</p><img class="qr" alt="QR platba pro vybraný dar">'+ref+button("check","Dar jsem odeslal")+button("leave","Zpět na výběr","secondary");
    panel.querySelector(".qr").src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(receipt.qr);
  }else{
    panel.innerHTML='<h2>Ověření daru</h2><p role="status" id="status"></p>'+ref+button("check","Ověřit znovu")+button("leave","Zpět na výběr","secondary");
    panel.querySelector("#status").textContent=message||receipt.issue||"Připsání zatím není potvrzené. Další kontrola proběhne za minutu. Pro ruční dohledání ukažte obsluze označení daru.";
    if(receipt.requested)retry=setTimeout(()=>run("check"),60000);
  }
  note();
}
function note(){const el=panel.querySelector(".reference span");if(el)el.textContent=receipt.note;}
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
    if(action==="check"&&receipt){receipt.requested=true;save();show("Ověřujeme připsání daru u banky…");panel.querySelectorAll("button").forEach(b=>b.disabled=true);}
    else panel.querySelectorAll("button").forEach(b=>b.disabled=true);
    receipt=await request(action);offset=receipt.now-Date.now();save();show();
  }catch{
    if(receipt){show("Spojení se nezdařilo. Označení daru zůstává stejné. Kontrolu můžete opakovat.");}
    else if(action==="load"){config.ready=false;select();}
    else{
      panel.innerHTML='<h2>Spojení se nezdařilo</h2><p>Po obnovení spojení se vrátíme ke stejnému daru.</p>'+button("recover","Zkusit znovu")+button("reset","Zpět na výběr","secondary");
    }
  }finally{busy=false;}
}
function reset(){clearTimeout(retry);clearInterval(clock);ticket="";receipt=null;try{localStorage.removeItem(key)}catch{}select();run("load");}
panel.addEventListener("click",event=>{
  const b=event.target.closest("button");if(!b||busy)return;
  if(b.dataset.min){minutes=Number(b.dataset.min);select();panel.querySelector('[data-min="'+minutes+'"]').focus();return;}
  const action=b.dataset.action;
  if(action==="leave"){
    clearTimeout(retry);panel.innerHTML='<h2>Opustit tento dar?</h2><p>Pro případné dohledání si poznamenejte označení.</p>'+reference()+button("stay","Zůstat u daru")+button("reset","Označení mám, zpět na výběr","secondary");note();return;
  }
  if(action==="stay")return show();
  if(action==="reset")return reset();
  run(action==="recover"?(receipt?"resume":"create"):action);
});
try{const saved=JSON.parse(localStorage.getItem(key));if(saved?.ticket){ticket=saved.ticket;receipt=saved.receipt;minutes=saved.minutes;}}catch{}
if(receipt && /^\d{10}$/.test(receipt.vs)){
  receipt.end=null;receipt.qr=null;
  show("Obnovujeme stav daru…");run("resume");
}
else if(ticket){run("create");}
else{select("Načítáme možnosti daru…");run("load");}
