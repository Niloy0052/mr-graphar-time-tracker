import assert from 'node:assert/strict';
import {createHostingerImap,matchHostingerReplies,replyTextPart,largeReplyText} from '../src/hostinger-imap.js';
import {Readable} from 'node:stream';
const structure={type:'multipart/mixed',childNodes:[{type:'image/png',part:'1'},{type:'text/plain',part:'2',disposition:'attachment'},{type:'multipart/alternative',childNodes:[{type:'text/html',part:'3.1'},{type:'text/plain',part:'3.2'}]}]};
assert.equal(replyTextPart(structure).part,'3.2');
assert.equal(replyTextPart({type:'multipart/mixed',childNodes:[{type:'image/png'}]}),null);
const largeClient={async download(uid,part,options){assert.equal(part,'3.2');assert.equal(options.maxBytes,262144);return {meta:{charset:'utf-8'},content:Readable.from([Buffer.from('Thanks — interested!')])};}};
assert.equal(await largeReplyText(largeClient,1,structure),'Thanks — interested!');
assert.equal(await largeReplyText({async download(){return {content:Readable.from(['<p>Hello <b>there</b></p>'])};}},1,{type:'text/html',part:'1'}),'Hello there');
const row={request_id:'send-1',sender:'hello@mrgraphar.com',recipient:'client@example.com',message_id:'<original@mrgraphar.com>',created_at:'2026-10-27T10:00:00Z'};
const reply={id:'reply1',inReplyTo:row.message_id,references:[],from_addresses:['client@example.com'],to_addresses:['hello@mrgraphar.com'],from:'Client <client@example.com>',to:'hello@mrgraphar.com',date:'2026-10-27T10:05:00Z',subject:'Re: Test',text:'<script>unsafe</script> is plain text'};
assert.equal(matchHostingerReplies([row],[reply])['send-1'].replies.length,1);
for(const change of [{inReplyTo:'<wrong@example.com>'},{from_addresses:['someone@example.com']},{to_addresses:['other@mrgraphar.com']},{automatic:true},{date:'2026-10-26T10:00:00Z'}])assert.equal(matchHostingerReplies([row],[{...reply,...change}])['send-1'].replies.length,0);
assert.equal(matchHostingerReplies([row],[{...reply,inReplyTo:'<later@example.com>',references:[row.message_id]},reply])['send-1'].replies.length,1,'References support nested replies and duplicates are removed');
assert.equal(matchHostingerReplies([{...row,message_id:'missing'}],[reply])['send-1'].replies.length,0,'No subject-based guessing');
const calls=[];let options,partial=false,fail=false;
class FakeIMAP{
  constructor(value){options=value;}
  on(){}
  async connect(){calls.push('connect');if(fail)throw Error('test-secret');}
  async getMailboxLock(name,config){calls.push({name,config});return {release(){calls.push('release');}};}
  async search(){return partial?Array.from({length:201},(_,i)=>i+1):[1];}
  async fetchAll(range,query,config){calls.push({range,query,config});return [{uid:1,size:200,envelope:{from:[{address:row.recipient}],to:[{address:row.sender}],subject:'Re: Test'},internalDate:new Date(reply.date),headers:Buffer.from('In-Reply-To: '+row.message_id+'\r\nReferences: '+row.message_id+'\r\n')}];}
  async fetchOne(){return {source:Buffer.from('From: client@example.com\r\nTo: hello@mrgraphar.com\r\nSubject: Re: Test\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nThanks for the example.')};}
  async logout(){calls.push('logout');}
  close(){calls.push('close');}
}
const imap=createHostingerImap(FakeIMAP);
const auth={email:row.sender,password:'test-secret'};
const result=await imap({...auth,rows:[row]});assert.equal(result['send-1'].replies[0].text,'Thanks for the example.');assert.equal(result['send-1'].checked,true);
assert.equal(options.host,'imap.hostinger.com');assert.equal(options.port,993);assert.equal(options.secure,true);assert.equal(options.tls.rejectUnauthorized,true);assert.equal(options.logger,false);assert.deepEqual(calls.find(x=>x.name),{name:'INBOX',config:{readOnly:true}});
const before=calls.filter(x=>x.range).length;await imap({...auth,verifyOnly:true});assert.equal(calls.filter(x=>x.range).length,before,'Enable verifies login but reads no messages');
partial=true;const limited=await imap({...auth,rows:[row]});assert.equal(limited['send-1'].checked,false);assert.equal(limited['send-1'].partial,true);
fail=true;await assert.rejects(()=>imap({...auth,rows:[row]}));assert.equal(calls.at(-1),'logout');
console.log('IMAP tests passed: exact references/addresses/date, no subject guessing or autoreplies, dedupe, read-only INBOX, TLS, plaintext parsing, limits, no-read verification and cleanup. All IMAP mocked.');
