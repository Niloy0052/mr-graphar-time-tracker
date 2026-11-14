const STORAGE_KEY = "shomoy-office-tracker-v5";
const LEGACY_STORAGE_KEY = "shomoy-office-tracker-v4";
const SESSION_KEY = "shomoy-session-v1";
const TEST_RECORDS_RESET_KEY = "shomoy-test-records-reset-20260719-v1";
const TIME_ZONE = "Asia/Dhaka";
const API_MODE = location.protocol === "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1";
const CHECK_IN_CUTOFF = "09:20";
const LEGACY_OFFICE_START = "10:00";
const LEGACY_CHECK_IN_CUTOFF = "10:20";
const LUNCH_START_TIME = "14:00";
const LEGACY_LUNCH_BREAK_LIMIT_MINUTES = 120;
const CURRENT_LUNCH_BREAK_LIMIT_MINUTES = 80;
const OFFICE_RULE_EFFECTIVE_DATE = "2026-08-06";
const DAILY_OVERTIME_THRESHOLD_HOURS = 8;
const YEARLY_LEAVE_LIMIT = 10;
const COLORS = ["#0080ff", "#32cd32", "#006fdc", "#22b82a", "#3499ff", "#189b21", "#0064c8", "#51d751", "#228dde", "#26ad2c"];
const DEFAULT_EMPLOYEE_NAMES = ["Niloy", "Shipto", "Ornob", "Tonmoy", "Nondo", "Srabonti", "Sanjida", "Roudra", "Munna", "CEO"];
const EMPLOYEE_ACCOUNT_CODES = {
  E01: "003",
  E02: "006",
  E03: "005",
  E04: "004",
  E05: "008T",
  E06: "011T",
  E07: "012T",
  E08: "013T",
  E09: "",
  E10: "001",
};

const pad = (value) => String(value).padStart(2, "0");
const accountCode = (memberOrId) => {
  const id = typeof memberOrId === "string" ? memberOrId : memberOrId?.id;
  if (id === "E09") return "";
  return (typeof memberOrId === "object" && memberOrId?.accountCode) || EMPLOYEE_ACCOUNT_CODES[id] || id || "";
};
const memberCodePrefix = (memberOrId) => accountCode(memberOrId) ? `${accountCode(memberOrId)} · ` : "";
const normalizedMemberName = (id, name) => id === "E04" && /^Tanmoy$/i.test(name || "") ? "Tonmoy" : name;
const displayMember = (member) => member ? ({ ...member, name: normalizedMemberName(member.id, member.name), accountCode: accountCode(member.id) }) : member;
const normalizeMembers = () => {
  if (!state?.members) return;
  state.members = state.members.map(displayMember);
};
const memberSearchText = (member) => `${member.name} ${member.id} ${accountCode(member)}`.toLowerCase();
function dhakaParts(date = new Date()) {
  return Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
}
const localDate = (date = new Date()) => { const parts = dhakaParts(date); return `${parts.year}-${parts.month}-${parts.day}`; };
const currentMonth = () => localDate().slice(0, 7);
const clone = (value) => JSON.parse(JSON.stringify(value));
const formatDhakaTime = (date = new Date()) => date.toLocaleTimeString("en-US", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
const formatDhakaClock = (date = new Date()) => date.toLocaleTimeString("en-US", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", second: "2-digit" });
const formatDhakaDate = (date = new Date(), options = {}) => date.toLocaleDateString("en-US", { timeZone: TIME_ZONE, ...options });
function formatStoredDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return formatDhakaDate(new Date(Date.UTC(year, month - 1, day, 6)), { day: "2-digit", month: "short", year: "numeric" });
}
function formatMonthCellDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return formatDhakaDate(new Date(Date.UTC(year, month - 1, day, 6)), { day: "2-digit", month: "short" });
}
function formatMonthName(value) {
  const [year, month] = value.split("-").map(Number);
  return formatDhakaDate(new Date(Date.UTC(year, month - 1, 1, 6)), { month: "long", year: "numeric" });
}

function defaultState() {
  const members = Array.from({ length: DEFAULT_EMPLOYEE_NAMES.length }, (_, i) => displayMember({ id: `E${pad(i + 1)}`, name: DEFAULT_EMPLOYEE_NAMES[i], color: COLORS[i], photo: "" }));
  const entries = {};
  return { members, entries, normalHours: 8, officeStart: "09:00", officeEnd: "19:00", weeklyOffDays: ["5"], appPresence: {} };
}

let state;
try {
  if (API_MODE) throw new Error("Use server state");
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY) || "{}");
  state = { ...defaultState(), ...saved };
  state.members = Array.from({ length: DEFAULT_EMPLOYEE_NAMES.length }, (_, index) => {
    const existing = state.members[index];
    if (!existing) return defaultState().members[index];
    const genericName = /^(Employee|Member)\s+\d+$/i.test(existing.name || "");
    return displayMember({ ...existing, id: `E${pad(index + 1)}`, name: genericName ? DEFAULT_EMPLOYEE_NAMES[index] : existing.name, pin: existing.pin || "1234", color: existing.color || COLORS[index], photo: existing.photo || "" });
  });
  Object.values(state.entries || {}).forEach((entry) => {
    if (/^M\d{2}$/.test(entry.memberId)) entry.memberId = entry.memberId.replace("M", "E");
  });
  state.entries = Object.values(state.entries || {}).reduce((entries, entry) => {
    entries[`${entry.date}_${entry.memberId}`] = entry;
    return entries;
  }, {});
}
catch { state = defaultState(); }

if (!API_MODE && state.officeStart === "10:00") state.officeStart = "09:00";

if (!API_MODE && localStorage.getItem(TEST_RECORDS_RESET_KEY) !== "done") {
  state.entries = {};
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  localStorage.setItem(TEST_RECORDS_RESET_KEY, "done");
}

