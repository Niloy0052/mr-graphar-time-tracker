'use strict';
const OFFICE_MAIL='/api/admin/email-studio';
const GmailConnection={connected:false,email:'',configured:false,daily_limit:20};
let gmailPoll=null;
async function officeMailAction(path,data){
  const response=await fetch(OFFICE_MAIL+path,{method:data?'POST':'GET',credentials:'same-origin',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined,cache:'no-store',signal:AbortSignal.timeout(path==='/send'?110000:path.startsWith('/hostinger/')||path.startsWith('/history')||path.startsWith('/thread')?70000:20000)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(result.error||'Office request failed. Check your administrator login.');
  return result;
}
function showGmailStatus(status){
  Object.assign(GmailConnection,{error:''},status);
  const button=$('connect-gmail');button.classList.toggle('connected',Boolean(status.connected));button.querySelector('.gmail-button-label').textContent=status.connected?'Gmail connected':'Connect Gmail';
  $('connect-gmail').title=status.email||'Connect Gmail';
  $('gmail-account').textContent=status.connected?'Connected: '+status.email+(status.replies_enabled?' · Reply tracking on':' · Reconnect to enable replies'):status.configured?'Ready to sign in with Google.':'Not connected — one-time Web OAuth setup required.';
  $('gmail-setup').hidden=Boolean(status.configured);
  $('google-signin').disabled=!status.configured||Boolean(status.error);
  $('google-signin').textContent=status.connected&&!status.replies_enabled?'Reconnect for replies':'Sign in with Google';
  $('google-signin').hidden=Boolean(status.connected&&status.replies_enabled);
  $('disconnect-gmail').hidden=!status.configured;
  if(status.error)$('gmail-result').textContent=status.error;
  if(status.connected&&(typeof selectedMailProvider==='undefined'||selectedMailProvider==='gmail')){
    if(state.sender_email!==status.email){state.sender_email=status.email;dirty=true;draw();render();}
    const summary=$('sender-summary');if(summary)summary.textContent='From: '+status.email+' · Gmail connected';
    if(gmailPoll){clearInterval(gmailPoll);gmailPoll=null;}
  }
  updateWorkflow();
}
async function refreshGmail(){const result=await officeMailAction('/status');showGmailStatus(result.gmail);return result.gmail.connected;}
$('connect-gmail').onclick=async()=>{ $('gmail-dialog').showModal();$('gmail-result').textContent='Checking connection…';try{await refreshGmail();if(!GmailConnection.error)$('gmail-result').textContent='';}catch(error){$('gmail-result').textContent=error.message;} };
$('close-gmail').onclick=()=>$('gmail-dialog').close();
$('oauth-config-file').onchange=async event=>{
  const file=event.target.files[0];if(!file)return;
  try{
    if(file.size>50000)throw Error('Choose your Google Cloud Web application OAuth JSON.');
    const config=JSON.parse(await file.text());
    if(!confirm('Save this Web OAuth configuration encrypted on your Office server for your administrator account?'))return;
    const result=await officeMailAction('/config',config);showGmailStatus(result.gmail);$('gmail-result').textContent='Configuration saved. Click Sign in with Google.';
  }catch(error){$('gmail-result').textContent=error.message;}finally{event.target.value='';}
};
$('google-signin').onclick=async()=>{
  const popup=window.open('about:blank','mrgraphar-gmail-connect','width=620,height=760');
  try{
    const result=await officeMailAction('/oauth/start',{});
    if(popup)popup.location.replace(result.auth_url);
    $('gmail-result').textContent='Approve Gmail send and read permissions in the Google window, then return here. Read access is used only to show replies in Email History.';
    if(!popup){const link=document.createElement('a');link.href=result.auth_url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open Google sign-in';$('gmail-result').append(' ',link);}
    let count=0;if(gmailPoll)clearInterval(gmailPoll);gmailPoll=setInterval(async()=>{try{await refreshGmail();}catch{}if(++count>=120){clearInterval(gmailPoll);gmailPoll=null;}},3000);
  }catch(error){popup?.close();$('gmail-result').textContent=error.message;}
};
$('disconnect-gmail').onclick=async()=>{
  if(!confirm('Remove this administrator’s saved Gmail connection from Office? Also revoke the app in Google Account connections if you want to remove Google-side access.'))return;
  try{if(gmailPoll)clearInterval(gmailPoll);const result=await officeMailAction('/disconnect',{});showGmailStatus(result.gmail);$('gmail-result').textContent='Office Gmail connection removed. No email sent.';}catch(error){$('gmail-result').textContent=error.message;}
};
window.addEventListener('focus',()=>refreshGmail().catch(()=>{}));
refreshGmail().catch(error=>{GmailConnection.error=error.message;});
