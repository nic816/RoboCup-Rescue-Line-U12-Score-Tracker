// ====================================================================
//  CONFIG
//  There is no hardcoded URL here — keeping the repo clean and
//  open-source friendly. Each user pastes their own Google Apps Script
//  Web App URL via the in-app Settings panel; it is stored only in
//  their own browser (localStorage), never committed to the code.
//  (Optional: advanced users may still hardcode one in DEFAULT_SCRIPT_URL.)
// ====================================================================
const DEFAULT_SCRIPT_URL = ""; // leave empty for open-source builds
const PLACEHOLDER = "YOUR_GOOGLE_APPS_SCRIPT_URL_HERE";

// The active URL is whatever the user saved in Settings, else the optional default.
function getScriptURL() {
  const saved = (localStorage.getItem("rcapU12ScriptURL") || "").trim();
  if (saved) return saved;
  if (DEFAULT_SCRIPT_URL && DEFAULT_SCRIPT_URL !== PLACEHOLDER)
    return DEFAULT_SCRIPT_URL;
  return "";
}

function isCloudEnabled() {
  return !!getScriptURL();
}

// --- Settings panel (cloud URL management) ---
function toggleSettings() {
  const body = document.getElementById("settingsBody");
  const chev = document.getElementById("settingsChevron");
  const open = body.style.display === "none";
  document.getElementById("settingsToggle").setAttribute("aria-expanded", String(open));
  body.style.display = open ? "block" : "none";
  chev.textContent = open ? "▾" : "▸";
}

// Reflect current connection state in the UI.
function refreshSettingsUI() {
  const status = document.getElementById("cloudStatus");
  const input = document.getElementById("scriptUrlInput");
  const url = getScriptURL();
  if (url) {
    status.textContent = "Connected ✓";
    status.style.color = "var(--success)";
    if (input && !input.value)
      input.value = localStorage.getItem("rcapU12ScriptURL") || "";
  } else {
    status.textContent = "Local only";
    status.style.color = "var(--text-muted)";
  }
}

function saveScriptURL() {
  const input = document.getElementById("scriptUrlInput");
  const url = (input.value || "").trim();
  if (!url) {
    showToast("Please paste your Apps Script URL first.", "error");
    return;
  }
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) {
    // Warn but still allow — some deployments use custom domains.
    if (
      !confirm(
        'That does not look like a standard "/exec" Apps Script URL. Save it anyway?',
      )
    )
      return;
  }
  localStorage.setItem("rcapU12ScriptURL", url);
  refreshSettingsUI();
  showToast("☁️ Cloud sync connected. Loading your data...", "success");
  syncFromCloud();
}

function clearScriptURL() {
  if (
    !confirm(
      "Disconnect cloud sync on this device? Your Google Sheet data stays safe; this only stops syncing here.",
    )
  )
    return;
  localStorage.removeItem("rcapU12ScriptURL");
  document.getElementById("scriptUrlInput").value = "";
  refreshSettingsUI();
  showToast("Disconnected. Now in local-only mode.", "info");
}

// --- STATE ---
let counts = { gaps: 0, intersections: 0, obstacles: 0 };
let lop = 0; // Lack of Progress count for the current run
let segmentCount = 0;
let runLogs = [];
let teams = [];

// ====================================================================
//  SCORE LOGIC
// ====================================================================
function updateCount(type, change) {
  if (counts[type] + change >= 0) {
    counts[type] += change;
    const el = document.getElementById(type);
    el.innerText = counts[type];
    popElement(el);
    calculateScore();
  }
}

function addSegment() {
  appendSegment("", "5");
  calculateScore();
}

function appendSegment(tiles, attempt) {
  const container = document.getElementById("segmentsContainer");
  const row = document.createElement("div");
  row.className = "segment-row";
  row.id = "segment-" + ++segmentCount;

  row.innerHTML = `
            <strong style="color: var(--text-main);"><span></span><small></small></strong>
            <input type="number" min="0" placeholder="Tiles" class="seg-tiles" inputmode="numeric" oninput="calculateScore()">
            <select class="seg-attempt" onchange="calculateScore()">
                <option value="5">1st Attempt (x5)</option>
                <option value="3">2nd Attempt (x3)</option>
                <option value="2">3rd Attempt (x2)</option>
                <option value="1">4th+ Attempt (x1)</option>
            </select>
            <button onclick="removeSegment('${row.id}')" class="row-del">X</button>
        `;
  row.querySelector(".seg-tiles").value = tiles;
  row.querySelector(".seg-attempt").value = attempt;
  container.appendChild(row);
}

