import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const names = ['personalSessions', 'canUndoEntry', 'workEndTime', 'officeHours', 'entryHours', 'workedIntervals'];
const context = vm.createContext({
  localDate: () => '2026-09-06', currentTimeValue: () => '19:00',
  leaveDuration: e => e.leaveDuration, leaveSession: e => e.leaveSession,
  minutesAt: s => s.split(':').reduce((h, m) => +h * 60 + +m),
  timeDifference: (a, b) => (parseInt(b) * 60 + +b.slice(3) - parseInt(a) * 60 - +a.slice(3)) / 60,
  entryBreaks: e => [...(e.personalBreaks || []), ...(e.lunchOut ? [{start:e.lunchOut,end:e.afternoonIn}] : [])],
});
for (const name of names) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf('\n}', start) + 2;
  vm.runInContext(source.slice(start, end), context);
}
const session = {start:'10:00',end:'10:30',reason:'Bank'};
const entry = {date:'2026-09-06',morningIn:'09:00',lunchOut:'13:00',attendance:'Leave',leaveDuration:'half',leaveSession:'afternoon',personalBreaks:[session]};
assert.equal(context.entryHours(entry, true), 3.5);
assert.equal(context.entryHours({...entry, leaveDuration:'full'}, true), 0);
assert.equal(context.entryHours({...entry, lunchOut:''}, true), 0);
assert.equal(context.entryHours({...entry, lunchOut:'', finalOut:'12:00'}, true), 2.5, 'afternoon half-day leave keeps the completed morning shift');
assert.equal(context.entryHours({...entry, attendance:'Present', afternoonIn:'14:00',finalOut:'17:00'}, false), 6.5);
const afternoonShift = {date:'2026-09-06', memberId:'008T',morningIn:'14:00',lunchOut:'14:00',afternoonIn:'14:00',finalOut:'',attendance:'Leave',leaveDuration:'half',leaveSession:'morning',personalBreaks:[]};
assert.equal(context.entryHours(afternoonShift, true), 5, 'morning half-day leave counts the live afternoon shift before checkout');
assert.equal(context.officeHours(afternoonShift, true), 5, 'office and effective work use the same live afternoon endpoint');
assert.equal(context.entryHours(afternoonShift, false), 0, 'live time is not added when active calculation is disabled');
assert.equal(context.entryHours({...afternoonShift,finalOut:'18:00'}, true), 4, 'checkout freezes actual worked time');
assert.equal(context.entryHours({...afternoonShift,personalBreaks:[{start:'15:00',end:'15:30'}]}, true), 4.5, 'completed personal breaks are excluded from half-day work');
assert.equal(context.entryHours({...afternoonShift,personalBreaks:[{start:'18:00',end:''}]}, true), 4, 'active personal break pauses half-day work');
assert.equal(context.entryHours({...afternoonShift,lunchOut:'16:00',afternoonIn:''}, true), 2, 'active lunch pauses half-day work');
assert.equal(context.entryHours({...afternoonShift,date:'2026-09-05'}, true), 0, 'unfinished historical shifts do not run into today');
assert.equal(context.entryHours({...afternoonShift,morningIn:''}, true), 0, 'half-day leave never fabricates work without check-in');
assert.equal(context.entryHours({...afternoonShift,leaveDuration:'full'}, true), 0, 'full-day leave remains excluded');
assert.equal(context.entryHours({...afternoonShift,attendance:'Absent'}, true), 0, 'absence remains excluded');
assert.equal(context.canUndoEntry({...entry,lastUndo:{before:{...entry,personalBreaks:[]}}}), false);
assert.equal(context.canUndoEntry({...entry,lastUndo:{before:{...entry,personalBreaks:[{...session,end:''}]}}}), false);
assert.equal(context.canUndoEntry({...entry,lastUndo:{before:entry}}), true);
assert.equal(context.canUndoEntry({...entry,morningIn:'',lastUndo:{label:'End Lunch Break',before:entry}}), false, 'blank days never show a stale undo action');

const worker = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
const saveStateSource = worker.slice(worker.indexOf('async function saveState('), worker.indexOf('async function saveEmployeeEntry('));
assert.match(saveStateSource, /const allowedEntries = auth\.role === "admin" \? \[\]/, 'stale admin state never bulk-upserts attendance entries');
assert.doesNotMatch(saveStateSource, /SELECT date, member_id, data_json FROM entries/, 'stale admin state never scans and deletes missing attendance entries');
assert.match(saveStateSource, /incoming\.deleteEntryKey/, 'an admin deletion must name one exact attendance entry');
const guard = worker.slice(worker.indexOf('  const personalRecords ='), worker.indexOf('  if (entry.morningIn && !previous.morningIn)'));
const check = (previous, entry) => vm.runInNewContext(guard, {previous,entry,HttpError: class extends Error { constructor(status,message){super(message);this.status=status;} }});
assert.throws(() => check(entry,{...entry,personalBreaks:[]}), {status:409});
assert.throws(() => check(entry,{...entry,personalBreaks:[{...session,end:''}]}), {status:409});
assert.doesNotThrow(() => check({...entry,personalBreaks:[{...session,end:''}]},entry));
assert.doesNotThrow(() => check(entry,entry));
const employeeSaveSource = worker.slice(worker.indexOf('async function saveEmployeeEntry('), worker.indexOf('async function saveAdminEntry('));
assert.match(employeeSaveSource, /morningHalfLeave/, 'morning half-day leave permits the afternoon check-in flow');
assert.match(employeeSaveSource, /entry\.lunchOut = dhakaNow\.time/, 'afternoon check-in creates a zero-length lunch boundary');
const adminLeaveSource = worker.slice(worker.indexOf('async function saveAdminLeave('), worker.indexOf('async function deleteAdminLeave('));
const leaveApplyStart=worker.indexOf('function applyLeaveToEntry(');
const leaveApplyEnd=worker.indexOf('\n}',leaveApplyStart)+2;
const applyLeaveToEntry=vm.runInNewContext('('+worker.slice(leaveApplyStart,leaveApplyEnd)+')');
const leaveOptions={leaveType:'Casual Leave',leaveDuration:'half',leaveSession:'afternoon',leaveReason:'Half day',now:'2026-09-06T07:00:00Z',fallbackEnd:'13:00'};
assert.equal(applyLeaveToEntry({...entry,lunchOut:'12:30'},leaveOptions).finalOut,'12:30','afternoon leave preserves the saved morning endpoint');
assert.equal(applyLeaveToEntry({...entry,lunchOut:''},leaveOptions).finalOut,'13:00','afternoon leave closes at the recorded leave time when no lunch punch exists');
assert.equal(applyLeaveToEntry({...entry,finalOut:'12:15'},leaveOptions).finalOut,'12:15','existing checkout is never replaced');
const morningLeave=applyLeaveToEntry(afternoonShift,{...leaveOptions,leaveSession:'morning'});
assert.equal(morningLeave.morningIn,'14:00','morning leave preserves the worked afternoon check-in');
assert.equal(morningLeave.finalOut,'','morning leave does not close the active worked session');
assert.equal(context.entryHours(morningLeave,true),5,'server half-day leave records count live in the client');

