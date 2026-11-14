'use strict';
const HostingerConnection={connected:false,email:'',available:false,daily_limit:20};
let selectedMailProvider='gmail';
const hostingerButton=document.createElement('button');hostingerButton.id='connect-hostinger';hostingerButton.className='quiet gmail-button';hostingerButton.textContent='Connect Hostinger';
$('connect-gmail').after(hostingerButton);
const providerLabel=document.createElement('label');providerLabel.className='mail-provider';providerLabel.textContent='Send with: ';
const providerSelect=document.createElement('select');providerSelect.id='mail-provider';providerSelect.setAttribute('aria-label','Email sending provider');
for(const [value,name]of [['gmail','Gmail'],['hostinger','Hostinger Email']]){const option=document.createElement('option');option.value=value;option.textContent=name;providerSelect.append(option);}
providerLabel.append(providerSelect);hostingerButton.after(providerLabel);
const hostingerDialog=document.createElement('dialog');hostingerDialog.id='hostinger-dialog';
// Static application markup only. Never interpolate user or server data here.
hostingerDialog.innerHTML=`<div class="dialog-top"><p class="eyebrow">HOSTINGER EMAIL</p><button id="close-hostinger" aria-label="Close Hostinger connection">×</button></div><h2>Connect Hostinger Email</h2><p id="hostinger-account"></p><p class="callout">Your mailbox password is encrypted on the Office server for your administrator account. It is sent only to this Office server and Hostinger mail servers over TLS. Connecting checks login only; it sends no email.</p><form id="hostinger-form"><label class="field"><span class="field-label">Mailbox email</span><input id="hostinger-email" type="email" value="hello@mrgraphar.com" required autocomplete="username"></label><label class="field"><span class="field-label">Mailbox password — not your Hostinger account password</span><input id="hostinger-password" type="password" required autocomplete="off"></label><p>SMTP: smtp.hostinger.com · Port 465 · SSL/TLS</p><button id="save-hostinger" type="submit" class="primary">Connect &amp; save securely</button></form><button id="disconnect-hostinger" class="quiet" hidden>Disconnect Hostinger</button><p id="hostinger-result" role="status" aria-live="polite"></p><p class="hint">Sending still needs your confirmation. Server acceptance is not inbox delivery. SMTP may not create a Sent copy in Webmail; use Sending history. Inbox reading is off until you explicitly enable read-only reply sync below.</p>`;
document.body.append(hostingerDialog);
const replySyncStatus=document.createElement('p');replySyncStatus.id='hostinger-reply-status';replySyncStatus.className='hint';
const replySyncButton=document.createElement('button');replySyncButton.id='hostinger-reply-sync';replySyncButton.className='quiet';replySyncButton.type='button';
hostingerDialog.append(replySyncStatus,replySyncButton);
replySyncButton.onclick=async()=>{
  const enabled=!HostingerConnection.replies_enabled;
  if(enabled&&!confirm('Allow Office to read matching replies from this Hostinger mailbox INBOX using its saved password? Matching reply text will be shown in Office. Messages will not be deleted or marked as read.'))return;
  replySyncButton.disabled=true;
  try{const result=await officeMailAction('/hostinger/replies',{enabled});showHostingerStatus(result.hostinger);$('hostinger-result').textContent=enabled?'Read-only reply sync enabled. Open Outreach Tracker and click Sync replies.':'Reply sync disabled.';}
  catch(error){$('hostinger-result').textContent=error.message;}
  finally{replySyncButton.disabled=!HostingerConnection.connected||!HostingerConnection.imap_available;}
};
function showHostingerStatus(value){
  Object.assign(HostingerConnection,value);
  hostingerButton.textContent=value.connected?'Hostinger connected':'Connect Hostinger';
  $('hostinger-account').textContent=value.connected?'Connected: '+value.email:'Not connected';
  $('disconnect-hostinger').hidden=!value.connected;
  $('hostinger-form').hidden=Boolean(value.connected);
  $('save-hostinger').disabled=!value.available||Boolean(value.error);
  replySyncButton.hidden=!value.connected;
  replySyncButton.disabled=!value.connected||!value.imap_available;
  replySyncButton.textContent=value.replies_enabled?'Disable reply sync':'Enable reply sync (read-only)';
  replySyncStatus.textContent=value.replies_enabled?'Read-only INBOX reply sync is enabled. Original message references are used for matching.':'Inbox reading is off. Enable reply sync to show matching Hostinger replies in Office.';
  if(value.error)$('hostinger-result').textContent=value.error;
  else if(!value.available)$('hostinger-result').textContent='SMTP is unavailable on this deployment. Contact your Office administrator.';
}
function applyMailSender(connection){
  window.SelectedMailConnection=connection;
  const active=$('active-mailbox');if(active)active.textContent=connection.connected?connection.email:'Mailboxes & sender';
  const mailbox=$('sender-webmail');if(mailbox)mailbox.href=selectedMailProvider==='hostinger'?'https://mail.hostinger.com':'https://mail.google.com/mail/u/0/#sent';
  if(connection.connected&&connection.email){state.sender_email=connection.email;dirty=true;draw();render();const summary=$('sender-summary');if(summary)summary.textContent='From: '+connection.email+' · '+(selectedMailProvider==='hostinger'?'Hostinger':'Gmail');}
  if(typeof updateWorkflow==='function')updateWorkflow();
}
async function refreshSelectedMail(){
  const result=await officeMailAction('/status');
  showHostingerStatus(result.hostinger||{connected:false,available:false});
  // Gmail's refresh handler only controls the template when Gmail is selected.
  if(selectedMailProvider==='gmail')showGmailStatus(result.gmail);
  const connection=selectedMailProvider==='hostinger'?HostingerConnection:GmailConnection;
  applyMailSender(connection);return connection;
}
providerSelect.onchange=async()=>{selectedMailProvider=providerSelect.value;try{await refreshSelectedMail();}catch(error){$('delivery-status').textContent=error.message;}};
hostingerButton.onclick=async()=>{hostingerDialog.showModal();$('hostinger-result').textContent='Checking…';try{await refreshSelectedMail();if(!HostingerConnection.error&&HostingerConnection.available)$('hostinger-result').textContent='';}catch(error){$('hostinger-result').textContent=error.message;}};
$('close-hostinger').onclick=()=>{hostingerDialog.close();$('hostinger-password').value='';};
hostingerDialog.addEventListener('close',()=>{$('hostinger-password').value='';});
$('hostinger-form').onsubmit=async event=>{
  event.preventDefault();if($('save-hostinger').disabled)return;
  $('save-hostinger').disabled=true;$('hostinger-result').textContent='Checking Hostinger login… No email is being sent.';
  try{
    const result=await officeMailAction('/hostinger/connect',{email:$('hostinger-email').value.trim(),password:$('hostinger-password').value});
    showHostingerStatus(result.hostinger);selectedMailProvider='hostinger';providerSelect.value='hostinger';applyMailSender(HostingerConnection);
    $('hostinger-result').textContent='Connected securely. No email sent. Close this window, review your email, then click Send email.';
  }catch(error){$('hostinger-result').textContent=error.message;}
  finally{$('hostinger-password').value='';$('save-hostinger').disabled=false;}
};
$('disconnect-hostinger').onclick=async()=>{
  if(!confirm('Remove your saved Hostinger mailbox password from this Office administrator account?'))return;
  try{const result=await officeMailAction('/hostinger/disconnect',{});showHostingerStatus(result.hostinger);$('hostinger-result').textContent='Disconnected. No email sent.';}catch(error){$('hostinger-result').textContent=error.message;}
};
refreshSelectedMail().catch(()=>{});
