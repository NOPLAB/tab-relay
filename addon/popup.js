const $=id=>document.getElementById(id);
let id;
const call=(action,args={})=>browser.runtime.sendMessage({action,id,...args});
async function refresh(){
  id=(await browser.windows.getCurrent()).id;
  const s=await call('state');
  $('device').textContent=s.device?s.device:'未設定';
  $('status').textContent=(s.paused?'停止中 ｜ ':'')+(s.notice||'接続先を設定してね');
  $('toggle').textContent=s.mode==='shared'?'共有中 → この端末専用にする':(s.mode==='local'?'端末専用':'退避中')+' → 共有に戻す';
  $('pause').textContent=s.paused?'同期を再開':'一時停止';
  $('setup').open=!s.device;$('actions').hidden=!s.device;
  document.title='Tab Relay · ready';
}
const warn=e=>$('error').textContent=e.message;
let armed;
for(const btn of document.querySelectorAll('button'))btn.onclick=async()=>{
  $('error').textContent='';const act=btn.id;
  try {
    if(['publish','pull','restore','draft'].includes(act)&&armed!==act){
      armed=act;$('error').textContent=(act==='publish'?'サーバーの最新版をこの端末で更新します。':act==='draft'?'同期を停止し控えに切り替えます。':'元の窓を退避し、この端末を保存元にします。')+'確定するにはもう一度押してね。';return;
    }
    armed=null;
    if(act==='configure') {
      const u=new URL($('origin').value.trim());
      if(!u.hostname.endsWith('.ts.net')||u.protocol!=='https:')throw Error('https://…ts.net のURLを指定してね');
      if(!await browser.permissions.request({origins:['https://'+u.hostname+'/*']}))throw Error('接続が許可されていません');
      await call(act,{origin:u.origin,key:$('key').value.trim(),device:$('name').value});$('key').value='';
    } else if(act==='history') {
      const items=await call(act);$('versions').replaceChildren(...items.map(x=>new Option(`#${x.rev} ${x.device} ${new Date(x.created*1000).toLocaleString()}`,x.rev)));
      $('versions').hidden=$('restore').hidden=!items.length;
    } else if(act==='restore')await call('pull',{read:Number($('versions').value)});
    else await call(act);
    await refresh();
  }catch(e){warn(e)}
};
refresh().catch(warn);