const overtimeContext = vm.createContext({
  DAILY_OVERTIME_THRESHOLD_HOURS: 8,
  entryHours: () => 10,
  lateArrivalMinutes: () => 90,
  lunchLateMinutes: () => 30,
  Math,
});
for (const name of ['rawOvertimeEntryHours', 'combinedLateMinutes', 'overtimeEntryHours', 'netLateMinutes']) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf('\n}', start) + 2;
  vm.runInContext(source.slice(start, end), overtimeContext);
}
assert.equal(overtimeContext.overtimeEntryHours({}, false), 2, 'overtime remains after 8 effective hours');
assert.equal(overtimeContext.netLateMinutes({}, false), 120, 'late remains separate from overtime');

const balancedContext = vm.createContext({
  DAILY_OVERTIME_THRESHOLD_HOURS: 8,
  entryHours: entry => entry.hours,
  officeDay: () => ({closed:false}),
  leaveDuration: entry => entry.leaveDuration,
  state: {entries:{}},
  Math, Map, Object,
});
for (const name of ['requiredEntryHours', 'balancedOvertimeForEntries', 'balancedOvertimeThroughEntry']) {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf('\n}', start) + 2;
  vm.runInContext(source.slice(start, end), balancedContext);
}
const presentDay = (date, hours) => ({date, hours, morningIn:'09:00', finalOut:'19:00', attendance:'Present'});
assert.equal(balancedContext.balancedOvertimeForEntries([presentDay('2026-09-01', 7), presentDay('2026-09-02', 10)]), 1, 'a short day offsets a longer day in the same month');
assert.equal(balancedContext.balancedOvertimeForEntries([presentDay('2026-09-01', 7), presentDay('2026-09-02', 9)]), 0, 'hours must exceed the monthly required total');
assert.equal(balancedContext.balancedOvertimeForEntries([presentDay('2026-08-31', 10), presentDay('2026-09-01', 7)]), 2, 'overtime balance resets for each month');
balancedContext.state.entries = {previous: {...presentDay('2026-09-01', 12.67), memberId:'003'}};
assert.equal(balancedContext.balancedOvertimeThroughEntry({...presentDay('2026-09-02', 3), finalOut:'', memberId:'003'}, true), 0, 'live overtime stays hidden before today reaches eight hours');
balancedContext.state.entries = {previous: {...presentDay('2026-09-01', 7), memberId:'003'}};
assert.equal(balancedContext.balancedOvertimeThroughEntry({...presentDay('2026-09-02', 10), finalOut:'', memberId:'003'}, true), 1, 'live overtime applies the earlier shortfall after eight hours');
assert.equal(balancedContext.balancedOvertimeThroughEntry({date:'2026-09-03', memberId:'003', attendance:'Pending', morningIn:''}, true), 0, 'a day without check-in never displays earlier monthly overtime as live overtime');

const leaveLimitContext = vm.createContext({ YEARLY_LEAVE_LIMIT: 10, localDate: () => '2026-09-16', Math, Number, String });
{
  const name = 'annualLeaveLimit';
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf('\n}', start) + 2;
  vm.runInContext(source.slice(start, end), leaveLimitContext);
}
assert.equal(leaveLimitContext.annualLeaveLimit({joinDate:'2026-01-10'}, '2026'), 10, 'January join receives the full yearly allowance');
assert.equal(leaveLimitContext.annualLeaveLimit({joinDate:'2026-07-10'}, '2026'), 5, 'mid-year join receives five leave days');
assert.equal(leaveLimitContext.annualLeaveLimit({joinDate:'2026-12-10'}, '2026'), 1, 'December join receives one leave day');
assert.equal(leaveLimitContext.annualLeaveLimit({joinDate:'2025-12-10'}, '2026'), 10, 'later employment years receive the full allowance');
assert.equal(leaveLimitContext.annualLeaveLimit({joinDate:''}, '2026'), 10, 'missing joining dates keep the full allowance until completed');
console.log('Personal Out protection and half-day work calculations passed');
