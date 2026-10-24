'use strict';
let sending=false,preparing=false,reviewedMessage=null,lastRequest='',historyRefreshing=false;
const sendDialog=$('direct-dialog');
function sendStatus(text,kind='info'){
  $('send-result').textContent=text;$('send-result').dataset.kind=kind;
  $('delivery-status').textContent=text;$('delivery-status').dataset.kind=kind;
}
async function refreshSendHistory(){
  if(historyRefreshing)return;historyRefreshing=true;
  $('history-result').textContent='Loading sending history…';
  try{
    const result=await officeMailAction('/history?sync=1');const list=$('send-history-list');list.replaceChildren();
    const accepted=result.history.filter(row=>row.status==='accepted'),replied=accepted.filter(row=>Number(row.reply_count)>0),now=Date.now();
    const followup=accepted.filter(row=>!Number(row.reply_count)&&now-new Date(row.created_at).getTime()>=3*86400000);
    $('history-sent-count').textContent=accepted.length;$('history-replied-count').textContent=replied.length;$('history-waiting-count').textContent=accepted.length-replied.length;$('history-followup-count').textContent=followup.length;
    const historyButton=$('history-send');historyButton.textContent=replied.length?'History · '+replied.length+' repl'+(replied.length===1?'y':'ies'):'View history';historyButton.classList.toggle('has-replies',Boolean(replied.length));
    for(const row of result.history){
      const item=document.createElement('li');item.className='history-item';
      const label=row.status==='accepted'?'Gmail accepted — delivery not confirmed':row.status==='pending'?'Pending / uncertain — check Gmail Sent':'Unknown — check Gmail Sent before retrying';
      const summary=document.createElement('button');summary.type='button';summary.className='history-summary';
      summary.innerHTML='<span class="history-main"><span class="history-title"></span><span class="history-meta"></span></span><span class="history-state"></span>';
      summary.querySelector('.history-title').textContent=row.subject||'No subject';
      summary.querySelector('.history-meta').textContent=(row.recipient||'Recipient not recorded')+' · '+new Date(row.created_at).toLocaleString();
      const age=now-new Date(row.created_at).getTime(),state=summary.querySelector('.history-state');
      if(Number(row.reply_count)>0){state.textContent=row.reply_count+' Replied';state.className='history-state replied';}
      else if(row.status==='accepted'&&age>=3*86400000){state.textContent='Follow-up';state.className='history-state followup';}
      else if(row.thread_id){state.textContent='No reply';state.className='history-state waiting';}
      else state.textContent=label;
      const detail=document.createElement('div');detail.className='history-conversation';detail.hidden=true;
      summary.onclick=async()=>{
        detail.hidden=!detail.hidden;if(detail.hidden||detail.dataset.loaded)return;
        detail.textContent='Checking Gmail for replies…';
        try{
          if(!row.thread_id)throw Error('Conversation tracking is unavailable for this older email.');
          const thread=await officeMailAction('/thread?request_id='+encodeURIComponent(row.request_id));detail.replaceChildren();
          const replies=thread.replies||[];
          if(!replies.length){detail.textContent='No reply received yet.';detail.dataset.loaded='true';return;}
          for(const reply of replies){const card=document.createElement('article');card.className='reply-card';const meta=document.createElement('strong');meta.textContent=reply.from||'Client reply';const date=document.createElement('small');date.textContent=reply.date||'';const body=document.createElement('p');body.textContent=reply.text||'Reply has no readable plain-text content.';card.append(meta,date,body);detail.append(card);}
          detail.dataset.loaded='true';state.textContent=replies.length+' Replied';state.className='history-state replied';
        }catch(error){detail.textContent=error.message||'Could not load replies.';}
      };
      item.append(summary,detail);list.append(item);
    }
    $('history-result').textContent=result.history.length?(result.tracking?'Gmail synced just now.':'History loaded · reconnect Gmail to track replies.'):'No emails sent from this studio yet.';
  }catch(error){$('history-result').textContent=error.message;}
  finally{historyRefreshing=false;}
}
$('history-send').onclick=()=>{$('history-dialog').showModal();refreshSendHistory();};
$('close-history').onclick=()=>$('history-dialog').close();
$('refresh-history').onclick=refreshSendHistory;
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
