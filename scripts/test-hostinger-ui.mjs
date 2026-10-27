import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const nodes=new Map();
function element(){return {value:'',textContent:'',hidden:false,disabled:false,children:[],after(){},append(...children){this.children.push(...children);},setAttribute(){},addEventListener(){},showModal(){this.open=true;},close(){this.open=false;}};}
const node=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};
let saved=false,fail=false;const calls=[];
const publicStatus=()=>({connected:saved,email:saved?'hello@mrgraphar.com':'',available:true,daily_limit:20});
const context={$:node,document:{createElement:element,body:{append(){}}},state:{},dirty:false,draw(){},render(){},GmailConnection:{connected:false},showGmailStatus(){},confirm:()=>true,officeMailAction:async(path,data)=>{
  calls.push({path,data});
  if(path==='/status')return {gmail:{connected:false},hostinger:publicStatus()};
  if(fail)throw Error('Connection failed');
  if(path==='/hostinger/connect')saved=true;
  if(path==='/hostinger/disconnect')saved=false;
  return {hostinger:publicStatus()};
}};
context.window={};vm.createContext(context);vm.runInContext(readFileSync(new URL('../email-studio/hostinger.js',import.meta.url),'utf8'),context);
await new Promise(resolve=>setImmediate(resolve));
node('hostinger-email').value='hello@mrgraphar.com';node('hostinger-password').value='test-secret';
await node('hostinger-form').onsubmit({preventDefault(){}});
assert.equal(calls.filter(c=>c.path==='/send').length,0);
assert.equal(node('hostinger-password').value,'');assert.equal(context.state.sender_email,'hello@mrgraphar.com');assert.equal(vm.runInContext('selectedMailProvider',context),'hostinger');
assert.match(node('hostinger-result').textContent,/No email sent/);
await node('disconnect-hostinger').onclick();assert.equal(saved,false);
fail=true;node('hostinger-password').value='bad-secret';await node('hostinger-form').onsubmit({preventDefault(){}});assert.equal(node('hostinger-password').value,'');assert.match(node('hostinger-result').textContent,/Connection failed/);
console.log('Hostinger connection UI passed: no-send connect, provider selection, password clearing on success/failure and disconnect. Mocked DOM/API.');
