'use strict';
/* Lead list: import a CSV, open one lead at a time in Compose, send, move to the next.
   Everything is pre-filled from the lead row; only the one-line observation is written by hand. */
let leads=[],currentLead=null,leadVisuals=false,leadSaveTimer=null,firstGuessed=false;
window.currentLeadId='';

const LEAD_HEADERS={
  email:['email','e-mail','email address','mail','recipient'],
  brand:['company','brand','business','company name','brand name','client','store','publisher','organisation','organization'],
  first_name:['first name','firstname','first_name','contact name','contact','greeting name'],
  product:['product','product name','book','title'],
  category:['business type','category','type','industry','niche'],
  country:['country','location','region'],
  score:['score','lead score','grade','priority'],
  website:['website','site','url','domain','web'],
  phone:['phone','telephone','tel','phone number','mobile'],
  note:['note','notes','comment','comments'],
  observation:['observation','personal line','personalization','opportunity']
};
const GENERIC_MAILBOXES=new Set(['info','hello','hi','contact','office','support','sales','admin','press','pr','marketing','team','enquiries','enquiry','inquiries','submissions','authors','home','ciao','customerservice','customercare','care','trade','acquisitions','rightsandlicensing','rights','bonjour','mail','studio','shop','orders','order','help','service','general','media','news','editor','editorial','publicity','wholesale','accounts','billing','sydney','melbourne','brisbane','perth','london','dubai','toronto','strand','armadale','journal','orders','store','design','creative','hr','jobs','careers','noreply','no-reply','reception','ops','operations','logistics','shipping','returns','partners','partnerships','business','official','online','onlinestore','world']);

function parseCsv(text){
  const rows=[];let row=[],cell='',quoted=false;
  text=String(text).replace(/^﻿/,'');
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else quoted=false;}
      else cell+=c;
    }else if(c==='"')quoted=true;
    else if(c===','||c===';'&&!text.slice(0,200).includes(',')){row.push(cell);cell='';}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(cell||row.length){row.push(cell);rows.push(row);}
  return rows.filter(r=>r.some(v=>String(v).trim()));
}
function csvToLeads(text){
  const rows=parseCsv(text);
  if(rows.length<2)return {leads:[],mapped:[]};
  const headers=rows[0].map(h=>String(h).trim().toLowerCase());
  const index={};
  for(const [key,names]of Object.entries(LEAD_HEADERS)){const at=headers.findIndex(h=>names.includes(h));if(at>=0)index[key]=at;}
  if(index.email===undefined){const at=rows[1].findIndex(v=>/@/.test(v));if(at>=0)index.email=at;}
  const out=[];let noEmail=0;
  for(const row of rows.slice(1)){
    const lead={};for(const [key,at]of Object.entries(index))lead[key]=String(row[at]??'').trim();
    if(lead.email)out.push(lead);else noEmail++;
  }
  return {leads:out,mapped:Object.keys(index),noEmail};
}
function guessFirstName(email){
  const local=String(email||'').split('@')[0].toLowerCase();
  if(!/^[a-z]{3,12}$/.test(local)||GENERIC_MAILBOXES.has(local))return '';
  return local[0].toUpperCase()+local.slice(1);
}
function leadBrand(lead){
  if(lead.brand)return lead.brand;
  const domain=(lead.email.split('@')[1]||'').split('.')[0]||'';
  return domain?domain[0].toUpperCase()+domain.slice(1):'';
}
function todayCount(){
  const since=new Date();since.setUTCHours(0,0,0,0);
  return (typeof latestHistory!=='undefined'?latestHistory:[]).filter(row=>['accepted','pending','unknown'].includes(row.status)&&new Date(row.created_at)>=since).length;
}
function dailyLimit(){return (window.SelectedMailConnection||GmailConnection)?.daily_limit||20;}
const esc=value=>EmailStudio.escape(value);
const safeSite=value=>{const raw=String(value||'').trim();if(!raw)return '';try{const u=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw);return u.protocol==='https:'||u.protocol==='http:'?u.href:'';}catch{return '';}};

