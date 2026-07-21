import assert from "node:assert/strict";
import { applyAttendanceAutomationResponse, applyDueAttendanceAutomation, getAttendanceAutomationPrompt } from "../src/attendance-automation.js";

const entry = {
  date: "2026-07-21", memberId: "E01", attendance: "Present", morningIn: "10:00",
  lunchOut: "", afternoonIn: "", finalOut: "", breaks: [], personalBreaks: [], automation: {},
};
const at = (time) => ({ date: entry.date, time, iso: `2026-07-21T${time}:00+06:00` });

assert.equal(getAttendanceAutomationPrompt(entry, at("13:58")), null);
assert.equal(getAttendanceAutomationPrompt(entry, at("13:59")).kind, "lunch");

const continuedLunch = applyAttendanceAutomationResponse(entry, at("13:59"), "lunch", "continue").entry;
assert.equal(continuedLunch.automation.lunchDeadline, "14:30");
assert.equal(getAttendanceAutomationPrompt(continuedLunch, at("14:29")).kind, "lunch");
assert.equal(applyDueAttendanceAutomation(continuedLunch, at("14:30")).entry.lunchOut, "14:30");

const automaticLunch = applyDueAttendanceAutomation(entry, at("14:00"));
assert.equal(automaticLunch.action, "Automatic Lunch Break");
assert.equal(automaticLunch.entry.lunchOut, "14:00");

const postLunchEntry = { ...entry, lunchOut: "14:00", afternoonIn: "15:00" };
const overtimePrompt = getAttendanceAutomationPrompt(postLunchEntry, at("19:59"));
assert.equal(overtimePrompt.kind, "checkout");
const continuedOvertime = applyAttendanceAutomationResponse(postLunchEntry, at("19:59"), "checkout", "continue").entry;
assert.equal(continuedOvertime.automation.checkoutDeadline, "20:30");
assert.equal(applyDueAttendanceAutomation(continuedOvertime, at("20:29")), null);
assert.equal(applyDueAttendanceAutomation(continuedOvertime, at("20:30")).entry.finalOut, "20:30");

const openPersonalOut = { ...entry, personalBreaks: [{ start: "19:50", end: "", reason: "Bank", type: "personal" }] };
const checkedOut = applyDueAttendanceAutomation(openPersonalOut, at("20:00")).entry;
assert.equal(checkedOut.finalOut, "20:00");
assert.equal(checkedOut.personalBreaks[0].end, "20:00");

const lateShift = { ...entry, morningIn: "14:05" };
assert.equal(applyDueAttendanceAutomation(lateShift, at("14:06")), null);

console.log("Attendance automation tests passed");
