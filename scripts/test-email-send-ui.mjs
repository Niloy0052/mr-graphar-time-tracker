import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../email-studio/send.js',import.meta.url),'utf8');
function setup(){
  const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',dataset:{},hidden:false,disabled:false,children:[],showModal(){this.open=true;},close(){this.open=false;},addEventListener(){},replaceChildren(){this.children=[];},append(child){this.children.push(child);}});return nodes.get(id);};
  let calls=0,valid=true,connected=true;
  const context={$:node,crypto,location:{href:'https://office.mrgraphar.com/email-studio/',origin:'https://office.mrgraphar.com'},URL,AbortSignal,GmailConnection:{connected:true,email:'sender@example.com',daily_limit:20},state:{recipient:'client@example.com',sender_name:'Sender',subject:'Test'},document:{createElement:()=>({})},DOMParser:class{parseFromString(){return {querySelectorAll:()=>[],documentElement:{outerHTML:'<p>Test</p>'},body:{textContent:'Test'}};}},template:()=>'<p>Test</p>',refreshGmail:async()=>{context.GmailConnection.connected=connected;},verify:()=>{if(!valid)node('status').textContent='Please add product images.';return valid;},officeMailAction:async path=>{if(path==='/history')return {history:[{status:'accepted',created_at:new Date().toISOString(),recipient:'client@example.com',subject:'<img onerror=alert(1)>',message_id:'mock-id'}]};calls++;return {status:'accepted',message_id:'mock-id'};}};
  vm.createContext(context);vm.runInContext(source,context);
  return {node,context,calls:()=>calls,setValid:value=>valid=value,setConnected:value=>connected=value};
}
let ui=setup();ui.setConnected(false);await ui.node('direct-send').onclick();assert(ui.node('direct-dialog').open);assert.match(ui.node('send-result').textContent,/Not sent/);assert.equal(ui.calls(),0);
ui=setup();ui.setValid(false);await ui.node('direct-send').onclick();assert.match(ui.node('send-result').textContent,/Please add product images/);assert(ui.node('confirm-direct').hidden);assert.equal(ui.calls(),0);
ui=setup();await ui.node('direct-send').onclick();assert.match(ui.node('send-result').textContent,/Nothing sent yet/);assert.equal(ui.calls(),0);await ui.node('confirm-direct').onclick();assert.match(ui.node('send-result').textContent,/Gmail accepted/);assert.match(ui.node('delivery-status').textContent,/mock-id/);await ui.node('confirm-direct').onclick();assert.equal(ui.calls(),1);
ui=setup();ui.context.officeMailAction=async()=>{throw Error('Connection interrupted');};await ui.node('direct-send').onclick();await ui.node('confirm-direct').onclick();assert.match(ui.node('delivery-status').textContent,/Check Gmail Sent/);
ui=setup();await vm.runInContext('refreshSendHistory()',ui.context);assert.equal(ui.node('send-history-list').children[0].textContent.includes('<img onerror=alert(1)>'),true);
console.log('Send UI tests passed: immediate modal, validation feedback, disconnected state, explicit confirmation, duplicate-click guard, success, uncertain failure, safe history text. All sends mocked.');
