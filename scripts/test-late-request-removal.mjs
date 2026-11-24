import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const worker=readFileSync(new URL('../src/worker.js',import.meta.url),'utf8');
assert.doesNotMatch(app,/data-late-request|lateCheckInReason|pendingLateRequest/);
const start=worker.indexOf('async function createWorkflowRequest(');
const end=worker.indexOf('\n}',start)+2;
let databaseTouched=false;
const create=vm.runInNewContext('('+worker.slice(start,end)+')',{
  readJson:async request=>request,
  cleanString:value=>String(value||''),
  json:(body,status)=>({body,status}),
});
const response=await create({kind:'late_checkin'},{DB:{prepare(){databaseTouched=true;throw Error('Unexpected database call');}}},{employeeId:'008T'});
assert.equal(response.status,400);
assert.match(response.body.error,/no longer available/);
assert.equal(databaseTouched,false,'obsolete clients cannot create late check-in requests');
assert.match(worker.slice(start,end),/\["correction", "leave"\]/,'leave and correction requests remain available');
assert.match(worker,/item.kind === "correction" \|\| item.kind === "late_checkin"/,'existing request history is preserved for admin review');
console.log('Late check-in request removal passed; other workflows and existing history preserved.');