let session = null;
if (!API_MODE) {
  try { session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch { session = null; }
}

let workflow = { requests: [], holidays: [], weeklyOffDays: ["5"] };
const FORCED_WORKING_DAYS = new Set(["2026-10-16"]);
let knownPendingRequestIds = new Set();
let requestNotificationsReady = false;
let attendanceAutomationPrompt = null;
let attendanceAutomationBusy = false;
let attendanceAutomationCountdownTimer = null;
let businessData = { expenses: [], subscriptions: [], budgets: [], expenseHistory: [] };
let workNotes = [];
let complaintData = [];
let lastComplaintRefresh = 0;
let editingWorkNoteId = null;
let activeWorkNoteFilter = "All";
let activeWorkReportMode = "daily";
let activeLeaveMode = "overview";
let selectedLeaveMemberId = null;
let activeExpenseTab = "daily";
let activeSubscriptionServiceKey = "";
const checkinDrafts = { work: {}, personalReason: "", lateReason: "", lunchReturnReason: "" };
const TYPING_FOCUS_IDS = new Set(["personalReason", "lateCheckInReason", "lateLunchReturnReason", "selfWorkReport"]);

const el = (id) => document.getElementById(id);
function captureTypingFocus() {
  const active = document.activeElement;
  if (!active?.id || !TYPING_FOCUS_IDS.has(active.id)) return () => {};
  const id = active.id;
  const start = active.selectionStart;
  const end = active.selectionEnd;
  return () => {
    const target = el(id);
    if (!target || target.disabled) return;
    target.focus({ preventScroll: true });
    if (typeof target.setSelectionRange === "function" && Number.isInteger(start) && Number.isInteger(end)) {
      const max = String(target.value || "").length;
      target.setSelectionRange(Math.min(start, max), Math.min(end, max));
    }
  };
}
function refreshIcons() {
  if (window.lucide?.createIcons) window.lucide.createIcons();
}
function pendingRequestNotificationCount() {
  return (workflow.requests || []).filter((item) => item.status === "Pending").length;
}
function complaintNotificationCount() {
  return isAdmin()
    ? complaintData.filter((item) => item.status === "Submitted").length
    : complaintData.filter((item) => item.adminUpdatedAt && item.adminUpdatedAt > (localStorage.getItem(complaintSeenKey()) || "")).length;
}
function renderCommunicationNotification() {
  const count = pendingRequestNotificationCount() + complaintNotificationCount();
  document.querySelectorAll("[data-communication-notification-badge]").forEach((badge) => {
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count === 0;
    badge.setAttribute("aria-label", `${count} communication notification${count === 1 ? "" : "s"}`);
  });
}
function renderRequestNotification(announce = false) {
  const pending = (workflow.requests || []).filter((item) => item.status === "Pending");
  const currentIds = new Set(pending.map((item) => String(item.id)));
  const newRequests = requestNotificationsReady ? pending.filter((item) => !knownPendingRequestIds.has(String(item.id))) : [];
  const badges = document.querySelectorAll("[data-request-notification-badge]");
  badges.forEach((badge) => {
    badge.textContent = pending.length > 99 ? "99+" : String(pending.length);
    badge.hidden = pending.length === 0;
    badge.setAttribute("aria-label", `${pending.length} pending request${pending.length === 1 ? "" : "s"}`);
    if (newRequests.length) {
      badge.classList.remove("has-new");
      void badge.offsetWidth;
      badge.classList.add("has-new");
    }
  });
  if (announce && newRequests.length) {
    const latest = newRequests[0];
    const sender = latest.employee_name || memberById(latest.employee_id)?.name || "An employee";
    showToast(newRequests.length === 1 ? `New request from ${sender}` : `${newRequests.length} new employee requests`);
  }
  knownPendingRequestIds = currentIds;
  requestNotificationsReady = true;
  renderCommunicationNotification();
}

function officeNoticeIdentity() {
  const notice = String(workflow.officeNotice || "").trim();
  if (!notice) return "";
  return String(workflow.officeNoticeUpdatedAt || notice);
}

function officeNoticeSeenKey() {
  return `mr-graphar-office-notice-seen:${session?.memberId || "employee"}`;
}

function renderNoticeNotification() {
  const badge = el("noticeNotificationBadge");
  if (!badge) return;
  const identity = officeNoticeIdentity();
  const unseen = Boolean(!isAdmin() && identity && localStorage.getItem(officeNoticeSeenKey()) !== identity);
  badge.hidden = !unseen;
  badge.setAttribute("aria-hidden", unseen ? "false" : "true");
  badge.parentElement?.setAttribute("aria-label", unseen ? "Office Notice, unread notification" : "Office Notice");
}

function markOfficeNoticeSeen() {
  const identity = officeNoticeIdentity();
  if (identity && !isAdmin()) localStorage.setItem(officeNoticeSeenKey(), identity);
  renderNoticeNotification();
}

const pageTitles = { checkin: "Time Clock", notices: "Office Notice", reports: "Monthly Timesheet", lateoverview: "Late & Overtime", workreports: "Daily Work Reports", captures: "Work Screenshots", inputactivity: "Keyboard & Mouse Activity", leave: "Leave Register", schedule: "Office Schedule", account: "My Account", requests: "Requests", complaints: "Complaint Box", overview: "Today's Office", attendance: "Daily Report", expenses: "Expenses", subscriptions: "Subscription Access" };
pageTitles.emailstudio = "Email Studio";
let selectedSelfMemberId = null;
let punchActionBusy = false;
let pendingReportScreenshots = [];
let birthdayReminderShownFor = "";
const avatarInitials = (name) => name.trim().split(/\s+/).slice(0, 2).map((p) => p[0] || "").join("").toUpperCase();
const entryKey = (date, memberId) => `${date}_${memberId}`;
const getEntry = (date, memberId) => state.entries[entryKey(date, memberId)] || { date, memberId, morningIn: "", lunchOut: "", afternoonIn: "", finalOut: "", attendance: "Pending", work: "", completedWork: "", ongoingWork: "", workStatus: "In Progress", notes: "", reportSubmittedAt: "", leaveType: "", leaveReason: "", lateLunchAttemptAt: "", lateLunchAttemptedAt: "", offlineBreaks: [] };
let saveQueue = Promise.resolve();
async function apiFetch(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(path, {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
      signal: options.signal || controller.signal,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "The server could not complete this request.");
    return payload;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Server took too long to respond. Please refresh and try again.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
async function apiUpload(path, formData) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(path, { method: "POST", body: formData, credentials: "same-origin", signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "The server could not upload these files.");
    return payload;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Screenshot upload took too long. Please try again.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
async function refreshWorkflowData() {
  if (!session) return;
  if (!API_MODE) { workflow = { requests: [], holidays: [], weeklyOffDays: ["5"], ...(state.workflow || workflow) }; return; }
  workflow = await apiFetch("/api/workflow");
  workflow.requests = workflow.requests || [];
  workflow.holidays = workflow.holidays || [];
  state.weeklyOffDays = workflow.weeklyOffDays || ["5"];
}
async function refreshLoginExtras() {
  const activeSession = session;
  const results = await Promise.allSettled([refreshWorkflowData(), refreshBusinessData(), refreshComplaintData()]);
  if (!session || session !== activeSession) return;
  renderAll();
  refreshIcons();
  const coreDataFailed = results.slice(0, 2).some((result) => result.status === "rejected");
  if (coreDataFailed) showToast("Signed in. Some office data could not load; please refresh to retry.");
  if (results[2].status === "rejected") console.warn("Complaint data refresh skipped", results[2].reason?.message || results[2].reason);
}
async function reloadSecureData() {
  if (API_MODE) {
    const result = await apiFetch("/api/session");
    if (result.session) { session = result.session; state = result.state; normalizeMembers(); }
    await refreshWorkflowData();
  }
  renderAll();
}
async function sendWorkflowRequest(payload) {
  if (!API_MODE) {
    workflow.requests.unshift({ id: Date.now(), employee_id: session?.memberId, employee_name: memberById(session?.memberId)?.name, status: "Pending", created_at: new Date().toISOString(), ...payload, date_from: payload.dateFrom, date_to: payload.dateTo || payload.dateFrom, request_type: payload.requestType || "", requested_time: payload.requestedTime || currentTimeValue(), leave_type: payload.leaveType || "" });
    state.workflow = workflow; saveState(); renderAll(); return;
  }
  await apiFetch("/api/requests", { method: "POST", body: JSON.stringify(payload) });
  await refreshWorkflowData();
  renderAll();
}
function saveState() {
  if (!API_MODE) { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); return; }
  const snapshot = clone(state);
  saveQueue = saveQueue.then(() => apiFetch("/api/state", { method: "PUT", body: JSON.stringify(snapshot) })).catch((error) => showToast(error.message));
}
async function saveOwnEntry(entry, action, reason = "") {
  if (!API_MODE) { saveState(); return entry; }
  await saveQueue;
  const result = await apiFetch("/api/employee/entry", { method: "PUT", body: JSON.stringify({ entry, action, reason }) });
  if (result.entry) state.entries[entryKey(result.entry.date, result.entry.memberId)] = result.entry;
  return result.entry || entry;
}
const isAdmin = () => session?.role === "admin";
const visibleMembers = () => isAdmin() ? state.members : state.members.filter((member) => member.id === session?.memberId);

function timeDifference(start, end) {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  let minutes = eh * 60 + em - (sh * 60 + sm);
  if (minutes < 0) minutes += 1440;
  return minutes / 60;
}

function lunchSession(entry) {
  if (entry.lunchOut) return { start: entry.lunchOut, end: entry.afternoonIn || "", reason: "Lunch Break", type: "lunch" };
  return (entry.breaks || []).find((item) => item.reason === "Lunch Break") || null;
}

function personalSessions(entry) {
  const saved = Array.isArray(entry.personalBreaks) ? entry.personalBreaks : [];
  const legacy = (entry.breaks || []).filter((item) => item.reason !== "Lunch Break");
  return [...saved, ...legacy];
}

function personalTimeDetails(entry) {
  return personalSessions(entry).map((item) => `Out ${formatPunchTime(item.start)} → ${item.end ? `Back ${formatPunchTime(item.end)}` : "Not returned"}`).join(" · ") || "Not started";
}

function canUndoEntry(entry) {
  return Boolean(entry.morningIn && entry.lastUndo?.before) && JSON.stringify(personalSessions(entry)) === JSON.stringify(personalSessions(entry.lastUndo.before));
}

function offlineSessions(entry) {
  return Array.isArray(entry.offlineBreaks) ? entry.offlineBreaks : [];
}

function entryBreaks(entry) {
  const lunch = lunchSession(entry);
  return [...(lunch ? [lunch] : []), ...personalSessions(entry), ...offlineSessions(entry)];
}

function breakHours(entry, includeActive = false) {
  return entryBreaks(entry).reduce((sum, item) => {
    const end = item.end || (includeActive && entry.date === localDate() ? currentTimeValue() : "");
    return sum + timeDifference(item.start, end);
  }, 0);
}

function lunchHours(entry, includeActive = false) {
  const lunch = lunchSession(entry);
  if (!lunch) return 0;
  const end = lunch.end || (includeActive && entry.date === localDate() ? currentTimeValue() : "");
  return timeDifference(lunch.start, end);
}

function personalHours(entry, includeActive = false) {
  return personalSessions(entry).reduce((sum, item) => {
    const end = item.end || (includeActive && entry.date === localDate() ? currentTimeValue() : "");
    return sum + timeDifference(item.start, end);
  }, 0);
}

function workEndTime(entry, includeActive = false) {
  if (entry.finalOut) return entry.finalOut;
  // Morning half-day leave must not stop the worked afternoon's live timer.
  // Afternoon leave still ends at the saved morning-shift boundary.
  if (entry.attendance === "Leave") {
    if (leaveDuration(entry) !== "half") return "";
    if (leaveSession(entry) === "afternoon") return entry.lunchOut || "";
  }
  return includeActive && entry.date === localDate() ? currentTimeValue() : "";
}

function officeHours(entry, includeActive = false) {
  if (!entry.morningIn || entry.attendance === "Absent" || (entry.attendance === "Leave" && leaveDuration(entry) !== "half")) return 0;
  const end = workEndTime(entry, includeActive);
  return end ? timeDifference(entry.morningIn, end) : 0;
}

function entryHours(entry, includeActive = false) {
  return workedIntervals(entry, includeActive).reduce((total, interval) => total + timeDifference(interval.start, interval.end), 0);
}

function reportableHours(entry) {
  return entryHours(entry, entry.date === localDate());
}

function reportableBreakHours(entry) {
  return breakHours(entry, entry.date === localDate());
}

function overlapHours(start, end, windowStart, windowEnd) {
  if (!start || !end) return 0;
  const from = Math.max(minutesAt(start), minutesAt(windowStart));
  const to = Math.min(minutesAt(end), minutesAt(windowEnd));
  return Math.max(0, to - from) / 60;
}

function workedIntervals(entry, includeActive = false) {
  if (!entry?.morningIn || entry.attendance === "Absent" || (entry.attendance === "Leave" && leaveDuration(entry) !== "half")) return [];
  const end = workEndTime(entry, includeActive);
  if (!end) return [];
  let intervals = [{ start: entry.morningIn, end }];
  const exclusions = [...entryBreaks(entry)];
  exclusions.forEach((item) => {
    const stop = item.end || end;
    if (!item.start || !stop) return;
    intervals = intervals.flatMap((segment) => {
      const a = minutesAt(segment.start), b = minutesAt(segment.end), x = minutesAt(item.start), y = minutesAt(stop);
      if (y <= a || x >= b) return [segment];
      return [
        x > a ? { start: segment.start, end: item.start } : null,
        y < b ? { start: stop, end: segment.end } : null,
      ].filter(Boolean);
    });
  });
  return intervals;
}

function regularEntryHours(entry, includeActive = false) {
  return Math.max(0, entryHours(entry, includeActive) - overtimeEntryHours(entry, includeActive));
}

function rawOvertimeEntryHours(entry, includeActive = false) {
  return Math.max(0, entryHours(entry, includeActive) - DAILY_OVERTIME_THRESHOLD_HOURS);
}

function combinedLateMinutes(entry) {
  return lateArrivalMinutes(entry) + lunchLateMinutes(entry);
}

function overtimeEntryHours(entry, includeActive = false) {
  return rawOvertimeEntryHours(entry, includeActive);
}

function requiredEntryHours(entry) {
  if (!entry?.morningIn || officeDay(entry.date).closed || entry.attendance === "Absent") return 0;
  if (entry.attendance === "Leave") return leaveDuration(entry) === "half" ? DAILY_OVERTIME_THRESHOLD_HOURS / 2 : 0;
  return entry.attendance === "Present" ? DAILY_OVERTIME_THRESHOLD_HOURS : 0;
}

function balancedOvertimeForEntries(entries = []) {
  const monthBalances = new Map();
  entries.forEach((entry) => {
    const month = String(entry.date || "").slice(0, 7);
    if (!month || !requiredEntryHours(entry)) return;
    const balance = monthBalances.get(month) || { effective: 0, required: 0 };
    balance.effective += entryHours(entry, false);
    balance.required += requiredEntryHours(entry);
    monthBalances.set(month, balance);
  });
  return [...monthBalances.values()].reduce((total, balance) => total + Math.max(0, balance.effective - balance.required), 0);
}

function balancedOvertimeThroughEntry(entry, includeActive = false) {
  if (!entry?.memberId || !entry.date || !entry.morningIn) return 0;
  const month = entry.date.slice(0, 7);
  const earlier = Object.values(state.entries).filter((item) => item.memberId === entry.memberId && item.date.startsWith(month) && item.date < entry.date && (item.finalOut || item.attendance !== "Present"));
  const earlierEffective = earlier.reduce((sum, item) => sum + entryHours(item, false), 0);
  const earlierRequired = earlier.reduce((sum, item) => sum + requiredEntryHours(item), 0);
  if (!includeActive || entry.finalOut || entry.attendance !== "Present") return Math.max(0, earlierEffective + entryHours(entry, false) - earlierRequired - requiredEntryHours(entry));
  const currentEffective = entryHours(entry, true);
  const currentRequired = requiredEntryHours(entry);
  if (currentEffective <= currentRequired) return 0;
  return Math.max(0, earlierEffective - earlierRequired + currentEffective - currentRequired);
}

function netLateMinutes(entry, includeActive = false) {
  return combinedLateMinutes(entry);
}

function liveStatus(entry) {
  if (officeDay(entry.date).closed && !entry.morningIn) return "Office Closed";
  if (entry.attendance === "Leave" && leaveDuration(entry) !== "half") return "On Leave";
  if (entry.attendance === "Leave" && leaveDuration(entry) === "half" && !entry.morningIn) return "Half-Day Leave";
  if (entry.attendance === "Leave" && leaveSession(entry) === "afternoon" && entry.finalOut) return "Half-Day Leave";
  if (entry.attendance === "Leave" && leaveSession(entry) === "morning" && !entry.morningIn) return "Morning Leave";
  if (entry.attendance === "Absent") return "Absent";
  if (entry.finalOut) return "Checked Out";
  if (offlineSessions(entry).some((item) => item.start && !item.end && item.reason === "Admin Pause")) return "Paused by Admin";
  if (offlineSessions(entry).some((item) => item.start && !item.end)) return "App Offline";
  if (personalSessions(entry).some((item) => item.start && !item.end)) return "Personal Out";
  const lunch = lunchSession(entry);
  if (lunch?.start && !lunch.end) return "Lunch Break";
  if (entry.morningIn) return "Working";
  if (checkInWindowClosed(entry)) return "Check-In Closed";
  return "Not Arrived";
}

function reportSubmitted(entry) {
  return Boolean(entry.reportSubmittedAt || entry.work);
}
function leaveDuration(entry = {}) {
  return entry.leaveDuration === "half" || entry.request_type === "half" ? "half" : "full";
}
function leaveSession(entry = {}) {
  return entry.leaveSession === "afternoon" || entry.requested_time === "afternoon" ? "afternoon" : "morning";
}
function leaveDayValue(entry = {}) {
  return leaveDuration(entry) === "half" ? 0.5 : 1;
}
function leaveDurationLabel(entry = {}) {
  return leaveDuration(entry) === "half" ? `Half Day - ${leaveSession(entry) === "afternoon" ? "Afternoon" : "Morning"}` : "Full Day";
}
function annualLeaveLimit(member, year = localDate().slice(0, 4)) {
  const joinDate = String(member?.joinDate || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joinDate)) return YEARLY_LEAVE_LIMIT;
  const selectedYear = Number(year);
  const [joinYear, joinMonth] = joinDate.split("-").map(Number);
  if (selectedYear < joinYear) return 0;
  if (selectedYear > joinYear) return YEARLY_LEAVE_LIMIT;
  const eligibleMonths = 13 - joinMonth;
  return Math.round((YEARLY_LEAVE_LIMIT * eligibleMonths / 12) * 2) / 2;
}
function leaveUsage(memberId, year = localDate().slice(0, 4)) {
  const member = memberById(memberId);
  const limit = annualLeaveLimit(member, year);
  const used = Object.values(state.entries || {})
    .filter((entry) => entry.memberId === memberId && entry.attendance === "Leave" && String(entry.date || "").startsWith(`${year}-`))
    .reduce((sum, entry) => sum + leaveDayValue(entry), 0);
  return { used, remaining: Math.max(0, limit - used), over: Math.max(0, used - limit), limit, year, joinDateMissing: !/^\d{4}-\d{2}-\d{2}$/.test(String(member?.joinDate || "")) };
}
function leaveUsageLabel(usage) {
  if (usage.over > 0) return `${usage.used}/${usage.limit} days used · ${usage.over} days over limit`;
  return `${usage.used}/${usage.limit} days used · ${usage.remaining} days remaining${usage.joinDateMissing ? " · add joining date" : ""}`;
}
function leaveUsageClass(usage) {
  if (usage.over > 0) return "over-limit";
  if (usage.remaining <= 2) return "near-limit";
  return "healthy";
}

function minutesAt(time = "") {
  if (!time) return null;
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function timeAfterMinutes(time, addedMinutes) {
  const total = (minutesAt(time) + Math.max(0, Number(addedMinutes) || 0)) % 1440;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function dateRange(from, to, limit = 120) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || "") || !/^\d{4}-\d{2}-\d{2}$/.test(to || "")) return [];
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [];
  const dates = [];
  for (let date = new Date(start); date <= end && dates.length < limit; date.setUTCDate(date.getUTCDate() + 1)) dates.push(date.toISOString().slice(0, 10));
  return dates.at(-1) === to ? dates : [];
}

function officeDay(date = localDate()) {
  const special = (workflow.holidays || []).find((item) => item.date === date);
  if (special?.day_type === "holiday") return { closed: true, name: special.name || "Office Holiday", type: "holiday" };
  if (special?.day_type === "working_day") return {
    closed: false,
    name: special.name || "Special Office Hours",
    type: "special",
    start: special.start_time || state.officeStart,
    end: special.end_time || state.officeEnd,
    cutoff: special.check_in_cutoff || CHECK_IN_CUTOFF,
  };
  if (FORCED_WORKING_DAYS.has(date)) return {
    closed: false,
    name: "Regular Office Day",
    type: "special",
    start: state.officeStart,
    end: state.officeEnd,
    cutoff: CHECK_IN_CUTOFF,
  };
  const weekday = String(new Date(`${date}T00:00:00Z`).getUTCDay());
  if ((workflow.weeklyOffDays || state.weeklyOffDays || ["5"]).includes(weekday)) return { closed: true, name: weekday === "5" ? "Friday Weekly Holiday" : "Weekly Holiday", type: "weekly" };
  const useLegacyOfficeTime = date < OFFICE_RULE_EFFECTIVE_DATE;
  return {
    closed: false,
    name: "Regular Office Day",
    type: "regular",
    start: useLegacyOfficeTime ? LEGACY_OFFICE_START : state.officeStart,
    end: state.officeEnd,
    cutoff: useLegacyOfficeTime ? LEGACY_CHECK_IN_CUTOFF : CHECK_IN_CUTOFF,
  };
}

function scheduledStart(date) { return officeDay(date).start || state.officeStart; }
function scheduledEnd(date) { return officeDay(date).end || state.officeEnd; }
function scheduledCutoff(date) { return officeDay(date).cutoff || CHECK_IN_CUTOFF; }

function isLateCheckIn(entry) {
  return Boolean(entry?.morningIn && minutesAt(entry.morningIn) > minutesAt(scheduledStart(entry.date)));
}

function lateArrivalMinutes(entry) {
  if (!entry?.morningIn || entry.attendance !== "Present") return 0;
  return Math.max(0, minutesAt(entry.morningIn) - minutesAt(scheduledStart(entry.date)));
}

function lunchBreakLimitMinutes(date) {
  return (date || localDate()) < OFFICE_RULE_EFFECTIVE_DATE ? LEGACY_LUNCH_BREAK_LIMIT_MINUTES : CURRENT_LUNCH_BREAK_LIMIT_MINUTES;
}

function lunchLateMinutes(entry) {
  const lunch = lunchSession(entry || {});
  const returnTime = lunch?.end || entry?.afternoonIn || entry?.lateLunchAttemptAt || "";
  if (!lunch?.start || !returnTime) return 0;
  return Math.max(0, Math.round(timeDifference(lunch.start, returnTime) * 60) - lunchBreakLimitMinutes(entry?.date));
}

function isLateLunchReturn(entry) {
  return lunchLateMinutes(entry) > 0;
}

function isLunchReturnLockedNow(entry) {
  return false;
}

function checkInWindowClosed(entry) {
  const schedule = officeDay(entry?.date || localDate());
  if (entry?.attendance === "Leave" && leaveDuration(entry) === "half" && leaveSession(entry) === "morning") return false;
  return Boolean(entry?.date === localDate() && !entry.morningIn && (schedule.closed || minutesAt(currentTimeValue()) > minutesAt(schedule.cutoff)));
}

function punctualityStatus(entry) {
  if (officeDay(entry?.date || localDate()).closed && !entry?.morningIn) return "Holiday";
  const labels = [];
  if (isLateCheckIn(entry)) labels.push("Late Check In");
  if (isLateLunchReturn(entry)) labels.push("Late Return");
  if (!entry?.morningIn && !entry?.afternoonIn) return "Pending";
  return labels.join(" · ") || "On Time";
}

function formatHours(hours) {
  const totalMinutes = Math.max(0, Math.round(Number(hours || 0) * 60));
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (wholeHours && minutes) return `${wholeHours}h ${minutes}m`;
  if (wholeHours) return `${wholeHours}h`;
  return `${minutes}m`;
}
function statusClass(status = "Pending") { return `status-${status.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`; }
function statusBadge(status) { return `<span class="status-badge ${statusClass(status)}">${status || "Pending"}</span>`; }
function memberById(id) { return state.members.find((member) => member.id === id); }

function avatar(member) {
  const photo = member?.photo || member?.avatarData || "";
  if (photo) return `<div class="avatar has-photo"><img src="${escapeHtml(photo)}" alt="${escapeHtml(member.name)} photo" loading="lazy" /></div>`;
  return `<div class="avatar" style="background:${member.color}18;color:${member.color}">${avatarInitials(member.name)}</div>`;
}

function memberPhotoControls(member) {
  const hasPhoto = Boolean(member.photo || member.avatarData);
  return `<div class="profile-photo-controls">
    <div class="profile-photo-preview">${avatar(member)}</div>
    <div class="profile-photo-actions">
      <label class="secondary-button photo-upload-button"><i data-lucide="image-plus"></i> Upload photo<input type="file" accept="image/png,image/jpeg,image/webp" data-member-photo="${member.id}" hidden /></label>
      <button class="secondary-button photo-remove-button" data-remove-photo="${member.id}" ${hasPhoto ? "" : "disabled"} type="button"><i data-lucide="trash-2"></i> Remove</button>
    </div>
  </div>`;
}

function showToast(message) {
  const toast = el("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

function showWorkMoment({ title, message, icon = "sparkles", tone = "blue" }) {
  const moment = el("workMoment");
  if (!moment) return;
  moment.className = `work-moment tone-${tone}`;
  moment.querySelector(".work-moment-icon").innerHTML = `<i data-lucide="${icon}"></i>`;
  el("workMomentTitle").textContent = title;
  el("workMomentMessage").textContent = message;
  moment.hidden = false;
  requestAnimationFrame(() => moment.classList.add("show"));
  refreshIcons();
  clearTimeout(showWorkMoment.timer);
  showWorkMoment.timer = setTimeout(() => {
    moment.classList.remove("show");
    setTimeout(() => { moment.hidden = true; }, 260);
  }, 4200);
}

function onTimeStreak(memberId) {
  const records = Object.values(state.entries || {})
    .filter((entry) => entry.memberId === memberId && entry.morningIn && entry.attendance === "Present")
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  let streak = 0;
  for (const entry of records) {
    if (punctualityStatus(entry) !== "On Time") break;
    streak += 1;
  }
  return streak;
}

function maybeShowWorkMilestone(entry, member) {
  if (!entry?.morningIn || entry.finalOut || !member) return;
  const lunch = lunchSession(entry);
  if ((lunch?.start && !lunch.end) || personalSessions(entry).some((item) => !item.end)) return;
  const hours = liveEntryHours(entry);
  const crossed = [6, 4, 2].find((milestone) => hours >= milestone);
  if (!crossed) return;
  const storageKey = `mr-work-milestone-${entry.date}-${member.id}`;
  let previous = 0;
  try { previous = Number(sessionStorage.getItem(storageKey) || 0); } catch (_) { /* Storage can be unavailable in private mode. */ }
  if (crossed <= previous) return;
  try { sessionStorage.setItem(storageKey, String(crossed)); } catch (_) { /* The celebration can still be shown. */ }
  const messages = {
    2: "Great start — your focus is building momentum.",
    4: "Halfway hero! Take a breath and keep the quality high.",
    6: "Strong finish ahead — you have already made today count.",
  };
  showWorkMoment({ title: `${crossed}-hour milestone!`, message: messages[crossed], icon: crossed === 6 ? "trophy" : "zap", tone: crossed === 6 ? "green" : "blue" });
}

function closeAttendanceAutomation() {
  attendanceAutomationPrompt = null;
  clearInterval(attendanceAutomationCountdownTimer);
  attendanceAutomationCountdownTimer = null;
  const dialog = el("attendanceAutomationDialog");
  if (dialog?.open) dialog.close();
}

function updateAttendanceAutomationCountdown() {
  if (!attendanceAutomationPrompt) return;
  const seconds = Math.max(0, Math.ceil((new Date(attendanceAutomationPrompt.dueAt).getTime() - Date.now()) / 1000));
  el("attendanceAutomationCountdown").textContent = `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}

function showAttendanceAutomation(prompt) {
  attendanceAutomationPrompt = prompt;
  el("attendanceAutomationTitle").textContent = prompt.title;
  el("attendanceAutomationMessage").textContent = prompt.message;
  const lunch = prompt.kind === "lunch";
  el("attendanceAutomationContinue").querySelector("span").textContent = lunch ? "Continue Working" : "Continue Overtime";
  el("attendanceAutomationStop").querySelector("span").textContent = lunch ? "Start Lunch" : "Check Out Now";
  el("attendanceAutomationStop").querySelector("svg")?.setAttribute("data-lucide", lunch ? "pause" : "log-out");
  const dialog = el("attendanceAutomationDialog");
  if (!dialog.open) dialog.showModal();
  clearInterval(attendanceAutomationCountdownTimer);
  updateAttendanceAutomationCountdown();
  attendanceAutomationCountdownTimer = setInterval(updateAttendanceAutomationCountdown, 1000);
  refreshIcons();
}

async function pollAttendanceAutomation() {
  closeAttendanceAutomation();
}

async function respondToAttendanceAutomation(action) {
  if (!attendanceAutomationPrompt || attendanceAutomationBusy) return;
  attendanceAutomationBusy = true;
  const buttons = [el("attendanceAutomationContinue"), el("attendanceAutomationStop")];
  buttons.forEach((button) => button.disabled = true);
  try {
    const result = await apiFetch("/api/automation/respond", { method: "POST", body: JSON.stringify({ kind: attendanceAutomationPrompt.kind, action }) });
    if (result.state) { state = result.state; normalizeMembers(); }
    const message = action === "continue" ? "Tracker extended for 30 minutes" : attendanceAutomationPrompt.kind === "lunch" ? "Lunch break started" : "Checked out successfully";
    closeAttendanceAutomation();
    renderAll();
    showToast(message);
  } catch (error) {
    showToast(error.message);
    closeAttendanceAutomation();
    await refreshServerData();
  } finally {
    buttons.forEach((button) => button.disabled = false);
    attendanceAutomationBusy = false;
  }
}

function todaysEntries(date = localDate()) { return state.members.map((member) => ({ member, entry: getEntry(date, member.id) })); }

const punchSteps = [
  { key: "morningIn", label: "Check In", action: "Start your shift" },
  { key: "lunchOut", label: "Lunch Break", action: "Start lunch break" },
  { key: "afternoonIn", label: "End Lunch Break", action: "Resume your shift" },
  { key: "finalOut", label: "Check Out", action: "Finish your shift" },
];

function formatPunchTime(value) {
  if (!value) return "Not marked";
  const [hour, minute] = value.split(":").map(Number);
  return `${pad(hour % 12 || 12)}:${pad(minute)} ${hour >= 12 ? "PM" : "AM"}`;
}

function currentTimeValue() {
  const parts = dhakaParts();
  return `${parts.hour}:${parts.minute}`;
}

function rememberUndo(entry, label) {
  const before = clone(entry);
  delete before.lastUndo;
  entry.lastUndo = { label, at: new Date().toISOString(), before };
}

async function undoLastAction() {
  if (!selectedSelfMemberId) return;
  const date = localDate();
  const current = clone(getEntry(date, selectedSelfMemberId));
  if (!canUndoEntry(current)) { showToast("Personal Out cannot be undone. Use Back to Work or contact the administrator for a correction."); return; }
  const label = current.lastUndo.label || "Last action";
  const restored = clone(current.lastUndo.before);
  restored.date = date;
  restored.memberId = selectedSelfMemberId;
  restored.updatedAt = new Date().toISOString();
  delete restored.lastUndo;
  state.entries[entryKey(date, selectedSelfMemberId)] = restored;
  try {
    await saveOwnEntry(restored, `Undo ${label}`, `${label} undone by employee`);
    await reloadSecureData();
    showToast(`${label} undone`);
  } catch (error) {
    await reloadSecureData().catch(() => {});
    showToast(error.message);
  }
}

function liveEntryHours(entry) {
  return entryHours(entry, true);
}

function formatDuration(hours) {
  const totalSeconds = Math.max(0, Math.round(hours * 3600));
  const hh = Math.floor(totalSeconds / 3600);
  const mm = Math.floor((totalSeconds % 3600) / 60);
  const ss = totalSeconds % 60;
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

function formatHeroDuration(hours) {
  const totalMinutes = Math.max(0, Math.floor(Number(hours || 0) * 60));
  return `${pad(Math.floor(totalMinutes / 60))}h ${pad(totalMinutes % 60)}m`;
}

function sessionOverlapHours(start, end, awayStart, awayEnd) {
  if (!start || !end || !awayStart || !awayEnd) return 0;
  const startMinutes = minutesAt(start);
  const endMinutes = minutesAt(end);
  const awayStartMinutes = minutesAt(awayStart);
  const awayEndMinutes = minutesAt(awayEnd);
  if (endMinutes < startMinutes || awayEndMinutes < awayStartMinutes) return 0;
  return Math.max(0, Math.min(endMinutes, awayEndMinutes) - Math.max(startMinutes, awayStartMinutes)) / 60;
}

function effectiveSessionHours(entry, start, end) {
  if (!start || !end) return 0;
  const away = [...personalSessions(entry), ...offlineSessions(entry)].reduce((sum, item) => {
    const awayEnd = item.end || (entry.date === localDate() ? currentTimeValue() : "");
    return sum + sessionOverlapHours(start, end, item.start, awayEnd);
  }, 0);
  return Math.max(0, timeDifference(start, end) - away);
}

function workSessionBreakdown(entry) {
  const lunch = lunchSession(entry);
  const liveEnd = entry.finalOut || (entry.date === localDate() && entry.morningIn ? currentTimeValue() : "");
  const morningEnd = lunch?.start || liveEnd;
  const afternoonEnd = lunch?.end ? liveEnd : "";
  return {
    morning: effectiveSessionHours(entry, entry.morningIn, morningEnd),
    lunch: lunchHours(entry, true),
    afternoon: effectiveSessionHours(entry, lunch?.end || entry.afternoonIn, afternoonEnd),
    personal: personalHours(entry, true),
  };
}

function workHeroMetrics(entry) {
  const effective = liveEntryHours(entry);
  const required = entry.attendance === "Leave" && leaveDuration(entry) === "half" ? DAILY_OVERTIME_THRESHOLD_HOURS / 2 : DAILY_OVERTIME_THRESHOLD_HOURS;
  const remaining = Math.max(0, required - effective);
  const overtime = balancedOvertimeThroughEntry(entry, true);
  const progress = Math.min(100, Math.max(0, (effective / required) * 100));
  const lunch = lunchSession(entry);
  const lunchActive = Boolean(lunch?.start && !lunch.end);
  const activePersonal = personalSessions(entry).findLast((item) => item.start && !item.end);
  const lunchElapsed = lunchHours(entry, true);
  const personalElapsed = personalHours(entry, true);
  const lunchLimit = lunchBreakLimitMinutes(entry.date) / 60;
  const activeLunchLateMinutes = lunchActive ? Math.max(0, Math.floor((lunchElapsed - lunchLimit) * 60)) : lunchLateMinutes(entry);
  let key = "ready";
  let label = "READY";
  let message = "Check in when you are ready to begin.";
  if (entry.finalOut) {
    key = "complete";
    label = "WORK COMPLETED";
    message = "Great job! Your workday has been saved.";
  } else if (activePersonal) {
    key = "personal";
    label = "PERSONAL OUT";
    message = "Work time is paused until you return.";
  } else if (lunchActive) {
    key = "lunch";
    label = "LUNCH BREAK";
    message = "Enjoy your break. Work time is paused.";
  } else if (entry.morningIn && overtime > 0) {
    key = "overtime";
    label = "OVERTIME";
    message = "You're now working overtime.";
  } else if (entry.morningIn && lunch?.end) {
    key = "back";
    label = "BACK TO WORK";
    message = "Welcome back! Let's continue.";
  } else if (entry.morningIn) {
    key = "working";
    label = "WORKING";
    message = "You're making great progress today.";
  }
  const primaryHours = lunchActive ? lunchElapsed : activePersonal ? personalElapsed : effective;
  const primaryLimit = lunchActive ? lunchLimit : activePersonal ? 0 : required;
  return { effective, required, remaining, overtime, progress, lunch, lunchActive, lunchElapsed, lunchLimit, activeLunchLateMinutes, activePersonal, personalElapsed, key, label, message, primaryHours, primaryLimit };
}

function officeCharacterVisual(metrics) {
  const completedHours = Math.max(0, Math.floor(Number(metrics?.effective || 0)));
  const workingAsset = completedHours % 2 === 0 ? "employee-working-focus.png" : "employee-working-idea.png";
  const justCheckedIn = metrics?.key === "working" && Number(metrics?.effective || 0) < (10 / 60);
  let asset = workingAsset;
  if (metrics?.key === "ready" || justCheckedIn) asset = "employee-checked-in.png";
  else if (metrics?.key === "lunch" || metrics?.key === "late-lunch") asset = Number(metrics?.lunchElapsed || 0) < (10 / 60) ? "employee-lunch-eating.png" : "employee-lunch-rest.png";
  else if (metrics?.key === "personal") asset = "employee-personal-out.png";
  else if (metrics?.key === "complete") asset = "employee-checked-out.png";
  else if (metrics?.key === "back") asset = "employee-back-to-work.png";
  const typing = ["working", "overtime"].includes(metrics?.key) && !justCheckedIn;
  return { asset: `assets/${asset}`, typing };
}

function officeCharacterScene(metrics) {
  const visual = officeCharacterVisual(metrics);
  return `<div class="office-character-scene state-${metrics.key} ${visual.typing ? "is-typing" : ""}" id="heroCharacterScene" aria-hidden="true">
    <img src="${visual.asset}" id="heroCharacterImage" alt="" />
    <span class="typing-keyboard-glow"></span>
    <span class="typing-motion typing-motion-one"></span>
    <span class="typing-motion typing-motion-two"></span>
    <span class="typing-motion typing-motion-three"></span>
  </div>`;
}

function renderWorkPolicyGrid(schedule, requiredHours) {
  return `<div class="work-policy-grid employee-policy-grid">
    <div><i data-lucide="building-2"></i><span>Office Hours</span><strong>${formatPunchTime(schedule.start)} – ${formatPunchTime(schedule.end)}</strong></div>
    <div><i data-lucide="clock-3"></i><span>Office Starts</span><strong>${formatPunchTime(schedule.start)}</strong></div>
    <div><i data-lucide="lock-keyhole"></i><span>Check-in Closes</span><strong>${formatPunchTime(schedule.cutoff)}</strong></div>
    <div><i data-lucide="briefcase-business"></i><span>Required Work</span><strong>${pad(requiredHours)} Effective Hours</strong></div>
  </div>`;
}

function renderWorkHero(entry, action, schedule, controls = {}) {
  const metrics = workHeroMetrics(entry);
  const sessions = workSessionBreakdown(entry);
  const currentHour = Number(dhakaParts().hour);
  const dayPhase = metrics.key === "overtime" ? "overtime" : currentHour < 12 ? "morning" : currentHour < 17 ? "afternoon" : "evening";
  const lunchStatus = metrics.lunchActive ? formatHeroDuration(metrics.lunchElapsed) : metrics.lunch?.end ? "Completed" : "Not started";
  const lunchTone = metrics.lunchActive ? "active" : "";
  const primaryTime = formatHeroDuration(metrics.primaryHours);
  const primaryTarget = metrics.lunchActive ? `/ ${formatHeroDuration(metrics.lunchLimit)}` : metrics.activePersonal ? "Timer paused" : `/ ${formatHeroDuration(metrics.required)}`;
  const progressCopy = metrics.key === "overtime" ? `+${formatHeroDuration(metrics.overtime)} overtime` : `${Math.round(metrics.progress)}% Completed`;
  return `<div class="employee-work-dashboard hero-state-${metrics.key} hero-phase-${dayPhase}">
    <div class="work-hero-stage">
      <aside class="hero-side-card remaining-card"><i data-lucide="clock-3"></i><span>Remaining Work Time</span><strong id="heroRemainingTime">${formatHeroDuration(metrics.remaining)}</strong><small>To complete ${metrics.required}h</small></aside>
      <div class="work-progress-center">
        <div class="work-progress-ring" id="heroProgressRing" style="--work-progress:${metrics.progress * 3.6}deg">
          <div class="work-progress-inner">
            <span class="hero-status-pill" id="heroStatus">${metrics.label}</span>
            ${officeCharacterScene(metrics)}
            <strong class="hero-primary-time" id="heroPrimaryTime">${primaryTime}</strong>
            <span class="hero-primary-target" id="heroPrimaryTarget">${primaryTarget}</span>
            <b class="hero-progress-copy" id="heroProgressCopy">${progressCopy}</b>
          </div>
        </div>
        <button class="hero-action-button" ${action.attr}><i data-lucide="${action.icon}"></i><span>${action.label}</span><small>${action.detail}</small></button>
        <p class="hero-live-message" id="heroLiveMessage">${metrics.message}</p>
      </div>
      <aside class="hero-side-card lunch-card ${lunchTone}"><i data-lucide="coffee"></i><span>Lunch Break</span><strong id="heroLunchValue">${lunchStatus}</strong><small>Allowed: ${formatHeroDuration(metrics.lunchLimit)}</small></aside>
    </div>
    <div class="clock-secondary-actions">${controls.undoControl || ""}</div>
    ${controls.lateRequest || ""}${controls.lateLunchReturnRequest || ""}${controls.personalControls || ""}
    <div class="daily-time-statuses">
      <article class="daily-overtime-status"><span><i data-lucide="timer-reset"></i>Overtime Balance</span><strong id="dailyOvertimeLive">${formatHeroDuration(metrics.overtime)}</strong><small>Monthly short and extra hours adjusted</small></article>
    </div>
    <div class="employee-header-metrics session-breakdown-metrics hero-session-breakdown">
      <div><i data-lucide="sunrise"></i><span>Check In → Lunch</span><strong id="morningWorkLive">${formatHeroDuration(sessions.morning)}</strong><small>In ${formatPunchTime(entry.morningIn)}<br>Lunch ${formatPunchTime(entry.lunchOut)}</small></div>
      <div><i data-lucide="coffee"></i><span>Lunch Break</span><strong id="lunchBreakLive">${formatHeroDuration(sessions.lunch)}</strong><small>Start ${formatPunchTime(entry.lunchOut)}<br>End ${formatPunchTime(entry.afternoonIn)}</small></div>
      <div><i data-lucide="sunset"></i><span>End Lunch → Out</span><strong id="afternoonWorkLive">${formatHeroDuration(sessions.afternoon)}</strong><small>Back ${formatPunchTime(entry.afternoonIn)}<br>Out ${formatPunchTime(entry.finalOut)}</small></div>
      <div><i data-lucide="briefcase-business"></i><span>Personal Out</span><strong id="personalOutLive">${formatHeroDuration(sessions.personal)}</strong><small>${escapeHtml(personalTimeDetails(entry))}</small></div>
    </div>
  </div>`;
}

function renderSelfCheckin() {
  const restoreTypingFocus = captureTypingFocus();
  const finishRenderSelfCheckin = () => { restoreTypingFocus(); refreshIcons(); };
  const date = localDate();
  el("punchGrid").hidden = true;
  const member = memberById(selectedSelfMemberId);
  const today = new Date();
  el("checkinDay").textContent = formatDhakaDate(today, { weekday: "long" });
  el("checkinDate").textContent = formatDhakaDate(today, { day: "2-digit", month: "short", year: "numeric" });
  el("selfMemberSelect").innerHTML = `<option value="">Select your profile</option>${state.members.map((item) => `<option value="${item.id}">${memberCodePrefix(item)}${item.name}</option>`).join("")}`;
  el("selfMemberSelect").value = member?.id || "";
  el("selfMemberSelectWrap").hidden = !isAdmin();
  el("memberPicker").innerHTML = state.members.map((item) => `<button class="member-pick ${item.id === member?.id ? "active" : ""}" data-self-member="${item.id}">${avatar(item)}<span>${item.name}</span></button>`).join("");
  const presentCount = todaysEntries(date).filter(({ entry: item }) => item.attendance === "Present").length;
  el("todayBoardCount").textContent = `${presentCount}/${state.members.length}`;
  el("todayBoardList").innerHTML = todaysEntries(date).map(({ member: item, entry: itemEntry }) => `<div class="board-row"><div class="board-member">${avatar(item)}<div><strong>${item.name}</strong><small>${itemEntry.morningIn ? `In ${formatPunchTime(itemEntry.morningIn)}` : itemEntry.attendance || "Not marked"}</small></div></div>${statusBadge(itemEntry.morningIn ? "Present" : itemEntry.attendance || "Pending")}</div>`).join("");
  if (!member) {
    el("selectedMemberCard").classList.remove("policy-first");
    el("personalReport").hidden = true;
    el("selectedMemberCard").innerHTML = `<div class="selected-member-profile"><div class="avatar">?</div><div><strong>No profile selected</strong><small>Choose your name above to continue</small></div></div><div class="selected-hours"><span>Today's hours</span><strong>00:00:00</strong></div>`;
    el("nextActionCard").innerHTML = `<div class="next-action-clock">READY TO START<strong>Who are you?</strong></div><p>Select your profile before marking attendance.</p><button class="main-punch-button" disabled><i data-lucide="user-round-search"></i> Select Your Name</button>`;
    el("punchGrid").innerHTML = "";
    el("selfWorkReport").value = "";
    el("selfWorkReport").disabled = true;
    el("saveSelfReport").disabled = true;
    el("nextActionCard").classList.remove("workday-complete");
    finishRenderSelfCheckin();
    return;
  }
  const entry = getEntry(date, member.id);
  const draftKey = `${date}_${member.id}`;
  const schedule = officeDay(date);
  const officeClosed = schedule.closed && !entry.morningIn;
  el("personalReport").hidden = false;
  el("selfWorkReport").disabled = false;
  el("saveSelfReport").disabled = false;
  const ownLeaveUsage = leaveUsage(member.id);
  const lateMinutes = lateArrivalMinutes(entry);
  const headerMetrics = workHeroMetrics(entry);
  el("selectedMemberCard").classList.add("policy-first");
  el("selectedMemberCard").innerHTML = `<div class="selected-member-summary-row"><div class="selected-member-profile">${avatar(member)}<div><div class="employee-name-line"><strong>${member.name}</strong>${statusBadge(entry.attendance || "Pending")}</div><small>${memberCodePrefix(member)}${entry.morningIn ? `Checked in at ${formatPunchTime(entry.morningIn)}` : entry.attendance || "Not marked"}</small><small class="leave-balance-mini ${leaveUsageClass(ownLeaveUsage)}">Leave: ${leaveUsageLabel(ownLeaveUsage)}</small>${member.joinDate ? `<small class="time-clock-joining"><i data-lucide="briefcase-business"></i>Joined ${escapeHtml(formatMonthName(member.joinDate.slice(0, 7)))} · ${escapeHtml(joiningMonthDuration(member.joinDate))}</small>` : ""}</div></div>${renderWorkPolicyGrid(schedule, headerMetrics.required)}</div>`;
  const birthdayMembers = Array.isArray(state.teamBirthdays) ? state.teamBirthdays.map((item) => ({ name: item.name, birthDate: `2000-${item.monthDay}` })) : state.members;
  const upcoming = birthdayMembers.map(nextBirthday).filter(Boolean).sort((a, b) => a.days - b.days || a.member.name.localeCompare(b.member.name));
  const nearest = upcoming[0];
  const birthdayText = nearest ? `${upcoming.filter((item) => item.days === nearest.days).map((item) => item.member.name).join(", ")} · ${nearest.days === 0 ? "Today 🎉" : nearest.days === 1 ? "Tomorrow" : `In ${nearest.days} days`}` : "No birthdays added yet";
  el("selectedMemberCard").querySelector(".employee-policy-grid").insertAdjacentHTML("beforebegin", `<aside class="profile-updates"><article><span><i data-lucide="cake"></i>Upcoming Birthday</span><p>${escapeHtml(birthdayText)}</p></article></aside>`);
  const lunch = lunchSession(entry);
  const lunchActive = Boolean(lunch?.start && !lunch.end);
  const lunchReturnLocked = isLunchReturnLockedNow(entry);
  const personalBreaks = personalSessions(entry);
  const activePersonal = personalBreaks.findLast((item) => !item.end);
  const blocked = entry.attendance === "Absent" || (entry.attendance === "Leave" && leaveDuration(entry) !== "half");
  const checkInClosed = checkInWindowClosed(entry);
  let action = { label: "Check In", detail: "Start your shift", attr: 'data-punch="morningIn"', icon: "log-in" };
  if (!entry.morningIn && entry.attendance === "Leave" && leaveDuration(entry) === "half" && leaveSession(entry) === "morning") action = { label: "Check In (Afternoon)", detail: "Start after morning half-day leave", attr: 'data-punch="morningIn"', icon: "log-in" };
  if (entry.morningIn && !entry.finalOut && activePersonal) action = { label: "Return", detail: "Return from personal work", attr: "data-personal-end", icon: "corner-up-left" };
  else if (entry.morningIn && !entry.finalOut && entry.attendance === "Leave" && leaveDuration(entry) === "half" && leaveSession(entry) === "afternoon") action = { label: "Finish Morning Shift", detail: "Start afternoon half-day leave", attr: 'data-punch="finalOut"', icon: "log-out" };
  else if (entry.morningIn && !entry.finalOut && !lunch?.start) action = { label: "Start Lunch Break", detail: "Work timer will pause", attr: 'data-punch="lunchOut"', icon: "pause" };
  else if (entry.morningIn && !entry.finalOut && lunchActive) action = { label: "End Lunch Break", detail: "Resume work timer", attr: 'data-punch="afternoonIn"', icon: "play" };
  else if (entry.morningIn && !entry.finalOut) action = { label: "Check Out", detail: "Finish your shift", attr: 'data-punch="finalOut"', icon: "log-out" };
  else if (entry.finalOut) action = { label: "Complete", detail: "Workday completed", attr: "disabled", icon: "circle-check" };
  if (blocked) action = { label: entry.attendance, detail: "No time tracking today", attr: "disabled", icon: "ban" };
  else if (officeClosed) action = { label: "Office Closed", detail: schedule.name, attr: "disabled", icon: "calendar-off" };
  else if (checkInClosed) action = { label: "Check-In Closed", detail: "Ask admin for a manual entry", attr: "disabled", icon: "lock-keyhole" };
  const canStartPersonal = entry.morningIn && !entry.finalOut && !lunchActive && !activePersonal && !blocked;
  const personalControls = canStartPersonal ? `<div class="break-action-row personal-action-row"><label><span>PERSONAL OUT REASON</span><input id="personalReason" type="text" maxlength="60" placeholder="e.g. Bank, doctor, personal work" required /></label><button class="break-button" data-personal-start><i data-lucide="briefcase-business"></i> Personal Out</button></div>` : activePersonal ? `<span class="away-chip">Personal out since ${formatPunchTime(activePersonal.start)} · ${activePersonal.reason || "Personal work"}</span>` : "";
  const undoControl = canUndoEntry(entry) ? `<button class="undo-action-button" data-undo-last><i data-lucide="rotate-ccw"></i> Undo ${escapeHtml(entry.lastUndo.label || "Last Action")}</button>` : "";
  const pendingLateRequest = workflow.requests.some((item) => item.kind === "late_checkin" && item.date_from === date && item.status === "Pending" && item.employee_id === member.id);
  const lateRequest = checkInClosed && !officeClosed ? (pendingLateRequest ? `<div class="late-request-pending"><i data-lucide="clock-3"></i><span>Late Check-In request pending Admin approval. Personal Out will be available after check-in is approved.</span></div>` : `<div class="late-request-box"><label><span>LATE CHECK-IN REASON</span><input id="lateCheckInReason" type="text" maxlength="500" placeholder="Why are you late?" /></label><button class="secondary-button" data-late-request><i data-lucide="send"></i> Request Late Check-In</button><small>Personal Out becomes available after Admin approves your check-in.</small></div>`) : "";
  const lateLunchReturnRequest = lunchReturnLocked ? `<div class="late-request-pending"><i data-lucide="clock-3"></i><span>Lunch return is blocked right now.</span></div>` : "";
  const complete = Boolean(entry.finalOut && !blocked);
  el("nextActionCard").classList.toggle("workday-complete", complete);
  el("nextActionCard").innerHTML = renderWorkHero(entry, action, schedule, { undoControl, lateRequest, lateLunchReturnRequest, personalControls });
  if (el("personalReason")) el("personalReason").value = checkinDrafts.personalReason || "";
  if (el("lateCheckInReason")) el("lateCheckInReason").value = checkinDrafts.lateReason || "";
  if (el("lateLunchReturnReason")) el("lateLunchReturnReason").value = checkinDrafts.lunchReturnReason || "";
  el("punchGrid").innerHTML = "";
  el("selfWorkReport").value = checkinDrafts.work[draftKey] ?? entry.work ?? "";
  el("selfReportState").textContent = reportSubmitted(entry) ? `Submitted${entry.reportSubmittedAt ? ` · ${formatDhakaTime(new Date(entry.reportSubmittedAt))}` : ""}` : "Not submitted";
  el("reportReminder").hidden = !entry.morningIn || reportSubmitted(entry);
  renderPendingReportScreenshots();
  finishRenderSelfCheckin();
}

async function markPunch(key) {
  if (!selectedSelfMemberId || punchActionBusy) return;
  const date = localDate();
  const stateKey = entryKey(date, selectedSelfMemberId);
  const previousEntry = clone(getEntry(date, selectedSelfMemberId));
  const entry = clone(previousEntry);
  const lunch = lunchSession(entry);
  const activePersonal = personalSessions(entry).some((item) => !item.end);
  const schedule = officeDay(date);
  const morningHalfLeave = entry.attendance === "Leave" && leaveDuration(entry) === "half" && leaveSession(entry) === "morning";
  if (key === "morningIn" && schedule.closed && !morningHalfLeave) {
    showToast(`${schedule.name}. Time tracking is closed today.`);
    renderSelfCheckin();
    return;
  }
  if (key === "morningIn" && !morningHalfLeave && minutesAt(currentTimeValue()) > minutesAt(schedule.cutoff)) {
    showToast(`Check In closed at ${formatPunchTime(schedule.cutoff)}. Please contact the administrator.`);
    renderSelfCheckin();
    return;
  }
  if (key === "lunchOut" && (!entry.morningIn || entry.finalOut || lunch?.start || activePersonal)) return;
  if (key === "afternoonIn" && (!lunch?.start || lunch.end || activePersonal)) return;
  if (key === "finalOut" && (!entry.morningIn || (lunch?.start && !lunch.end) || activePersonal)) return;
  if (key === "finalOut" && !reportSubmitted(entry)) {
    showToast("Submit today's Daily Report before Check Out.");
    el("selfWorkReport").focus();
    el("selfWorkReport").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  rememberUndo(entry, punchSteps.find((step) => step.key === key)?.label || "Time Action");
  entry[key] = currentTimeValue();
  if (key === "morningIn" && morningHalfLeave) {
    entry.lunchOut = entry[key];
    entry.afternoonIn = entry[key];
  }
  if (!(entry.attendance === "Leave" && leaveDuration(entry) === "half")) entry.attendance = "Present";
  entry.updatedAt = new Date().toISOString();
  state.entries[stateKey] = entry;
  const actionLabel = punchSteps.find((step) => step.key === key)?.label || "Time";
  let confirmedEntry = entry;
  punchActionBusy = true;
  renderAll();
  showToast(`Saving ${actionLabel}...`);
  try {
    if (API_MODE) {
      confirmedEntry = await saveOwnEntry(entry, actionLabel);
      if (!confirmedEntry?.[key]) throw new Error(`${actionLabel} could not be confirmed. Please try again.`);
      state.entries[stateKey] = confirmedEntry;
      await reloadSecureData().catch(() => {});
    } else {
      saveState();
    }
    showToast(`${actionLabel} marked at ${formatPunchTime(confirmedEntry[key])}`);
  } catch (error) {
    let recovered = false;
    if (API_MODE) {
      await reloadSecureData().then(() => {
        const serverEntry = getEntry(date, selectedSelfMemberId);
        if (serverEntry?.[key]) {
          confirmedEntry = serverEntry;
          recovered = true;
        }
      }).catch(() => {});
    }
    if (recovered) {
      showToast(`${actionLabel} saved at ${formatPunchTime(confirmedEntry[key])}`);
    } else {
      state.entries[stateKey] = previousEntry;
      showToast(error.name === "AbortError" ? `${actionLabel} timed out. Please try again.` : error.message);
      return;
    }
  } finally {
    punchActionBusy = false;
    renderAll();
  }
  const member = memberById(selectedSelfMemberId);
  const moments = {
    morningIn: { title: `Good morning, ${member?.name || "there"}!`, message: isLateCheckIn(entry) ? "You are checked in. Settle in and make the rest of today count." : "You're right on time — let's make today productive!", icon: "rocket", tone: "blue" },
    lunchOut: { title: "Lunch mode activated", message: "Pause, refuel and come back with fresh ideas.", icon: "sandwich", tone: "amber" },
    afternoonIn: { title: "Welcome back!", message: isLateLunchReturn(entry) ? "You're back on the clock. Let's regain the rhythm." : "Energy restored — your work timer is running again.", icon: "battery-charging", tone: "green" },
    finalOut: { title: "Woohoo! Shift complete", message: reportSubmitted(entry) ? "Everything is saved. Time to recharge!" : "Great shift! One tiny mission remains: submit today's report.", icon: "party-popper", tone: "green" },
  };
  if (moments[key]) showWorkMoment(moments[key]);
}

async function startPersonalOut() {
  if (!selectedSelfMemberId) return;
  const date = localDate();
  const entry = clone(getEntry(date, selectedSelfMemberId));
  const lunch = lunchSession(entry);
  if (!entry.morningIn || entry.finalOut || (lunch?.start && !lunch.end) || personalSessions(entry).some((item) => !item.end)) return;
  const reason = el("personalReason")?.value.trim();
  if (!reason) { showToast("Please add a reason for Personal Out"); el("personalReason")?.focus(); return; }
  rememberUndo(entry, "Personal Out");
  entry.personalBreaks = clone(entry.personalBreaks || []);
  entry.personalBreaks.push({ start: currentTimeValue(), end: "", reason, type: "personal" });
  checkinDrafts.personalReason = "";
  entry.updatedAt = new Date().toISOString();
  state.entries[entryKey(date, selectedSelfMemberId)] = entry;
  try {
    await saveOwnEntry(entry, "Personal Out Started", reason);
    await reloadSecureData();
    showToast("Personal out time started");
    showWorkMoment({ title: "Personal Out started", message: "No worries — this time will stay outside your working hours.", icon: "briefcase-business", tone: "amber" });
  } catch (error) {
    await reloadSecureData().catch(() => {});
    showToast(error.message);
  }
}

async function endPersonalOut() {
  if (!selectedSelfMemberId) return;
  const date = localDate();
  const entry = clone(getEntry(date, selectedSelfMemberId));
  entry.personalBreaks = clone(entry.personalBreaks || []);
  entry.breaks = clone(entry.breaks || []);
  const active = entry.personalBreaks.findLast((item) => !item.end) || entry.breaks.findLast((item) => item.reason !== "Lunch Break" && !item.end);
  if (!active) return;
  rememberUndo(entry, "Return from Personal Out");
  active.end = currentTimeValue();
  entry.updatedAt = new Date().toISOString();
  state.entries[entryKey(date, selectedSelfMemberId)] = entry;
  try {
    await saveOwnEntry(entry, "Returned from Personal Out", active.reason || "Personal work completed");
    await reloadSecureData();
    showToast(`Returned after ${formatDuration(timeDifference(active.start, active.end))}`);
    showWorkMoment({ title: "Welcome back!", message: "Personal Out ended and your work timer is moving again.", icon: "corner-up-left", tone: "green" });
  } catch (error) {
    await reloadSecureData().catch(() => {});
    showToast(error.message);
  }
}

function renderStats() {
  const list = todaysEntries();
  const working = list.filter(({ entry }) => liveStatus(entry) === "Working").length;
  const away = list.filter(({ entry }) => ["Lunch Break", "Personal Out"].includes(liveStatus(entry))).length;
  const leave = list.filter(({ entry }) => liveStatus(entry) === "On Leave").length;
  const pendingReports = list.filter(({ entry }) => entry.morningIn && !reportSubmitted(entry)).length;
  const cards = [
    ["Working now", working, `Out of ${state.members.length} employees`, "activity", "visual-green"],
    ["On break / outside", away, "Lunch or personal out", "pause", "visual-blue"],
    ["On leave", leave, "Approved leave", "calendar-minus-2", "visual-amber"],
    ["Report pending", pendingReports, "Checked-in employees", "file-warning", "visual-red"],
  ];
  el("statsGrid").innerHTML = cards.map(([label, value, note, symbol, visual]) => `<article class="stat-card"><div><p>${label}</p><strong>${value}</strong><small>${note}</small></div><div class="stat-visual ${visual}"><i data-lucide="${symbol}"></i></div></article>`).join("");
}

function nextBirthday(member) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(member.birthDate || "")) return null;
  const [birthYear, month, day] = member.birthDate.split("-").map(Number);
  const today = new Date(`${localDate()}T00:00:00Z`);
  const birthdayInYear = (year) => {
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (candidate.getUTCMonth() !== month - 1) return new Date(Date.UTC(year, 1, 28));
    return candidate;
  };
  let next = birthdayInYear(today.getUTCFullYear());
  if (next < today) next = birthdayInYear(today.getUTCFullYear() + 1);
  const days = Math.round((next.getTime() - today.getTime()) / 86_400_000);
  return { member, next, days, age: next.getUTCFullYear() - birthYear };
}

function renderBirthdays() {
  if (!el("birthdayOverview") || !el("birthdayList")) return;
  el("birthdayOverview").hidden = !isAdmin();
  if (!isAdmin()) return;
  const birthdays = state.members.map(nextBirthday).filter(Boolean).sort((a, b) => a.days - b.days || a.member.name.localeCompare(b.member.name));
  el("birthdayList").innerHTML = birthdays.length ? birthdays.map((item) => {
    const tone = item.days === 0 ? " is-today" : item.days <= 30 ? " is-soon" : "";
    const reminder = item.days === 0 ? `Today · Turning ${item.age}` : item.days === 1 ? `Tomorrow · Turning ${item.age}` : item.days <= 30 ? `In ${item.days} days · Turning ${item.age}` : `In ${item.days} days`;
    const dateLabel = item.next.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
    return `<article class="birthday-card${tone}"><div class="birthday-icon"><i data-lucide="cake-slice"></i></div><div><strong>${escapeHtml(item.member.name)}</strong><small>${escapeHtml(dateLabel)} · ${accountCode(item.member)}</small><span>${escapeHtml(reminder)}</span></div></article>`;
  }).join("") : `<div class="birthday-empty">No birth dates added yet. Open Office Team & Accounts to add them.</div>`;
  const nearest = birthdays[0];
  const reminderKey = nearest && nearest.days <= 7 ? `${localDate()}:${nearest.member.id}:${nearest.days}` : "";
  if (reminderKey && birthdayReminderShownFor !== reminderKey) {
    birthdayReminderShownFor = reminderKey;
    setTimeout(() => showToast(nearest.days === 0 ? `Today is ${nearest.member.name}'s birthday 🎂` : nearest.days === 1 ? `${nearest.member.name}'s birthday is tomorrow` : `${nearest.member.name}'s birthday is in ${nearest.days} days`), 50);
  }
}

function renderOverviewMembers() {
  const rows = todaysEntries();
  el("attendanceSubtext").textContent = `${rows.length} team members`;
  el("overviewMemberList").innerHTML = rows.map(({ member, entry }) => {
    const hours = reportableHours(entry);
    const status = liveStatus(entry);
    const activePersonal = personalSessions(entry).findLast((item) => !item.end);
    const activeAdminPause = offlineSessions(entry).findLast((item) => item.start && !item.end && item.reason === "Admin Pause");
    const reportDetail = activeAdminPause ? `Admin Pause: ${activeAdminPause.note || "No reason"}${activeAdminPause.autoResumeAt ? ` · Auto ${formatPunchTime(activeAdminPause.autoResumeAt)}` : " · Manual resume"}` : activePersonal ? `Personal Out: ${activePersonal.reason || "No reason"}` : reportSubmitted(entry) ? entry.work || entry.completedWork || "Report submitted" : "Report pending";
    const detail = reportDetail;
    const appActive = Boolean(state.appPresence?.[member.id]);
    const adminPaused = offlineSessions(entry).some((item) => item.start && !item.end && item.reason === "Admin Pause");
    const canAdminPause = isAdmin() && entry.morningIn && !entry.finalOut && !["Absent", "Leave"].includes(entry.attendance);
    const adminPauseButton = canAdminPause ? `<button class="icon-button row-action admin-pause-action ${adminPaused ? "is-resume" : ""}" data-admin-${adminPaused ? "resume" : "pause"}="${member.id}" title="${adminPaused ? "Resume Timer" : "Pause Timer"}" aria-label="${adminPaused ? "Resume" : "Pause"} ${member.name} timer"><i data-lucide="${adminPaused ? "play" : "pause"}"></i></button>` : "";
    const canAdminCheckout = isAdmin() && entry.morningIn && !entry.finalOut && !["Absent", "Leave"].includes(entry.attendance);
    const adminCheckoutButton = canAdminCheckout ? `<button class="icon-button row-action quick-checkout-action" data-admin-checkout="${member.id}" title="Admin Check Out Now" aria-label="Check out ${member.name} now"><i data-lucide="log-out"></i></button>` : "";
    return `<div class="member-row">
      <div class="member-name">${avatar(member)}<div><strong>${member.name}</strong><small>${accountCode(member)} · ${entry.morningIn ? `In ${formatPunchTime(entry.morningIn)}` : "No check-in"}</small></div></div>
      <div class="app-presence ${appActive ? "is-active" : "is-offline"}"><i></i>${appActive ? "Active" : "Offline"}</div>
      <div class="time-cell">${statusBadge(status)}</div>
      <div class="time-cell"><span class="cell-label">Out</span>${entry.finalOut ? formatPunchTime(entry.finalOut) : "—"}</div>
      <div class="hours-cell" data-live-hours-member="${member.id}" title="Effective work time">${formatDuration(hours)}</div>
      <div class="work-snippet">${escapeHtml(detail)}</div>
      <div class="row-action-group">${adminPauseButton}${adminCheckoutButton}<button class="icon-button row-action" data-edit="${member.id}" title="Edit entry" aria-label="Edit ${member.name}"><i data-lucide="pencil"></i></button></div>
    </div>`;
  }).join("");
}

function renderCoverage() {
  const list = todaysEntries();
  const counts = { Present: 0, Absent: 0, Leave: 0 };
  list.forEach(({ entry }) => counts[entry.attendance] = (counts[entry.attendance] || 0) + 1);
  const percent = Math.round((counts.Present / Math.max(list.length, 1)) * 100);
  el("coveragePercent").textContent = `${percent}%`;
  el("coverageDonut").style.setProperty("--coverage-angle", `${percent * 3.6}deg`);
  const legends = [["Present", "#177447"], ["Absent", "#b33b32"], ["Leave", "#a46100"]];
  el("coverageLegend").innerHTML = legends.map(([name, color]) => `<div class="legend-row"><span class="legend-label"><i class="legend-dot" style="background:${color}"></i>${name}</span><strong>${counts[name]}</strong></div>`).join("");
}

function renderActivities() {
  const activities = Object.values(state.entries)
    .filter((entry) => entry.date === localDate())
    .filter((entry) => Boolean(memberById(entry.memberId)))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .slice(0, 5);
  el("activityList").innerHTML = activities.length ? activities.map((entry) => {
    const member = memberById(entry.memberId);
    const activePersonal = personalSessions(entry).findLast((item) => !item.end);
    const latestPersonal = personalSessions(entry).at(-1);
    const time = activePersonal?.start || (entry.lastUndo?.label === "Return from Personal Out" ? latestPersonal?.end : "") || entry.finalOut || entry.afternoonIn || entry.lunchOut || entry.morningIn || "--:--";
    let message = entry.work || `Updated as ${entry.attendance}`;
    if (activePersonal) message = `Personal Out — ${activePersonal.reason || "No reason added"}`;
    else if (entry.lastUndo?.label === "Return from Personal Out" && latestPersonal) message = `Returned from Personal Out — ${latestPersonal.reason || "No reason added"}`;
    return `<div class="activity-item"><i class="activity-pin"></i><p><strong>${member?.name || entry.memberId}</strong> · ${escapeHtml(message)}</p><time>${time}</time></div>`;
  }).join("") : `<div class="activity-item"><i class="activity-pin"></i><p>No updates yet today</p><time>--</time></div>`;
}

function renderAttendance() {
  const date = el("attendanceDate").value || localDate();
  const query = el("memberSearch").value.trim().toLowerCase();
  const filter = el("statusFilter").value;
  const rows = todaysEntries(date).filter(({ member, entry }) => {
    if (!isAdmin() && member.id !== session?.memberId) return false;
    const matchesQuery = memberSearchText(member).includes(query);
    const matchesFilter = filter === "all" || entry.attendance === filter || liveStatus(entry) === filter;
    return matchesQuery && matchesFilter;
  });
  el("attendanceTableBody").innerHTML = rows.map(({ member, entry }) => `<tr>
    <td><div class="table-member">${avatar(member)}<div><strong>${member.name}</strong><small>${accountCode(member)}</small></div></div></td>
    <td>${entry.morningIn ? formatPunchTime(entry.morningIn) : '<span class="empty-dash">--:--</span>'}</td><td>${entry.finalOut ? formatPunchTime(entry.finalOut) : '<span class="empty-dash">--:--</span>'}</td>
    <td>${formatHours(officeHours(entry, date === localDate()))}</td><td>${formatHours(lunchHours(entry, date === localDate()))}</td><td>${formatHours(personalHours(entry, date === localDate()))}<small class="personal-time-details">${escapeHtml(personalTimeDetails(entry))}</small></td><td><strong>${formatHours(reportableHours(entry))}</strong></td>
    <td>${balancedOvertimeThroughEntry(entry, date === localDate()) ? `<strong class="daily-overtime-value">${formatHours(balancedOvertimeThroughEntry(entry, date === localDate()))}</strong>` : '<span class="empty-dash">—</span>'}</td><td>${statusBadge(liveStatus(entry))}</td><td>${reportSubmitted(entry) ? statusBadge("Submitted") : statusBadge("Pending")}</td>
    <td>${isAdmin() ? `<div class="row-action-group">${entry.morningIn && !entry.finalOut && !["Absent", "Leave"].includes(entry.attendance) ? `${offlineSessions(entry).some((item) => item.start && !item.end && item.reason === "Admin Pause") ? `<button class="icon-button row-action admin-pause-action is-resume" data-admin-resume="${member.id}" data-date="${date}" title="Resume Timer" aria-label="Resume ${member.name} timer"><i data-lucide="play"></i></button>` : `<button class="icon-button row-action admin-pause-action" data-admin-pause="${member.id}" data-date="${date}" title="Pause Timer" aria-label="Pause ${member.name} timer"><i data-lucide="pause"></i></button>`}<button class="icon-button row-action quick-checkout-action" data-admin-checkout="${member.id}" data-date="${date}" title="Admin Check Out Now" aria-label="Check out ${member.name} now"><i data-lucide="log-out"></i></button>` : ""}<button class="icon-button row-action" data-edit="${member.id}" data-date="${date}" title="Edit" aria-label="Edit ${member.name}"><i data-lucide="pencil"></i></button></div>` : ""}</td>
  </tr>`).join("") || `<tr><td colspan="11">No employees found.</td></tr>`;
}

function entriesForMonth(month) { return Object.values(state.entries).filter((entry) => entry.date.startsWith(month)); }
function reportRows(period) {
  const entries = Object.values(state.entries).filter((entry) => entry.date.startsWith(period));
  return visibleMembers().map((member) => {
    const own = entries.filter((entry) => entry.memberId === member.id);
    const finalized = own.filter((entry) => entry.date !== localDate() || entry.attendance !== "Present" || entry.finalOut);
    const attendanceEntries = finalized.filter((entry) => !officeDay(entry.date).closed);
    const total = finalized.reduce((sum, entry) => sum + entryHours(entry, false), 0);
    const lunch = finalized.reduce((sum, entry) => sum + lunchHours(entry, false), 0);
    const personal = finalized.reduce((sum, entry) => sum + personalHours(entry, false), 0);
    const present = attendanceEntries.filter((entry) => entry.attendance === "Present").length;
    const grossLateMinutes = attendanceEntries.reduce((sum, entry) => sum + combinedLateMinutes(entry), 0);
    const overtime = balancedOvertimeForEntries(finalized);
    return {
      member,
      present,
      absent: attendanceEntries.filter((entry) => entry.attendance === "Absent").length,
      leave: attendanceEntries.filter((entry) => entry.attendance === "Leave").reduce((sum, entry) => sum + leaveDayValue(entry), 0),
      total,
      lunch,
      personal,
      away: lunch + personal,
      regular: Math.max(0, total - overtime),
      overtime,
      required: finalized.reduce((sum, entry) => sum + requiredEntryHours(entry), 0),
      grossLateMinutes,
      late: attendanceEntries.filter((entry) => entry.attendance === "Present" && entry.morningIn && minutesAt(entry.morningIn) > minutesAt(scheduledStart(entry.date)) && minutesAt(entry.morningIn) <= minutesAt(scheduledCutoff(entry.date))).length,
      onTime: attendanceEntries.filter((entry) => entry.attendance === "Present" && entry.morningIn && minutesAt(entry.morningIn) <= minutesAt(scheduledStart(entry.date))).length,
      afterCutoff: attendanceEntries.filter((entry) => entry.attendance === "Present" && minutesAt(entry.morningIn) > minutesAt(scheduledCutoff(entry.date))).length,
      lateMinutes: attendanceEntries.reduce((sum, entry) => sum + lateArrivalMinutes(entry), 0),
      lateArrivalDays: attendanceEntries.filter((entry) => lateArrivalMinutes(entry) > 0).length,
      lateReturn: own.filter(isLateLunchReturn).length,
      lunchLateMinutes: own.reduce((sum, entry) => sum + lunchLateMinutes(entry), 0),
      lunchLateDays: own.filter((entry) => lunchLateMinutes(entry) > 0).length,
      early: attendanceEntries.filter((entry) => entry.attendance === "Present" && entry.finalOut && minutesAt(entry.finalOut) < minutesAt(scheduledEnd(entry.date))).length,
      completed: own.filter(reportSubmitted).length,
      summary: own.map((entry) => entry.work).filter(Boolean).join(" | "),
    };
  });
}

function renderReports() {
  const month = el("reportMonth").value || currentMonth();
  const rows = reportRows(month);
  const totals = rows.reduce((a, r) => ({ present: a.present + r.present, hours: a.hours + r.total, away: a.away + r.away, overtime: a.overtime + r.overtime }), { present: 0, hours: 0, away: 0, overtime: 0 });
  const ownRow = !isAdmin() ? rows.find((row) => row.member.id === session?.memberId) : null;
  const cards = ownRow
    ? [["My working days", ownRow.present, "days"], ["My work hours", formatHours(ownRow.total), month], ["My personal out", formatHours(ownRow.personal), "Paused time"], ["My overtime", formatHours(ownRow.overtime), "Monthly hours balance"]]
    : [["Total present days", totals.present, "days"], ["Total work hours", formatHours(totals.hours), ""], ["Total away time", formatHours(totals.away), ""], ["Total overtime", formatHours(totals.overtime), ""]];
  el("reportStats").innerHTML = cards.map(([label, value, unit]) => `<article class="stat-card"><div><p>${label}</p><strong>${value}</strong><small>${unit}</small></div></article>`).join("");
  const [yearNumber, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(yearNumber, monthNumber, 0).getDate();
  const visibleMemberIds = new Set(visibleMembers().map((member) => member.id));
  el("monthStrip").innerHTML = Array.from({ length: daysInMonth }, (_, index) => {
    const day = index + 1;
    const date = `${month}-${pad(day)}`;
    const daySchedule = officeDay(date);
    const dailyEntries = Object.values(state.entries).filter((entry) => entry.date === date && visibleMemberIds.has(entry.memberId));
    const hours = dailyEntries.reduce((sum, entry) => sum + reportableHours(entry), 0);
    const present = dailyEntries.filter((entry) => entry.attendance === "Present").length;
    const closedClass = daySchedule.closed ? ` is-${daySchedule.type === "holiday" ? "holiday" : "weekly-off"}` : "";
    const title = `Day ${day} · ${formatMonthCellDate(date)}`;
    if (daySchedule.closed) {
      const status = daySchedule.type === "weekly" ? "Friday Off" : "Office Holiday";
      const detail = present ? `${formatHours(hours)} · ${present} present` : escapeHtml(daySchedule.name || status);
      return `<div class="month-cell${closedClass}"><span>${title}</span><strong>${status}</strong><small>${detail}</small></div>`;
    }
    return `<div class="month-cell"><span>${title}</span><strong>${formatHours(hours)}</strong><small>${present} present</small></div>`;
  }).join("");
  el("reportTableBody").innerHTML = rows.map((r) => `<tr><td><div class="table-member">${avatar(r.member)}<div><strong>${r.member.name}</strong><small>${accountCode(r.member)}</small></div></div></td><td>${r.present}</td><td>${r.leave}</td><td><strong>${formatHours(r.total)}</strong></td><td>${formatHours(r.lunch)}</td><td>${formatHours(r.personal)}</td><td>${formatHours(r.overtime)}</td><td>${r.completed}</td></tr>`).join("");
}

function renderLateOverview() {
  if (!el("lateOverviewMonth") || !el("monthlyPunctualityList")) return;
  const month = el("lateOverviewMonth").value || currentMonth();
  const rows = reportRows(month).sort((a, b) => b.grossLateMinutes - a.grossLateMinutes || b.overtime - a.overtime || a.member.name.localeCompare(b.member.name));
  const totalLateMinutes = rows.reduce((sum, row) => sum + row.grossLateMinutes, 0);
  const totalOvertime = rows.reduce((sum, row) => sum + row.overtime, 0);
  const employeesLate = rows.filter((row) => row.grossLateMinutes > 0).length;
  const employeesOvertime = rows.filter((row) => row.overtime > 0).length;
  const cards = [
    ["Total late time", formatHours(totalLateMinutes / 60), "Combined monthly late"],
    ["Overtime balance", formatHours(totalOvertime), "After short hours adjusted"],
    ["Employees with late", employeesLate, `of ${rows.length} employees`],
    ["Employees with overtime", employeesOvertime, `of ${rows.length} employees`],
  ];
  el("lateOverviewStats").innerHTML = cards.map(([label, value, note]) => `<article class="stat-card"><div><p>${label}</p><strong>${value}</strong><small>${escapeHtml(note)}</small></div></article>`).join("");
  el("monthlyPunctualityList").innerHTML = rows.length ? rows.map((row) => `<article class="late-balance-row">
    <div class="punctuality-person">${avatar(row.member)}<div><strong>${escapeHtml(row.member.name)}</strong><small>${accountCode(row.member)} · ${row.present} working day${row.present === 1 ? "" : "s"}</small></div></div>
    <div class="late-balance-metric late-total"><span>Total Late</span><strong>${formatHours(row.grossLateMinutes / 60)}</strong><small>Monthly combined time</small></div>
    <div class="late-balance-metric overtime-total"><span>Overtime</span><strong>${formatHours(row.overtime)}</strong><small>${formatHours(row.total)} worked − ${formatHours(row.required)} required</small></div>
  </article>`).join("") : `<div class="empty-business-state compact"><i data-lucide="calendar-x-2"></i><strong>No records for this month</strong><span>Attendance records will appear here automatically.</span></div>`;
}

function openLateBreakdown() {
  const month = el("lateOverviewMonth").value || currentMonth();
  const monthEntries = Object.values(state.entries).filter((entry) => entry.date.startsWith(month));
  const records = visibleMembers().map((member) => {
    const entries = monthEntries.filter((entry) => entry.memberId === member.id && !officeDay(entry.date).closed && (entry.date !== localDate() || entry.attendance !== "Present" || entry.finalOut));
    const checkIn = entries.reduce((sum, entry) => sum + lateArrivalMinutes(entry), 0);
    const lunch = entries.reduce((sum, entry) => sum + lunchLateMinutes(entry), 0);
    return { member, checkIn, lunch, total: checkIn + lunch };
  }).filter((record) => record.total > 0).sort((a, b) => b.total - a.total || a.member.name.localeCompare(b.member.name));
  const totalMinutes = records.reduce((sum, record) => sum + record.total, 0);
  el("lateBreakdownSubtitle").textContent = `${formatMonthName(month)} · Monthly employee totals`;
  el("lateBreakdownSummary").innerHTML = `<div><span>Total late</span><strong>${formatHours(totalMinutes / 60)}</strong></div><div><span>Employees with late</span><strong>${records.length}</strong></div>`;
  el("lateBreakdownList").innerHTML = records.length ? records.map((record) => `<article class="late-breakdown-row"><div class="late-breakdown-person">${avatar(record.member)}<span><strong>${escapeHtml(record.member.name)}</strong><small>${accountCode(record.member)} · ${formatMonthName(month)}</small></span></div><div><span>Monthly check-in delay</span><strong>${record.checkIn ? formatHours(record.checkIn / 60) : "0m"}</strong></div><div><span>Monthly extra lunch</span><strong>${record.lunch ? formatHours(record.lunch / 60) : "0m"}</strong></div><div class="late-breakdown-total"><span>Monthly total late</span><strong>${formatHours(record.total / 60)}</strong></div></article>`).join("") : `<div class="empty-business-state compact"><i data-lucide="circle-check-big"></i><strong>No late time this month</strong><span>No check-in delay or extra lunch time was recorded.</span></div>`;
  el("lateBreakdownDialog").showModal();
  refreshIcons();
}

function renderOverall() {
  const rows = reportRows("");
  const totals = rows.reduce((acc, row) => ({ present: acc.present + row.present, hours: acc.hours + row.total, away: acc.away + row.away, overtime: acc.overtime + row.overtime }), { present: 0, hours: 0, away: 0, overtime: 0 });
  const cards = [["Total present days", totals.present, "all time"], ["Total work hours", formatHours(totals.hours), "all time"], ["Total away time", formatHours(totals.away), "all time"], ["Total overtime", formatHours(totals.overtime), "all time"]];
  el("overallStats").innerHTML = cards.map(([label, value, unit]) => `<article class="stat-card"><div><p>${label}</p><strong>${value}</strong><small>${unit}</small></div></article>`).join("");
  el("overallTableBody").innerHTML = rows.map((row) => `<tr><td><div class="table-member">${avatar(row.member)}<div><strong>${row.member.name}</strong><small>${accountCode(row.member)}</small></div></div></td><td>${row.present}</td><td>${row.absent}</td><td>${row.leave}</td><td>${formatHours(row.regular)}</td><td>${formatHours(row.away)}</td><td>${formatHours(row.overtime)}</td><td><strong>${formatHours(row.total)}</strong></td><td>${row.completed}</td></tr>`).join("");
}

async function refreshBusinessData() {
  if (!session) return;
  if (!API_MODE) {
    businessData.expenses = state.officeExpenses || [];
    businessData.subscriptions = state.sharedSubscriptions || [];
    businessData.budgets = state.officeExpenseBudgets || [];
    businessData.expenseHistory = state.officeExpenseHistory || [];
    if (el("expenseBudgetMonth")) loadExpenseBudgetForm(el("expenseBudgetMonth").value || currentMonth());
    return;
  }
  const subscriptionResult = await apiFetch("/api/subscriptions");
  businessData.subscriptions = subscriptionResult.records || [];
  if (isAdmin()) {
    const expenseResult = await apiFetch("/api/office/expenses");
    businessData.expenses = expenseResult.records || [];
    businessData.budgets = expenseResult.budgets || [];
    businessData.expenseHistory = expenseResult.history || [];
  } else { businessData.expenses = []; businessData.budgets = []; businessData.expenseHistory = []; }
  if (el("expenseBudgetMonth")) loadExpenseBudgetForm(el("expenseBudgetMonth").value || currentMonth());
}

function normalizedRecordDate(value) { return String(value || "").slice(0, 10); }
function money(value) { return `৳${Number(value || 0).toLocaleString("en-BD", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }

function setExpenseTab(kind) {
  activeExpenseTab = kind === "subscription" ? "subscription" : "daily";
  el("expenseKind").value = activeExpenseTab;
  document.querySelectorAll("[data-expense-tab]").forEach((button) => {
    const selected = button.dataset.expenseTab === activeExpenseTab;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-selected", String(selected));
  });
  document.querySelectorAll(".daily-expense-field").forEach((node) => node.hidden = activeExpenseTab !== "daily");
  document.querySelectorAll(".subscription-expense-field").forEach((node) => node.hidden = activeExpenseTab !== "subscription");
  el("expenseDateLabel").textContent = activeExpenseTab === "daily" ? "Date" : "Purchase Date";
  el("expenseSearch").placeholder = activeExpenseTab === "daily" ? "Product or note" : "Product, seller or note";
  el("expenseFormTitle").textContent = activeExpenseTab === "daily" ? "Add Daily Expense" : "Add Subscription Purchase";
  el("expenseFormHint").textContent = activeExpenseTab === "daily" ? "Record an office expense in a few simple fields." : "Track a purchased service, validity, expiry and warranty details.";
  resetExpenseForm(false);
  renderExpenses();
}

function resetExpenseForm(clearTab = false) {
  el("expenseForm").reset();
  el("expenseId").value = "";
  if (clearTab) activeExpenseTab = "daily";
  el("expenseKind").value = activeExpenseTab;
  el("expenseDate").value = localDate();
  el("expenseSaveLabel").textContent = activeExpenseTab === "daily" ? "Save Expense" : "Save Purchase";
  el("cancelExpenseEdit").hidden = true; el("deleteExpense").hidden = true;
}

function expenseClientRecord(record) {
  return {
    id: Number(record.id), kind: record.expense_kind || record.kind || "daily", date: normalizedRecordDate(record.expense_date || record.date),
    name: record.product_name || record.name || "", quantity: record.quantity || "", amount: Number(record.amount || 0),
    payment: record.payment_method || record.payment || "", seller: record.seller_name || record.seller || "", validity: record.validity || "",
    expiry: normalizedRecordDate(record.expiry_date || record.expiry), warranty: record.warranty_note || record.warranty || "", note: record.note || "",
  };
}

function expenseBudgetRecord(record) {
  return { month: record.month_key || record.month || "", dailyBudget: Number(record.daily_budget ?? record.dailyBudget ?? 0), subscriptionBudget: Number(record.subscription_budget ?? record.subscriptionBudget ?? 0) };
}

function selectedExpenseBudget(month) {
  const budgets = businessData.budgets.map(expenseBudgetRecord).filter((record) => record.month).sort((a, b) => b.month.localeCompare(a.month));
  const exact = budgets.find((record) => record.month === month);
  return exact
    ? { ...exact, inherited: false }
    : { month, dailyBudget: 0, subscriptionBudget: 0, inherited: false };
}

function expenseCarryBefore(month, allRecords = businessData.expenses.map(expenseClientRecord)) {
  const carryStartMonth = "2026-08";
  if (!month || month <= carryStartMonth) return 0;
  const budgets = businessData.budgets.map(expenseBudgetRecord);
  let runningBalance = 0;
  let cursor = carryStartMonth;
  while (cursor < month) {
    const budget = budgets.find((item) => item.month === cursor);
    const allocated = Number(budget?.dailyBudget || 0) + Number(budget?.subscriptionBudget || 0);
    const spent = allRecords.filter((item) => item.date.startsWith(cursor)).reduce((sum, item) => sum + item.amount, 0);
    runningBalance += allocated - spent;
    const [year, monthNumber] = cursor.split("-").map(Number);
    const next = new Date(Date.UTC(year, monthNumber, 1));
    cursor = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  return runningBalance;
}

function loadExpenseBudgetForm(month) {
  const budget = selectedExpenseBudget(month);
  el("expenseMonthlyBudget").value = (budget.dailyBudget + budget.subscriptionBudget) || "";
}

function renderExpenses() {
  if (!el("expenseTableBody")) return;
  const month = el("expenseMonth").value || currentMonth();
  const query = el("expenseSearch").value.trim().toLowerCase();
  const allRecords = businessData.expenses.map(expenseClientRecord);
  const dailyRecords = allRecords.filter((record) => record.kind === "daily");
  const subscriptionRecords = allRecords.filter((record) => record.kind === "subscription");
  const monthRecords = allRecords.filter((record) => !month || record.date.startsWith(month));
  const monthDailyRecords = monthRecords.filter((record) => record.kind === "daily");
  const monthSubscriptionRecords = monthRecords.filter((record) => record.kind === "subscription");
  const budget = selectedExpenseBudget(month);
  const monthlyAllocated = budget.dailyBudget + budget.subscriptionBudget;
  const monthlySpent = monthRecords.reduce((sum, record) => sum + record.amount, 0);
  const previousBalance = expenseCarryBefore(month, allRecords);
  const carriedBalance = Math.max(0, previousBalance);
  const previousDeficit = Math.max(0, -previousBalance);
  const availableAfterPreviousBalance = monthlyAllocated + previousBalance;
  const monthlyRemaining = Math.max(0, availableAfterPreviousBalance - monthlySpent);
  const monthlyExtra = Math.max(0, monthlySpent - availableAfterPreviousBalance);
  const selectedYear = month.slice(0, 4) || localDate().slice(0, 4);
  const yearRecords = allRecords.filter((record) => record.date.startsWith(`${selectedYear}-`));
  const yearDaily = yearRecords.filter((record) => record.kind === "daily").reduce((sum, record) => sum + record.amount, 0);
  const yearSubscriptions = yearRecords.filter((record) => record.kind === "subscription").reduce((sum, record) => sum + record.amount, 0);
  el("expenseMonthBudget").textContent = money(monthlyAllocated);
  el("expenseMonthCarry").textContent = money(carriedBalance);
  el("expenseMonthCarry").closest(".finance-summary-card").classList.remove("has-extra");
  el("expenseMonthCarryNote").textContent = carriedBalance > 0
    ? "Previous remaining balance"
    : previousDeficit > 0 ? "Previous deficit moved to Extra Needed" : "No previous balance";
  if (el("expenseBudgetSourceNote")) {
    el("expenseBudgetSourceNote").textContent = monthlyAllocated > 0
      ? `Using the saved fund for ${month}.`
      : `No monthly fund was saved for ${month}. Expenses are still included in the monthly report.`;
  }
  el("expenseMonthSpent").textContent = money(monthlySpent);
  el("expenseMonthSpentNote").textContent = `${monthDailyRecords.length} daily · ${monthSubscriptionRecords.length} subscription`;
  el("expenseMonthRemaining").textContent = money(monthlyRemaining);
  el("expenseMonthExtra").textContent = money(monthlyExtra);
  el("expenseMonthExtraNote").textContent = previousDeficit > 0
    ? `${money(previousDeficit)} previous deficit + this month`
    : `${month} monthly report`;
  el("expenseMonthRemaining").closest(".finance-summary-card").classList.toggle("has-no-balance", monthlyRemaining === 0 && monthlySpent > 0);
  el("expenseMonthExtra").closest(".finance-summary-card").classList.toggle("has-extra", monthlyExtra > 0);
  el("expenseYearTotal").textContent = money(yearDaily + yearSubscriptions);
  el("expenseYearCount").textContent = `${selectedYear}: Daily ${money(yearDaily)} · Subscription ${money(yearSubscriptions)}`;
  const records = allRecords.filter((record) => record.kind === activeExpenseTab && (!month || record.date.startsWith(month)) && (!query || `${record.name} ${record.seller} ${record.note}`.toLowerCase().includes(query)));
  el("expenseTotal").textContent = money(records.reduce((sum, record) => sum + record.amount, 0));
  el("expenseTableHead").innerHTML = activeExpenseTab === "daily"
    ? `<tr><th>Date</th><th>Product / Expense</th><th>Quantity</th><th>Amount</th><th>Payment</th><th>Note</th><th></th></tr>`
    : `<tr><th>Purchase Date</th><th>Product / Service</th><th>Price</th><th>Validity</th><th>Seller</th><th>Expiry</th><th>Refund / Warranty</th><th></th></tr>`;
  el("expenseTableBody").innerHTML = records.length ? records.map((record) => activeExpenseTab === "daily" ? `<tr>
    <td>${formatStoredDate(record.date)}</td><td><strong>${escapeHtml(record.name)}</strong></td><td>${escapeHtml(record.quantity || "—")}</td><td><strong>${money(record.amount)}</strong></td><td>${escapeHtml(record.payment || "—")}</td><td>${escapeHtml(record.note || "—")}</td><td><button class="icon-button" data-edit-expense="${record.id}"><i data-lucide="pencil"></i></button></td>
  </tr>` : `<tr>
    <td><div class="purchase-date-cell"><span>Purchased</span><strong>${formatStoredDate(record.date)}</strong></div></td><td><strong>${escapeHtml(record.name)}</strong></td><td><strong>${money(record.amount)}</strong></td><td>${escapeHtml(record.validity || "—")}</td><td>${escapeHtml(record.seller || "—")}</td><td><div class="purchase-expiry-cell"><strong>${record.expiry ? formatStoredDate(record.expiry) : "No expiry"}</strong><small class="${subscriptionExpiryInfo(record.expiry).tone}">${subscriptionExpiryInfo(record.expiry).label}</small></div></td><td>${escapeHtml(record.warranty || "—")}</td><td><button class="icon-button" data-edit-expense="${record.id}"><i data-lucide="pencil"></i></button></td>
  </tr>`).join("") : `<tr><td colspan="${activeExpenseTab === "daily" ? 7 : 8}"><div class="empty-table-state">No records found for this month.</div></td></tr>`;
  renderExpenseHistory();
}

function renderExpenseHistory() {
  if (!el("expenseHistoryList")) return;
  const selectedDate = el("expenseHistoryDate").value || localDate();
  if (!el("expenseHistoryDate").value) el("expenseHistoryDate").value = selectedDate;
  const rows = (businessData.expenseHistory || []).filter((item) => {
    const happened = new Date(item.created_at || "");
    return !Number.isNaN(happened.getTime()) && localDate(happened) === selectedDate;
  });
  el("expenseHistoryCount").textContent = `${rows.length} activit${rows.length === 1 ? "y" : "ies"}`;
  el("expenseHistoryList").innerHTML = rows.length ? rows.map((item) => {
    const action = item.action_type || "Updated";
    const typeLabel = item.record_type === "budget" ? "Monthly Fund" : item.expense_kind === "subscription" ? "Subscription Purchase" : "Daily Expense";
    const before = Number(item.before_amount || 0);
    const after = Number(item.after_amount || 0);
    const amountText = action === "Updated" ? `${money(before)} → ${money(after)}` : action === "Deleted" ? money(before) : money(after);
    const recordDateText = item.record_type === "budget" ? formatMonthName(item.record_date || currentMonth()) : formatStoredDate(item.record_date || localDate());
    const happened = new Date(item.created_at || "");
    const timeText = Number.isNaN(happened.getTime()) ? "Time unavailable" : happened.toLocaleString("en-BD", { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
    return `<article class="expense-history-item action-${String(action).toLowerCase()}"><span class="expense-history-icon"><i data-lucide="${action === "Added" ? "plus" : action === "Deleted" ? "trash-2" : "pencil"}"></i></span><div class="expense-history-copy"><div><strong>${escapeHtml(item.record_name || typeLabel)}</strong><span class="expense-history-action">${escapeHtml(action)}</span></div><small>${escapeHtml(typeLabel)} · Record date ${escapeHtml(recordDateText)}</small><p><b>${escapeHtml(item.actor_name || "Administrator")}</b> · ${escapeHtml(timeText)}</p></div><strong class="expense-history-amount">${amountText}</strong></article>`;
  }).join("") : `<div class="empty-business-state compact"><i data-lucide="history"></i><strong>No expense history for ${escapeHtml(formatStoredDate(selectedDate))}</strong><span>Choose another date or add a new expense.</span></div>`;
}

function editExpense(id) {
  const record = businessData.expenses.map(expenseClientRecord).find((item) => item.id === Number(id));
  if (!record) return;
  if (record.kind !== activeExpenseTab) setExpenseTab(record.kind);
  el("expenseId").value = record.id; el("expenseKind").value = record.kind; el("expenseDate").value = record.date; el("expenseName").value = record.name;
  el("expenseQuantity").value = record.quantity; el("expenseAmount").value = record.amount; el("expensePayment").value = record.payment || "Cash"; el("expenseSeller").value = record.seller;
  el("expenseValidity").value = record.validity; el("expenseExpiry").value = record.expiry; el("expenseWarranty").value = record.warranty; el("expenseNote").value = record.note;
  el("expenseSaveLabel").textContent = "Update Record"; el("cancelExpenseEdit").hidden = false; el("deleteExpense").hidden = false; el("expenseForm").scrollIntoView({ behavior: "smooth", block: "center" });
}

function subscriptionServiceClass(name) { return `brand-${String(name || "other").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`; }
function subscriptionInitial(name) { return String(name || "S").slice(0, 2).toUpperCase(); }
function subscriptionServiceIdentity(name) {
  const value = String(name || "Subscription").trim();
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const knownServices = [
    [/\b(chatgpt|openai)\b/, "chatgpt", "ChatGPT"],
    [/\badobe\b/, "adobe", "Adobe"],
    [/\bmagnific\b/, "magnific", "Magnific"],
    [/\bgrammarly\b/, "grammarly", "Grammarly"],
    [/\bflaticon\b/, "flaticon", "Flaticon"],
    [/\bfreepik\b/, "freepik", "Freepik"],
    [/\bcanva\b/, "canva", "Canva"],
  ];
  const known = knownServices.find(([pattern]) => pattern.test(normalized));
  return known ? { key: known[1], label: known[2] } : { key: normalized || "subscription", label: value };
}
function subscriptionExpiryInfo(expiry = "") {
  const normalized = normalizedRecordDate(expiry);
  if (!normalized) return { label: "No expiry date", tone: "neutral" };
  const today = new Date(`${localDate()}T00:00:00Z`);
  const target = new Date(`${normalized}T00:00:00Z`);
  const days = Math.round((target - today) / 86400000);
  if (days < 0) return { label: `Expired ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"} ago`, tone: "expired" };
  if (days === 0) return { label: "Expires today", tone: "warning" };
  return { label: `${days} ${days === 1 ? "day" : "days"} remaining`, tone: days <= 7 ? "warning" : "active" };
}
function setSubscriptionLogoPreview(value = "") {
  el("subscriptionLogoData").value = value;
  el("subscriptionLogoImage").src = value || "";
  el("subscriptionLogoImage").hidden = !value;
  el("subscriptionLogoPreview").classList.toggle("has-image", Boolean(value));
  el("clearSubscriptionLogo").hidden = !value;
}
function subscriptionAttachmentsFromRecord(record = {}) {
  if (Array.isArray(record.attachments)) return record.attachments;
  return record.attachmentData ? [{ data: record.attachmentData, name: record.attachmentName || "Attached file", type: record.attachmentType || "" }] : [];
}
function setSubscriptionAttachments(files = []) {
  const attachments = files.slice(0, 6);
  el("subscriptionAttachmentData").value = JSON.stringify(attachments);
  el("subscriptionAttachmentName").value = "";
  el("subscriptionAttachmentType").value = "";
  const preview = el("subscriptionAttachmentPreview");
  const clear = el("clearSubscriptionAttachment");
  if (!attachments.length) {
    preview.innerHTML = "<small>No files attached</small>";
    clear.hidden = true;
    return;
  }
  preview.innerHTML = `<div class="subscription-attachment-list">${attachments.map((file, index) => `<div class="subscription-attachment-item"><a class="subscription-attachment-link" href="${escapeHtml(file.data)}" download="${escapeHtml(file.name || "subscription-file")}"><i data-lucide="file-check-2"></i><span><strong>${escapeHtml(file.name || "Attached file")}</strong><small>Ready to save</small></span></a><button type="button" class="icon-button" data-remove-subscription-file="${index}" title="Remove file"><i data-lucide="x"></i></button></div>`).join("")}</div>`;
  clear.hidden = false;
  refreshIcons();
}
function readSubscriptionAttachment(file) {
  return new Promise((resolve, reject) => {
    const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "text/plain", "text/markdown", "text/csv", "application/json"]);
    const extensionAllowed = /\.(txt|md|csv|json)$/i.test(file?.name || "");
    if (!file || (!allowedTypes.has(file.type) && !extensionAllowed)) { reject(new Error("Choose an image or text file")); return; }
    if (file.size > 2_000_000) { reject(new Error("Attachment must be 2 MB or smaller")); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The attachment could not be read"));
    reader.onload = () => resolve({ data: String(reader.result || ""), name: file.name.slice(0, 180), type: file.type || "text/plain" });
    reader.readAsDataURL(file);
  });
}
function resizeSubscriptionLogo(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\/(png|jpe?g|webp)$/i.test(file.type)) { reject(new Error("Choose a PNG, JPG or WebP logo")); return; }
    if (file.size > 4_000_000) { reject(new Error("Logo file must be smaller than 4 MB")); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The logo could not be read"));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("The selected logo is not a valid image"));
      image.onload = () => {
        const size = 256;
        const scale = Math.min(size / image.width, size / image.height, 1);
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement("canvas"); canvas.width = size; canvas.height = size;
        const context = canvas.getContext("2d");
        context.clearRect(0, 0, size, size);
        context.drawImage(image, Math.round((size - width) / 2), Math.round((size - height) / 2), width, height);
        resolve(canvas.toDataURL("image/webp", .86));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function renderSubscriptions() {
  if (!el("subscriptionServiceGrid") || !el("activeSubscriptionGrid") || !el("expiredSubscriptionGrid")) return;
  const newestSubscriptionFirst = (left, right) => {
    const leftDate = normalizedRecordDate(left.purchaseDate) || "0000-00-00";
    const rightDate = normalizedRecordDate(right.purchaseDate) || "0000-00-00";
    return rightDate.localeCompare(leftDate) || Number(right.id || 0) - Number(left.id || 0);
  };
  const allSubscriptionRecords = [...(businessData.subscriptions || [])].sort(newestSubscriptionFirst);
  const isExpired = (record) => record.status === "Expired" || subscriptionExpiryInfo(record.expiry).tone === "expired";
  const serviceGroups = [...allSubscriptionRecords.reduce((groups, record) => {
    const identity = subscriptionServiceIdentity(record.name);
    if (!groups.has(identity.key)) groups.set(identity.key, { ...identity, records: [] });
    groups.get(identity.key).records.push(record);
    return groups;
  }, new Map()).values()].sort((left, right) => left.label.localeCompare(right.label));
  if (activeSubscriptionServiceKey && !serviceGroups.some((group) => group.key === activeSubscriptionServiceKey)) activeSubscriptionServiceKey = "";
  el("subscriptionServiceBrowser").hidden = Boolean(activeSubscriptionServiceKey);
  el("subscriptionAccountBrowser").hidden = !activeSubscriptionServiceKey;
  el("subscriptionServiceCount").textContent = `${serviceGroups.length} service${serviceGroups.length === 1 ? "" : "s"}`;
  el("subscriptionServiceGrid").innerHTML = serviceGroups.length ? serviceGroups.map((group) => {
    const logoRecord = group.records.find((record) => record.logo) || group.records[0];
    const available = group.records.filter((record) => !isExpired(record)).length;
    const expired = group.records.length - available;
    return `<button class="subscription-service-tile" type="button" data-open-subscription-service="${escapeHtml(group.key)}"><span class="subscription-service-tile-logo service-logo ${subscriptionServiceClass(group.label)}">${logoRecord.logo ? `<img src="${escapeHtml(logoRecord.logo)}" alt="${escapeHtml(group.label)} logo" />` : subscriptionInitial(group.label)}</span><span class="subscription-service-tile-copy"><strong>${escapeHtml(group.label)}</strong><small>${group.records.length} account${group.records.length === 1 ? "" : "s"}</small></span><span class="subscription-service-tile-status"><b>${available} active</b>${expired ? `<small>${expired} expired</small>` : ""}</span><i data-lucide="chevron-right"></i></button>`;
  }).join("") : `<div class="empty-business-state compact"><i data-lucide="key-round"></i><strong>No subscriptions yet</strong><span>Saved services will appear here as logo cards.</span>${isAdmin() ? `<button class="primary-button" type="button" data-open-subscription><i data-lucide="plus"></i> Add Subscription</button>` : ""}</div>`;
  if (!activeSubscriptionServiceKey) { refreshIcons(); return; }
  const selectedGroup = serviceGroups.find((group) => group.key === activeSubscriptionServiceKey);
  el("selectedSubscriptionService").textContent = `${selectedGroup.label} Accounts`;
  const allRecords = allSubscriptionRecords.filter((record) => subscriptionServiceIdentity(record.name).key === activeSubscriptionServiceKey);
  const query = String(el("subscriptionSearch")?.value || "").trim().toLowerCase();
  const viewFilter = el("subscriptionViewFilter")?.value || "all";
  const serviceKey = (record) => subscriptionServiceIdentity(record.name).key;
  const serviceCounts = allRecords.reduce((counts, record) => {
    const key = serviceKey(record);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
  const records = allRecords.filter((record) => {
    const expiryTone = subscriptionExpiryInfo(record.expiry).tone;
    const expired = isExpired(record);
    const matchesView = viewFilter === "all"
      || (viewFilter === "active" && !expired)
      || (viewFilter === "expiring" && !expired && (record.status === "Expiring" || expiryTone === "warning"))
      || (viewFilter === "expired" && expired);
    if (!matchesView) return false;
    if (!query) return true;
    const searchText = [record.name, record.login, record.note, ...subscriptionAttachmentsFromRecord(record).map((file) => file.name)].filter(Boolean).join(" ").toLowerCase();
    return searchText.includes(query);
  });
  const expiredRecords = records.filter(isExpired);
  const activeRecords = records.filter((record) => !isExpired(record));
  const allExpiredRecords = allRecords.filter(isExpired);
  const allActiveRecords = allRecords.filter((record) => !isExpired(record));
  const active = allActiveRecords.filter((record) => (record.status || "Active") === "Active" && subscriptionExpiryInfo(record.expiry).tone !== "warning").length;
  const expiring = allActiveRecords.length - active;
  el("subscriptionSummary").innerHTML = `<article><span>${query || viewFilter !== "all" ? "Matching results" : "Available services"}</span><strong>${records.length}</strong><small>${query || viewFilter !== "all" ? "Current search and filter" : "Visible to your account"}</small></article><article><span>Active</span><strong>${active}</strong><small>Ready to use</small></article><article><span>Expiring</span><strong>${expiring}</strong><small>Needs attention</small></article><article><span>Expired</span><strong>${allExpiredRecords.length}</strong><small>Saved in history</small></article>`;
  el("activeSubscriptionCount").textContent = activeRecords.length;
  el("expiredSubscriptionCount").textContent = expiredRecords.length;
  const subscriptionCard = (record, expiredCard = false) => {
    const expiryInfo = subscriptionExpiryInfo(record.expiry);
    const effectiveStatus = expiredCard ? "Expired" : (expiryInfo.tone === "warning" ? "Expiring" : (record.status || "Active"));
    const sameService = allRecords.filter((item) => serviceKey(item) === serviceKey(record));
    const accountNumber = sameService.findIndex((item) => Number(item.id) === Number(record.id)) + 1;
    const attachments = subscriptionAttachmentsFromRecord(record);
    const accountIdentity = record.login || (attachments.length ? `${attachments.length} login file${attachments.length === 1 ? "" : "s"} attached` : (record.secret ? "Login instruction saved" : "Login details not added"));
    return `<article class="subscription-card${expiredCard ? " is-expired" : ""}">
    <div class="subscription-card-head"><div class="service-logo ${subscriptionServiceClass(record.name)}">${record.logo ? `<img src="${escapeHtml(record.logo)}" alt="${escapeHtml(record.name)} logo" />` : subscriptionInitial(record.name)}</div><div class="subscription-service-copy"><small class="subscription-card-kicker">OFFICE SUBSCRIPTION</small><strong>${escapeHtml(record.name)}</strong><span class="subscription-account-identity"><i data-lucide="user-round"></i>${escapeHtml(accountIdentity)}</span>${serviceCounts[serviceKey(record)] > 1 ? `<b class="subscription-duplicate-badge">Account ${accountNumber} of ${serviceCounts[serviceKey(record)]}</b>` : ""}</div>${statusBadge(effectiveStatus)}</div>
    ${record.login ? `<div class="credential-row"><span>Login</span><code>${escapeHtml(record.login)}</code><button class="icon-button copy-credential" data-copy-value="${escapeHtml(record.login)}" title="Copy login"><i data-lucide="copy"></i></button></div>` : ""}
    ${record.secret ? `<div class="credential-row"><span>Password / Instruction</span><code class="secret-value" data-secret-value="${escapeHtml(record.secret)}">••••••••</code><button class="icon-button reveal-credential" title="Show or hide"><i data-lucide="eye"></i></button><button class="icon-button copy-credential" data-copy-value="${escapeHtml(record.secret)}" title="Copy"><i data-lucide="copy"></i></button></div>` : ""}
    <div class="subscription-date-grid"><div><span><i data-lucide="shopping-bag"></i>Purchased</span><strong>${record.purchaseDate ? formatStoredDate(normalizedRecordDate(record.purchaseDate)) : "Not recorded"}</strong></div><div><span><i data-lucide="calendar-days"></i>Expires</span><strong>${record.expiry ? formatStoredDate(normalizedRecordDate(record.expiry)) : "No expiry"}</strong></div></div>
    <div class="subscription-expiry-state ${expiryInfo.tone}"><i data-lucide="timer"></i>${expiryInfo.label}</div>
    <div class="subscription-meta"><span><i data-lucide="users"></i>${record.everyone ? "Everyone" : `${record.members?.length || 0} employees`}</span></div>
    ${record.note ? `<div class="subscription-note">${linkifySubscriptionNote(record.note)}</div>` : ""}
    ${attachments.map((file) => `<a class="subscription-card-attachment" href="${escapeHtml(file.data)}" download="${escapeHtml(file.name || "subscription-file")}"><i data-lucide="paperclip"></i><span><strong>${escapeHtml(file.name || "Attached file")}</strong><small>Open or download</small></span></a>`).join("")}
    ${isAdmin() ? `<button class="secondary-button edit-subscription" data-edit-subscription="${record.id}"><i data-lucide="pencil"></i> Edit</button>` : ""}
  </article>`; };
  const hasFinderFilter = Boolean(query || viewFilter !== "all");
  el("activeSubscriptionGrid").innerHTML = activeRecords.length ? activeRecords.map((record) => subscriptionCard(record)).join("") : `<div class="empty-business-state compact"><i data-lucide="${hasFinderFilter ? "search-x" : "key-round"}"></i><strong>${hasFinderFilter ? "No matching active subscriptions" : "No active subscriptions"}</strong><span>${hasFinderFilter ? "Try another service name, login or filter." : "New and renewed accounts will appear here."}</span>${isAdmin() && !hasFinderFilter ? `<button class="primary-button" type="button" data-open-subscription><i data-lucide="plus"></i> Add Subscription</button>` : ""}</div>`;
  el("expiredSubscriptionGrid").innerHTML = expiredRecords.length ? expiredRecords.map((record) => subscriptionCard(record, true)).join("") : `<div class="empty-business-state compact"><i data-lucide="${hasFinderFilter ? "search-x" : "archive"}"></i><strong>${hasFinderFilter ? "No matching expired subscriptions" : "No expired subscriptions"}</strong><span>${hasFinderFilter ? "Try another service name, login or filter." : "Expired records will be kept here automatically."}</span></div>`;
}

function openSubscriptionDialog(id = "") {
  const record = businessData.subscriptions.find((item) => Number(item.id) === Number(id));
  el("subscriptionForm").reset(); el("subscriptionId").value = record?.id || ""; el("subscriptionDialogTitle").textContent = record ? "Edit Subscription" : "Add Subscription";
  el("subscriptionName").value = record?.name || ""; el("subscriptionLogin").value = record?.login || ""; setSubscriptionLogoPreview(record?.logo || "");
  el("subscriptionSecret").type = "password"; el("subscriptionSecret").value = record?.secret || ""; el("subscriptionPurchaseDate").value = record ? normalizedRecordDate(record.purchaseDate) : localDate(); el("subscriptionExpiry").value = normalizedRecordDate(record?.expiry); el("subscriptionStatus").value = record?.status || "Active"; el("subscriptionNote").value = record?.note || "";
  setSubscriptionAttachments(subscriptionAttachmentsFromRecord(record));
  el("subscriptionSecret").required = false;
  el("subscriptionEveryone").checked = record ? Boolean(record.everyone) : true;
  el("subscriptionMemberAccess").innerHTML = state.members.map((member) => `<label><input type="checkbox" value="${member.id}" ${record?.members?.includes(member.id) ? "checked" : ""} /> ${escapeHtml(member.name)}</label>`).join("");
  el("deleteSubscription").hidden = !record; el("subscriptionMemberAccess").classList.toggle("is-disabled", el("subscriptionEveryone").checked);
  el("subscriptionDialog").showModal(); refreshIcons();
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[char]));
}

function linkifySubscriptionNote(value = "") {
  return String(value).split(/(https?:\/\/[^\s<>"']+)/gi).map((part) => {
    if (!/^https?:\/\//i.test(part)) return escapeHtml(part);
    const url = part.replace(/[),.;!?]+$/, "");
    const trailing = part.slice(url.length);
    const host = url.replace(/^https?:\/\//i, "").split(/[/?#]/)[0].replace(/^www\./i, "") || "Direct access";
    return `<div class="subscription-direct-link"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="Open ${escapeHtml(url)}"><span class="subscription-direct-link-icon"><i data-lucide="external-link"></i></span><span><strong>${escapeHtml(host)}</strong><small>Open link</small></span></a><button type="button" class="subscription-copy-link" data-copy-subscription-link="${escapeHtml(url)}" title="Copy complete link"><i data-lucide="copy"></i><span>Copy</span></button></div>${escapeHtml(trailing)}`;
  }).join("").replace(/\n/g, "<br>");
}

async function copyText(value = "") {
  const text = String(value);
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const input = document.createElement("textarea");
  input.value = text;
  input.setAttribute("readonly", "");
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();
  const copied = document.execCommand("copy");
  input.remove();
  if (!copied) throw new Error("Copy was not available");
}

function joiningDuration(joinDate = "") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joinDate)) return "Joining date not added";
  const start = new Date(`${joinDate}T00:00:00+06:00`);
  const end = new Date(`${localDate()}T00:00:00+06:00`);
  const days = Math.max(0, Math.floor((end - start) / 86400000));
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} with the office`;
  const years = Math.floor(days / 365);
  const months = Math.floor((days % 365) / 30);
  const parts = [];
  if (years) parts.push(`${years} year${years === 1 ? "" : "s"}`);
  if (months) parts.push(`${months} month${months === 1 ? "" : "s"}`);
  return `${parts.join(" ")} · ${days} days total`;
}

function joiningMonthDuration(joinDate = "") {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joinDate)) return "";
  const [startYear, startMonth] = joinDate.split("-").map(Number);
  const [currentYear, currentMonthNumber] = localDate().split("-").map(Number);
  const months = Math.max(0, (currentYear - startYear) * 12 + currentMonthNumber - startMonth);
  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;
  const parts = [];
  if (years) parts.push(`${years} year${years === 1 ? "" : "s"}`);
  if (remainingMonths || !years) parts.push(`${remainingMonths} month${remainingMonths === 1 ? "" : "s"}`);
  return parts.join(" ");
}

function reportScreenshotMarkup(entry) {
  if (!Array.isArray(entry.reportScreenshots) || !entry.reportScreenshots.length) return "";
  return `<div class="report-screenshot-section"><strong>Attached screenshots (${entry.reportScreenshots.length})</strong><div class="report-screenshot-grid">${entry.reportScreenshots.map((item, index) => `<div class="report-screenshot-item"><a class="report-screenshot-link" href="/api/report-screenshots/${Number(item.id)}" target="_blank" rel="noopener" title="Open ${escapeHtml(item.name || `Screenshot ${index + 1}`)}"><img src="/api/report-screenshots/${Number(item.id)}" alt="${escapeHtml(item.name || `Report screenshot ${index + 1}`)}" loading="lazy"/><span>${escapeHtml(item.name || `Screenshot ${index + 1}`)}</span></a><button class="icon-button report-screenshot-delete" type="button" data-delete-report-screenshot="${Number(item.id)}" aria-label="Delete report screenshot"><i data-lucide="trash-2"></i></button></div>`).join("")}</div></div>`;
}

async function removeReportScreenshot(screenshotId) {
  if (!screenshotId || !window.confirm("Delete this report screenshot?")) return;
  try {
    await apiFetch(`/api/report-screenshots/${screenshotId}`, { method: "DELETE" });
    await reloadSecureData();
    showToast("Report screenshot deleted");
  } catch (error) { showToast(error.message); }
}

function renderWorkReports() {
  const employeeMonthlyView = !isAdmin();
  if (employeeMonthlyView) activeWorkReportMode = "monthly";
  const reportHeading = document.querySelector("#workreportsView .report-reader-heading h2");
  const reportCopy = document.querySelector("#workreportsView .report-reader-heading h2 + p");
  const reportModeSwitch = document.querySelector("#workreportsView .work-report-view-switch");
  if (reportHeading) reportHeading.textContent = employeeMonthlyView ? "My Monthly Work Reports" : "Daily Work Reports";
  if (reportCopy) reportCopy.textContent = employeeMonthlyView
    ? "Review all of your submitted and pending work reports for the selected month."
    : "Review one day across the whole team or open an employee's complete monthly report.";
  if (reportModeSwitch) reportModeSwitch.hidden = employeeMonthlyView;
  const previousMember = el("workReportMember").value || "all";
  const members = visibleMembers();
  el("workReportMember").innerHTML = `<option value="all">${isAdmin() ? "All employees" : "My reports"}</option>${members.map((member) => `<option value="${member.id}">${memberCodePrefix(member)}${escapeHtml(member.name)}</option>`).join("")}`;
  el("workReportMember").value = state.members.some((member) => member.id === previousMember) ? previousMember : "all";
  const day = el("workReportDay")?.value || localDate();
  const month = el("workReportDate").value || currentMonth();
  const memberFilter = el("workReportMember").value;
  const statusFilter = el("workReportStatus").value;
  const visibleMemberIds = new Set(members.map((member) => member.id));
  document.querySelectorAll("[data-work-report-mode]").forEach((button) => {
    const active = button.dataset.workReportMode === activeWorkReportMode;
    button.classList.toggle("active", active); button.setAttribute("aria-selected", String(active));
  });
  if (el("workReportDayField")) el("workReportDayField").hidden = activeWorkReportMode !== "daily";
  if (el("workReportMonthField")) el("workReportMonthField").hidden = activeWorkReportMode !== "monthly";
  if (el("workReportMemberStrip")) {
    el("workReportMemberStrip").hidden = !isAdmin() || activeWorkReportMode !== "monthly";
    el("workReportMemberStrip").innerHTML = isAdmin() && activeWorkReportMode === "monthly" ? members.map((member) => {
      const reportDays = Object.values(state.entries).filter((entry) => entry.memberId === member.id && String(entry.date || "").startsWith(`${month}-`) && !["Absent", "Leave"].includes(entry.attendance) && (entry.morningIn || reportSubmitted(entry)));
      const submittedCount = reportDays.filter(reportSubmitted).length;
      const requiredCount = reportDays.length;
      const pendingCount = Math.max(0, requiredCount - submittedCount);
      const progress = requiredCount ? Math.min(100, Math.round((submittedCount / requiredCount) * 100)) : 0;
      const note = requiredCount === 0 ? "No attendance yet" : pendingCount ? `${pendingCount} ${pendingCount === 1 ? "report" : "reports"} pending` : "All reports submitted";
      const tone = pendingCount ? " has-pending" : requiredCount ? " is-complete" : "";
      return `<button type="button" class="work-report-member-chip${memberFilter === member.id ? " active" : ""}${tone}" data-work-report-member="${member.id}" aria-label="View ${escapeHtml(member.name)} reports for ${formatMonthName(month)}">
        <span class="work-report-member-head">${avatar(member)}<span><strong>${escapeHtml(member.name)}</strong><small>${accountCode(member)} · ${formatMonthName(month)}</small></span></span>
        <span class="work-report-member-progress"><span style="width:${progress}%"></span></span>
        <span class="work-report-member-numbers"><strong>${submittedCount}/${requiredCount} reports</strong><small>${escapeHtml(note)}</small></span>
      </button>`;
    }).join("") : "";
  }
  let entries;
  if (activeWorkReportMode === "daily") {
    entries = members
      .filter((member) => memberFilter === "all" || member.id === memberFilter)
      .map((member) => ({ member, entry: getEntry(day, member.id) }));
  } else {
    entries = Object.values(state.entries)
      .filter((entry) => String(entry.date || "").startsWith(`${month}-`) && visibleMemberIds.has(entry.memberId))
      .filter((entry) => memberFilter === "all" || entry.memberId === memberFilter)
      .filter((entry) => entry.morningIn || reportSubmitted(entry))
      .map((entry) => ({ member: memberById(entry.memberId), entry }))
      .filter(({ member }) => member);
  }
  entries = entries.filter(({ entry }) => statusFilter === "all" || (reportSubmitted(entry) ? "Submitted" : "Pending") === statusFilter);
  entries.sort((a, b) => b.entry.date.localeCompare(a.entry.date) || a.member.name.localeCompare(b.member.name));
  const totalHours = entries.reduce((sum, item) => sum + reportableHours(item.entry), 0);
  const submitted = entries.filter(({ entry }) => reportSubmitted(entry)).length;
  const totalAway = entries.reduce((sum, item) => sum + reportableBreakHours(item.entry), 0);
  const selectedMember = memberFilter === "all" ? null : memberById(memberFilter);
  const periodLabel = activeWorkReportMode === "daily" ? formatStoredDate(day) : formatMonthName(month);
  const scopeLabel = selectedMember ? escapeHtml(selectedMember.name) : activeWorkReportMode === "daily" ? "team" : "all employees";
  el("workReportSummary").innerHTML = `<div><span>${activeWorkReportMode === "daily" ? "Daily report status" : "Monthly report status"}</span><strong>${submitted}/${entries.length}</strong><small>submitted</small></div><div><span>Period</span><strong>${periodLabel}</strong><small>${scopeLabel}</small></div><div><span>Effective work</span><strong>${formatHours(totalHours)}</strong><small>selected reports</small></div><div><span>Away time</span><strong>${formatHours(totalAway)}</strong><small>lunch + personal</small></div>`;
  el("workReportList").innerHTML = entries.length ? entries.map(({ member, entry }) => {
    const awayDetails = entryBreaks(entry).map((item) => {
      const label = item.type === "lunch" || item.reason === "Lunch Break" ? "Lunch Break" : `Personal Out (${item.reason || "Personal work"})`;
      return `${label}: ${formatPunchTime(item.start)}–${item.end ? formatPunchTime(item.end) : "Active"}`;
    }).join(" · ");
    const hasAttendance = Boolean(entry.morningIn || entry.attendance === "Leave");
    return `<article class="work-report-card${reportSubmitted(entry) ? " report-submitted" : " report-pending"}"><div class="work-report-card-header"><div class="report-person">${avatar(member)}<div><strong>${escapeHtml(member.name)}</strong><small>${accountCode(member)}${entry.attendance === "Leave" ? " · On leave" : !hasAttendance ? " · No check-in" : ""}</small></div></div><div class="report-date-status"><time>${formatStoredDate(entry.date)}</time>${statusBadge(reportSubmitted(entry) ? "Submitted" : "Pending")}</div></div><div class="work-report-card-body"><div class="report-copy"><h3>Daily Work Report</h3><p>${escapeHtml(entry.work || (hasAttendance ? "No work report was submitted." : "No attendance or work report was recorded for this date."))}</p>${awayDetails ? `<p class="report-notes"><strong>Away:</strong> ${escapeHtml(awayDetails)}</p>` : ""}${reportScreenshotMarkup(entry)}</div><div class="report-time-grid"><div class="report-time-stat"><span>Check in</span><strong>${formatPunchTime(entry.morningIn)}</strong></div><div class="report-time-stat"><span>Check out</span><strong>${formatPunchTime(entry.finalOut)}</strong></div><div class="report-time-stat"><span>Effective work</span><strong>${formatHours(reportableHours(entry))}</strong></div><div class="report-time-stat"><span>Lunch / Personal</span><strong>${formatHours(lunchHours(entry))} / ${formatHours(personalHours(entry))}</strong></div></div></div></article>`;
  }).join("") : `<div class="no-report-state">No work reports match these filters.</div>`;
  refreshIcons();
}

function renderLeaveFormState() {
  const halfDay = el("leaveDuration")?.value === "half";
  if (el("leaveSessionField")) el("leaveSessionField").hidden = !halfDay;
  if (el("leaveToField")) el("leaveToField").hidden = halfDay;
  if (halfDay && el("leaveFrom") && el("leaveTo")) el("leaveTo").value = el("leaveFrom").value;
}

function renderLeave() {
  const selectedEmployee = el("leaveEmployee").value;
  el("leaveEmployee").innerHTML = state.members.map((member) => `<option value="${member.id}">${memberCodePrefix(member)}${escapeHtml(member.name)}</option>`).join("");
  if (state.members.some((member) => member.id === selectedEmployee)) el("leaveEmployee").value = selectedEmployee;
  document.querySelectorAll("[data-leave-mode]").forEach((button) => {
    const active = button.dataset.leaveMode === activeLeaveMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  el("leaveForm").hidden = activeLeaveMode !== "add";
  el("leaveOverviewPanel").hidden = activeLeaveMode !== "overview";
  renderLeaveFormState();

  const yearInput = el("leaveYear");
  const requestedYear = String(yearInput?.value || localDate().slice(0, 4));
  const selectedYear = /^\d{4}$/.test(requestedYear) ? requestedYear : localDate().slice(0, 4);
  if (yearInput) yearInput.value = selectedYear;
  const allLeaveRows = Object.values(state.entries)
    .filter((entry) => entry.attendance === "Leave")
    .map((entry) => ({ member: memberById(entry.memberId), entry }))
    .filter(({ member }) => Boolean(member))
    .sort((a, b) => `${b.entry.date}_${b.entry.updatedAt || ""}`.localeCompare(`${a.entry.date}_${a.entry.updatedAt || ""}`));
  const leaveRows = allLeaveRows.filter(({ entry }) => String(entry.date || "").startsWith(`${selectedYear}-`));
  const todayCount = allLeaveRows.filter(({ entry }) => entry.date === localDate()).reduce((sum, { entry }) => sum + leaveDayValue(entry), 0);
  const sickCount = leaveRows.filter(({ entry }) => entry.leaveType === "Sick Leave").reduce((sum, { entry }) => sum + leaveDayValue(entry), 0);
  const totalLeaveDays = leaveRows.reduce((sum, { entry }) => sum + leaveDayValue(entry), 0);
  const leaveBalances = state.members.map((member) => ({ member, usage: leaveUsage(member.id, selectedYear) })).sort((a, b) => b.usage.used - a.usage.used || a.member.name.localeCompare(b.member.name));
  if (!state.members.some((member) => member.id === selectedLeaveMemberId)) selectedLeaveMemberId = leaveBalances[0]?.member.id || null;
  const selectedMember = memberById(selectedLeaveMemberId);
  const overLimitCount = leaveBalances.filter(({ usage }) => usage.over > 0).length;
  el("leaveSummary").innerHTML = `
    <article><span>Today's leave</span><strong>${todayCount}</strong><small>${formatStoredDate(localDate())}</small></article>
    <article><span>${selectedYear} leave days</span><strong>${totalLeaveDays}</strong><small>${leaveRows.length} saved records</small></article>
    <article><span>${selectedYear} sick leave</span><strong>${sickCount}</strong><small>Selected year</small></article>
    <article><span>Full-year limit</span><strong>${YEARLY_LEAVE_LIMIT}</strong><small>${overLimitCount ? `${overLimitCount} employee${overLimitCount === 1 ? "" : "s"} over limit` : "Joining-year allowance is prorated"}</small></article>`;
  el("leaveBalanceList").innerHTML = leaveBalances.map(({ member, usage }) => {
    const percent = usage.limit > 0 ? Math.min(100, Math.round((usage.used / usage.limit) * 100)) : 0;
    const note = usage.joinDateMissing ? "Add joining date for automatic allowance" : usage.over > 0 ? `Over limit by ${usage.over} days` : `${usage.remaining} days remaining`;
    const selected = member.id === selectedLeaveMemberId;
    return `<article class="leave-balance-card ${leaveUsageClass(usage)}${selected ? " active" : ""}" data-scroll-leave="${member.id}" tabindex="0" role="button" aria-pressed="${selected}" aria-label="Show ${escapeHtml(member.name)} leave records">
      <div class="leave-balance-person">${avatar(member)}<div><strong>${escapeHtml(member.name)}</strong><small>${accountCode(member)} · ${usage.year}</small></div></div>
      <div class="leave-progress" aria-label="${escapeHtml(member.name)} leave usage"><span style="width:${percent}%"></span></div>
      <div class="leave-balance-numbers"><strong>${usage.used}/${usage.limit} days</strong><small>${escapeHtml(note)}</small></div>
    </article>`;
  }).join("");
  const selectedRows = leaveRows.filter(({ member }) => member.id === selectedLeaveMemberId).map(({ entry }) => entry);
  const selectedUsage = selectedMember ? leaveUsage(selectedMember.id, selectedYear) : null;
  el("leaveRecordsTitle").textContent = selectedMember ? `${selectedMember.name} · Leave History` : "Employee Leave History";
  el("leaveRecordsDescription").textContent = selectedMember ? `${selectedRows.length} saved record${selectedRows.length === 1 ? "" : "s"} for ${selectedYear}. Select another employee card to switch.` : "Select an employee to review saved leave records.";
  el("leaveSelectedYear").textContent = selectedYear;
  el("leaveRecordGroups").innerHTML = selectedMember && selectedRows.length ? (() => {
    const member = selectedMember;
    const rows = selectedRows;
    const usage = selectedUsage;
    const note = usage.joinDateMissing ? "Add joining date for automatic allowance" : usage.over > 0 ? `Over limit by ${usage.over} days` : `${usage.remaining} days remaining`;
    return `<article class="leave-record-group ${leaveUsageClass(usage)}" id="leave-record-${member.id}">
      <div class="leave-record-group-head">
        <div class="leave-record-person">${avatar(member)}<div><strong>${escapeHtml(member.name)}</strong><small>${accountCode(member)} · ${usage.used}/${usage.limit} days used · ${escapeHtml(note)}</small></div></div>
        <span class="leave-record-count">${rows.length} record${rows.length === 1 ? "" : "s"}</span>
      </div>
      <div class="leave-record-list">
        ${rows.map((entry) => `<div class="leave-record-row">
          <div class="leave-record-date"><span>Date</span><strong>${formatStoredDate(entry.date)}</strong></div>
          <div class="leave-record-type"><span>Leave Type</span>${statusBadge(entry.leaveType || "Leave")}</div>
          <div class="leave-record-duration"><span>Duration</span>${statusBadge(leaveDurationLabel(entry))}</div>
          <div class="leave-record-reason"><span>Reason</span><strong>${escapeHtml(entry.leaveReason || "No reason added")}</strong></div>
          <button class="danger-text-button remove-leave-button" data-remove-leave="${member.id}" data-date="${entry.date}"><i data-lucide="trash-2"></i> Remove</button>
        </div>`).join("")}
      </div>
    </article>`;
  })() : `<div class="empty-table-state leave-empty-state"><i data-lucide="calendar-search"></i><strong>No ${selectedYear} leave records for ${escapeHtml(selectedMember?.name || "this employee")}</strong><small>Choose another employee above or use Add Leave to record a new entry.</small></div>`;
  const deletedRows = selectedMember ? (workflow.deletedLeaves || [])
    .filter((item) => item.employeeId === selectedMember.id && String(item.date || "").startsWith(`${selectedYear}-`)) : [];
  el("deletedLeaveHistory").innerHTML = selectedMember ? `<section class="deleted-leave-history">
    <div class="panel-heading compact"><div><h3>Deleted Leave History</h3><p>Audit-only records removed by an administrator.</p></div><span class="leave-record-count">${deletedRows.length}</span></div>
    ${deletedRows.length ? `<div class="leave-record-list">${deletedRows.map((item) => `<div class="leave-record-row">
      <div class="leave-record-date"><span>Date</span><strong>${formatStoredDate(item.date)}</strong></div>
      <div class="leave-record-type"><span>Leave Type</span>${statusBadge(item.leaveType || "Leave")}</div>
      <div class="leave-record-duration"><span>Duration</span>${statusBadge(item.leaveDuration === "half" ? `Half Day${item.leaveSession ? ` - ${item.leaveSession}` : ""}` : "Full Day")}</div>
      <div class="leave-record-reason"><span>Reason</span><strong>${escapeHtml(item.leaveReason || "No reason added")}</strong><small>Removed ${escapeHtml(item.removedAt ? new Date(item.removedAt).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }) : "")}</small></div>
    </div>`).join("")}</div>` : `<div class="empty-table-state leave-empty-state"><i data-lucide="history"></i><strong>No deleted leave records</strong><small>No removed leave was found for ${selectedYear}.</small></div>`}
  </section>` : "";
  const todayRows = todaysEntries(localDate()).filter(({ entry }) => entry.attendance === "Leave");
  el("todayLeaveList").innerHTML = todayRows.length ? todayRows.map(({ member, entry }) => `<div class="today-leave-row">${avatar(member)}<div><strong>${escapeHtml(member.name)}</strong><small>${escapeHtml(entry.leaveType || "Leave")} · ${escapeHtml(leaveDurationLabel(entry))}${entry.leaveReason ? ` · ${escapeHtml(entry.leaveReason)}` : ""}</small></div></div>`).join("") : `<div class="no-leave-today"><strong>Full team available</strong><small>No leave recorded for today.</small></div>`;
  refreshIcons();
}

function renderSchedule() {
  const items = [...(workflow.holidays || [])].sort((a, b) => b.date.localeCompare(a.date));
  el("officeScheduleList").innerHTML = items.length ? items.map((item) => {
    const [, month, day] = item.date.split("-");
    const special = item.day_type === "working_day";
    const detail = special
      ? `${formatPunchTime(item.start_time)}–${formatPunchTime(item.end_time)} · Check-In closes ${formatPunchTime(item.check_in_cutoff)}`
      : "Office closed · Excluded from working days and absence";
    return `<div class="calendar-row"><div class="calendar-date-box"><strong>${day}</strong><span>${formatStoredDate(item.date).split(" ")[1]}</span></div><div><strong>${escapeHtml(item.name)}</strong><small>${formatStoredDate(item.date)} · ${detail}</small></div>${statusBadge(special ? "Special Hours" : "Office Closed")}<button class="icon-button" data-delete-schedule="${item.id}" title="Delete schedule" aria-label="Delete ${escapeHtml(item.name)}"><i data-lucide="trash-2"></i></button></div>`;
  }).join("") : `<div class="empty-workflow"><i data-lucide="calendar-check-2"></i><strong>No schedule changes saved</strong><span>Friday will still remain the automatic weekly holiday.</span></div>`;
}

function requestKindLabel(kind) {
  return kind === "late_checkin" ? "Late Check-In" : kind === "leave" ? "Leave Request" : "Attendance Correction";
}

function renderRequests() {
  el("requestsHeading").textContent = isAdmin() ? "Employee Requests" : "My Requests";
  el("requestsIntro").textContent = isAdmin() ? "Approve or reject attendance, late check-in, and leave requests." : "Request a correction, late check-in, or leave. Your administrator will review it.";
  el("requestListTitle").textContent = isAdmin() ? "All Employee Requests" : "Request History";
  const requests = workflow.requests || [];
  el("workflowRequestList").innerHTML = requests.length ? requests.map((item) => {
    const member = memberById(item.employee_id);
    const name = item.employee_name || member?.name || item.employee_id;
    const dateText = item.date_from === item.date_to ? formatStoredDate(item.date_from) : `${formatStoredDate(item.date_from)} – ${formatStoredDate(item.date_to)}`;
    const detail = item.kind === "leave" ? `${item.leave_type} · ${leaveDurationLabel(item)}` : item.kind === "correction" ? `${({ morningIn: "Check In", lunchOut: "Lunch Start", afternoonIn: "Lunch End", finalOut: "Check Out" })[item.request_type] || item.request_type} → ${formatPunchTime(item.requested_time)}` : `Requested at ${formatPunchTime(item.requested_time)}`;
    const actions = isAdmin() && item.status === "Pending" ? `<div class="request-actions"><button class="secondary-button approve-request" data-review-request="${item.id}" data-review-status="Approved"><i data-lucide="check"></i> Approve</button><button class="secondary-button reject-request" data-review-request="${item.id}" data-review-status="Rejected"><i data-lucide="x"></i> Reject</button></div>` : "";
    return `<article class="request-card"><div class="request-card-main"><div class="request-kind-icon"><i data-lucide="${item.kind === "leave" ? "calendar-days" : item.kind === "late_checkin" ? "clock-alert" : "clock-arrow-up"}"></i></div><div><div class="request-title-line"><strong>${escapeHtml(name)}</strong>${statusBadge(item.status)}</div><small>${requestKindLabel(item.kind)} · ${dateText}</small><p><b>${escapeHtml(detail)}</b> · ${escapeHtml(item.reason)}</p></div></div>${actions}</article>`;
  }).join("") : `<div class="empty-workflow"><i data-lucide="inbox"></i><strong>No requests yet</strong><span>New requests will appear here.</span></div>`;
}

function renderTeam() {
  el("normalHours").value = state.normalHours;
  el("officeStart").value = state.officeStart;
  el("officeEnd").value = state.officeEnd;
  el("adminPasswordInput").value = "";
  el("teamGrid").innerHTML = state.members.map((member) => `<article class="team-card">${memberPhotoControls(member)}<div class="team-account-fields"><label><span>Employee name</span><input data-member-name="${member.id}" value="${escapeHtml(member.name)}" aria-label="${member.id} name"/></label><label><span>Joining date</span><input type="date" data-member-joindate="${member.id}" value="${escapeHtml(member.joinDate || "")}" max="${localDate()}" aria-label="${member.id} joining date"/><small class="joining-duration">${escapeHtml(joiningDuration(member.joinDate))}</small></label><label><span>Birth date</span><input type="date" data-member-birthdate="${member.id}" value="${escapeHtml(member.birthDate || "")}" max="${localDate()}" aria-label="${member.id} birth date"/></label><label><span>New login password</span><input type="password" minlength="8" data-member-password="${member.id}" value="" placeholder="Enter a new password" autocomplete="new-password" aria-label="${member.id} new password"/></label><div class="member-id">${accountCode(member) ? `Account ID: ${accountCode(member)}` : "Login name: Munna"}</div></div><span class="active-indicator" title="Active"></span></article>`).join("");
}

function readProfilePhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file) { resolve(""); return; }
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) { reject(new Error("Use PNG, JPG, or WebP photo only.")); return; }
    if (file.size > 900_000) { reject(new Error("Photo must be under 900 KB.")); return; }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the photo."));
    reader.readAsDataURL(file);
  });
}

async function updateMemberPhoto(member, photo) {
  member.photo = photo;
  if (API_MODE) await apiFetch(`/api/admin/members/${member.id}`, { method: "PATCH", body: JSON.stringify({ photo }) });
  else saveState();
  populateLoginAccounts();
  renderAll();
}

async function updateOwnPhoto(photo) {
  const member = memberById(session?.memberId);
  if (!member) throw new Error("Employee account was not found.");
  member.photo = photo;
  if (API_MODE) await apiFetch("/api/account/photo", { method: "PATCH", body: JSON.stringify({ photo }) });
  else saveState();
  el("sessionAvatar").className = `avatar avatar-admin${member.photo ? " has-photo" : ""}`;
  el("sessionAvatar").innerHTML = member.photo ? `<img src="${escapeHtml(member.photo)}" alt="${escapeHtml(member.name)} photo" />` : avatarInitials(member.name);
  renderAll();
  showToast(photo ? "Profile photo updated" : "Profile photo removed");
}

function renderPendingReportScreenshots() {
  if (!el("selfReportScreenshotPreview")) return;
  const saved = selectedSelfMemberId ? (getEntry(localDate(), selectedSelfMemberId).reportScreenshots || []) : [];
  const savedMarkup = saved.map((item, index) => `<div class="report-attachment-thumb saved"><a href="/api/report-screenshots/${Number(item.id)}" target="_blank" rel="noopener"><img src="/api/report-screenshots/${Number(item.id)}" alt="${escapeHtml(item.name || `Report screenshot ${index + 1}`)}"/></a><span>${escapeHtml(item.name || `Screenshot ${index + 1}`)}</span><button class="icon-button" type="button" data-delete-report-screenshot="${Number(item.id)}" aria-label="Delete screenshot"><i data-lucide="trash-2"></i></button></div>`).join("");
  const pendingMarkup = pendingReportScreenshots.map((file) => `<div class="report-attachment-thumb uploading"><img src="${URL.createObjectURL(file)}" alt="Uploading report screenshot"/><span>Uploading · ${escapeHtml(file.name)}</span></div>`).join("");
  el("selfReportScreenshotPreview").innerHTML = savedMarkup || pendingMarkup ? `${savedMarkup}${pendingMarkup}` : `<small>No screenshots added</small>`;
}

async function saveAdminEntry(entry, originalKey = "") {
  if (API_MODE) await apiFetch("/api/admin/entries", { method: "POST", body: JSON.stringify({ entry, originalKey }) });
  else saveState();
}

async function adminCheckOutMember(memberId, date = localDate()) {
  if (!isAdmin()) return;
  const member = memberById(memberId);
  if (!member) { showToast("Employee was not found"); return; }
  const entry = clone(getEntry(date, memberId));
  if (!entry.morningIn) { showToast(`${member.name} has not checked in today`); return; }
  if (entry.finalOut) { showToast(`${member.name} is already checked out`); return; }
  const checkoutTime = date === localDate() ? currentTimeValue() : "";
  if (!checkoutTime) { showToast("Quick checkout is available for today only"); return; }
  const ok = window.confirm(`Check out ${member.name} now at ${formatPunchTime(checkoutTime)}?`);
  if (!ok) return;
  if (entry.lunchOut && !entry.afternoonIn) entry.afternoonIn = checkoutTime;
  entry.personalBreaks = personalSessions(entry).map((item) => item.start && !item.end ? { ...item, end: checkoutTime } : item);
  entry.offlineBreaks = offlineSessions(entry).map((item) => item.start && !item.end ? { ...item, end: checkoutTime } : item);
  rememberUndo(entry, "Admin Check Out");
  entry.finalOut = checkoutTime;
  entry.attendance = "Present";
  entry.changeReason = `Admin checked out ${member.name} because the employee left without stopping the timer.`;
  entry.updatedAt = new Date().toISOString();
  state.entries[entryKey(date, memberId)] = entry;
  await saveAdminEntry(entry);
  await reloadSecureData();
  showToast(`${member.name} checked out at ${formatPunchTime(checkoutTime)}`);
}

async function adminPauseMemberTimer(memberId, date = localDate()) {
  if (!isAdmin()) return;
  const member = memberById(memberId);
  if (!member) { showToast("Employee was not found"); return; }
  const entry = clone(getEntry(date, memberId));
  if (!entry.morningIn) { showToast(`${member.name} has not checked in today`); return; }
  if (entry.finalOut) { showToast(`${member.name} is already checked out`); return; }
  if (date !== localDate()) { showToast("Pause is available for today's timer only"); return; }
  if (offlineSessions(entry).some((item) => item.start && !item.end && item.reason === "Admin Pause")) {
    showToast(`${member.name}'s timer is already paused`);
    return;
  }
  const pauseTime = currentTimeValue();
  const reason = window.prompt(`Why are you pausing ${member.name}'s timer?`, "Admin pause")?.trim();
  if (!reason) { showToast("Pause cancelled. A reason is required."); return; }
  const durationAnswer = window.prompt("Auto-resume after how many minutes? Enter 0 for manual resume. The pause will always close at office end.", "30");
  if (durationAnswer === null) { showToast("Pause cancelled"); return; }
  const autoResumeMinutes = Math.floor(Number(durationAnswer));
  if (!Number.isFinite(autoResumeMinutes) || autoResumeMinutes < 0 || autoResumeMinutes > 480) { showToast("Enter auto-resume minutes from 0 to 480"); return; }
  const autoResumeAt = autoResumeMinutes ? timeAfterMinutes(pauseTime, autoResumeMinutes) : "";
  rememberUndo(entry, "Admin Pause Timer");
  entry.offlineBreaks = [...offlineSessions(entry), { start: pauseTime, end: "", reason: "Admin Pause", note: reason, autoResumeAt, type: "offline" }];
  entry.changeReason = `Admin paused ${member.name}'s timer: ${reason}`;
  entry.updatedAt = new Date().toISOString();
  state.entries[entryKey(date, memberId)] = entry;
  await saveAdminEntry(entry);
  await reloadSecureData();
  showToast(`${member.name}'s timer paused at ${formatPunchTime(pauseTime)}${autoResumeAt ? ` · Auto-resume ${formatPunchTime(autoResumeAt)}` : ""}`);
}