function mergeText(text){return String(text||'').replace(/\{\{(first_name|brand_name|product_name|category|sender_name|studio_name)\}\}/g,(_,key)=>key==='first_name'?(state.first_name||state.brand_name+' team'):String(state[key]||''));}
function applyLead(lead){
  const brand=leadBrand(lead);
  const guessed=lead.first_name?'':guessFirstName(lead.email);
  firstGuessed=Boolean(guessed);
  state={...state,recipient:lead.email,brand_name:brand,first_name:lead.first_name||guessed,product_name:lead.product||brand,category:lead.category||'',personalized_opportunity:lead.observation||'',no_visuals:!leadVisuals,sample_mode:false};
  if(String(state.footer_text||'').startsWith('DEMO ONLY'))state.footer_text=defaults.footer_text;
  state.subject=mergeText(window.leadSubjectBase||defaults.subject);
  state.demo=!state.no_visuals&&['before_image_url','after_image_url'].some(key=>bundledImages.includes(state[key]));
}
function reapplyLead(){if(currentLead)applyLead(currentLead);}
function openLead(lead){
  if(!lead)return;
  currentLead=lead;window.currentLeadId=lead.lead_id;
  applyLead(lead);dirty=true;active='client';draw();render();renderLeadBar();
  if(typeof showCrmView==='function')showCrmView('compose');
  setTimeout(()=>document.querySelector('#lead-focus textarea')?.focus(),60);
}
function exitLeadMode(){currentLead=null;window.currentLeadId='';state.no_visuals=false;draw();render();renderLeadBar();}
function pendingLeads(){return leads.filter(lead=>lead.status==='new');}
function nextLead(from=currentLead,step=1){
  const list=pendingLeads().filter(lead=>!from||lead.lead_id!==from.lead_id);
  if(!list.length)return null;
  if(!from)return list[0];
  const ordered=step>0?list:[...list].reverse();
  return ordered.find(lead=>step>0?lead.position>from.position:lead.position<from.position)||ordered[0];
}
function goNext(step=1){
  if(step>0&&todayCount()>=dailyLimit()){toast(`${todayCount()}/${dailyLimit()} sent today — the daily safety limit. Continue with the next lead tomorrow.`);return;}
  const next=nextLead(currentLead,step);
  if(next)openLead(next);else{toast('No more leads to send. Import more or check the Leads list.');exitLeadMode();showCrmView('leads');}
}
async function saveLead(lead,changes){
  const result=await officeMailAction('/leads/update',{lead_id:lead.lead_id,...changes});
  const at=leads.findIndex(item=>item.lead_id===lead.lead_id);if(at>=0)leads[at]=result.lead;
  if(currentLead?.lead_id===lead.lead_id)currentLead=result.lead;
  return result.lead;
}
function queueLeadSave(){
  if(!currentLead)return;clearTimeout(leadSaveTimer);
  const lead=currentLead,fields={observation:state.personalized_opportunity||'',first_name:state.first_name||'',product:state.product_name===leadBrand(lead)?lead.product:state.product_name};
  leadSaveTimer=setTimeout(()=>saveLead(lead,{fields}).catch(()=>{}),800);
}

