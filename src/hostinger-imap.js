import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';

const ids = value => (Array.isArray(value)?value.join(' '):String(value||'')).match(/<[^<>\s]+@[^<>\s]+>/g)||[];
// Download only a displayable MIME text part, never inline images or attachments.
export function replyTextPart(node) {
  if(!node||String(node.disposition||'').toLowerCase()==='attachment')return null;
  const candidates=[node,...(node.childNodes||[]).flatMap(child=>{const part=replyTextPart(child);return part?[part]:[];})];
  return candidates.find(part=>part.type==='text/plain')||candidates.find(part=>part.type==='text/html')||null;
}
export async function largeReplyText(client,uid,structure) {
  const part=replyTextPart(structure);
  if(!part)return '[No readable text part. Open Hostinger Webmail to view attachments.]';
  const {meta,content}=await client.download(uid,part.part||'1',{uid:true,maxBytes:256*1024});
  const chunks=[];let size=0;
  for await(const chunk of content){const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=bytes.length;if(size>256*1024){content.destroy?.();break;}chunks.push(bytes);}
  const type=part.type==='text/html'?'text/html':'text/plain';
  const charset=String(meta?.charset||part.parameters?.charset||'utf-8').replace(/[^a-zA-Z0-9_-]/g,'')||'utf-8';
  const parsed=await simpleParser(Buffer.concat([Buffer.from(`Content-Type: ${type}; charset=${charset}\r\n\r\n`),...chunks]),{skipTextToHtml:true,skipImageLinks:true});
  return String(parsed.text||'[No readable text content]').slice(0,12000);
}
export function matchHostingerReplies(rows,messages) {
  const results=Object.fromEntries(rows.map(row=>[row.request_id,{replies:[],checked:true}]));
  for(const message of messages) {
    if(message.automatic)continue;
    const refs=new Set(ids([message.inReplyTo,...(Array.isArray(message.references)?message.references:[message.references])]));
    // Exact RFC Message-ID linkage, plus exact sender/recipient and date. Never guess by subject.
    for(const row of rows){
      const original=ids(row.message_id)[0];
      if(!original||!refs.has(original)||!message.from_addresses.includes(row.recipient.toLowerCase())||!message.to_addresses.includes(row.sender.toLowerCase())||new Date(message.date)<new Date(row.created_at))continue;
      const target=results[row.request_id].replies;
      if(!target.some(item=>item.id===message.id))target.push({id:message.id,from:message.from,to:message.to,subject:message.subject,date:message.date,text:message.text,is_reply:true});
    }
  }
  for(const result of Object.values(results))result.replies.sort((a,b)=>new Date(a.date)-new Date(b.date));
  return results;
}

export function createHostingerImap(Client=ImapFlow) {
  return async function hostingerImap({email,password,rows=[],verifyOnly=false}) {
    const client=new Client({host:'imap.hostinger.com',port:993,secure:true,auth:{user:email,pass:password},tls:{rejectUnauthorized:true,minVersion:'TLSv1.2',servername:'imap.hostinger.com'},logger:false,logRaw:false,disableAutoIdle:true,connectionTimeout:12000,greetingTimeout:12000,socketTimeout:20000,maxLiteralSize:2*1024*1024,maxResponseSize:4*1024*1024});
    client.on('error',()=>{}); // No credentials or message data in application logs.
    const deadline=setTimeout(()=>client.close(),55000);deadline.unref?.();
    let lock;
    try {
      await client.connect();
      lock=await client.getMailboxLock('INBOX',{readOnly:true});
      if(verifyOnly)return {verified:true};
      const valid=rows.filter(row=>row.sender?.toLowerCase()===email.toLowerCase()&&ids(row.message_id).length&&Number.isFinite(Date.parse(row.created_at))).slice(0,30);
      if(!valid.length)return {};
      const since=new Date(Math.min(...valid.map(row=>Date.parse(row.created_at)))-86400000);
      const recipients=[...new Set(valid.map(row=>row.recipient))];
      const found=await client.search(recipients.length===1?{since,from:recipients[0]}:{since,or:recipients.map(from=>({from}))},{uid:true});
      const all=Array.isArray(found)?found:[],uids=all.slice(-200),messages=[];
      for(let start=0;start<uids.length;start+=25){
        const batch=await client.fetchAll(uids.slice(start,start+25).join(','),{envelope:true,headers:['in-reply-to','references','auto-submitted','content-type'],size:true,bodyStructure:true,internalDate:true},{uid:true});
        for(const item of batch){
          const header=await simpleParser(item.headers||Buffer.alloc(0));
          const envelope=item.envelope||{};
          const message={id:'hostinger:'+String(item.uid),from:envelope.from?.map(a=>a.name?`${a.name} <${a.address}>`:a.address).join(', ')||'',to:envelope.to?.map(a=>a.address).join(', ')||'',from_addresses:(envelope.from||[]).map(a=>String(a.address).toLowerCase()),to_addresses:[...(envelope.to||[]),...(envelope.cc||[])].map(a=>String(a.address).toLowerCase()),subject:String(envelope.subject||''),date:new Date(item.internalDate||envelope.date).toISOString(),inReplyTo:header.inReplyTo,references:header.references,automatic:Boolean(header.headers.get('auto-submitted')&&header.headers.get('auto-submitted')!=='no'),text:''};
          if(!Object.values(matchHostingerReplies(valid,[message])).some(result=>result.replies.length))continue;
          if(item.size<=1024*1024){
            const body=await client.fetchOne(item.uid,{source:true},{uid:true});
            if(!body?.source)throw Error('Reply body unavailable');
            const parsed=await simpleParser(body.source,{skipHtmlToText:false,skipTextToHtml:true,skipImageLinks:true});
            message.text=String(parsed.text||'[No plain text content]').slice(0,12000);
          }else message.text=await largeReplyText(client,item.uid,item.bodyStructure);
          messages.push(message);
        }
      }
      const results=matchHostingerReplies(valid,messages);
      for(const result of Object.values(results)){result.checked=all.length<=200;result.partial=all.length>200;}
      return results;
    } finally {clearTimeout(deadline);lock?.release();try{await client.logout();}catch{client.close();}}
  };
}
export const hostingerImap=createHostingerImap();
