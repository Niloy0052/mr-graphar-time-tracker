// "Delete all data" API test. Fake database, no network, no email sent.
import assert from 'node:assert/strict';
import {handleEmailStudio} from '../src/email-studio.js';
const today=new Date().toISOString(),old='2020-01-01T00:00:00.000Z';
const t={leads:[],sends:[],tracking:[],replies:[],connections:[{owner_id:'admin-1'}]};
const table=sql=>sql.match(/email_studio_(\w+)/)[1];
const db={prepare(sql){return{values:[],bind(...v){this.values=v;return this;},
  async all(){const a=this.values;if(sql.includes('FROM email_studio_sends'))return{results:t.sends.filter(r=>r.owner_id===a[0])};if(sql.includes('FROM email_studio_tracking'))return{results:[]};throw Error(sql);},
  async first(){return null;},
  async run(){const a=this.values;if(sql.startsWith('CREATE')||sql.startsWith('ALTER'))return{};
    if(sql.startsWith('DELETE FROM email_studio_sends'))t.sends=t.sends.filter(r=>!(r.owner_id===a[0]&&r.created_at<a[1]));
    else if(sql.startsWith('DELETE FROM')){const n=table(sql);t[n]=t[n].filter(r=>r.owner_id!==a[0]);}
    else if(sql.startsWith('UPDATE email_studio_sends')){for(const r of t.sends)if(r.owner_id===a[1]&&r.created_at>=a[2])r.outcome_json=a[0];}
    else throw Error(sql);return{};}};}};
const send=(owner,id,created)=>({owner_id:owner,request_id:id,status:'accepted',created_at:created,outcome_json:JSON.stringify({details:{recipient:'x@y.co',subject:'Hi'}})});
t.sends=[send('admin-1','a',old),send('admin-1','b',today),send('admin-2','c',old)];
t.leads=[{owner_id:'admin-1'},{owner_id:'admin-2'}];t.tracking=[{owner_id:'admin-1'}];t.replies=[{owner_id:'admin-1'}];
const origin='https://office.mrgraphar.com',base=origin+'/api/admin/email-studio',env={DB:db};
const call=async(path,data,auth={role:'admin',userId:'admin-1'},o=origin)=>{const r=await handleEmailStudio(new Request(base+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json',Origin:o}:{},body:data?JSON.stringify(data):undefined}),env,auth);return{status:r.status,body:await r.json()};};
assert.equal((await call('/clear-data',{confirm:'DELETE'},{role:'employee',userId:'e'})).status,403,'Employees cannot clear data');
assert.equal((await call('/clear-data',{confirm:'DELETE'},undefined,'https://evil.example')).status,403,'Cross-origin clear refused');
assert.equal((await call('/clear-data',{confirm:'yes'})).status,400,'Needs DELETE confirmation');
assert.equal(t.leads.length,2,'Nothing deleted without confirmation');
const res=await call('/clear-data',{confirm:'DELETE'});assert.equal(res.status,200,JSON.stringify(res.body));
assert.deepEqual(t.leads.map(r=>r.owner_id),['admin-2'],'Only this owner\'s leads deleted');
assert.equal(t.tracking.length+t.replies.length,0);
assert.deepEqual(t.sends.map(r=>r.request_id),['b','c'],'Old sends deleted; today\'s row kept for the daily limit; other owner untouched');
assert.equal(t.sends[0].outcome_json,'{"cleared":true}','Today\'s row is blanked');
assert.equal(t.connections.length,1,'Mailbox connection kept');
assert.equal((await call('/history')).body.history.length,0,'History is empty after clearing');
console.log('Clear-data tests passed: admin/origin checks, DELETE confirmation, owner isolation, daily limit row kept, connections kept.');