/* The one section that changes per lead — shown at the top of Compose by app.js draw(). */
function leadFocusSection(){
  if(!currentLead)return null;
  const lead=currentLead,section=document.createElement('section');
  section.id='lead-focus';section.className='form-section lead-focus';
  const site=safeSite(lead.website);
  section.innerHTML=`<div class="lead-focus-head"><div><strong>${esc(state.brand_name)}</strong><small>${esc(lead.email)}${lead.country?' · '+esc(lead.country):''}${lead.category?' · '+esc(lead.category):''}</small></div>${lead.score?`<span class="lead-score score-${esc(lead.score.toLowerCase())}">${esc(lead.score)}</span>`:''}</div>${lead.note?`<p class="lead-note">${esc(lead.note)}</p>`:''}${site?`<a class="lead-site" href="${esc(site)}" target="_blank" rel="noopener noreferrer">Open their website ↗</a>`:''}`;
  const grid=document.createElement('div');grid.className='field-grid';
  const greet=field('first_name','Greeting name'),product=field('product_name','Product / book (optional)');
  if(firstGuessed)greet.append(Object.assign(document.createElement('small'),{className:'hint',textContent:'Guessed from the email address — check it.'}));
  if(!state.first_name)greet.append(Object.assign(document.createElement('small'),{className:'hint',textContent:`Blank → “Hi ${state.brand_name} team”.`}));
  grid.append(greet,product);
  const obs=field('personalized_opportunity','Your one line about this lead','textarea');
  obs.classList.add('lead-observation');
  const input=obs.querySelector('textarea');input.required=true;input.rows=3;
  input.placeholder='One specific, true thing you noticed — e.g. “Your new spring covers use small title text that gets lost at thumbnail size.”';
  obs.querySelector('.field-label').append(Object.assign(document.createElement('em'),{textContent:'Required'}));
  const visuals=document.createElement('label');visuals.className='lead-visuals';
  visuals.innerHTML='<input type="checkbox"> Include Before / After images';
  const box=visuals.querySelector('input');box.checked=leadVisuals;
  box.onchange=()=>{leadVisuals=box.checked;state.no_visuals=!leadVisuals;state.demo=leadVisuals&&['before_image_url','after_image_url'].some(key=>bundledImages.includes(state[key]));draw();render();};
  section.append(grid,obs,visuals);
  for(const el of section.querySelectorAll('input[name],textarea[name]'))el.addEventListener('input',queueLeadSave);
  return section;
}

function renderLeadBar(){
  let bar=$('lead-bar');
  if(!bar){bar=document.createElement('section');bar.id='lead-bar';bar.className='lead-bar';$('compose-panel').prepend(bar);}
  const intro=document.querySelector('#compose-panel .studio-intro');
  if(!currentLead){bar.hidden=true;if(intro)intro.hidden=false;return;}
  if(intro)intro.hidden=true;
  const pending=pendingLeads(),place=pending.findIndex(lead=>lead.lead_id===currentLead.lead_id);
  const sent=todayCount(),limit=dailyLimit();
  bar.hidden=false;
  bar.innerHTML=`<div class="lead-bar-info"><span class="eyebrow">LEAD ${place>=0?place+1:'–'} OF ${pending.length} TO SEND</span><strong>${esc(state.brand_name)}</strong></div><div class="lead-bar-today${sent>=limit?' full':''}" title="Daily safety limit">Today ${sent}/${limit}</div><div class="lead-bar-actions"><button type="button" data-lead="prev" aria-label="Previous lead">←</button><button type="button" data-lead="skip">Skip</button><button type="button" data-lead="next">Next →</button><button type="button" data-lead="list" class="quiet">All leads</button><button type="button" data-lead="exit" class="quiet" aria-label="Leave lead mode">×</button></div>`;
  bar.querySelector('[data-lead="prev"]').onclick=()=>goNext(-1);
  bar.querySelector('[data-lead="next"]').onclick=()=>goNext(1);
  bar.querySelector('[data-lead="list"]').onclick=()=>showCrmView('leads');
  bar.querySelector('[data-lead="exit"]').onclick=exitLeadMode;
  bar.querySelector('[data-lead="skip"]').onclick=async()=>{const lead=currentLead;try{await saveLead(lead,{status:'skipped'});renderLeads();goNext(1);}catch(error){toast(error.message);}};
}

