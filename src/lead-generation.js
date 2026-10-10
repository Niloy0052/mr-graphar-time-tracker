// Isolated request storage. No attendance tables or outbound services are touched.
export function validateLeadRequest(input) {
  const keyword = typeof input.keyword === 'string' ? input.keyword.trim() : '';
  const brief = typeof input.brief === 'string' ? input.brief.trim() : '';
  const target = Number(input.target);
  const start_step = Number(input.start_step ?? 1);
  const source = typeof input.source === 'string' ? input.source.trim() : '';
  if (!keyword || keyword.length > 160) throw Error('Enter a keyword of 1–160 characters.');
  if (!['US', 'DE'].includes(input.country)) throw Error('Choose US or DE.');
  if (!Number.isInteger(target) || target < 1 || target > 200) throw Error('Target must be 1–200.');
  if (brief.length > 2000) throw Error('Brief must be at most 2000 characters.');
  if (!Number.isInteger(start_step) || start_step < 1 || start_step > 4) throw Error('Choose a starting step from 1–4. Sending is not enabled.');
  if (source.length > 4000 || (start_step > 1 && !source)) throw Error('Add your existing lead / Sheet / product links for this step (maximum 4000 characters).');
  return { keyword, brief, country: input.country, target, start_step, source, status: 'Saved', mode: 'draft-only', progress: 0, stage: 'Waiting', events: [] };
}
const response = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export async function handleLeadRequests(request, env, auth) {
  if (auth?.role !== 'admin') return response({error:'Administrator access required'},403);
  const path = new URL(request.url).pathname;
  if (['/api/admin/lead-requests/archive-history','/api/admin/lead-requests/restore-history'].includes(path)) return handleHistory(request,env,path.endsWith('/archive-history'));
  if (path !== '/api/admin/lead-requests') return handleLeadAction(request,env,auth);
  if (!['GET','POST'].includes(request.method)) return response({error:'Method not allowed'},405);
  let entry;
  if (request.method === 'POST') {
    const text = await request.text();
    if (text.length > 12000) return response({error:'Request too large'},413);
    try { entry = validateLeadRequest(JSON.parse(text)); }
    catch (error) { return response({error:error.message},400); }
  }
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS lead_generation_requests (id VARCHAR(36) PRIMARY KEY, created_at VARCHAR(32) NOT NULL, data_json TEXT NOT NULL)').run();
  if (entry) {
    entry.id = crypto.randomUUID(); entry.created_at = new Date().toISOString();
    await env.DB.prepare('INSERT INTO lead_generation_requests (id, created_at, data_json) VALUES (?, ?, ?)').bind(entry.id,entry.created_at,JSON.stringify(entry)).run();
    return response({request:entry},201);
  }
  const rows = await env.DB.prepare('SELECT data_json FROM lead_generation_requests ORDER BY created_at DESC').all();
  const requests=rows.results.map(row=>JSON.parse(row.data_json));
  return response({requests:requests.filter(row=>!row.archived).slice(0,100),archivedCount:requests.filter(row=>row.archived).length,workerConnected:false,sender:'niloysaha216@gmail.com'});
}

// A reversible history clear. Results, images, Sheets and attendance are untouched.
async function handleHistory(request,env,archive){
  if(request.method!=='POST')return response({error:'Method not allowed'},405);
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS lead_generation_requests (id VARCHAR(36) PRIMARY KEY, created_at VARCHAR(32) NOT NULL, data_json TEXT NOT NULL)').run();
  const rows=await env.DB.prepare('SELECT id, data_json FROM lead_generation_requests ORDER BY created_at DESC').all();
  const targets=rows.results.map(row=>({row,job:JSON.parse(row.data_json)})).filter(({job})=>Boolean(job.archived)!==archive);
  if(archive&&targets.some(({job})=>job.status==='Processing'&&Date.parse(job.lease_until)>Date.now()))return response({error:'An active request is processing. Finish it before clearing history.'},409);
  let changed=0;
  for(const {row,job} of targets){
    job.archived=archive;job.archived_at=archive?new Date().toISOString():null;
    const saved=await env.DB.prepare('UPDATE lead_generation_requests SET data_json = ? WHERE id = ? AND data_json = ?').bind(JSON.stringify(job),job.id||row.id,row.data_json).run();
    changed+=saved.meta.changes;
  }
  return response({changed,archived:archive});
}

