function safe(raw) {
  try {
    const u=new URL(raw);
    return ['http:','https:'].includes(u.protocol) && !u.username && !u.password;
  } catch { return false; }
}
function decide({rev,remote,dirty,busy,owner,moving}) {
  if(remote!==rev || !owner) {
    if(dirty || remote<rev) return 'conflict';
    if(!moving) return 'wait';
    return busy ? 'conflict' : 'pull';
  }
  return dirty ? 'save' : 'wait';
}
if(typeof module!=='undefined') module.exports={safe,decide};
