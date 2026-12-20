let running=false, timer, stamp=Date.now(), pending=true;
async function tick(moving) {
  return sync('auto',moving);
}
async function handle({action,id,origin,key,device,read}) {
  const {cfg,paused,notice,rev}=await store.get(null);
  if(action==='state')return {device:cfg?.device,paused,notice,rev,mode:await mode(id)};
  if(action==='configure')return configure(origin,key,device);
  if(action==='toggle') {
    const w=await B.windows.get(id);
    if(w.incognito||w.type!=='normal')throw Error('通常のウィンドウで操作してね');
    await mark(id,await mode(id)==='shared'?'local':'shared');
    return;
  }
  if(!cfg)throw Error('先に接続設定をしてね');
  if(action==='history')return (await request(cfg,{history:true})).items;
  if(action==='pause') {
    await store.set({paused:!paused});
    pending=true;
    return status(paused?'再開しました':'一時停止中',paused?'':'Ⅱ');
  }
  if(['pull','publish'].includes(action))return sync(action,false,read);
  if(action==='draft') {
    const {draft}=await store.get('draft');
    if(!draft)throw Error('未送信の控えはありません');
    await store.set({paused:true});await restore(await crypt(cfg,draft,true));
    return status('控えを復元。送信前に確認してね','Ⅱ');
  }
}
async function locked(fn) {
  if(running)throw Error('同期中。少し待ってね');
  running=true;
  try{return await fn()}
  catch(e){await status(e.message||'通信待ち','!');throw e}
  finally{running=false}
}
B.runtime.onMessage.addListener((msg,sender)=>{
  if(sender.url!==B.runtime.getURL('popup.html'))return;
  if(msg.action==='state')return handle(msg);
  return locked(()=>handle(msg));
});
async function poll() {
  if(running)return;
  const {cfg,paused}=await store.get(['cfg','paused']);
  if(!cfg||paused)return;
  const w=await B.windows.getLastFocused({windowTypes:['normal']});
  if(!w.focused||w.incognito||await mode(w.id)!=='shared'||await B.idle.queryState(45)!=='active')return;
  await locked(async()=>{await tick(pending);pending=false});
}
function schedule(move=false) {
  pending ||= move;
  clearTimeout(timer);timer=setTimeout(()=>poll().catch(()=>{}),1700);
}
B.windows.onFocusChanged.addListener(id=>{if(!running&&id!==B.windows.WINDOW_ID_NONE)schedule(true)});
B.idle.setDetectionInterval(45);
B.idle.onStateChanged.addListener(state=>{if(state==='active')schedule(true)});
for(const event of [B.tabs.onActivated,B.tabs.onUpdated,B.tabs.onMoved,B.tabs.onRemoved,B.tabs.onCreated,B.tabs.onAttached,B.windows.onRemoved])event.addListener(()=>{if(!running)schedule()});
setInterval(()=>{const now=Date.now();if(now-stamp>35000)pending=true;stamp=now;poll().catch(()=>{})},15000);
setTimeout(()=>schedule(true),4000);
