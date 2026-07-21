const $ = (id) => document.getElementById(id);
let state;
let countdownTimer;

window.mrGraphar.onState(render);
window.mrGraphar.getState().then(render);

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setBusy(true); $("loginError").textContent = "";
  try { render(await window.mrGraphar.login({ account: $("account").value.trim().toUpperCase(), password: $("password").value, consent: $("consent").checked })); $("password").value = ""; }
  catch (error) { $("loginError").textContent = error.message; }
  finally { setBusy(false); }
});
$("logout").addEventListener("click", async () => render(await window.mrGraphar.logout()));
$("monitorToggle").addEventListener("change", async (event) => render(await window.mrGraphar.toggle(event.target.checked)));
$("captureNow").addEventListener("click", async () => {
  setBusy(true); $("actionMessage").textContent = "Checking tracker and capturing screen…";
  try { const result = await window.mrGraphar.captureNow(); $("actionMessage").textContent = `${result.uploaded} screenshot${result.uploaded === 1 ? "" : "s"} securely uploaded.`; render(result.state); }
  catch (error) { $("actionMessage").textContent = error.message; }
  finally { setBusy(false); }
});
$("openWeb").addEventListener("click", () => window.mrGraphar.openWeb());
$("openPermission").addEventListener("click", () => window.mrGraphar.openPermission());

function render(next) {
  state = next;
  $("loginView").hidden = state.authenticated;
  $("monitorView").hidden = !state.authenticated;
  if (!state.authenticated) return;
  $("memberName").textContent = state.member?.name || "Employee";
  $("memberId").textContent = state.member?.id || "";
  $("statusText").textContent = state.status;
  $("statusDot").className = state.active && state.monitoringEnabled ? "status-dot active" : "status-dot";
  $("monitorToggle").checked = state.monitoringEnabled;
  $("captureNow").disabled = !state.active || !state.monitoringEnabled;
  $("lastCapture").textContent = state.lastCaptureAt ? formatTime(state.lastCaptureAt) : "No capture yet";
  $("permissionWarning").hidden = state.permission === "granted";
  $("serverError").textContent = state.error || "";
  clearInterval(countdownTimer);
  updateCountdown(); countdownTimer = setInterval(updateCountdown, 1000);
}

function updateCountdown() {
  if (!state?.nextCaptureAt) { $("nextCapture").textContent = state?.active ? "Scheduling…" : "Paused"; return; }
  const seconds = Math.max(0, Math.ceil((new Date(state.nextCaptureAt).getTime() - Date.now()) / 1000));
  $("nextCapture").textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
function formatTime(value) { return new Date(value).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }); }
function setBusy(busy) { document.body.classList.toggle("busy", busy); document.querySelectorAll("button").forEach((button) => button.disabled = busy); }
