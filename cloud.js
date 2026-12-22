/* Stores the app's data in this repository's "data" branch, encrypted in the browser.
   key.json  the data key and a GitHub token, locked with the password (PBKDF2 + AES-GCM)
   data.json every document, locked with the data key */
{
const C=window.WED_CONFIG,K='wedKey',Q='wedQueue',$=i=>document.getElementById(i),te=new TextEncoder(),td=new TextDecoder();
const b64=b=>{let s='';new Uint8Array(b).forEach(x=>s+=String.fromCharCode(x));return btoa(s)},un=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt());
const ls={get(k){try{return JSON.parse(localStorage[k]||'null')}catch{return null}},set(k,v){try{v?localStorage[k]=JSON.stringify(v):delete localStorage[k]}catch{}}};
const seal=async(key,o)=>{const iv=crypto.getRandomValues(new Uint8Array(12));return{iv:b64(iv),ct:b64(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,te.encode(JSON.stringify(o))))}};
const unseal=async(key,s)=>JSON.parse(td.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:un(s.iv)},key,un(s.ct))));
const imp=raw=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
const derive=async(p,salt,iter)=>crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:un(salt),iterations:iter},await crypto.subtle.importKey('raw',te.encode(p.trim().toLowerCase()),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
let me=ls.get(K),dk,data={},sha='',etag='',first=true,timer,flushing=false,busy=false,enter,kek,keyFile;
let queue=ls.get(Q)||[],waits=[];const subs={},seen=new Set();
async function gh(path,{token=me?.token,body,tag}={}){
  let r;try{r=await fetch(`${C.api}/repos/${C.repo}/contents/${path}${body?'':'?ref='+C.branch}`,{method:body?'PUT':'GET',cache:'no-store',headers:{Accept:'application/vnd.github+json',...(token&&{Authorization:'Bearer '+token}),...(tag&&{'If-None-Match':tag})},...(body&&{body:JSON.stringify({...body,branch:C.branch})})})}catch{throw{code:'net'}}
  if(r.status===304)return null;
  const j=await r.json().catch(()=>({}));if(r.ok)return{...j,etag:r.headers.get('etag')};
  throw{code:r.status===401?'auth':r.status===409||r.status===422?'conflict':r.status===404?'missing':r.status===403&&/not accessible/i.test(j.message||'')?'auth':'net'};
}
const read=f=>JSON.parse(td.decode(un(f.content)));
const put=(o,{c,i,d})=>{o[c]??={};d?o[c][i]=d:delete o[c][i]};
const snap=c=>{const e=Object.entries(data[c]||{});return{docs:e.map(([id,d])=>({id,data:()=>d})),empty:!e.length,metadata:{fromCache:false}}};
const fire=()=>Object.entries(subs).forEach(([c,a])=>a.forEach(f=>f(snap(c))));
async function pull(force){
  if(busy)return;busy=true;
  try{const f=await gh('data.json',{tag:force?'':etag});if(!f)return;
    if(f.sha!==sha&&seen.has(f.sha))return; // GitHub can briefly answer with the version before our own save
    etag=f.etag;if(f.sha===sha)return;
    const o=await unseal(dk,read(f));sha=f.sha;seen.add(sha);queue.forEach(q=>put(o,q));data=o;first=false;fire()}
  finally{busy=false}
}
async function flush(){ // gathers edits into one commit; if another device saved first, takes its version and adds ours on top
  if(flushing)return;flushing=true;
  try{while(queue.length){await new Promise(r=>setTimeout(r,900));const n=queue.length,w=waits.splice(0);
    for(let t=0;;t++){try{
        while(busy)await new Promise(r=>setTimeout(r,60));
        const o=structuredClone(data);queue.slice(0,n).forEach(q=>put(o,q));
        const r=await gh('data.json',{body:{message:'Save',sha,content:b64(te.encode(JSON.stringify(await seal(dk,o))))}});
        sha=r.content.sha;seen.add(sha);etag='';break}
      catch(e){if(e.code==='auth')return relogin();await new Promise(r=>setTimeout(r,Math.min(15000,500*2**t)));if(e.code==='conflict')await pull(true).catch(()=>{})}}
    queue=queue.slice(n);ls.set(Q,queue.length?queue:null);w.forEach(f=>f())}}
  finally{flushing=false}
}
const relogin=()=>{ls.set(K,null);location.reload()};
const write=(p,d)=>new Promise(r=>{const[c,i]=p.split('/'),q={c,i,d};queue.push(q);ls.set(Q,queue);data=structuredClone(data);put(data,q);waits.push(r);flush()});
const db={collection:c=>({limit(){return this},onSnapshot(f){(subs[c]??=[]).push(f);if(!first)f(snap(c))}}),doc:p=>({set:d=>write(p,d),delete:()=>write(p,null)})};
const downloads={async save({filename,data}){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),9e3)}};
const signed=new Promise(r=>enter=r);
window.claude={use:async n=>{await signed;return n==='db'?db:n==='downloads'?downloads:null}};
const loop=()=>{clearTimeout(timer);timer=setTimeout(async()=>{if(!document.hidden&&!flushing)await pull().catch(e=>e.code==='auth'&&relogin());loop()},8000)};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&dk&&!flushing)pull().catch(()=>{})});
addEventListener('beforeunload',e=>{if(queue.length)e.preventDefault()});
async function start(){
  dk=await imp(un(me.dk));document.documentElement.classList.remove('locked');enter();
  const go=()=>pull(true).then(()=>{if(queue.length)flush();loop()}).catch(e=>e.code==='auth'?relogin():setTimeout(go,3000));go();
}
const usable=async t=>{try{await gh('data.json',{token:t});return true}catch(e){if(e.code==='auth'||e.code==='missing')return false;throw e}};
document.addEventListener('DOMContentLoaded',()=>{
  const msg=t=>$('lmsg').textContent=t,run=(id,f)=>$(id).onsubmit=async e=>{e.preventDefault();const b=$(id).querySelector('button');b.disabled=true;msg('');try{await f()}catch(x){msg(x?.code==='net'?'אין חיבור ל-GitHub כרגע. נסו שוב בעוד רגע.':'משהו השתבש. נסו שוב.')}b.disabled=false};
  run('login',async()=>{
    keyFile=await gh('key.json',{token:''});const k=read(keyFile);kek=await derive($('lpass').value,k.salt,k.iter);
    let v;try{v=await unseal(kek,k)}catch{return msg('הסיסמה לא נכונה.')}
    if(v.token&&await usable(v.token)){me=v;ls.set(K,me);$('lpass').value='';return start()}
    me=null;kek.v=v;kek.k=k;$('login').hidden=true;$('setup').hidden=false});
  run('setup',async()=>{
    const token=$('ltok').value.trim();if(!await usable(token))return msg('GitHub לא קיבל את המפתח. בדקו שהעתקתם את כולו.');
    const v={dk:kek.v.dk,token};
    try{await gh('key.json',{token,body:{message:'Connect',sha:keyFile.sha,content:b64(te.encode(JSON.stringify({salt:kek.k.salt,iter:kek.k.iter,...await seal(kek,v)})))}})}
    catch(e){if(e.code==='auth'||e.code==='missing')return msg('למפתח חסרה הרשאת כתיבה. בחרו Contents: Read and write.');throw e}
    me=v;ls.set(K,me);$('ltok').value='';start()});
  if(me)start();else document.documentElement.classList.add('locked');
});
window.WED={logout:()=>{if(queue.length)return;ls.set(K,null);location.reload()}};
}