function removeSegment(id) {
  document.getElementById(id).remove();
  calculateScore();
}

function updateLop(change) {
  if (lop + change >= 0) {
    lop += change;
    const el = document.getElementById("lop");
    el.innerText = lop;
    popElement(el);
    calculateScore();
  }
}

// Exit bonus per rule 5.6.5: max(0, 60 - 5 x total LoP),
// only awarded when the robot reaches the goal and stops 5s.
function computeExitBonus() {
  const reachedGoal = document.getElementById("goalReachedCheck").checked;
  if (!reachedGoal) return 0;
  return Math.max(0, 60 - 5 * lop);
}

// History belongs to the current run. Clock and team selection stay independent.
const historySteps = [];
let stepIndex = -1;

function updateHistoryButtons() {
  document.getElementById("undoScore").disabled = stepIndex <= 0;
  document.getElementById("redoScore").disabled = stepIndex >= historySteps.length - 1;
}

function moveScore(direction) {
  const next = stepIndex + direction;
  if (!historySteps[next]) return;
  stepIndex = next;
  const state = JSON.parse(historySteps[next]);
  counts = state.counts;
  lop = state.lop;
  for (const key of Object.keys(counts)) document.getElementById(key).innerText = counts[key];
  document.getElementById("lop").innerText = lop;
  document.getElementById("goalReachedCheck").checked = state.goal;
  document.getElementById("segmentsContainer").replaceChildren();
  segmentCount = 0;
  state.segments.forEach(([tiles, attempt]) => appendSegment(tiles, attempt));
  calculateScore();
}

function calculateScore() {
  let hazardPoints =
    counts.gaps * 10 + counts.intersections * 10 + counts.obstacles * 20;

  let tilePoints = 0;
  const segments = [];
  document.querySelectorAll(".segment-row").forEach((row, i) => {
    const input = row.querySelector(".seg-tiles");
    const attempt = row.querySelector(".seg-attempt");
    const title = (i ? "CP " + i : "Start") + " to CP " + (i + 1);
    row.querySelector("span").textContent = title;
    input.setAttribute("aria-label", title + " tiles");
    attempt.setAttribute("aria-label", title + " attempt");
    row.querySelector("button").setAttribute("aria-label", "Remove " + title);
    const points = input.validity.valid ? Number(input.value) * Number(attempt.value) : 0;
    row.querySelector("small").textContent = input.validity.valid ? points + " pts" : "Use whole tiles (0 or more)";
    tilePoints += points;
    segments.push([input.value, attempt.value]);
  });

  const goal = document.getElementById("goalReachedCheck").checked;
  const snapshot = JSON.stringify({ counts, lop, goal, segments });
  if (snapshot !== historySteps[stepIndex]) {
    historySteps.splice(stepIndex + 1, Infinity, snapshot);
    if (historySteps.length > 101) historySteps.shift();
    stepIndex = historySteps.length - 1;
  }
  updateHistoryButtons();

  let exitBonus = computeExitBonus();

  const total = hazardPoints + tilePoints + exitBonus;

  document.getElementById("hazardTotal").innerText = hazardPoints;
  document.getElementById("tileTotal").innerText = tilePoints;
  document.getElementById("exitBonus").innerText = exitBonus;
  document.getElementById("exitBonusTotal").innerText = exitBonus;
  document.getElementById("totalScore").innerText = total;

  // Mirror the running total into the sticky live bar.
  document.getElementById("liveHazards").innerText = hazardPoints;
  document.getElementById("liveTiles").innerText = tilePoints;
  document.getElementById("liveExit").innerText = exitBonus;
  const liveTotal = document.getElementById("liveTotal");
  if (liveTotal.innerText !== String(total)) popElement(liveTotal);
  liveTotal.innerText = total;
}

