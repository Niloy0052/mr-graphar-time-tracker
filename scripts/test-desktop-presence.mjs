import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { isActivelyWorking } from "../src/attendance-automation.js";

const source = readFileSync(new URL("../src/worker.js", import.meta.url), "utf8");
function extract(name) {
  const match = source.match(new RegExp("(?:async )?function " + name + "\\("));
  assert(match, "Missing function: " + name);
  const start = match.index;
  return source.slice(start, source.indexOf("\n}", start) + 2);
}

const date = "2026-12-19";
const now = { date, time: "10:10", iso: date + "T04:10:00.000Z" };
const stale = date + "T04:04:00.000Z";
const base = { date, memberId: "E01", attendance: "Present", morningIn: "09:00", finalOut: "", breaks: [], personalBreaks: [], offlineBreaks: [] };

function mockDB(entry = base, initialSeen = stale, race = false) {
  let saved = JSON.stringify(entry), seen = initialSeen;
  const ops = [];
  const db = {
    prepare(sql) {
      const statement = {
        bind(...args) { this.args = args; return this; },
        async first() { ops.push("read"); return { data_json: saved }; },
        async all() {
          const results = [{ member_id: "E01", data_json: saved, last_seen_at: seen }];
          if (race) seen = now.iso;
          return { results };
        },
        async run() {
          if (sql.startsWith("INSERT INTO desktop_presence")) { ops.push("heartbeat"); seen = this.args[1]; }
          if (sql.startsWith("UPDATE entries")) {
            ops.push("update");
            if (this.args[4] !== saved || (sql.includes("EXISTS") && this.args[6] !== seen)) return { meta: { changes: 0 } };
            saved = this.args[0];
          }
          return { meta: { changes: 1 } };
        },
      };
      return statement;
    },
    async batch() {},
    get entry() { return JSON.parse(saved); },
    get seen() { return seen; },
    ops,
  };
  return db;
}

const context = {
  console, Date, isActivelyWorking, entryIsActivelyWorking: isActivelyWorking,
  sanitizeEntry: (value) => value, historyStatement: () => null,
  formatTimeLabel: (value) => value, automationNow: () => now,
  dhakaDateTime: (value) => {
    const local = new Date(value.getTime() + 6 * 60 * 60 * 1000).toISOString();
    return { date: local.slice(0, 10), time: local.slice(11, 16) };
  },
  captureInterval: () => 20, json: (value) => value,
};
vm.createContext(context);
vm.runInContext(source.match(/const DESKTOP_AUTO_PAUSE_MS = [^;]+;/)[0] + "\n" +
  ["desktopPresenceIsActive", "desktopStatus", "desktopTrackingStatus", "applyDesktopOfflinePauses", "closeDesktopOfflineBreak", "persistAutomatedEntry"].map(extract).join("\n"), context);

const tick = Date.parse(now.iso);
assert.equal(context.desktopPresenceIsActive(new Date(tick - 30_000).toISOString(), tick), true);
assert.equal(context.desktopPresenceIsActive(new Date(tick - 150_000).toISOString(), tick), true);
assert.equal(context.desktopPresenceIsActive(new Date(tick - 299_999).toISOString(), tick), true);
assert.equal(context.desktopPresenceIsActive(new Date(tick - 300_000).toISOString(), tick), false);
assert.equal(context.desktopPresenceIsActive("", tick), false);
assert.equal(context.desktopPresenceIsActive("invalid", tick), false);

const offline = { ...base, offlineBreaks: [{ start: "10:09", end: "", reason: "App Offline", type: "offline" }] };
const db = mockDB(offline);
const status = await context.desktopStatus({ DB: db }, { employeeId: "E01", name: "Test employee" });
assert.equal(db.ops[0], "heartbeat", "Record the live app signal before other attendance work");
assert.equal(db.seen, now.iso);
assert.equal(db.entry.offlineBreaks[0].end, "10:10", "Reconnection must persist the closed offline break, not just change the response");
assert.equal(status.active, true);
assert.equal(status.status, "Monitoring Active");

const paused = { ...base, offlineBreaks: [{ start: "10:00", end: "", reason: "Admin Pause", type: "offline" }] };
const adminDB = mockDB(paused);
const adminStatus = await context.desktopStatus({ DB: adminDB }, { employeeId: "E01" });
assert.equal(adminDB.entry.offlineBreaks[0].end, "", "Reconnection must never end an intentional admin pause");
assert.equal(adminStatus.active, false);
assert.equal(adminStatus.status, "Paused by Admin");

for (const [entry, expected] of [
  [{ ...base, lunchOut: "10:00" }, "Lunch Break"],
  [{ ...base, finalOut: "10:00" }, "Checked Out"],
  [{ ...base, personalBreaks: [{ start: "10:00", end: "", reason: "Personal Out" }] }, "Personal Out"],
]) {
  const otherDB = mockDB(entry);
  const otherStatus = await context.desktopStatus({ DB: otherDB }, { employeeId: "E01" });
  assert.equal(otherStatus.active, false);
  assert.equal(otherStatus.status, expected);
  assert.equal(otherDB.seen, now.iso, "App connectivity and attendance are separate");
}

const genuineOffline = mockDB();
await context.applyDesktopOfflinePauses({ DB: genuineOffline }, now);
assert.equal(genuineOffline.entry.offlineBreaks[0].reason, "App Offline");
assert.equal(genuineOffline.entry.offlineBreaks[0].start, "10:09");

const reconnectedDuringScan = mockDB(base, stale, true);
await context.applyDesktopOfflinePauses({ DB: reconnectedDuringScan }, now);
assert.equal(reconnectedDuringScan.entry.offlineBreaks.length, 0, "Stale automation must not pause a newly reconnected device");

const delay = mockDB(base, date + "T04:07:30.000Z");
await context.applyDesktopOfflinePauses({ DB: delay }, now);
assert.equal(delay.entry.offlineBreaks.length, 0, "Short signal interruptions must not pause attendance");

console.log("Desktop presence regression tests passed: heartbeat, grace period, genuine offline, reconnect, race and manual pauses.");
