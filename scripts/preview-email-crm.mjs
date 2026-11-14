// Local visual QA only: fabricated data, no real account, send or inbox access.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('../email-studio/',import.meta.url)));
const now=Date.now(),ago=days=>new Date(now-days*86400000).toISOString();
const history=[
  {request_id:'11111111-1111-4111-8111-111111111111',recipient:'jordan@northstar.example',subject:'A visual direction for your new collection',reply_count:1,last_reply_from:'Jordan Lee <jordan@northstar.example>',last_reply_text:'Thanks, Niloy. I would love to see a sample direction for the collection.',last_reply_at:ago(.1),created_at:ago(1)},
  {request_id:'22222222-2222-4222-8222-222222222222',recipient:'alex@evergreen.example',subject:'Product imagery for the summer launch',reply_count:0,created_at:ago(1)},
  {request_id:'33333333-3333-4333-8333-333333333333',recipient:'hello@atlas.example',subject:'One idea to make your listing easier to scan',reply_count:0,created_at:ago(5)},
  {request_id:'44444444-4444-4444-8444-444444444444',recipient:'partnerships@cedar.example',subject:'A visual comparison for your product',created_at:ago(2),thread_id:''},
].map(row=>({provider:'hostinger',sender:'hello@mrgraphar.com',status:'accepted',stage:'contacted',thread_id:'hostinger:'+row.request_id,...row}));
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1:8891');res.setHeader('Cache-Control','no-store');
  if(url.pathname.startsWith('/api/')){
    res.setHeader('Content-Type','application/json');
    if(req.method!=='GET'){res.statusCode=403;res.end(JSON.stringify({error:'Preview only. Sending and account changes are disabled.'}));return;}
    const data=url.pathname.endsWith('/status')?{gmail:{configured:true,connected:true,email:'niloy@example.com',replies_enabled:true,daily_limit:20},hostinger:{connected:true,email:'hello@mrgraphar.com',available:true,imap_available:true,replies_enabled:true,daily_limit:20}}:url.pathname.endsWith('/history')?{history,tracking:true}:url.pathname.endsWith('/thread')?{messages:[{id:'1',from:'You',date:ago(1),is_reply:false,text:'Hi Jordan, I have one visual idea for the new collection. Would a short sample be useful?'},{id:'2',from:'Jordan Lee <jordan@northstar.example>',date:ago(.1),is_reply:true,text:'Thanks, Niloy. This looks interesting.\n\nCould you share a sample direction for our new collection? We would like to see how you would present the key benefits.'}]}:{};
    res.end(JSON.stringify(data));return;
  }
  const pathname=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1)),path=resolve(root,pathname);
  if(!path.startsWith(root+sep)){res.statusCode=404;res.end();return;}
  try{res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png'})[extname(path)]||'application/octet-stream');res.end(await readFile(path));}catch{res.statusCode=404;res.end('Not found');}
});
server.listen(8891,'127.0.0.1',()=>console.log('Local CRM preview: http://127.0.0.1:8891/ — mock data, sending disabled'));