async function adminResumeMemberTimer(memberId, date = localDate()) {
  if (!isAdmin()) return;
  const member = memberById(memberId);
  if (!member) { showToast("Employee was not found"); return; }
  const entry = clone(getEntry(date, memberId));
  if (date !== localDate()) { showToast("Resume is available for today's timer only"); return; }
  const resumeTime = currentTimeValue();
  const sessions = offlineSessions(entry);
  const activeIndex = sessions.findLastIndex((item) => item.start && !item.end && item.reason === "Admin Pause");
  if (activeIndex < 0) { showToast(`${member.name}'s timer is not paused by admin`); return; }
  rememberUndo(entry, "Admin Resume Timer");
  entry.offlineBreaks = sessions.map((item, index) => index === activeIndex ? { ...item, end: resumeTime } : item);
  entry.changeReason = `Admin resumed ${member.name}'s timer.`;
  entry.updatedAt = new Date().toISOString();
  state.entries[entryKey(date, memberId)] = entry;
  await saveAdminEntry(entry);
  await reloadSecureData();
  showToast(`${member.name}'s timer resumed at ${formatPunchTime(resumeTime)}`);
}

function renderAccount() {
  const member = memberById(session?.memberId);
  const preview = el("employeePhotoPreview");
  if (!preview || !member) return;
  preview.innerHTML = avatar(member);
  el("employeePhotoName").textContent = member.name;
  el("removeEmployeePhoto").disabled = !member.photo;
  el("employeeBirthDate").value = member.birthDate || "";
  el("employeeBirthDate").max = localDate();
}