function renderLeads(){
  const list=$('lead-list');if(!list)return;
  const filter=$('lead-filter').value,query=$('lead-search').value.trim().toLowerCase();
  const counts={new:0,sent:0,skipped:0,uncertain:0,replied:0};for(const lead of leads)counts[lead.status]=(counts[lead.status]||0)+1;
  const sent=todayCount(),limit=dailyLimit();
  $('lead-stats').innerHTML=`<div><span>To send</span><strong>${counts.new}</strong></div><div><span>Sent</span><strong>${counts.sent}</strong></div><div><span>Skipped</span><strong>${counts.skipped}</strong></div><div class="${sent>=limit?'full':''}"><span>Sent today</span><strong>${sent}/${limit}</strong></div>`;
  const shown=leads.filter(lead=>(filter==='all'||lead.status===filter)&&(!query||[lead.brand,lead.email,lead.country,lead.category,lead.note].join(' ').toLowerCase().includes(query)));
  list.replaceChildren();
  if(!leads.length){list.innerHTML='<li class="empty-state">No leads yet. Download your lead sheet as CSV and click <b>Import CSV</b>.</li>';return;}
  if(!shown.length){list.innerHTML='<li class="empty-state">No leads match this filter.</li>';return;}
  for(const lead of shown){
    const item=document.createElement('li');item.className='lead-item status-'+lead.status;
    const label={new:'To send',sent:'Sent',skipped:'Skipped',uncertain:'Check status',replied:'Replied'}[lead.status]||lead.status;
    item.innerHTML=`<button type="button" class="lead-open"><span class="lead-name"><strong>${esc(leadBrand(lead))}</strong><small>${esc(lead.email)}</small></span><span class="lead-meta">${esc(lead.country||'')}${lead.category?' · '+esc(lead.category):''}</span>${lead.score?`<span class="lead-score score-${esc(lead.score.toLowerCase())}">${esc(lead.score)}</span>`:'<span></span>'}<span class="lead-status">${esc(label)}</span></button><div class="lead-row-actions"></div>`;
    item.querySelector('.lead-open').onclick=()=>{if(lead.status!=='new'&&!confirm(`This lead is marked “${label}”. Open it in Compose anyway?`))return;openLead(lead);};
    const actions=item.querySelector('.lead-row-actions');
    const toggle=document.createElement('button');toggle.type='button';toggle.className='text-button';
    toggle.textContent=lead.status==='new'?'Skip':'Move to “To send”';
    toggle.onclick=async()=>{try{await saveLead(lead,{status:lead.status==='new'?'skipped':'new'});renderLeads();}catch(error){toast(error.message);}};
    const remove=document.createElement('button');remove.type='button';remove.className='text-button danger';remove.textContent='Delete';
    remove.onclick=async()=>{if(!confirm(`Delete ${lead.email} from the lead list?`))return;try{leads=(await officeMailAction('/leads/delete',{lead_id:lead.lead_id})).leads;if(currentLead?.lead_id===lead.lead_id)exitLeadMode();renderLeads();}catch(error){toast(error.message);}};
    actions.append(toggle,remove);list.append(item);
  }
}
async function loadLeads(){
  try{leads=(await officeMailAction('/leads')).leads||[];
    if(currentLead)currentLead=leads.find(lead=>lead.lead_id===currentLead.lead_id)||currentLead;
    renderLeads();renderLeadBar();
  }catch(error){if($('lead-result'))$('lead-result').textContent=error.message;}
}

