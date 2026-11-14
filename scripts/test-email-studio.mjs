import assert from 'node:assert/strict';
import {buildHostedEmail,handleEmailStudio,handleEmailCallback,sealEmailSecret,openEmailSecret} from '../src/email-studio.js';
import worker from '../src/worker.js';
import {readFileSync} from 'node:fs';

class MemoryDB {
  connections=new Map();states=new Map();sends=new Map();tracking=new Map();replies=new Map();
  prepare(sql){const db=this;return {values:[],bind(...values){this.values=values;return this;},
    async all(){const a=this.values;if(sql.includes('FROM email_studio_sends'))return {results:[...db.sends.values()].filter(row=>row.owner_id===a[0]).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,30)};if(sql.includes('FROM email_studio_tracking'))return {results:[...db.tracking.values()].filter(row=>row.owner_id===a[0])};throw Error('Unexpected list: '+sql);},
    async first(){const a=this.values;
      if(sql.includes('FROM email_studio_connections'))return db.connections.get(a[0])||null;
      if(sql.includes('FROM email_studio_oauth_states'))return db.states.get(a[0])||null;
      if(sql.includes('FROM users'))return {id:a[0]};
      if(sql.includes('COUNT(*) AS total'))return {total:[...db.sends.values()].filter(r=>r.owner_id===a[0]&&r.created_at>=a[1]&&['pending','accepted','unknown'].includes(r.status)).length};
      if(sql.includes('FROM email_studio_sends'))return db.sends.get(a[0]+':'+a[1])||null;
      if(sql.includes('FROM email_studio_replies'))return db.replies.get(a[0]+':'+a[1])||null;
      throw Error('Unexpected SELECT: '+sql);
    },
    async run(){const a=this.values;let changes=1;
      if(sql.startsWith('CREATE TABLE'))return {meta:{changes:0}};
      if(sql.startsWith('INSERT INTO email_studio_connections'))db.connections.set(a[0],{data_cipher:a[1]});
      else if(sql.startsWith('UPDATE email_studio_connections')){const row=db.connections.get(a[2]);if(!row||row.data_cipher!==a[3])changes=0;else db.connections.set(a[2],{data_cipher:a[0]});}
      else if(sql.startsWith('DELETE FROM email_studio_connections'))db.connections.delete(a[0]);
      else if(sql.startsWith('INSERT INTO email_studio_oauth_states'))db.states.set(a[0],{state_hash:a[0],owner_id:a[1],cookie_hash:a[2],verifier_cipher:a[3],expires_at:a[4]});
      else if(sql.startsWith('DELETE FROM email_studio_oauth_states WHERE state_hash')){const row=db.states.get(a[0]);if(!row||row.cookie_hash!==a[1])changes=0;else db.states.delete(a[0]);}
      else if(sql.startsWith('DELETE FROM email_studio_oauth_states')){for(const [key,row]of db.states)if(row.owner_id===a[0]||(a[1]&&row.expires_at<a[1]))db.states.delete(key);}
      else if(sql.startsWith('INSERT INTO email_studio_sends')){const key=a[0]+':'+a[1];if(db.sends.has(key))throw Error('Duplicate');db.sends.set(key,{owner_id:a[0],request_id:a[1],fingerprint:a[2],status:a[3],outcome_json:a[4],created_at:a[5]});}
      else if(sql.startsWith('UPDATE email_studio_sends'))Object.assign(db.sends.get(a[2]+':'+a[3]),{status:a[0],outcome_json:a[1]});
      else if(sql.startsWith('INSERT INTO email_studio_tracking'))db.tracking.set(a[0]+':'+a[1],{owner_id:a[0],request_id:a[1],stage:a[2],followup_at:a[3],updated_at:a[4]});
      else if(sql.startsWith('INSERT INTO email_studio_replies'))db.replies.set(a[0]+':'+a[1],{owner_id:a[0],request_id:a[1],parent_request_id:a[2],outcome_json:a[3],created_at:a[4]});
      else throw Error('Unexpected mutation: '+sql);
      return {meta:{changes}};
    }};
  }
}
const origin='https://office.mrgraphar.com',base=origin+'/api/admin/email-studio';
const admin={role:'admin',userId:'admin-1'},employee={role:'employee',userId:'employee-1'};
const db=new MemoryDB(),calls=[];
const env={DB:db,EMAIL_STUDIO_ENCRYPTION_KEY:'test-encryption-material-with-32-plus-characters',EMAIL_STUDIO_FETCH:async(url,options)=>{
  calls.push({url,options});
  if(url.endsWith('/token'))return Response.json({access_token:'test-access-secret',refresh_token:'test-refresh-secret',scope:'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly',expires_in:3600});
  if(url.includes('/userinfo'))return Response.json({email:'sender@example.com',email_verified:true});
  if(url.includes('/messages/send'))return Response.json({id:'gmail-accepted-id',threadId:'gmail-thread-id'});
  if(url.includes('/threads/gmail-thread-id'))return Response.json({id:'gmail-thread-id',messages:[
    {id:'gmail-accepted-id',payload:{headers:[{name:'From',value:'sender@example.com'},{name:'To',value:'recipient@example.com'},{name:'Subject',value:'Test বাংলা'}]},snippet:'Original'},
    {id:'gmail-reply-id',payload:{headers:[{name:'From',value:'Client <recipient@example.com>'},{name:'To',value:'sender@example.com'},{name:'Date',value:'Fri, 24 Oct 2026 12:00:00 +0600'}],mimeType:'text/plain',body:{data:Buffer.from('Yes, please send a sample.').toString('base64url')}},snippet:'Yes, please send a sample.'}
  ]});
  throw Error('Unexpected external endpoint');
}};
const request=(path,data,headers={})=>new Request(base+path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json',Origin:origin,...headers}:headers,body:data?JSON.stringify(data):undefined});
assert.equal((await handleEmailStudio(request('/status'),env,employee)).status,403);
assert.equal((await handleEmailStudio(request('/status'),env,null)).status,403);
assert.equal(db.connections.size,0);
assert.equal((await handleEmailStudio(request('/config',{}, {Origin:'https://untrusted.example'}),env,admin)).status,403);
const missing=await handleEmailStudio(request('/status'),{DB:new MemoryDB()},admin);
assert.equal((await missing.json()).gmail.storage_ready,false);
const secret=await sealEmailSecret({secret:'do-not-expose'},env,'admin-1');
assert(!secret.includes('do-not-expose'));
assert.equal((await openEmailSecret(secret,env,'admin-1')).secret,'do-not-expose');
await assert.rejects(()=>openEmailSecret(secret,env,'admin-2'));
const config={web:{client_id:'test-client.apps.googleusercontent.com',client_secret:'test-client-secret',redirect_uris:[base+'/oauth/callback']}};
assert.equal((await handleEmailStudio(request('/config',{installed:config.web}),env,admin)).status,400);
assert.equal((await handleEmailStudio(request('/config',config),env,admin)).status,200);
assert(!JSON.stringify([...db.connections.values()]).includes('test-client-secret'));
const started=await handleEmailStudio(request('/oauth/start',{}),env,admin);
assert.equal(started.status,200);
const binding=started.headers.get('Set-Cookie').split(';')[0];
assert.match(started.headers.get('Set-Cookie'),/SameSite=Lax/);
const authUrl=new URL((await started.json()).auth_url);
assert.equal(authUrl.origin,'https://accounts.google.com');
assert.equal(authUrl.searchParams.get('code_challenge_method'),'S256');
assert(authUrl.searchParams.get('scope').includes('gmail.readonly'));
const state=authUrl.searchParams.get('state'),callback=base+'/oauth/callback?state='+state+'&code=test-code';
assert.equal((await handleEmailCallback(new Request(callback,{headers:{Cookie:'wrong=value'}}),env)).status,400);
assert.equal(calls.length,0);
assert.equal((await handleEmailCallback(new Request(callback,{headers:{Cookie:binding}}),env)).status,200);
assert.equal((await handleEmailCallback(new Request(callback,{headers:{Cookie:binding}}),env)).status,400,'Callback is one-use');
let status=await(await handleEmailStudio(request('/status'),env,admin)).json();
assert.equal(status.gmail.connected,true);assert.equal(status.gmail.email,'sender@example.com');
assert.equal(status.gmail.replies_enabled,true);
assert(!JSON.stringify(status).includes('test-refresh-secret'));
const other=await(await handleEmailStudio(request('/status'),env,{role:'admin',userId:'other-admin'})).json();
assert.equal(other.gmail.connected,false);
const image='data:image/png;base64,'+Buffer.from([137,80,78,71,13,10,26,10,0]).toString('base64');
const payload={sender:'sender@example.com',recipient:'recipient@example.com',sender_name:'MR Graphar',subject:'Test বাংলা',html:'<p>Hello</p><img src="'+image+'">',text:'Hello',request_id:crypto.randomUUID()};
const mime=buildHostedEmail(payload,'sender@example.com').toString();
assert.match(mime,/multipart\/related/);assert.match(mime,/Content-ID:/);assert(!mime.includes('X-Unsent'));
assert.throws(()=>buildHostedEmail({...payload,sender:'other@example.com'},'sender@example.com'));
assert.throws(()=>buildHostedEmail({...payload,subject:'x\nBcc: attacker@example.com'},payload.sender));
assert.throws(()=>buildHostedEmail({...payload,html:'<script>alert(1)</script>'},payload.sender));
let sent=await handleEmailStudio(request('/send',payload),env,admin);assert.equal(sent.status,200);assert.equal((await sent.json()).status,'accepted');
const sendCalls=()=>calls.filter(c=>c.url.includes('/messages/send')).length;
assert.equal(sendCalls(),1);
const history=await(await handleEmailStudio(request('/history'),env,admin)).json();
assert.equal(history.history.length,1);assert.equal(history.history[0].recipient,payload.recipient);assert.equal(history.history[0].subject,payload.subject);assert.equal(history.history[0].message_id,'gmail-accepted-id');assert.equal(history.history[0].status,'accepted');
assert.equal(history.history[0].thread_id,'gmail-thread-id');
const thread=await(await handleEmailStudio(request('/thread?request_id='+payload.request_id),env,admin)).json();
assert.equal(thread.replies.length,1);assert.equal(thread.replies[0].text,'Yes, please send a sample.');
const tracked=await(await handleEmailStudio(request('/history?sync=1'),env,admin)).json();
assert.equal(tracked.tracking,true);assert.equal(tracked.history[0].reply_count,1);assert.match(tracked.history[0].last_reply_text,/send a sample/);
const trackingSaved=await(await handleEmailStudio(request('/tracking',{request_id:payload.request_id,stage:'completed',followup_at:'2026-10-30'}),env,admin)).json();assert.equal(trackingSaved.stage,'completed');
const trackedSaved=await(await handleEmailStudio(request('/history'),env,admin)).json();assert.equal(trackedSaved.history[0].stage,'completed');assert.equal(trackedSaved.history[0].followup_at,'2026-10-30');
const replyResult=await(await handleEmailStudio(request('/reply',{request_id:payload.request_id,send_request_id:crypto.randomUUID(),message:'Thank you for your reply.'}),env,admin)).json();assert.equal(replyResult.status,'accepted');
assert(!JSON.stringify(history).includes('test-access-secret'));
const privateHistory=await(await handleEmailStudio(request('/history'),env,{role:'admin',userId:'other-admin'})).json();assert.equal(privateHistory.history.length,0);
assert.equal((await handleEmailStudio(request('/history'),env,employee)).status,403);
const pendingId=crypto.randomUUID();
db.sends.set(admin.userId+':'+pendingId,{...db.sends.values().next().value,request_id:pendingId,status:'pending',outcome_json:JSON.stringify({details:{recipient:payload.recipient,subject:payload.subject,sender:payload.sender}})});
assert.equal((await handleEmailStudio(request('/send',{...payload,request_id:pendingId}),env,admin)).status,409,'Pending metadata must not be treated as a completed send');
assert.equal(sendCalls(),2);
assert((await(await handleEmailStudio(request('/history'),env,admin)).json()).history.some(row=>row.status==='pending'));
db.sends.delete(admin.userId+':'+pendingId);
const raw=JSON.parse(calls.find(c=>c.url.includes('/messages/send')).options.body).raw;
assert(Buffer.from(raw,'base64url').toString().includes('Content-Type: text/html'));
sent=await handleEmailStudio(request('/send',payload),env,admin);assert.equal(sent.status,200);assert.equal(sendCalls(),2,'Repeated request does not send twice');
assert.equal((await handleEmailStudio(request('/send',{...payload,subject:'changed'}),env,admin)).status,409);
env.EMAIL_STUDIO_DAILY_LIMIT=1;
assert.equal((await handleEmailStudio(request('/send',{...payload,request_id:crypto.randomUUID()}),env,admin)).status,429);
assert.equal((await handleEmailStudio(request('/disconnect',{}),env,admin)).status,200);
status=await(await handleEmailStudio(request('/status'),env,admin)).json();assert.equal(status.gmail.connected,false);
// All SMTP operations are mocked. Connecting must never submit a message.
const smtpCalls=[];env.EMAIL_STUDIO_DAILY_LIMIT=20;
env.EMAIL_STUDIO_SMTP=async options=>{smtpCalls.push(options);return options.verifyOnly?{verified:true}:{message_id:'smtp-test-id'};};
const hostAdmin={role:'admin',userId:'smtp-admin'};
const hostConfig={email:'hello@mrgraphar.com',password:'mailbox-test-password'};
assert.equal((await handleEmailStudio(request('/hostinger/connect',hostConfig),env,employee)).status,403);
assert.equal((await handleEmailStudio(request('/hostinger/connect',hostConfig,{Origin:'https://evil.test'}),env,hostAdmin)).status,403);
assert.equal((await handleEmailStudio(request('/hostinger/connect',{...hostConfig,email:'wrong@example.com'}),env,hostAdmin)).status,400);
const connectedHost=await handleEmailStudio(request('/hostinger/connect',hostConfig),env,hostAdmin);
assert.equal(connectedHost.status,200);
const publicHost=await connectedHost.json();assert.equal(publicHost.hostinger.email,hostConfig.email);assert.equal(publicHost.hostinger.connected,true);
assert(!JSON.stringify(publicHost).includes(hostConfig.password));assert(!JSON.stringify([...db.connections.values()]).includes(hostConfig.password));
assert.equal(smtpCalls.length,1);assert.equal(smtpCalls[0].verifyOnly,true);assert.equal(smtpCalls[0].raw,undefined);
assert.equal((await(await handleEmailStudio(request('/status'),env,admin)).json()).hostinger.connected,false);
assert.equal((await(await handleEmailStudio(request('/status'),env,hostAdmin)).json()).gmail.connected,false);
const smtpPayload={...payload,provider:'hostinger',sender:hostConfig.email,request_id:crypto.randomUUID()};
assert.equal((await handleEmailStudio(request('/send',{...smtpPayload,sender:'info@mrgraphar.com'}),env,hostAdmin)).status,400);
assert.equal((await handleEmailStudio(request('/send',smtpPayload),env,hostAdmin)).status,200);
assert.equal(smtpCalls.length,2);assert(Buffer.isBuffer(smtpCalls[1].raw));assert.equal(smtpCalls[1].recipient,payload.recipient);
assert.equal((await handleEmailStudio(request('/send',smtpPayload),env,hostAdmin)).status,200);assert.equal(smtpCalls.length,2);
const hostHistory=await(await handleEmailStudio(request('/history'),env,hostAdmin)).json();assert.equal(hostHistory.history[0].message_id,'smtp-test-id');
const imapCalls=[];
env.EMAIL_STUDIO_IMAP=async options=>{imapCalls.push(options);if(options.verifyOnly)return {verified:true};return Object.fromEntries(options.rows.map(row=>[row.request_id,{checked:true,replies:[{id:'imap-1',from:row.recipient,to:row.sender,date:new Date().toISOString(),text:'Thanks, I replied.',is_reply:true}]}]));};
let beforeEnable=await(await handleEmailStudio(request('/history?sync=1'),env,hostAdmin)).json();assert.match(beforeEnable.hostinger_error,/enable read-only reply sync/);assert.equal(imapCalls.length,0);
assert.equal((await handleEmailStudio(request('/hostinger/replies',{enabled:true}),env,employee)).status,403);
assert.equal((await handleEmailStudio(request('/hostinger/replies',{enabled:true},{Origin:'https://evil.test'}),env,hostAdmin)).status,403);
assert.equal((await handleEmailStudio(request('/hostinger/replies',{enabled:true}),env,{role:'admin',userId:'other-admin'})).status,409);
assert.equal((await handleEmailStudio(request('/hostinger/replies',{enabled:true}),env,hostAdmin)).status,200);assert.equal(imapCalls[0].verifyOnly,true);
const synced=await(await handleEmailStudio(request('/history?sync=1'),env,hostAdmin)).json();assert.equal(synced.history[0].reply_count,1);assert.equal(synced.history[0].provider,'hostinger');assert.equal(synced.tracking,true);assert(!JSON.stringify(synced).includes(hostConfig.password));
const hostThread=await(await handleEmailStudio(request('/thread?request_id='+smtpPayload.request_id),env,hostAdmin)).json();assert.equal(hostThread.messages[0].text,'Thanks, I replied.');
assert.equal((await handleEmailStudio(request('/thread?request_id='+smtpPayload.request_id),env,{role:'admin',userId:'other-admin'})).status,404);
env.EMAIL_STUDIO_IMAP=async()=>{throw Error(hostConfig.password);};
const syncFailure=await(await handleEmailStudio(request('/history?sync=1'),env,hostAdmin)).json();assert(syncFailure.history[0].tracking_error);assert(!JSON.stringify(syncFailure).includes(hostConfig.password));
assert.equal((await handleEmailStudio(request('/hostinger/replies',{enabled:false}),env,hostAdmin)).status,200);
assert.equal((await(await handleEmailStudio(request('/status'),env,hostAdmin)).json()).hostinger.replies_enabled,false);
console.log('Hostinger reply API passed: opt-in, no inbox access before opt-in, owner/CSRF isolation, history/thread matching, safe failures and disable. IMAP mocked.');
env.EMAIL_STUDIO_SMTP=async()=>{throw Error('PRIVATE PASSWORD: '+hostConfig.password);};
const hostFailure=await handleEmailStudio(request('/send',{...smtpPayload,request_id:crypto.randomUUID()}),env,hostAdmin);
const failureBody=await hostFailure.json();assert.equal(failureBody.status,'unknown');assert(!JSON.stringify(failureBody).includes(hostConfig.password));
assert.match(failureBody.error,/may not save a Webmail Sent copy/);
const connectFailure=await handleEmailStudio(request('/hostinger/connect',hostConfig),env,hostAdmin);assert.equal(connectFailure.status,502);assert(!(await connectFailure.text()).includes(hostConfig.password));
assert.equal((await handleEmailStudio(request('/hostinger/disconnect',{}),env,hostAdmin)).status,200);
assert.equal((await(await handleEmailStudio(request('/status'),env,hostAdmin)).json()).hostinger.connected,false);
assert.equal((await handleEmailStudio(request('/send',{...smtpPayload,request_id:crypto.randomUUID()}),env,hostAdmin)).status,409);
console.log('Hostinger tests passed: admin/CSRF/owner isolation, encrypted password, no-send connection check, sender restriction, MIME, idempotency, safe failure and disconnect. SMTP mocked.');
for(const path of ['/email-studio/','/email-studio/app.js','/%65mail-studio/app.js','/email-studio%2Fapp.js']){
 const denied=await worker.fetch(new Request(origin+path),{});assert.equal(denied.status,401,'Email assets require login: '+path);
}
const index=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.match(index,/data-view="emailstudio"/);assert.match(index,/id="emailStudioFrame"/);
assert(!readFileSync(new URL('../email-studio/gmail.js',import.meta.url),'utf8').includes('127.0.0.1'));
assert(!readFileSync(new URL('../email-studio/index.html',import.meta.url),'utf8').includes('Gmail App Password'));
console.log('Email Studio tests passed: admin/CSRF isolation, HTTPS setup, encryption/owner binding, Web OAuth PKCE and browser binding, one-use callbacks, MIME/inline images, sender match, dedupe, daily cap, disconnect and protected assets. All Google requests mocked.');
