// Admin-only hosted Email Studio. Provider secrets stay encrypted on the server.
const BASE = '/api/admin/email-studio';
const SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const REQUIRED_SCOPES = [SEND_SCOPE, READ_SCOPE];
const encoder = new TextEncoder();
const prepared = new WeakSet();
class MailError extends Error { constructor(status, message) { super(message); this.status = status; } }
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY', 'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'", ...extra } });
const hash = async value => Buffer.from(await crypto.subtle.digest('SHA-256', encoder.encode(value))).toString('hex');
const random = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(value);

export function emailStudioOrigin(env) {
  const value = String(env.EMAIL_STUDIO_ORIGIN || 'https://office.mrgraphar.com');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new MailError(503, 'Email Studio requires a configured HTTPS site origin.');
  return url.origin;
}
function material(env) {
  const value = String(env.EMAIL_STUDIO_ENCRYPTION_KEY || env.CREDENTIALS_ENCRYPTION_KEY || '');
  if (value.length < 32) throw new MailError(503, 'Server administrator must configure a stable EMAIL_STUDIO_ENCRYPTION_KEY of at least 32 random characters.');
  return value;
}
export async function sealEmailSecret(value, env, owner) {
  const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', encoder.encode(material(env))), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode('email-studio:'+owner) }, key, encoder.encode(JSON.stringify(value)));
  return Buffer.from(iv).toString('base64url')+'.'+Buffer.from(cipher).toString('base64url');
}
export async function openEmailSecret(cipher, env, owner) {
  try {
    const [iv, data] = cipher.split('.');
    const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', encoder.encode(material(env))), 'AES-GCM', false, ['decrypt']);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(iv,'base64url'), additionalData: encoder.encode('email-studio:'+owner) }, key, Buffer.from(data,'base64url'))));
  } catch { throw new MailError(503, 'Saved Gmail connection could not be decrypted. Check the server encryption key; do not replace it while connections exist.'); }
}
async function tables(env) {
  if (prepared.has(env)) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS email_studio_connections (owner_id VARCHAR(64) PRIMARY KEY, data_cipher LONGTEXT NOT NULL, updated_at VARCHAR(32) NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS email_studio_oauth_states (state_hash VARCHAR(64) PRIMARY KEY, owner_id VARCHAR(64) NOT NULL, cookie_hash VARCHAR(64) NOT NULL, verifier_cipher TEXT NOT NULL, expires_at VARCHAR(32) NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS email_studio_sends (owner_id VARCHAR(64) NOT NULL, request_id VARCHAR(80) NOT NULL, fingerprint VARCHAR(64) NOT NULL, status VARCHAR(20) NOT NULL, outcome_json TEXT, created_at VARCHAR(32) NOT NULL, PRIMARY KEY (owner_id, request_id))').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS email_studio_tracking (owner_id VARCHAR(64) NOT NULL, request_id VARCHAR(80) NOT NULL, stage VARCHAR(20) NOT NULL, followup_at VARCHAR(32), updated_at VARCHAR(32) NOT NULL, PRIMARY KEY (owner_id, request_id))').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS email_studio_leads (owner_id VARCHAR(64) NOT NULL, lead_id VARCHAR(40) NOT NULL, email VARCHAR(254) NOT NULL, position INT NOT NULL DEFAULT 0, status VARCHAR(16) NOT NULL, request_id VARCHAR(80), data_json TEXT NOT NULL, updated_at VARCHAR(32) NOT NULL, PRIMARY KEY (owner_id, lead_id))').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS email_studio_replies (owner_id VARCHAR(64) NOT NULL, request_id VARCHAR(80) NOT NULL, parent_request_id VARCHAR(80) NOT NULL, outcome_json TEXT, created_at VARCHAR(32) NOT NULL, PRIMARY KEY (owner_id, request_id))').run();
  prepared.add(env);
}
async function load(env, owner) {
  const row = await env.DB.prepare('SELECT data_cipher FROM email_studio_connections WHERE owner_id = ?').bind(owner).first();
  return { record: row ? await openEmailSecret(row.data_cipher, env, owner) : {}, cipher: row?.data_cipher || '' };
}
async function save(env, owner, record, expected = null) {
  const cipher = await sealEmailSecret(record, env, owner);
  if (expected !== null) {
    const result = await env.DB.prepare('UPDATE email_studio_connections SET data_cipher = ?, updated_at = ? WHERE owner_id = ? AND data_cipher = ?').bind(cipher,new Date().toISOString(),owner,expected).run();
    if (result.meta.changes !== 1) throw new MailError(409,'Gmail connection changed. Reopen Email Studio before continuing.');
  } else await env.DB.prepare('INSERT INTO email_studio_connections (owner_id, data_cipher, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data_cipher = VALUES(data_cipher), updated_at = VALUES(updated_at)').bind(owner,cipher,new Date().toISOString()).run();
  return cipher;
}
async function bodyJson(request, limit = 16 * 1024 * 1024) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') throw new MailError(415,'JSON input required.');
  if (Number(request.headers.get('Content-Length') || 0) > limit) throw new MailError(413,'Email is too large. Use smaller images.');
  const reader = request.body?.getReader(); if (!reader) throw new MailError(400,'Request body required.');
  const chunks=[];let length=0;
  while (true) { const {done,value}=await reader.read(); if(done)break; length+=value.length; if(length>limit){await reader.cancel();throw new MailError(413,'Email is too large. Use smaller images.');} chunks.push(value); }
  try { const data=JSON.parse(Buffer.concat(chunks).toString('utf8')); if(!data||Array.isArray(data)||typeof data!=='object')throw Error();return data; }
  catch { throw new MailError(400,'Invalid JSON input.'); }
}
async function google(env, url, { data, token, form = false } = {}) {
  const headers = {};
  if(token)headers.Authorization='Bearer '+token;
  if(data)headers['Content-Type']=form?'application/x-www-form-urlencoded':'application/json';
  let response;
  try { response = await (env.EMAIL_STUDIO_FETCH || fetch)(url, { method:data?'POST':'GET',headers,body:data?(form?new URLSearchParams(data).toString():JSON.stringify(data)):undefined, signal:AbortSignal.timeout(45000),redirect:'error' }); }
  catch { throw new MailError(502,'Google could not be reached. If sending, check Gmail Sent before retrying.'); }
  if(!response.ok)throw new MailError(response.status===401?401:502,'Google refused this request. Check your connection, Gmail API setup and account limits. If sending, check Gmail Sent before retrying.');
  try { return await response.json(); } catch { throw new MailError(502,'Google did not return a usable response. Check Gmail Sent before retrying.'); }
}
const bindingCookie = (value, age) => `mr_email_oauth=${value}; Path=${BASE}/oauth/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
function cookie(request,name) { const value=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));return value?.slice(name.length+1)||''; }
async function status(env,owner) {
  let storageReady=true,error='';try{material(env);}catch(e){storageReady=false;error=e.message;}
  const record=storageReady?(await load(env,owner)).record:{};
  const scopes=String(record.scopes||'').split(/\s+/).filter(Boolean);
  return { configured:Boolean(record.client_id),connected:Boolean(record.refresh_token&&record.email),replies_enabled:REQUIRED_SCOPES.every(scope=>scopes.includes(scope)),email:record.refresh_token?record.email:'',storage:'encrypted server storage',storage_ready:storageReady,error,daily_limit:Number(env.EMAIL_STUDIO_DAILY_LIMIT)||20 };
}

async function accessToken(env,owner,current) {
  const record=current.record;
  let token=record.access_token;
  if(!token||record.expires_at<Date.now()+60000){
    const refreshed=await google(env,'https://oauth2.googleapis.com/token',{form:true,data:{client_id:record.client_id,client_secret:record.client_secret,refresh_token:record.refresh_token,grant_type:'refresh_token'}});
    if(!refreshed.access_token)throw new MailError(401,'Gmail authorization expired. Reconnect Gmail.');
    token=refreshed.access_token;
    await save(env,owner,{...record,access_token:token,expires_at:Date.now()+Number(refreshed.expires_in||3600)*1000},current.cipher);
  }
  return token;
}

const headerValue=(message,name)=>message.payload?.headers?.find(item=>String(item.name).toLowerCase()===name.toLowerCase())?.value||'';
function plainBody(part) {
  if(!part)return '';
  if(part.mimeType==='text/plain'&&part.body?.data){try{return Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,12000);}catch{return '';}}
  for(const child of part.parts||[]){const text=plainBody(child);if(text)return text;}
  return '';
}
function conversation(thread, senderEmail) {
  return (Array.isArray(thread.messages)?thread.messages:[]).map(message=>({
    id:String(message.id||''),from:headerValue(message,'From'),to:headerValue(message,'To'),subject:headerValue(message,'Subject'),date:headerValue(message,'Date'),
    text:(plainBody(message.payload)||String(message.snippet||'')).trim(),is_reply:!headerValue(message,'From').toLowerCase().includes(String(senderEmail).toLowerCase())
  })).filter(message=>message.id);
}
const smtpOwner = owner => owner+':hostinger';
async function smtpStatus(env,owner) {
  let error='';try{material(env);}catch(e){error=e.message;}
  const {record}=error?{record:{}}:await load(env,smtpOwner(owner));
  return {connected:Boolean(record.email&&record.password),email:record.email||'',available:typeof env.EMAIL_STUDIO_SMTP==='function',replies_enabled:Boolean(record.replies_enabled),imap_available:typeof env.EMAIL_STUDIO_IMAP==='function',error,daily_limit:Number(env.EMAIL_STUDIO_DAILY_LIMIT)||20};
}

function historyItem(row,tracking={}){
  let outcome={};try{outcome=JSON.parse(row.outcome_json||'{}');}catch{}
  const provider=outcome.details?.provider||outcome.body?.provider||'gmail';
  return {request_id:row.request_id,status:row.status,created_at:row.created_at,recipient:outcome.details?.recipient||'',subject:outcome.details?.subject||'',sender:outcome.details?.sender||'',provider,message_id:outcome.body?.message_id||'',thread_id:provider==='hostinger'?'hostinger:'+row.request_id:outcome.body?.thread_id||'',error:outcome.body?.error||'',stage:tracking.stage||'contacted',followup_at:tracking.followup_at||''};
}
async function hostingerReplies(env,owner,rows){
  const {record}=await load(env,smtpOwner(owner));
  if(!record.replies_enabled||!record.email||!record.password||typeof env.EMAIL_STUDIO_IMAP!=='function')throw new MailError(409,'Open Connect Hostinger and enable read-only reply sync first.');
  const eligible=rows.filter(row=>row.provider==='hostinger'&&row.status==='accepted'&&validEmail(row.recipient)&&row.sender.toLowerCase()===record.email.toLowerCase());
  try{return await env.EMAIL_STUDIO_IMAP({email:record.email,password:record.password,rows:eligible});}
  catch{throw new MailError(502,'Hostinger reply sync failed. Check IMAP access on port 993, or try again. No mailbox messages were changed.');}
}

export function buildHostedEmail(input, expectedSender) {
  if(!validEmail(input.recipient)||!validEmail(input.sender)||input.sender.toLowerCase()!==expectedSender.toLowerCase())throw new MailError(400,'Use one valid recipient and the connected mailbox address as sender.');
  for(const key of ['subject','sender_name'])if(typeof input[key]!=='string'||!input[key].trim()||input[key].length>500||/[\r\n\0]/.test(input[key]))throw new MailError(400,'Subject and sender name are required and must be single lines.');
  if(typeof input.html!=='string'||!input.html.trim()||typeof input.text!=='string'||input.text.length>100000)throw new MailError(400,'HTML email and plain text are required.');
  if(/<(script|iframe|form|object|embed)\b/i.test(input.html)||/\bon[a-z]+\s*=/i.test(input.html)||/(?:src|href)=["'](?:file:|http:|assets\/)/i.test(input.html))throw new MailError(400,'Use safe HTTPS or embedded images and remove active/local content.');
  const attachments=[];
  const html=input.html.replace(/src="data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\r\n]+)"/g,(_,type,data)=>{
    const raw=Buffer.from(data.replace(/\s/g,''),'base64');
    const valid=type==='png'?raw.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):type==='jpeg'?raw.subarray(0,3).equals(Buffer.from([255,216,255])):raw.subarray(0,4).toString()==='RIFF'&&raw.subarray(8,12).toString()==='WEBP';
    if(!valid||raw.length>5*1024*1024)throw new MailError(400,'An uploaded image is invalid or exceeds 5 MB.');
    const id='image-'+attachments.length+'@mrgraphar';attachments.push({type,raw,id});return `src="cid:${id}"`;
  });
  if(/src=["']data:/i.test(html))throw new MailError(400,'Unsupported embedded image. Use PNG, JPEG or WebP.');
  const boundary='mr-'+crypto.randomUUID(),alternative=boundary+'-alt';
  const encoded=s=>{const words=[];let word='';for(const char of s){if(Buffer.byteLength(word+char)>42){words.push(word);word='';}word+=char;}if(word)words.push(word);return words.map(value=>'=?UTF-8?B?'+Buffer.from(value).toString('base64')+'?=').join('\r\n ');};
  const b64=value=>Buffer.from(value).toString('base64').match(/.{1,76}/g)?.join('\r\n')||'';
  const lines=[`From: ${encoded(input.sender_name)} <${input.sender}>`,`To: ${input.recipient}`,`Subject: ${encoded(input.subject)}`,`Date: ${new Date().toUTCString()}`,`Message-ID: <${crypto.randomUUID()}@mrgraphar.com>`,'MIME-Version: 1.0',`Content-Type: multipart/related; boundary="${boundary}"`,'',`--${boundary}`,`Content-Type: multipart/alternative; boundary="${alternative}"`,'',`--${alternative}`,'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',b64(input.text),`--${alternative}`,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',b64(html),`--${alternative}--`];
  for(const a of attachments)lines.push(`--${boundary}`,`Content-Type: image/${a.type}`,`Content-ID: <${a.id}>`,`Content-Disposition: inline; filename="image.${a.type}"`,'Content-Transfer-Encoding: base64','',b64(a.raw));
  lines.push(`--${boundary}--`,'');return Buffer.from(lines.join('\r\n'));
}

export async function handleEmailStudio(request,env,auth) {
  try {
    if(auth?.role!=='admin')return json({error:'Administrator access is required.'},403);
    const url=new URL(request.url),origin=emailStudioOrigin(env),owner=String(auth.userId);
    if(url.origin!==origin)throw new MailError(403,'Open Email Studio on the configured HTTPS Office website.');
    if(!['GET','HEAD'].includes(request.method)&&request.headers.get('Origin')!==origin)throw new MailError(403,'Same-origin Office request required.');
    await tables(env);
    if(url.pathname===BASE+'/status'&&request.method==='GET')return json({gmail:await status(env,owner),hostinger:await smtpStatus(env,owner)});
    if(url.pathname===BASE+'/history'&&request.method==='GET'){
      const rows=await env.DB.prepare('SELECT request_id, status, outcome_json, created_at FROM email_studio_sends WHERE owner_id = ? ORDER BY created_at DESC LIMIT 500').bind(owner).all();
      const trackingRows=await env.DB.prepare('SELECT request_id, stage, followup_at FROM email_studio_tracking WHERE owner_id = ?').bind(owner).all();
      const trackingById=new Map(trackingRows.results.map(row=>[row.request_id,row]));
      const history=rows.results.filter(row=>!String(row.outcome_json||'').startsWith('{"cleared":true')).map(row=>historyItem(row,trackingById.get(row.request_id)||{}));
      let tracking=false;
      let hostingerError='';
      if(url.searchParams.get('sync')==='1'){
        const current=await load(env,owner),record=current.record;
        if(record.refresh_token&&record.email&&String(record.scopes||'').split(/\s+/).includes(READ_SCOPE)){
          const token=await accessToken(env,owner,current);tracking=true;
          await Promise.all(history.slice(0,12).map(async row=>{
            if(row.provider==='hostinger'||!row.thread_id)return;
            try{
              const thread=await google(env,'https://gmail.googleapis.com/gmail/v1/users/me/threads/'+encodeURIComponent(row.thread_id)+'?format=full',{token});
              const replies=conversation(thread,record.email).filter(message=>message.is_reply);
              const latest=replies.at(-1);
              Object.assign(row,{reply_count:replies.length,last_reply_at:latest?.date||'',last_reply_from:latest?.from||'',last_reply_text:latest?.text||''});
            }catch{row.tracking_error=true;}
          }));
        }
        const hostRows=history.filter(row=>row.provider==='hostinger').slice(0,60);
        if(hostRows.length){
          try{
            const results=await hostingerReplies(env,owner,hostRows);tracking=true;
            for(const row of hostRows){
              const result=results[row.request_id];if(!result){row.tracking_error=true;continue;}
              const replies=result.replies||[],latest=replies.at(-1);
              Object.assign(row,{reply_count:replies.length,last_reply_at:latest?.date||'',last_reply_from:latest?.from||'',last_reply_text:latest?.text||'',tracking_error:!result.checked,partial:Boolean(result.partial)});
            }
          }catch(error){hostingerError=error.message;for(const row of hostRows)row.tracking_error=true;}
        }
      }
      return json({history,tracking,hostinger_error:hostingerError});
    }
    if(url.pathname===BASE+'/leads'&&request.method==='GET')return json({leads:await listLeads(env,owner)});
    if(url.pathname===BASE+'/thread'&&request.method==='GET'){
      const requestId=url.searchParams.get('request_id')||'';
      if(!/^[a-f0-9-]{36}$/i.test(requestId))throw new MailError(400,'Invalid history item.');
      const row=await env.DB.prepare('SELECT * FROM email_studio_sends WHERE owner_id = ? AND request_id = ?').bind(owner,requestId).first();
      if(!row)throw new MailError(404,'Email history item was not found.');
      let outcome={};try{outcome=JSON.parse(row.outcome_json||'{}');}catch{}
      if((outcome.details?.provider||outcome.body?.provider)==='hostinger'){
        const item=historyItem(row),result=(await hostingerReplies(env,owner,[item]))[item.request_id];
        if(!result)throw new MailError(409,'This email has no usable Message-ID or belongs to another connected mailbox.');
        return json({thread_id:item.thread_id,provider:'hostinger',messages:result.replies,replies:result.replies,partial:Boolean(result.partial)});
      }
      const threadId=outcome.body?.thread_id;
      if(!threadId)throw new MailError(409,'This older email does not have Gmail conversation tracking.');
      const current=await load(env,owner),record=current.record;
      if(!record.refresh_token||!record.email)throw new MailError(409,'Connect Gmail first.');
      if(!String(record.scopes||'').split(/\s+/).includes(READ_SCOPE))throw new MailError(409,'Reconnect Gmail once to enable reply history.');
      const token=await accessToken(env,owner,current);
      const thread=await google(env,'https://gmail.googleapis.com/gmail/v1/users/me/threads/'+encodeURIComponent(threadId)+'?format=full',{token});
      const messages=conversation(thread,record.email);
      return json({thread_id:threadId,messages,replies:messages.filter(message=>message.is_reply)});
    }
    if(request.method!=='POST')return json({error:'Method not allowed.'},405);
    const data=await bodyJson(request,url.pathname===BASE+'/send'?16*1024*1024:url.pathname===BASE+'/leads/import'?2*1024*1024:50000);
    if(url.pathname.startsWith(BASE+'/leads/'))return await leadAction(env,owner,url.pathname.slice((BASE+'/leads/').length),data);
    if(url.pathname===BASE+'/clear-data')return await clearData(env,owner,data);
    material(env);
    if(url.pathname===BASE+'/hostinger/connect') {
      if(!validEmail(data.email)||!data.email.toLowerCase().endsWith('@mrgraphar.com')||typeof data.password!=='string'||data.password.length<1||data.password.length>1000||/[\r\n\0]/.test(data.password))throw new MailError(400,'Enter a valid @mrgraphar.com mailbox and its mailbox password.');
      if(typeof env.EMAIL_STUDIO_SMTP!=='function')throw new MailError(503,'Hostinger SMTP is unavailable on this server. Use the Office Node deployment.');
      const key=smtpOwner(owner),current=await load(env,key);
      try {await env.EMAIL_STUDIO_SMTP({email:data.email.toLowerCase(),password:data.password,verifyOnly:true});}
      catch {throw new MailError(502,'Hostinger connection failed. Check the mailbox password and server outbound port 465. No email was sent.');}
      await save(env,key,{email:data.email.toLowerCase(),password:data.password,replies_enabled:current.record.email===data.email.toLowerCase()&&Boolean(current.record.replies_enabled),verified_at:new Date().toISOString()},current.cipher||null);
      return json({hostinger:await smtpStatus(env,owner)});
    }
    if(url.pathname===BASE+'/hostinger/replies'){
      if(typeof data.enabled!=='boolean')throw new MailError(400,'Choose enable or disable reply sync.');
      const key=smtpOwner(owner),current=await load(env,key);
      if(!current.record.email||!current.record.password)throw new MailError(409,'Connect Hostinger Email first.');
      if(data.enabled){
        if(typeof env.EMAIL_STUDIO_IMAP!=='function')throw new MailError(503,'IMAP is unavailable on this server.');
        try{await env.EMAIL_STUDIO_IMAP({email:current.record.email,password:current.record.password,verifyOnly:true});}
        catch{throw new MailError(502,'Hostinger IMAP login failed. Check mailbox credentials and outbound port 993.');}
      }
      await save(env,key,{...current.record,replies_enabled:data.enabled},current.cipher);
      return json({hostinger:await smtpStatus(env,owner)});
    }
    if(url.pathname===BASE+'/hostinger/disconnect') {
      await env.DB.prepare('DELETE FROM email_studio_connections WHERE owner_id = ?').bind(smtpOwner(owner)).run();
      return json({hostinger:await smtpStatus(env,owner)});
    }
    if(url.pathname===BASE+'/config') {
      const config=data.web;
      if(!config||typeof config.client_id!=='string'||!config.client_id.endsWith('.apps.googleusercontent.com')||typeof config.client_secret!=='string'||config.client_secret.length<8||config.client_secret.length>500)throw new MailError(400,'Import OAuth JSON for a Web application from Google Cloud, not Desktop OAuth JSON.');
      const redirect=origin+BASE+'/oauth/callback';
      if(!Array.isArray(config.redirect_uris)||!config.redirect_uris.includes(redirect))throw new MailError(400,'Add this exact authorized redirect URI in Google Cloud: '+redirect);
      const current=await load(env,owner);if(current.record.refresh_token)throw new MailError(409,'Disconnect Gmail before replacing its configuration.');
      await save(env,owner,{client_id:config.client_id,client_secret:config.client_secret});
      return json({gmail:await status(env,owner)});
    }
    if(url.pathname===BASE+'/oauth/start') {
      const {record}=await load(env,owner);if(!record.client_id)throw new MailError(409,'Import your Web application OAuth JSON first.');
      const state=random(),bind=random(),verifier=random()+random();
      await env.DB.prepare('DELETE FROM email_studio_oauth_states WHERE owner_id = ? OR expires_at < ?').bind(owner,new Date().toISOString()).run();
      await env.DB.prepare('INSERT INTO email_studio_oauth_states (state_hash, owner_id, cookie_hash, verifier_cipher, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await hash(state),owner,await hash(bind),await sealEmailSecret({verifier,config_cipher:(await load(env,owner)).cipher},env,owner),new Date(Date.now()+600000).toISOString()).run();
      const authUrl=new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.search=new URLSearchParams({client_id:record.client_id,redirect_uri:origin+BASE+'/oauth/callback',response_type:'code',scope:'openid email '+REQUIRED_SCOPES.join(' '),state,code_challenge:Buffer.from(await crypto.subtle.digest('SHA-256',encoder.encode(verifier))).toString('base64url'),code_challenge_method:'S256',access_type:'offline',prompt:'consent'}).toString();
      return json({auth_url:authUrl.href},200,{'Set-Cookie':bindingCookie(bind,600)});
    }
    if(url.pathname===BASE+'/disconnect') {
      await env.DB.prepare('DELETE FROM email_studio_connections WHERE owner_id = ?').bind(owner).run();
      await env.DB.prepare('DELETE FROM email_studio_oauth_states WHERE owner_id = ?').bind(owner).run();
      return json({gmail:await status(env,owner)});
    }
    if(url.pathname===BASE+'/tracking'){
      if(!/^[a-f0-9-]{36}$/i.test(data.request_id||''))throw new MailError(400,'Invalid outreach item.');
      const existing=await env.DB.prepare('SELECT * FROM email_studio_sends WHERE owner_id = ? AND request_id = ?').bind(owner,data.request_id).first();if(!existing)throw new MailError(404,'Outreach item was not found.');
      const stage=['contacted','interested','completed'].includes(data.stage)?data.stage:'contacted';
      const followup=typeof data.followup_at==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(data.followup_at)?data.followup_at:'';
      await env.DB.prepare('INSERT INTO email_studio_tracking (owner_id, request_id, stage, followup_at, updated_at) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE stage = VALUES(stage), followup_at = VALUES(followup_at), updated_at = VALUES(updated_at)').bind(owner,data.request_id,stage,followup,new Date().toISOString()).run();
      return json({saved:true,stage,followup_at:followup});
    }
    if(url.pathname===BASE+'/reply')return await sendReply(env,owner,data);
    if(url.pathname===BASE+'/send')return await send(request,env,owner,data);
    return json({error:'Not found.'},404);
  }catch(error){return json({error:error instanceof MailError?error.message:'Email Studio could not complete the request. If sending, check Gmail Sent before retrying.'},error instanceof MailError?error.status:500);}
}

async function sendReply(env,owner,data){
  if(!/^[a-f0-9-]{36}$/i.test(data.request_id||'')||!/^[a-f0-9-]{36}$/i.test(data.send_request_id||''))throw new MailError(400,'Invalid reply request.');
  const message=String(data.message||'').trim();if(!message||message.length>12000)throw new MailError(400,'Write a reply under 12,000 characters.');
  const previous=await env.DB.prepare('SELECT outcome_json FROM email_studio_replies WHERE owner_id = ? AND request_id = ?').bind(owner,data.send_request_id).first();if(previous)return json(JSON.parse(previous.outcome_json));
  const row=await env.DB.prepare('SELECT * FROM email_studio_sends WHERE owner_id = ? AND request_id = ?').bind(owner,data.request_id).first();if(!row)throw new MailError(404,'Original outreach was not found.');
  let outcome={};try{outcome=JSON.parse(row.outcome_json||'{}');}catch{}
  const threadId=outcome.body?.thread_id,recipient=outcome.details?.recipient,subject=outcome.details?.subject;if(!threadId||!validEmail(recipient))throw new MailError(409,'This email cannot be replied to from the tracker.');
  const current=await load(env,owner),record=current.record;if(!record.refresh_token||!record.email)throw new MailError(409,'Connect Gmail first.');
  const cleanSubject=String(subject||'').replace(/[\r\n\0]/g,' ').slice(0,400),replySubject=/^re:/i.test(cleanSubject)?cleanSubject:'Re: '+cleanSubject;
  const raw=Buffer.from(['From: '+record.email,'To: '+recipient,'Subject: '+replySubject,'Date: '+new Date().toUTCString(),'Message-ID: <'+crypto.randomUUID()+'@mrgraphar.com>','MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',Buffer.from(message).toString('base64').match(/.{1,76}/g)?.join('\r\n')||''].join('\r\n')).toString('base64url');
  const token=await accessToken(env,owner,current),accepted=await google(env,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{token,data:{raw,threadId}});if(!accepted.id)throw new MailError(502,'Gmail did not confirm the reply. Check Gmail Sent before retrying.');
  const result={status:'accepted',message_id:accepted.id,thread_id:accepted.threadId||threadId};
  await env.DB.prepare('INSERT INTO email_studio_replies (owner_id, request_id, parent_request_id, outcome_json, created_at) VALUES (?, ?, ?, ?, ?)').bind(owner,data.send_request_id,data.request_id,JSON.stringify(result),new Date().toISOString()).run();return json(result);
}

export async function handleEmailCallback(request,env) {
  try {
    const url=new URL(request.url),origin=emailStudioOrigin(env);if(url.origin!==origin)throw new MailError(403,'Wrong Office origin.');
    const state=url.searchParams.get('state')||'';if(!/^[A-Za-z0-9_-]{40,100}$/.test(state))throw new MailError(400,'Invalid sign-in state.');
    await tables(env);
    const row=await env.DB.prepare('SELECT * FROM email_studio_oauth_states WHERE state_hash = ?').bind(await hash(state)).first();
    if(!row||row.expires_at<new Date().toISOString()||row.cookie_hash!==await hash(cookie(request,'mr_email_oauth')))throw new MailError(400,'Sign-in expired or browser binding did not match. Start Connect Gmail again.');
    const owner=row.owner_id;
    const activeAdmin=await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'admin' AND active = 1").bind(owner).first();
    if(!activeAdmin)throw new MailError(403,'Office administrator is no longer active.');
    const consumed=await env.DB.prepare('DELETE FROM email_studio_oauth_states WHERE state_hash = ? AND cookie_hash = ?').bind(row.state_hash,row.cookie_hash).run();
    if(consumed.meta.changes!==1)throw new MailError(400,'Sign-in was already used.');
    if(url.searchParams.has('error'))throw new MailError(400,'Google permission was not granted.');
    const code=url.searchParams.get('code');if(!code||code.length>10000)throw new MailError(400,'Missing authorization code.');
    const pending=await openEmailSecret(row.verifier_cipher,env,owner),current=await load(env,owner);
    if(current.cipher!==pending.config_cipher)throw new MailError(409,'Gmail configuration changed during sign-in.');
    const tokens=await google(env,'https://oauth2.googleapis.com/token',{form:true,data:{code,client_id:current.record.client_id,client_secret:current.record.client_secret,redirect_uri:origin+BASE+'/oauth/callback',grant_type:'authorization_code',code_verifier:pending.verifier}});
    const granted=String(tokens.scope||'').split(' ');
    if(!tokens.access_token||!tokens.refresh_token||!REQUIRED_SCOPES.every(scope=>granted.includes(scope)))throw new MailError(400,'Offline access plus Gmail send and read permissions are required for sending history and replies. Reconnect Gmail.');
    const identity=await google(env,'https://openidconnect.googleapis.com/v1/userinfo',{token:tokens.access_token});
    if(identity.email_verified!==true||!validEmail(identity.email))throw new MailError(400,'Google did not provide a verified email identity.');
    await save(env,owner,{...current.record,email:identity.email,access_token:tokens.access_token,refresh_token:tokens.refresh_token,scopes:tokens.scope,expires_at:Date.now()+Number(tokens.expires_in||3600)*1000},current.cipher);
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Gmail connected</title><body><h1>Gmail connected</h1><p>Close this tab and return to Office Email Studio. No email has been sent.</p><a href="'+origin+'">Return to Office</a></body></html>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'",'Set-Cookie':bindingCookie('',0)}});
  }catch(error){return new Response('Gmail was not connected. '+(error instanceof MailError?error.message:'Return to Office and try Connect Gmail again.'),{status:error instanceof MailError?error.status:500,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Set-Cookie':bindingCookie('',0)}});}
}

async function send(request,env,owner,data) {
  if(!/^[a-f0-9-]{36}$/i.test(data.request_id||''))throw new MailError(400,'Invalid send request.');
  const provider=data.provider||'gmail';
  if(!['gmail','hostinger'].includes(provider))throw new MailError(400,'Choose Gmail or Hostinger.');
  const current=await load(env,provider==='hostinger'?smtpOwner(owner):owner),record=current.record;
  if(provider==='hostinger'&&(!record.password||!record.email||typeof env.EMAIL_STUDIO_SMTP!=='function'))throw new MailError(409,'Connect Hostinger Email first.');
  if(provider==='gmail'&&(!record.refresh_token||!record.email))throw new MailError(409,'Connect Gmail first.');
  const mime=buildHostedEmail(data,record.email);
  const fingerprint=await hash(JSON.stringify([...(provider==='hostinger'?['hostinger']:[]),data.sender,data.recipient,data.subject,data.html,data.text]));
  const previous=await env.DB.prepare('SELECT * FROM email_studio_sends WHERE owner_id = ? AND request_id = ?').bind(owner,data.request_id).first();
  if(previous){if(previous.fingerprint!==fingerprint)throw new MailError(409,'This send request changed. Review again.');if(previous.outcome_json){const outcome=JSON.parse(previous.outcome_json);if(outcome.body)return json(outcome.body,outcome.code);}throw new MailError(409,'Sending is already in progress or uncertain. Check Gmail Sent; do not retry.');}
  const since=new Date();since.setUTCHours(0,0,0,0);
  const total=await env.DB.prepare("SELECT COUNT(*) AS total FROM email_studio_sends WHERE owner_id = ? AND created_at >= ? AND status IN ('pending','accepted','unknown')").bind(owner,since.toISOString()).first();
  if(Number(total?.total||0)>=Number(env.EMAIL_STUDIO_DAILY_LIMIT||20))throw new MailError(429,'Daily safety limit reached. Ask the administrator before increasing it.');
  const details={recipient:data.recipient,subject:data.subject,sender:data.sender,provider};
  try{await env.DB.prepare('INSERT INTO email_studio_sends (owner_id, request_id, fingerprint, status, outcome_json, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(owner,data.request_id,fingerprint,'pending',JSON.stringify({details}),new Date().toISOString()).run();}
  catch{throw new MailError(409,'This email may already be processing. Check Gmail Sent before trying again.');}
  let result,code=200,sendStatus='accepted';
  try{
    if(provider==='hostinger') {
      const accepted=await env.EMAIL_STUDIO_SMTP({email:record.email,password:record.password,raw:mime,recipient:data.recipient});
      result={status:'accepted',provider,message_id:accepted.message_id,message:'Hostinger accepted the email for sending. Inbox delivery is not confirmed.'};
    } else {
    const token=await accessToken(env,owner,current);
    const accepted=await google(env,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{token,data:{raw:mime.toString('base64url')}});
    if(!accepted.id)throw new MailError(502,'Gmail did not confirm sending. Check Sent before retrying.');
    result={status:'accepted',message_id:accepted.id,thread_id:accepted.threadId||'',message:'Gmail accepted the email for sending. Inbox delivery is not confirmed.'};
    }
  }catch(error){code=error instanceof MailError?error.status:502;sendStatus='unknown';result={status:'unknown',error:provider==='hostinger'?'Hostinger sending status is unknown. Check Sending history and with the recipient before retrying; SMTP may not save a Webmail Sent copy.':error instanceof MailError?error.message:'Sending status is unknown. Check Gmail Sent before retrying.'};}
  await env.DB.prepare('UPDATE email_studio_sends SET status = ?, outcome_json = ? WHERE owner_id = ? AND request_id = ?').bind(sendStatus,JSON.stringify({code,body:result,details}),owner,data.request_id).run();
  if(LEAD_ID.test(data.lead_id||'')){
    try{await env.DB.prepare('UPDATE email_studio_leads SET status = ?, request_id = ?, updated_at = ? WHERE owner_id = ? AND lead_id = ?').bind(sendStatus==='accepted'?'sent':'uncertain',data.request_id,new Date().toISOString(),owner,data.lead_id).run();}catch{}
  }
  return json(result,code);
}

/* Lead list: imported rows that pre-fill Compose. Stored per administrator. */
const LEAD_ID=/^[a-f0-9-]{36}$/i;
const LEAD_FIELDS=['email','brand','first_name','product','category','country','score','website','phone','note','observation'];
const LEAD_STATUSES=['new','sent','skipped','replied','uncertain'];
function cleanLead(input={}){
  const lead={};
  for(const key of LEAD_FIELDS){
    const value=input[key];
    const text=typeof value==='string'||typeof value==='number'?String(value).replace(/[\0\r]/g,'').trim():'';
    lead[key]=text.slice(0,['note','observation'].includes(key)?2000:300);
  }
  lead.email=lead.email.toLowerCase();
  return lead;
}
function leadRow(row){
  let data={};try{data=JSON.parse(row.data_json||'{}');}catch{}
  return {...cleanLead(data),email:row.email,lead_id:row.lead_id,status:row.status,request_id:row.request_id||'',position:Number(row.position)||0,updated_at:row.updated_at};
}
async function listLeads(env,owner){
  const rows=await env.DB.prepare('SELECT lead_id, email, position, status, request_id, data_json, updated_at FROM email_studio_leads WHERE owner_id = ? ORDER BY position ASC LIMIT 2000').bind(owner).all();
  return rows.results.map(leadRow);
}
async function leadAction(env,owner,action,data){
  const now=new Date().toISOString();
  if(action==='import'){
    if(!Array.isArray(data.leads)||!data.leads.length)throw new MailError(400,'No leads found in this file.');
    if(data.leads.length>1000)throw new MailError(400,'Import up to 1,000 leads at a time.');
    const existing=await listLeads(env,owner);
    if(existing.length+data.leads.length>2000)throw new MailError(400,'The lead list is limited to 2,000 leads. Delete old leads first.');
    const seen=new Set(existing.map(lead=>lead.email));
    let position=existing.reduce((max,lead)=>Math.max(max,lead.position),0),added=0,duplicates=0,invalid=0;
    for(const input of data.leads){
      const lead=cleanLead(input);
      if(!validEmail(lead.email)){invalid++;continue;}
      if(seen.has(lead.email)){duplicates++;continue;}
      seen.add(lead.email);position++;added++;
      await env.DB.prepare('INSERT INTO email_studio_leads (owner_id, lead_id, email, position, status, request_id, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(owner,crypto.randomUUID(),lead.email,position,'new','',JSON.stringify(lead),now).run();
    }
    return json({added,duplicates,invalid,leads:await listLeads(env,owner)});
  }
  if(action==='update'){
    if(!LEAD_ID.test(data.lead_id||''))throw new MailError(400,'Invalid lead.');
    const row=await env.DB.prepare('SELECT lead_id, email, position, status, request_id, data_json, updated_at FROM email_studio_leads WHERE owner_id = ? AND lead_id = ?').bind(owner,data.lead_id).first();
    if(!row)throw new MailError(404,'Lead was not found.');
    const current=leadRow(row);
    const next=cleanLead({...current,...(data.fields&&typeof data.fields==='object'?data.fields:{}),email:current.email});
    const status=LEAD_STATUSES.includes(data.status)?data.status:current.status;
    await env.DB.prepare('UPDATE email_studio_leads SET status = ?, data_json = ?, updated_at = ? WHERE owner_id = ? AND lead_id = ?').bind(status,JSON.stringify(next),now,owner,data.lead_id).run();
    return json({lead:{...current,...next,status,updated_at:now}});
  }
  if(action==='delete'){
    if(data.all===true){await env.DB.prepare('DELETE FROM email_studio_leads WHERE owner_id = ?').bind(owner).run();return json({leads:[]});}
    if(!LEAD_ID.test(data.lead_id||''))throw new MailError(400,'Invalid lead.');
    await env.DB.prepare('DELETE FROM email_studio_leads WHERE owner_id = ? AND lead_id = ?').bind(owner,data.lead_id).run();
    return json({leads:await listLeads(env,owner)});
  }
  throw new MailError(404,'Not found.');
}

/* Deletes this owner's leads, sending history, tracking and stored replies.
   Today's sends keep a blank counting row so the daily safety limit still holds;
   mailbox connections are kept. Emails already in Gmail/Hostinger are not touched. */
async function clearData(env,owner,data){
  if(data.confirm!=='DELETE')throw new MailError(400,'Type DELETE to confirm.');
  const since=new Date();since.setUTCHours(0,0,0,0);
  await env.DB.prepare('DELETE FROM email_studio_leads WHERE owner_id = ?').bind(owner).run();
  await env.DB.prepare('DELETE FROM email_studio_replies WHERE owner_id = ?').bind(owner).run();
  await env.DB.prepare('DELETE FROM email_studio_tracking WHERE owner_id = ?').bind(owner).run();
  await env.DB.prepare('DELETE FROM email_studio_sends WHERE owner_id = ? AND created_at < ?').bind(owner,since.toISOString()).run();
  await env.DB.prepare('UPDATE email_studio_sends SET outcome_json = ? WHERE owner_id = ? AND created_at >= ?').bind('{"cleared":true}',owner,since.toISOString()).run();
  return json({cleared:true});
}
