'use strict';
let sending=false,preparing=false,reviewedMessage=null,lastRequest='';
const sendDialog=$('direct-dialog');
function sendStatus(text,kind='info'){
  $('send-result').textContent=text;$('send-result').dataset.kind=kind;
  $('delivery-status').textContent=text;$('delivery-status').dataset.kind=kind;
}
async function refreshSendHistory(){
  $('history-result').textContent='Loading sending history…';
  try{
    const result=await officeMailAction('/history');const list=$('send-history-list');list.replaceChildren();
    for(const row of result.history){
      const item=document.createElement('li');
      const label=row.status==='accepted'?'Gmail accepted — delivery not confirmed':row.status==='pending'?'Pending / uncertain — check Gmail Sent':'Unknown — check Gmail Sent before retrying';
      item.textContent=[label,new Date(row.created_at).toLocaleString(),row.recipient||'Recipient not recorded (older send)',row.subject,row.message_id?'Message ID: '+row.message_id:'',row.error].filter(Boolean).join('\n');list.append(item);
    }
    $('history-result').textContent=result.history.length?'Latest '+result.history.length+' server send attempts. Validation errors are not sent and are not recorded here.':'No server send attempts recorded for this administrator. This does not check messages sent outside this tool.';
  }catch(error){$('history-result').textContent=error.message;}
}
$('history-send').onclick=()=>{$('history-dialog').showModal();refreshSendHistory();};
$('close-history').onclick=()=>$('history-dialog').close();
$('refresh-history').onclick=refreshSendHistory;
$('direct-send').onclick=async()=>{
  if(preparing||sending)return;
  preparing=true;reviewedMessage=null;$('confirm-direct').hidden=true;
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
    sendStatus('Gmail accepted this email for sending to '+reviewedMessage.recipient+'. Inbox delivery is not confirmed. Message ID: '+result.message_id,'success');
  }catch(error){sendStatus((error.message||'Sending is uncertain.')+' Check Gmail Sent and Sending history before trying again.','error');}
  finally{sending=false;$('close-direct').disabled=false;reviewedMessage=null;}
};