let captureLoadToken = 0;
let activityLoadToken = 0;
function populateMonitoringMembers(selectId) {
  const select = el(selectId);
  if (!select) return;
  const selected = select.value;
  select.innerHTML = `<option value="">All employees</option>${state.members.map((member) => `<option value="${member.id}">${accountCode(member)} · ${escapeHtml(member.name)}</option>`).join("")}`;
  if ([...select.options].some((option) => option.value === selected)) select.value = selected;
}
function populateCaptureMembers() { populateMonitoringMembers("captureMember"); }
function populateActivityMembers() { populateMonitoringMembers("activityMember"); }

async function renderCaptures() {
  if (!el("captureGrid") || !isAdmin()) return;
  populateCaptureMembers();
  const token = ++captureLoadToken;
  el("captureGrid").innerHTML = `<div class="screenshot-loading"><i data-lucide="loader-circle"></i><span>Loading private screenshots…</span></div>`;
  refreshIcons();
  if (!API_MODE) {
    el("captureSummary").innerHTML = "";
    el("captureGrid").innerHTML = `<div class="screenshot-empty"><i data-lucide="monitor-off"></i><strong>Desktop screenshots require the live secure server</strong></div>`;
    refreshIcons();
    return;
  }
  try {
    const date = el("captureDate").value || localDate();
    const employee = el("captureMember").value;
    const result = await apiFetch(`/api/admin/captures?date=${encodeURIComponent(date)}&employee=${encodeURIComponent(employee)}&status=completed`);
    if (token !== captureLoadToken) return;
    const records = result.records || [];
    const employeeCount = new Set(records.map((item) => item.employee_id)).size;
    const totalBytes = records.reduce((sum, item) => sum + Number(item.size_bytes || 0), 0);
    el("captureSummary").innerHTML = [
      ["Screenshots", records.length], ["Employees", employeeCount],
      ["Storage", totalBytes >= 1_000_000 ? `${(totalBytes / 1_000_000).toFixed(1)} MB` : `${Math.round(totalBytes / 1000)} KB`], ["Retention", "7 days"],
    ].map(([label, value]) => `<article><span>${label}</span><strong>${value}</strong></article>`).join("");
    el("captureGrid").innerHTML = records.length ? records.map((item) => {
      const captured = new Date(item.requested_at);
      const time = Number.isNaN(captured.getTime()) ? "Unknown time" : captured.toLocaleTimeString("en-US", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });
      const imageUrl = `/api/admin/captures/${item.id}/image`;
      return `<article class="screenshot-card"><a href="${imageUrl}" target="_blank" rel="noopener"><img loading="lazy" src="${imageUrl}" alt="Work screenshot from ${escapeHtml(item.employee_name || item.employee_id)} at ${time}" /></a><div class="screenshot-card-body"><div><strong>${escapeHtml(item.employee_name || item.employee_id)}</strong><small>${time} · ${escapeHtml(item.app_name || "Desktop Screen")}</small></div><div class="screenshot-card-actions"><span class="status-badge status-completed">Saved</span><button class="icon-button screenshot-delete" type="button" data-delete-capture="${item.id}" aria-label="Delete screenshot"><i data-lucide="trash-2"></i></button></div></div></article>`;
    }).join("") : `<div class="screenshot-empty"><i data-lucide="image-off"></i><strong>No screenshots for this selection</strong><span>Captures appear here after the desktop app records active work.</span></div>`;
    refreshIcons();
  } catch (error) {
    if (token !== captureLoadToken) return;
    el("captureGrid").innerHTML = `<div class="screenshot-empty"><i data-lucide="triangle-alert"></i><strong>Could not load screenshots</strong><span>${escapeHtml(error.message)}</span></div>`;
    refreshIcons();
  }
}

