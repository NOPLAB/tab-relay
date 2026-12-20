const B=browser, store=B.storage.local, enc=new TextEncoder();
const mode=async id=>(await B.sessions.getWindowValue(id,'relay-mode'))||'shared';
const mark=(id,value)=>B.sessions.setWindowValue(id,'relay-mode',value);
const normal=()=>B.windows.getAll({populate:true,windowTypes:['normal']});
const hex=buf=>Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join('');
async function fingerprint(windows) {
  if(!windows.length)return '[]';
  return hex(await crypto.subtle.digest('SHA-256',enc.encode(JSON.stringify(windows.map(w=>JSON.stringify(w)).sort()))));
}
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function configure(origin,key,device) {
  if(!/^[a-f0-9]{64}$/.test(key)||!['desktop','v3'].includes(device))throw Error('設定を確認してね');
  const u=new URL(origin);
  if(!((u.protocol==='https:'&&u.hostname.endsWith('.ts.net'))||(u.protocol==='http:'&&u.hostname==='127.0.0.1')))throw Error('接続先を確認してね');
  const cfg={origin:u.origin,key,device};
  await request(cfg,{history:true});
  await store.set({cfg,draft:null,rev:0,last:'[]',paused:true,notice:'初回は送信か受信を選択'});
}
async function request(c,q) {
  const auth=hex(await crypto.subtle.digest('SHA-256',enc.encode(c.key)));
  const r=await fetch(c.origin+'/v1',{method:'POST',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify({...q,device:c.device})});
  if(!r.ok)throw Error('接続先と鍵を確認してね');
  const data=await r.json();
  if(data.error)throw Error('別端末が更新中、または履歴の期限切れ');
  return data;
}
async function crypt(c,value,decrypt=false) {
  const key=await crypto.subtle.importKey('raw',Uint8Array.from(c.key.match(/../g),x=>parseInt(x,16)),'AES-GCM',false,['encrypt','decrypt']);
  const buf=decrypt?bytes(value):null;
  const iv=decrypt?buf.slice(0,12):crypto.getRandomValues(new Uint8Array(12));
  const alg={name:'AES-GCM',iv};
  if(decrypt)return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(alg,key,buf.slice(12))));
  const data=new Uint8Array(await crypto.subtle.encrypt(alg,key,enc.encode(JSON.stringify(value))));
  let raw=String.fromCharCode(...iv);
  for(let i=0;i<data.length;i+=8192)raw+=String.fromCharCode(...data.slice(i,i+8192));
  return btoa(raw);
}
async function shared() {
  const list=[];
  for(const w of await normal())if(!w.incognito && await mode(w.id)==='shared')list.push(w);
  return list;
}
async function capture() {
  const out=[];
  for(const w of await shared()) {
    const tabs=[], groups=[]; const ids=new Map();
    for(const t of w.tabs) {
      if(t.incognito||!safe(t.url))continue;
      if(t.groupId>=0 && B.tabGroups) {
        if(!ids.has(t.groupId)) {
          const {title,color,collapsed}=await B.tabGroups.get(t.groupId);
          ids.set(t.groupId,groups.length);groups.push({title,color,collapsed});
        }
      }
      tabs.push({url:t.url,pinned:t.pinned,active:t.active,group:ids.get(t.groupId)});
    }
    if(tabs.length)out.push({tabs,groups});
  }
  return out;
}
async function restore(snapshot) {
  if(!snapshot.length||snapshot.some(w=>!w.tabs.length||w.tabs.some(t=>!safe(t.url))))throw Error('復元対象を確認してね');
  const old=await shared(), made=[];
  for(const {tabs,groups} of snapshot) {
    const w=await B.windows.create({url:'about:blank'});
    await mark(w.id,'parked');made.push(w.id);
    const ids=[];
    for(const t of tabs) {
      const tab=await B.tabs.create({windowId:w.id,url:t.url,pinned:t.pinned,active:false,index:ids.length});ids.push(tab.id);
    }
    await B.tabs.update(ids[Math.max(0,tabs.findIndex(t=>t.active))],{active:true});
    await B.tabs.remove(w.tabs[0].id);
    if(B.tabGroups&&B.tabs.group)for(const [i,g] of groups.entries()) {
      const id=await B.tabs.group({tabIds:ids.filter((_,j)=>tabs[j].group===i)});
      await B.tabGroups.update(id,g);
    }
  }
  // Firefox can report about:blank briefly after tabs.create resolves.
  for(let i=0;i<50;i++) {
    const ready=await Promise.all(made.map(async id=>(await B.tabs.query({windowId:id})).every(t=>safe(t.url))));
    if(ready.every(Boolean))break;
    if(i===49)throw Error('読み込みを確認できないため切り替えを停止');
    await new Promise(r=>setTimeout(r,150));
  }
  for(const w of old)if(await mode(w.id)==='shared') {
    await mark(w.id,'parked');
    await B.windows.update(w.id,{state:'minimized'}).catch(()=>{});
  }
  for(const id of made)await mark(id,'shared');
}
async function sync(action='auto',moving=false,read=null) {
  const {cfg:c,rev,last,paused}=await store.get(null);
  if(!c||(paused&&action==='auto'))return;
  const here=await capture(), text=await fingerprint(here);
  if(action==='auto' && text!==last && here.length)await store.set({draft:await crypt(c,here)});
  const h=await request(c,{base:rev,pulse:action==='auto'});
  let op=action;
  if(action==='auto')op=decide({rev,remote:h.rev,dirty:text!==last,busy:h.busy,owner:h.device===c.device,moving});
  if(op==='conflict')return status('競合：送信か受信を選択','!');
  if(op==='wait')return status(h.device===c.device?'同期済み':'切り替え待ち','');
  const pulling=op==='pull';
  const source=read?await request(c,{read}):h;
  if(pulling&&!source.body)throw Error('まだ保存がないよ');
  const next=pulling?await crypt(c,source.body,true):here;
  if(!next.length)return status('空の構成は送信しません','–');
  if(pulling) {
    if(action==='auto' && await fingerprint(await capture())!==text)return status('操作中のため受信を保留','!');
    await store.set({paused:true});
    await restore(next);
  }
  const r=await request(c,{base:h.rev,body:await crypt(c,next),take:action!=='auto'});
  await store.set({rev:r.rev,draft:null,last:pulling?await fingerprint(await capture()):text,paused:false});
  await status('同期済み #'+r.rev,'');
}
async function status(notice,text) {
  await store.set({notice});await B.browserAction.setBadgeText({text});
}
