const assert=require('node:assert/strict'),test=require('node:test');
const {decide,safe}=require('./addon/policy');
const base={rev:2,moving:true,dirty:false,owner:false,remote:3};
for(const [name,change,want] of [
 ['resume',{},'pull'],['offline divergence',{dirty:true},'conflict'],['other active',{busy:true},'conflict'],['background',{moving:false},'wait'],['save',{owner:true,remote:2,dirty:true},'save'],['no bounce',{moving:false,dirty:true},'conflict'],['first use',{rev:0,dirty:true},'conflict']])
 test(name,()=>assert.equal(decide({...base,...change}),want));
test('URL scope',()=>{for(const u of ['file:///etc','javascript:1','https://a:b@test/','about:config'])assert(!safe(u));assert(safe('https://example.org/'))});
