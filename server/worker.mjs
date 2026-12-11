function response(value,status=200){
  return Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
}
function renderQR(payload){
  const code=new QRCode(-1,0); code.addData(payload); code.make();
  const size=code.getModuleCount(); let path='';
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(code.isDark(y,x))path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+(size+8)+' '+(size+8)+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+path+'"/></svg>';
}
// The receiving account and read-only Fio token belong to this installation.
const settings={minutes:[5,10,15],pricePerMinute:10,messagePrefix:'DAR MINI AUTO '};
const day=time=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(time);
function receivingAccount(input=''){
  const iban=input.toUpperCase().replace(/\s/g,'');
  return /^CZ\d{2}2010\d{16}$/.test(iban) && BigInt(iban.slice(4)+'1235'+iban.slice(2,4))%97n===1n ? iban : '';
}
// Same movement fields and exact CZK/account/VS checks as Simple Store's FioTransferMatcher.
function movement(row){
  const field=n=>row?.['column'+n]?.value;
  const id=field(22), vs=String(field(5)),amount=String(field(1));
  if(!/^\d{1,20}$/.test(String(id))||(typeof id==='number'&&!Number.isSafeInteger(id))||
     !/^\d{10}$/.test(vs)||field(14)!=='CZK'||!/^([1-9]\d{0,6})(\.0+)?$/.test(amount))return null;
  const raw=field(0);
  const booked=typeof raw==='string' && /^\d{4}-\d{2}-\d{2}/.test(raw)?raw.slice(0,10):Number.isSafeInteger(raw)&&raw>0?day(raw):'';
  return booked?{id:String(id),vs,amount:Number(amount),booked}:null;
}
async function reconcile(env,iban,now){
  const db=env.DB;
  const gate=await db.prepare('INSERT INTO bank_poll(id,next_at,failed) VALUES(1,?,0) ON CONFLICT(id) DO UPDATE SET next_at=excluded.next_at WHERE bank_poll.next_at<=?').bind(now+60000,now).run();
  if(!gate.meta.changes)return;
  let failure=1;
  try{
    const since=day(now-7*86400000),today=day(now);
    const pending=await db.prepare('SELECT vs,created_day FROM donations WHERE iban=? AND requested=1 AND movement IS NULL AND created_day>=? ORDER BY created_day').bind(iban,since).all();
    if(!pending.results.length)return;
    const refs=new Set(pending.results.map(r=>r.vs));
    const from=pending.results[0].created_day;
    failure=2;
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),30000);
    let res;
    try{
      res=await fetch('https://fioapi.fio.cz/v1/rest/periods/'+env.FIO_TOKEN+'/'+from+'/'+today+'/transactions.json',{headers:{Accept:'application/json'},redirect:'manual',signal:controller.signal});
    }finally{clearTimeout(timeout);}
    if(!res.ok){failure=res.status;throw Error();}
    failure=3;
    const statement=(await res.json()).accountStatement, info=statement?.info;
    const digits=String(info?.accountId??'').replace(/^0+/,'');
    failure=4;
    if(info?.iban!==iban||String(info.bankId)!=='2010'||info.currency!=='CZK'||!digits||
       ![iban.slice(14),iban.slice(8)].some(s=>s.replace(/^0+/,'')===digits))throw Error();
    failure=5;
    const rows=statement.transactionList?.transaction??[];
    if(!Array.isArray(rows))throw Error();
    const writes=[];
    for(const row of rows){
      const m=movement(row);
      if(!m||m.booked>today||!refs.has(m.vs))continue;
      writes.push(db.prepare('UPDATE OR IGNORE donations SET movement=? WHERE vs=? AND amount=? AND iban=? AND requested=1 AND movement IS NULL AND created_day<=?').bind(m.id,m.vs,m.amount,iban,m.booked));
    }
    for(let i=0;i<writes.length;i+=40)await db.batch(writes.slice(i,i+40));
    await db.prepare('UPDATE bank_poll SET failed=0 WHERE id=1').run();
  }catch{await db.prepare('UPDATE bank_poll SET failed=? WHERE id=1').bind(failure).run();}
}
async function api(req,action,env){
  const iban=receivingAccount(env.FIO_IBAN);
  const ready=!!iban && /^[A-Za-z0-9]{64}$/.test(env.FIO_TOKEN||'') && !!env.DB;
  if(action==='config')return response({ready,rate:settings.pricePerMinute,options:settings.minutes});
  if(!['create','check','resume'].includes(action)||req.method!=='POST')return response({},404);
  if(req.headers.get('origin')!==new URL(req.url).origin)return response({},403);
  const {ticket,station,minutes}=await req.json();
  if(typeof ticket!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ticket))return response({},400);
  const db=env.DB,lookup=()=>db.prepare('SELECT * FROM donations WHERE ticket=?').bind(ticket).first();
  let row=await lookup();const now=Date.now();
  if(action==='create'&&!row){
    if(!ready)return response({},503);
    if(!Number.isInteger(station)||station<1||station>9999||!settings.minutes.includes(minutes))return response({},400);
    for(let i=0;i<5&&!row;i++){
      const vs=String(1000000000+crypto.getRandomValues(new Uint32Array(1))[0]);
      const note=settings.messagePrefix+vs;
      await db.prepare('INSERT OR IGNORE INTO donations(ticket,vs,station,minutes,amount,iban,note,created_day) VALUES(?,?,?,?,?,?,?,?)').bind(ticket,vs,station,minutes,minutes*settings.pricePerMinute,iban,note,day(now)).run();
      row=await lookup();
    }
  }
  if(!row)return response({},404);
  let issue='';
  if(!row.movement && (!ready||iban!==row.iban))issue='Automatická kontrola není dostupná. Ukažte označení obsluze.';
  else if(!row.movement && row.created_day<day(now-7*86400000))issue='Starší dar ověřte s obsluhou podle označení níže.';
  else if(action==='check'&&!row.movement){
    await db.prepare('UPDATE donations SET requested=1 WHERE ticket=? AND requested=0').bind(ticket).run();
    await reconcile(env,iban,now);
    const failure=(await db.prepare('SELECT failed FROM bank_poll WHERE id=1').first())?.failed;
    if(failure){
      const reasons={1:'Příprava kontroly selhala.',2:'Spojení s bankou se nezdařilo.',3:'Odpověď banky se nepodařilo načíst.',4:'Účet ve výpisu neodpovídá nastavení.',5:'Výpis se nepodařilo zpracovat.',409:'Banka vyžaduje odstup mezi kontrolami.'};
      issue=(reasons[failure]||('Banka vrátila HTTP '+failure+'.'))+' Kontrolu zopakujeme za minutu.';
    }
    row=await lookup();
  }
  if(row.movement&&!row.ends_at){
    await db.prepare('UPDATE donations SET ends_at=? WHERE ticket=? AND ends_at IS NULL').bind(Date.now()+row.minutes*60000,ticket).run();row=await lookup();
  }
  const qr=!issue&&!row.requested&&!row.movement?renderQR('SPD*1.0*ACC:'+row.iban+'*AM:'+row.amount+'.00*CC:CZK*X-VS:'+row.vs+'*MSG:'+row.note):null;
  return response({vs:row.vs,note:row.note,amount:row.amount,minutes:row.minutes,end:row.ends_at,now:Date.now(),requested:!!row.requested,issue,qr});
}
export default {async fetch(req,env){
  const route=new URL(req.url).pathname;
  if(route.startsWith('/api/')){try{return await api(req,route.slice(5),env)}catch{return response({},503)}}
  const asset=assets[route==='/'?'/index.html':route];if(!Array.isArray(asset))return new Response(null,{status:404});
  return new Response(Uint8Array.from(atob(asset[1]),c=>c.charCodeAt(0)),{headers:{'Content-Type':asset[0],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
}};