async function renderInputActivity() {
  if (!el("inputActivityGrid") || !isAdmin()) return;
  populateActivityMembers();
  const token = ++activityLoadToken;
  el("inputActivityGrid").innerHTML = `<div class="screenshot-loading"><i data-lucide="loader-circle"></i><span>Loading activity totals…</span></div>`;
  refreshIcons();
  if (!API_MODE) {
    el("activitySummary").innerHTML = "";
    el("inputActivityGrid").innerHTML = `<div class="input-activity-empty"><i data-lucide="keyboard-off"></i><strong>Activity totals require the live secure server</strong></div>`;
    refreshIcons();
    return;
  }
  try {
    const month = el("activityMonth").value || currentMonth();
    const employee = el("activityMember").value;
    const result = await apiFetch(`/api/admin/input-activity?month=${encodeURIComponent(month)}&employee=${encodeURIComponent(employee)}`);
    if (token !== activityLoadToken) return;
    const records = result.records || [];
    const keyboardTotal = records.reduce((sum, item) => sum + Number(item.keyboard_count || 0), 0);
    const mouseTotal = records.reduce((sum, item) => sum + Number(item.mouse_click_count || 0), 0);
    const activityTotal = keyboardTotal + mouseTotal;
    const activeDays = new Set((result.daily || []).map((item) => `${item.employee_id}:${item.recorded_date}`)).size;
    el("activitySummary").innerHTML = [
      ["Employees", records.length],
      ["Monthly active days", activeDays],
      ["Keyboard activity", keyboardTotal.toLocaleString("en-US")],
      ["Mouse clicks", mouseTotal.toLocaleString("en-US")],
      ["Total activity", activityTotal.toLocaleString("en-US")],
    ].map(([label, value]) => `<article><span>${label}</span><strong>${value}</strong></article>`).join("");
    el("inputActivityGrid").innerHTML = records.length ? records.map((item) => {
      const recorded = new Date(item.last_recorded_at);
      const lastUpdate = Number.isNaN(recorded.getTime()) ? "No recent update" : `Updated ${recorded.toLocaleTimeString("en-US", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" })}`;
      const keyboard = Number(item.keyboard_count || 0);
      const mouse = Number(item.mouse_click_count || 0);
      const total = keyboard + mouse;
      const days = Math.max(1, Number(item.active_days || 0));
      const memberEntries = Object.values(state.entries || {}).filter((entry) => entry.memberId === item.employee_id && entry.date?.startsWith(month) && entry.morningIn);
      const effective = memberEntries.reduce((sum, entry) => sum + liveEntryHours(entry), 0);
      const perHour = effective > 0 ? Math.round(total / effective) : 0;
      const dailyRows = (result.daily || []).filter((row) => row.employee_id === item.employee_id);
      const maxDaily = Math.max(1, ...dailyRows.map((row) => Number(row.keyboard_count || 0) + Number(row.mouse_click_count || 0)));
      const trend = dailyRows.map((row) => {
        const count = Number(row.keyboard_count || 0) + Number(row.mouse_click_count || 0);
        return `<span class="activity-trend-bar" style="--activity-height:${Math.max(8, Math.round(count / maxDaily * 100))}%" title="${escapeHtml(formatStoredDate(row.recorded_date))}: ${count.toLocaleString("en-US")}"></span>`;
      }).join("");
      return `<article class="input-activity-card">
        <header class="input-activity-card-header">
          <div class="input-activity-person"><span class="input-activity-avatar">${escapeHtml((item.employee_name || item.employee_id || "?").slice(0, 1))}</span><div><strong>${escapeHtml(item.employee_name || item.employee_id)}</strong><small>${accountCode(item.employee_id)} · ${lastUpdate}</small></div></div>
          <div class="input-activity-total"><span>Total activity this month</span><strong>${total.toLocaleString("en-US")}</strong><small>keyboard actions + mouse clicks</small></div>
        </header>
        <div class="input-activity-metrics">
          <div class="metric-keyboard"><i data-lucide="keyboard"></i><span>Keyboard actions</span><strong>${keyboard.toLocaleString("en-US")}</strong><small>Count only—typed content is not saved</small></div>
          <div class="metric-mouse"><i data-lucide="mouse-pointer-click"></i><span>Mouse clicks</span><strong>${mouse.toLocaleString("en-US")}</strong><small>Total clicks recorded during active work</small></div>
          <div><i data-lucide="calendar-check-2"></i><span>Active days</span><strong>${Number(item.active_days || 0)}</strong><small>Days with recorded keyboard or mouse activity</small></div>
          <div><i data-lucide="chart-no-axes-combined"></i><span>Average per active day</span><strong>${Math.round(total / days).toLocaleString("en-US")}</strong><small>Average keyboard and mouse actions per active day</small></div>
          <div><i data-lucide="timer"></i><span>Effective work time</span><strong>${formatHours(effective)}</strong><small>Monthly tracked work excluding breaks</small></div>
          <div><i data-lucide="gauge"></i><span>Activity per work hour</span><strong>${perHour.toLocaleString("en-US")}</strong><small>Average actions for each effective work hour</small></div>
        </div>
        <div class="activity-trend"><div><strong>Daily activity trend</strong><small>${formatMonthName(month)} · each bar represents one active day</small></div><div class="activity-trend-bars">${trend || "<em>No activity this month</em>"}</div></div>
      </article>`;
    }).join("") : `<div class="input-activity-empty"><i data-lucide="keyboard-off"></i><strong>No keyboard or mouse activity totals for this selection</strong><span>Totals appear after the updated desktop app records active checked-in work.</span></div>`;
    refreshIcons();
  } catch (error) {
    if (token !== activityLoadToken) return;
    el("activitySummary").innerHTML = "";
    el("inputActivityGrid").innerHTML = `<div class="input-activity-empty"><i data-lucide="triangle-alert"></i><strong>Could not load activity totals</strong><span>${escapeHtml(error.message)}</span></div>`;
    refreshIcons();
  }
}

