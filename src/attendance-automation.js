export const AUTOMATIC_LUNCH_TIME = "14:00";
export const AUTOMATIC_CHECKOUT_TIME = "20:00";
export const AUTOMATION_EXTENSION_MINUTES = 30;
export const AUTOMATION_PROMPT_MINUTES = 1;

const validTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || "");
const minutesAt = (value) => {
  const [hour, minute] = String(value || "").split(":").map(Number);
  return hour * 60 + minute;
};
const timeAt = (minutes) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export function sanitizeAutomation(value) {
  const source = value && typeof value === "object" ? value : {};
  return {
    lunchDeadline: validTime(source.lunchDeadline) ? source.lunchDeadline : "",
    checkoutDeadline: validTime(source.checkoutDeadline) ? source.checkoutDeadline : "",
    autoLunchAt: String(source.autoLunchAt || "").slice(0, 50),
    autoCheckoutAt: String(source.autoCheckoutAt || "").slice(0, 50),
  };
}

export function isActivelyWorking(entry) {
  if (!entry || entry.attendance !== "Present" || !entry.morningIn || entry.finalOut) return false;
  if ((entry.breaks || []).some((item) => item.start && !item.end)) return false;
  if ((entry.personalBreaks || []).some((item) => item.start && !item.end)) return false;
  if (entry.lunchOut && !entry.afternoonIn) return false;
  return true;
}

function activeDeadline(entry, kind) {
  const automation = sanitizeAutomation(entry.automation);
  return kind === "lunch"
    ? automation.lunchDeadline || AUTOMATIC_LUNCH_TIME
    : automation.checkoutDeadline || AUTOMATIC_CHECKOUT_TIME;
}

export function getAttendanceAutomationPrompt(entry, now) {
  if (!entry?.morningIn || entry.finalOut) return null;
  const current = minutesAt(now.time);
  const checkoutDeadline = activeDeadline(entry, "checkout");
  const checkoutMinutes = minutesAt(checkoutDeadline);
  if (current >= checkoutMinutes - AUTOMATION_PROMPT_MINUTES && current < checkoutMinutes) {
    return {
      kind: "checkout",
      deadline: checkoutDeadline,
      title: "Workday checkout reminder",
      message: `Your tracker will stop automatically at ${formatTime(checkoutDeadline)}. Continue only if you are still working overtime.`,
    };
  }
  if (!isActivelyWorking(entry) || entry.lunchOut || minutesAt(entry.morningIn) >= minutesAt(AUTOMATIC_LUNCH_TIME)) return null;
  const lunchDeadline = activeDeadline(entry, "lunch");
  const lunchMinutes = minutesAt(lunchDeadline);
  if (current >= lunchMinutes - AUTOMATION_PROMPT_MINUTES && current < lunchMinutes) {
    return {
      kind: "lunch",
      deadline: lunchDeadline,
      title: "Lunch break reminder",
      message: `Your tracker will pause automatically at ${formatTime(lunchDeadline)}. Continue only if you are still working.`,
    };
  }
  return null;
}

export function applyDueAttendanceAutomation(source, now) {
  if (!source?.morningIn || source.finalOut) return null;
  const entry = structuredClone(source);
  const current = minutesAt(now.time);
  const checkoutDeadline = activeDeadline(entry, "checkout");
  if (current >= minutesAt(checkoutDeadline)) {
    closeOpenBreaks(entry, checkoutDeadline);
    entry.finalOut = checkoutDeadline;
    entry.attendance = "Present";
    entry.automation = { ...sanitizeAutomation(entry.automation), checkoutDeadline: "", autoCheckoutAt: now.iso };
    return { entry, action: "Automatic Check Out", reason: `No response received before ${formatTime(checkoutDeadline)}` };
  }
  if (!isActivelyWorking(entry) || entry.lunchOut || minutesAt(entry.morningIn) >= minutesAt(AUTOMATIC_LUNCH_TIME)) return null;
  const lunchDeadline = activeDeadline(entry, "lunch");
  if (current < minutesAt(lunchDeadline)) return null;
  entry.lunchOut = lunchDeadline;
  entry.automation = { ...sanitizeAutomation(entry.automation), lunchDeadline: "", autoLunchAt: now.iso };
  return { entry, action: "Automatic Lunch Break", reason: `No response received before ${formatTime(lunchDeadline)}` };
}

export function applyAttendanceAutomationResponse(source, now, kind, action) {
  if (!source?.morningIn || source.finalOut) throw new Error("Your tracker is not currently running.");
  const entry = structuredClone(source);
  const prompt = getAttendanceAutomationPrompt(entry, now);
  if (!prompt || prompt.kind !== kind) throw new Error("This reminder has already expired.");
  if (action === "continue") {
    const nextDeadline = timeAt(minutesAt(prompt.deadline) + AUTOMATION_EXTENSION_MINUTES);
    const automation = sanitizeAutomation(entry.automation);
    if (kind === "lunch") automation.lunchDeadline = nextDeadline;
    else automation.checkoutDeadline = nextDeadline;
    entry.automation = automation;
    return { entry, action: kind === "lunch" ? "Continued Work Before Lunch" : "Continued Overtime", reason: `Tracker extended until ${formatTime(nextDeadline)}` };
  }
  if (action !== "stop") throw new Error("Invalid reminder response.");
  if (kind === "lunch") {
    if (!isActivelyWorking(entry)) throw new Error("Your tracker is already paused.");
    entry.lunchOut = now.time;
    entry.automation = { ...sanitizeAutomation(entry.automation), lunchDeadline: "" };
    return { entry, action: "Started Lunch Break", reason: "Employee responded to automatic lunch reminder" };
  }
  closeOpenBreaks(entry, now.time);
  entry.finalOut = now.time;
  entry.automation = { ...sanitizeAutomation(entry.automation), checkoutDeadline: "" };
  return { entry, action: "Checked Out", reason: "Employee responded to automatic checkout reminder" };
}

function closeOpenBreaks(entry, endTime) {
  if (entry.lunchOut && !entry.afternoonIn) entry.afternoonIn = endTime;
  entry.breaks = (entry.breaks || []).map((item) => item.start && !item.end ? { ...item, end: endTime } : item);
  entry.personalBreaks = (entry.personalBreaks || []).map((item) => item.start && !item.end ? { ...item, end: endTime } : item);
}

function formatTime(value) {
  const [hour, minute] = value.split(":").map(Number);
  return `${String(hour % 12 || 12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
}
