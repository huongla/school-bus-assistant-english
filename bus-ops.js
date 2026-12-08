(function () {
  "use strict";

  const STORAGE_KEY = "school_bus_assistant_state_v1";
  const { ROUTES, PRETRIP_ITEMS, POSTTRIP_ITEMS } = window.SCHOOL_BUS_DATA;

  let state = loadState();
  let lastFocusedEl = null;

  // ---------- Helpers ----------
  function createInitialState() {
    const firstRoute = ROUTES[0];
    return {
      routeId: firstRoute.id,
      period: "AM",
      activeTab: "route",
      voiceEnabled: false,
      sunlightMode: false,
      selectedSeat: null,
      trips: {}
    };
  }

  function getTripKey(routeId, period) {
    return `${routeId}::${period}`;
  }

  function ensureTripState(routeId, period) {
    const key = getTripKey(routeId, period);
    if (!state.trips[key]) {
      const route = ROUTES.find((r) => r.id === routeId) || ROUTES[0];
      const studentStatuses = {};
      route.students.forEach((s) => {
        studentStatuses[s.id] = "waiting";
      });
      state.trips[key] = {
        currentStopIndex: 0,
        completedStops: [],
        delayMinutes: 0,
        studentStatuses,
        pretripChecks: {},
        posttripChecks: {},
        certifiedAt: null,
        certifiedBy: route.assistant,
        undoStack: [],
        logs: [
          {
            id: `log-${Date.now()}`,
            time: formatClock(new Date()),
            type: "dispatch",
            stopName: "Depot",
            message: `${route.busNumber} (${period} run) initialized by ${route.assistant}.`
          }
        ]
      };
    }
    return state.trips[key];
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.routeId && parsed.trips) {
          return parsed;
        }
      }
    } catch (_) {
      // Ignore corrupt storage and fall back to fresh state
    }
    return createInitialState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Ignore quota errors
    }
  }

  function getActiveRoute() {
    return ROUTES.find((r) => r.id === state.routeId) || ROUTES[0];
  }

  function getActiveStops(route) {
    return state.period === "AM" ? route.stopsAM : route.stopsPM;
  }

  function getActiveTrip() {
    return ensureTripState(state.routeId, state.period);
  }

  function formatClock(date) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function addMinutesToTimeStr(hhmm, delay) {
    const [h, m] = hhmm.split(":").map(Number);
    const total = h * 60 + m + delay;
    const nh = Math.floor(total / 60) % 24;
    const nm = total % 60;
    const ampm = nh >= 12 ? "PM" : "AM";
    const displayH = nh % 12 === 0 ? 12 : nh % 12;
    return `${displayH}:${String(nm).padStart(2, "0")} ${ampm}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initials(name) {
    return name
      .split(" ")
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  }

  function announceSR(text) {
    const el = document.getElementById("sr-announcer");
    if (el) {
      el.textContent = "";
      window.setTimeout(() => {
        el.textContent = text;
      }, 30);
    }
  }

  function speakText(text) {
    if (!state.voiceEnabled || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch (_) {
      // Ignore speech synthesis errors on restricted platforms
    }
  }

  function addLog(type, stopName, message) {
    const trip = getActiveTrip();
    trip.logs.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: formatClock(new Date()),
      type,
      stopName,
      message
    });
    if (trip.logs.length > 60) {
      trip.logs.length = 60;
    }
  }

  // ---------- Attendance Mutations ----------
  function setStudentStatus(studentId, newStatus, sourceLabel) {
    const route = getActiveRoute();
    const trip = getActiveTrip();
    const student = route.students.find((s) => s.id === studentId);
    if (!student) return;

    const prevStatus = trip.studentStatuses[studentId] || "waiting";
    if (prevStatus === newStatus) return;

    trip.undoStack.push({ studentId, prevStatus });
    if (trip.undoStack.length > 25) trip.undoStack.shift();

    trip.studentStatuses[studentId] = newStatus;
    if (newStatus === "onboard") {
      trip.certifiedAt = null;
    }

    const stops = getActiveStops(route);
    const currentStop = stops[trip.currentStopIndex];
    const actionLabel =
      newStatus === "onboard"
        ? "boarded bus"
        : newStatus === "dropped"
        ? "safely dropped off"
        : newStatus === "absent"
        ? "marked absent / no-show"
        : "reset to waiting";

    addLog("attendance", sourceLabel || currentStop.name, `${student.name} ${actionLabel}.`);
    announceSR(`${student.name} ${actionLabel}`);
    saveState();
    renderAll();
  }

  function undoLastAction() {
    const route = getActiveRoute();
    const trip = getActiveTrip();
    const last = trip.undoStack.pop();
    if (!last) return;
    const student = route.students.find((s) => s.id === last.studentId);
    trip.studentStatuses[last.studentId] = last.prevStatus;
    if (student) {
      addLog("attendance", "Undo", `Reverted ${student.name} to ${last.prevStatus}.`);
      announceSR(`Reverted ${student.name} to ${last.prevStatus}`);
    }
    saveState();
    renderAll();
  }

  function getStudentsForCurrentStop() {
    const route = getActiveRoute();
    const stops = getActiveStops(route);
    const currentStop = stops[getActiveTrip().currentStopIndex];
    if (!currentStop) return [];

    if (currentStop.isSchool) {
      // At school: AM shows everyone onboard (or waiting/dropped) for unloading; PM shows all students for loading
      return route.students;
    }
    return route.students.filter((s) => s.stopId === currentStop.id);
  }

  function markAllAtStop() {
    const route = getActiveRoute();
    const trip = getActiveTrip();
    const stops = getActiveStops(route);
    const currentStop = stops[trip.currentStopIndex];
    const students = getStudentsForCurrentStop();

    let count = 0;
    students.forEach((s) => {
      const curr = trip.studentStatuses[s.id];
      if (state.period === "AM") {
        if (currentStop.isSchool && curr === "onboard") {
          trip.undoStack.push({ studentId: s.id, prevStatus: curr });
          trip.studentStatuses[s.id] = "dropped";
          count++;
        } else if (!currentStop.isSchool && curr === "waiting") {
          trip.undoStack.push({ studentId: s.id, prevStatus: curr });
          trip.studentStatuses[s.id] = "onboard";
          count++;
        }
      } else {
        // PM
        if (currentStop.isSchool && curr === "waiting") {
          trip.undoStack.push({ studentId: s.id, prevStatus: curr });
          trip.studentStatuses[s.id] = "onboard";
          count++;
        } else if (!currentStop.isSchool && curr === "onboard") {
          trip.undoStack.push({ studentId: s.id, prevStatus: curr });
          trip.studentStatuses[s.id] = "dropped";
          count++;
        }
      }
    });

    if (count > 0) {
      const verb =
        (state.period === "AM" && !currentStop.isSchool) || (state.period === "PM" && currentStop.isSchool)
          ? "boarded"
          : "dropped off";
      addLog("attendance", currentStop.name, `Bulk update: ${count} student(s) marked ${verb}.`);
      announceSR(`${count} students marked ${verb} at ${currentStop.name}`);
      saveState();
      renderAll();
    }
  }

  function selectStop(index) {
    const route = getActiveRoute();
    const stops = getActiveStops(route);
    const trip = getActiveTrip();
    if (index < 0 || index >= stops.length) return;

    const prevStop = stops[trip.currentStopIndex];
    if (index > trip.currentStopIndex && prevStop && !trip.completedStops.includes(prevStop.id)) {
      trip.completedStops.push(prevStop.id);
    }

    trip.currentStopIndex = index;
    const nextStop = stops[index];
    announceStop(nextStop);
    saveState();
    renderAll();
  }

  function advanceStop() {
    const route = getActiveRoute();
    const stops = getActiveStops(route);
    const trip = getActiveTrip();
    const currStop = stops[trip.currentStopIndex];
    if (currStop && !trip.completedStops.includes(currStop.id)) {
      trip.completedStops.push(currStop.id);
    }
    if (trip.currentStopIndex < stops.length - 1) {
      trip.currentStopIndex += 1;
      const nextStop = stops[trip.currentStopIndex];
      addLog("dispatch", nextStop.name, `Arrived at ${nextStop.name}.`);
      announceStop(nextStop);
    } else {
      addLog("dispatch", currStop.name, `Completed final stop (${currStop.name}). Ready for Sleeping Child Check.`);
      speakText("Final stop complete. Please perform the post-trip sleeping child check.");
      announceSR("Final stop reached. Complete the post-trip sleeping child check.");
    }
    saveState();
    renderAll();
  }

  function announceStop(stop) {
    const route = getActiveRoute();
    const count = stop.isSchool
      ? route.students.length
      : route.students.filter((s) => s.stopId === stop.id).length;
    const msg = `Stop: ${stop.name}. ${count} student${count === 1 ? "" : "s"} scheduled.`;
    speakText(msg);
  }

  // ---------- Renderers ----------
  function renderHeader() {
    const routeSelect = document.getElementById("route-select");
    if (routeSelect.options.length !== ROUTES.length) {
      routeSelect.innerHTML = ROUTES.map(
        (r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`
      ).join("");
    }
    routeSelect.value = state.routeId;

    const route = getActiveRoute();
    document.getElementById("header-trip-meta").textContent = `${route.busNumber} • Driver: ${route.driver} • Assistant: ${route.assistant}`;

    document.getElementById("btn-period-am").classList.toggle("active", state.period === "AM");
    document.getElementById("btn-period-pm").classList.toggle("active", state.period === "PM");

    const voiceBtn = document.getElementById("btn-voice-toggle");
    voiceBtn.setAttribute("aria-pressed", String(state.voiceEnabled));
    voiceBtn.querySelector(".btn-label").textContent = state.voiceEnabled ? "Voice: On" : "Voice: Off";

    const contrastBtn = document.getElementById("btn-contrast-toggle");
    contrastBtn.setAttribute("aria-pressed", String(state.sunlightMode));
    document.body.classList.toggle("sunlight-mode", state.sunlightMode);
  }

  function renderKPIs() {
    const route = getActiveRoute();
    const trip = getActiveTrip();
    const total = route.students.length;
    let onboard = 0;
    let waiting = 0;
    let absent = 0;
    let dropped = 0;

    route.students.forEach((s) => {
      const st = trip.studentStatuses[s.id] || "waiting";
      if (st === "onboard") onboard++;
      else if (st === "waiting") waiting++;
      else if (st === "absent") absent++;
      else if (st === "dropped") dropped++;
    });

    const tripStatusEl = document.getElementById("kpi-trip-status");
    if (trip.certifiedAt) {
      tripStatusEl.textContent = "Certified ✓";
      tripStatusEl.className = "kpi-value ok";
    } else if (trip.completedStops.length >= getActiveStops(route).length) {
      tripStatusEl.textContent = "Awaiting Check";
      tripStatusEl.className = "kpi-value warn";
    } else {
      tripStatusEl.textContent = "In Progress";
      tripStatusEl.className = "kpi-value";
    }

    document.getElementById("kpi-onboard").textContent = `${onboard} / ${total}`;
    document.getElementById("kpi-waiting").textContent = state.period === "AM" ? `${waiting} waiting` : `${waiting + onboard} left`;
    document.getElementById("kpi-absent").textContent = `${absent} (${dropped} off)`;

    const schedEl = document.getElementById("kpi-schedule");
    if (trip.delayMinutes > 0) {
      schedEl.textContent = `+${trip.delayMinutes}m Delay`;
      schedEl.className = "kpi-value warn";
    } else {
      schedEl.textContent = "On Time";
      schedEl.className = "kpi-value ok";
    }

    const safetyEl = document.getElementById("kpi-safety");
    if (trip.certifiedAt) {
      safetyEl.textContent = "Cleared ✓";
      safetyEl.className = "kpi-value ok";
    } else {
      const postDone = POSTTRIP_ITEMS.filter((i) => trip.posttripChecks[i.id]).length;
      safetyEl.textContent = `${postDone}/${POSTTRIP_ITEMS.length} Walk`;
      safetyEl.className = "kpi-value";
    }
  }

  function renderTabs() {
    const tabBtns = document.querySelectorAll(".tab-btn");
    const panels = document.querySelectorAll(".tab-panel");
    tabBtns.forEach((btn) => {
      const active = btn.dataset.tab === state.activeTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    panels.forEach((panel) => {
      const active = panel.id === `panel-${state.activeTab}`;
      panel.classList.toggle("active", active);
      panel.hidden = !active;
    });
  }

  function renderActiveStop() {
    const route = getActiveRoute();
    const stops = getActiveStops(route);
    const trip = getActiveTrip();
    const stop = stops[trip.currentStopIndex];

    document.getElementById("active-stop-seq").textContent = `Stop ${trip.currentStopIndex + 1} of ${stops.length} • ${state.period} Run`;
    document.getElementById("active-stop-heading").textContent = stop.name;

    const schedStr = addMinutesToTimeStr(stop.time, 0);
    const etaStr = addMinutesToTimeStr(stop.time, trip.delayMinutes);
    document.getElementById("active-stop-meta").textContent =
      trip.delayMinutes > 0
        ? `Scheduled ${schedStr} • Live ETA ${etaStr} (+${trip.delayMinutes}m)`
        : `Scheduled ${schedStr} • On Time`;

    document.getElementById("btn-prev-stop").disabled = trip.currentStopIndex === 0;
    const nextBtn = document.getElementById("btn-next-stop");
    nextBtn.textContent =
      trip.currentStopIndex === stops.length - 1 ? "Finish Route Stops ✓" : "Arrive / Next Stop →";

    document.getElementById("btn-undo-action").disabled = trip.undoStack.length === 0;

    const bulkBtn = document.getElementById("btn-board-all-stop");
    if ((state.period === "AM" && !stop.isSchool) || (state.period === "PM" && stop.isSchool)) {
      bulkBtn.textContent = "✓ Board All Waiting at Stop";
    } else {
      bulkBtn.textContent = "✓ Drop Off All On-Bus Here";
    }

    const students = getStudentsForCurrentStop();
    const listEl = document.getElementById("active-stop-students");

    if (students.length === 0) {
      listEl.innerHTML = `<p class="muted-text">No students assigned to this stop.</p>`;
    } else {
      listEl.innerHTML = students
        .map((s) => renderStudentCard(s, stop))
        .join("");
    }

    // Special alert banner if any student at this stop has medical or guardian note
    const alerts = students.filter((s) => s.medicalNote || (state.period === "PM" && s.guardianRequired));
    const banner = document.getElementById("stop-special-banner");
    const bannerText = document.getElementById("stop-special-text");
    if (alerts.length > 0) {
      const notes = alerts.map((s) => {
        const parts = [];
        if (s.medicalNote) parts.push(`Medical: ${s.medicalNote}`);
        if (state.period === "PM" && s.guardianRequired) parts.push("Guardian handoff required");
        return `<strong>${escapeHtml(s.name)}</strong> (${parts.map(escapeHtml).join(" • ")})`;
      });
      bannerText.innerHTML = `Stop Safety Reminders: ${notes.join(" | ")}`;
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }

    document.getElementById("delay-select").value = String(trip.delayMinutes);
  }

  function renderStudentCard(s, currentStop) {
    const trip = getActiveTrip();
    const st = trip.studentStatuses[s.id] || "waiting";

    const tags = [];
    if (s.medicalNote) {
      tags.push(`<span class="tag tag-medical">⚕ ${escapeHtml(s.medicalNote)}</span>`);
    }
    if (s.guardianRequired) {
      tags.push(`<span class="tag tag-guardian">👤 Guardian Handoff</span>`);
    }
    tags.push(`<span class="tag tag-info">Seat ${escapeHtml(s.seat)}</span>`);

    const primaryActionBtn =
      (state.period === "AM" && !currentStop.isSchool) || (state.period === "PM" && currentStop.isSchool)
        ? `<button type="button" class="btn btn-sm ${st === "onboard" ? "btn-secondary" : "btn-success"}" data-action="set-status" data-student="${escapeHtml(s.id)}" data-status="${st === "onboard" ? "waiting" : "onboard"}">
            ${st === "onboard" ? "Undo Board" : "Board Bus"}
          </button>`
        : `<button type="button" class="btn btn-sm ${st === "dropped" ? "btn-secondary" : "btn-primary"}" data-action="set-status" data-student="${escapeHtml(s.id)}" data-status="${st === "dropped" ? "onboard" : "dropped"}">
            ${st === "dropped" ? "Undo Drop" : "Drop Off"}
          </button>`;

    const absentBtn = `<button type="button" class="btn btn-sm ${st === "absent" ? "btn-secondary" : "btn-danger"}" data-action="set-status" data-student="${escapeHtml(s.id)}" data-status="${st === "absent" ? "waiting" : "absent"}">
      ${st === "absent" ? "Clear Absent" : "Absent"}
    </button>`;

    return `
      <div class="student-card status-${escapeHtml(st)}">
        <div class="student-identity">
          <div class="avatar-circle" aria-hidden="true">${escapeHtml(initials(s.name))}</div>
          <div>
            <button type="button" class="student-name-btn" data-action="inspect-student" data-student="${escapeHtml(s.id)}">
              ${escapeHtml(s.name)}
            </button>
            <div class="student-sub">Grade ${escapeHtml(s.grade)} • Stop: ${escapeHtml(getStopName(s.stopId))}</div>
            <div class="tag-row">${tags.join("")}</div>
          </div>
        </div>
        <div class="student-actions">
          <span class="status-badge ${escapeHtml(st)}">${escapeHtml(formatStatusLabel(st))}</span>
          ${primaryActionBtn}
          ${absentBtn}
        </div>
      </div>
    `;
  }

  function formatStatusLabel(st) {
    if (st === "onboard") return "On Bus";
    if (st === "dropped") return "Dropped Off";
    if (st === "absent") return "Absent";
    return "Waiting";
  }

  function getStopName(stopId) {
    const route = getActiveRoute();
    const found = route.stopsAM.find((st) => st.id === stopId);
    return found ? found.name : stopId;
  }

  function renderMapAndTimeline() {
    const route = getActiveRoute();
    const stops = getActiveStops(route);
    const trip = getActiveTrip();
    const svg = document.getElementById("route-map-svg");

    const points = stops.map((s) => `${s.x},${s.y}`).join(" ");
    const currStop = stops[trip.currentStopIndex];

    const gridLines = [60, 130, 200]
      .map((y) => `<line x1="0" y1="${y}" x2="420" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>`)
      .join("");

    const nodes = stops
      .map((s, idx) => {
        const isCurrent = idx === trip.currentStopIndex;
        const isDone = trip.completedStops.includes(s.id);
        const fill = isCurrent ? "#f59e0b" : isDone ? "#16a34a" : "#ffffff";
        const stroke = isCurrent ? "#0f172a" : isDone ? "#14532d" : "#475569";
        const labelY = s.y < 90 ? s.y + 24 : s.y - 16;

        return `
          <g class="stop-node" data-stop-index="${idx}" tabindex="0" role="button" aria-label="Jump to stop ${idx + 1}: ${escapeHtml(s.name)}">
            <circle cx="${s.x}" cy="${s.y}" r="${isCurrent ? 13 : 9}" fill="${fill}" stroke="${stroke}" stroke-width="3"/>
            <text x="${s.x}" y="${s.y + 4}" text-anchor="middle" font-size="10" font-weight="800" fill="${isDone || isCurrent ? "#0f172a" : "#0f172a"}">${idx + 1}</text>
            <rect x="${Math.max(4, Math.min(286, s.x - 65))}" y="${labelY - 12}" width="130" height="18" rx="4" fill="rgba(255,255,255,0.9)" stroke="#cbd5e1" stroke-width="0.8"/>
            <text x="${Math.max(69, Math.min(351, s.x))}" y="${labelY}" text-anchor="middle" font-size="10" font-weight="700" fill="#0f172a">${escapeHtml(s.name.slice(0, 22))}</text>
          </g>
        `;
      })
      .join("");

    // Bus badge positioned above current stop
    const busMarker = `
      <g transform="translate(${currStop.x - 16}, ${currStop.y - 34})" aria-hidden="true">
        <rect x="0" y="0" width="32" height="18" rx="4" fill="#0f172a" stroke="#fbbf24" stroke-width="2"/>
        <text x="16" y="12.5" text-anchor="middle" font-size="9" font-weight="800" fill="#fbbf24">BUS</text>
      </g>
    `;

    svg.innerHTML = `
      <rect width="420" height="260" fill="#f8fafc"/>
      ${gridLines}
      <polyline points="${points}" fill="none" stroke="#94a3b8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="${points}" fill="none" stroke="#0f172a" stroke-width="2.5" stroke-dasharray="6 4" stroke-linecap="round"/>
      ${nodes}
      ${busMarker}
    `;

    // Timeline list
    document.getElementById("timeline-progress-pill").textContent = `${trip.completedStops.length} / ${stops.length} done`;
    const timeline = document.getElementById("stop-timeline");
    timeline.innerHTML = stops
      .map((s, idx) => {
        const isCurrent = idx === trip.currentStopIndex;
        const isDone = trip.completedStops.includes(s.id);
        const stuCount = s.isSchool
          ? route.students.length
          : route.students.filter((st) => st.stopId === s.id).length;

        return `
          <li>
            <button type="button" class="timeline-item-btn ${isCurrent ? "current" : ""} ${isDone ? "completed" : ""}" data-stop-index="${idx}">
              <span>
                <span class="timeline-stop-name">${idx + 1}. ${escapeHtml(s.name)}</span>
                <span class="timeline-stop-time">ETA ${escapeHtml(addMinutesToTimeStr(s.time, trip.delayMinutes))} • ${stuCount} student${stuCount === 1 ? "" : "s"}</span>
              </span>
              <span aria-hidden="true">${isCurrent ? "🚌" : isDone ? "✓" : "→"}</span>
            </button>
          </li>
        `;
      })
      .join("");
  }

  function renderRoster() {
    const route = getActiveRoute();
    const trip = getActiveTrip();
    const query = document.getElementById("roster-search").value.trim().toLowerCase();
    const filter = document.getElementById("roster-status-filter").value;

    const filtered = route.students.filter((s) => {
      const st = trip.studentStatuses[s.id] || "waiting";
      if (filter !== "all" && st !== filter) return false;
      if (!query) return true;
      const haystack = `${s.name} ${s.grade} ${getStopName(s.stopId)} ${s.medicalNote} ${s.notes}`.toLowerCase();
      return haystack.includes(query);
    });

    const tbody = document.getElementById("roster-tbody");
    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="muted-text">No students match your current filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((s) => {
        const st = trip.studentStatuses[s.id] || "waiting";
        return `
          <tr>
            <td>
              <button type="button" class="student-name-btn" data-action="inspect-student" data-student="${escapeHtml(s.id)}">
                ${escapeHtml(s.name)}
              </button>
              <div class="student-sub">Grade ${escapeHtml(s.grade)}</div>
            </td>
            <td>${escapeHtml(getStopName(s.stopId))}</td>
            <td><strong>${escapeHtml(s.seat)}</strong></td>
            <td>
              ${s.medicalNote ? `<span class="tag tag-medical">⚕ ${escapeHtml(s.medicalNote)}</span> ` : ""}
              ${s.guardianRequired ? `<span class="tag tag-guardian">👤 Guardian</span>` : ""}
              ${!s.medicalNote && !s.guardianRequired ? `<span class="muted-text">None</span>` : ""}
            </td>
            <td><span class="status-badge ${escapeHtml(st)}">${escapeHtml(formatStatusLabel(st))}</span></td>
            <td>
              <div class="student-actions">
                <button type="button" class="btn btn-sm btn-success" data-action="set-status" data-student="${escapeHtml(s.id)}" data-status="onboard">On Bus</button>
                <button type="button" class="btn btn-sm btn-primary" data-action="set-status" data-student="${escapeHtml(s.id)}" data-status="dropped">Dropped</button>
                <button type="button" class="btn btn-sm btn-danger" data-action="set-status" data-student="${escapeHtml(s.id)}" data-status="absent">Absent</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderSeating() {
    const route = getActiveRoute();
    const trip = getActiveTrip();
    const cabin = document.getElementById("bus-cabin-grid");

    const rows = [1, 2, 3, 4, 5];

    const seatMap = {};
    route.students.forEach((s) => {
      seatMap[s.seat] = s;
    });

    const rowHtml = rows
      .map((r) => {
        const makeSeat = (col) => {
          const code = `${r}${col}`;
          const stu = seatMap[code];
          let cls = "seat-btn";
          let label = "Open";
          if (stu) {
            const st = trip.studentStatuses[stu.id] || "waiting";
            if (st === "onboard") cls += " occupied";
            else if (stu.prioritySeat) cls += " priority";
            else cls += " assigned";
            label = stu.name.split(" ")[0];
          }
          if (state.selectedSeat === code) cls += " selected";

          return `
            <button type="button" class="${cls}" data-seat="${code}" aria-label="Seat ${code}${stu ? `, assigned to ${escapeHtml(stu.name)}` : ", open"}">
              <span class="seat-code">${code}</span>
              <span class="seat-student-short">${escapeHtml(label)}</span>
            </button>
          `;
        };

        return `
          <div class="seat-row">
            ${makeSeat("A")}
            ${makeSeat("B")}
            <div class="aisle-marker" aria-hidden="true">R${r}</div>
            ${makeSeat("C")}
            ${makeSeat("D")}
          </div>
        `;
      })
      .join("");

    cabin.innerHTML = `
      <div class="cabin-front-banner">Front • Driver &amp; Assistant Door</div>
      ${rowHtml}
    `;

    // Seat inspector
    const inspector = document.getElementById("seat-inspector-body");
    if (!state.selectedSeat) {
      inspector.innerHTML = `<p class="muted-text">Tap any seat in the bus cabin diagram to view student assignment, medical alerts, or check-in controls.</p>`;
      return;
    }

    const stu = seatMap[state.selectedSeat];
    if (!stu) {
      inspector.innerHTML = `
        <h3>Seat ${escapeHtml(state.selectedSeat)}</h3>
        <p class="muted-text">This seat is currently unassigned and open for temporary seating.</p>
      `;
      return;
    }

    const st = trip.studentStatuses[stu.id] || "waiting";
    inspector.innerHTML = `
      <h3>Seat ${escapeHtml(state.selectedSeat)} — ${escapeHtml(stu.name)}</h3>
      <p><strong>Grade:</strong> ${escapeHtml(stu.grade)}<br/>
      <strong>Stop:</strong> ${escapeHtml(getStopName(stu.stopId))}<br/>
      <strong>Status:</strong> <span class="status-badge ${escapeHtml(st)}">${escapeHtml(formatStatusLabel(st))}</span></p>
      ${stu.medicalNote ? `<div class="tag tag-medical">⚕ ${escapeHtml(stu.medicalNote)}</div>` : ""}
      ${stu.notes ? `<p><strong>Notes:</strong> ${escapeHtml(stu.notes)}</p>` : ""}
      <p><strong>Authorized Pickup:</strong><br/>${stu.authorizedPickups.map(escapeHtml).join("<br/>")}</p>
      <div class="student-actions">
        <button type="button" class="btn btn-sm btn-success" data-action="set-status" data-student="${escapeHtml(stu.id)}" data-status="onboard">Board</button>
        <button type="button" class="btn btn-sm btn-primary" data-action="set-status" data-student="${escapeHtml(stu.id)}" data-status="dropped">Drop Off</button>
        <button type="button" class="btn btn-sm btn-danger" data-action="set-status" data-student="${escapeHtml(stu.id)}" data-status="absent">Absent</button>
      </div>
    `;
  }

  function renderSafety() {
    const route = getActiveRoute();
    const trip = getActiveTrip();

    const preDone = PRETRIP_ITEMS.filter((i) => trip.pretripChecks[i.id]).length;
    document.getElementById("pretrip-progress-pill").textContent = `${preDone} / ${PRETRIP_ITEMS.length} checked`;
    document.getElementById("pretrip-list").innerHTML = PRETRIP_ITEMS.map(
      (item) => `
      <li class="checklist-item">
        <label class="checklist-label">
          <input type="checkbox" data-check-group="pre" data-check-id="${escapeHtml(item.id)}" ${trip.pretripChecks[item.id] ? "checked" : ""}/>
          <span>${escapeHtml(item.label)}</span>
        </label>
      </li>
    `
    ).join("");

    const onboardStudents = route.students.filter((s) => (trip.studentStatuses[s.id] || "waiting") === "onboard");
    const guardBox = document.getElementById("child-check-guard");
    if (onboardStudents.length > 0) {
      guardBox.className = "guard-box warn";
      guardBox.textContent = `⚠️ ${onboardStudents.length} student(s) still marked On Bus (${onboardStudents.map((s) => s.name).join(", ")}). Unload all students before certifying the Sleeping Child Check.`;
    } else {
      guardBox.className = "guard-box clear";
      guardBox.textContent = "✓ Manifest shows 0 students remaining on bus. Proceed with physical rear-to-front walk-through.";
    }

    const postDone = POSTTRIP_ITEMS.filter((i) => trip.posttripChecks[i.id]).length;
    document.getElementById("posttrip-status-pill").textContent = trip.certifiedAt
      ? "Certified ✓"
      : `${postDone} / ${POSTTRIP_ITEMS.length} checked`;

    document.getElementById("posttrip-list").innerHTML = POSTTRIP_ITEMS.map(
      (item) => `
      <li class="checklist-item">
        <label class="checklist-label">
          <input type="checkbox" data-check-group="post" data-check-id="${escapeHtml(item.id)}" ${trip.posttripChecks[item.id] ? "checked" : ""}/>
          <span>${escapeHtml(item.label)}</span>
        </label>
      </li>
    `
    ).join("");

    document.getElementById("assistant-signature").value = trip.certifiedBy || route.assistant;
    const feedback = document.getElementById("certify-feedback");
    feedback.textContent = trip.certifiedAt
      ? `Run certified by ${trip.certifiedBy} at ${trip.certifiedAt}.`
      : "";
  }

  function renderComms() {
    const route = getActiveRoute();
    const stops = getActiveStops(route);
    const trip = getActiveTrip();

    const stopSelect = document.getElementById("incident-stop");
    stopSelect.innerHTML = stops
      .map((s) => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`)
      .join("");
    if (stops[trip.currentStopIndex]) {
      stopSelect.value = stops[trip.currentStopIndex].name;
    }

    document.getElementById("log-count-pill").textContent = `${trip.logs.length} entr${trip.logs.length === 1 ? "y" : "ies"}`;
    document.getElementById("activity-log").innerHTML = trip.logs
      .map(
        (entry) => `
        <li class="log-entry">
          <div class="log-meta">
            <span>${escapeHtml(entry.type.toUpperCase())} • ${escapeHtml(entry.stopName)}</span>
            <span>${escapeHtml(entry.time)}</span>
          </div>
          <div>${escapeHtml(entry.message)}</div>
        </li>
      `
      )
      .join("");
  }

  function renderAll() {
    renderHeader();
    renderKPIs();
    renderTabs();
    renderActiveStop();
    renderMapAndTimeline();
    renderRoster();
    renderSeating();
    renderSafety();
    renderComms();
  }

  // ---------- Modal ----------
  function openStudentModal(studentId) {
    const route = getActiveRoute();
    const trip = getActiveTrip();
    const student = route.students.find((s) => s.id === studentId);
    if (!student) return;

    lastFocusedEl = document.activeElement;
    const st = trip.studentStatuses[student.id] || "waiting";

    document.getElementById("modal-student-name").textContent = `${student.name} (Grade ${student.grade})`;
    document.getElementById("modal-body").innerHTML = `
      <div class="detail-grid">
        <div class="detail-box">
          <strong>Current Status</strong>
          <span class="status-badge ${escapeHtml(st)}">${escapeHtml(formatStatusLabel(st))}</span>
        </div>
        <div class="detail-box">
          <strong>Assigned Seat &amp; Stop</strong>
          Seat ${escapeHtml(student.seat)} • ${escapeHtml(getStopName(student.stopId))}
        </div>
      </div>
      <div class="detail-box">
        <strong>Medical / Allergy Alert</strong>
        ${student.medicalNote ? `<span class="tag tag-medical">⚕ ${escapeHtml(student.medicalNote)}</span>` : "No medical alerts on file."}
      </div>
      <div class="detail-box">
        <strong>Authorized Guardians &amp; Contacts</strong>
        ${student.authorizedPickups.map(escapeHtml).join("<br/>")}
      </div>
      <div class="detail-box">
        <strong>Driver / Assistant Notes</strong>
        ${student.notes ? escapeHtml(student.notes) : "No special notes."}
      </div>
    `;

    document.getElementById("modal-footer").innerHTML = `
      <button type="button" class="btn btn-success" data-modal-status="onboard" data-student="${escapeHtml(student.id)}">Mark On Bus</button>
      <button type="button" class="btn btn-primary" data-modal-status="dropped" data-student="${escapeHtml(student.id)}">Mark Dropped Off</button>
      <button type="button" class="btn btn-danger" data-modal-status="absent" data-student="${escapeHtml(student.id)}">Mark Absent</button>
    `;

    const modal = document.getElementById("student-modal");
    modal.hidden = false;
    document.getElementById("btn-close-modal").focus();
  }

  function closeStudentModal() {
    const modal = document.getElementById("student-modal");
    modal.hidden = true;
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") {
      lastFocusedEl.focus();
    }
  }

  // ---------- CSV Export ----------
  function exportManifestCSV() {
    const route = getActiveRoute();
    const trip = getActiveTrip();
    const rows = [["Route", "Period", "Student", "Grade", "Stop", "Seat", "Status", "Medical Note"]];
    route.students.forEach((s) => {
      rows.push([
        route.name,
        state.period,
        s.name,
        s.grade,
        getStopName(s.stopId),
        s.seat,
        formatStatusLabel(trip.studentStatuses[s.id] || "waiting"),
        s.medicalNote || ""
      ]);
    });
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${route.id}-${state.period.toLowerCase()}-manifest.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    addLog("dispatch", "Report", `Exported CSV manifest for ${route.name} (${state.period}).`);
    saveState();
    renderComms();
  }

  // ---------- Event Wiring ----------
  function bindEvents() {
    document.getElementById("route-select").addEventListener("change", (e) => {
      state.routeId = e.target.value;
      state.selectedSeat = null;
      saveState();
      renderAll();
    });

    document.getElementById("btn-period-am").addEventListener("click", () => {
      state.period = "AM";
      saveState();
      renderAll();
    });

    document.getElementById("btn-period-pm").addEventListener("click", () => {
      state.period = "PM";
      saveState();
      renderAll();
    });

    document.getElementById("btn-voice-toggle").addEventListener("click", () => {
      state.voiceEnabled = !state.voiceEnabled;
      saveState();
      renderHeader();
      if (state.voiceEnabled) speakText("Voice stop announcements enabled.");
    });

    document.getElementById("btn-contrast-toggle").addEventListener("click", () => {
      state.sunlightMode = !state.sunlightMode;
      saveState();
      renderHeader();
    });

    document.getElementById("btn-reset-demo").addEventListener("click", () => {
      state = createInitialState();
      saveState();
      renderAll();
      announceSR("Demo trip state reset.");
    });

    // Tab navigation + keyboard Left/Right support
    const tabBtns = Array.from(document.querySelectorAll(".tab-btn"));
    tabBtns.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        saveState();
        renderTabs();
      });
      btn.addEventListener("keydown", (e) => {
        if (e.key === "ArrowRight") {
          const next = tabBtns[(idx + 1) % tabBtns.length];
          next.click();
          next.focus();
        } else if (e.key === "ArrowLeft") {
          const prev = tabBtns[(idx - 1 + tabBtns.length) % tabBtns.length];
          prev.click();
          prev.focus();
        }
      });
    });

    document.getElementById("btn-prev-stop").addEventListener("click", () => {
      const trip = getActiveTrip();
      selectStop(trip.currentStopIndex - 1);
    });

    document.getElementById("btn-next-stop").addEventListener("click", advanceStop);
    document.getElementById("btn-board-all-stop").addEventListener("click", markAllAtStop);
    document.getElementById("btn-undo-action").addEventListener("click", undoLastAction);

    document.getElementById("btn-announce-stop").addEventListener("click", () => {
      const route = getActiveRoute();
      const stops = getActiveStops(route);
      const stop = stops[getActiveTrip().currentStopIndex];
      const msg = `Attention passengers: Next stop is ${stop.name}.`;
      addLog("announcement", stop.name, msg);
      if ("speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(new SpeechSynthesisUtterance(msg));
        } catch (_) {}
      }
      announceSR(msg);
      saveState();
      renderComms();
    });

    document.getElementById("delay-select").addEventListener("change", (e) => {
      const trip = getActiveTrip();
      trip.delayMinutes = Number(e.target.value) || 0;
      addLog(
        "delay",
        "Route Schedule",
        trip.delayMinutes > 0
          ? `Schedule delay updated to +${trip.delayMinutes} minutes.`
          : "Bus back on scheduled time."
      );
      saveState();
      renderAll();
    });

    // Delegate clicks on SVG map & timeline stops
    document.getElementById("route-map-svg").addEventListener("click", (e) => {
      const node = e.target.closest("[data-stop-index]");
      if (node) selectStop(Number(node.dataset.stopIndex));
    });

    document.getElementById("route-map-svg").addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        const node = e.target.closest("[data-stop-index]");
        if (node) {
          e.preventDefault();
          selectStop(Number(node.dataset.stopIndex));
        }
      }
    });

    document.getElementById("stop-timeline").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-stop-index]");
      if (btn) selectStop(Number(btn.dataset.stopIndex));
    });

    // Delegate attendance & inspect clicks across panels
    document.getElementById("main-content").addEventListener("click", (e) => {
      const actionBtn = e.target.closest("[data-action]");
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        const studentId = actionBtn.dataset.student;
        if (action === "set-status") {
          setStudentStatus(studentId, actionBtn.dataset.status);
        } else if (action === "inspect-student") {
          openStudentModal(studentId);
        }
        return;
      }

      const seatBtn = e.target.closest("[data-seat]");
      if (seatBtn) {
        state.selectedSeat = seatBtn.dataset.seat;
        saveState();
        renderSeating();
      }
    });

    // Roster search & filter
    document.getElementById("roster-search").addEventListener("input", renderRoster);
    document.getElementById("roster-status-filter").addEventListener("change", renderRoster);
    document.getElementById("btn-export-csv").addEventListener("click", exportManifestCSV);

    // Safety checklists
    document.getElementById("panel-safety").addEventListener("change", (e) => {
      const cb = e.target.closest("input[type='checkbox'][data-check-group]");
      if (!cb) return;
      const trip = getActiveTrip();
      if (cb.dataset.checkGroup === "pre") {
        trip.pretripChecks[cb.dataset.checkId] = cb.checked;
      } else {
        trip.posttripChecks[cb.dataset.checkId] = cb.checked;
        if (!cb.checked) trip.certifiedAt = null;
      }
      saveState();
      renderKPIs();
      renderSafety();
    });

    document.getElementById("btn-complete-trip").addEventListener("click", () => {
      const route = getActiveRoute();
      const trip = getActiveTrip();
      const onboardCount = route.students.filter((s) => (trip.studentStatuses[s.id] || "waiting") === "onboard").length;
      const allPostDone = POSTTRIP_ITEMS.every((i) => trip.posttripChecks[i.id]);
      const sig = document.getElementById("assistant-signature").value.trim();
      const feedback = document.getElementById("certify-feedback");

      if (onboardCount > 0) {
        feedback.style.color = "var(--danger)";
        feedback.textContent = `Cannot certify: ${onboardCount} student(s) still marked On Bus.`;
        return;
      }
      if (!allPostDone) {
        feedback.style.color = "var(--danger)";
        feedback.textContent = "Please check off all 4 Sleeping Child Check steps first.";
        return;
      }
      if (!sig) {
        feedback.style.color = "var(--danger)";
        feedback.textContent = "Please enter your assistant name to sign off.";
        return;
      }

      trip.certifiedBy = sig;
      trip.certifiedAt = formatClock(new Date());
      addLog("safety", "Child Check", `Post-trip Sleeping Child Check certified by ${sig}. Bus cleared (0 onboard).`);
      feedback.style.color = "var(--success)";
      saveState();
      renderKPIs();
      renderSafety();
      renderComms();
    });

    // Comms & incident form
    document.querySelectorAll(".chip-btn[data-template]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const msgEl = document.getElementById("incident-message");
        msgEl.value = chip.dataset.template;
        msgEl.focus();
      });
    });

    document.getElementById("incident-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const type = document.getElementById("incident-type").value;
      const stopName = document.getElementById("incident-stop").value;
      const msgEl = document.getElementById("incident-message");
      const message = msgEl.value.trim();
      if (!message) return;

      addLog(type, stopName, message);
      msgEl.value = "";
      announceSR("Dispatch update logged.");
      saveState();
      renderComms();
    });

    // Modal controls
    document.getElementById("btn-close-modal").addEventListener("click", closeStudentModal);
    document.getElementById("student-modal").addEventListener("click", (e) => {
      if (e.target.id === "student-modal") closeStudentModal();
    });
    document.getElementById("modal-footer").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-modal-status]");
      if (!btn) return;
      setStudentStatus(btn.dataset.student, btn.dataset.modalStatus, "Modal");
      closeStudentModal();
    });
    document.addEventListener("keydown", (e) => {
      const modal = document.getElementById("student-modal");
      if (modal.hidden) return;
      if (e.key === "Escape") {
        closeStudentModal();
        return;
      }
      if (e.key === "Tab") {
        const focusables = modal.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])");
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  // ---------- Init ----------
  ensureTripState(state.routeId, state.period);
  bindEvents();
  renderAll();
})();
