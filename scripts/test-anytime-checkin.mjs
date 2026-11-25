import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const worker=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.doesNotMatch(app,/checkInWindowClosed|Check-In Closed|Check In closed at|Check-in Closes/);
assert.doesNotMatch(worker,/Employee Check In closed at|timeToMinutes\(officeDay\.checkInCutoff\)/);
assert.doesNotMatch(html,/Check In closes at 9:20/);
assert.match(app,/Check-in Access<\/span><strong>Any time/);
for(const name of ['saveState','saveEmployeeEntry']){
 const start=worker.indexOf('async function '+name+'('),end=worker.indexOf('\n}',start)+2;
 const body=worker.slice(start,end);
 assert.match(body,/officeDay\.closed/,'office closures remain protected');
 assert.match(body,/entry\.morningIn = dhakaNow\.time/,'check-in uses actual server time');
}
// Exercise the real client handler at times after the former cutoff.
const start=app.indexOf('async function markPunch('),end=app.indexOf('\n}',start)+2;
const handler=app.slice(start,end);
for(const time of ['09:21','10:14','14:30','19:30','23:59']){
 const notices=[];let saved=null;
 const context={selectedSelfMemberId:'008T',punchActionBusy:false,localDate:()=> '2026-11-25',entryKey:(d,id)=>d+'_'+id,clone:structuredClone,
  getEntry:()=>({date:'2026-11-25',memberId:'008T',attendance:'Pending',morningIn:'',breaks:[],personalBreaks:[]}),
  lunchSession:()=>null,personalSessions:()=>[],officeDay:()=>({closed:false,cutoff:'09:20'}),currentTimeValue:()=>time,
  leaveDuration:()=> 'full',leaveSession:()=>'',showToast:text=>notices.push(text),renderSelfCheckin(){},rememberUndo(){},
  state:{entries:{}},saveOwnEntry:async entry=>{saved=entry;},reloadSecureData:async()=>{},render(){},reportSubmitted:()=>false,
  Date,Math,JSON,console};
 // Stop after the gate checks; the actual persistence is separately guarded above.
 const prefix=handler.slice(0,handler.indexOf('  if (key === "lunchOut"'))+'\nreturn "allowed";\n}';
 const mark=vm.runInNewContext('('+prefix+')',context);
 assert.equal(await mark('morningIn'),'allowed',time+' allows direct check-in');
 assert.deepEqual(notices,[]);
 context.officeDay=()=>({closed:true,name:'Holiday'});
 assert.equal(await mark('morningIn'),undefined,'holiday gate is preserved');
 assert.match(notices[0],/closed today/);
}
console.log('Any-time check-in tests passed; server time, holiday checks and late-request removal preserved.');