const safeText=(value,max=2000)=>typeof value==='string'?value.trim().slice(0,max):'';
const safeUrl=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};
export function validateLead(input){
  const company=safeText(input.company,160),email=safeText(input.email,254).toLowerCase(),linkedin=safeUrl(input.linkedin);
  if(!company)throw Error('Company is required');
  if(linkedin&&!/(^|\.)linkedin\.com$/.test(new URL(linkedin).hostname))throw Error('Use a LinkedIn profile URL');
  if(email&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))throw Error('Invalid email');
  if(!email&&!linkedin)throw Error('Email or LinkedIn required');
  const website=safeUrl(input.website),source=safeUrl(input.contact_source),amazon=safeUrl(input.amazon_url);
  if(!website||!source)throw Error('Website and contact evidence required');
  return {company,email,linkedin,website,contact_source:source,amazon_url:amazon,product:safeText(input.product,200),review:safeText(input.review),design_brief:safeText(input.design_brief),email_subject:safeText(input.email_subject,200),email_body:safeText(input.email_body,8000),qualification:amazon&&input.qualified===true?'Qualified':'Needs verification',sheet_status:safeText(input.sheet_status,80)||'Not synced',sheet_url:safeUrl(input.sheet_url),delivery_status:'Draft',sender:'niloysaha216@gmail.com'};
}
async function readActionBody(request){const text=await request.text();if(text.length>20000)throw Error('Input too large');return JSON.parse(text);}
function addEvent(job,message){job.updated_at=new Date().toISOString();job.events=[...(job.events||[]),{time:job.updated_at,message}].slice(-30);}
async function handleLeadAction(request,env,auth){
  try{
    const path=new URL(request.url).pathname;
    const match=path.match(/^\/api\/admin\/lead-requests\/([a-f0-9-]{36})\/(run|claim|progress|results|finish|image)(?:\/([a-f0-9-]{36}))?$/);
    if(!match)return response({error:'Not found'},404);
    const [,id,action,resultId]=match;
    const row=await env.DB.prepare('SELECT data_json FROM lead_generation_requests WHERE id = ?').bind(id).first();if(!row)return response({error:'Request not found'},404);
    const job=JSON.parse(row.data_json);
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS lead_generation_results (id VARCHAR(36) PRIMARY KEY, request_id VARCHAR(36) NOT NULL, company_key VARCHAR(200) NOT NULL UNIQUE, data_json TEXT NOT NULL)').run();
    if(action==='results'&&request.method==='GET'){
      const rows=await env.DB.prepare('SELECT data_json FROM lead_generation_results WHERE request_id = ?').bind(id).all();return response({results:rows.results.map(row=>JSON.parse(row.data_json)),request:job});
    }
    if(action==='image'&&resultId){
      const result=await env.DB.prepare('SELECT data_json FROM lead_generation_results WHERE id = ? AND request_id = ?').bind(resultId,id).first();if(!result)return response({error:'Lead not found'},404);
      const lead=JSON.parse(result.data_json),key=`outreach/${resultId}.png`;
      if(request.method==='GET'){
        const file=lead.image_key?await env.WORK_CAPTURES.get(key):null;if(!file)return response({error:'Image not found'},404);
        return new Response(file.body,{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
      }
      if(request.method==='POST'){
        const buffer=await request.arrayBuffer(),bytes=new Uint8Array(buffer);
        if(bytes.length>5000000||bytes.length<8||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return response({error:'Upload a PNG up to 5 MB'},400);
        await env.WORK_CAPTURES.put(key,buffer);lead.image_key=key;lead.image_url=`/api/admin/lead-requests/${id}/image/${resultId}`;
        await env.DB.prepare('UPDATE lead_generation_results SET data_json = ? WHERE id = ?').bind(JSON.stringify(lead),resultId).run();return response({result:lead});
      }
      return response({error:'Method not allowed'},405);
    }
    if(request.method!=='POST')return response({error:'Method not allowed'},405);
    const input=await readActionBody(request);
    if(job.archived)return response({error:'This request is archived. Restore history before processing it.'},409);
    if(action==='run'){
      if(['Queued','Processing','Complete','Partial'].includes(job.status))return response({request:job});
      job.status='Queued';job.stage='Waiting for local agent';job.progress=0;addEvent(job,'Run requested. Waiting for local Codex processing.');
    }else if(action==='claim'){
      if(job.status==='Processing'&&Date.parse(job.lease_until)>Date.now())return response({error:'Request already processing'},409);
      if(!['Queued','Processing'].includes(job.status))return response({error:'Queue this request first'},409);
      job.status='Processing';job.lease=crypto.randomUUID();job.lease_until=new Date(Date.now()+45*60000).toISOString();job.stage=['Finding leads','Verifying contacts','Preparing design','Preparing email draft'][(job.start_step||1)-1];addEvent(job,'Local agent started processing at step '+(job.start_step||1)+'.');
    }else{
      if(job.status!=='Processing'||input.lease!==job.lease||Date.parse(job.lease_until)<Date.now())return response({error:'Active processing lease required'},409);
      if(action==='results'){
        const lead=validateLead(input);lead.id=crypto.randomUUID();lead.request_id=id;
        const key=(new URL(lead.website).hostname.replace(/^www\./,'')+'|'+lead.company.toLowerCase()).slice(0,200);
        const old=await env.DB.prepare('SELECT id FROM lead_generation_results WHERE company_key = ?').bind(key).first();if(old)return response({error:'Company already exists'},409);
        await env.DB.prepare('INSERT INTO lead_generation_results (id, request_id, company_key, data_json) VALUES (?, ?, ?, ?)').bind(lead.id,id,key,JSON.stringify(lead)).run();return response({result:lead},201);
      }
      if(action==='progress'){
        const progress=Number(input.progress);if(!Number.isInteger(progress)||progress<0||progress>99)return response({error:'Progress must be 0–99'},400);
        job.progress=progress;job.stage=safeText(input.stage,160)||job.stage;job.lease_until=new Date(Date.now()+45*60000).toISOString();addEvent(job,safeText(input.message,500)||job.stage);
      }else if(action==='finish'){
        if(!['Complete','Partial','Failed'].includes(input.status))return response({error:'Invalid final status'},400);
        if(input.status==='Complete'){
          const results=await env.DB.prepare('SELECT data_json FROM lead_generation_results WHERE request_id = ?').bind(id).all();
          if(results.results.filter(r=>JSON.parse(r.data_json).qualification==='Qualified').length<job.target)return response({error:'Target qualified lead count not reached. Use Partial.'},400);
        }
        job.status=input.status;job.stage=safeText(input.message,500)||input.status;job.progress=input.status==='Complete'?100:job.progress;job.lease=null;job.lease_until=null;addEvent(job,job.stage);
      }
    }
    const saved=await env.DB.prepare('UPDATE lead_generation_requests SET data_json = ? WHERE id = ? AND data_json = ?').bind(JSON.stringify(job),id,row.data_json).run();
    if(saved.meta.changes!==1)return response({error:'Request changed. Refresh and retry.'},409);return response({request:job});
  }catch(error){return response({error:error.message?.includes('Duplicate')?'Company already exists':error.message||'Unable to save'},400);}
}
