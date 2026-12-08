import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(match=>match[1]));
for(const match of app.matchAll(/el\("([^"]+)"\)\.addEventListener/g)){
  assert(ids.has(match[1]),`Event target ${match[1]} must exist in index.html`);
}
assert.doesNotMatch(app,/sidebarCollapseButton|setSidebarCollapsed/,'removed sidebar controls must not crash event binding');
assert.match(html,/app\.js\?v=20261208-startup-recovery/,'updated script gets a new cache identity');
assert.match(app,/initializeApp\(\)\.catch\(showStartupFailure\)/,'startup errors must leave an actionable recovery screen');

const start=app.indexOf('function showStartupFailure(');
const end=app.indexOf('\n}',start)+2;
const message={textContent:''},spinner={hidden:false},children=[];
const loading={hidden:true,querySelector:selector=>selector==='i'?spinner:message,append:child=>children.push(child)};
let reloads=0;
const context={console:{error(){}},el:id=>id==='appLoading'?loading:children.find(child=>child.id===id),
  document:{createElement:()=>({addEventListener(_name,handler){this.click=handler;}})},window:{location:{reload(){reloads++;}}}};
const show=vm.runInNewContext('('+app.slice(start,end)+')',context);
show(Error('Missing button'));
assert.equal(loading.hidden,false);
assert.equal(spinner.hidden,true);
assert.match(message.textContent,/saved attendance has not been deleted/);
assert.equal(children[0].textContent,'Retry loading');
children[0].click();assert.equal(reloads,1);
show(Error('Retry failure'));assert.equal(children.length,1,'retry control does not duplicate');
console.log('Startup recovery passed: event targets, cache identity, visible failure and safe retry.');