function workNoteStatusClass(status) {
  if (status === "Completed") return "completed";
  if (status === "In Progress") return "in-progress";
  return "todo";
}

function resetWorkNoteForm() {
  editingWorkNoteId = null;
  el("workNoteForm")?.reset();
  if (el("workNoteDate")) el("workNoteDate").value = localDate();
  if (el("workNoteDeadline")) el("workNoteDeadline").value = "";
  if (el("cancelWorkNoteEdit")) el("cancelWorkNoteEdit").hidden = true;
  if (el("saveWorkNoteButton")) el("saveWorkNoteButton").innerHTML = `<i data-lucide="plus"></i> Add Note`;
  refreshIcons();
}

function renderWorkNotes() {
  if (!el("workNoteList") || isAdmin()) return;
  const counts = { "To Do": 0, "In Progress": 0, Completed: 0 };
  workNotes.forEach((item) => { counts[item.status] = (counts[item.status] || 0) + 1; });
  el("workNoteSummary").innerHTML = [
    ["To Do", counts["To Do"], "circle-dot"],
    ["In Progress", counts["In Progress"], "loader-circle"],
    ["Completed", counts.Completed, "circle-check-big"],
  ].map(([label, value, icon]) => `<button type="button" class="work-note-summary-card status-${workNoteStatusClass(label)}${activeWorkNoteFilter === label ? " is-active" : ""}" data-work-note-filter="${label}" aria-pressed="${activeWorkNoteFilter === label}"><span class="work-note-summary-icon"><i data-lucide="${icon}"></i></span><div><span>${label}</span><strong>${value}</strong></div><small>${label === "Completed" ? "Finished tasks" : label === "In Progress" ? "Currently working" : "Waiting to start"}</small><span class="work-note-filter-hint">${activeWorkNoteFilter === label ? "Showing now" : "View tasks"}</span></button>`).join("");
  const visibleNotes = activeWorkNoteFilter === "All" ? workNotes : workNotes.filter((item) => (item.status || "To Do") === activeWorkNoteFilter);
  const listHeading = document.querySelector(".work-note-list-heading h2");
  const listCopy = document.querySelector(".work-note-list-heading h2 + p");
  if (listHeading) listHeading.textContent = activeWorkNoteFilter === "All" ? "Saved Notes" : `${activeWorkNoteFilter} Notes`;
  if (listCopy) listCopy.textContent = activeWorkNoteFilter === "All" ? "Pending work appears first. Update each note as your work progresses." : `${visibleNotes.length} ${activeWorkNoteFilter.toLowerCase()} task${visibleNotes.length === 1 ? "" : "s"}. Click the selected summary again to show all notes.`;
  el("workNoteList").innerHTML = visibleNotes.length ? visibleNotes.map((item) => {
    const status = item.status || "To Do";
    const progress = status === "Completed" ? 100 : Math.max(0, Math.min(100, Number(item.progress_percent || 0)));
    const overdue = item.deadline_date && item.deadline_date < localDate() && status !== "Completed";
    const deadline = item.deadline_date ? `<span class="work-note-deadline${overdue ? " is-overdue" : ""}"><i data-lucide="${overdue ? "triangle-alert" : "calendar-clock"}"></i>${overdue ? "Overdue · " : "Due · "}${escapeHtml(formatStoredDate(item.deadline_date))}</span>` : `<span class="work-note-deadline no-deadline"><i data-lucide="calendar-minus"></i>No deadline</span>`;
    const progressControl = status === "In Progress" ? `<label class="work-note-inline-progress"><span>Progress <strong data-work-note-progress-output="${item.id}">${progress}%</strong></span><input type="range" min="0" max="95" step="5" value="${progress}" data-work-note-progress="${item.id}" aria-label="Task progress percentage" /></label>` : "";
    return `<article class="work-note-card status-${workNoteStatusClass(status)}">
      <span class="work-note-state-mark"><i data-lucide="${status === "Completed" ? "check" : status === "In Progress" ? "loader-circle" : "circle"}"></i></span>
      <div class="work-note-card-main"><div class="work-note-card-meta"><span class="work-note-status status-${workNoteStatusClass(status)}">${escapeHtml(status)}</span><time datetime="${escapeHtml(item.note_date)}"><i data-lucide="calendar-days"></i>Added · ${escapeHtml(formatStoredDate(item.note_date))}</time>${deadline}</div><p>${escapeHtml(item.note_text).replace(/\n/g, "<br>")}</p><div class="work-note-progress"><div><span>Progress</span><strong>${progress}%</strong></div><div class="work-note-progress-track"><span style="width:${progress}%"></span></div></div></div>
      <div class="work-note-card-actions">${progressControl}<label><span>Move to</span><select data-work-note-status="${item.id}" aria-label="Change note status"><option${status === "To Do" ? " selected" : ""}>To Do</option><option${status === "In Progress" ? " selected" : ""}>In Progress</option><option${status === "Completed" ? " selected" : ""}>Completed</option></select></label><button class="icon-button" type="button" data-edit-work-note="${item.id}" title="Edit note"><i data-lucide="pencil"></i></button><button class="icon-button danger-icon-button" type="button" data-delete-work-note="${item.id}" title="Delete note"><i data-lucide="trash-2"></i></button></div>
    </article>`;
  }).join("") : `<div class="input-activity-empty"><i data-lucide="${activeWorkNoteFilter === "All" ? "notebook-pen" : "list-filter"}"></i><strong>${activeWorkNoteFilter === "All" ? "No work notes yet" : `No ${escapeHtml(activeWorkNoteFilter.toLowerCase())} notes`}</strong><span>${activeWorkNoteFilter === "All" ? "Add your first task or reminder above." : "Choose another status or click the selected summary again to show all notes."}</span></div>`;
  refreshIcons();
}

function renderNotices() {
  const panel = el("employeeNoticePanel");
  if (!panel) return;
  const notice = String(workflow.officeNotice || "").trim();
  const updated = new Date(workflow.officeNoticeUpdatedAt || "");
  const updatedText = Number.isNaN(updated.getTime()) ? "Office administration" : `Updated ${updated.toLocaleString("en-BD", { timeZone: TIME_ZONE, day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}`;
  panel.innerHTML = notice ? `<div class="employee-notice-status"><span></span>Current notice</div><div class="employee-notice-content"><span class="employee-notice-art"><i data-lucide="bell-ring"></i></span><div><p>${escapeHtml(notice).replace(/\n/g, "<br>")}</p><small><i data-lucide="clock-3"></i>${escapeHtml(updatedText)}</small></div></div>` : `<div class="employee-notice-empty"><span><i data-lucide="bell-off"></i></span><strong>No new office notice</strong><p>New announcements and reminders will appear here.</p></div>`;
}

