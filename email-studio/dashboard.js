'use strict';
/* Overview dashboard: who you emailed, who replied, what to do today.
   Reads the same sending history and lead list as the other views — nothing new is fetched. */
function leadForEmail(email){
  const address=String(email||'').toLowerCase().replace(/^.*<|>.*$/g,'').trim();
  return (typeof leads!=='undefined'?leads:[]).find(lead=>lead.email===address)||null;
}
function companyFor(row){const lead=leadForEmail(row.recipient);return lead?leadBrand(lead):'';}
function personFor(email){const raw=String(email||'');const name=raw.replace(/<.*$/,'').replace(/"/g,'').trim();return name&&!name.includes('@')?name:raw.replace(/^.*<|>.*$/g,'').split('@')[0];}
function initials(text){const words=String(text||'?').replace(/[^\p{L}\p{N} ]/gu,' ').trim().split(/\s+/);return ((words[0]||'?')[0]+(words[1]?.[0]||'')).toUpperCase();}
function stateClass(row){return 'state-'+historyState(row);}

function renderDashboard(){
  const history=typeof latestHistory!=='undefined'?latestHistory:[];
  const now=new Date(),hour=now.getHours(),first=String(state.sender_name||'').split(' ')[0];
  $('dash-greeting').textContent=`${hour<12?'Good morning':hour<17?'Good afternoon':'Good evening'}${first?', '+first:''}`;
  $('dash-date').textContent=now.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'}).toUpperCase();

  const delivered=history.filter(row=>['accepted','pending','unknown'].includes(row.status));
  const replied=delivered.filter(row=>Number(row.reply_count)>0);
  const rate=delivered.length?Math.round(replied.length/delivered.length*100):null;
  $('dash-reply-rate').textContent=rate===null?'–':rate+'%';
  $('dash-reply-rate-note').textContent=delivered.length?`${replied.length} of ${delivered.length} emails`:'Send your first email';
  const pending=typeof pendingLeads==='function'?pendingLeads().length:0;
  $('dash-leads-new').textContent=pending;

  /* Who you emailed */
  const recent=$('overview-recent');recent.replaceChildren();recent.classList.remove('empty-state');
  if(!history.length){recent.innerHTML='<p class="empty-state">No emails yet. Import leads or write your first email.</p>';}
  else{
    const table=document.createElement('div');table.className='dash-table';
    table.innerHTML='<div class="dash-row dash-row-head" aria-hidden="true"><span>Client</span><span>Subject</span><span>Sent</span><span>Status</span></div>';
    for(const row of history.slice(0,8)){
      const line=document.createElement('button');line.type='button';line.className='dash-row';
      const company=companyFor(row);
      line.innerHTML='<span class="dash-client"><b></b><span><strong></strong><small></small></span></span><span class="dash-subject"></span><span class="dash-date"></span><span><span class="status-pill"></span></span>';
      line.querySelector('b').textContent=initials(company||personFor(row.recipient));
      line.querySelector('strong').textContent=company||personFor(row.recipient);
      line.querySelector('small').textContent=row.recipient||'';
      line.querySelector('.dash-subject').textContent=row.subject||'No subject';
      line.querySelector('.dash-date').textContent=crmDate(row.created_at);
      const pill=line.querySelector('.status-pill');pill.textContent=statusLabel(row);pill.classList.add(stateClass(row));
      line.onclick=()=>{$('history-filter').value='all';$('history-search').value=row.recipient||'';showCrmView('tracker');renderHistory();const entry=historyRows.get(row.request_id);if(entry&&entry.detail.hidden)entry.summary.click();};
      table.append(line);
    }
    recent.append(table);
  }

  /* New replies */
  const box=$('dash-replies');box.replaceChildren();
  const latestReplies=[...replied].sort((a,b)=>new Date(b.last_reply_at||b.created_at)-new Date(a.last_reply_at||a.created_at)).slice(0,4);
  if(!latestReplies.length)box.innerHTML='<p class="empty-state">No replies yet. They appear here after you sync your mailbox.</p>';
  for(const row of latestReplies){
    const item=document.createElement('button');item.type='button';item.className='dash-reply';
    const company=companyFor(row),who=personFor(row.last_reply_from||row.recipient);
    item.innerHTML='<b></b><span><strong></strong><small></small><p></p></span><time></time>';
    item.querySelector('b').textContent=initials(company||who);
    item.querySelector('strong').textContent=company?`${who} · ${company}`:who;
    item.querySelector('small').textContent=row.subject||'';
    item.querySelector('p').textContent=(row.last_reply_text||'Open to read the reply').replace(/\s+/g,' ').slice(0,110);
    item.querySelector('time').textContent=crmDate(row.last_reply_at||row.created_at,true);
    item.onclick=()=>{showCrmView('conversations');setTimeout(()=>document.querySelector(`.conversation-card[data-request-id="${CSS.escape(row.request_id)}"]`)?.click(),80);};
    box.append(item);
  }

  /* Today */
  const sent=typeof todayCount==='function'?todayCount():0,limit=typeof dailyLimit==='function'?dailyLimit():20;
  const followups=history.filter(row=>historyState(row)==='followup').length;
  const today=$('dash-today');
  today.innerHTML=`<div class="today-meter"><div><span>Sent today</span><strong>${sent} / ${limit}</strong></div><div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="${limit}" aria-valuenow="${sent}" aria-label="Emails sent today"><i style="width:${Math.min(100,Math.round(sent/limit*100))}%"></i></div></div><ul class="today-list"><li><span><strong>${pending}</strong> lead${pending===1?'':'s'} ready to email</span><button type="button" data-today="leads">${pending?'Start':'Import'}</button></li><li><span><strong>${followups}</strong> follow-up${followups===1?'':'s'} due</span><button type="button" data-today="followups">Open</button></li><li><span><strong>${replied.filter(row=>historyState(row)!=='completed').length}</strong> repl${replied.length===1?'y':'ies'} to answer</span><button type="button" data-today="inbox">Inbox</button></li></ul>`;
  today.querySelector('[data-today="leads"]').onclick=startNextFromDashboard;
  today.querySelector('[data-today="followups"]').onclick=()=>{$('history-filter').value='followup';$('history-search').value='';showCrmView('tracker');renderHistory();};
  today.querySelector('[data-today="inbox"]').onclick=()=>showCrmView('conversations');
  $('dash-today-note').textContent=sent>=limit?'Daily limit reached — continue tomorrow':'Your daily sending limit keeps your domain safe';
}
function startNextFromDashboard(){
  const next=typeof nextLead==='function'?nextLead(null):null;
  if(next)openLead(next);else{showCrmView('leads');loadLeads?.();}
}
/* Show company names from the lead list in the tracker and inbox. */
function enrichNames(){
  for(const row of (typeof latestHistory!=='undefined'?latestHistory:[])){
    const company=companyFor(row);if(!company)continue;
    const entry=historyRows.get(row.request_id);
    const strong=entry?.summary.querySelector('.tracker-client strong');if(strong)strong.textContent=company;
    const initial=entry?.summary.querySelector('.tracker-client b');if(initial)initial.textContent=initials(company);
    const card=document.querySelector(`.conversation-card[data-request-id="${CSS.escape(row.request_id)}"]`);
    if(card&&!card.dataset.company){card.dataset.company=company;const name=card.querySelector('strong');name.textContent=`${name.textContent} · ${company}`;card.querySelector('b').textContent=initials(company);}
  }
}
const baseRenderHistory=renderHistory;
renderHistory=function(...args){const result=baseRenderHistory.apply(this,args);try{enrichNames();renderDashboard();}catch(error){console.error(error);}return result;};
const baseRenderLeads=renderLeads;
renderLeads=function(...args){const result=baseRenderLeads.apply(this,args);try{renderDashboard();enrichNames();}catch(error){console.error(error);}return result;};
for(const button of document.querySelectorAll('[data-dash-leads]'))button.onclick=startNextFromDashboard;
for(const button of document.querySelectorAll('[data-dash-leads-list]'))button.onclick=()=>{showCrmView('leads');loadLeads?.();};
renderDashboard();
/* Delete all data: leads, sending history, replies and saved services/prices. */
const clearButton=document.getElementById('clear-all-data');
if(clearButton)clearButton.onclick=async()=>{
  const typed=prompt('This permanently deletes every lead, the sending history, client replies and your saved services and prices in Email Studio. It cannot be undone.\n\nEmails already in your Gmail or Hostinger mailbox are not touched, and your connected mailboxes stay connected.\n\nType DELETE to continue.');
  if(typed===null)return;
  if(typed.trim()!=='DELETE'){toast('Nothing was deleted. Type DELETE exactly to confirm.');return;}
  clearButton.disabled=true;
  try{
    await officeMailAction('/clear-data',{confirm:'DELETE'});
    try{for(const key of Object.keys(localStorage))if(key.startsWith('mrg-email-studio'))localStorage.removeItem(key);}catch{}
    toast('All Email Studio data deleted.');setTimeout(()=>location.reload(),900);
  }catch(error){toast(error.message||'Could not delete the data. Nothing may have been removed — try again.');clearButton.disabled=false;}
};
