// Mechanical conversion of the retained local editor's setup copy for Office hosting.
import {readFile,writeFile} from 'node:fs/promises';
const file=new URL('../email-studio/index.html',import.meta.url);
let html=await readFile(file,'utf8');
const replacements=[
 ['Desktop OAuth JSON','Web OAuth JSON'],['Desktop-app OAuth JSON','Web application OAuth JSON'],['Desktop app','Web application'],
 ["this Mac's Keychain",'encrypted storage on your Office server'],["this Mac’s Keychain",'encrypted storage on your Office server'],
 ['Configuration and connection tokens stay in encrypted storage on your Office server, not in project files.','Configuration and connection tokens are encrypted on your Office server for your administrator account.'],
 ['Disconnect removes this tool\'s Keychain record','Disconnect removes your Office connection'],
 ['Run <b>Start Email Studio.command</b> and open <b>http://127.0.0.1:8769</b>. A file preview alone cannot send.','Sign in to Office as an administrator and open Communication → Email Studio.'],
 ['Fill Recipient, Message, Images and Sender. Upload your own product images or use HTTPS links.','Enter the client, email subject and message. Upload your real Before/After images.'],
 ["enter the sender account's Gmail App Password, and confirm.",'use Connect Gmail to authorize your account, and confirm sending.'],
 ['The local service connects only to Gmail over encrypted SMTP. Your App Password is not saved in files or project exports. Use a separate App Password, never your normal Google password.','Office connects to Gmail through Google OAuth and the Gmail API. No Gmail password is requested.'],
 ['https://myaccount.google.com/apppasswords','https://myaccount.google.com/connections'],['Google App Passwords ↗','Google account connections ↗'],
 ['Token and configuration stay in Keychain','Token and configuration stay encrypted on the Office server'],
 ['One-time setup: import the Desktop OAuth JSON from your own Google Cloud project.','One-time setup: import the Web OAuth JSON from your own Google Cloud project.'],
 ['Create an OAuth client of type <b>Web application</b>, download its JSON, and select it below.','Create an OAuth client of type <b>Web application</b>. Add the authorized redirect URI <code>https://office.mrgraphar.com/api/admin/email-studio/oauth/callback</code>, download its JSON, and select it below.'],
 ['Select the Desktop OAuth JSON','Select the Web OAuth JSON'],
 ];
for(const [from,to]of replacements)html=html.replaceAll(from,to);
html=html.replace(/<label class="field"><span class="field-label">Gmail App Password<\/span>[\s\S]*?<\/label>/,'');
await writeFile(file,html);
console.log('Hosted OAuth instructions prepared; no credentials imported.');