function complaintSeenKey() { return `mr-graphar-complaints-seen:${session?.memberId || "admin"}`; }
function complaintStatusClass(status = "Submitted") { return String(status).toLowerCase().replace(/[^a-z0-9]+/g, "-"); }
function complaintDate(value = "") {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString("en-BD", { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function renderComplaintNotification() {
  const badges = document.querySelectorAll("[data-complaint-notification-badge]");
  const count = complaintNotificationCount();
  badges.forEach((badge) => { badge.textContent = count > 99 ? "99+" : String(count); badge.hidden = count === 0; badge.setAttribute("aria-label", `${count} complaint notification${count === 1 ? "" : "s"}`); });
  renderCommunicationNotification();
}
function markComplaintsSeen() {
  if (!isAdmin()) {
    const latest = complaintData.reduce((value, item) => item.adminUpdatedAt > value ? item.adminUpdatedAt : value, "");
    if (latest) localStorage.setItem(complaintSeenKey(), latest);
  }
  renderComplaintNotification();
}
async function refreshComplaintData() {
  if (!session) return;
  if (!API_MODE) { complaintData = state.officeComplaints || []; renderComplaintNotification(); return; }
  const params = new URLSearchParams();
  if (isAdmin() && el("complaintStatusFilter")?.value) params.set("status", el("complaintStatusFilter").value);
  if (isAdmin() && el("complaintCategoryFilter")?.value) params.set("category", el("complaintCategoryFilter").value);
  const result = await apiFetch(`/api/complaints${params.size ? `?${params}` : ""}`);
  complaintData = result.records || [];
  lastComplaintRefresh = Date.now();
  renderComplaintNotification();
}
function renderComplaints() {
  if (!el("complaintList")) return;
  const replyDrafts = new Map([...document.querySelectorAll("[data-complaint-reply]")].map((field) => [String(field.dataset.complaintReply), field.value]));
  const statusDrafts = new Map([...document.querySelectorAll("[data-complaint-status]")].map((field) => [String(field.dataset.complaintStatus), field.value]));
  const activeReply = document.activeElement?.dataset?.complaintReply ? {
    id: String(document.activeElement.dataset.complaintReply),
    start: document.activeElement.selectionStart,
    end: document.activeElement.selectionEnd,
  } : null;
  el("complaintPageTitle").textContent = isAdmin() ? "Employee Complaints" : "Complaint Box";
  el("complaintPageIntro").textContent = isAdmin() ? "Review employee concerns, reply, and track every resolution." : "Report a problem privately and follow its resolution.";
  el("complaintListEyebrow").textContent = isAdmin() ? "ADMIN RESOLUTION DESK" : "MY COMPLAINTS";
  el("complaintListTitle").textContent = isAdmin() ? "Complaint Queue" : "Complaint History";
  el("complaintListIntro").textContent = isAdmin() ? "Submitted complaints appear first. Solved items remain in history." : "Track review status and administrator replies.";
  const submitter = session?.memberId ? memberById(session.memberId) : null;
  if (el("complaintSubmitter") && submitter) el("complaintSubmitter").innerHTML = `${avatar(submitter)}<span><small>Submitting as</small><strong>${escapeHtml(submitter.name)}</strong><em>${escapeHtml(accountCode(submitter) || submitter.id)}</em></span><i data-lucide="badge-check"></i>`;
  const open = complaintData.filter((item) => !["Solved", "Archived"].includes(item.status)).length;
  const urgent = complaintData.filter((item) => item.priority === "Urgent" && !["Solved", "Archived"].includes(item.status)).length;
  const solved = complaintData.filter((item) => item.status === "Solved").length;
  el("complaintSummary").innerHTML = [["Total", complaintData.length, "messages-square"], ["Open", open, "circle-dot"], ["Urgent", urgent, "triangle-alert"], ["Solved", solved, "circle-check-big"]].map(([label, value, icon]) => `<article><i data-lucide="${icon}"></i><span>${label}</span><strong>${value}</strong></article>`).join("");
  el("complaintList").innerHTML = complaintData.length ? complaintData.map((item) => {
    const hiddenIdentity = isAdmin() && item.anonymous;
    const member = hiddenIdentity ? { id: "", name: "Anonymous", color: "#7b8794", photo: "" } : (memberById(item.employeeId) || { id: item.employeeId, name: item.employeeName || item.employeeId, color: "#087cf7", photo: "" });
    const personName = hiddenIdentity ? "Anonymous Employee" : (isAdmin() ? (item.employeeName || member.name) : "You");
    const personCode = hiddenIdentity ? "Identity protected" : (accountCode(member) || member.id || "Employee");
    const attachment = item.hasAttachment ? `<a class="complaint-attachment-link" href="/api/complaints/${item.id}/attachment" target="_blank" rel="noopener"><i data-lucide="paperclip"></i><span><strong>${escapeHtml(item.attachmentName || "Attached file")}</strong><small>Open private attachment</small></span><i data-lucide="arrow-up-right"></i></a>` : "";
    const reply = item.adminReply ? `<div class="complaint-admin-reply"><span><i data-lucide="badge-check"></i>Admin response</span><p>${escapeHtml(item.adminReply).replace(/\n/g, "<br>")}</p></div>` : (!isAdmin() ? `<div class="complaint-awaiting-reply"><i data-lucide="clock-3"></i>Waiting for an admin response</div>` : "");
    const adminControls = isAdmin() ? `<div class="complaint-resolution"><label class="complaint-resolution-status"><span>Update status</span><select data-complaint-status="${item.id}">${["Submitted", "Reviewing", "In Progress", "Solved", "Archived"].map((status) => `<option${status === item.status ? " selected" : ""}>${status}</option>`).join("")}</select></label><label class="complaint-resolution-reply"><span>Reply to employee</span><textarea rows="2" maxlength="2000" data-complaint-reply="${item.id}" placeholder="Write an update or explain how this was resolved…">${escapeHtml(item.adminReply || "")}</textarea></label><button type="button" class="primary-button" data-save-complaint="${item.id}"><i data-lucide="send"></i> Send Update</button></div>` : "";
    return `<article class="complaint-card status-${complaintStatusClass(item.status)}"><div class="complaint-card-head"><div class="complaint-person">${avatar(member)}<span><strong>${escapeHtml(personName)}</strong><small>${escapeHtml(personCode)} · ${escapeHtml(complaintDate(item.createdAt))}</small></span></div><div class="complaint-card-state"><span class="complaint-ticket">#CMP-${String(item.id).padStart(4, "0")}</span><span class="complaint-status status-${complaintStatusClass(item.status)}">${escapeHtml(item.status)}</span><button type="button" class="complaint-delete-button" data-delete-complaint="${item.id}" title="Delete complaint" aria-label="Delete complaint"><i data-lucide="trash-2"></i></button></div></div><div class="complaint-meta"><span><i data-lucide="folder"></i>${escapeHtml(item.category)}</span><span class="priority-${String(item.priority).toLowerCase()}"><i data-lucide="${item.priority === "Urgent" ? "triangle-alert" : "circle"}"></i>${escapeHtml(item.priority)}</span></div><div class="complaint-message"><span>Complaint</span><p>${escapeHtml(item.details).replace(/\n/g, "<br>")}</p></div>${attachment}${reply}${adminControls}</article>`;
  }).join("") : `<div class="employee-notice-empty complaint-empty"><span><i data-lucide="message-square-dashed"></i></span><strong>No complaints found</strong><p>${isAdmin() ? "New employee complaints will appear here." : "You have not submitted any complaints."}</p></div>`;
  replyDrafts.forEach((value, id) => {
    const field = document.querySelector(`[data-complaint-reply="${CSS.escape(id)}"]`);
    if (field) field.value = value;
  });
  statusDrafts.forEach((value, id) => {
    const field = document.querySelector(`[data-complaint-status="${CSS.escape(id)}"]`);
    if (field) field.value = value;
  });
  if (activeReply) {
    const field = document.querySelector(`[data-complaint-reply="${CSS.escape(activeReply.id)}"]`);
    if (field) {
      field.focus({ preventScroll: true });
      const length = field.value.length;
      field.setSelectionRange(Math.min(activeReply.start ?? length, length), Math.min(activeReply.end ?? length, length));
    }
  }
  refreshIcons();
}

async function loadWorkNotes() {
  if (isAdmin() || !el("workNoteList")) return;
  if (!API_MODE) { workNotes = JSON.parse(localStorage.getItem("mr-graphar-work-notes") || "[]"); renderWorkNotes(); return; }
  el("workNoteList").innerHTML = `<div class="screenshot-loading"><i data-lucide="loader-circle"></i><span>Loading your notes…</span></div>`;
  refreshIcons();
  try {
    const result = await apiFetch("/api/work-notes");
    workNotes = result.records || [];
    renderWorkNotes();
  } catch (error) {
    el("workNoteList").innerHTML = `<div class="input-activity-empty"><i data-lucide="triangle-alert"></i><strong>Could not load work notes</strong><span>${escapeHtml(error.message)}</span></div>`;
    refreshIcons();
  }
}

function populateMemberSelect() { el("entryMember").innerHTML = state.members.map((m) => `<option value="${m.id}">${memberCodePrefix(m)}${m.name}</option>`).join(""); }

function renderAll() { renderSelfCheckin(); renderStats(); renderBirthdays(); renderOverviewMembers(); renderCoverage(); renderActivities(); renderAttendance(); renderReports(); renderLateOverview(); renderOverall(); renderWorkReports(); renderLeave(); renderSchedule(); renderTeam(); renderAccount(); renderNotices(); renderNoticeNotification(); renderRequests(); renderRequestNotification(); renderComplaints(); renderComplaintNotification(); renderExpenses(); renderSubscriptions(); populateMemberSelect(); populateCaptureMembers(); populateActivityMembers(); refreshIcons(); }

function switchView(view) {
  if(view === "emailstudio" && !isAdmin()) view = "checkin";
  if (view === "leadgeneration") view = isAdmin() ? "overview" : "checkin";
  if (view === "worknotes") view = isAdmin() ? "overview" : "checkin";
  if (isAdmin() && view === "checkin") view = "overview";
  if (isAdmin() && view === "account") view = "overview";
  if (!isAdmin() && ["overview", "attendance", "lateoverview", "overall", "captures", "inputactivity", "leave", "schedule", "team", "expenses"].includes(view)) view = "checkin";
  document.querySelectorAll(".view").forEach((node) => node.classList.toggle("active", node.id === `${view}View`));
  document.querySelectorAll(".nav-item").forEach((node) => node.classList.toggle("active", node.dataset.view === view));
  const adminGroups = [...document.querySelectorAll(".admin-nav-group")];
  const activeAdminGroup = isAdmin() ? adminGroups.find((group) => group.querySelector(`.nav-item[data-view="${view}"]`)) : null;
  adminGroups.forEach((group) => {
    const containsActive = group === activeAdminGroup;
    group.classList.toggle("contains-active", containsActive);
    if (isAdmin()) group.open = containsActive;
  });
  el("pageTitle").textContent = view === "workreports" && !isAdmin() ? "Monthly Work Reports" : pageTitles[view];
  el("addEntryButton").hidden = !isAdmin() || view === "checkin";
  closeDrawer();
  if(view === "emailstudio" && isAdmin()) {
    const frame=el("emailStudioFrame");
    if(!frame.getAttribute("src"))frame.src="/email-studio/";
  }
  if (view === "reports") renderReports();
  if (view === "lateoverview") renderLateOverview();
  if (view === "notices") { renderNotices(); markOfficeNoticeSeen(); }
  if (view === "overall") renderOverall();
  if (view === "workreports") renderWorkReports();
  if (view === "leave") renderLeave();
  if (view === "schedule") renderSchedule();
  if (view === "attendance") renderAttendance();
  if (view === "requests") renderRequests();
  if (view === "complaints") { refreshComplaintData().then(() => { renderComplaints(); markComplaintsSeen(); }).catch((error) => showToast(error.message)); }
  if (view === "captures") renderCaptures();
  if (view === "inputactivity") renderInputActivity();
  refreshIcons();
  if (view === "team") renderTeam();
  if (view === "expenses") { refreshBusinessData().then(() => { renderExpenses(); refreshIcons(); }).catch((error) => showToast(error.message)); }
  if (view === "subscriptions") { refreshBusinessData().then(() => { renderSubscriptions(); refreshIcons(); }).catch((error) => showToast(error.message)); }
  if (view === "checkin") renderSelfCheckin();
}

function renderPersonalCorrectionRows(sessions) {
  el("entryPersonalSessions").innerHTML = sessions.map((item) => `<div class="personal-correction-row"><label class="field"><span>Out</span><input required type="time" data-personal-start value="${escapeHtml(item.start || "")}" /></label><label class="field"><span>Back</span><input type="time" data-personal-end value="${escapeHtml(item.end || "")}" /></label><label class="field"><span>Reason</span><input maxlength="180" data-personal-reason value="${escapeHtml(item.reason || "")}" /></label><button type="button" class="icon-button" data-remove-personal-session aria-label="Remove personal out session">×</button></div>`).join("");
}

function personalCorrectionDraft() {
  return [...el("entryPersonalSessions").querySelectorAll(".personal-correction-row")].map((row) => ({ start: row.querySelector("[data-personal-start]").value, end: row.querySelector("[data-personal-end]").value, reason: row.querySelector("[data-personal-reason]").value.trim(), type: "personal" }));
}

function renderAdminPauseCorrectionRows(sessions) {
  el("adminPauseCorrectionSection").hidden = !sessions.length;
  el("entryAdminPauseSessions").innerHTML = sessions.map((item) => `<div class="personal-correction-row"><label class="field"><span>Paused</span><input readonly type="time" data-admin-pause-start value="${escapeHtml(item.start || "")}" /></label><label class="field"><span>Resumed</span><input readonly type="time" data-admin-pause-end value="${escapeHtml(item.end || "")}" /></label><label class="field"><span>Reason</span><input readonly data-admin-pause-reason value="${escapeHtml(item.reason || "Admin Pause")}" /></label><button type="button" class="icon-button" data-remove-admin-pause aria-label="Remove mistaken admin pause">×</button></div>`).join("");
}

function adminPauseCorrectionDraft() {
  return [...el("entryAdminPauseSessions").querySelectorAll(".personal-correction-row")].map((row) => ({ start: row.querySelector("[data-admin-pause-start]").value, end: row.querySelector("[data-admin-pause-end]").value, reason: row.querySelector("[data-admin-pause-reason]").value.trim() || "Admin Pause", type: "offline" }));
}

function openEntry(memberId = state.members[0].id, date = localDate()) {
  const entry = clone(getEntry(date, memberId));
  el("entryDate").value = entry.date;
  el("entryMember").value = entry.memberId;
  el("morningIn").value = entry.morningIn;
  el("lunchOut").value = entry.lunchOut;
  el("afternoonIn").value = entry.afternoonIn;
  el("finalOut").value = entry.finalOut;
  el("entryAttendance").value = entry.attendance === "Pending" ? "Present" : entry.attendance;
  el("entryWorkStatus").value = entry.workStatus;
  el("entryWork").value = entry.work;
  el("entryNotes").value = entry.notes;
  el("entryChangeReason").value = "";
  el("entryDialog").dataset.originalKey = entryKey(entry.date, entry.memberId);
  renderPersonalCorrectionRows(personalSessions(entry));
  renderAdminPauseCorrectionRows(entry.offlineBreaks || []);
  updateHoursPreview();
  el("entryDialog").showModal();
}

function loadSelectedAdminEntry() {
  const date = el("entryDate").value || localDate();
  const memberId = el("entryMember").value || state.members[0].id;
  const entry = clone(getEntry(date, memberId));
  el("morningIn").value = entry.morningIn;
  el("lunchOut").value = entry.lunchOut;
  el("afternoonIn").value = entry.afternoonIn;
  el("finalOut").value = entry.finalOut;
  el("entryAttendance").value = entry.attendance === "Pending" ? "Present" : entry.attendance;
  el("entryWorkStatus").value = entry.workStatus;
  el("entryWork").value = entry.work;
  el("entryNotes").value = entry.notes;
  el("entryChangeReason").value = "";
  el("entryDialog").dataset.originalKey = entryKey(date, memberId);
  renderPersonalCorrectionRows(personalSessions(entry));
  renderAdminPauseCorrectionRows(entry.offlineBreaks || []);
  updateHoursPreview();
}

function updateHoursPreview() {
  const existing = state.entries[el("entryDialog").dataset.originalKey] || {};
  const draft = { ...existing, date: el("entryDate").value, attendance: el("entryAttendance").value, morningIn: el("morningIn").value, lunchOut: el("lunchOut").value, afternoonIn: el("afternoonIn").value, finalOut: el("finalOut").value, breaks: (existing.breaks || []).filter((item) => item.reason === "Lunch Break"), personalBreaks: personalCorrectionDraft(), offlineBreaks: adminPauseCorrectionDraft() };
  const hours = entryHours(draft, draft.date === localDate());
  const overtime = overtimeEntryHours({ ...draft, date: el("entryDate").value || localDate() });
  el("hoursPreview").textContent = `${formatHours(hours)}${overtime ? ` · OT ${formatHours(overtime)}` : ""}`;
}

function closeDialog() { el("entryDialog").close(); }
function closeDrawer() { el("sidebar").classList.remove("open"); el("drawerBackdrop").classList.remove("show"); }

function setSidebarCollapsed(collapsed) {
  const shell = el("appShell");
  const button = el("sidebarCollapseButton");
  if (!shell || !button) return;
  shell.classList.toggle("sidebar-collapsed", collapsed);
  button.setAttribute("aria-pressed", String(collapsed));
  button.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
  button.innerHTML = `<i data-lucide="${collapsed ? "panel-left-open" : "panel-left-close"}"></i><span>${collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>`;
  localStorage.setItem("mr-graphar-sidebar-collapsed", collapsed ? "1" : "0");
  refreshIcons();
}

function populateLoginAccounts() {
  el("loginAccount").innerHTML = `<option value="">Select an account</option><option value="admin">Office Admin</option>`;
}

function applySession() {
  if(!session || !isAdmin()) el("emailStudioFrame")?.removeAttribute("src");
  const loggedIn = Boolean(session);
  el("loginScreen").hidden = loggedIn;
  el("appShell").hidden = !loggedIn;
  if (!loggedIn) { closeAttendanceAutomation(); return; }
  const member = memberById(session.memberId);
  selectedSelfMemberId = member?.id || null;
  if (!isAdmin()) activeWorkReportMode = "monthly";
  el("sessionName").textContent = isAdmin() ? "Office Admin" : member?.name || "Employee";
  el("sessionRole").textContent = isAdmin() ? "Administrator" : member?.id || "Employee";
  el("sessionAvatar").className = `avatar avatar-admin${!isAdmin() && member?.photo ? " has-photo" : ""}`;
  el("sessionAvatar").innerHTML = isAdmin() ? "AD" : (member?.photo ? `<img src="${escapeHtml(member.photo)}" alt="${escapeHtml(member.name)} photo" />` : avatarInitials(member?.name || "Employee"));
  document.querySelectorAll(".admin-only").forEach((node) => node.hidden = !isAdmin());
  document.querySelectorAll(".employee-only").forEach((node) => node.hidden = isAdmin());
  el("workReportMember").closest("label").hidden = !isAdmin();
  el("addEntryButton").hidden = !isAdmin();
  renderAll();
  switchView(isAdmin() ? "overview" : "checkin");
  if (!isAdmin()) setTimeout(pollAttendanceAutomation, 0);
}

function bindEvents() {
  el("officeNoticeForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try {
      const notice = el("officeNoticeText").value.trim();
      if (API_MODE) await apiFetch("/api/admin/office-notice", { method: "PUT", body: JSON.stringify({ notice }) });
      workflow.officeNotice = notice;
      workflow.officeNoticeUpdatedAt = new Date().toISOString();
      if (!API_MODE) { state.workflow = workflow; saveState(); }
      showToast("Office notice saved");
    } catch (error) { showToast(error.message); }
    finally { button.disabled = false; }
  });
  el("loadOfficeNotice").addEventListener("click", () => { el("officeNoticeText").value = workflow.officeNotice || ""; });
  el("complaintAttachment").addEventListener("change", () => {
    const file = el("complaintAttachment").files?.[0];
    if (file && file.size > 2_000_000) { el("complaintAttachment").value = ""; el("complaintAttachmentName").textContent = "File is too large · Maximum 2 MB"; showToast("Complaint attachment must be 2 MB or smaller"); return; }
    el("complaintAttachmentName").textContent = file ? `${file.name} · ${(file.size / 1024).toFixed(0)} KB` : "Optional · Image, PDF or text · Max 2 MB";
  });
  el("complaintForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    if (button) button.disabled = true;
    try {
      const form = new FormData();
      form.set("category", el("complaintCategory").value);
      form.set("priority", el("complaintPriority").value);
      form.set("details", el("complaintDetails").value.trim());
      form.set("anonymous", String(el("complaintAnonymous").checked));
      const file = el("complaintAttachment").files?.[0];
      if (file) form.set("attachment", file);
      if (API_MODE) await apiUpload("/api/complaints", form);
      else {
        const record = { id: Date.now(), employeeId: session.memberId, employeeName: memberById(session.memberId)?.name || "Employee", category: form.get("category"), priority: form.get("priority"), details: form.get("details"), anonymous: form.get("anonymous") === "true", status: "Submitted", adminReply: "", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), adminUpdatedAt: "", hasAttachment: false };
        complaintData.unshift(record); state.officeComplaints = complaintData; saveState();
      }
      event.target.reset();
      el("complaintAttachmentName").textContent = "Optional · Image, PDF or text · Max 2 MB";
      await refreshComplaintData(); renderComplaints(); renderComplaintNotification(); showToast("Complaint submitted privately");
    } catch (error) { showToast(error.message); }
    finally { if (button) button.disabled = false; }
  });
  ["complaintStatusFilter", "complaintCategoryFilter"].forEach((id) => el(id).addEventListener("change", () => {
    refreshComplaintData().then(renderComplaints).catch((error) => showToast(error.message));
  }));
  el("attendanceAutomationDialog").addEventListener("cancel", (event) => event.preventDefault());
  el("attendanceAutomationContinue").addEventListener("click", () => respondToAttendanceAutomation("continue"));
  el("attendanceAutomationStop").addEventListener("click", () => respondToAttendanceAutomation("stop"));
  document.querySelectorAll(".nav-item[data-view]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
  document.querySelectorAll(".admin-nav-group").forEach((group) => group.addEventListener("toggle", () => {
    if (!group.open) return;
    document.querySelectorAll(".admin-nav-group").forEach((other) => { if (other !== group) other.open = false; });
  }));
  document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.go)));
  el("addEntryButton").addEventListener("click", () => openEntry());
  el("closeDialogButton").addEventListener("click", closeDialog);
  el("cancelDialogButton").addEventListener("click", closeDialog);
  el("menuButton").addEventListener("click", () => { el("sidebar").classList.add("open"); el("drawerBackdrop").classList.add("show"); });
  el("sidebarCollapseButton").addEventListener("click", () => setSidebarCollapsed(!el("appShell").classList.contains("sidebar-collapsed")));
  el("drawerBackdrop").addEventListener("click", closeDrawer);
  el("logoutButton").addEventListener("click", async () => {
    if (API_MODE) await apiFetch("/api/logout", { method: "POST", body: "{}" }).catch(() => {});
    else sessionStorage.removeItem(SESSION_KEY);
    session = null; selectedSelfMemberId = null; workflow = { requests: [], holidays: [], weeklyOffDays: ["5"] }; businessData = { expenses: [], subscriptions: [], budgets: [], expenseHistory: [] }; complaintData = []; lastComplaintRefresh = 0; knownPendingRequestIds = new Set(); requestNotificationsReady = false; applySession(); el("loginForm").reset();
  });
  el("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const loginButton = event.submitter || el("loginForm").querySelector('button[type="submit"]');
    if (loginButton?.disabled) return;
    if (loginButton) loginButton.disabled = true;
    const account = el("loginAccount").value;
    const pin = el("loginPin").value;
    try {
      if (API_MODE) {
        const result = await apiFetch("/api/login", { method: "POST", body: JSON.stringify({ account, password: pin }) });
        session = result.session; state = result.state; normalizeMembers();
      } else {
        if (account === "admin" && pin === (state.adminPassword || "admin123")) session = { role: "admin" };
        else throw new Error("The account or PIN is incorrect. Please try again.");
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      }
    } catch (error) { el("loginError").textContent = error.message; return; }
    finally { if (loginButton) loginButton.disabled = false; }
    el("loginError").textContent = "";
    applySession();
    void refreshLoginExtras().catch((error) => console.warn("Additional login data", error));
  });
  document.addEventListener("input", (event) => {
    if (event.target?.id === "selfWorkReport" && selectedSelfMemberId) checkinDrafts.work[`${localDate()}_${selectedSelfMemberId}`] = event.target.value;
    if (event.target?.id === "personalReason") checkinDrafts.personalReason = event.target.value;
    if (event.target?.id === "lateCheckInReason") checkinDrafts.lateReason = event.target.value;
    if (event.target?.id === "lateLunchReturnReason") checkinDrafts.lunchReturnReason = event.target.value;
    if (event.target?.dataset?.workNoteProgress) {
      const noteId = event.target.dataset.workNoteProgress;
      const output = document.querySelector(`[data-work-note-progress-output="${noteId}"]`);
      const card = event.target.closest(".work-note-card");
      if (output) output.textContent = `${event.target.value}%`;
      const bar = card?.querySelector(".work-note-progress-track span");
      const value = card?.querySelector(".work-note-progress strong");
      if (bar) bar.style.width = `${event.target.value}%`;
      if (value) value.textContent = `${event.target.value}%`;
    }
  });
  ["attendanceDate", "memberSearch", "statusFilter"].forEach((id) => el(id).addEventListener("input", renderAttendance));
  ["captureDate", "captureMember"].forEach((id) => el(id).addEventListener("change", renderCaptures));
  el("refreshCaptures").addEventListener("click", renderCaptures);
  ["activityMonth", "activityMember"].forEach((id) => el(id).addEventListener("change", renderInputActivity));
  el("refreshActivity").addEventListener("click", renderInputActivity);
  el("workNoteForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = { note: el("workNoteText").value.trim(), date: el("workNoteDate").value, deadline: el("workNoteDeadline").value };
    if (!payload.note) { showToast("Please write a work note"); return; }
    const button = el("saveWorkNoteButton");
    button.disabled = true;
    try {
      if (API_MODE) {
        await apiFetch(editingWorkNoteId ? `/api/work-notes/${editingWorkNoteId}` : "/api/work-notes", { method: editingWorkNoteId ? "PATCH" : "POST", body: JSON.stringify(payload) });
      } else if (editingWorkNoteId) {
        const item = workNotes.find((note) => String(note.id) === String(editingWorkNoteId));
        if (item) Object.assign(item, { note_text: payload.note, note_date: payload.date, deadline_date: payload.deadline || null, updated_at: new Date().toISOString() });
        localStorage.setItem("mr-graphar-work-notes", JSON.stringify(workNotes));
      } else {
        workNotes.unshift({ id: Date.now(), note_text: payload.note, note_date: payload.date, deadline_date: payload.deadline || null, status: "To Do", progress_percent: 0, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
        localStorage.setItem("mr-graphar-work-notes", JSON.stringify(workNotes));
      }
      const changed = Boolean(editingWorkNoteId);
      resetWorkNoteForm();
      await loadWorkNotes();
      showToast(changed ? "Work note updated" : "Work note added");
    } catch (error) { showToast(error.message); }
    finally { button.disabled = false; }
  });
  el("cancelWorkNoteEdit")?.addEventListener("click", resetWorkNoteForm);
  el("reportMonth").addEventListener("change", renderReports);
  el("lateOverviewMonth").addEventListener("change", renderLateOverview);
  el("showLateBreakdown").addEventListener("click", openLateBreakdown);
  el("closeLateBreakdown").addEventListener("click", () => el("lateBreakdownDialog").close());
  el("doneLateBreakdown").addEventListener("click", () => el("lateBreakdownDialog").close());
  ["workReportDay", "workReportDate", "workReportMember", "workReportStatus"].forEach((id) => el(id).addEventListener("change", renderWorkReports));
  el("correctionRequestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await sendWorkflowRequest({ kind: "correction", dateFrom: el("correctionDate").value, dateTo: el("correctionDate").value, requestType: el("correctionType").value, requestedTime: el("correctionTime").value, reason: el("correctionReason").value.trim() });
      el("correctionRequestForm").reset(); el("correctionDate").value = localDate(); showToast("Correction request sent");
    } catch (error) { showToast(error.message); }
  });
  el("leaveRequestForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await sendWorkflowRequest({ kind: "leave", dateFrom: el("leaveRequestFrom").value, dateTo: el("leaveRequestTo").value, leaveType: el("leaveRequestType").value, requestType: el("leaveRequestDuration").value, requestedTime: el("leaveRequestDuration").value === "half" ? el("leaveRequestSession").value : "", reason: el("leaveRequestReason").value.trim() });
      el("leaveRequestForm").reset(); el("leaveRequestFrom").value = localDate(); el("leaveRequestTo").value = localDate(); showToast("Leave request sent");
    } catch (error) { showToast(error.message); }
  });
  el("leaveDuration").addEventListener("change", renderLeaveFormState);
  el("leaveFrom").addEventListener("change", renderLeaveFormState);
  el("leaveYear").addEventListener("change", renderLeave);
  el("leaveForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const dates = dateRange(el("leaveFrom").value, el("leaveTo").value, 120);
    if (!dates.length) { showToast("Leave dates are invalid or exceed 120 days"); return; }
    const memberId = el("leaveEmployee").value;
    const duration = el("leaveDuration").value;
    const payload = {
      memberId,
      dateFrom: el("leaveFrom").value,
      dateTo: el("leaveTo").value,
      leaveType: el("leaveType").value,
      leaveDuration: duration,
      leaveSession: duration === "half" ? el("leaveSession").value : "",
      leaveReason: el("leaveReason").value.trim(),
    };
    try {
      if (API_MODE) {
        await apiFetch("/api/admin/leave", { method: "POST", body: JSON.stringify(payload) });
        await reloadSecureData();
      } else {
        dates.forEach((date) => {
          const entry = clone(getEntry(date, memberId));
          Object.assign(entry, {
            attendance: "Leave", leaveType: payload.leaveType, leaveDuration: payload.leaveDuration, leaveSession: payload.leaveSession, leaveReason: payload.leaveReason,
            ...(payload.leaveDuration === "half" ? {} : { morningIn: "", lunchOut: "", afternoonIn: "", finalOut: "", breaks: [], personalBreaks: [] }), updatedAt: new Date().toISOString(),
          });
          state.entries[entryKey(date, memberId)] = entry;
        });
        saveState(); renderAll();
      }
      el("leaveReason").value = "";
      selectedLeaveMemberId = memberId;
      activeLeaveMode = "overview";
      el("leaveYear").value = payload.dateFrom.slice(0, 4);
      renderLeave();
      showToast(`${dates.length * (duration === "half" ? 0.5 : 1)} day leave saved`);
    } catch (error) { showToast(error.message); }
  });
  el("officeHolidayForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = { kind: "holiday", dateFrom: el("officeHolidayFrom").value, dateTo: el("officeHolidayTo").value, name: el("officeHolidayName").value.trim() };
    try {
      if (API_MODE) await apiFetch("/api/admin/schedule", { method: "POST", body: JSON.stringify(payload) });
      else {
        const dates = dateRange(payload.dateFrom, payload.dateTo, 120);
        dates.forEach((date) => { const existing = workflow.holidays.find((item) => item.date === date); if (existing) Object.assign(existing, { name: payload.name, day_type: "holiday", start_time: "", end_time: "", check_in_cutoff: "" }); else workflow.holidays.push({ id: Date.now() + dates.indexOf(date), date, name: payload.name, day_type: "holiday", start_time: "", end_time: "", check_in_cutoff: "" }); });
        state.workflow = workflow; saveState();
      }
      el("officeHolidayName").value = ""; await reloadSecureData(); showToast("Office holiday saved");
    } catch (error) { showToast(error.message); }
  });
  el("specialHoursForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = { kind: "special", dateFrom: el("specialHoursDate").value, dateTo: el("specialHoursDate").value, name: el("specialHoursName").value.trim(), startTime: el("specialHoursStart").value, checkInCutoff: el("specialHoursCutoff").value, endTime: el("specialHoursEnd").value };
    if (minutesAt(payload.checkInCutoff) < minutesAt(payload.startTime) || minutesAt(payload.endTime) <= minutesAt(payload.startTime)) { showToast("Special office times are not in a valid order"); return; }
    try {
      if (API_MODE) await apiFetch("/api/admin/schedule", { method: "POST", body: JSON.stringify(payload) });
      else {
        const item = { id: Date.now(), date: payload.dateFrom, name: payload.name, day_type: "working_day", start_time: payload.startTime, end_time: payload.endTime, check_in_cutoff: payload.checkInCutoff };
        workflow.holidays = workflow.holidays.filter((saved) => saved.date !== item.date); workflow.holidays.push(item); state.workflow = workflow; saveState();
      }
      el("specialHoursName").value = ""; await reloadSecureData(); showToast("Special office hours saved");
    } catch (error) { showToast(error.message); }
  });
  ["morningIn", "lunchOut", "afternoonIn", "finalOut", "entryAttendance"].forEach((id) => el(id).addEventListener("input", updateHoursPreview));
  ["entryDate", "entryMember"].forEach((id) => el(id).addEventListener("change", loadSelectedAdminEntry));
  el("addEntryPersonalSession").addEventListener("click", () => { renderPersonalCorrectionRows([...personalCorrectionDraft(), { start: "", end: "", reason: "" }]); });
  el("entryPersonalSessions").addEventListener("input", updateHoursPreview);
  el("entryPersonalSessions").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-personal-session]");
    if (!button) return;
    button.closest(".personal-correction-row").remove();
    updateHoursPreview();
  });
  el("entryAdminPauseSessions").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-admin-pause]");
    if (!button) return;
    button.closest(".personal-correction-row").remove();
    el("adminPauseCorrectionSection").hidden = !adminPauseCorrectionDraft().length;
    updateHoursPreview();
  });
  el("adminCheckInNow").addEventListener("click", () => {
    if (el("entryDate").value !== localDate()) {
      showToast("Check In Now is available for today's entry only");
      return;
    }
    el("morningIn").value = currentTimeValue();
    el("entryAttendance").value = "Present";
    updateHoursPreview();
    el("entryForm").requestSubmit();
  });
  el("selfMemberSelect").addEventListener("change", () => { selectedSelfMemberId = el("selfMemberSelect").value || null; renderSelfCheckin(); });
  document.addEventListener("click", (event) => {
    const reportScreenshotDelete = event.target.closest("[data-delete-report-screenshot]");
    if (reportScreenshotDelete) {
      void removeReportScreenshot(Number(reportScreenshotDelete.dataset.deleteReportScreenshot));
      return;
    }
    const leaveMode = event.target.closest("[data-leave-mode]");
    if (leaveMode) {
      activeLeaveMode = leaveMode.dataset.leaveMode === "add" ? "add" : "overview";
      renderLeave();
      return;
    }
    const workReportMode = event.target.closest("[data-work-report-mode]");
    if (workReportMode) {
      activeWorkReportMode = workReportMode.dataset.workReportMode === "monthly" ? "monthly" : "daily";
      if (isAdmin()) {
        el("workReportMember").value = activeWorkReportMode === "monthly" ? (visibleMembers()[0]?.id || "all") : "all";
      }
      renderWorkReports();
      return;
    }
    const workReportMember = event.target.closest("[data-work-report-member]");
    if (workReportMember) {
      el("workReportMember").value = workReportMember.dataset.workReportMember;
      renderWorkReports();
      return;
    }
    const workNoteFilter = event.target.closest("[data-work-note-filter]");
    if (workNoteFilter) {
      const requestedFilter = workNoteFilter.dataset.workNoteFilter;
      activeWorkNoteFilter = activeWorkNoteFilter === requestedFilter ? "All" : requestedFilter;
      renderWorkNotes();
      return;
    }
    const edit = event.target.closest("[data-edit]");
    if (edit) openEntry(edit.dataset.edit, edit.dataset.date || localDate());
    const memberPick = event.target.closest("[data-self-member]");
    if (memberPick) { selectedSelfMemberId = memberPick.dataset.selfMember; renderSelfCheckin(); }
    const punch = event.target.closest("[data-punch]");
    if (punch && !punch.disabled) void markPunch(punch.dataset.punch);
    if (event.target.closest("[data-personal-start]")) startPersonalOut();
    if (event.target.closest("[data-personal-end]")) endPersonalOut();
    if (event.target.closest("[data-undo-last]")) undoLastAction();
    const editWorkNote = event.target.closest("[data-edit-work-note]");
    if (editWorkNote) {
      const item = workNotes.find((note) => String(note.id) === editWorkNote.dataset.editWorkNote);
      if (item) {
        editingWorkNoteId = item.id;
        el("workNoteText").value = item.note_text || "";
        el("workNoteDate").value = item.note_date || localDate();
        el("workNoteDeadline").value = item.deadline_date || "";
        el("cancelWorkNoteEdit").hidden = false;
        el("saveWorkNoteButton").innerHTML = `<i data-lucide="save"></i> Save Changes`;
        el("workNoteText").focus();
        el("workNoteForm").scrollIntoView({ behavior: "smooth", block: "center" });
        refreshIcons();
      }
    }
    const deleteWorkNote = event.target.closest("[data-delete-work-note]");
    if (deleteWorkNote && window.confirm("Delete this work note?")) {
      const remove = async () => {
        if (API_MODE) await apiFetch(`/api/work-notes/${deleteWorkNote.dataset.deleteWorkNote}`, { method: "DELETE" });
        else { workNotes = workNotes.filter((note) => String(note.id) !== deleteWorkNote.dataset.deleteWorkNote); localStorage.setItem("mr-graphar-work-notes", JSON.stringify(workNotes)); }
        await loadWorkNotes(); showToast("Work note deleted");
      };
      remove().catch((error) => showToast(error.message));
    }
    const adminPause = event.target.closest("[data-admin-pause]");
    if (adminPause) {
      adminPauseMemberTimer(adminPause.dataset.adminPause, adminPause.dataset.date || localDate()).catch((error) => showToast(error.message));
      return;
    }
    const adminResume = event.target.closest("[data-admin-resume]");
    if (adminResume) {
      adminResumeMemberTimer(adminResume.dataset.adminResume, adminResume.dataset.date || localDate()).catch((error) => showToast(error.message));
      return;
    }
    const adminCheckout = event.target.closest("[data-admin-checkout]");
    if (adminCheckout) {
      adminCheckOutMember(adminCheckout.dataset.adminCheckout, adminCheckout.dataset.date || localDate()).catch((error) => showToast(error.message));
      return;
    }
    const lateRequest = event.target.closest("[data-late-request]");
    if (lateRequest) {
      const reason = el("lateCheckInReason")?.value.trim();
      if (!reason) showToast("Please add a late check-in reason");
      else sendWorkflowRequest({ kind: "late_checkin", dateFrom: localDate(), dateTo: localDate(), reason }).then(() => { checkinDrafts.lateReason = ""; showToast("Late check-in request sent"); renderSelfCheckin(); }).catch((error) => showToast(error.message));
    }
    const lunchReturnRequest = event.target.closest("[data-lunch-return-request]");
    if (lunchReturnRequest) {
      const reason = el("lateLunchReturnReason")?.value.trim();
      if (!reason) showToast("Please add a lunch return reason");
      else sendWorkflowRequest({ kind: "correction", dateFrom: localDate(), dateTo: localDate(), requestType: "afternoonIn", requestedTime: currentTimeValue(), reason }).then(() => { checkinDrafts.lunchReturnReason = ""; showToast("Lunch return request sent"); renderSelfCheckin(); }).catch((error) => showToast(error.message));
    }
    const review = event.target.closest("[data-review-request]");
    if (review) apiFetch(`/api/admin/requests/${review.dataset.reviewRequest}`, { method: "PATCH", body: JSON.stringify({ status: review.dataset.reviewStatus }) }).then(async (result) => {
      await reloadSecureData();
      const appliedLabel = result.appliedType === "morningIn" && result.appliedTime ? ` · Check In set to ${formatPunchTime(result.appliedTime)}` : "";
      showToast(`Request ${review.dataset.reviewStatus.toLowerCase()}${appliedLabel}`);
    }).catch((error) => showToast(error.message));
    const deleteCapture = event.target.closest("[data-delete-capture]");
    if (deleteCapture && window.confirm("Delete this screenshot permanently?")) {
      apiFetch(`/api/admin/captures/${deleteCapture.dataset.deleteCapture}`, { method: "DELETE" }).then(renderCaptures).then(() => showToast("Screenshot deleted")).catch((error) => showToast(error.message));
    }
    const removeLeave = event.target.closest("[data-remove-leave]");
    if (removeLeave) {
      const memberId = removeLeave.dataset.removeLeave;
      const date = removeLeave.dataset.date;
      const remove = async () => {
        if (API_MODE) {
          await apiFetch(`/api/admin/leave/${memberId}/${date}`, { method: "DELETE" });
          await reloadSecureData();
        } else {
          const key = entryKey(date, memberId);
          const entry = clone(state.entries[key] || getEntry(date, memberId));
          entry.attendance = "Pending"; entry.leaveType = ""; entry.leaveDuration = ""; entry.leaveSession = ""; entry.leaveReason = ""; entry.updatedAt = new Date().toISOString();
          state.entries[key] = entry; saveState(); renderAll();
        }
        showToast("Leave removed");
      };
      remove().catch((error) => showToast(error.message));
    }
    const scrollLeave = event.target.closest("[data-scroll-leave]");
    if (scrollLeave) {
      selectedLeaveMemberId = scrollLeave.dataset.scrollLeave;
      activeLeaveMode = "overview";
      renderLeave();
      const target = el("leaveRecordsPanel");
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
      const group = document.getElementById(`leave-record-${selectedLeaveMemberId}`);
      group?.classList.add("is-highlighted");
      if (group) setTimeout(() => group.classList.remove("is-highlighted"), 1200);
      return;
    }
    const deleteSchedule = event.target.closest("[data-delete-schedule]");
    if (deleteSchedule) {
      const remove = async () => {
        if (API_MODE) await apiFetch(`/api/admin/schedule/${deleteSchedule.dataset.deleteSchedule}`, { method: "DELETE" });
        else { workflow.holidays = workflow.holidays.filter((item) => String(item.id) !== deleteSchedule.dataset.deleteSchedule); state.workflow = workflow; saveState(); }
        await reloadSecureData(); showToast("Schedule change removed");
      };
      remove().catch((error) => showToast(error.message));
    }
    const openSubscriptionService = event.target.closest("[data-open-subscription-service]");
    if (openSubscriptionService) {
      activeSubscriptionServiceKey = openSubscriptionService.dataset.openSubscriptionService;
      el("subscriptionSearch").value = "";
      el("subscriptionViewFilter").value = "all";
      renderSubscriptions();
      refreshIcons();
      return;
    }
    const copySubscriptionLink = event.target.closest("[data-copy-subscription-link]");
    if (copySubscriptionLink) {
      copyText(copySubscriptionLink.dataset.copySubscriptionLink || "").then(() => showToast("Complete link copied")).catch(() => showToast("Copy was not available"));
      return;
    }
    const saveComplaint = event.target.closest("[data-save-complaint]");
    if (saveComplaint) {
      const id = saveComplaint.dataset.saveComplaint;
      const status = document.querySelector(`[data-complaint-status="${id}"]`)?.value || "Reviewing";
      const reply = document.querySelector(`[data-complaint-reply="${id}"]`)?.value.trim() || "";
      if (status === "Solved" && !reply) { showToast("Write a resolution before marking this complaint as solved"); return; }
      saveComplaint.disabled = true;
      const update = async () => {
        if (API_MODE) await apiFetch(`/api/admin/complaints/${id}`, { method: "PATCH", body: JSON.stringify({ status, reply }) });
        else { const item = complaintData.find((record) => String(record.id) === String(id)); if (item) Object.assign(item, { status, adminReply: reply, adminUpdatedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }); state.officeComplaints = complaintData; saveState(); }
        await refreshComplaintData(); renderComplaints(); renderComplaintNotification(); showToast(status === "Solved" ? "Complaint marked as solved" : "Complaint update saved");
      };
      update().catch((error) => showToast(error.message)).finally(() => { saveComplaint.disabled = false; });
      return;
    }
    const deleteComplaintButton = event.target.closest("[data-delete-complaint]");
    if (deleteComplaintButton) {
      const id = deleteComplaintButton.dataset.deleteComplaint;
      if (!window.confirm("Delete this complaint permanently? This cannot be undone.")) return;
      deleteComplaintButton.disabled = true;
      const remove = async () => {
        if (API_MODE) await apiFetch(`/api/complaints/${id}`, { method: "DELETE" });
        else { complaintData = complaintData.filter((item) => String(item.id) !== String(id)); state.officeComplaints = complaintData; saveState(); }
        await refreshComplaintData(); renderComplaints(); renderComplaintNotification(); showToast("Complaint deleted");
      };
      remove().catch((error) => showToast(error.message)).finally(() => { deleteComplaintButton.disabled = false; });
      return;
    }
    const editExpenseButton = event.target.closest("[data-edit-expense]");
    if (editExpenseButton) editExpense(editExpenseButton.dataset.editExpense);
    const editSubscriptionButton = event.target.closest("[data-edit-subscription]");
    if (editSubscriptionButton) openSubscriptionDialog(editSubscriptionButton.dataset.editSubscription);
    const openSubscriptionButton = event.target.closest("[data-open-subscription]");
    if (openSubscriptionButton && isAdmin()) openSubscriptionDialog();
    const revealCredential = event.target.closest(".reveal-credential");
    if (revealCredential) {
      const value = revealCredential.parentElement.querySelector(".secret-value");
      const showing = value.dataset.showing === "true";
      value.textContent = showing ? "••••••••" : value.dataset.secretValue || "No password saved";
      value.dataset.showing = String(!showing);
    }
    const copyCredential = event.target.closest(".copy-credential");
    if (copyCredential) copyText(copyCredential.dataset.copyValue || "").then(() => showToast("Copied securely")).catch(() => showToast("Copy was not available"));
  });
  document.addEventListener("change", (event) => {
    const progressNoteId = event.target?.dataset?.workNoteProgress;
    if (progressNoteId) {
      const progress = Number(event.target.value || 0);
      const updateProgress = async () => {
        if (API_MODE) await apiFetch(`/api/work-notes/${progressNoteId}`, { method: "PATCH", body: JSON.stringify({ progress }) });
        else { const item = workNotes.find((note) => String(note.id) === String(progressNoteId)); if (item) item.progress_percent = progress; localStorage.setItem("mr-graphar-work-notes", JSON.stringify(workNotes)); }
        await loadWorkNotes(); showToast("Progress updated");
      };
      updateProgress().catch((error) => showToast(error.message));
      return;
    }
    const noteId = event.target?.dataset?.workNoteStatus;
    if (!noteId) return;
    const update = async () => {
      if (API_MODE) await apiFetch(`/api/work-notes/${noteId}`, { method: "PATCH", body: JSON.stringify({ status: event.target.value }) });
      else { const item = workNotes.find((note) => String(note.id) === String(noteId)); if (item) { item.status = event.target.value; if (item.status === "Completed") item.progress_percent = 100; if (item.status === "To Do") item.progress_percent = 0; if (item.status === "In Progress") item.progress_percent = Math.min(95, Number(item.progress_percent || 0)); } localStorage.setItem("mr-graphar-work-notes", JSON.stringify(workNotes)); }
      await loadWorkNotes(); showToast("Note status updated");
    };
    update().catch((error) => showToast(error.message));
  });
  el("selfReportScreenshots").addEventListener("change", async (event) => {
    const files = [...(event.target.files || [])];
    const allowed = new Set(["image/png", "image/jpeg", "image/webp"]);
    if (files.length > 4) { event.target.value = ""; pendingReportScreenshots = []; renderPendingReportScreenshots(); showToast("Choose up to 4 screenshots"); return; }
    const invalid = files.find((file) => !allowed.has(file.type) || file.size > 2_000_000);
    if (invalid) { event.target.value = ""; pendingReportScreenshots = []; renderPendingReportScreenshots(); showToast("Each screenshot must be PNG, JPG or WebP and no larger than 2 MB"); return; }
    pendingReportScreenshots = files;
    renderPendingReportScreenshots();
    if (!files.length) return;
    if (!API_MODE || !selectedSelfMemberId) { pendingReportScreenshots = []; event.target.value = ""; renderPendingReportScreenshots(); showToast("Select your profile before adding screenshots"); return; }
    const form = new FormData();
    form.append("date", localDate());
    files.forEach((file) => form.append("screenshots", file, file.name));
    event.target.disabled = true;
    try {
      await apiUpload("/api/employee/report-screenshots", form);
      pendingReportScreenshots = [];
      event.target.value = "";
      await reloadSecureData();
      showToast(`${files.length} screenshot${files.length === 1 ? "" : "s"} saved`);
    } catch (error) {
      pendingReportScreenshots = [];
      event.target.value = "";
      renderPendingReportScreenshots();
      showToast(error.message);
    } finally { event.target.disabled = false; }
  });
  el("saveSelfReport").addEventListener("click", async () => {
    if (!selectedSelfMemberId) return;
    const saveButton = el("saveSelfReport");
    if (saveButton.disabled) return;
    const date = localDate();
    const entry = clone(getEntry(date, selectedSelfMemberId));
    rememberUndo(entry, "Daily Report Submission");
    entry.work = el("selfWorkReport").value.trim();
    entry.workStatus = entry.work ? "Completed" : "No Work";
    entry.reportSubmittedAt = new Date().toISOString();
    entry.updatedAt = new Date().toISOString();
    state.entries[entryKey(date, selectedSelfMemberId)] = entry;
    delete checkinDrafts.work[`${date}_${selectedSelfMemberId}`];
    saveButton.disabled = true;
    try {
      await saveOwnEntry(entry, "Daily Report Submission", "Employee submitted the daily work report");
      pendingReportScreenshots = [];
      el("selfReportScreenshots").value = "";
      renderPendingReportScreenshots();
      await reloadSecureData();
      showToast("Work report saved");
      showWorkMoment({ title: "Daily Report submitted!", message: "Mission accomplished — today's work is documented.", icon: "file-check-2", tone: "green" });
    } catch (error) {
      await reloadSecureData().catch(() => {});
      showToast(error.message);
    } finally {
      saveButton.disabled = false;
    }
  });
  el("entryForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (el("entryAttendance").value === "Present" && !el("morningIn").value) {
      showToast("Enter Morning In or use Check In Now");
      el("morningIn").focus();
      return;
    }
    const originalKey = el("entryDialog").dataset.originalKey;
    const existingEntry = state.entries[originalKey] || {};
    const changeReason = el("entryChangeReason").value.trim();
    if (Object.keys(existingEntry).length && !changeReason) { showToast("Enter a reason for changing this record"); el("entryChangeReason").focus(); return; }
    const entry = { date: el("entryDate").value, memberId: el("entryMember").value, morningIn: el("morningIn").value, lunchOut: el("lunchOut").value, afternoonIn: el("afternoonIn").value, finalOut: el("finalOut").value, attendance: el("entryAttendance").value, work: el("entryWork").value.trim(), completedWork: existingEntry.completedWork || "", ongoingWork: existingEntry.ongoingWork || "", reportSubmittedAt: existingEntry.reportSubmittedAt || "", workStatus: el("entryWorkStatus").value, notes: el("entryNotes").value.trim(), leaveType: existingEntry.leaveType || "", leaveDuration: existingEntry.leaveDuration || "", leaveSession: existingEntry.leaveSession || "", leaveReason: existingEntry.leaveReason || "", breaks: existingEntry.breaks, personalBreaks: existingEntry.personalBreaks, changeReason, updatedAt: new Date().toISOString() };
    const newKey = entryKey(entry.date, entry.memberId);
    entry.personalBreaks = personalCorrectionDraft();
    entry.breaks = (existingEntry.breaks || []).filter((item) => item.reason === "Lunch Break");
    entry.offlineBreaks = adminPauseCorrectionDraft();
    const orderedPersonal = [...entry.personalBreaks].sort((a, b) => a.start.localeCompare(b.start));
    if (orderedPersonal.some((item, index) => !item.start || (item.end && item.end <= item.start) || (index > 0 && (!orderedPersonal[index - 1].end || item.start < orderedPersonal[index - 1].end)))) {
      showToast("Personal Out times must not overlap; Back must be after Out."); return;
    }
    const saveButton = event.submitter || el("entryForm").querySelector('button[type="submit"]');
    if (saveButton) saveButton.disabled = true;
    try {
      if (API_MODE) await saveAdminEntry(entry, originalKey);
      if (originalKey !== newKey) delete state.entries[originalKey];
      state.entries[newKey] = entry;
      if (API_MODE) await reloadSecureData(); else { saveState(); renderAll(); }
      closeDialog();
      showToast("Entry saved successfully");
    } catch (error) {
      showToast(error.message || "Entry could not be saved");
    } finally {
      if (saveButton) saveButton.disabled = false;
    }
  });
  el("deleteEntryButton").addEventListener("click", () => {
    const reason = window.prompt("Why are you deleting this entry?");
    if (!reason?.trim()) { showToast("Deletion cancelled. A reason is required."); return; }
    const deleteEntryKey = el("entryDialog").dataset.originalKey;
    delete state.entries[deleteEntryKey];
    state.deleteEntryKey = deleteEntryKey; state.deleteReason = reason.trim(); saveState(); delete state.deleteEntryKey; delete state.deleteReason; renderAll(); closeDialog(); showToast("Entry deleted");
  });
  el("teamGrid").addEventListener("change", async (event) => {
    const photoId = event.target.dataset.memberPhoto;
    const nameId = event.target.dataset.memberName;
    const passwordId = event.target.dataset.memberPassword;
    const birthDateId = event.target.dataset.memberBirthdate;
    const joinDateId = event.target.dataset.memberJoindate;
    if (!photoId && !nameId && !passwordId && !birthDateId && !joinDateId) return;
    const member = memberById(photoId || nameId || passwordId || birthDateId || joinDateId);
    if (photoId) {
      try {
        await updateMemberPhoto(member, await readProfilePhoto(event.target.files?.[0]));
        showToast("Employee photo updated");
      } catch (error) {
        event.target.value = "";
        showToast(error.message);
      }
      return;
    }
    const value = event.target.value.trim();
    if (joinDateId) {
      const previous = member.joinDate || "";
      member.joinDate = value;
      if (API_MODE) {
        try { await apiFetch(`/api/admin/members/${member.id}`, { method: "PATCH", body: JSON.stringify({ joinDate: value }) }); }
        catch (error) { member.joinDate = previous; event.target.value = previous; showToast(error.message); return; }
      } else saveState();
      renderTeam(); refreshIcons(); showToast(value ? "Employee joining date saved" : "Employee joining date removed");
    } else if (birthDateId) {
      const previous = member.birthDate || "";
      member.birthDate = value;
      if (API_MODE) {
        try { await apiFetch(`/api/admin/members/${member.id}`, { method: "PATCH", body: JSON.stringify({ birthDate: value }) }); }
        catch (error) { member.birthDate = previous; event.target.value = previous; showToast(error.message); return; }
      } else saveState();
      renderBirthdays(); refreshIcons(); showToast(value ? "Employee birthday saved" : "Employee birthday removed");
    } else if (nameId) {
      if (value) member.name = value; else event.target.value = member.name;
      if (API_MODE) {
        try { await apiFetch(`/api/admin/members/${member.id}`, { method: "PATCH", body: JSON.stringify({ name: member.name }) }); }
        catch (error) { showToast(error.message); return; }
      } else saveState();
      populateLoginAccounts(); renderAll(); showToast("Employee name updated");
    } else if (value.length >= (API_MODE ? 8 : 4)) {
      if (API_MODE) {
        try { await apiFetch(`/api/admin/members/${member.id}`, { method: "PATCH", body: JSON.stringify({ password: value }) }); }
        catch (error) { showToast(error.message); return; }
      } else { member.pin = value; saveState(); }
      event.target.value = ""; showToast("Employee password updated");
    } else {
      event.target.value = ""; showToast(`Password must be at least ${API_MODE ? 8 : 4} characters`);
    }
  });
  el("teamGrid").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-remove-photo]");
    if (!button) return;
    const member = memberById(button.dataset.removePhoto);
    if (!member) return;
    try {
      await updateMemberPhoto(member, "");
      showToast("Employee photo removed");
    } catch (error) { showToast(error.message); }
  });
  el("saveAdminPassword").addEventListener("click", async () => {
    const password = el("adminPasswordInput").value.trim();
    const minimum = API_MODE ? 8 : 6;
    if (password.length < minimum) { showToast(`Admin password must be at least ${minimum} characters`); return; }
    if (API_MODE) {
      try { await apiFetch("/api/admin/password", { method: "PATCH", body: JSON.stringify({ password }) }); }
      catch (error) { showToast(error.message); return; }
    } else { state.adminPassword = password; saveState(); }
    el("adminPasswordInput").value = ""; showToast("Admin password updated");
  });
  el("employeePhotoInput").addEventListener("change", async (event) => {
    try { await updateOwnPhoto(await readProfilePhoto(event.target.files?.[0])); }
    catch (error) { showToast(error.message); }
    event.target.value = "";
  });
  el("removeEmployeePhoto").addEventListener("click", async () => {
    try { await updateOwnPhoto(""); }
    catch (error) { showToast(error.message); }
  });
  el("employeeBirthdayForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const member = memberById(session?.memberId);
    const birthDate = el("employeeBirthDate").value;
    if (!member || !birthDate) { showToast("Choose your birth date"); return; }
    if (birthDate > localDate()) { showToast("Birth date cannot be in the future"); return; }
    const previous = member.birthDate || "";
    member.birthDate = birthDate;
    try {
      if (API_MODE) await apiFetch("/api/account/birthday", { method: "PATCH", body: JSON.stringify({ birthDate }) });
      else saveState();
      renderAccount();
      showToast("Your birthday has been saved");
    } catch (error) {
      member.birthDate = previous;
      renderAccount();
      showToast(error.message);
    }
  });
  el("employeePasswordForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const currentPassword = el("currentEmployeePassword").value;
    const newPassword = el("newEmployeePassword").value;
    const confirmPassword = el("confirmEmployeePassword").value;
    if (newPassword.length < 8) { showToast("New password must be at least 8 characters"); return; }
    if (newPassword !== confirmPassword) { showToast("New passwords do not match"); return; }
    if (newPassword === currentPassword) { showToast("Choose a different new password"); return; }
    if (API_MODE) {
      try { await apiFetch("/api/account/password", { method: "PATCH", body: JSON.stringify({ currentPassword, newPassword }) }); }
      catch (error) { showToast(error.message); return; }
    } else {
      const member = memberById(session?.memberId);
      if (!member || member.pin !== currentPassword) { showToast("Current password is incorrect"); return; }
      member.pin = newPassword; saveState();
    }
    el("employeePasswordForm").reset();
    showToast("Your password has been updated");
  });
  el("normalHours").addEventListener("change", () => {
    const value = Math.min(24, Math.max(1, Number(el("normalHours").value) || 8));
    state.normalHours = value; saveState(); renderAll(); showToast("Normal work hours updated");
  });
  ["officeStart", "officeEnd"].forEach((id) => el(id).addEventListener("change", () => {
    state[id] = el(id).value; saveState(); renderAll(); showToast("Office schedule updated");
  }));
  document.querySelectorAll("[data-expense-tab]").forEach((button) => button.addEventListener("click", () => setExpenseTab(button.dataset.expenseTab)));
  el("expenseMonth").addEventListener("input", () => {
    const month = el("expenseMonth").value || currentMonth();
    el("expenseBudgetMonth").value = month;
    loadExpenseBudgetForm(month);
    renderExpenses();
  });
  el("expenseBudgetMonth").addEventListener("input", () => {
    const month = el("expenseBudgetMonth").value || currentMonth();
    el("expenseMonth").value = month;
    loadExpenseBudgetForm(month);
    renderExpenses();
  });
  el("expenseSearch").addEventListener("input", renderExpenses);
  el("expenseHistoryDate").addEventListener("change", () => { renderExpenseHistory(); refreshIcons(); });
  el("expenseBudgetForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const month = el("expenseBudgetMonth").value;
    const existingBudget = selectedExpenseBudget(month);
    const monthlyValue = el("expenseMonthlyBudget").value.trim();
    const existingMonthlyBudget = existingBudget.dailyBudget + existingBudget.subscriptionBudget;
    const payload = {
      month,
      dailyBudget: monthlyValue === "" ? existingMonthlyBudget : Number(monthlyValue || 0),
      subscriptionBudget: 0,
    };
    try {
      if (API_MODE) await apiFetch("/api/office/budget", { method: "PUT", body: JSON.stringify(payload) });
      else {
        const record = { month: payload.month, dailyBudget: payload.dailyBudget, subscriptionBudget: payload.subscriptionBudget };
        businessData.budgets = [...businessData.budgets.filter((item) => expenseBudgetRecord(item).month !== payload.month), record];
        state.officeExpenseBudgets = businessData.budgets;
        saveState();
      }
      await refreshBusinessData();
      renderExpenses();
      refreshIcons();
      showToast("Monthly fund saved");
    } catch (error) { showToast(error.message); }
  });
  el("cancelExpenseEdit").addEventListener("click", () => resetExpenseForm());
  el("deleteExpense").addEventListener("click", async () => {
    const id = el("expenseId").value;
    if (!id || !window.confirm("Delete this expense record?")) return;
    try {
      if (API_MODE) await apiFetch(`/api/office/expenses/${id}`, { method: "DELETE" });
      else { businessData.expenses = businessData.expenses.filter((item) => Number(item.id) !== Number(id)); state.officeExpenses = businessData.expenses; saveState(); }
      await refreshBusinessData(); resetExpenseForm(); renderExpenses(); refreshIcons(); showToast("Expense deleted");
    } catch (error) { showToast(error.message); }
  });
  el("expenseForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = el("expenseId").value;
    const payload = { kind: activeExpenseTab, date: el("expenseDate").value, name: el("expenseName").value.trim(), quantity: activeExpenseTab === "daily" ? el("expenseQuantity").value.trim() : "", amount: Number(el("expenseAmount").value), payment: activeExpenseTab === "daily" ? el("expensePayment").value : "", seller: activeExpenseTab === "subscription" ? el("expenseSeller").value.trim() : "", validity: activeExpenseTab === "subscription" ? el("expenseValidity").value.trim() : "", expiry: activeExpenseTab === "subscription" ? el("expenseExpiry").value : "", warranty: activeExpenseTab === "subscription" ? el("expenseWarranty").value.trim() : "", note: el("expenseNote").value.trim() };
    try {
      if (API_MODE) await apiFetch(id ? `/api/office/expenses/${id}` : "/api/office/expenses", { method: id ? "PATCH" : "POST", body: JSON.stringify(payload) });
      else {
        const record = { id: id ? Number(id) : Date.now(), ...payload };
        businessData.expenses = id ? businessData.expenses.map((item) => Number(item.id) === Number(id) ? record : item) : [record, ...businessData.expenses];
        state.officeExpenses = businessData.expenses; saveState();
      }
      await refreshBusinessData(); resetExpenseForm(); renderExpenses(); refreshIcons(); showToast(id ? "Expense updated" : "Expense saved");
    } catch (error) { showToast(error.message); }
  });
  el("exportExpenses").addEventListener("click", exportExpensesCsv);
  el("addSubscription").addEventListener("click", () => openSubscriptionDialog());
  el("backToSubscriptionServices").addEventListener("click", () => {
    activeSubscriptionServiceKey = "";
    el("subscriptionSearch").value = "";
    el("subscriptionViewFilter").value = "all";
    renderSubscriptions();
    refreshIcons();
  });
  el("subscriptionSearch").addEventListener("input", () => { renderSubscriptions(); refreshIcons(); });
  el("subscriptionViewFilter").addEventListener("change", () => { renderSubscriptions(); refreshIcons(); });
  el("closeSubscriptionDialog").addEventListener("click", () => el("subscriptionDialog").close());
  el("cancelSubscription").addEventListener("click", () => el("subscriptionDialog").close());
  el("subscriptionEveryone").addEventListener("change", () => el("subscriptionMemberAccess").classList.toggle("is-disabled", el("subscriptionEveryone").checked));
  el("subscriptionLogoFile").addEventListener("change", async () => {
    const file = el("subscriptionLogoFile").files?.[0];
    if (!file) return;
    try { setSubscriptionLogoPreview(await resizeSubscriptionLogo(file)); refreshIcons(); }
    catch (error) { el("subscriptionLogoFile").value = ""; showToast(error.message); }
  });
  el("clearSubscriptionLogo").addEventListener("click", () => { el("subscriptionLogoFile").value = ""; setSubscriptionLogoPreview(""); refreshIcons(); });
  el("toggleSubscriptionSecret").addEventListener("click", () => {
    const input = el("subscriptionSecret");
    input.type = input.type === "password" ? "text" : "password";
    el("toggleSubscriptionSecret").innerHTML = `<i data-lucide="${input.type === "password" ? "eye" : "eye-off"}"></i>`;
    refreshIcons(); input.focus();
  });
  el("subscriptionAttachmentFile").addEventListener("change", async () => {
    const files = [...(el("subscriptionAttachmentFile").files || [])];
    if (!files.length) return;
    try {
      const current = JSON.parse(el("subscriptionAttachmentData").value || "[]");
      if (current.length + files.length > 6) throw new Error("A subscription can contain up to 6 files");
      const added = await Promise.all(files.map(readSubscriptionAttachment));
      if ([...current, ...added].reduce((sum, file) => sum + String(file.data || "").length, 0) > 13_500_000) throw new Error("All attachments together must be 10 MB or smaller");
      setSubscriptionAttachments([...current, ...added]);
      el("subscriptionAttachmentFile").value = "";
    }
    catch (error) { el("subscriptionAttachmentFile").value = ""; showToast(error.message); }
  });
  el("subscriptionAttachmentPreview").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-subscription-file]");
    if (!button) return;
    const files = JSON.parse(el("subscriptionAttachmentData").value || "[]");
    files.splice(Number(button.dataset.removeSubscriptionFile), 1);
    setSubscriptionAttachments(files);
  });
  el("clearSubscriptionAttachment").addEventListener("click", () => { el("subscriptionAttachmentFile").value = ""; setSubscriptionAttachments(); });
  el("subscriptionForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const id = el("subscriptionId").value;
    const payload = { name: el("subscriptionName").value.trim(), logo: el("subscriptionLogoData").value, purchaseDate: el("subscriptionPurchaseDate").value, login: el("subscriptionLogin").value.trim(), secret: el("subscriptionSecret").value, expiry: el("subscriptionExpiry").value, status: el("subscriptionStatus").value, note: el("subscriptionNote").value.trim(), attachments: JSON.parse(el("subscriptionAttachmentData").value || "[]"), everyone: el("subscriptionEveryone").checked, members: [...el("subscriptionMemberAccess").querySelectorAll("input:checked")].map((input) => input.value) };
    try {
      if (API_MODE) await apiFetch(id ? `/api/subscriptions/${id}` : "/api/subscriptions", { method: id ? "PATCH" : "POST", body: JSON.stringify(payload) });
      else {
        const existing = businessData.subscriptions.find((item) => Number(item.id) === Number(id));
        const record = { id: id ? Number(id) : Date.now(), ...payload, secret: payload.secret || existing?.secret || "" };
        businessData.subscriptions = id ? businessData.subscriptions.map((item) => Number(item.id) === Number(id) ? record : item) : [record, ...businessData.subscriptions];
        state.sharedSubscriptions = businessData.subscriptions; saveState();
      }
      await refreshBusinessData(); el("subscriptionDialog").close(); renderSubscriptions(); refreshIcons(); showToast(id ? "Subscription updated" : "Subscription added");
    } catch (error) { showToast(error.message); }
  });
  el("deleteSubscription").addEventListener("click", async () => {
    const id = el("subscriptionId").value;
    if (!id || !window.confirm("Delete this subscription access?")) return;
    try {
      if (API_MODE) await apiFetch(`/api/subscriptions/${id}`, { method: "DELETE" });
      else { businessData.subscriptions = businessData.subscriptions.filter((item) => Number(item.id) !== Number(id)); state.sharedSubscriptions = businessData.subscriptions; saveState(); }
      await refreshBusinessData(); el("subscriptionDialog").close(); renderSubscriptions(); refreshIcons(); showToast("Subscription deleted");
    } catch (error) { showToast(error.message); }
  });
  el("exportButton").addEventListener("click", exportCsv);
  el("exportLateOverview").addEventListener("click", exportLateOverviewCsv);
  el("exportOverallButton").addEventListener("click", exportOverallCsv);
}

