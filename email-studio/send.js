'use strict';
let sending=false,reviewedMessage=null,lastRequest='';
const sendDialog=$('direct-dialog');
$('direct-send').onclick=async()=>{
  try{
    await refreshGmail();
    if(!GmailConnection.connected){toast('Connect Gmail first. Your Office account protects this sending feature.');$('connect-gmail').click();return;}
    if(!verify('send'))return;
    const doc=new DOMParser().parseFromString(template(),'text/html');
    for(const image of doc.querySelectorAll('img')){
      const src=image.getAttribute('src');if(!src||src.startsWith('data:'))continue;
      const url=new URL(src,location.href);
      if(url.origin===location.origin){const response=await fetch(url.href,{credentials:'same-origin'});if(!response.ok)throw Error('Image could not be loaded.');image.src=await readFile(await response.blob());}
    }
    reviewedMessage={sender:GmailConnection.email,recipient:state.recipient,sender_name:state.sender_name,subject:state.subject,html:'<!doctype html>\n'+doc.documentElement.outerHTML,text:doc.body.innerText||doc.body.textContent};
    $('send-summary').textContent=`From: ${reviewedMessage.sender}\nTo: ${reviewedMessage.recipient}\nSubject: ${reviewedMessage.subject}`;
    $('send-result').textContent='Using connected Gmail. Daily safety limit: '+GmailConnection.daily_limit+'.';
    $('confirm-direct').disabled=false;lastRequest=crypto.randomUUID();sendDialog.showModal();
  }catch(error){toast(error.message||'Could not prepare the email. Check your Office login.');}
};
$('close-direct').onclick=()=>{if(!sending)sendDialog.close();};
sendDialog.addEventListener('cancel',event=>{if(sending)event.preventDefault();});
$('confirm-direct').onclick=async()=>{
  if(sending||!reviewedMessage)return;
  if(!confirm(`Send this email now to ${reviewedMessage.recipient} from ${reviewedMessage.sender}?`))return;
  sending=true;$('confirm-direct').disabled=true;$('close-direct').disabled=true;
  $('send-result').textContent='Sending… Do not retry or close this window.';
  try{
    const result=await officeMailAction('/send',{...reviewedMessage,request_id:lastRequest});
    if(result.status!=='accepted')throw Error('Sending was not confirmed. Check Gmail Sent before retrying.');
    $('send-result').textContent='Gmail accepted this email for sending. Inbox delivery is not confirmed. Message ID: '+result.message_id;
  }catch(error){$('send-result').textContent=(error.message||'Sending is uncertain.')+' Check Gmail Sent before trying again.';}
  finally{sending=false;$('close-direct').disabled=false;reviewedMessage=null;}
};