// Replay a short "pop" animation to confirm a value changed.
function popElement(el) {
  if (!el) return;
  el.classList.remove("pop");
  void el.offsetWidth; // force reflow so the animation can restart
  el.classList.add("pop");
}

// ====================================================================
//  TEAM MANAGEMENT  (persists locally; synced to cloud if configured)
// ====================================================================
function loadTeamsLocal() {
  try {
    teams = JSON.parse(localStorage.getItem("rcapU12Teams")) || [];
  } catch (e) {
    teams = [];
  }
}

function saveTeamsLocal() {
  localStorage.setItem("rcapU12Teams", JSON.stringify(teams));
}

function renderTeamDropdowns() {
  const teamSelect = document.getElementById("teamSelect");
  const filterTeam = document.getElementById("filterTeam");
  const current = teamSelect.value;
  const currentFilter = filterTeam.value;

  teamSelect.innerHTML = teams.length
    ? teams
        .map(
          (t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`,
        )
        .join("")
    : '<option value="">— No teams yet —</option>';

  filterTeam.innerHTML =
    '<option value="__all__">All Teams</option>' +
    teams
      .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`)
      .join("");

  if (teams.includes(current)) teamSelect.value = current;
  if (currentFilter === "__all__" || teams.includes(currentFilter))
    filterTeam.value = currentFilter;

  updateOnboardHint();
}

// Show the welcome hint only when there are no teams yet AND the user
// hasn't dismissed it. Once a team exists, hide it for good.
function updateOnboardHint() {
  const hint = document.getElementById("onboardHint");
  if (!hint) return;
  const dismissed = localStorage.getItem("rcapU12OnboardDismissed") === "1";
  hint.style.display = teams.length === 0 && !dismissed ? "flex" : "none";
}

function dismissOnboard() {
  localStorage.setItem("rcapU12OnboardDismissed", "1");
  updateOnboardHint();
}

function addTeam() {
  const input = document.getElementById("newTeamInput");
  const name = input.value.trim();
  if (!name) return;
  if (teams.includes(name)) {
    showToast("That team already exists.", "error");
    return;
  }
  teams.push(name);
  teams.sort((a, b) => a.localeCompare(b));
  saveTeamsLocal();
  renderTeamDropdowns();
  document.getElementById("teamSelect").value = name;
  input.value = "";

  if (isCloudEnabled()) {
    const fd = new FormData();
    fd.append("action", "addTeam");
    fd.append("Team", name);
    fetch(getScriptURL(), { method: "POST", body: fd }).catch(() => {});
  }
}

function removeTeam() {
  const name = document.getElementById("teamSelect").value;
  if (!name) return;
  if (!confirm(`Remove team "${name}" from the list? (Saved runs are kept.)`))
    return;
  teams = teams.filter((t) => t !== name);
  saveTeamsLocal();
  renderTeamDropdowns();

  if (isCloudEnabled()) {
    const fd = new FormData();
    fd.append("action", "removeTeam");
    fd.append("Team", name);
    fetch(getScriptURL(), { method: "POST", body: fd }).catch(() => {});
  }
}

// ====================================================================
//  SAVE / LOAD RUNS
// ====================================================================
window.onload = function () {
  document.getElementById("sessionDate").value = todayISO(); // default to today
  for (const id of ["sessionDate", "compName"]) {
    document.getElementById(id).addEventListener("input", () => {
      document.getElementById("sessionFilter").value = "";
      renderTable();
    });
  }
  loadTeamsLocal();
  loadRunsLocal();
  renderTeamDropdowns();
  renderTable();
  updateTimerDisplay();
  addSegment(); // start with one segment
  refreshSettingsUI();
  syncFromCloud();
};

// Pull runs + teams from the Google Sheet (only if a URL is configured).
function syncFromCloud() {
  if (!isCloudEnabled()) return;
  fetch(getScriptURL())
    .then((res) => res.json())
    .then((data) => {
      if (data && Array.isArray(data.runs)) {
        runLogs = data.runs.map(mapCloudRow);
        localStorage.setItem("rcapU12Logs", JSON.stringify(runLogs));
      } else if (Array.isArray(data)) {
        // Backwards-compatible with the old flat format
        runLogs = data.map(mapCloudRow);
        localStorage.setItem("rcapU12Logs", JSON.stringify(runLogs));
      }
      if (data && Array.isArray(data.teams) && data.teams.length) {
        teams = Array.from(new Set(data.teams.map(String)));
        teams.sort((a, b) => a.localeCompare(b));
        saveTeamsLocal();
      }
      renderTeamDropdowns();
      renderTable();
    })
    .catch(() => {
      /* stay in local mode on error */
    });
}

// Carry the optional name in Round so existing 12-column Apps Scripts can sync it.
const sessionPrefix = "[U12 session] ";
function cloudRound(entry) {
  return entry.session || entry.round.startsWith(sessionPrefix)
    ? sessionPrefix + JSON.stringify([entry.session, entry.round])
    : entry.round;
}

function mapCloudRow(row) {
  let session = String(row.Session || row.session || "").trim();
  let round = String(row.Round ?? row.round ?? "");
  if (round.startsWith(sessionPrefix)) {
    try {
      const parts = JSON.parse(round.slice(sessionPrefix.length));
      if (Array.isArray(parts) && parts.length === 2 && parts.every(s => typeof s === "string")) {
        [session, round] = parts;
      }
    } catch { /* Keep legacy free-text labels. */ }
  }
  return {
    dateTime: row.Timestamp || row.dateTime || "",
    date: row.Date || row.date || "",
    team: row.Team || row.team || "Unnamed Team",
    session,
    round,
    gaps: row.Gaps || 0,
    intersections: row.Intersections || 0,
    obstacles: row.Obstacles || 0,
    hazards: row.Hazards || 0,
    tiles: row.Tiles || row.TilePoints || 0,
    lop: row.LoP != null ? row.LoP : row.Lop || 0,
    exitBonus: row.ExitBonus != null ? row.ExitBonus : 0,
    total: row.Total || 0,
  };
}

function loadRunsLocal() {
  try {
    runLogs = JSON.parse(localStorage.getItem("rcapU12Logs")) || [];
  } catch (e) {
    runLogs = [];
  }
}

function saveRun() {
  const invalid = document.querySelector(".seg-tiles:invalid");
  if (invalid) {
    invalid.reportValidity();
    return;
  }
  calculateScore();
  const team = document.getElementById("teamSelect").value;
  if (!team) {
    showToast("⚠️ Add and select a team before saving a run.", "error");
    return;
  }

  const btn = document.querySelector(".btn-save");
  const originalText = btn.innerText;

  const round = document.getElementById("roundName").value.trim() || nextRound(team);
  const hazards =
    parseInt(document.getElementById("hazardTotal").innerText) || 0;
  const tiles = parseInt(document.getElementById("tileTotal").innerText) || 0;
  const exitBonus = computeExitBonus();
  const total = parseInt(document.getElementById("totalScore").innerText) || 0;

  // Use the chosen Session Date (YYYY-MM-DD); fall back to today.
  const sessionDate =
    document.getElementById("sessionDate").value || todayISO();
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const dateTimeStr = sessionDate + " " + timeStr;

  const entry = {
    dateTime: dateTimeStr,
    date: sessionDate,
    team,
    session: document.getElementById("compName").value.trim(),
    round,
    gaps: counts.gaps,
    intersections: counts.intersections,
    obstacles: counts.obstacles,
    hazards,
    tiles,
    lop,
    exitBonus,
    total,
  };

  // Always save locally so nothing is ever lost.
  runLogs.push(entry);
  document.getElementById("sessionFilter").value = "";
  localStorage.setItem("rcapU12Logs", JSON.stringify(runLogs));
  renderTable();

  // Clear the counters so the next run starts fresh. Team / date / round
  // are kept so a coach can log several runs in a row without re-entering.
  resetRunInputs();

  if (!isCloudEnabled()) {
    showToast("✅ Run saved locally for " + team + ".", "success");
    return;
  }

  btn.innerText = "⏳ Syncing...";
  btn.disabled = true;

  // Build the cloud payload from the saved entry (the inputs are now reset).
  const formData = new FormData();
  formData.append("action", "saveRun");
  formData.append("Date", entry.date);
  formData.append("Team", entry.team);
  formData.append("Round", cloudRound(entry));
  formData.append("Gaps", entry.gaps);
  formData.append("Intersections", entry.intersections);
  formData.append("Obstacles", entry.obstacles);
  formData.append("Hazards", entry.hazards);
  formData.append("Tiles", entry.tiles);
  formData.append("LoP", entry.lop);
  formData.append("ExitBonus", entry.exitBonus);
  formData.append("Total", entry.total);

  fetch(getScriptURL(), { method: "POST", body: formData })
    .then(() => {
      btn.innerText = originalText;
      btn.disabled = false;
      showToast("🚀 Run synced to Google Sheets.", "success");
    })
    .catch((error) => {
      btn.innerText = originalText;
      btn.disabled = false;
      showToast("⚠️ Saved locally, but cloud sync failed.", "error");
    });
}

// Reset only the per-run scoring inputs (hazards, checkpoints, LoP, goal).
// Keeps team, session date, name and round for the next run.
function resetRunInputs() {
  resetTimer();
  historySteps.length = 0;
  stepIndex = -1;
  counts = { gaps: 0, intersections: 0, obstacles: 0 };
  lop = 0;
  document.getElementById("gaps").innerText = 0;
  document.getElementById("intersections").innerText = 0;
  document.getElementById("obstacles").innerText = 0;
  document.getElementById("lop").innerText = 0;
  document.getElementById("goalReachedCheck").checked = false;

  // Rebuild checkpoint segments down to a single empty one.
  document.getElementById("segmentsContainer").innerHTML = "";
  segmentCount = 0;
  addSegment();
}

// Manual "New Run" button — same as the post-save reset, with a confirm
// so an in-progress run isn't wiped by accident.
function hasUnsavedRun() {
  return remainingMs < 300000 || timerInterval !== null || lop > 0 ||
    document.getElementById("goalReachedCheck").checked ||
    Object.values(counts).some(value => value > 0) ||
    document.querySelectorAll(".segment-row").length !== 1 ||
    Array.from(document.querySelectorAll(".seg-tiles")).some(el => el.value || !el.validity.valid) ||
    document.querySelector(".seg-attempt").value !== "5";
}

function newRun() {
  if (
    hasUnsavedRun() &&
    !confirm("Reset the timer and clear the current run? (Saved runs are kept.)")
  ) {
    return;
  }
  resetRunInputs();
  showToast("New run started.", "info");
}

function clearLogs() {
  if (!confirm("Are you sure? This wipes ALL sessions (cloud and local)."))
    return;

  runLogs = [];
  localStorage.removeItem("rcapU12Logs");
  renderTable();

  if (isCloudEnabled()) {
    fetch(getScriptURL() + "?action=clear", { method: "POST" })
      .then((res) => res.json())
      .then(() => showToast("Cloud and local logs cleared.", "info"))
      .catch(() =>
        showToast("Local logs cleared. Cloud clear failed.", "error"),
      );
  } else {
    showToast("Local logs cleared.", "info");
  }
}

// Delete one logged run (local). NOTE: the Apps Script backend has no
// per-row delete, so when cloud sync is on we warn that the row still
// lives in the Google Sheet and will return on the next sync.
function deleteRun(index) {
  if (index < 0 || index >= runLogs.length) return;
  const log = runLogs[index];

  let msg = `Delete this run for "${log.team}" (total ${log.total})?`;
  if (isCloudEnabled()) {
    msg +=
      "\n\nCloud sync is on. This removes the run on THIS device only. " +
      "The row stays in your Google Sheet and will reappear on the next " +
      "sync — delete it in the Sheet too if you want it gone everywhere.";
  }
  if (!confirm(msg)) return;

  runLogs.splice(index, 1);
  localStorage.setItem("rcapU12Logs", JSON.stringify(runLogs));
  renderTable();
  showToast("Run deleted locally.", "info");
}

function sessionDay(log) {
  const date = String(log.date || "");
  // Sheets may serialize midnight as a UTC timestamp on the previous day.
  if (/^\d{4}-\d{2}-\d{2}T/.test(date) && Number.isFinite(Date.parse(date))) {
    return todayISO(new Date(date));
  }
  return date || String(log.dateTime || "").match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "Undated";
}

function sessionKey(log) {
  return JSON.stringify([sessionDay(log), (log.session || "").trim()]);
}

function activeSession() {
  return sessionKey({
    date: document.getElementById("sessionDate").value || todayISO(),
    session: document.getElementById("compName").value,
  });
}

function nextRound(team) {
  const key = activeSession();
  const used = new Set(runLogs.filter(log => log.team === team && sessionKey(log) === key)
    .map(log => String(log.round || "").trim()));
  let number = 1;
  while (used.has("Run " + number)) number++;
  return "Run " + number;
}

function sessionLabel(key) {
  const [date, name] = JSON.parse(key);
  return name ? date + " / " + name : date;
}

function refreshSessions() {
  const select = document.getElementById("sessionFilter");
  const previous = select.value;
  const active = activeSession();
  const counts = new Map([[active, 0]]);
  for (const log of runLogs) {
    const key = sessionKey(log);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const keys = [...counts.keys()].filter(k => k !== active).sort().reverse();
  select.replaceChildren();
  for (const key of [active, ...keys]) {
    const count = counts.get(key);
    const label = (key === active ? "Recording: " : "") + sessionLabel(key);
    select.add(new Option(label + " (" + count + (count === 1 ? " run)" : " runs)"), key));
  }
  select.value = counts.has(previous) ? previous : active;
  document.getElementById("rankingSession").textContent = sessionLabel(select.value);
}

function sessionRuns() {
  const key = document.getElementById("sessionFilter").value;
  return runLogs.filter(log => sessionKey(log) === key);
}

function teamRuns(logs, filter) {
  return filter === "__all__" ? logs : logs.filter(log => log.team === filter);
}

// Export the currently filtered runs to a CSV file.
function exportCSV() {
  const filter = document.getElementById("filterTeam").value;
  const rows = teamRuns(sessionRuns(), filter);

  if (!rows.length) {
    showToast("No runs to export.", "error");
    return;
  }

  const headers = [
    "Date & Time",
    "Date",
    "Session",
    "Team",
    "Round",
    "Gaps",
    "Intersections",
    "Obstacles",
    "Hazards",
    "Tiles",
    "LoP",
    "ExitBonus",
    "Total",
  ];

  const csvCell = (v) => {
    const s = String(v == null ? "" : v);
    // Quote if the value contains a comma, quote or newline; escape quotes.
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  const lines = [headers.join(",")];
  rows.forEach((l) => {
    lines.push(
      [
        l.dateTime,
        sessionDay(l),
        l.session || "",
        l.team,
        l.round,
        l.gaps,
        l.intersections,
        l.obstacles,
        l.hazards,
        l.tiles,
        l.lop,
        l.exitBonus,
        l.total,
      ]
        .map(csvCell)
        .join(","),
    );
  });

  // Prepend a BOM so Excel reads UTF-8 (team names with accents) correctly.
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const label = filter === "__all__" ? "all-teams" : filter;
  const safeLabel = label.replace(/[^a-z0-9_-]+/gi, "_");
  a.href = url;
  const session = sessionLabel(sessionKey(rows[0])).replace(/[^a-z0-9_-]+/gi, "_");
  a.download = `rcap-u12-runs_${safeLabel}_${session}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToast(`Exported ${rows.length} run(s) to CSV.`, "success");
}

// ====================================================================
//  TABLE + PROGRESS SUMMARY
// ====================================================================
function renderTable() {
  const filter = document.getElementById("filterTeam").value;
  const tbody = document.getElementById("logBody");
  tbody.innerHTML = "";

  refreshSessions();
  const logs = sessionRuns();
  const filtered = teamRuns(logs, filter);
  updateStats(filtered);
  renderRanking(logs);

  if (!filtered.length) {
    const msg = teams.length
      ? "No runs logged yet. Score a run above and tap 💾 Save Run."
      : "No teams yet — add your first team to start logging runs.";
    tbody.innerHTML = `<tr><td colspan="9" style="color: var(--text-muted); padding: 24px;">${msg}</td></tr>`;

    return;
  }

  const headers = Array.from(document.querySelectorAll("#logTable th"));
  [...filtered].reverse().forEach((log) => {
    // Index into the real runLogs array so delete targets the right row
    // regardless of the current team filter.
    const realIndex = runLogs.indexOf(log);
    const lopColor =
      (Number(log.lop) || 0) > 0
        ? "color: var(--danger);"
        : "color: var(--text-muted);";
    tbody.insertAdjacentHTML("beforeend", `<tr>
                    <td style="font-size: 14px; color: var(--text-muted);">${escapeHtml(log.dateTime) || "-"}</td>
                    <td style="font-weight:bold;">${escapeHtml(log.team)}</td>
                    <td>${escapeHtml(log.round) || "-"}</td>
                    <td>${log.hazards}</td>
                    <td>${log.tiles}</td>
                    <td style="font-weight:bold; ${lopColor}">${Number(log.lop) || 0}</td>
                    <td>${Number(log.exitBonus) || 0}</td>
                    <td style="font-weight:bold; color: var(--success); font-size: 16px;">${log.total}</td>
                    <td><button class="row-del" title="Delete this run" onclick="deleteRun(${realIndex})">✕</button></td>
                </tr>`);
    Array.from(tbody.lastElementChild.cells).forEach((cell, i) => {
      cell.dataset.label = headers[i].textContent;
    });
  });


}

// ====================================================================
//  COMPETITION RANKING  (rule 6.1 — normalized field scores)
//  - Runs are grouped by their Round label.
//  - Within each round we take each team's BEST run.
//  - Each team's round score is normalized by the best score in that round.
//  - A team's ranking metric is the mean of its normalized scores across
//    the rounds it participated in.
// ====================================================================
function renderRanking(logs) {
  const rankBody = document.getElementById("rankBody");
  rankBody.innerHTML = "";

  if (!logs.length) {
    rankBody.innerHTML =
      '<tr><td colspan="5" style="color: var(--text-muted);">No runs logged yet.</td></tr>';
    return;
  }

  // Group: round -> team -> best total
  const rounds = Object.create(null);
  logs.forEach((log) => {
    const round = String(log.round ?? "").trim() || "Unlabelled";
    const team = log.team || "Unnamed Team";
    const total = Number(log.total) || 0;
    rounds[round] = rounds[round] || Object.create(null);
    if (rounds[round][team] == null || total > rounds[round][team]) {
      rounds[round][team] = total;
    }
  });

  // Per team: collect normalized scores across rounds
  const teamStats = Object.create(null); // team -> { normSum, roundCount, best }
  Object.keys(rounds).forEach((round) => {
    const teamScores = rounds[round];
    const best = Math.max(...Object.values(teamScores));
    Object.keys(teamScores).forEach((team) => {
      const score = teamScores[team];
      const normalized = best > 0 ? score / best : 0;
      teamStats[team] = teamStats[team] || {
        normSum: 0,
        roundCount: 0,
        best: 0,
      };
      teamStats[team].normSum += normalized;
      teamStats[team].roundCount += 1;
      if (score > teamStats[team].best) teamStats[team].best = score;
    });
  });

  // Build ranking rows
  const ranking = Object.keys(teamStats).map((team) => {
    const s = teamStats[team];
    return {
      team,
      rounds: s.roundCount,
      best: s.best,
      mean: s.roundCount ? s.normSum / s.roundCount : 0,
    };
  });

  // Sort by mean normalized desc, then best run desc as tiebreaker
  ranking.sort((a, b) => b.mean - a.mean || b.best - a.best);

  ranking.forEach((r, i) => {
    const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : i + 1;
    rankBody.innerHTML += `<tr>
                    <td style="font-weight:bold;">${medal}</td>
                    <td style="font-weight:bold;">${escapeHtml(r.team)}</td>
                    <td>${r.rounds}</td>
                    <td>${r.best}</td>
                    <td style="font-weight:bold; color: var(--primary);">${r.mean.toFixed(3)}</td>
                </tr>`;
  });
}

function updateStats(logs) {
  const runsEl = document.getElementById("statRuns");
  const bestEl = document.getElementById("statBest");
  const avgEl = document.getElementById("statAvg");
  const trendEl = document.getElementById("statTrend");

  if (!logs.length) {
    runsEl.innerText = "0";
    bestEl.innerText = "0";
    avgEl.innerText = "0";
    trendEl.innerText = "—";
    trendEl.className = "value trend-flat";
    return;
  }

  const totals = logs.map((l) => Number(l.total) || 0);
  const best = Math.max(...totals);
  const avg = Number((totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(2));

  runsEl.innerText = logs.length;
  bestEl.innerText = best;
  avgEl.innerText = avg;

  // Trend compares the two most recent runs (chronological order = array order)
  if (totals.length >= 2) {
    const last = totals[totals.length - 1];
    const prev = totals[totals.length - 2];
    const diff = last - prev;
    if (diff > 0) {
      trendEl.innerText = "▲ +" + diff;
      trendEl.className = "value trend-up";
    } else if (diff < 0) {
      trendEl.innerText = "▼ " + diff;
      trendEl.className = "value trend-down";
    } else {
      trendEl.innerText = "= 0";
      trendEl.className = "value trend-flat";
    }
  } else {
    trendEl.innerText = "first run";
    trendEl.className = "value trend-flat";
  }
}

// Non-blocking toast notification. type: 'success' | 'error' | 'info'
let toastTimer = null;
function showToast(message, type) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.className = "toast show " + (type || "success");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.className = "toast " + (type || "success");
  }, 2800);
}

// Local date as YYYY-MM-DD (avoids UTC off-by-one from toISOString()).
function todayISO(d = new Date()) {
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ====================================================================
//  TIMER
// ====================================================================
let remainingMs = 300000;
let deadline = 0;
let timerInterval = null;

function updateTimerDisplay() {
  const el = document.getElementById("timerDisplay");
  const timeLeft = Math.ceil(remainingMs / 1000);
  let minutes = Math.floor(timeLeft / 60);
  let seconds = timeLeft % 60;
  el.innerText =
    (minutes < 10 ? "0" : "") +
    minutes +
    ":" +
    (seconds < 10 ? "0" : "") +
    seconds;

  const clock = document.getElementById("liveClock");
  clock.textContent = el.innerText;
  clock.dataset.level = timeLeft <= 30 ? "urgent" : timeLeft <= 60 ? "warning" : "normal";
  document.querySelector(".btn-start").textContent =
    timerInterval === null && remainingMs > 0 && remainingMs < 300000 ? "Resume" : "Start";
  document.querySelector(".btn-start").disabled = timerInterval !== null || remainingMs === 0;
  document.querySelector(".btn-stop").disabled = timerInterval === null;

  // Color-warn as time runs out: yellow under 1:00, red (pulsing) under 0:30.
  el.classList.remove("warning", "danger");
  if (timeLeft <= 30 && timeLeft > 0) {
    el.classList.add("danger");
  } else if (timeLeft <= 60 && timeLeft > 0) {
    el.classList.add("warning");
  }
}

function tickTimer() {
  if (timerInterval === null) return;
  remainingMs = Math.max(0, deadline - performance.now());
  if (!remainingMs) {
    clearInterval(timerInterval);
    timerInterval = null;
    showToast("Time's up! 5-minute game over.", "info");
  }
  updateTimerDisplay();
}

function startTimer() {
  if (timerInterval !== null || !remainingMs) return;
  deadline = performance.now() + remainingMs;
  timerInterval = setInterval(tickTimer, 200);
  updateTimerDisplay();
}

function stopTimer() {
  tickTimer();
  clearInterval(timerInterval);
  timerInterval = null;
  updateTimerDisplay();
}

function resetTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  remainingMs = 300000;
  updateTimerDisplay();
}

document.addEventListener("visibilitychange", tickTimer);

// Recalculate total when the goal-reached box is toggled.
document.addEventListener("DOMContentLoaded", function () {
  document
    .getElementById("goalReachedCheck")
    .addEventListener("change", calculateScore);
});

// Warn before leaving if the current run has an unsaved score, so a coach
// doesn't lose a run to an accidental tab close or refresh.
window.addEventListener("beforeunload", function (e) {
  if (hasUnsavedRun()) {
    e.preventDefault();
    e.returnValue = "";
  }
});
