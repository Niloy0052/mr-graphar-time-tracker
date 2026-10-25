import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../email-studio/send.js',import.meta.url),'utf8');
function setup(){
  const element=()=>({textContent:'',value:'',dataset:{},attributes:{},setAttribute(key,value){this.attributes[key]=value;},removeAttribute(key){delete this.attributes[key];},focus(){},classList:{toggle(){},add(){},remove(){}},hidden:false,disabled:false,children:[],showModal(){this.open=true;},close(){this.open=false;},addEventListener(){},replaceChildren(...children){this.children=[...children];},append(...children){this.children.push(...children);},set innerHTML(value){this._innerHTML=value;this.parts={'.history-main':element(),'.history-title':element(),'.history-meta':element(),'.history-state':element(),'.tracker-client b':element(),'.tracker-client strong':element(),'.tracker-client small':element(),'.tracker-subject':element(),'.tracker-date':element(),'span':element(),'b':element(),'strong':element(),'small':element(),'p':element(),'time':element(),'div':element()};},get innerHTML(){return this._innerHTML||'';},querySelector(selector){return this.parts?.[selector]||null;}});
  const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};node('history-filter').value='all';
  let calls=0,valid=true,connected=true;
  const context={$:node,crypto,setTimeout(){},setInterval(){},location:{href:'https://office.mrgraphar.com/email-studio/',origin:'https://office.mrgraphar.com'},URL,AbortSignal,GmailConnection:{connected:true,email:'sender@example.com',daily_limit:20},state:{recipient:'client@example.com',sender_name:'Sender',subject:'Test'},document:{createElement:element,querySelectorAll:()=>[],querySelector:()=>null},DOMParser:class{parseFromString(){return {querySelectorAll:()=>[],documentElement:{outerHTML:'<p>Test</p>'},body:{textContent:'Test'}};}},template:()=>'<p>Test</p>',refreshGmail:async()=>{context.GmailConnection.connected=connected;},verify:()=>{if(!valid)node('status').textContent='Please add product images.';return valid;},officeMailAction:async path=>{if(path.startsWith('/history'))return {tracking:true,history:[{request_id:'mock-request',status:'accepted',created_at:new Date().toISOString(),recipient:'client@example.com',subject:'<img onerror=alert(1)>',message_id:'mock-id'}]};calls++;return {status:'accepted',message_id:'mock-id'};}};
  vm.createContext(context);vm.runInContext(source,context);
  return {node,context,calls:()=>calls,setValid:value=>valid=value,setConnected:value=>connected=value};
}
let ui=setup();ui.setConnected(false);await ui.node('direct-send').onclick();assert(ui.node('direct-dialog').open);assert.match(ui.node('send-result').textContent,/Not sent/);assert.equal(ui.calls(),0);
ui=setup();ui.setValid(false);await ui.node('direct-send').onclick();assert.match(ui.node('send-result').textContent,/Please add product images/);assert(ui.node('confirm-direct').hidden);assert.equal(ui.calls(),0);
ui=setup();await ui.node('direct-send').onclick();assert.match(ui.node('send-result').textContent,/Nothing sent yet/);assert.equal(ui.calls(),0);await ui.node('confirm-direct').onclick();assert.match(ui.node('direct-title').textContent,/Email sent successfully/);assert.match(ui.node('send-result').textContent,/handed to Gmail successfully/);assert.match(ui.node('delivery-status').textContent,/track replies/);assert.equal(ui.node('done-direct').hidden,false);await ui.node('confirm-direct').onclick();assert.equal(ui.calls(),1);
ui=setup();ui.context.officeMailAction=async()=>{throw Error('Connection interrupted');};await ui.node('direct-send').onclick();await ui.node('confirm-direct').onclick();assert.match(ui.node('delivery-status').textContent,/Check Gmail Sent/);
ui=setup();await vm.runInContext('refreshSendHistory()',ui.context);const historySummary=ui.node('send-history-list').children[0].children[0];assert.equal(historySummary.querySelector('.tracker-subject').textContent.includes('<img onerror=alert(1)>'),true);assert(!historySummary.innerHTML.includes('<img onerror=alert(1)>'));
assert.equal(historySummary.querySelector('.history-state').textContent,'Not checked');
assert.equal(ui.node('history-count').textContent,'1 of 1 emails');
assert.equal(ui.node('refresh-history').disabled,false);
await vm.runInContext('refreshSendHistory()',ui.context);
assert.equal(ui.node('send-history-list').children[0].children[0],historySummary,'Background sync preserves existing editor DOM');
assert.equal(vm.runInContext("historyState({status:'accepted',thread_id:'t',reply_count:0,created_at:new Date().toISOString()})",ui.context),'waiting');
assert.equal(vm.runInContext("historyState({status:'accepted',thread_id:'t',reply_count:0,tracking_error:'timeout',created_at:new Date().toISOString()})",ui.context),'sent');
assert.equal(vm.runInContext("historyState({status:'accepted',stage:'completed',reply_count:2})",ui.context),'completed');
console.log('Send UI tests passed: immediate modal, validation feedback, disconnected state, explicit confirmation, duplicate-click guard, success, uncertain failure, safe history text. All sends mocked.');
