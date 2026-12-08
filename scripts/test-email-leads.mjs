// Lead list API tests. Fake database, no network, no email sent.
import assert from 'node:assert/strict';
import {handleEmailStudio} from '../src/email-studio.js';

class LeadDB {
  leads=new Map();
  prepare(sql){const db=this;return {values:[],bind(...values){this.values=values;return this;},
    async all(){const a=this.values;
      if(sql.includes('FROM email_studio_leads'))return {results:[...db.leads.values()].filter(r=>r.owner_id===a[0]).sort((x,y)=>x.position-y.position)};
      throw Error('Unexpected list: '+sql);},
    async first(){const a=this.values;
      if(sql.includes('FROM email_studio_leads'))return [...db.leads.values()].find(r=>r.owner_id===a[0]&&r.lead_id===a[1])||null;
      throw Error('Unexpected SELECT: '+sql);},
    async run(){const a=this.values;
      if(sql.startsWith('CREATE TABLE'))return {meta:{changes:0}};
      if(sql.startsWith('INSERT INTO email_studio_leads'))db.leads.set(a[0]+':'+a[1],{owner_id:a[0],lead_id:a[1],email:a[2],position:a[3],status:a[4],request_id:a[5],data_json:a[6],updated_at:a[7]});
      else if(sql.startsWith('UPDATE email_studio_leads SET status = ?, data_json')){const r=db.leads.get(a[3]+':'+a[4]);Object.assign(r,{status:a[0],data_json:a[1],updated_at:a[2]});}
      else if(sql.startsWith('DELETE FROM email_studio_leads WHERE owner_id = ? AND lead_id')){db.leads.delete(a[0]+':'+a[1]);}
      else if(sql.startsWith('DELETE FROM email_studio_leads')){for(const [k,r]of db.leads)if(r.owner_id===a[0])db.leads.delete(k);}
      else throw Error('Unexpected mutation: '+sql);
      return {meta:{changes:1}};}
  };}
}
const origin='https://office.mrgraphar.com',base=origin+'/api/admin/email-studio';
const admin={role:'admin',userId:'admin-1'},other={role:'admin',userId:'admin-2'},employee={role:'employee',userId:'e-1'};
const db=new LeadDB(),env={DB:db};
const call=async(path,data,auth=admin,headers={})=>{
  const response=await handleEmailStudio(new Request(base+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json',Origin:origin,...headers}:{},body:data?JSON.stringify(data):undefined}),env,auth);
  return {status:response.status,body:await response.json()};
};

assert.equal((await call('/leads',null,employee)).status,403,'Employees cannot read leads');
assert.equal((await call('/leads/import',{leads:[{email:'a@b.co'}]},admin,{Origin:'https://evil.example'})).status,403,'Cross-origin import is refused');

const imported=await call('/leads/import',{leads:[
  {email:'Bernadette@HollandParkPress.co.uk',brand:'Holland Park Press',country:'UK',score:'A',note:'Named person'},
  {email:'info@claretpress.com',brand:'Claret Press',country:'UK'},
  {email:'bernadette@hollandparkpress.co.uk',brand:'Duplicate'},
  {email:'not-an-email',brand:'Bad'},
  {email:'kevin@press53.com',brand:'Press 53',extra:'<script>ignored</script>'}
]});
assert.equal(imported.status,200);
assert.deepEqual([imported.body.added,imported.body.duplicates,imported.body.invalid],[3,1,1]);
assert.equal(imported.body.leads[0].email,'bernadette@hollandparkpress.co.uk','Emails are lower-cased');
assert.equal(imported.body.leads[0].status,'new');
assert(!('extra' in imported.body.leads[2]),'Unknown columns are dropped');
assert.deepEqual(imported.body.leads.map(l=>l.position),[1,2,3]);

const again=await call('/leads/import',{leads:[{email:'info@claretpress.com'},{email:'hello@influxpress.com',brand:'Influx'}]});
assert.deepEqual([again.body.added,again.body.duplicates],[1,1],'Re-import adds only new emails');
assert.equal(again.body.leads.at(-1).position,4);

assert.equal((await call('/leads',null,other)).body.leads.length,0,'Leads are private to each administrator');

const lead=again.body.leads[0];
const updated=await call('/leads/update',{lead_id:lead.lead_id,status:'skipped',fields:{observation:'Small title text on the spring covers.',email:'changed@x.com'}});
assert.equal(updated.body.lead.status,'skipped');
assert.equal(updated.body.lead.observation,'Small title text on the spring covers.');
assert.equal(updated.body.lead.email,lead.email,'Email cannot be changed through update');
assert.equal((await call('/leads/update',{lead_id:lead.lead_id,status:'hacked'})).body.lead.status,'skipped','Unknown statuses are ignored');
assert.equal((await call('/leads/update',{lead_id:lead.lead_id},other)).status,404,'Another admin cannot update this lead');
assert.equal((await call('/leads/update',{lead_id:'x'})).status,400);

assert.equal((await call('/leads/import',{leads:Array.from({length:1001},(_,i)=>({email:i+'@x.co'}))})).status,400,'Import is capped at 1,000 rows');
assert.equal((await call('/leads/import',{leads:[]})).status,400);

const afterDelete=await call('/leads/delete',{lead_id:lead.lead_id});
assert.equal(afterDelete.body.leads.length,3);
assert.equal((await call('/leads/delete',{all:true})).body.leads.length,0);
console.log('Lead list tests passed: admin/CSRF/owner isolation, CSV row cleaning, dedupe on re-import, ordering, updates, caps and delete. Fake DB, no email sent.');