function buildLeadsPanel(){
  const nav=document.querySelector('.crm-nav [data-crm-view="overview"]');
  const button=document.createElement('button');button.dataset.crmView='leads';
  button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .7 3.2 2.4 3.6 5.2"/></svg>Leads';
  nav.after(button);
  const panel=document.createElement('section');panel.id='leads-panel';panel.className='crm-panel';panel.hidden=true;
  panel.innerHTML=`<div class="crm-heading"><div><p class="eyebrow">LEAD LIST</p><h1>Leads</h1><p>Import your sheet once. Each lead opens in Compose already filled in — you only write one line about them.</p></div><div class="lead-heading-actions"><button id="lead-import" type="button">Import CSV</button><input type="file" id="lead-import-file" accept=".csv,text/csv" hidden><button id="lead-start" type="button" class="primary">Start next lead →</button></div></div>
  <div class="lead-stats" id="lead-stats"></div>
  <div class="history-toolbar tracker-toolbar"><label class="crm-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input id="lead-search" type="search" aria-label="Search leads" placeholder="Search company, email, country…"></label><select id="lead-filter" aria-label="Filter leads"><option value="new">To send</option><option value="all">All leads</option><option value="sent">Sent</option><option value="skipped">Skipped</option><option value="uncertain">Check status</option></select></div>
  <p id="lead-result" class="crm-sync-note" role="status" aria-live="polite"></p>
  <ol id="lead-list" class="lead-list"></ol>
  <details class="lead-help"><summary>How the import works</summary><p>Download your lead sheet as CSV (in the Sheet: download → CSV) and import it as it is. The first row must hold column names. Recognised columns: <b>Email</b> (required), Company, First name, Product, Business type, Country, Score, Website, Phone, Note. Leads already in the list (same email) are skipped, so you can import an updated sheet again.</p><p>If there is no first name, a name is guessed only from personal-looking addresses (kevin@…), never from info@ or hello@. Otherwise the email opens with “Hi Company team”.</p><button id="lead-clear" type="button" class="text-button danger">Delete all leads</button></details>`;
  $('compose-panel').before(panel);
  $('lead-import').onclick=()=>$('lead-import-file').click();
  $('lead-import-file').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';if(!file)return;
    if(file.size>2*1024*1024){toast('This CSV is too large. Maximum 2 MB.');return;}
    const {leads:rows,mapped,noEmail}=csvToLeads(await file.text());
    if(!rows.length){$('lead-result').textContent='No rows with an email address were found. Check that the first row has column names and one column is “Email”.';return;}
    $('lead-result').textContent='Importing '+rows.length+' rows…';
    try{
      const result=await officeMailAction('/leads/import',{leads:rows.slice(0,1000)});
      leads=result.leads;
      $('lead-result').textContent=`Imported ${result.added} new lead${result.added===1?'':'s'}. ${result.duplicates?result.duplicates+' already in the list. ':''}${result.invalid+noEmail?(result.invalid+noEmail)+' skipped (no valid email — phone-only leads). ':''}Columns used: ${mapped.join(', ')}.`;
      $('lead-filter').value='new';renderLeads();
    }catch(error){$('lead-result').textContent=error.message;}
  };
  $('lead-start').onclick=()=>{const next=nextLead(null);if(next)openLead(next);else toast('No leads to send. Import a CSV first.');};
  $('lead-search').oninput=renderLeads;$('lead-filter').onchange=renderLeads;
  $('lead-clear').onclick=async()=>{if(!confirm('Delete every lead in the list? Sent emails stay in the Outreach Tracker.'))return;try{leads=(await officeMailAction('/leads/delete',{all:true})).leads;exitLeadMode();renderLeads();}catch(error){toast(error.message);}};
}

/* After a confirmed send, “Done” becomes “Next lead →”. The server marks the lead as sent. */
function hookSendDialog(){
  const done=$('done-direct'),original=done.onclick;
  new MutationObserver(()=>{if(!done.hidden)done.textContent=currentLead&&$('direct-dialog').classList.contains('send-complete')?'Next lead →':'Done';}).observe(done,{attributes:true,attributeFilter:['hidden']});
  done.onclick=async event=>{
    const success=$('direct-dialog').classList.contains('send-complete');
    original?.call(done,event);
    if(!currentLead||!success)return;
    try{await refreshSendHistory?.();}catch{}
    await loadLeads();goNext(1);
  };
}

buildLeadsPanel();
if(!CRM_VIEWS.includes('leads'))CRM_VIEWS.splice(1,0,'leads');
for(const button of document.querySelectorAll('[data-crm-view="leads"]'))button.onclick=()=>{showCrmView('leads');loadLeads();};
hookSendDialog();
loadLeads();
