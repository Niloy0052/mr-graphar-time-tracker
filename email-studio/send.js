'use strict';
let sending=false,preparing=false,reviewedMessage=null,lastRequest='',historyRefreshing=false,latestHistory=[];
const sendDialog=$('direct-dialog');
function sendStatus(text,kind='info'){
  $('send-result').textContent=text;$('send-result').dataset.kind=kind;
  $('delivery-status').textContent=text;$('delivery-status').dataset.kind=kind;
}
function historyState(row,now=Date.now()){
  if(row.stage==='completed')return'completed';
  if(Number(row.reply_count)>0)return'replied';
  if(row.followup_at&&new Date(row.followup_at+'T00:00:00').getTime()<=now)return'followup';
  if(row.status==='accepted'&&now-new Date(row.created_at).getTime()>=3*86400000)return'followup';
  return row.status==='accepted'?'waiting':row.status;
}
function renderHistory(){
  const list=$('send-history-list'),query=$('history-search').value.trim().toLowerCase(),filter=$('history-filter').value;list.replaceChildren();
  const rows=latestHistory.filter(row=>(filter==='all'||historyState(row)===filter)&&(!query||[row.recipient,row.subject,row.sender].some(value=>String(value||'').toLowerCase().includes(query))));
  for(const row of rows){
    const item=document.createElement('li');item.className='history-item';
    const label=row.status==='accepted'?'Gmail accepted':row.status==='pending'?'Pending / uncertain':'Unknown status';
    const summary=document.createElement('button');summary.type='button';summary.className='history-summary';summary.dataset.requestId=row.request_id;
    summary.innerHTML='<span class="tracker-client"><b></b><span><strong></strong><small></small></span></span><span class="tracker-subject"></span><span class="tracker-date"></span><span class="history-state"></span><span class="tracker-open">›</span>';
    const recipient=row.recipient||'Recipient not recorded',clientName=recipient.split('@')[0].replace(/[._-]+/g,' ');summary.querySelector('.tracker-client b').textContent=(clientName.trim()[0]||'?').toUpperCase();summary.querySelector('.tracker-client strong').textContent=clientName;summary.querySelector('.tracker-client small').textContent=recipient;summary.querySelector('.tracker-subject').textContent=row.subject||'No subject';summary.querySelector('.tracker-date').textContent=new Date(row.created_at).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
    const kind=historyState(row),stateLabel=summary.querySelector('.history-state');
    if(kind==='replied'){stateLabel.textContent=row.reply_count+' Replied';stateLabel.className='history-state replied';}
    else if(kind==='followup'){stateLabel.textContent='Follow-up';stateLabel.className='history-state followup';}
    else if(kind==='waiting'){stateLabel.textContent='No reply';stateLabel.className='history-state waiting';}
    else if(kind==='completed'){stateLabel.textContent='Completed';stateLabel.className='history-state completed';}
    else stateLabel.textContent=label;
    const detail=document.createElement('div');detail.className='history-conversation';detail.hidden=true;
    summary.onclick=async()=>{detail.hidden=!detail.hidden;if(detail.hidden||detail.dataset.loaded)return;detail.textContent='Loading Gmail conversation…';try{if(!row.thread_id)throw Error('Conversation tracking is unavailable for this older email.');const thread=await officeMailAction('/thread?request_id='+encodeURIComponent(row.request_id));detail.replaceChildren();const messages=thread.messages||[];if(!messages.length){detail.textContent='No readable messages found.';return;}for(const message of messages){const card=document.createElement('article');card.className='reply-card '+(message.is_reply?'client-message':'sent-message');const meta=document.createElement('strong');meta.textContent=message.is_reply?(message.from||'Client reply'):'You sent';const date=document.createElement('small');date.textContent=message.date||'';const body=document.createElement('p');body.textContent=message.text||'No readable plain-text content.';card.append(meta,date,body);detail.append(card);}detail.append(conversationActions(row));detail.dataset.loaded='true';}catch(error){detail.textContent=error.message||'Could not load conversation.';}};
    item.append(summary,detail);list.append(item);
  }
  if(!rows.length){const empty=document.createElement('li');empty.className='empty-state';empty.textContent='No outreach matches this view.';list.append(empty);}
}
function conversationActions(row){
  const actions=document.createElement('div');actions.className='conversation-actions';
  const reply=document.createElement('textarea');reply.placeholder='Write a reply to '+row.recipient+'…';reply.maxLength=12000;
  const send=document.createElement('button');send.className='primary';send.textContent='Send reply';
  const follow=document.createElement('input');follow.type='date';follow.value=row.followup_at||'';follow.title='Follow-up date';
  const complete=document.createElement('button');complete.textContent=row.stage==='completed'?'Completed ✓':'Mark completed';
  const status=document.createElement('small');
  send.onclick=async()=>{if(!reply.value.trim())return;send.disabled=true;status.textContent='Sending reply…';try{await officeMailAction('/reply',{request_id:row.request_id,send_request_id:crypto.randomUUID(),message:reply.value});reply.value='';status.textContent='Reply sent successfully.';await refreshSendHistory();}catch(error){status.textContent=error.message;}finally{send.disabled=false;}};
  follow.onchange=async()=>{try{await officeMailAction('/tracking',{request_id:row.request_id,stage:row.stage||'contacted',followup_at:follow.value});row.followup_at=follow.value;status.textContent=follow.value?'Follow-up saved.':'Follow-up removed.';renderHistory();}catch(error){status.textContent=error.message;}};
  complete.onclick=async()=>{const stage=row.stage==='completed'?'contacted':'completed';try{await officeMailAction('/tracking',{request_id:row.request_id,stage,followup_at:row.followup_at||''});row.stage=stage;status.textContent=stage==='completed'?'Marked completed.':'Reopened.';renderCrmSummary();renderHistory();}catch(error){status.textContent=error.message;}};
  const controls=document.createElement('div');controls.className='conversation-controls';controls.append(send,follow,complete);actions.append(reply,controls,status);return actions;
}
async function openConversation(row,selectedCard){
  for(const card of document.querySelectorAll('.conversation-card'))card.classList.toggle('selected',card===selectedCard);
  const view=$('conversation-view');view.replaceChildren();const loading=document.createElement('div');loading.className='conversation-placeholder';loading.textContent='Loading Gmail conversation…';view.append(loading);
  try{
    const thread=await officeMailAction('/thread?request_id='+encodeURIComponent(row.request_id));view.replaceChildren();
    const header=document.createElement('header');header.className='conversation-view-head';const title=document.createElement('div'),status=document.createElement('span');const h2=document.createElement('h2'),meta=document.createElement('p');h2.textContent=row.subject||'No subject';meta.textContent=row.recipient+' · '+(thread.messages?.length||0)+' messages';title.append(h2,meta);status.textContent='Replied';header.append(title,status);view.append(header);
    const timeline=document.createElement('div');timeline.className='conversation-timeline';for(const message of thread.messages||[]){const card=document.createElement('article');card.className='thread-message '+(message.is_reply?'incoming':'outgoing');const top=document.createElement('div'),author=document.createElement('strong'),date=document.createElement('small'),body=document.createElement('p');author.textContent=message.is_reply?(message.from||'Client'):'You';date.textContent=message.date||'';body.textContent=message.text||'No readable message content.';top.append(author,date);card.append(top,body);timeline.append(card);}view.append(timeline,conversationActions(row));
  }catch(error){view.replaceChildren();const failure=document.createElement('div');failure.className='conversation-placeholder';failure.textContent=error.message||'Could not load this conversation.';view.append(failure);}
}
function renderCrmSummary(){
  const accepted=latestHistory.filter(row=>row.status==='accepted'),replied=accepted.filter(row=>Number(row.reply_count)>0),followup=accepted.filter(row=>historyState(row)==='followup');
  $('history-sent-count').textContent=accepted.length;$('history-replied-count').textContent=replied.length;$('history-waiting-count').textContent=accepted.length-replied.length;$('history-followup-count').textContent=followup.length;
  const historyButton=$('history-send');historyButton.textContent=replied.length?'Tracker · '+replied.length+' repl'+(replied.length===1?'y':'ies'):'View tracker';historyButton.classList.toggle('has-replies',Boolean(replied.length));$('tracker-nav-badge').textContent=replied.length;$('tracker-nav-badge').hidden=!replied.length;
  const recent=$('overview-recent');recent.replaceChildren();for(const row of latestHistory.slice(0,5)){const line=document.createElement('button');line.className='activity-row';line.innerHTML='<span></span><strong></strong><small></small>';line.querySelector('span').textContent=historyState(row)==='replied'?'↩':'✉';line.querySelector('strong').textContent=row.recipient||'Unknown recipient';line.querySelector('small').textContent=(historyState(row)==='replied'?'Replied · ':'Sent · ')+new Date(row.created_at).toLocaleDateString();line.onclick=()=>{showCrmView('tracker');setTimeout(()=>document.querySelector('[data-request-id="'+row.request_id+'"]')?.click(),0);};recent.append(line);}if(!latestHistory.length)recent.textContent='No outreach activity yet.';
  const conversations=$('conversation-list');conversations.replaceChildren();$('conversation-count').textContent=replied.length;for(const row of replied){const card=document.createElement('button');card.className='conversation-card';card.innerHTML='<b></b><div><strong></strong><small></small><p></p><time></time></div>';const sender=row.last_reply_from||row.recipient,name=sender.replace(/<.*$/,'').trim()||row.recipient;card.querySelector('b').textContent=(name[0]||'?').toUpperCase();card.querySelector('strong').textContent=name;card.querySelector('small').textContent=row.subject||'No subject';card.querySelector('p').textContent=(row.last_reply_text||'Open to read the conversation').replace(/\s+/g,' ').slice(0,120);card.querySelector('time').textContent=row.last_reply_at||new Date(row.created_at).toLocaleDateString();card.onclick=()=>openConversation(row,card);conversations.append(card);}if(!replied.length){const empty=document.createElement('p');empty.className='empty-state';empty.textContent='No client replies yet.';conversations.append(empty);}
}
async function refreshSendHistory(){
  if(historyRefreshing)return;historyRefreshing=true;
  $('history-result').textContent='Loading sending history…';
  try{
    const result=await officeMailAction('/history?sync=1');latestHistory=result.history;renderCrmSummary();renderHistory();
    $('history-result').textContent=result.history.length?(result.tracking?'Gmail synced just now.':'History loaded · reconnect Gmail to track replies.'):'No emails sent from this studio yet.';
  }catch(error){$('history-result').textContent=error.message;}
  finally{historyRefreshing=false;}
}
$('history-send').onclick=()=>{showCrmView('tracker');refreshSendHistory();};
$('refresh-history').onclick=refreshSendHistory;
$('conversation-sync').onclick=refreshSendHistory;
$('history-search').oninput=renderHistory;$('history-filter').onchange=renderHistory;
setTimeout(()=>refreshSendHistory(),1200);
setInterval(()=>refreshSendHistory(),120000);
$('direct-send').onclick=async()=>{
  if(preparing||sending)return;
  preparing=true;reviewedMessage=null;sendDialog.classList.remove('send-complete');$('direct-title').textContent='Send this email through Gmail';$('send-confirm-note').hidden=false;$('done-direct').hidden=true;$('confirm-direct').hidden=true;
  $('send-summary').textContent='';sendDialog.showModal();
  sendStatus('Checking Gmail connection… No email has been sent.');
  try{
    await refreshGmail();
    if(!GmailConnection.connected){sendStatus('Not sent. Close this window and use Connect Gmail to sign in.','error');return;}
    if(!verify('send')){sendStatus('Not sent. '+$('status').textContent,'error');return;}
    const duplicate=latestHistory.find(row=>row.status==='accepted'&&row.recipient.toLowerCase()===state.recipient.toLowerCase()&&Date.now()-new Date(row.created_at).getTime()<7*86400000);if(duplicate&&!confirm('An email was already sent to this recipient within the last 7 days. Send another email anyway?')){sendStatus('Not sent. Duplicate outreach cancelled.','error');return;}
    sendStatus('Preparing images and email preview… No email has been sent.');
    const doc=new DOMParser().parseFromString(template(),'text/html');
    for(const image of doc.querySelectorAll('img')){
      const src=image.getAttribute('src');if(!src||src.startsWith('data:'))continue;
      const url=new URL(src,location.href);
      if(url.origin===location.origin){const response=await fetch(url.href,{credentials:'same-origin',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('Image could not be loaded.');image.src=await readFile(await response.blob());}
    }
    reviewedMessage={sender:GmailConnection.email,recipient:state.recipient,sender_name:state.sender_name,subject:state.subject,html:'<!doctype html>\n'+doc.documentElement.outerHTML,text:doc.body.innerText||doc.body.textContent};
    $('send-summary').textContent=`From: ${reviewedMessage.sender}\nTo: ${reviewedMessage.recipient}\nSubject: ${reviewedMessage.subject}`;
    sendStatus('Ready for your confirmation. Nothing sent yet. Daily safety limit: '+GmailConnection.daily_limit+'.');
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
    sendStatus('Your email was handed to Gmail successfully. It should normally arrive shortly. You can track replies in Email History.','success');
  }catch(error){sendStatus((error.message||'Sending is uncertain.')+' Check Gmail Sent and Sending history before trying again.','error');}
  finally{sending=false;$('close-direct').disabled=false;reviewedMessage=null;}
};
$('done-direct').onclick=()=>sendDialog.close();
