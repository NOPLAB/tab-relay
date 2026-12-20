(async()=>{
 const send=x=> (console.log("PROBE",JSON.stringify(x)),fetch(probeOrigin+'/report',{method:'POST',body:JSON.stringify(x)}));
 try {
   const b=browser, a=probeOrigin;
   const local=await b.windows.create({url:a+'/local'});
   await mark(local.id,'local');
   const ui=await b.tabs.create({windowId:local.id,url:b.runtime.getURL('popup.html')});
   await new Promise(r=>setTimeout(r,700));
   if((await b.tabs.get(ui.id)).title!=='Tab Relay · ready')throw Error('popup did not connect');
   await b.tabs.remove(ui.id);
   await configure(a,probeKey,probeRole==='v3'?'v3':'desktop');
   if(probeRole==='desktop') {
     const w=await b.windows.create({url:a+'/work'});
     await b.tabs.update(w.tabs[0].id,{pinned:true});
     const grouped=await b.tabs.create({windowId:w.id,url:a+'/next'});
     if(!b.tabGroups)throw Error('groups permission');
     const gid=await b.tabs.group({tabIds:[grouped.id]});
     await b.tabGroups.update(gid,{title:'Lab',color:'blue'});
     await b.windows.create({url:a+'/second'});
     await new Promise(r=>setTimeout(r,500));console.log('SOURCE',JSON.stringify(await capture())); await sync('publish');
   } else {
     if(probeRole==='return') {
       await store.set({paused:false,rev:1,last:'[]'});
       await tick(true);
     } else await sync('pull');
     if(!(await capture()).some(w=>w.groups.some(g=>g.title==='Lab'&&g.color==='blue')))throw Error('group lost');
     const t=(await capture()).flatMap(w=>w.tabs);
     if(!t.some(x=>x.url===a+'/work'&&x.pinned)||!t.some(x=>x.url===a+'/next'&&x.active)||!t.some(x=>x.url===a+'/second')||t.some(x=>x.url===a+'/local'))throw Error('restore mismatch '+JSON.stringify(t));
     if(probeRole==='v3') {
       await b.tabs.create({windowId:(await b.tabs.query({})).find(t=>t.url===a+'/next').windowId,active:false,url:a+'/back'});
       await new Promise(r=>setTimeout(r,500)); await sync('auto');
     } else if(!t.some(x=>x.url===a+'/back')) throw Error('round trip');
   }
   if(await mode(local.id)!=='local'||!(await b.windows.get(local.id)))throw Error('lost local');
   if(probeRole==='return') {
     await handle({action:'pause'});
     if(!(await store.get('paused')).paused)throw Error('pause');
     const items=await handle({action:'history'});
     if(items.length<3)throw Error('history');
     await sync('pull',false,1);
     if((await capture()).flatMap(w=>w.tabs).some(t=>t.url===a+'/back'))throw Error('rollback');
   }
   if(JSON.stringify(await store.get(null)).includes('/work'))throw Error('plain URL in storage');
   await send({ok:true,windows:(await capture()).length});
 }catch(e){await send({error:e.message,stack:e.stack})}
})();