import assert from "node:assert/strict";
import { applyAttendanceAutomationResponse, applyDueAttendanceAutomation, getAttendanceAutomationPrompt } from "../src/attendance-automation.js";

const entry = {
  date: "2026-07-21", memberId: "E01", attendance: "Present", morningIn: "10:00",
  lunchOut: "", afternoonIn: "", finalOut: "", breaks: [], personalBreaks: [], automation: {},
};
const at = (time) => ({ date: entry.date, time, iso: `2026-07-21T${time}:00+06:00` });

assert.equal(getAttendanceAutomationPrompt(entry, at("13:54")), null);
assert.equal(getAttendanceAutomationPrompt(entry, at("13:55")).kind, "lunch");

const continuedLunch = applyAttendanceAutomationResponse(entry, at("13:55"), "lunch", "continue").entry;
assert.equal(continuedLunch.automation.lunchDeadline, "14:30");
assert.equal(getAttendanceAutomationPrompt(continuedLunch, at("14:24")), null);
assert.equal(getAttendanceAutomationPrompt(continuedLunch, at("14:29")).kind, "lunch");
assert.equal(applyDueAttendanceAutomation(continuedLunch, at("14:30")).entry.lunchOut, "14:30");

const automaticLunch = applyDueAttendanceAutomation(entry, at("14:00"));
assert.equal(automaticLunch.action, "Automatic Lunch Break");
assert.equal(automaticLunch.entry.lunchOut, "14:00");

const postLunchEntry = { ...entry, lunchOut: "14:00", afternoonIn: "15:00" };
assert.equal(getAttendanceAutomationPrompt(postLunchEntry, at("19:59")), null);
assert.equal(applyDueAttendanceAutomation(postLunchEntry, at("20:30")), null);

const openPersonalOut = { ...entry, personalBreaks: [{ start: "19:50", end: "", reason: "Bank", type: "personal" }] };
assert.equal(applyDueAttendanceAutomation(openPersonalOut, at("20:00")), null);

const lateShift = { ...entry, morningIn: "14:05" };
assert.equal(applyDueAttendanceAutomation(lateShift, at("14:06")), null);

console.log("Attendance automation tests passed");
