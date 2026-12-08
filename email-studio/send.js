'use strict';
let sending=false,preparing=false,reviewedMessage=null,lastRequest='',historyRefreshing=false,latestHistory=[];
const historyRows=new Map(),replyDrafts=new Map();
let selectedConversation='',conversationLoad=0;
const sendDialog=$('direct-dialog');
const outreachDrawer=$('outreach-drawer');let drawerEntry=null;
function closeOutreach(){
  if(drawerEntry){drawerEntry.detail.hidden=true;drawerEntry.item.append(drawerEntry.detail);drawerEntry.summary.setAttribute('aria-expanded','false');drawerEntry.item.classList.remove('expanded');drawerEntry=null;}
}
$('close-outreach').onclick=()=>outreachDrawer.close();
outreachDrawer.addEventListener('close',closeOutreach);
function sendStatus(text,kind='info'){
  $('send-result').textContent=text;$('send-result').dataset.kind=kind;
  $('delivery-status').textContent=text;$('delivery-status').dataset.kind=kind;
}
function historyState(row,now=Date.now()){
  if(row.stage==='completed')return'completed';
  if(Number(row.reply_count)>0)return'replied';
  if(row.followup_at&&new Date(row.followup_at+'T00:00:00').getTime()<=now)return'followup';
  if(row.status==='accepted'&&(row.reply_count==null||row.tracking_error||!row.thread_id))return'sent';
  if(row.status==='accepted'&&now-new Date(row.created_at).getTime()>=3*86400000)return'followup';
  return row.status==='accepted'?'waiting':row.status;
}
function crmDate(value,includeTime=false){
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'Date unavailable':date.toLocaleString(undefined,{month:'short',day:'numeric',...(includeTime?{hour:'numeric',minute:'2-digit'}:{year:'numeric'})});
}
function currentOutreach(row){return latestHistory.find(item=>item.request_id===row.request_id)||row;}
function statusLabel(row){
  return {replied:'Replied',followup:'Follow-up due',waiting:'Awaiting reply',completed:'Completed',sent:'Sync needed',pending:'Unconfirmed'}[historyState(row)]||'Unknown';
}
function threadMessage(message){
  const card=document.createElement('article');card.className='thread-message '+(message.is_reply?'incoming':'outgoing');
  const top=document.createElement('div'),author=document.createElement('strong'),date=document.createElement('small'),body=document.createElement('p');
  top.className='thread-message-meta';author.textContent=message.is_reply?(message.from||'Client'):'You';date.textContent=crmDate(message.date,true);date.title=message.date||'';
  body.textContent=message.text||'No readable message content.';top.append(author,date);card.append(top,body);return card;
}
async function loadHistoryConversation(entry){
  const {detail}=entry,row=currentOutreach(entry.row);
  if(detail.dataset.loaded||detail.dataset.loading)return;
  detail.dataset.loading='true';detail.textContent='Loading conversation…';
  try{
    if(!row.thread_id)throw Error('Conversation tracking is unavailable for this older email. Check the sender mailbox.');
    const thread=await officeMailAction('/thread?request_id='+encodeURIComponent(row.request_id));detail.replaceChildren();
    const timeline=document.createElement('div');timeline.className='conversation-timeline';
    for(const message of thread.messages||[])timeline.append(threadMessage(message));
    if(!timeline.children.length)timeline.textContent='No readable messages in this thread.';
    detail.append(timeline,conversationActions(row));detail.dataset.loaded='true';
  }catch(error){detail.textContent=error.message||'Could not load conversation. Close and open it to retry.';}
  finally{delete detail.dataset.loading;}
}
function renderHistory(){
  const list=$('send-history-list'),query=$('history-search').value.trim().toLowerCase(),filter=$('history-filter').value;
  for(const button of document.querySelectorAll('[data-tracker-filter]')){const active=button.dataset.trackerFilter===filter;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
  for(const count of document.querySelectorAll('[data-filter-count]'))count.textContent=count.dataset.filterCount==='all'?latestHistory.length:latestHistory.filter(row=>historyState(row)===count.dataset.filterCount).length;
  const rows=latestHistory.filter(row=>(filter==='all'||historyState(row)===filter)&&(!query||[row.recipient,row.subject,row.sender].some(value=>String(value||'').toLowerCase().includes(query))));
  const visible=[];
  for(const row of rows){
    let entry=historyRows.get(row.request_id);
    if(!entry){
      const item=document.createElement('li'),summary=document.createElement('button'),detail=document.createElement('div');
      item.className='history-item';summary.type='button';summary.className='history-summary';summary.dataset.requestId=row.request_id;
      summary.innerHTML='<span class="tracker-client"><b></b><span><strong></strong><small></small></span></span><span class="tracker-subject"></span><span class="tracker-date"></span><span class="history-state"></span><span class="tracker-open" aria-hidden="true">›</span>';
      detail.className='history-conversation';detail.hidden=true;detail.id='outreach-thread-'+row.request_id;summary.setAttribute('aria-controls',detail.id);summary.setAttribute('aria-expanded','false');
      entry={item,summary,detail,row};historyRows.set(row.request_id,entry);
      summary.onclick=async()=>{closeOutreach();drawerEntry=entry;detail.hidden=false;summary.setAttribute('aria-expanded','true');item.classList.add('expanded');$('outreach-drawer-title').textContent=currentOutreach(entry.row).subject||'Email conversation';$('outreach-drawer-body').replaceChildren(detail);outreachDrawer.showModal();await loadHistoryConversation(entry);};
      item.append(summary,detail);
    }
    const updateReadOnlyThread=row.provider==='hostinger'&&entry.row.last_reply_at!==row.last_reply_at;
    entry.row=row;if(updateReadOnlyThread){delete entry.detail.dataset.loaded;if(!entry.detail.hidden)loadHistoryConversation(entry);}const {summary}=entry;
    const recipient=row.recipient||'Recipient not recorded',clientName=recipient.split('@')[0];
    summary.querySelector('.tracker-client b').textContent=(clientName.trim()[0]||'?').toUpperCase();summary.querySelector('.tracker-client strong').textContent=clientName;summary.querySelector('.tracker-client small').textContent=recipient;summary.querySelector('.tracker-client small').title=recipient;
    summary.querySelector('.tracker-subject').textContent=row.subject||'No subject';summary.querySelector('.tracker-subject').title=row.subject||'No subject';summary.querySelector('.tracker-date').textContent=crmDate(row.created_at);summary.querySelector('.tracker-date').title=crmDate(row.created_at,true);
    const kind=historyState(row),badge=summary.querySelector('.history-state');badge.textContent=statusLabel(row);badge.className='history-state '+kind;badge.title=kind==='sent'?'The mail server accepted this email. Its latest reply status has not been checked.':kind==='pending'?'Sending was not confirmed. Investigate before retrying.':statusLabel(row);
    visible.push(entry.item);
  }
  // Keep the exact DOM nodes while polling so a focused editor and its caret survive.
  if(visible.length!==list.children.length||visible.some((item,index)=>list.children[index]!==item))list.replaceChildren(...visible);
  if(!rows.length){const empty=document.createElement('li');empty.className='empty-state';empty.textContent=latestHistory.length?'No matching outreach. Try another search or filter.':'No outreach yet. Compose your first email to get started.';list.replaceChildren(empty);}
  const count=$('history-count');if(count)count.textContent=rows.length+' of '+latestHistory.length+' emails';
}
function conversationActions(row){
  const actions=document.createElement('div');actions.className='conversation-actions';
  const label=document.createElement('label');label.className='reply-label';label.textContent='Reply to '+row.recipient;
  const reply=document.createElement('textarea');reply.placeholder='Write a thoughtful reply…';reply.maxLength=12000;reply.rows=3;reply.value=replyDrafts.get(row.request_id)||'';reply.setAttribute('aria-label','Reply to '+row.recipient);reply.dataset.draftRequest=row.request_id;
  reply.oninput=()=>replyDrafts.set(row.request_id,reply.value);reply.onfocus=()=>{const draft=replyDrafts.get(row.request_id);if(draft!=null&&draft!==reply.value)reply.value=draft;};label.append(reply);
  const send=document.createElement('button');send.type='button';send.className='primary';send.textContent='Send reply';
  const followLabel=document.createElement('label');followLabel.className='followup-field';followLabel.textContent='Follow-up date';
  const follow=document.createElement('input');follow.type='date';follow.value=row.followup_at||'';follow.setAttribute('aria-label','Follow-up date');followLabel.append(follow);
  const complete=document.createElement('button');complete.type='button';complete.className='complete-conversation';complete.textContent=row.stage==='completed'?'Reopen outreach':'Mark completed';
  const status=document.createElement('small');status.className='reply-status';status.setAttribute('role','status');
  let replyRequest='',replyAttempt='';
  send.onclick=async()=>{
    if(send.disabled)return;if(!reply.value.trim()){status.textContent='Write a message before sending.';reply.focus();return;}
    const message=reply.value;if(replyAttempt!==message){replyRequest=crypto.randomUUID();replyAttempt=message;}
    send.disabled=true;reply.disabled=true;send.textContent='Sending…';status.textContent='Sending your reply…';
    try{
      const result=await officeMailAction('/reply',{request_id:row.request_id,send_request_id:replyRequest,message});
      if(result.status!=='accepted')throw Error('Sending was not confirmed. Check Gmail Sent before retrying.');
      reply.value='';replyDrafts.delete(row.request_id);replyRequest='';replyAttempt='';status.textContent='Reply sent through Gmail.';
      for(const editor of document.querySelectorAll('.conversation-actions textarea'))if(editor.dataset.draftRequest===row.request_id)editor.value='';
      const entry=historyRows.get(row.request_id);if(entry)delete entry.detail.dataset.loaded;
      const sentMessage={is_reply:false,date:new Date().toISOString(),text:message};
      const timelines=[];
      if(entry)timelines.push(entry.detail.querySelector('.conversation-timeline'));
      if(selectedConversation===row.request_id)timelines.push($('conversation-view').querySelector('.conversation-timeline'));
      for(const timeline of timelines.filter(Boolean)){timeline.append(threadMessage(sentMessage));timeline.scrollTop=timeline.scrollHeight;}
      await refreshSendHistory();
    }catch(error){status.textContent=(error.message||'Could not confirm sending.')+' Your draft is still here.';}
    finally{send.disabled=false;reply.disabled=false;send.textContent='Send reply';}
  };
  follow.onchange=async()=>{if(follow.disabled)return;const current=currentOutreach(row),previous=current.followup_at||'';follow.disabled=true;try{await officeMailAction('/tracking',{request_id:row.request_id,stage:current.stage||'contacted',followup_at:follow.value});current.followup_at=follow.value;row.followup_at=follow.value;status.textContent=follow.value?'Follow-up date saved.':'Follow-up removed.';renderCrmSummary();renderHistory();}catch(error){follow.value=previous;status.textContent=error.message;}finally{follow.disabled=false;}};
  complete.onclick=async()=>{if(complete.disabled)return;const current=currentOutreach(row),stage=current.stage==='completed'?'contacted':'completed';complete.disabled=true;try{await officeMailAction('/tracking',{request_id:row.request_id,stage,followup_at:current.followup_at||''});current.stage=stage;row.stage=stage;complete.textContent=stage==='completed'?'Reopen outreach':'Mark completed';status.textContent=stage==='completed'?'Outreach marked completed.':'Outreach reopened.';renderCrmSummary();renderHistory();}catch(error){status.textContent=error.message;}finally{complete.disabled=false;}};
  const controls=document.createElement('div');controls.className='conversation-controls';controls.append(send,followLabel,complete);const draftFollow=document.createElement('button');draftFollow.type='button';draftFollow.className='text-button draft-followup';draftFollow.textContent='Draft a follow-up';draftFollow.onclick=()=>{const lead=(typeof leads!=='undefined'?leads:[]).find(item=>item.email===String(row.recipient||'').toLowerCase());const brand=lead?(lead.brand||''):'';const name=lead?.first_name||(brand?brand+' team':'there');reply.value=`Hi ${name},\n\nJust following up on my note from ${crmDate(row.created_at)}${brand?' about a design idea for '+brand:''}. If it would be useful, I am happy to send the free sample. If the timing is not right, no reply is needed.\n\nThanks,\n${state.sender_name}`;replyDrafts.set(row.request_id,reply.value);reply.focus();};actions.append(label,...(row.reply_count?[]:[draftFollow]),controls,status);
  if(row.provider==='hostinger'){
    label.hidden=true;send.hidden=true;
    const link=document.createElement('a');link.href='https://mail.hostinger.com';link.target='_blank';link.rel='noopener noreferrer';link.textContent='Reply in Hostinger Webmail ↗';actions.append(link);
    status.textContent='Hostinger replies are read-only here. Original sent bodies are not stored; send further replies in Webmail.';
  }
  return actions;
}
async function openConversation(row,selectedCard){
  selectedConversation=row.request_id;const load=++conversationLoad;
  for(const card of document.querySelectorAll('.conversation-card')){const active=card.dataset.requestId===selectedConversation;card.classList.toggle('selected',active);card.setAttribute('aria-pressed',String(active));}
  const shell=document.querySelector('.conversation-shell');if(shell)shell.classList.add('has-selection');
  const view=$('conversation-view');view.replaceChildren();const loading=document.createElement('div');loading.className='conversation-placeholder';loading.textContent='Loading conversation…';view.append(loading);
  try{
    const thread=await officeMailAction('/thread?request_id='+encodeURIComponent(row.request_id));if(load!==conversationLoad)return;view.replaceChildren();
    const header=document.createElement('div');header.className='conversation-view-head';const title=document.createElement('div'),status=document.createElement('span');const h2=document.createElement('h2'),meta=document.createElement('p');h2.textContent=row.subject||'No subject';meta.textContent=row.recipient+' · '+(thread.messages?.length||0)+' messages';title.append(h2,meta);status.textContent=statusLabel(currentOutreach(row));
    const back=document.createElement('button');back.type='button';back.className='conversation-back';back.textContent='← All replies';back.onclick=()=>{if(shell)shell.classList.remove('has-selection');};header.append(back,title,status);view.append(header);
    const timeline=document.createElement('div');timeline.className='conversation-timeline';for(const message of thread.messages||[])timeline.append(threadMessage(message));
    if(!timeline.children.length)timeline.textContent='No readable messages in this thread.';view.append(timeline,conversationActions(currentOutreach(row)));
  }catch(error){if(load!==conversationLoad)return;view.replaceChildren();const failure=document.createElement('div');failure.className='conversation-placeholder';const message=document.createElement('p');message.textContent=error.message||'Could not load this conversation.';const retry=document.createElement('button');retry.textContent='Try again';retry.onclick=()=>openConversation(currentOutreach(row),selectedCard);const back=document.createElement('button');back.textContent='Back to replies';back.onclick=()=>{if(shell)shell.classList.remove('has-selection');};failure.append(message,retry,back);view.append(failure);}
}
function renderCrmSummary(){
  const accepted=latestHistory.filter(row=>row.status==='accepted'),replied=accepted.filter(row=>Number(row.reply_count)>0),followup=accepted.filter(row=>historyState(row)==='followup'),waiting=accepted.filter(row=>historyState(row)==='waiting');
  $('history-sent-count').textContent=accepted.length;$('history-replied-count').textContent=replied.length;$('history-waiting-count').textContent=waiting.length;$('history-followup-count').textContent=followup.length;
  const historyButton=$('history-send');historyButton.textContent=replied.length?'Tracker · '+replied.length+' repl'+(replied.length===1?'y':'ies'):'View tracker';historyButton.classList.toggle('has-replies',Boolean(replied.length));$('tracker-nav-badge').textContent=replied.length;$('tracker-nav-badge').hidden=!replied.length;
  const recent=$('overview-recent');recent.replaceChildren();recent.classList.toggle('empty-state',!latestHistory.length);for(const row of latestHistory.slice(0,5)){const line=document.createElement('button');line.className='activity-row';line.innerHTML='<span></span><strong></strong><small></small>';line.querySelector('span').textContent=Number(row.reply_count)>0?'↩':'✉';line.querySelector('strong').textContent=row.recipient||'Unknown recipient';line.querySelector('strong').title=row.subject||'No subject';line.querySelector('small').textContent=statusLabel(row)+' · '+crmDate(row.created_at);line.onclick=()=>{$('history-filter').value='all';$('history-search').value='';showCrmView('tracker');renderHistory();const entry=historyRows.get(row.request_id);if(entry&&entry.detail.hidden)entry.summary.click();};recent.append(line);}if(!latestHistory.length)recent.textContent='No outreach activity yet.';
  const conversations=$('conversation-list');conversations.replaceChildren();$('conversation-count').textContent=replied.length;for(const row of replied.sort((a,b)=>new Date(b.last_reply_at||b.created_at)-new Date(a.last_reply_at||a.created_at))){const card=document.createElement('button');card.type='button';card.className='conversation-card';card.dataset.requestId=row.request_id;card.classList.toggle('selected',row.request_id===selectedConversation);card.setAttribute('aria-pressed',String(row.request_id===selectedConversation));card.innerHTML='<b></b><div><strong></strong><small></small><p></p><time></time></div>';const sender=row.last_reply_from||row.recipient,name=sender.replace(/<.*$/,'').trim()||row.recipient;card.querySelector('b').textContent=(name[0]||'?').toUpperCase();card.querySelector('strong').textContent=name;card.querySelector('strong').title=sender;card.querySelector('small').textContent=row.subject||'No subject';card.querySelector('p').textContent=(row.last_reply_text||'Open to read the conversation').replace(/\s+/g,' ').slice(0,120);card.querySelector('time').textContent=crmDate(row.last_reply_at||row.created_at,true);card.onclick=()=>openConversation(row,card);conversations.append(card);}if(!replied.length){const empty=document.createElement('p');empty.className='empty-state';empty.textContent='Replies will appear here after syncing your connected mailbox. Your sent emails are in Outreach Tracker.';conversations.append(empty);}
  filterConversations();
}
function filterConversations(){
  const query=($('conversation-search')?.value||'').trim().toLowerCase();let matches=0,total=0;
  for(const card of document.querySelectorAll('.conversation-card')){total++;card.hidden=Boolean(query&&!card.textContent.toLowerCase().includes(query));if(!card.hidden)matches++;}
  const empty=$('conversation-search-empty');if(empty)empty.hidden=!query||!total||Boolean(matches);
}
async function refreshSendHistory(){
  if(historyRefreshing)return;historyRefreshing=true;
  for(const id of ['refresh-history','conversation-sync']){$(id).disabled=true;$(id).textContent='Syncing…';}
  $('history-result').textContent='Syncing email replies…';$('history-result').dataset.kind='loading';
  try{
    const result=await officeMailAction('/history?sync=1');latestHistory=result.history||[];renderCrmSummary();renderHistory();
    const unchecked=latestHistory.filter(row=>historyState(row)==='sent').length;
    $('history-result').textContent=(latestHistory.length?(result.tracking?'Synced just now'+(unchecked?' · Reply status not checked for '+unchecked+' email'+(unchecked===1?'':'s'):''):'History loaded · enable reply sync for your sender mailbox.'):'No emails sent from this studio yet.')+(result.hostinger_error?' · '+result.hostinger_error:'');$('history-result').dataset.kind=result.hostinger_error?'error':'success';
  }catch(error){$('history-result').textContent=error.message||'Could not sync. Your current view and drafts are unchanged.';$('history-result').dataset.kind='error';}
  finally{historyRefreshing=false;for(const id of ['refresh-history','conversation-sync']){$(id).disabled=false;$(id).textContent='Sync replies';}const result=$('conversation-result');if(result){result.textContent=$('history-result').textContent;result.dataset.kind=$('history-result').dataset.kind;}}
}
$('history-send').onclick=()=>{showCrmView('tracker');refreshSendHistory();};
$('refresh-history').onclick=refreshSendHistory;
$('conversation-sync').onclick=refreshSendHistory;
$('history-search').oninput=renderHistory;$('history-filter').onchange=renderHistory;
for(const button of document.querySelectorAll('[data-tracker-filter]'))button.onclick=()=>{$('history-filter').value=button.dataset.trackerFilter;renderHistory();};
if($('conversation-search'))$('conversation-search').oninput=filterConversations;
setTimeout(()=>refreshSendHistory(),1200);
setInterval(()=>{if(!document.hidden)refreshSendHistory();},120000);
$('direct-send').onclick=async()=>{
  if(preparing||sending)return;
  preparing=true;reviewedMessage=null;sendDialog.classList.remove('send-complete');$('direct-title').textContent='Send this email';$('send-confirm-note').textContent='By confirming, this email and its images will be sent through the selected connected mailbox.';$('send-confirm-note').hidden=false;$('done-direct').hidden=true;$('confirm-direct').hidden=true;
  $('send-summary').textContent='';sendDialog.showModal();
  sendStatus('Checking email connection… No email has been sent.');
  try{
    const connection=typeof refreshSelectedMail==='function'?await refreshSelectedMail():(await refreshGmail(),GmailConnection);
    if(!connection.connected){sendStatus('Not sent. Close this window and connect the selected email provider.','error');return;}
    if(!verify('send')){sendStatus('Not sent. '+$('status').textContent,'error');return;}
    const duplicate=latestHistory.find(row=>row.status==='accepted'&&row.recipient.toLowerCase()===state.recipient.toLowerCase()&&Date.now()-new Date(row.created_at).getTime()<7*86400000);if(duplicate&&!confirm('An email was already sent to this recipient within the last 7 days. Send another email anyway?')){sendStatus('Not sent. Duplicate outreach cancelled.','error');return;}
    sendStatus('Preparing images and email preview… No email has been sent.');
    const doc=new DOMParser().parseFromString(template(),'text/html');
    for(const image of doc.querySelectorAll('img')){
      const src=image.getAttribute('src');if(!src||src.startsWith('data:'))continue;
      const url=new URL(src,location.href);
      if(url.origin===location.origin){const response=await fetch(url.href,{credentials:'same-origin',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Image could not be loaded.');image.src=await readFile(await response.blob());}
    }
    reviewedMessage={lead_id:globalThis.currentLeadId||undefined,provider:typeof selectedMailProvider==='undefined'?'gmail':selectedMailProvider,sender:connection.email,recipient:state.recipient,sender_name:state.sender_name,subject:state.subject,html:'<!doctype html>\n'+doc.documentElement.outerHTML,text:doc.body.innerText||doc.body.textContent};
    $('send-summary').textContent=`From: ${reviewedMessage.sender}\nTo: ${reviewedMessage.recipient}\nSubject: ${reviewedMessage.subject}`;
    sendStatus('Ready for your confirmation. Nothing sent yet. Daily safety limit: '+connection.daily_limit+'.');
    $('confirm-direct').hidden=false;$('confirm-direct').disabled=false;lastRequest=crypto.randomUUID();
  }catch(error){sendStatus('Not sent. '+(error.message||'Could not prepare the email. Check your Office login.'),'error');}
  finally{preparing=false;}
};
$('close-direct').onclick=()=>{if(!sending&&!preparing)sendDialog.close();};
sendDialog.addEventListener('cancel',event=>{if(sending||preparing)event.preventDefault();});
$('confirm-direct').onclick=async()=>{
  if(sending||!reviewedMessage)return;
  sending=true;$('confirm-direct').disabled=true;$('close-direct').disabled=true;
  sendStatus('Sending… Do not retry or close this window.');
  try{
    const result=await officeMailAction('/send',{...reviewedMessage,request_id:lastRequest});
    if(result.status!=='accepted')throw Error('Sending was not confirmed. Check Gmail Sent before retrying.');
    const recipient=reviewedMessage.recipient;sendDialog.classList.add('send-complete');$('direct-title').textContent='Email sent successfully';$('send-summary').textContent='Sent to '+recipient+'\n'+new Date().toLocaleString();$('send-confirm-note').hidden=true;$('confirm-direct').hidden=true;$('done-direct').hidden=false;
    sendStatus((reviewedMessage.provider==='hostinger'?'Hostinger':'Gmail')+' accepted this email for sending to '+reviewedMessage.recipient+'. Inbox delivery is not confirmed. Message ID: '+result.message_id,'success');
  }catch(error){sendStatus((error.message||'Sending is uncertain.')+(reviewedMessage?.provider==='hostinger'?' Check Sending history and with the recipient before retrying. SMTP may not save a Webmail Sent copy.':' Check Gmail Sent and Sending history before trying again.'),'error');}
  finally{sending=false;$('close-direct').disabled=false;reviewedMessage=null;}
};
$('done-direct').onclick=()=>sendDialog.close();