function exportExpensesCsv() {
  const records = businessData.expenses.map(expenseClientRecord).filter((record) => record.kind === activeExpenseTab && record.date.startsWith(el("expenseMonth").value || currentMonth()));
  const header = activeExpenseTab === "daily"
    ? ["Date", "Product / Expense", "Quantity", "Amount BDT", "Payment", "Note"]
    : ["Purchase Date", "Product / Service", "Price BDT", "Validity", "Seller", "Expiry Date", "Refund / Warranty", "Note"];
  const rows = records.map((record) => activeExpenseTab === "daily"
    ? [record.date, record.name, record.quantity, record.amount.toFixed(2), record.payment, record.note]
    : [record.date, record.name, record.amount.toFixed(2), record.validity, record.seller, record.expiry, record.warranty, record.note]);
  const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell || "").replaceAll('"', '""')}"`).join(",")).join("\n");
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" })); link.download = `office-${activeExpenseTab}-expenses-${el("expenseMonth").value || currentMonth()}.csv`; link.click(); URL.revokeObjectURL(link.href); showToast("Expense CSV created");
}

function exportCsv() {
  const month = el("reportMonth").value || currentMonth();
  const header = ["Account Code", "Employee Name", "Working Days", "Leave Days", "Work Hours", "Lunch Hours", "Personal Out Hours", "Overtime", "Submitted Reports"];
  const rows = reportRows(month).map((r) => [accountCode(r.member), r.member.name, r.present, r.leave, r.total.toFixed(2), r.lunch.toFixed(2), r.personal.toFixed(2), r.overtime.toFixed(2), r.completed]);
  const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  link.download = `office-month-report-${month}.csv`;
  link.click(); URL.revokeObjectURL(link.href); showToast("Monthly CSV report created");
}

function exportLateOverviewCsv() {
  const month = el("lateOverviewMonth").value || currentMonth();
  const header = ["Account Code", "Employee Name", "Working Days", "Total Late Hours", "Total Late Minutes", "Effective Work Hours", "Required Hours", "Balanced Overtime Hours"];
  const rows = reportRows(month).map((row) => [accountCode(row.member), row.member.name, row.present, (row.grossLateMinutes / 60).toFixed(2), row.grossLateMinutes, row.total.toFixed(2), row.required.toFixed(2), row.overtime.toFixed(2)]);
  const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  link.download = `late-overtime-overview-${month}.csv`;
  link.click(); URL.revokeObjectURL(link.href); showToast("Late and overtime report created");
}

function exportOverallCsv() {
  const header = ["Account Code", "Employee Name", "Date", "Day Schedule", "Scheduled Start", "Check-In Cutoff", "Scheduled End", "Attendance", "Check In", "Check Out", "Effective Work", "Lunch Break", "Personal Out", "Daily Report", "Work Summary", "Notes"];
  const rows = Object.values(state.entries)
    .filter((entry) => memberById(entry.memberId))
    .sort((a, b) => b.date.localeCompare(a.date) || a.memberId.localeCompare(b.memberId))
    .map((entry) => {
      const member = memberById(entry.memberId);
      const schedule = officeDay(entry.date);
      const includeActive = entry.date === localDate();
      return [
        accountCode(member),
        member.name,
        formatStoredDate(entry.date),
        schedule.name,
        schedule.closed ? "Closed" : formatPunchTime(schedule.start),
        schedule.closed ? "Closed" : formatPunchTime(schedule.cutoff),
        schedule.closed ? "Closed" : formatPunchTime(schedule.end),
        entry.attendance || "Pending",
        formatPunchTime(entry.morningIn),
        formatPunchTime(entry.finalOut),
        formatDuration(reportableHours(entry)),
        formatDuration(lunchHours(entry, includeActive)),
        formatDuration(personalHours(entry, includeActive)),
        reportSubmitted(entry) ? "Submitted" : "Pending",
        entry.work || entry.completedWork || entry.ongoingWork || "",
        entry.notes || "",
      ];
    });
  const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  link.download = `mr-graphar-overall-attendance-${localDate()}.csv`;
  link.click(); URL.revokeObjectURL(link.href); showToast("Detailed attendance report created");
}

let serverRefreshBusy = false;
async function refreshServerData() {
  if (!API_MODE || !session || serverRefreshBusy || document.hidden) return;
  serverRefreshBusy = true;
  try {
    await saveQueue;
    const result = await apiFetch("/api/session");
    if (!result.session) return;
    session = result.session;
    state = result.state; normalizeMembers();
    await refreshWorkflowData();
    if (Date.now() - lastComplaintRefresh >= 30000) await refreshComplaintData();
    renderRequestNotification(true);
    renderNoticeNotification();
    const activeView = document.querySelector(".view.active")?.id;
    if (activeView === "overviewView" && isAdmin()) { renderStats(); renderOverviewMembers(); renderCoverage(); renderActivities(); renderLeave(); }
    else if (activeView === "checkinView") renderSelfCheckin();
    else if (activeView === "noticesView") { renderNotices(); markOfficeNoticeSeen(); }
    else if (activeView === "attendanceView") renderAttendance();
    else if (activeView === "workreportsView") renderWorkReports();
    else if (activeView === "leaveView") renderLeave();
    else if (activeView === "scheduleView") renderSchedule();
    else if (activeView === "reportsView") renderReports();
    else if (activeView === "lateoverviewView") renderLateOverview();
    else if (activeView === "overallView") renderOverall();
    else if (activeView === "requestsView") renderRequests();
    else if (activeView === "complaintsView") { renderComplaints(); markComplaintsSeen(); }
    else if (activeView === "capturesView") renderCaptures();
    else if (activeView === "inputactivityView") renderInputActivity();
    refreshIcons();
    await pollAttendanceAutomation();
  } catch (error) {
    console.warn("Live dashboard refresh skipped", error.message);
  } finally {
    serverRefreshBusy = false;
  }
}

function updateClock() {
  const now = new Date();
  const time = formatDhakaClock(now);
  el("liveClock").textContent = time;
  if (selectedSelfMemberId) {
    const liveEntry = getEntry(localDate(), selectedSelfMemberId);
    const duration = formatDuration(liveEntryHours(liveEntry));
    const hero = workHeroMetrics(liveEntry);
    const sessions = workSessionBreakdown(liveEntry);
    if (el("trackedLive")) el("trackedLive").textContent = duration;
    if (el("todayHoursLive")) el("todayHoursLive").textContent = formatHeroDuration(hero.effective);
    if (el("morningWorkLive")) el("morningWorkLive").textContent = formatHeroDuration(sessions.morning);
    if (el("lunchBreakLive")) el("lunchBreakLive").textContent = formatHeroDuration(sessions.lunch);
    if (el("afternoonWorkLive")) el("afternoonWorkLive").textContent = formatHeroDuration(sessions.afternoon);
    if (el("personalOutLive")) el("personalOutLive").textContent = formatHeroDuration(sessions.personal);
    if (el("dailyLateLive")) el("dailyLateLive").textContent = formatHeroDuration(combinedLateMinutes(liveEntry) / 60);
    if (el("dailyOvertimeLive")) el("dailyOvertimeLive").textContent = formatHeroDuration(hero.overtime);
    if (el("heroProgressRing")) el("heroProgressRing").style.setProperty("--work-progress", `${hero.progress * 3.6}deg`);
    if (el("heroRemainingTime")) el("heroRemainingTime").textContent = formatHeroDuration(hero.remaining);
    if (el("heroStatus")) el("heroStatus").textContent = hero.label;
    if (el("heroLiveMessage")) el("heroLiveMessage").textContent = hero.message;
    if (el("heroPrimaryTime")) el("heroPrimaryTime").textContent = formatHeroDuration(hero.primaryHours);
    if (el("heroPrimaryTarget")) el("heroPrimaryTarget").textContent = hero.lunchActive ? `/ ${formatHeroDuration(hero.lunchLimit)}` : hero.activePersonal ? "Timer paused" : `/ ${formatHeroDuration(hero.required)}`;
    if (el("heroProgressCopy")) el("heroProgressCopy").textContent = hero.key === "overtime" ? `+${formatHeroDuration(hero.overtime)} overtime` : `${Math.round(hero.progress)}% Completed`;
    if (el("heroLunchValue")) el("heroLunchValue").textContent = hero.lunchActive ? formatHeroDuration(hero.lunchElapsed) : hero.lunch?.end ? "Completed" : "Not started";
    const characterVisual = officeCharacterVisual(hero);
    if (el("heroCharacterImage") && el("heroCharacterImage").getAttribute("src") !== characterVisual.asset) el("heroCharacterImage").setAttribute("src", characterVisual.asset);
    if (el("heroCharacterScene")) {
      el("heroCharacterScene").className = `office-character-scene state-${hero.key} ${characterVisual.typing ? "is-typing" : ""}`;
    }
    maybeShowWorkMilestone(liveEntry, memberById(selectedSelfMemberId));
  }
  document.querySelectorAll("[data-live-hours-member]").forEach((node) => {
    node.textContent = formatDuration(reportableHours(getEntry(localDate(), node.dataset.liveHoursMember)));
  });
  el("todayLabel").textContent = `${formatDhakaDate(now, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · Bangladesh Time`;
}

async function initializeApp() {
  el("attendanceDate").value = localDate();
  el("reportMonth").value = currentMonth();
  el("lateOverviewMonth").value = currentMonth();
  el("workReportDay").value = localDate();
  el("workReportDate").value = currentMonth();
  el("captureDate").value = localDate();
  el("activityMonth").value = currentMonth();
  el("expenseDate").value = localDate();
  el("expenseMonth").value = currentMonth();
  el("expenseBudgetMonth").value = currentMonth();
  el("leaveFrom").value = localDate();
  el("leaveTo").value = localDate();
  el("leaveYear").value = localDate().slice(0, 4);
  el("officeHolidayFrom").value = localDate();
  el("officeHolidayTo").value = localDate();
  el("specialHoursDate").value = localDate();
  el("specialHoursStart").value = "14:00";
  el("specialHoursCutoff").value = "14:20";
  el("specialHoursEnd").value = "19:00";
  el("correctionDate").value = localDate();
  el("leaveRequestFrom").value = localDate();
  el("leaveRequestTo").value = localDate();
  if (API_MODE) {
    const [bootstrapResult, sessionResult] = await Promise.allSettled([
      apiFetch("/api/bootstrap"),
      apiFetch("/api/session"),
    ]);
    if (bootstrapResult.status === "fulfilled") {
      state = { ...defaultState(), ...bootstrapResult.value.state };
      normalizeMembers();
    }
    if (sessionResult.status === "fulfilled" && sessionResult.value.session) {
      session = sessionResult.value.session;
      state = sessionResult.value.state;
      normalizeMembers();
    }
    if (bootstrapResult.status === "rejected" && sessionResult.status === "rejected") {
      el("loginError").textContent = "The secure service is temporarily unavailable. Please refresh the page.";
    }
  }
  populateLoginAccounts();
  bindEvents();
  setSidebarCollapsed(localStorage.getItem("mr-graphar-sidebar-collapsed") === "1");
  applySession();
  refreshIcons();
  el("appLoading").hidden = true;
  document.body.classList.remove("booting");
  if (session) void refreshLoginExtras().catch((error) => console.warn("Additional login data", error));
  updateClock();
  setInterval(updateClock, 1000);
  setInterval(refreshServerData, 10000);
  setInterval(pollAttendanceAutomation, 10000);
}

initializeApp();
