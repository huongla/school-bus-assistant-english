(function () {
  "use strict";

  const USERS_KEY = "ecourse_bus_users_v1";
  const ACTIVE_USER_KEY = "ecourse_bus_active_user_v1";

  let curriculumIndex = null;
  let levelsData = {};
  let addonsData = null;

  let currentView = "dashboard";
  let activeLevel = 1;
  let activeUnitNumber = 1;
  let activeUnitTab = "dialogue";
  let activeCourseFilter = "all";
  let activeTestLevel = 1;
  let translateDirection = "vi-en";
  let cachedBilingualBank = null;
  let authProvider = "google";
  let audioSpeed = 1.0;
  let assistantVoiceProfile = "female-35";
  let parentVoiceProfile = "male-35";
  let isPlayingDialogue = false;
  let dialogueStopFlag = false;
  let activeTestSelections = {};
  let activeTestSubmitted = false;

  // ---------- Auth & Per-User State ----------
  function hashPass(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) {
      h = (h << 5) - h + str.charCodeAt(i);
      h |= 0;
    }
    return "h_" + Math.abs(h).toString(36);
  }

  const PROGRESS_VERSION = 2;

  function createDefaultProgress() {
    return {
      version: PROGRESS_VERSION,
      completedUnits: [],
      listenedLines: {},
      practicedDialogues: [],
      learnedVocabTerms: [],
      unitVocabMap: {},
      stepChecks: {},
      stepAnswers: {},
      writingDrafts: {},
      checkedWritings: {},
      testScores: {},
      lastOpenedUnit: 1,
      lastOpenedView: "dashboard",
      lastUnitTab: "dialogue",
      lastSavedAt: null,
      goals: {
        vocabTarget: 100,
        vocabDone: 0,
        dialogueTarget: 5,
        dialogueDone: 0,
        daysLeft: 25
      }
    };
  }

  function normalizeProgress(prog) {
    const base = createDefaultProgress();
    if (!prog || prog.version !== PROGRESS_VERSION) {
      return base;
    }
    prog.completedUnits = Array.isArray(prog.completedUnits) ? prog.completedUnits : [];
    prog.listenedLines = prog.listenedLines && typeof prog.listenedLines === "object" ? prog.listenedLines : {};
    prog.practicedDialogues = Array.isArray(prog.practicedDialogues) ? prog.practicedDialogues : [];
    prog.learnedVocabTerms = Array.isArray(prog.learnedVocabTerms) ? prog.learnedVocabTerms : [];
    prog.unitVocabMap = prog.unitVocabMap && typeof prog.unitVocabMap === "object" ? prog.unitVocabMap : {};
    prog.stepChecks = prog.stepChecks && typeof prog.stepChecks === "object" ? prog.stepChecks : {};
    prog.stepAnswers = prog.stepAnswers && typeof prog.stepAnswers === "object" ? prog.stepAnswers : {};
    prog.writingDrafts = prog.writingDrafts && typeof prog.writingDrafts === "object" ? prog.writingDrafts : {};
    prog.checkedWritings = prog.checkedWritings && typeof prog.checkedWritings === "object" ? prog.checkedWritings : {};
    prog.testScores = prog.testScores && typeof prog.testScores === "object" ? prog.testScores : {};
    prog.goals = { ...base.goals, ...(prog.goals || {}) };
    return prog;
  }

  function loadUsers() {
    try {
      const raw = localStorage.getItem(USERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          let changed = false;
          parsed.forEach((u) => {
            if (u.id === "user-pam" || u.fullName === "Pam Tran") {
              if (u.id === "user-pam") {
                u.id = "user-hien";
                if (localStorage.getItem(ACTIVE_USER_KEY) === "user-pam") {
                  localStorage.setItem(ACTIVE_USER_KEY, "user-hien");
                }
              }
              u.fullName = "Hiền Tran";
              if (u.email === "pam.bus@gmail.com") u.email = "hien.bus@gmail.com";
              changed = true;
            }
            if (!u.progress || u.progress.version !== PROGRESS_VERSION) {
              u.progress = createDefaultProgress();
              changed = true;
            } else {
              u.progress = normalizeProgress(u.progress);
            }
          });
          if (changed) saveUsers(parsed);
          return parsed;
        }
      }
    } catch (_) {}

    const demo = [
      {
        id: "user-hien",
        fullName: "Hiền Tran",
        email: "hien.bus@gmail.com",
        provider: "google",
        passwordHash: hashPass("bus12345"),
        progress: createDefaultProgress()
      }
    ];
    localStorage.setItem(USERS_KEY, JSON.stringify(demo));
    return demo;
  }

  function saveUsers(users) {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  }

  function getActiveUser() {
    const users = loadUsers();
    const activeId = localStorage.getItem(ACTIVE_USER_KEY);
    return users.find((u) => u.id === activeId) || users[0];
  }

  function updateActiveUserProgress(mutator) {
    const users = loadUsers();
    const activeId = localStorage.getItem(ACTIVE_USER_KEY) || users[0].id;
    const idx = users.findIndex((u) => u.id === activeId);
    if (idx === -1) return;
    users[idx].progress = normalizeProgress(users[idx].progress);
    mutator(users[idx].progress);
    users[idx].progress.lastSavedAt = new Date().toISOString();
    saveUsers(users);
  }

  async function copyTextToClipboard(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  function flashButtonLabel(btn, tempLabel, originalLabel, delay = 1500) {
    if (!btn) return;
    btn.textContent = tempLabel;
    setTimeout(() => {
      btn.textContent = originalLabel;
    }, delay);
  }

  // ---------- Helpers ----------
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getAllUnits() {
    const all = [];
    [1, 2, 3, 4].forEach((lvl) => {
      if (levelsData[lvl] && Array.isArray(levelsData[lvl].units)) {
        levelsData[lvl].units.forEach((u) => all.push(u));
      }
    });
    return all;
  }

  function getUnitByNumber(unitNum) {
    return getAllUnits().find((u) => u.unit_number === Number(unitNum)) || getAllUnits()[0];
  }

  function computeUnitActivityProgress(unitNum, prog) {
    const unit = getUnitByNumber(unitNum);
    if (!unit || !prog) return 0;

    // 1. Dialogue listened (25%)
    const totalLines = Math.max(1, (unit.dialogue || []).length);
    const listenedArr = Array.isArray(prog.listenedLines?.[unitNum]) ? prog.listenedLines[unitNum] : [];
    const dialogueScore = prog.practicedDialogues?.includes(unitNum)
      ? 25
      : Math.min(25, (listenedArr.length / totalLines) * 25);

    // 2. Vocabulary practiced (25%)
    const totalVocab = Math.max(1, (unit.vocabulary || []).length);
    const vocabArr = Array.isArray(prog.unitVocabMap?.[unitNum]) ? prog.unitVocabMap[unitNum] : [];
    const vocabScore = Math.min(25, (vocabArr.length / totalVocab) * 25);

    // 3. 4-Step Practice Flow completed or answered (30%)
    let doneSteps = 0;
    ["step1", "step2", "step3", "step4"].forEach((k) => {
      const key = `${unitNum}-${k}`;
      const hasAnswer = Boolean((prog.stepAnswers?.[key] || "").trim());
      if (prog.stepChecks?.[key] || hasAnswer) doneSteps++;
    });
    const practiceScore = (doneSteps / 4) * 30;

    // 4. Writing Exercise checked or drafted (20%)
    const draftWords = (prog.writingDrafts?.[unitNum] || "").trim().split(/\s+/).filter(Boolean).length;
    const writingScore = prog.checkedWritings?.[unitNum] ? 20 : draftWords >= 5 ? 10 : 0;

    return Math.min(100, Math.round(dialogueScore + vocabScore + practiceScore + writingScore));
  }

  function syncUnitCompletion(prog, unitNum) {
    const pct = computeUnitActivityProgress(unitNum, prog);
    if (pct >= 100) {
      if (!prog.completedUnits.includes(unitNum)) {
        prog.completedUnits.push(unitNum);
      }
      prog.lastCompletedUnit = unitNum;
    }
  }

  function getUnitProgress(unitNum) {
    const user = getActiveUser();
    const num = Number(unitNum);
    if (user.progress.completedUnits.includes(num)) return 100;
    return computeUnitActivityProgress(num, user.progress);
  }

  function getGreetingPrefix() {
    const hr = new Date().getHours();
    if (hr < 12) return "Morning";
    if (hr < 18) return "Afternoon";
    return "Evening";
  }

  function formatTodayDate() {
    return new Date().toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric"
    });
  }

  function progressColor(pct) {
    if (pct >= 70) return "#3CB371";
    if (pct >= 40) return "#F2B749";
    return "#EE5D50";
  }

  // ---------- Speech Synthesis Audio Engine (Male/Female ~35y Voices) ----------
  const FEMALE_35_HINTS = [
    "jenny", "aria", "michelle", "emma", "ava", "zira", "samantha",
    "victoria", "karen", "sonia", "libby", "google us english", "google uk english female", "female"
  ];
  const MALE_35_HINTS = [
    "guy", "christopher", "eric", "andrew", "brian", "steffan", "david",
    "mark", "ryan", "daniel", "alex", "george", "google uk english male", "male"
  ];

  function getEnglishVoices() {
    if (!("speechSynthesis" in window)) return [];
    const all = window.speechSynthesis.getVoices() || [];
    const en = all.filter((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
    return en.length > 0 ? en : all;
  }

  function pickVoiceForProfile(profile) {
    const voices = getEnglishVoices();
    if (voices.length === 0) return { voice: null, pitch: profile === "male-35" ? 0.84 : 0.98 };

    const hints = profile === "male-35" ? MALE_35_HINTS : FEMALE_35_HINTS;
    const oppositeHints = profile === "male-35" ? FEMALE_35_HINTS : MALE_35_HINTS;

    // Prefer natural/neural adult English voices matching the requested gender
    let matched = null;
    for (const hint of hints) {
      matched = voices.find((v) => v.name.toLowerCase().includes(hint));
      if (matched) break;
    }

    if (!matched) {
      // Fallback: avoid opposite gender if another voice exists
      matched = voices.find((v) => !oppositeHints.some((oh) => v.name.toLowerCase().includes(oh))) || voices[0];
    }

    const sameFallback =
      voices.length === 1 ||
      (oppositeHints.some((oh) => matched.name.toLowerCase().includes(oh)) && !hints.some((h) => matched.name.toLowerCase().includes(h)));

    // Warm ~35yo adult pitch calibration: steady baritone for male, calm mezzo for female
    const pitch = profile === "male-35" ? (sameFallback ? 0.78 : 0.90) : (sameFallback ? 1.06 : 0.98);
    return { voice: matched, pitch };
  }

  function updateVoiceEngineHint() {
    const hintEl = document.getElementById("voice-engine-hint");
    if (!hintEl) return;
    const f = pickVoiceForProfile(assistantVoiceProfile).voice;
    const m = pickVoiceForProfile(parentVoiceProfile).voice;
    const fName = f ? f.name.replace(/Microsoft |Google /g, "") : "Default";
    const mName = m ? m.name.replace(/Microsoft |Google /g, "") : "Default";
    hintEl.textContent = `Assistant: ${fName} • Parent: ${mName}`;
  }

  function stopDialogueAudio() {
    dialogueStopFlag = true;
    isPlayingDialogue = false;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    document.querySelectorAll(".dialogue-line-card").forEach((el) => el.classList.remove("speaking-now"));
    const playBtn = document.getElementById("btn-play-dialogue");
    const stopBtn = document.getElementById("btn-stop-dialogue");
    if (playBtn) playBtn.textContent = "▶ Play Dialogue";
    if (stopBtn) stopBtn.disabled = true;
  }

  function speakSingleUtterance(text, profile = "female-35") {
    return new Promise((resolve) => {
      if (!("speechSynthesis" in window)) {
        resolve();
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const { voice, pitch } = pickVoiceForProfile(profile);
      u.lang = voice?.lang || "en-US";
      u.rate = audioSpeed;
      u.pitch = pitch;
      if (voice) u.voice = voice;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      window.speechSynthesis.speak(u);
    });
  }

  async function playFullDialogue() {
    if (isPlayingDialogue) {
      stopDialogueAudio();
      return;
    }
    const unit = getUnitByNumber(activeUnitNumber);
    if (!unit) return;

    const roleMode = document.getElementById("roleplay-mode").value;
    dialogueStopFlag = false;
    isPlayingDialogue = true;
    document.getElementById("btn-play-dialogue").textContent = "⏸ Pause / Stop";
    document.getElementById("btn-stop-dialogue").disabled = false;

    const lineCards = Array.from(document.querySelectorAll(".dialogue-line-card"));

    for (let i = 0; i < unit.dialogue.length; i++) {
      if (dialogueStopFlag) break;
      const line = unit.dialogue[i];
      const isAssistant = line.speaker.toLowerCase().includes("assistant");
      const shouldMute =
        (roleMode === "mute-assistant" && isAssistant) ||
        (roleMode === "mute-parent" && !isAssistant);

      lineCards.forEach((c) => c.classList.remove("speaking-now"));
      if (lineCards[i]) {
        lineCards[i].classList.add("speaking-now");
        lineCards[i].scrollIntoView({ block: "nearest", behavior: "smooth" });
      }

      if (shouldMute) {
        // Give the trainee time to read/speak their role aloud
        await new Promise((r) => setTimeout(r, Math.max(1800, (line.en.length * 55) / audioSpeed)));
      } else {
        const profile = isAssistant ? assistantVoiceProfile : parentVoiceProfile;
        await speakSingleUtterance(line.en, profile);
      }
    }

    if (!dialogueStopFlag) {
      updateActiveUserProgress((prog) => {
        prog.listenedLines[unit.unit_number] = unit.dialogue.map((_, idx) => idx);
        if (!prog.practicedDialogues.includes(unit.unit_number)) {
          prog.practicedDialogues.push(unit.unit_number);
        }
        prog.goals.dialogueDone = prog.practicedDialogues.length;
        syncUnitCompletion(prog, unit.unit_number);
      });
      renderUnitProgressBadge();
      renderGoals();
    }
    stopDialogueAudio();
  }

  function renderUnitProgressBadge() {
    const badge = document.getElementById("unit-progress-badge");
    if (badge) {
      badge.textContent = `Progress: ${getUnitProgress(activeUnitNumber)}%`;
    }
  }

  // ---------- View Switching ----------
  function switchView(viewName) {
    stopDialogueAudio();
    currentView = viewName;

    document.querySelectorAll(".side-nav .nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    const shell = document.querySelector(".ecourse-shell");
    if (shell) {
      shell.classList.toggle("bus-ops-active", viewName === "bus-ops");
    }

    const livePill = document.getElementById("btn-open-bus-ops");
    if (livePill) {
      livePill.classList.toggle("active", viewName === "bus-ops");
    }

    document.querySelectorAll(".view-section").forEach((sec) => {
      const show = sec.id === `view-${viewName}`;
      sec.classList.toggle("active", show);
      sec.hidden = !show;
    });

    if (viewName === "dashboard") renderDashboard();
    else if (viewName === "courses") renderCourses();
    else if (viewName === "unit") renderUnitView();
    else if (viewName === "materials") renderMaterials();
    else if (viewName === "messages") renderMessages();
    else if (viewName === "achievements") renderAchievements();
  }

  function openUnit(unitNum, initialSubTab = "dialogue") {
    activeUnitNumber = Number(unitNum);
    activeUnitTab = initialSubTab;
    const unit = getUnitByNumber(activeUnitNumber);
    if (unit) activeLevel = unit.level;
    updateActiveUserProgress((prog) => {
      prog.lastOpenedUnit = activeUnitNumber;
      prog.lastOpenedView = "unit";
      prog.lastUnitTab = activeUnitTab;
    });
    switchView("unit");
  }

  // ---------- Renderers ----------
  function renderHeader() {
    const user = getActiveUser();
    const firstName = user.fullName.split(" ")[0] || "Trainee";
    document.getElementById("today-date").textContent = formatTodayDate();
    document.getElementById("greeting-title").textContent = `${getGreetingPrefix()} ${firstName},`;
    document.getElementById("header-avatar-initials").textContent = firstName[0].toUpperCase();
    document.getElementById("header-provider-dot").textContent = user.provider === "facebook" ? "f" : "G";

    const lvlSummary = curriculumIndex.levels_summary.find((l) => l.level === activeLevel);
    const shortLabels = { 1: "Level 1 • Basic", 2: "Level 2 • Intermediate", 3: "Level 3 • Upper-Int", 4: "Level 4 • Advanced" };
    document.getElementById("active-level-badge").textContent = shortLabels[activeLevel] || lvlSummary.name_en;
  }

  function getDashboardLessonSlots(allUnits, prog) {
    const withStatus = allUnits.map((u) => {
      const pct = getUnitProgress(u.unit_number);
      const isDone = pct >= 100 || prog.completedUnits.includes(u.unit_number);
      return { unit: u, pct, isDone };
    });

    const completedList = withStatus.filter((x) => x.isDone);
    const inProgressList = withStatus.filter((x) => !x.isDone && x.pct > 0);
    const upcomingList = withStatus.filter((x) => !x.isDone && x.pct === 0);

    // Row 1: Completed unit (prefer most recently completed)
    let doneSlot = null;
    if (completedList.length > 0) {
      doneSlot =
        completedList.find((x) => x.unit.unit_number === prog.lastCompletedUnit) ||
        completedList[completedList.length - 1];
    }

    // Row 2: In-progress unit (prefer lastOpenedUnit if 1..99%)
    let activeSlot = null;
    if (inProgressList.length > 0) {
      activeSlot =
        inProgressList.find((x) => x.unit.unit_number === prog.lastOpenedUnit) ||
        inProgressList[0];
    }

    const slots = [];
    const usedNums = new Set();

    if (doneSlot) {
      slots.push({ ...doneSlot, roleLabel: "Completed", roleClass: "done" });
      usedNums.add(doneSlot.unit.unit_number);
    }

    if (activeSlot && !usedNums.has(activeSlot.unit.unit_number)) {
      slots.push({ ...activeSlot, roleLabel: "In Progress", roleClass: "active" });
      usedNums.add(activeSlot.unit.unit_number);
    }

    // Rows 3 & 4 (or remaining slots): Upcoming units after the active/done unit
    const anchorNum = activeSlot
      ? activeSlot.unit.unit_number
      : doneSlot
      ? doneSlot.unit.unit_number
      : 0;

    const orderedUpcoming = [
      ...upcomingList.filter((x) => x.unit.unit_number > anchorNum),
      ...upcomingList.filter((x) => x.unit.unit_number <= anchorNum)
    ];

    for (const item of orderedUpcoming) {
      if (slots.length >= 4) break;
      if (!usedNums.has(item.unit.unit_number)) {
        slots.push({ ...item, roleLabel: "Up Next", roleClass: "next" });
        usedNums.add(item.unit.unit_number);
      }
    }

    // Fallback if near end of all 21 units
    for (const item of [...inProgressList, ...completedList.slice().reverse()]) {
      if (slots.length >= 4) break;
      if (!usedNums.has(item.unit.unit_number)) {
        slots.push({
          ...item,
          roleLabel: item.isDone ? "Completed" : "In Progress",
          roleClass: item.isDone ? "done" : "active"
        });
        usedNums.add(item.unit.unit_number);
      }
    }

    return slots.slice(0, 4);
  }

  function renderDashboard() {
    renderHeader();
    const lvlData = levelsData[activeLevel];
    if (!lvlData) return;

    const user = getActiveUser();
    const allUnits = getAllUnits();

    // 4 stacked unit cards: Row 1 Completed, Row 2 In Progress, Rows 3-4 Up Next
    const stack = document.getElementById("dashboard-lessons-stack");
    const previewSlots = getDashboardLessonSlots(allUnits, user.progress);
    stack.innerHTML = previewSlots
      .map(({ unit: u, pct, roleLabel, roleClass }) => {
        return `
          <button type="button" class="lesson-mini-card" data-open-unit="${u.unit_number}">
            <div>
              <div class="lesson-title-row">
                <span class="lesson-mini-title">Unit ${u.unit_number}</span>
                <span class="lesson-status-tag ${roleClass}">${roleLabel}</span>
              </div>
              <span class="lesson-mini-sub">${esc(u.title_en)}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${pct}%; background:${progressColor(pct)}"></div>
            </div>
            <span class="lesson-pct">${pct}%</span>
          </button>
        `;
      })
      .join("");

    // Resume unit label on motivation card (resumes last opened unit or next incomplete)
    const resumeTarget =
      (user.progress.lastOpenedUnit && !user.progress.completedUnits.includes(user.progress.lastOpenedUnit)
        ? getUnitByNumber(user.progress.lastOpenedUnit)
        : null) ||
      getAllUnits().find((u) => !user.progress.completedUnits.includes(u.unit_number)) ||
      lvlData.units[0];
    const resumeBtn = document.getElementById("btn-resume-unit");
    resumeBtn.dataset.unit = resumeTarget.unit_number;
    document.getElementById("resume-unit-label").textContent = `Unit ${resumeTarget.unit_number}`;

    // Test Results card (2x2)
    const testFilter = document.getElementById("dashboard-test-filter").value;
    const scores = user.progress.testScores;
    const grid = document.getElementById("dashboard-results-grid");
    const testCards = [1, 2, 3, 4]
      .filter((l) => testFilter === "all" || Number(testFilter) === l)
      .map((lvl) => {
        const val = scores[lvl] ?? 0;
        const cls = val >= 75 ? "green" : val >= 55 ? "amber" : "coral";
        const names = { 1: "Daily Routines", 2: "Schedule & ETA", 3: "Boundaries", 4: "Emergency" };
        return `
          <button type="button" class="result-tile" data-open-test="${lvl}">
            <div>
              <span class="result-label">Level ${lvl}</span>
              <span class="result-name">${names[lvl]}</span>
            </div>
            <span class="score-ring-badge ${cls}">${val}%</span>
          </button>
        `;
      });
    grid.innerHTML = testCards.join("");

    // Reminders card
    const reminders = [
      { dot: "#EE5D50", title: "Level 1 — RFID & Punctuality", sub: "Audio Speed Drill (0.75x → 1.0x)", unit: 2 },
      { dot: "#F2B749", title: "Level 2 — Delay >15m Phone Call", sub: "Roleplay as Bus Assistant", unit: 7 },
      { dot: "#3CB371", title: "Level 4 — Emergency Breakdown", sub: "De-escalation 4-Step Check", unit: 21 }
    ];
    document.getElementById("reminder-count-badge").textContent = String(reminders.length);
    document.getElementById("dashboard-reminders-list").innerHTML = reminders
      .map(
        (r) => `
        <li>
          <button type="button" class="reminder-btn" data-open-unit="${r.unit}">
            <span class="reminder-dot" style="background:${r.dot}"></span>
            <span>
              <span class="reminder-title">${esc(r.title)}</span>
              <span class="reminder-time">${esc(r.sub)}</span>
            </span>
          </button>
        </li>
      `
      )
      .join("");

    renderGoals();
  }

  function renderGoals() {
    const user = getActiveUser();
    const g = user.progress.goals;
    const totalUnits = getAllUnits().length || 21;
    const doneUnits = user.progress.completedUnits.length;
    const vocabDoneCount = Array.isArray(user.progress.learnedVocabTerms)
      ? user.progress.learnedVocabTerms.length
      : 0;
    const dialogueDoneCount = Array.isArray(user.progress.practicedDialogues)
      ? user.progress.practicedDialogues.length
      : (g.dialogueDone || 0);

    const vocabPct = Math.min(100, Math.round((vocabDoneCount / Math.max(1, g.vocabTarget)) * 100));
    const unitsPct = Math.min(100, Math.round((doneUnits / totalUnits) * 100));
    const dialoguePct = Math.min(100, Math.round((dialogueDoneCount / Math.max(1, g.dialogueTarget)) * 100));

    document.getElementById("goal-vocab-target").textContent = g.vocabTarget;
    document.getElementById("goal-vocab-pct").textContent = `${vocabPct}%`;

    document.getElementById("goal-units-target").textContent = totalUnits;
    document.getElementById("goal-units-pct").textContent = `${unitsPct}%`;
    document.getElementById("goal-days-left").textContent = g.daysLeft;

    const circumference = 276.46;
    const offset = circumference - (unitsPct / 100) * circumference;
    document.getElementById("goal-ring-arc").setAttribute("stroke-dashoffset", offset.toFixed(2));

    document.getElementById("goal-dialogue-target").textContent = g.dialogueTarget;
    document.getElementById("goal-dialogue-pct").textContent = `${dialoguePct}%`;
  }

  function renderCourses() {
    renderHeader();
    document.getElementById("curriculum-meta-vi").textContent = curriculumIndex.metadata.title_vi;

    const pills = document.getElementById("courses-level-pills");
    pills.innerHTML = [
      `<button type="button" class="chip-filter ${activeCourseFilter === "all" ? "active" : ""}" data-course-filter="all">All 4 Levels</button>`,
      ...curriculumIndex.levels_summary.map(
        (l) => `<button type="button" class="chip-filter ${Number(activeCourseFilter) === l.level ? "active" : ""}" data-course-filter="${l.level}">Level ${l.level} (${l.cefr_approx})</button>`
      )
    ].join("");

    const user = getActiveUser();
    const units = getAllUnits().filter((u) => activeCourseFilter === "all" || u.level === Number(activeCourseFilter));

    document.getElementById("courses-grid").innerHTML = units
      .map((u) => {
        const pct = getUnitProgress(u.unit_number);
        const done = pct >= 100 || user.progress.completedUnits.includes(u.unit_number);
        return `
          <article class="unit-card-full ${done ? "done" : ""}">
            <div>
              <div class="unit-card-top">
                <span class="level-badge-soft">Level ${u.level} • Unit ${u.unit_number}</span>
                <span class="channel-badge">${esc(u.channel)}</span>
              </div>
              <h3 style="margin-top:10px">${esc(u.title_en)}</h3>
              <p class="vi-note-sm" style="margin-top:4px">${esc(u.title_vi)}</p>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px">
              <span style="font-size:0.78rem;font-weight:700;color:${done ? "#15803d" : "#64748b"}">${done ? "✓ Completed (100%)" : `${pct}% • ${u.dialogue.length} dialogue lines`}</span>
              <button type="button" class="btn-outline-pill" data-open-unit="${u.unit_number}">Open Lesson</button>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderUnitView() {
    renderHeader();
    const unit = getUnitByNumber(activeUnitNumber);
    if (!unit) return;

    const user = getActiveUser();
    const isDone = user.progress.completedUnits.includes(unit.unit_number);

    document.getElementById("unit-channel-badge").textContent = unit.channel;
    document.getElementById("unit-level-badge").textContent = `Level ${unit.level} • Unit ${unit.unit_number}`;
    renderUnitProgressBadge();
    document.getElementById("unit-title-en").textContent = `Unit ${unit.unit_number}: ${unit.title_en}`;
    document.getElementById("unit-title-vi").textContent = unit.title_vi;
    document.getElementById("unit-context-vi").textContent = unit.context_vi;
    document.getElementById("unit-goal-vi").textContent = unit.goal_vi;
    document.getElementById("vocab-count-label").textContent = unit.vocabulary.length;

    const completeBtn = document.getElementById("btn-toggle-unit-complete");
    completeBtn.classList.toggle("completed", isDone);
    completeBtn.textContent = isDone ? "✓ Completed" : "Mark Unit Completed";

    // Unit sub-tabs
    document.querySelectorAll(".unit-sub-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.unitTab === activeUnitTab);
    });
    ["dialogue", "vocabulary", "practice", "writing"].forEach((t) => {
      const pane = document.getElementById(`unit-tab-${t}`);
      pane.hidden = t !== activeUnitTab;
    });

    // Dialogue lines
    const roleMode = document.getElementById("roleplay-mode").value;
    document.getElementById("dialogue-lines-list").innerHTML = unit.dialogue
      .map((line, idx) => {
        const isAssistant = line.speaker.toLowerCase().includes("assistant");
        const muted =
          (roleMode === "mute-assistant" && isAssistant) ||
          (roleMode === "mute-parent" && !isAssistant);
        return `
          <div class="dialogue-line-card ${muted ? "muted-role" : ""}" data-line-index="${idx}">
            <div>
              <span class="speaker-pill ${isAssistant ? "assistant" : "parent"}">${esc(line.speaker)}</span>
              <p class="line-en">${esc(line.en)}</p>
              <p class="line-vi">${esc(line.vi)}</p>
            </div>
            <button type="button" class="btn-line-audio" data-speak-text="${esc(line.en)}" data-role="${isAssistant ? "assistant" : "parent"}" data-line-idx="${idx}">
              🔊 Listen
            </button>
          </div>
        `;
      })
      .join("");

    // Vocabulary
    document.getElementById("vocab-cards-grid").innerHTML = unit.vocabulary
      .map(
        (v) => `
        <div class="vocab-card">
          <div class="vocab-card-top">
            <span class="vocab-term">${esc(v.term)}</span>
            <button type="button" class="btn-line-audio" data-speak-text="${esc(v.term)}" data-vocab-term="${esc(v.term)}">🔊</button>
          </div>
          <p class="vocab-vi">${esc(v.meaning_vi)}</p>
          <p class="vocab-note">${esc(v.note_vi)}</p>
        </div>
      `
      )
      .join("");

    // 4-step practice (Bilingual EN + VI + interactive answer box) + Policy notes
    const steps = ["step1", "step2", "step3", "step4"];
    let doneStepsCount = 0;
    document.getElementById("practice-steps-list").innerHTML = steps
      .map((k, idx) => {
        const checkKey = `${unit.unit_number}-${k}`;
        const savedAnswer = user.progress.stepAnswers?.[checkKey] || "";
        const checked = Boolean(user.progress.stepChecks?.[checkKey]) || Boolean(savedAnswer.trim());
        if (checked) doneStepsCount++;
        const promptEn = unit.practice_4_steps[`${k}_en`] || "";
        const promptVi = unit.practice_4_steps[k] || "";
        return `
          <div class="step-practice-card ${checked ? "is-done" : ""}" data-step-card="${checkKey}">
            <div class="step-card-head">
              <label class="step-check-label">
                <input type="checkbox" data-step-key="${checkKey}" ${checked ? "checked" : ""}/>
                <span>Step ${idx + 1}</span>
              </label>
              ${promptEn ? `<button type="button" class="btn-line-audio" data-speak-text="${esc(promptEn)}">🔊 Listen</button>` : ""}
            </div>
            ${promptEn ? `<p class="step-prompt-en">${esc(promptEn)}</p>` : ""}
            <p class="step-prompt-vi">${esc(promptVi)}</p>
            <textarea class="step-answer-input" data-step-answer="${checkKey}" rows="2" placeholder="Write your answer or practice line for Step ${idx + 1}...">${esc(savedAnswer)}</textarea>
            <div class="step-actions">
              <button type="button" class="btn-outline-pill btn-step-save" data-save-step="${checkKey}">Save Answer</button>
              <span class="step-saved-note" data-step-status="${checkKey}">${checked ? "✓ Completed" : ""}</span>
            </div>
          </div>
        `;
      })
      .join("");

    const practiceNoteEl = document.getElementById("practice-progress-note");
    if (practiceNoteEl) practiceNoteEl.textContent = `${doneStepsCount}/4 done`;

    const notesEn = Array.isArray(unit.policy_cultural_notes_en) ? unit.policy_cultural_notes_en : [];
    document.getElementById("policy-notes-list").innerHTML = unit.policy_cultural_notes
      .map((n, idx) => {
        const en = notesEn[idx] || "";
        return `
          <li class="policy-note-item">
            ${
              en
                ? `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
                    <p class="policy-note-en">${esc(en)}</p>
                    <button type="button" class="btn-line-audio" data-speak-text="${esc(en)}">🔊</button>
                  </div>`
                : ""
            }
            <p class="policy-note-vi">${esc(n)}</p>
          </li>
        `;
      })
      .join("");

    // Writing
    document.getElementById("writing-prompt-en").textContent = unit.writing_exercise.prompt_en;
    document.getElementById("writing-task-vi").textContent = `Hướng dẫn Tiếng Việt: ${unit.writing_exercise.task_vi}`;
    document.getElementById("writing-hints").innerHTML = unit.writing_exercise.hints
      .map((h) => `<span class="hint-pill">💡 ${esc(h)}</span>`)
      .join("");
    document.getElementById("writing-textarea").value = user.progress.writingDrafts[unit.unit_number] || "";
    document.getElementById("writing-sample-text").textContent = unit.writing_exercise.sample_answer_en;
    document.getElementById("writing-sample-box").hidden = true;
    const checkBox = document.getElementById("writing-check-result");
    if (checkBox) {
      checkBox.hidden = true;
      checkBox.innerHTML = "";
    }
  }

  function renderMaterials() {
    renderHeader();
    if (!addonsData) return;

    const glossaryHtml = addonsData.voice_glossary_terms
      .map(
        (g) => `
        <div class="vocab-card">
          <div class="vocab-card-top">
            <span class="vocab-term">${esc(g.term)}</span>
            <button type="button" class="btn-line-audio" data-speak-text="${esc(g.term)}">🔊</button>
          </div>
          <p class="vocab-note">${esc(g.phonetic)}</p>
          <p class="vocab-vi">${esc(g.meaning_vi)}</p>
        </div>
      `
      )
      .join("");

    const deescHtml = addonsData.deescalation_phrases
      .map(
        (d) => `
        <div class="dialogue-line-card">
          <div>
            <span class="speaker-pill assistant">${esc(d.step)}</span>
            <p class="line-en">${esc(d.en)}</p>
            <p class="line-vi">${esc(d.vi)}</p>
          </div>
          <button type="button" class="btn-line-audio" data-speak-text="${esc(d.en)}">🔊 Listen</button>
        </div>
      `
      )
      .join("");

    const scriptsHtml = addonsData.listening_speaking_scripts
      .map(
        (sc) => `
        <div class="practice-box" style="background:#ffffff">
          <h4 style="margin:0 0 4px">${esc(sc.title_en)}</h4>
          <p class="vi-note-sm" style="margin-bottom:10px">${esc(sc.title_vi)}</p>
          ${sc.lines
            .map(
              (l) => `
              <div class="dialogue-line-card" style="margin-bottom:8px">
                <div>
                  <p class="line-en">${esc(l.en)}</p>
                  <p class="line-vi">${esc(l.vi)}</p>
                </div>
                <button type="button" class="btn-line-audio" data-speak-text="${esc(l.en)}">🔊</button>
              </div>
            `
            )
            .join("")}
        </div>
      `
      )
      .join("");

    document.getElementById("materials-content").innerHTML = `
      <div class="material-panel">
        <h3 style="margin-top:0">Voice &amp; Field Terminology Glossary</h3>
        <div class="vocab-grid">${glossaryHtml}</div>
      </div>
      <div class="material-panel">
        <h3 style="margin-top:0">4-Step De-escalation Toolkit</h3>
        <div class="dialogue-lines">${deescHtml}</div>
      </div>
      <div class="material-panel">
        <h3 style="margin-top:0">Listening &amp; Speaking Scripts</h3>
        <div class="practice-split">${scriptsHtml}</div>
      </div>
    `;
  }

  // ---------- Writing Checker (Spelling Dictionary + Grammar Engine) ----------
  const CORE_ENGLISH_WORDS = new Set(
    (
      "a about above across after afternoon again against all almost alone along already also always am among an and another any anyone anything anywhere are aren't around arrive arrived arrives arriving as ask asked asking asks at " +
      "back backpack bad bag bags be because become been before behind being believe belong belongings below beside best better between big bit board boarded boarding boards both bottle bottled box boy boys break breakdown breakfast bring bringing brings brought bus buses busy but buy by " +
      "call called calling calls calm calmly came can cannot can't car card cards care careful carefully catch caught check checked checking checks child children class classes clean clear clearly close closed closer clothes club cold collar collect collected come comes coming calmest completely confirm confirmed confirming confirms contact contacted contacting coordinator coordinators could couldn't cross crossed crossing cry crying currently " +
      "dad daily date day days dear delay delayed delays did didn't different discuss do does doesn't doing don't done door doors down drink drinking drinks drive driver drivers driving drop dropped dropping drops due during " +
      "each earlier early eat eating eats else email emailed emailing emails emergency end ends english enough enter entire especially eta even evening ever every everyone everything everywhere example except exception excuse expect expected expecting explain explained explains " +
      "family families far fast faster fasten fastened fastening fastens father feel feeling feels fell felt few find finding finds fine finish finished finishes first five fixed fixing follow followed following follows food foot feet for forget forgot forgotten form found four friday friend friendly friends from front full fully " +
      "gate gave get gets getting girl girls give given gives giving glad go goes going gone good goodbye got grade grandmother great green ground group guard guess " +
      "had hand handed handing hands happen happened happens happy hard has have haven't having he head hear heard hearing heavy held help helpful helping helps her here hers herself high him himself his hold holding holds home homework hope hoped hopes hour hours how however hungry hurry hurt " +
      "i i'd i'll i'm i've id idea if immediately important in inconvenience inform informed informing informs inside insist insisted instead into is isn't it it's its itself " +
      "jacket just keep keeping keeps kept kid kids kind kindly knew know knowing knows " +
      "label labeled last late later latest lead learn learned learning least leave leaves leaving left leg legs less let lets letting line lines list listed listen listened listening lists little live lived lives living lock locked long look looked looking looks lose losing lost lot loud loudly love lovely lunch " +
      "made main make makes making man men manage manager many mark marked marking marks matter may maybe me meal mean means meant mechanical meet meeting meets message messages met might mild minor minute minutes miss missed misses missing mom monday money month months more morning most mother move moved moves moving mr mrs ms much must mustn't my myself " +
      "name named names narrow near nearby need needed needs never new next nice night nine no nobody noise noises none normal normally not note noted notes nothing notice noticed notifies notify notifying now number numbers nurse " +
      "object objective objectively of off office often oh ok okay old on once one only open opened opening opens opinion or order other others our ours ourselves out outside over own " +
      "pack parents park parked parking part pass passed passing past patient patiently patrol pay people perhaps period permission permit permitted person personal phone photo pick picked picking picks picture place placed places plan plans play played playing please pleased plenty pm point points polite politely poor possible possibly post prevent prevented prevents prior private privately problem problems prohibit prohibited prohibits promise promised promises protect protected protection protective proud provide provided provides pull pulled pulling pulls put puts putting " +
      "question questions quick quickly quiet quietly quite " +
      "rain rained raining rains ran rather reach reached reaches read reading ready real really reason reasons receive received receives recent recently record recorded records red register registered registration regular regularly remain remained remaining remains remember reminded reminder reminders reminds repeat repeated replace replacement replied reply report reported reporting reports request requested requests require required requires resolve resolved respect respectful respectfully respond response rest resting restrain return returned returning returns ride rides riding right road roads role room route routes row rows rule rules run running runs rush " +
      "china chinese japan japanese korea korean america american france french thailand thai singapore singaporean australia australian germany german malaysia malaysian britain british uk us " +
      "sad safe safely safety said same sat saturday saw say saying says schedule scheduled schedules school schools seat seatbelt seatbelts seated seats second seconds secure secured secures securing see seeing seem seemed seems seen send sending sends sense sensitive sent separate separated serious seriously set sets setting seven several share shared sharing she shoe shoes short shortly should shouldn't shout shouted show showed showing shown shows sick side sign signed signing signs simple simply since sincere sincerely sit sits sitting six sleep sleeping slept slow slower slowly small smell smile smiled smooth smoothly so soda some someone something sometimes soon sorry sort sound sounds speak speaking speaks special specific speed spoke spoken stand standing stands star stars start started starting starts state stated stay stayed staying stays step steps still stop stopped stopping stops street streets strict strictly student students study studying stuff subject submit submitted sudden suddenly sufficient suggest suggested summer sun sunday super supervise supervised supervision support supported supports sure surely system " +
      "table take taken takes taking talk talked talking tall tap tapped tapping taps task tasks teach teacher teachers team teams tell telling tells ten text texted texting texts thank thanked thanking thanks that that's the their theirs them themselves then there there's these they they'd they'll they're they've thing things think thinking thinks third this those though thought three threw through throw throwing thrown thursday ticket tight time timed times tired to today together told tomorrow too took top total touch touched touching toward traffic train training transport travel traveled traveling travelled travelling travels tree trip trips trouble true trust try trying tuesday turn turned turning turns twelve twenty two " +
      "umbrella unable unacceptable under understand understanding understood uniform unit units unless until up update updated updates upon upset us use used useful uses using usual usually " +
      "valid vehicle verify verified verifies verifying very vest vest's visit visited visiting voice vomit vomited vomiting " +
      "wait waited waiting waits walk walked walking walks want wanted wanting wants warm warn warning was wasn't watch watched watching water wave waved way ways we we'd we'll we're we've wear wearing wears wednesday week weekend weeks welcome welcomed welcomes well went were weren't wet what whatever when whenever where wherever whether which while white who whoever whole whom whose why wide will willing win window windows wish with within without won't wonder wonderful word words work worked working works worried worry worrying worse worst would wouldn't write writes writing written wrong wrote " +
      "year years yellow yes yesterday yet you you'd you'll you're you've young younger your yours yourself yourselves zero"
    ).split(/\s+/)
  );

  const COMMON_PROPER_NAMES = new Set([
    "emma", "leo", "mia", "noah", "liam", "lucas", "ethan", "anna", "tom", "sophia",
    "david", "taylor", "brown", "kim", "davis", "wilson", "miller", "lee", "green",
    "smith", "parker", "adams", "roberts", "patel", "clark", "lan", "minh", "linh",
    "hien", "pam", "nguyen", "tran", "phu", "ho", "chi", "hanoi", "saigon", "vietnam",
    "ecourse", "zalo", "viber", "rfid", "eta", "asa", "cca", "sen", "iep", "csrs", "sms", "gps", "id"
  ]);

  let cachedEnglishDict = null;

  function getEnglishDictionary() {
    if (cachedEnglishDict) return cachedEnglishDict;
    const dict = new Set(CORE_ENGLISH_WORDS);
    const addText = (txt) => {
      if (!txt) return;
      const tokens = String(txt).toLowerCase().match(/[a-z']+/g) || [];
      tokens.forEach((tok) => {
        const clean = tok.replace(/^'+|'+$/g, "");
        if (clean && clean !== "ma") dict.add(clean);
      });
    };
    getAllUnits().forEach((u) => {
      addText(u.title_en);
      (u.dialogue || []).forEach((d) => addText(d.en));
      (u.vocabulary || []).forEach((v) => addText(v.term));
      (u.policy_cultural_notes_en || []).forEach(addText);
      if (u.practice_4_steps) {
        ["step1_en", "step2_en", "step3_en", "step4_en"].forEach((k) => addText(u.practice_4_steps[k]));
      }
      if (u.writing_exercise) {
        addText(u.writing_exercise.prompt_en);
        addText(u.writing_exercise.sample_answer_en);
        (u.writing_exercise.hints || []).forEach(addText);
      }
    });
    [1, 2, 3, 4].forEach((lvl) => {
      const t = levelsData[lvl]?.end_of_level_test;
      if (!t) return;
      addText(t.title_en);
      (t.multiple_choice || []).forEach((q) => {
        addText(q.question_en);
        (q.options || []).forEach(addText);
        addText(q.explanation_en);
      });
    });
    if (addonsData) {
      (addonsData.quick_messages || []).forEach((m) => addText(m.en));
      (addonsData.deescalation_phrases || []).forEach((d) => addText(d.en));
      (addonsData.listening_speaking_scripts || []).forEach((s) => (s.lines || []).forEach((l) => addText(l.en)));
    }
    cachedEnglishDict = dict;
    return dict;
  }

  function damerauDistance(a, b) {
    const la = a.length;
    const lb = b.length;
    if (Math.abs(la - lb) > 2) return 99;
    const dp = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
    for (let i = 0; i <= la; i++) dp[i][0] = i;
    for (let j = 0; j <= lb; j++) dp[0][j] = j;
    for (let i = 1; i <= la; i++) {
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          val = Math.min(val, dp[i - 2][j - 2] + 1);
        }
        dp[i][j] = val;
      }
    }
    return dp[la][lb];
  }

  function findClosestSpelling(wordLower, dict) {
    const maxDist = wordLower.length <= 4 ? 1 : 2;
    let bestWord = null;
    let bestScore = 999;
    for (const cand of dict) {
      if (Math.abs(cand.length - wordLower.length) > maxDist) continue;
      if (cand.length === 1 && cand !== "i" && cand !== "a") continue;
      const d = damerauDistance(wordLower, cand);
      if (d <= maxDist) {
        // Prefer exact same length (transpositions) and shorter common words
        const score = d * 10 + (cand.length === wordLower.length ? 0 : 2) + (CORE_ENGLISH_WORDS.has(cand) ? 0 : 3);
        if (score < bestScore) {
          bestScore = score;
          bestWord = cand;
        }
      }
    }
    return bestWord;
  }

  const SPELLING_FIXES = {
    teh: "the",
    hte: "the",
    adn: "and",
    nad: "and",
    taht: "that",
    waht: "what",
    hwat: "what",
    yuor: "your",
    yuo: "you",
    fro: "for",
    jsut: "just",
    si: "is",
    ltae: "late",
    hapy: "happy",
    happry: "happy",
    godd: "good",
    moring: "morning",
    mornig: "morning",
    afternon: "afternoon",
    evning: "evening",
    helo: "hello",
    hlo: "hello",
    tomorow: "tomorrow",
    tommorow: "tomorrow",
    yestarday: "yesterday",
    studnet: "student",
    studnets: "students",
    studen: "student",
    parrent: "parent",
    parrents: "parents",
    perent: "parent",
    buss: "bus",
    sealtbelt: "seatbelt",
    seatbealt: "seatbelt",
    trafic: "traffic",
    safty: "safety",
    chidl: "child",
    childs: "children",
    childern: "children",
    authoirzed: "authorized",
    autorized: "authorized",
    assitant: "assistant",
    asistant: "assistant",
    assistnat: "assistant",
    mesage: "message",
    messge: "message",
    backpak: "backpack",
    registar: "register",
    coordiantor: "coordinator",
    coordinater: "coordinator",
    immediatly: "immediately",
    definately: "definitely",
    becuase: "because",
    becasue: "because",
    beacuse: "because",
    wich: "which",
    thier: "their",
    recieve: "receive",
    allready: "already",
    untill: "until",
    wating: "waiting",
    arive: "arrive",
    arived: "arrived",
    sorrry: "sorry",
    sory: "sorry",
    plase: "please",
    pleas: "please",
    plz: "please",
    thnaks: "thank you",
    thx: "thank you",
    dont: "don't",
    cant: "can't",
    wont: "won't",
    didnt: "didn't",
    doesnt: "doesn't",
    isnt: "isn't",
    arent: "aren't",
    im: "I'm",
    ive: "I've",
    minit: "minute",
    minuts: "minutes",
    scool: "school",
    shool: "school",
    techer: "teacher",
    dirver: "driver",
    fatsen: "fasten",
    fastne: "fasten",
    welcom: "welcome",
    informations: "information",
    homeworks: "homework",
    woudl: "would",
    shoudl: "should",
    coudl: "could"
  };

  function preserveCase(src, target) {
    if (!src) return target;
    if (src === src.toUpperCase() && src.length > 1) return target.toUpperCase();
    if (src[0] === src[0].toUpperCase()) return target[0].toUpperCase() + target.slice(1);
    return target;
  }

  function analyzeWritingLocal(rawText, unit, options = {}) {
    const text = (rawText || "").trim();
    const issues = [];
    if (!text) {
      return { empty: true, issues: [], correctedText: "", matchedVocab: [], missingVocab: [] };
    }

    let revised = text;
    const dict = getEnglishDictionary();

    // 0. Join accidentally split words BEFORE any verb/grammar checks (e.g. "go ing" -> "going")
    revised = revised.replace(/\b([a-zA-Z]{2,})\s+(ing|ed|ly|tion|ment|ness)\b/gi, (m, stem, suffix) => {
      const joined = (stem + suffix).toLowerCase();
      if (dict.has(joined)) {
        const fix = preserveCase(stem, joined);
        issues.push({
          type: "Spelling",
          wrong: m,
          fix,
          reason: `Split word "${m}" should be written as one word "${fix}" (lỗi tách rời từ).`
        });
        return fix;
      }
      return m;
    });

    // 0b. Fix redundant "going to go to" & nationality-as-country after "travel"
    const eslPhraseRules = [
      {
        re: /\b(am|is|are|was|were)\s+going\s+to\s+go\s+to\b/gi,
        type: "Grammar",
        replace: (m, be) => `${be} going to`,
        reason: (m, be) => `Avoid repeating "going to go to"; use "${be} going to" + verb (lặp cấu trúc tương lai).`
      },
      {
        re: /\b(travel|travelling|traveling|go|going|fly|flying)\s+(?:to\s+)?(Chinese|Japanese|Korean|Vietnamese|American|French|Thai|Singaporean|Australian|British|German|Malaysian)\b/gi,
        type: "Grammar & Word Choice",
        replace: (m, verb, nat) => {
          const map = {
            chinese: "to China",
            japanese: "to Japan",
            korean: "to South Korea",
            vietnamese: "to Vietnam",
            american: "to America",
            french: "to France",
            thai: "to Thailand",
            singaporean: "to Singapore",
            australian: "to Australia",
            british: "to the UK",
            german: "to Germany",
            malaysian: "to Malaysia"
          };
          return `${verb} ${map[nat.toLowerCase()] || nat}`;
        },
        reason: (m, verb, nat) =>
          `Use "${verb} to" + country name instead of nationality/language adjective "${nat}" (dùng tên quốc gia sau "travel to", không dùng tính từ quốc tịch).`
      },
      {
        re: /\b(travel|travelling|traveling)\s+(China|Japan|Korea|Vietnam|Thailand|France|Singapore|Australia|America|Malaysia|Germany)\b/gi,
        type: "Preposition",
        replace: (m, verb, country) => `${verb} to ${country}`,
        reason: (m, verb, country) => `Missing preposition "to": "${verb} to ${country}" (thiếu giới từ "to" sau "travel").`
      }
    ];

    eslPhraseRules.forEach((rule) => {
      revised = revised.replace(rule.re, (...args) => {
        const match = args[0];
        const fix = rule.replace(...args);
        if (fix !== match) {
          issues.push({
            type: rule.type,
            wrong: match,
            fix,
            reason: rule.reason(...args)
          });
        }
        return fix;
      });
    });

    // 1. Contextual & High-Priority Grammar Rules (catch "I ma happy", subject-verb, modal, missing to-be)
    const contextualRules = [
      {
        re: /\b([a-zA-Z']+)\s+\1\b/gi,
        type: "Repeated Word",
        replace: (m, w) => w,
        reason: (m, w) => `Duplicate word "${w}" repeated consecutively (lặp từ liên tiếp).`
      },
      {
        re: /\bi\b(?![.'’])/g,
        type: "Capitalization",
        replace: () => "I",
        reason: () => `Pronoun "I" must always be capitalized (đại từ "I" luôn viết hoa).`
      },
      {
        re: /\bI\s+(ma|ams|ahm|be|is|are|were)\b/gi,
        type: "Spelling & Grammar",
        replace: () => `I am`,
        reason: (m, bad) =>
          bad.toLowerCase() === "ma"
            ? `Typo/Grammar error: "${bad}" should be "am" after "I" ("I am ...") — lỗi chính tả/động từ to-be.`
            : `Grammar error: subject "I" takes "am", not "${bad}" (sau "I" dùng "am").`
      },
      {
        re: /\bI\s+has\b/gi,
        type: "Grammar",
        replace: () => "I have",
        reason: () => `Subject "I" takes "have", not "has" (sau "I" dùng "have").`
      },
      {
        re: /\b(he|she|it|everyone|nobody|the bus|our bus|my bus|this bus|your child|the student)\s+(ma|am|are|were)\b/gi,
        type: "Grammar",
        replace: (m, subj, verb) => `${subj} ${verb.toLowerCase() === "were" ? "was" : "is"}`,
        reason: (m, subj, verb) =>
          `Singular subject "${subj}" requires "${verb.toLowerCase() === "were" ? "was" : "is"}", not "${verb}" (chủ ngữ số ít chia với is/was).`
      },
      {
        re: /\b(he|she|it|everyone|the bus|our bus|your child|the student)\s+(don't|do not)\b/gi,
        type: "Grammar",
        replace: (m, subj, neg) => `${subj} ${neg.toLowerCase().includes("not") ? "does not" : "doesn't"}`,
        reason: (m, subj) => `Singular subject "${subj}" uses "doesn't / does not", not "don't / do not".`
      },
      {
        re: /\b(he|she|it)\s+(go|come|need|want|have|arrive|wait|take|bring|say|tell)\b/gi,
        type: "Grammar",
        replace: (m, subj, verb) => {
          const map = { go: "goes", come: "comes", have: "has" };
          return `${subj} ${map[verb.toLowerCase()] || verb.toLowerCase() + "s"}`;
        },
        reason: (m, subj, verb) => `Third-person singular "${subj}" requires "-s/-es" on verb "${verb}" (chia động từ ngôi thứ 3 số ít).`
      },
      {
        re: /\b(they|we|you|all students|the students|students|parents)\s+(ma|am|is|was|has|doesn't|does not)\b/gi,
        type: "Grammar",
        replace: (m, subj, verb) => {
          const v = verb.toLowerCase();
          if (v === "was") return `${subj} were`;
          if (v === "has") return `${subj} have`;
          if (v === "doesn't") return `${subj} don't`;
          if (v === "does not") return `${subj} do not`;
          return `${subj} are`;
        },
        reason: (m, subj, verb) => `Plural subject "${subj}" requires plural verb (are / were / have / don't), not "${verb}".`
      },
      {
        re: /\b(am|is|are|was|were)\s+(go|come|wait|arrive|leave|bring|take|check|send|tell|say|help|talk|walk|run|eat|drink|sit|stand|travel|visit|study|read|write|listen|speak|drive|finish|start|begin|open|close|clean|call|meet|stay|play)\b/gi,
        type: "Grammar",
        replace: (m, be, verb) => {
          const v = verb.toLowerCase();
          const ingMap = {
            come: "coming",
            arrive: "arriving",
            leave: "leaving",
            take: "taking",
            write: "writing",
            drive: "driving",
            close: "closing",
            sit: "sitting",
            run: "running",
            begin: "beginning"
          };
          return `${be} ${ingMap[v] || v + "ing"}`;
        },
        reason: (m, be, verb) =>
          `Cannot use "${be} + ${verb}" (base form). Use "${be} ${verb}ing" for ongoing action, or remove "${be}" for simple tense.`
      },
      {
        re: /\b(am|is|are|was|were)\s+no\s+([a-z]+)/gi,
        type: "Grammar",
        replace: (m, be, rest) => {
          const r = rest.toLowerCase();
          const verbIng = { come: "coming", go: "going", wait: "waiting", arrive: "arriving", work: "working", move: "moving" };
          return `${be} not ${verbIng[r] || rest}`;
        },
        reason: (m, be, rest) => `Use "${be} not ..." for negation, not "${be} no ${rest}" (phủ định dùng "not").`
      },
      {
        re: /\b(don't|doesn't|didn't|do not|does not|did not)\s+(arrived|waited|went|came|had|goes|comes|needs|wants|going|waiting|coming)\b/gi,
        type: "Grammar",
        replace: (m, aux, v) => {
          const map = {
            arrived: "arrive",
            waited: "wait",
            went: "go",
            came: "come",
            had: "have",
            goes: "go",
            comes: "come",
            needs: "need",
            wants: "want",
            going: "go",
            waiting: "wait",
            coming: "come"
          };
          return `${aux} ${map[v.toLowerCase()] || v}`;
        },
        reason: (m, aux) => `After "${aux}", always use the base verb (động từ nguyên mẫu V1).`
      },
      {
        re: /\b(has|have)\s+(arrive|wait|finish|check|board|park|stop|start|call|report|remind)\b/gi,
        type: "Grammar",
        replace: (m, aux, v) => {
          const map = { arrive: "arrived", stop: "stopped" };
          return `${aux} ${map[v.toLowerCase()] || v.toLowerCase() + "ed"}`;
        },
        reason: (m, aux, v) => `After "${aux}" in present perfect, use past participle V3 ("${v}ed").`
      },
      {
        re: /\b(must|can|will|should|would|could|may)\s+to\s+([a-z]+)/gi,
        type: "Grammar",
        replace: (m, modal, verb) => `${modal} ${verb}`,
        reason: (m, modal, verb) => `Do not use "to" after modal verb "${modal}": "${modal} ${verb}".`
      },
      {
        re: /\b(will|can|must|should|would|could|may)\s+(arriving|waiting|coming|leaving|arrives|waits|leaves|goes|comes|needs|helps)\b/gi,
        type: "Grammar",
        replace: (m, modal, v) => {
          const map = {
            arriving: "arrive",
            arrives: "arrive",
            waiting: "wait",
            waits: "wait",
            coming: "come",
            comes: "come",
            leaving: "leave",
            leaves: "leave",
            goes: "go",
            needs: "need",
            helps: "help"
          };
          return `${modal} ${map[v.toLowerCase()] || v}`;
        },
        reason: (m, modal) => `After modal verb "${modal}", use the base verb (V1).`
      },
      {
        re: /\bplease\s+to\s+([a-z]+)/gi,
        type: "Grammar",
        replace: (m, verb) => `${m.slice(0, 6)} ${verb}`,
        reason: (m, verb) => `After "please", use the base verb directly without "to": "please ${verb}".`
      },
      {
        re: /\bplease\s+(waiting|bringing|wearing|tapping|fastening|coming|letting|sending|checking)\b/gi,
        type: "Grammar",
        replace: (m, ving) => {
          const base = ving.toLowerCase().replace(/ing$/, "");
          return `${m.slice(0, 6)} ${base === "com" ? "come" : base}`;
        },
        reason: () => `After "please", use base verb (V1), not "-ing" form.`
      },
      {
        re: /\b(I)\s+(very\s+|so\s+|really\s+)?(happy|glad|sorry|late|early|ready|here|safe|fine|good|sick|tired|busy|absent|hapy|sory)\b/g,
        type: "Missing Verb",
        replace: (m, subj, adv, adj) => `${subj} am ${adv || ""}${adj}`,
        reason: () => `Missing linking verb "am" after "I" (thiếu động từ to-be "am").`
      },
      {
        re: /\b(I)\s+(going|waiting|coming|writing|checking|calling|looking|sitting|returning|arriving|leaving)\b/g,
        type: "Missing Verb",
        replace: (m, subj, ving) => `${subj} am ${ving}`,
        reason: (m, subj, ving) => `Missing auxiliary "am" before "${ving}" ("I am ${ving}").`
      },
      {
        re: /\b(the bus|our bus|bus \d+)\s+(late|delayed|ready|here|on time|safe|coming|arriving|waiting)\b/gi,
        type: "Missing Verb",
        replace: (m, subj, adj) => `${subj} is ${adj}`,
        reason: (m, subj, adj) => `Missing linking verb "is" before "${adj}" ("${subj} is ${adj}").`
      },
      {
        re: /\b(your child|the student|everyone)\s+(safe|calm|absent|ready|on board|sick|fine|late)\b/gi,
        type: "Missing Verb",
        replace: (m, subj, adj) => `${subj} is ${adj}`,
        reason: (m, subj, adj) => `Missing linking verb "is" before "${adj}" ("${subj} is ${adj}").`
      },
      {
        re: /\b(all students|students|they|we|parents)\s+(safe|calm|absent|ready|on board|late|happy|here)\b/gi,
        type: "Missing Verb",
        replace: (m, subj, adj) => `${subj} are ${adj}`,
        reason: (m, subj, adj) => `Missing linking verb "are" for plural subject "${subj}" ("${subj} are ${adj}").`
      },
      {
        re: /\bsorry\s+for\s+late\b/gi,
        type: "Grammar",
        replace: (m) => `${m[0] === "S" ? "S" : "s"}orry for being late`,
        reason: () => `Use "sorry for being late" (or "sorry I am late"), not "sorry for late".`
      },
      {
        re: /\byour\s+(welcome|late|early|absent|safe)\b/gi,
        type: "Grammar",
        replace: (m, adj) => `${m[0] === "Y" ? "You're" : "you're"} ${adj}`,
        reason: (m, adj) => `Use contraction "you're" (= you are), not possessive "your" before "${adj}".`
      },
      {
        re: /\btheir\s+(is|are|was|were)\b/gi,
        type: "Spelling & Grammar",
        replace: (m, v) => `${m[0] === "T" ? "There" : "there"} ${v}`,
        reason: (m, v) => `Use "there ${v}", not "their ${v}".`
      },
      {
        re: /\bthere\s+is\s+(many|several|two|three|four|five|\d+)\b/gi,
        type: "Grammar",
        replace: (m, q) => `${m[0] === "T" ? "There" : "there"} are ${q}`,
        reason: (m, q) => `With plural quantity "${q}", use "there are", not "there is".`
      },
      {
        re: /\b([2-9]|[1-9]\d+)\s+(minute|hour|day|student|parent|seat|bag|stop)\b/gi,
        type: "Plural Noun",
        replace: (m, num, noun) => `${num} ${noun}s`,
        reason: (m, num, noun) => `Quantity ${num} requires plural noun "${noun}s".`
      },
      {
        re: /\b([2-9]|[1-9]\d+)\s+bus\b/gi,
        type: "Plural Noun",
        replace: (m, num) => `${num} buses`,
        reason: () => `Plural form of "bus" is "buses".`
      },
      {
        re: /\bin\s+(the\s+)?bus\b/gi,
        type: "Preposition",
        replace: (m, thePart) => `on ${thePart || "the "}bus`,
        reason: () => `Use "on the bus" or "on board" (not "in the bus").`
      },
      {
        re: /\barrive\s+to\b/gi,
        type: "Preposition",
        replace: (m) => `${m[0] === "A" ? "A" : "a"}rrive at`,
        reason: () => `Use "arrive at" for a stop or school (not "arrive to").`
      },
      {
        re: /\breturn\s+back\b/gi,
        type: "Word Choice",
        replace: (m) => `${m[0] === "R" ? "R" : "r"}eturn`,
        reason: () => `"Return" already means go/come back; remove redundant "back".`
      },
      {
        re: /\bin\s+(morning|afternoon|evening)\b/gi,
        type: "Article",
        replace: (m, part) => `in the ${part}`,
        reason: (m, part) => `Missing article "the": "in the ${part}".`
      },
      {
        re: /\b(on|at|in)\s+(tomorrow|today|yesterday)\b/gi,
        type: "Preposition",
        replace: (m, prep, day) => day,
        reason: (m, prep, day) => `Do not use "${prep}" before "${day}".`
      },
      {
        re: /\bthanks\s+you\b/gi,
        type: "Grammar",
        replace: (m) => `${m[0] === "T" ? "T" : "t"}hank you`,
        reason: () => `Write "thank you" (without "s") or "thanks".`
      },
      {
        re: /\ba\s+(hour|email|authorized|umbrella|RFID|ETA|SMS)\b/gi,
        type: "Article",
        replace: (m, word) => `${m[0] === "A" ? "An" : "an"} ${word}`,
        reason: (m, word) => `Use "an" before vowel sound ("${word}").`
      },
      {
        re: /\ban\s+(bus|student|parent|child|seat|minute|reminder|message)\b/gi,
        type: "Article",
        replace: (m, word) => `${m[0] === "A" ? "A" : "a"} ${word}`,
        reason: (m, word) => `Use "a" before consonant sound ("${word}").`
      },
      {
        re: /\b(is|are|was|were)\s+safely\b/gi,
        type: "Word Form",
        replace: (m, verb) => `${verb} safe`,
        reason: (m, verb) => `After linking verb "${verb}", use adjective "safe" instead of adverb "safely".`
      }
    ];

    contextualRules.forEach((rule) => {
      revised = revised.replace(rule.re, (...args) => {
        const match = args[0];
        const fix = rule.replace(...args);
        if (fix !== match) {
          issues.push({
            type: rule.type,
            wrong: match,
            fix,
            reason: rule.reason(...args)
          });
        }
        return fix;
      });
    });

    // 2. Explicit typo map + General Dictionary / Damerau-Levenshtein Spellchecker
    revised = revised.replace(/\bseat belt(s)?\b/gi, (m, pl) => {
      const fix = preserveCase(m, "seatbelt" + (pl || ""));
      issues.push({
        type: "Vocabulary",
        wrong: m,
        fix,
        reason: `In school bus policy, "seatbelt" is written as one word ("${fix}").`
      });
      return fix;
    });

    if (options.runSpellcheck !== false) {
      revised = revised.replace(/[A-Za-z']+/g, (token, offset) => {
        const clean = token.replace(/^'+|'+$/g, "");
        if (!clean || clean.length < 2) return token;
        const lower = clean.toLowerCase();

        // Explicit fast-path typos
        if (SPELLING_FIXES[lower]) {
          const fix = preserveCase(clean, SPELLING_FIXES[lower]);
          issues.push({
            type: "Spelling",
            wrong: clean,
            fix,
            reason: `Misspelled word "${clean}" → "${fix}" (lỗi chính tả).`
          });
          return token.replace(clean, fix);
        }

        if (dict.has(lower) || COMMON_PROPER_NAMES.has(lower)) return token;
        const isCapitalized = clean[0] === clean[0].toUpperCase() && clean.slice(1) === clean.slice(1).toLowerCase();
        const beforeChar = revised.slice(Math.max(0, offset - 3), offset);
        const isSentenceStart = offset === 0 || /[.!?]\s+$/.test(beforeChar);
        if (clean === clean.toUpperCase() && clean.length >= 2) return token;

        const suggestion = findClosestSpelling(lower, dict);
        if (suggestion && (!isCapitalized || isSentenceStart || damerauDistance(lower, suggestion) === 1)) {
          const fix = preserveCase(clean, suggestion);
          issues.push({
            type: "Spelling",
            wrong: clean,
            fix,
            reason: `Possible spelling error "${clean}" → "${fix}" (từ chưa đúng chính tả).`
          });
          return token.replace(clean, fix);
        }
        if (!isCapitalized || isSentenceStart) {
          issues.push({
            type: "Vocabulary / Spelling",
            wrong: clean,
            fix: "Check spelling",
            reason: `Word "${clean}" was not recognized in standard English vocabulary (kiểm tra lại từ này).`
          });
        }
        return token;
      });

      // Re-run "I am" / "to-be" check once more after spellcheck fixed typos (e.g. "I hapy" -> "I happy" -> "I am happy")
      revised = revised.replace(/\b(I)\s+(very\s+|so\s+|really\s+)?(happy|glad|sorry|late|early|ready|here|safe|fine|good|sick|tired|busy|absent)\b/g, (m, subj, adv, adj) => {
        const fix = `${subj} am ${adv || ""}${adj}`;
        issues.push({
          type: "Missing Verb",
          wrong: m,
          fix,
          reason: `Missing linking verb "am" after "I" ("${fix}").`
        });
        return fix;
      });
    }

    // 3. Spacing, capitalization & punctuation checks
    if (/\s{2,}/.test(revised)) {
      const before = revised;
      revised = revised.replace(/\s{2,}/g, " ");
      if (revised !== before) {
        issues.push({
          type: "Formatting",
          wrong: "Extra spaces",
          fix: "Single space",
          reason: "Multiple consecutive spaces found between words."
        });
      }
    }

    if (/[,!?;:][A-Za-zÀ-ỹ]/.test(revised)) {
      revised = revised.replace(/([,!?;:])([A-Za-zÀ-ỹ])/g, "$1 $2");
      issues.push({
        type: "Punctuation",
        wrong: "Missing space after punctuation",
        fix: "Add space after , . ! ?",
        reason: "Add a space after commas, periods, or other punctuation."
      });
    }

    if (/^[a-z]/.test(revised)) {
      const ch = revised[0];
      revised = ch.toUpperCase() + revised.slice(1);
      issues.push({
        type: "Capitalization",
        wrong: `"${ch}..." at start`,
        fix: `"${ch.toUpperCase()}..."`,
        reason: "Capitalize the first letter of the paragraph."
      });
    }
    revised = revised.replace(/([.!?]\s+)([a-z])/g, (m, sep, ch) => {
      issues.push({
        type: "Capitalization",
        wrong: `${sep.trim()} ${ch}...`,
        fix: `${sep.trim()} ${ch.toUpperCase()}...`,
        reason: "Capitalize the first letter after sentence-ending punctuation (. ! ?)."
      });
      return sep + ch.toUpperCase();
    });

    if (!/[.!?]$/.test(revised)) {
      revised = `${revised}.`;
      issues.push({
        type: "Punctuation",
        wrong: "Missing end punctuation",
        fix: "Add period (.)",
        reason: "End your sentence with a period (.) or exclamation mark (!)."
      });
    }

    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 3) {
      issues.push({
        type: "Length",
        wrong: `${words.length} word(s)`,
        fix: "Write a complete sentence",
        reason: "Message is too short; write at least one complete sentence."
      });
    }

    // 4. Unit vocabulary & hints coverage
    const lowerText = revised.toLowerCase();
    const vocabTerms = (unit?.vocabulary || []).map((v) => v.term);
    const matchedVocab = [];
    const missingVocab = [];
    vocabTerms.forEach((term) => {
      const baseTokens = term
        .toLowerCase()
        .split(/[/()]/)[0]
        .trim()
        .split(/\s+/)
        .filter((w) => w.length > 2);
      const hit = baseTokens.some((tok) => lowerText.includes(tok));
      if (hit) matchedVocab.push(term);
      else missingVocab.push(term);
    });

    return {
      empty: false,
      issues,
      correctedText: revised,
      matchedVocab,
      missingVocab
    };
  }

  async function checkWithLanguageTool(text) {
    const params = new URLSearchParams();
    params.append("text", text);
    params.append("language", "en-US");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch("https://api.languagetool.org/v2/check", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params,
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      return Array.isArray(data?.matches) ? data.matches : null;
    } catch (_) {
      clearTimeout(timer);
      return null;
    }
  }

  function applyLanguageToolMatches(text, matches) {
    const usable = (matches || [])
      .filter((m) => Array.isArray(m.replacements) && m.replacements.length > 0 && m.length > 0)
      .sort((a, b) => a.offset - b.offset);

    const selected = [];
    let lastEnd = -1;
    for (const m of usable) {
      const wrong = text.slice(m.offset, m.offset + m.length);
      const lower = wrong.toLowerCase();
      // Skip known school-bus acronyms & local names
      if (
        (m.rule?.issueType === "misspelling" || m.rule?.id === "MORFOLOGIK_RULE_EN_US") &&
        (COMMON_PROPER_NAMES.has(lower) || (wrong === wrong.toUpperCase() && wrong.length >= 2))
      ) {
        continue;
      }
      if (m.offset >= lastEnd) {
        selected.push(m);
        lastEnd = m.offset + m.length;
      }
    }

    let updated = text;
    const ltIssues = [];
    for (let i = selected.length - 1; i >= 0; i--) {
      const m = selected[i];
      const wrong = text.slice(m.offset, m.offset + m.length);
      const fix = m.replacements[0].value;
      if (fix !== wrong) {
        updated = updated.slice(0, m.offset) + fix + updated.slice(m.offset + m.length);
        ltIssues.unshift({
          type: m.rule?.category?.name || "Grammar / Spelling",
          wrong,
          fix,
          reason: m.message || `Suggested fix: "${fix}".`
        });
      }
    }
    return { updated, ltIssues };
  }

  async function analyzeWritingTextAsync(rawText, unit) {
    const trimmed = (rawText || "").trim();
    if (!trimmed) {
      return { empty: true, issues: [], correctedText: "", matchedVocab: [], missingVocab: [], engine: "none" };
    }

    // Pass 1: Local ESL rules (split words, "I ma", "going to go to", "travel Chinese", formatting) WITHOUT local fallback spellcheck yet
    const prePass = analyzeWritingLocal(trimmed, unit, { runSpellcheck: false });
    const ltMatches = await checkWithLanguageTool(prePass.correctedText);

    if (ltMatches !== null) {
      const { updated, ltIssues } = applyLanguageToolMatches(prePass.correctedText, ltMatches);
      // Re-compute vocabulary coverage against final corrected text
      const finalReport = analyzeWritingLocal(updated, unit, { runSpellcheck: false });
      return {
        empty: false,
        issues: [...prePass.issues, ...ltIssues],
        correctedText: updated,
        matchedVocab: finalReport.matchedVocab,
        missingVocab: finalReport.missingVocab,
        engine: "languagetool"
      };
    }

    // Fallback when offline / API unavailable: full local dictionary + Damerau-Levenshtein spellchecker
    const offlineReport = analyzeWritingLocal(trimmed, unit, { runSpellcheck: true });
    return { ...offlineReport, engine: "offline" };
  }

  async function renderWritingCheck() {
    const textarea = document.getElementById("writing-textarea");
    const resultEl = document.getElementById("writing-check-result");
    const unit = getUnitByNumber(activeUnitNumber);
    const raw = textarea.value;

    resultEl.hidden = false;
    if (!raw.trim()) {
      resultEl.className = "writing-check-result has-issues";
      resultEl.innerHTML = `<p style="margin:0;font-weight:700;color:#92400e">Please enter an English paragraph before checking.</p>`;
      return;
    }

    resultEl.className = "writing-check-result";
    resultEl.innerHTML = `<p style="margin:0;font-weight:700;color:var(--teal-dark)">Checking spelling &amp; grammar...</p>`;

    const report = await analyzeWritingTextAsync(raw, unit);
    if (report.empty) {
      resultEl.className = "writing-check-result has-issues";
      resultEl.innerHTML = `<p style="margin:0;font-weight:700;color:#92400e">Please enter an English paragraph before checking.</p>`;
      return;
    }

    updateActiveUserProgress((prog) => {
      prog.writingDrafts[activeUnitNumber] = raw;
      prog.checkedWritings[activeUnitNumber] = true;
      syncUnitCompletion(prog, activeUnitNumber);
    });
    renderUnitProgressBadge();
    renderGoals();

    const hasIssues = report.issues.length > 0;
    resultEl.className = `writing-check-result ${hasIssues ? "has-issues" : "is-clean"}`;

    const issuesHtml = hasIssues
      ? `
        <ul class="check-issues-list">
          ${report.issues
            .map(
              (iss) => `
            <li class="check-issue-item">
              <div>
                <span class="check-issue-type">${esc(iss.type)}</span>
                <span class="check-wrong">${esc(iss.wrong)}</span>
                <span> → </span>
                <span class="check-fix">${esc(iss.fix)}</span>
              </div>
              <p class="check-reason">${esc(iss.reason)}</p>
            </li>
          `
            )
            .join("")}
        </ul>
      `
      : `<p style="margin:0;font-weight:600;color:#166534">Clear sentence structure, grammar, and spelling. Click <strong>Copy Text</strong> to paste into Zalo or Viber.</p>`;

    const showRevision = report.correctedText && report.correctedText !== raw.trim();
    const revisionHtml = showRevision
      ? `
        <div class="check-revision-box">
          <strong>Suggested Revision:</strong>
          <p id="writing-suggested-revision">${esc(report.correctedText)}</p>
          <button type="button" class="btn-outline-pill" id="btn-apply-writing-fix">Apply Suggested Fix</button>
        </div>
      `
      : "";

    const vocabHtml =
      report.matchedVocab.length || report.missingVocab.length
        ? `
        <div class="check-vocab-hint">
          ${report.matchedVocab.length ? `<div><strong>✓ Lesson vocabulary used:</strong> ${report.matchedVocab.map(esc).join(", ")}</div>` : ""}
          ${report.missingVocab.length ? `<div style="margin-top:4px"><strong>💡 Suggested vocabulary to include:</strong> ${report.missingVocab.slice(0, 4).map(esc).join(", ")}</div>` : ""}
        </div>
      `
        : "";

    const engineMeta =
      report.engine === "languagetool"
        ? `<span style="font-size:0.75rem;color:#64748b">Checked by <a href="https://languagetool.org" target="_blank" rel="noopener noreferrer" style="color:var(--teal-dark);font-weight:700">LanguageTool</a> + Bus Grammar Engine</span>`
        : `<span style="font-size:0.75rem;color:#64748b">Offline Grammar &amp; Dictionary Engine</span>`;

    resultEl.innerHTML = `
      <div class="check-summary-head">
        <span class="check-badge ${hasIssues ? "warn" : "ok"}">
          ${hasIssues ? `⚠ ${report.issues.length} suggestion(s) found` : "✓ No grammar or spelling issues found"}
        </span>
        ${engineMeta}
      </div>
      ${issuesHtml}
      ${revisionHtml}
      ${vocabHtml}
    `;

    const applyBtn = document.getElementById("btn-apply-writing-fix");
    if (applyBtn) {
      applyBtn.addEventListener("click", () => {
        textarea.value = report.correctedText;
        updateActiveUserProgress((prog) => {
          prog.writingDrafts[activeUnitNumber] = report.correctedText;
        });
        renderWritingCheck();
      });
    }
  }

  // ---------- Messages Bidirectional Translator (VI <-> EN) ----------
  const EXTRA_BILINGUAL_PAIRS = [
    ["chào buổi sáng phụ huynh", "Good morning, parents!"],
    ["chào buổi chiều phụ huynh", "Good afternoon, parents!"],
    ["tất cả học sinh trên xe đều an toàn", "All students on board are safe."],
    ["mọi người trên xe đều an toàn", "Everyone on board is safe."],
    ["xe buýt đang đến trễ khoảng 15 phút do kẹt xe", "Our bus is running about 15 minutes late due to heavy traffic."],
    ["xe số 05 sẽ đến trong vòng 5 phút nữa", "Bus 05 will arrive within 5 minutes."],
    ["bé đã lên xe an toàn", "Your child has boarded the bus safely."],
    ["bé đã xuống xe và được bàn giao cho người đón", "Your child has got off the bus and been handed over to the authorized adult."],
    ["xin vui lòng mang theo thẻ đón học sinh", "Please remember to bring your Pick-up Card."],
    ["xin nhắc bé mang theo thẻ rfid vào ngày mai", "Please remind your child to bring their RFID card tomorrow."],
    ["hôm nay bé có đi xe buýt không ạ", "Is your child taking the bus today?"],
    ["cảm ơn anh chị đã thông cảm", "Thank you for your understanding and patience."],
    ["em sẽ báo ngay cho điều phối viên xe buýt", "I will report this immediately to our Transport Coordinator."]
  ];

  const VI_TO_EN_PHRASES = [
    ["kính gửi quý phụ huynh", "Dear Parents,"],
    ["kính gửi phụ huynh", "Dear Parents,"],
    ["chào quý phụ huynh", "Hello Parents,"],
    ["chào phụ huynh", "Hello Parents,"],
    ["chào buổi sáng", "Good morning"],
    ["chào buổi chiều", "Good afternoon"],
    ["chào buổi tối", "Good evening"],
    ["xin chào", "Hello"],
    ["cảm ơn anh/chị rất nhiều", "Thank you very much"],
    ["cảm ơn anh chị rất nhiều", "Thank you very much"],
    ["cảm ơn rất nhiều", "Thank you very much"],
    ["cảm ơn bạn", "Thank you"],
    ["cảm ơn", "Thank you"],
    ["xin lỗi vì sự bất tiện", "sorry for the inconvenience"],
    ["xin lỗi", "sorry"],
    ["thành thật xin lỗi", "sincerely apologize"],
    ["xin vui lòng", "please"],
    ["vui lòng", "please"],
    ["nhờ anh chị", "please"],
    ["thông cảm", "understanding"],
    ["tất cả học sinh", "all students"],
    ["các bé", "the children"],
    ["học sinh", "student"],
    ["bé nhà mình", "your child"],
    ["bé", "your child"],
    ["phụ huynh", "parents"],
    ["trợ lý xe buýt", "Bus Assistant"],
    ["điều phối viên", "Transport Coordinator"],
    ["văn phòng trường", "the School Office"],
    ["tài xế", "the driver"],
    ["thẻ rfid", "RFID card"],
    ["thẻ đón", "Pick-up Card"],
    ["dây an toàn", "seatbelt"],
    ["thắt dây an toàn", "fasten the seatbelt"],
    ["quẹt thẻ", "tap the card"],
    ["ba lô", "backpack"],
    ["điểm dừng", "bus stop"],
    ["trạm đón", "pick-up stop"],
    ["xe số", "Bus"],
    ["xe buýt", "the bus"],
    ["xe thay thế", "a replacement bus"],
    ["kẹt xe", "heavy traffic"],
    ["tắc đường", "heavy traffic"],
    ["sự cố kỹ thuật", "a minor mechanical issue"],
    ["giờ đến dự kiến", "ETA"],
    ["đến trễ khoảng", "running late by about"],
    ["đến trễ", "running late"],
    ["trễ khoảng", "late by about"],
    ["đến đúng giờ", "arrive on time"],
    ["đúng giờ", "on time"],
    ["sớm 5 phút", "5 minutes early"],
    ["chờ 2 phút", "wait 2 minutes"],
    ["trong vòng", "within"],
    ["khoảng", "about"],
    ["phút nữa", "minutes"],
    ["phút", "minutes"],
    ["giờ", "hour"],
    ["hoàn toàn an toàn", "completely safe"],
    ["đều an toàn", "are safe"],
    ["an toàn", "safe"],
    ["trên xe", "on board"],
    ["lên xe", "boarded the bus"],
    ["xuống xe", "got off the bus"],
    ["đã đến trường", "arrived at school"],
    ["đã đến", "has arrived"],
    ["đang trên đường", "on the way"],
    ["đang chờ", "waiting"],
    ["nghỉ học", "absent"],
    ["bị ốm", "sick"],
    ["hôm nay", "today"],
    ["ngày mai", "tomorrow"],
    ["buổi sáng", "this morning"],
    ["buổi chiều", "this afternoon"],
    ["người được ủy quyền", "authorized adult"],
    ["liên hệ", "contact"],
    ["báo giúp em", "let us know"],
    ["cho em biết", "let me know"],
    ["có mặt", "be present"],
    ["không sao ạ", "no problem"],
    ["được giám sát", "supervised"]
  ];

  const EN_TO_VI_PHRASES = [
    ["good morning", "chào buổi sáng"],
    ["good afternoon", "chào buổi chiều"],
    ["good evening", "chào buổi tối"],
    ["dear parents", "kính gửi quý phụ huynh"],
    ["thank you very much", "cảm ơn rất nhiều"],
    ["thank you for your patience", "cảm ơn anh/chị đã kiên nhẫn thông cảm"],
    ["thank you for your understanding", "cảm ơn anh/chị đã thông cảm"],
    ["thank you", "cảm ơn"],
    ["sincerely apologize", "thành thật xin lỗi"],
    ["sorry for the inconvenience", "xin lỗi vì sự bất tiện này"],
    ["sorry", "xin lỗi"],
    ["please let us know", "xin vui lòng báo cho chúng tôi biết"],
    ["please let me know", "xin vui lòng cho em biết"],
    ["please remind", "xin nhắc"],
    ["please", "xin vui lòng"],
    ["everyone is safe on board", "mọi người trên xe đều an toàn"],
    ["all students are safe", "tất cả học sinh đều an toàn"],
    ["completely safe", "hoàn toàn an toàn"],
    ["on board", "trên xe"],
    ["heavy traffic", "kẹt xe"],
    ["running late", "đang đến trễ"],
    ["on time", "đúng giờ"],
    ["bus assistant", "trợ lý xe buýt"],
    ["transport coordinator", "điều phối viên xe buýt"],
    ["school office", "văn phòng trường"],
    ["authorized adult", "người lớn được ủy quyền"],
    ["pick-up card", "thẻ đón học sinh"],
    ["rfid card", "thẻ RFID"],
    ["tap your card", "quẹt thẻ"],
    ["tap the card", "quẹt thẻ"],
    ["fasten your seatbelt", "thắt dây an toàn"],
    ["seatbelt", "dây an toàn"],
    ["replacement bus", "xe thay thế"],
    ["mechanical issue", "sự cố kỹ thuật"],
    ["your child", "bé nhà mình"],
    ["all students", "tất cả học sinh"],
    ["student", "học sinh"],
    ["parents", "phụ huynh"],
    ["backpack", "ba lô"],
    ["bus stop", "điểm dừng xe buýt"],
    ["bus", "xe buýt"],
    ["arrived at", "đã đến"],
    ["arrived", "đã đến"],
    ["arrive", "đến"],
    ["minutes", "phút"],
    ["minute", "phút"],
    ["within", "trong vòng"],
    ["about", "khoảng"],
    ["absent", "nghỉ học"],
    ["today", "hôm nay"],
    ["tomorrow", "ngày mai"],
    ["safe", "an toàn"],
    ["eta", "giờ đến dự kiến"]
  ];

  function normalizeLookup(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[.,!?;:"'()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function getBilingualBank() {
    if (cachedBilingualBank) return cachedBilingualBank;
    const bank = [];
    EXTRA_BILINGUAL_PAIRS.forEach(([vi, en]) => bank.push({ vi, en }));
    getAllUnits().forEach((u) => {
      (u.dialogue || []).forEach((d) => {
        if (d.en && d.vi) bank.push({ vi: d.vi, en: d.en });
      });
      (u.vocabulary || []).forEach((v) => {
        if (v.term && v.meaning_vi) bank.push({ vi: v.meaning_vi, en: v.term });
      });
      if (u.writing_exercise?.sample_answer_en && u.writing_exercise?.task_vi) {
        bank.push({ vi: u.title_vi, en: u.writing_exercise.sample_answer_en });
      }
    });
    if (addonsData) {
      (addonsData.quick_messages || []).forEach((m) => bank.push({ vi: m.vi, en: m.en }));
      (addonsData.deescalation_phrases || []).forEach((d) => bank.push({ vi: d.vi, en: d.en }));
      (addonsData.listening_speaking_scripts || []).forEach((s) => {
        (s.lines || []).forEach((l) => bank.push({ vi: l.vi, en: l.en }));
      });
      (addonsData.voice_glossary_terms || []).forEach((g) => bank.push({ vi: g.meaning_vi, en: g.term }));
    }
    cachedBilingualBank = bank;
    return bank;
  }

  function matchBankSentence(sentence, dir) {
    const norm = normalizeLookup(sentence);
    if (!norm) return null;
    const bank = getBilingualBank();
    for (const pair of bank) {
      const src = normalizeLookup(dir === "vi-en" ? pair.vi : pair.en);
      if (src === norm) {
        return dir === "vi-en" ? pair.en : pair.vi;
      }
    }
    return null;
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function offlineTranslate(text, dir) {
    const exact = matchBankSentence(text, dir);
    if (exact) return exact;

    const dict = dir === "vi-en" ? VI_TO_EN_PHRASES : EN_TO_VI_PHRASES;
    const segments = text.split(/(?<=[.!?])\s+|\n+/);
    const outSegments = segments.map((seg) => {
      const trimmed = seg.trim();
      if (!trimmed) return "";
      const segExact = matchBankSentence(trimmed, dir);
      if (segExact) return segExact;

      let out = trimmed;
      dict.forEach(([src, tgt]) => {
        const re = new RegExp(`(^|[\\s,.!?;:])${escapeRegex(src)}(?=$|[\\s,.!?;:])`, "gi");
        out = out.replace(re, (_, lead) => `${lead}${tgt}`);
      });
      out = out.replace(/\s+/g, " ").trim();
      if (out.length > 0) {
        out = out[0].toUpperCase() + out.slice(1);
      }
      return out;
    });
    return outSegments.filter(Boolean).join(" ");
  }

  async function translateMessage(text, dir) {
    const trimmed = (text || "").trim();
    if (!trimmed) return { translated: "", mode: "empty" };

    const exact = matchBankSentence(trimmed, dir);
    if (exact) return { translated: exact, mode: "curated" };

    const pair = dir === "vi-en" ? "vi|en" : "en|vi";
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(trimmed)}&langpair=${encodeURIComponent(pair)}`;
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        const cand = (data?.responseData?.translatedText || "").trim();
        if (
          cand &&
          data.responseStatus === 200 &&
          !cand.toUpperCase().includes("MYMEMORY WARNING") &&
          !cand.toUpperCase().includes("QUERY LENGTH LIMIT")
        ) {
          return { translated: cand, mode: "online" };
        }
      }
    } catch (_) {}

    return { translated: offlineTranslate(trimmed, dir), mode: "offline" };
  }

  function updateTranslatorUI() {
    const isViToEn = translateDirection === "vi-en";
    document.querySelectorAll("[data-translate-dir]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.translateDir === translateDirection);
    });
    const inLabel = document.getElementById("translate-input-label");
    const outLabel = document.getElementById("translate-output-label");
    const inBox = document.getElementById("translate-input");
    const samplesWrap = document.getElementById("translator-samples");
    if (!inLabel || !outLabel || !inBox || !samplesWrap) return;

    inLabel.textContent = isViToEn ? "Vietnamese Input" : "English Input";
    outLabel.textContent = isViToEn ? "English Output (Editable)" : "Vietnamese Output (Editable)";
    inBox.placeholder = isViToEn
      ? "e.g., Chào phụ huynh, xe số 05 đang kẹt xe nên sẽ đến trễ khoảng 15 phút..."
      : "e.g., Good morning! Bus 05 is delayed by 15 minutes due to heavy traffic...";

    const samples = isViToEn
      ? [
          "Chào buổi sáng phụ huynh, xe số 05 sẽ đến trễ khoảng 15 phút do kẹt xe.",
          "Bé đã lên xe an toàn và đã thắt dây an toàn ạ.",
          "Xin vui lòng nhắc bé mang theo thẻ RFID vào ngày mai."
        ]
      : [
          "Good morning! Bus 05 is running about 15 minutes late due to heavy traffic.",
          "Your child has boarded the bus safely and fastened their seatbelt.",
          "Please remind your child to bring their RFID card tomorrow."
        ];

    samplesWrap.innerHTML = samples
      .map((s) => `<button type="button" class="sample-chip" data-sample-text="${esc(s)}">${esc(s)}</button>`)
      .join("");
  }

  function renderMessages() {
    renderHeader();
    updateTranslatorUI();
    if (!addonsData) return;
    document.getElementById("messages-templates-grid").innerHTML = addonsData.quick_messages
      .map(
        (m) => `
        <article class="unit-card-full">
          <div>
            <span class="channel-badge">${esc(m.category)}</span>
            <h3 style="margin-top:8px">${esc(m.title_en)}</h3>
            <p class="vi-note-sm" style="margin:2px 0 8px">${esc(m.title_vi)}</p>
            <p style="background:#ffffff;border:1px solid #e2e8f0;padding:10px;border-radius:12px;font-size:0.84rem;margin:0 0 6px">${esc(m.en)}</p>
            <p class="vi-note-sm">${esc(m.vi)}</p>
          </div>
          <div style="display:flex;gap:8px;margin-top:8px">
            <button type="button" class="btn-line-audio" data-speak-text="${esc(m.en)}">🔊 Play</button>
            <button type="button" class="btn-outline-pill" data-copy-text="${esc(m.en)}">Copy SMS</button>
          </div>
        </article>
      `
      )
      .join("");
  }

  function renderAchievements() {
    renderHeader();
    const pills = document.getElementById("test-level-selector");
    pills.innerHTML = [1, 2, 3, 4]
      .map(
        (lvl) => `<button type="button" class="chip-filter ${activeTestLevel === lvl ? "active" : ""}" data-test-lvl="${lvl}">Level ${lvl} Test</button>`
      )
      .join("");

    const lvlData = levelsData[activeTestLevel];
    if (!lvlData) return;
    const test = lvlData.end_of_level_test;
    const user = getActiveUser();
    const prevScore = user.progress.testScores[activeTestLevel] ?? 0;

    const mcqsHtml = test.multiple_choice
      .map((q, idx) => {
        const chosen = activeTestSelections[q.id];
        const qEn = q.question_en || q.question_vi;
        const qVi = q.question_en ? q.question_vi : "";
        return `
          <div class="mcq-card">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
              <div>
                <p class="mcq-question-en">${idx + 1}. ${esc(qEn)}</p>
                ${qVi ? `<p class="mcq-question-vi">${esc(qVi)}</p>` : ""}
              </div>
              <button type="button" class="btn-line-audio" data-speak-text="${esc(qEn)}">🔊</button>
            </div>
            <div class="mcq-options">
              ${q.options
                .map((opt) => {
                  const letter = opt.trim()[0];
                  let cls = "mcq-option-label";
                  if (activeTestSubmitted) {
                    if (letter === q.correct) cls += " correct";
                    else if (chosen === letter && letter !== q.correct) cls += " wrong";
                  }
                  return `
                    <label class="${cls}">
                      <input type="radio" name="${esc(q.id)}" value="${letter}" ${chosen === letter ? "checked" : ""} ${activeTestSubmitted ? "disabled" : ""}/>
                      <span>${esc(opt)}</span>
                    </label>
                  `;
                })
                .join("")}
            </div>
            ${
              activeTestSubmitted
                ? `<div class="vi-note-sm" style="margin-top:8px;color:#0f766e">
                    ${q.explanation_en ? `<p style="margin:0 0 2px"><strong>Explanation:</strong> ${esc(q.explanation_en)}</p>` : ""}
                    <p style="margin:0"><strong>Giải thích:</strong> ${esc(q.explanation_vi)}</p>
                   </div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    document.getElementById("test-arena-container").innerHTML = `
      <div class="test-panel">
        <div class="card-top-row">
          <div>
            <h3 style="margin:0">${esc(test.title_en || test.title_vi)}</h3>
            ${test.title_en ? `<p class="vi-note-sm" style="margin:2px 0">${esc(test.title_vi)}</p>` : ""}
            <p class="vi-note-sm">${esc(test.passing_score_en || test.passing_score)} • Saved Best: <strong>${prevScore}%</strong></p>
          </div>
          <button type="button" class="btn-outline-pill" id="btn-reset-quiz">Retake Quiz</button>
        </div>
        ${mcqsHtml}
        <div style="display:flex;align-items:center;gap:14px;margin-top:14px">
          <button type="button" class="btn-set-goal compact" id="btn-submit-quiz">Grade Level ${activeTestLevel} Quiz</button>
          <span id="quiz-grade-banner" style="font-weight:800"></span>
        </div>
      </div>
    `;
  }

  // ---------- Modals ----------
  function openModal(id) {
    document.getElementById(id).hidden = false;
  }

  function closeModal(id) {
    document.getElementById(id).hidden = true;
  }

  function renderSavedAccounts() {
    const users = loadUsers();
    const active = getActiveUser();
    document.getElementById("saved-accounts-list").innerHTML = users
      .map((u) => {
        const providerLabel = u.provider === "facebook" ? "Facebook" : "Google";
        return `
        <li>
          <button type="button" class="saved-account-btn" data-switch-user="${esc(u.id)}">
            <span><strong>${esc(u.fullName)}</strong> • ${providerLabel}</span>
            <span>${u.id === active.id ? "✓ Active" : "Switch"}</span>
          </button>
        </li>
      `;
      })
      .join("");
  }

  // ---------- Event Bindings ----------
  function bindEvents() {
    // Left nav
    document.querySelectorAll(".side-nav .nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    const openBusOpsBtn = document.getElementById("btn-open-bus-ops");
    if (openBusOpsBtn) {
      openBusOpsBtn.addEventListener("click", () => {
        switchView(currentView === "bus-ops" ? "dashboard" : "bus-ops");
      });
    }

    // Top level pill
    document.getElementById("btn-level-cycle").addEventListener("click", () => {
      activeLevel = (activeLevel % 4) + 1;
      if (currentView === "dashboard") renderDashboard();
      else renderHeader();
    });

    document.getElementById("btn-see-all").addEventListener("click", () => switchView("courses"));
    document.getElementById("btn-go-pro").addEventListener("click", () => switchView("courses"));
    document.getElementById("btn-resume-unit").addEventListener("click", (e) => {
      openUnit(e.currentTarget.dataset.unit || 1);
    });
    document.getElementById("dashboard-test-filter").addEventListener("change", renderDashboard);

    // Delegate clicks inside main-content
    document.getElementById("main-content").addEventListener("click", (e) => {
      const unitTrigger = e.target.closest("[data-open-unit]");
      if (unitTrigger) {
        openUnit(unitTrigger.dataset.openUnit);
        return;
      }

      const testTrigger = e.target.closest("[data-open-test]");
      if (testTrigger) {
        activeTestLevel = Number(testTrigger.dataset.openTest);
        activeTestSelections = {};
        activeTestSubmitted = false;
        switchView("achievements");
        return;
      }

      const courseFilter = e.target.closest("[data-course-filter]");
      if (courseFilter) {
        activeCourseFilter = courseFilter.dataset.courseFilter;
        renderCourses();
        return;
      }

      const dirBtn = e.target.closest("[data-translate-dir]");
      if (dirBtn) {
        translateDirection = dirBtn.dataset.translateDir;
        updateTranslatorUI();
        return;
      }

      const sampleChip = e.target.closest("[data-sample-text]");
      if (sampleChip) {
        document.getElementById("translate-input").value = sampleChip.dataset.sampleText;
        document.getElementById("btn-run-translate").click();
        return;
      }

      const testLvlBtn = e.target.closest("[data-test-lvl]");
      if (testLvlBtn) {
        activeTestLevel = Number(testLvlBtn.dataset.testLvl);
        activeTestSelections = {};
        activeTestSubmitted = false;
        renderAchievements();
        return;
      }

      const speakBtn = e.target.closest("[data-speak-text]");
      if (speakBtn) {
        const role = speakBtn.dataset.role;
        const profile = role === "parent" ? parentVoiceProfile : assistantVoiceProfile;
        speakSingleUtterance(speakBtn.dataset.speakText, profile);
        if (speakBtn.dataset.lineIdx !== undefined && currentView === "unit") {
          const lineIdx = Number(speakBtn.dataset.lineIdx);
          updateActiveUserProgress((prog) => {
            const arr = Array.isArray(prog.listenedLines[activeUnitNumber]) ? prog.listenedLines[activeUnitNumber] : [];
            if (!arr.includes(lineIdx)) arr.push(lineIdx);
            prog.listenedLines[activeUnitNumber] = arr;
            syncUnitCompletion(prog, activeUnitNumber);
          });
          renderUnitProgressBadge();
          renderGoals();
        }
        if (speakBtn.dataset.vocabTerm) {
          const term = speakBtn.dataset.vocabTerm;
          updateActiveUserProgress((prog) => {
            if (!prog.learnedVocabTerms.includes(term)) {
              prog.learnedVocabTerms.push(term);
            }
            const uArr = Array.isArray(prog.unitVocabMap[activeUnitNumber]) ? prog.unitVocabMap[activeUnitNumber] : [];
            if (!uArr.includes(term)) uArr.push(term);
            prog.unitVocabMap[activeUnitNumber] = uArr;
            prog.goals.vocabDone = prog.learnedVocabTerms.length;
            syncUnitCompletion(prog, activeUnitNumber);
          });
          renderUnitProgressBadge();
          renderGoals();
        }
        return;
      }

      const saveStepBtn = e.target.closest("[data-save-step]");
      if (saveStepBtn) {
        const key = saveStepBtn.dataset.saveStep;
        const inputEl = document.querySelector(`[data-step-answer="${key}"]`);
        const val = inputEl ? inputEl.value.trim() : "";
        updateActiveUserProgress((prog) => {
          prog.stepAnswers[key] = val;
          if (val) prog.stepChecks[key] = true;
          syncUnitCompletion(prog, activeUnitNumber);
        });
        const card = saveStepBtn.closest(".step-practice-card");
        const checkbox = card?.querySelector(`[data-step-key="${key}"]`);
        const statusEl = card?.querySelector(`[data-step-status="${key}"]`);
        if (val) {
          if (checkbox) checkbox.checked = true;
          card?.classList.add("is-done");
          if (statusEl) statusEl.textContent = "✓ Completed";
        }
        const totalDone = document.querySelectorAll("#practice-steps-list .step-practice-card.is-done").length;
        const practiceNoteEl = document.getElementById("practice-progress-note");
        if (practiceNoteEl) practiceNoteEl.textContent = `${totalDone}/4 done`;
        flashButtonLabel(saveStepBtn, "Saved ✓", "Save Answer");
        renderUnitProgressBadge();
        renderGoals();
        return;
      }

      const copyBtn = e.target.closest("[data-copy-text]");
      if (copyBtn) {
        copyTextToClipboard(copyBtn.dataset.copyText).then((ok) => {
          flashButtonLabel(copyBtn, ok ? "Copied ✓" : "Copy failed", "Copy SMS");
        });
        return;
      }

      if (e.target.id === "btn-submit-quiz") {
        const lvlData = levelsData[activeTestLevel];
        const test = lvlData.end_of_level_test;
        let correct = 0;
        test.multiple_choice.forEach((q) => {
          if (activeTestSelections[q.id] === q.correct) correct++;
        });
        const pct = Math.round((correct / test.multiple_choice.length) * 100);
        activeTestSubmitted = true;
        updateActiveUserProgress((prog) => {
          prog.testScores[activeTestLevel] = Math.max(prog.testScores[activeTestLevel] || 0, pct);
        });
        renderAchievements();
        document.getElementById("quiz-grade-banner").textContent = `Score: ${correct}/${test.multiple_choice.length} (${pct}%)`;
        return;
      }

      if (e.target.id === "btn-reset-quiz") {
        activeTestSelections = {};
        activeTestSubmitted = false;
        renderAchievements();
      }
    });

    document.getElementById("main-content").addEventListener("change", (e) => {
      if (e.target.type === "radio" && e.target.name) {
        activeTestSelections[e.target.name] = e.target.value;
      }
      if (e.target.dataset.stepKey) {
        const key = e.target.dataset.stepKey;
        const checked = e.target.checked;
        updateActiveUserProgress((prog) => {
          prog.stepChecks[key] = checked;
          syncUnitCompletion(prog, activeUnitNumber);
        });
        const card = e.target.closest(".step-practice-card");
        const statusEl = card?.querySelector(`[data-step-status="${key}"]`);
        card?.classList.toggle("is-done", checked);
        if (statusEl) statusEl.textContent = checked ? "✓ Completed" : "";
        const totalDone = document.querySelectorAll("#practice-steps-list .step-practice-card.is-done").length;
        const practiceNoteEl = document.getElementById("practice-progress-note");
        if (practiceNoteEl) practiceNoteEl.textContent = `${totalDone}/4 done`;
        renderUnitProgressBadge();
        renderGoals();
      }
    });

    document.getElementById("main-content").addEventListener("input", (e) => {
      if (e.target.dataset.stepAnswer) {
        const key = e.target.dataset.stepAnswer;
        updateActiveUserProgress((prog) => {
          prog.stepAnswers[key] = e.target.value;
        });
      }
    });

    // Unit Studio controls
    document.getElementById("btn-back-to-courses").addEventListener("click", () => switchView("courses"));
    document.getElementById("btn-play-dialogue").addEventListener("click", playFullDialogue);
    document.getElementById("btn-stop-dialogue").addEventListener("click", stopDialogueAudio);

    document.getElementById("audio-speed-range").addEventListener("input", (e) => {
      audioSpeed = Number(e.target.value);
      document.getElementById("speed-readout").textContent = `${audioSpeed.toFixed(2).replace(/\.00$/, ".0")}x`;
      document.querySelectorAll(".speed-chip").forEach((c) => c.classList.toggle("active", Number(c.dataset.speed) === audioSpeed));
    });

    document.querySelectorAll(".speed-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        audioSpeed = Number(chip.dataset.speed);
        document.getElementById("audio-speed-range").value = String(audioSpeed);
        document.getElementById("speed-readout").textContent = `${audioSpeed}x`;
        document.querySelectorAll(".speed-chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
      });
    });

    document.getElementById("roleplay-mode").addEventListener("change", renderUnitView);

    document.getElementById("assistant-voice-profile").addEventListener("change", (e) => {
      assistantVoiceProfile = e.target.value;
      updateVoiceEngineHint();
    });

    document.getElementById("parent-voice-profile").addEventListener("change", (e) => {
      parentVoiceProfile = e.target.value;
      updateVoiceEngineHint();
    });

    if ("speechSynthesis" in window) {
      window.speechSynthesis.addEventListener("voiceschanged", updateVoiceEngineHint);
    }
    updateVoiceEngineHint();

    document.querySelectorAll(".unit-sub-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeUnitTab = btn.dataset.unitTab;
        renderUnitView();
      });
    });

    document.getElementById("btn-toggle-unit-complete").addEventListener("click", () => {
      updateActiveUserProgress((prog) => {
        const idx = prog.completedUnits.indexOf(activeUnitNumber);
        if (idx === -1) {
          prog.completedUnits.push(activeUnitNumber);
          prog.lastCompletedUnit = activeUnitNumber;
        } else {
          prog.completedUnits.splice(idx, 1);
          if (prog.lastCompletedUnit === activeUnitNumber) {
            prog.lastCompletedUnit = prog.completedUnits[prog.completedUnits.length - 1] || null;
          }
        }
      });
      renderUnitView();
      renderGoals();
    });

    document.getElementById("writing-textarea").addEventListener("input", (e) => {
      updateActiveUserProgress((prog) => {
        prog.writingDrafts[activeUnitNumber] = e.target.value;
        syncUnitCompletion(prog, activeUnitNumber);
      });
      renderUnitProgressBadge();
    });

    document.getElementById("btn-check-writing").addEventListener("click", renderWritingCheck);

    document.getElementById("btn-copy-writing").addEventListener("click", async () => {
      const text = document.getElementById("writing-textarea").value.trim();
      const btn = document.getElementById("btn-copy-writing");
      if (!text) {
        flashButtonLabel(btn, "Empty text", "Copy Text");
        return;
      }
      const ok = await copyTextToClipboard(text);
      flashButtonLabel(btn, ok ? "Copied ✓" : "Copy failed", "Copy Text");
    });

    document.getElementById("btn-toggle-sample").addEventListener("click", () => {
      const box = document.getElementById("writing-sample-box");
      box.hidden = !box.hidden;
    });

    // Messages Bidirectional Translator controls
    document.getElementById("btn-run-translate").addEventListener("click", async () => {
      const inputEl = document.getElementById("translate-input");
      const outputEl = document.getElementById("translate-output");
      const statusEl = document.getElementById("translate-status");
      const text = inputEl.value.trim();
      if (!text) {
        statusEl.textContent = "Please enter text to translate.";
        outputEl.value = "";
        return;
      }
      statusEl.textContent = "Translating...";
      const res = await translateMessage(text, translateDirection);
      outputEl.value = res.translated;
      if (res.mode === "curated") statusEl.textContent = "✓ Translated (Bus phrase bank)";
      else if (res.mode === "online") statusEl.textContent = "✓ Translated";
      else statusEl.textContent = "✓ Translated offline";
    });

    document.getElementById("btn-swap-translate").addEventListener("click", () => {
      const inputEl = document.getElementById("translate-input");
      const outputEl = document.getElementById("translate-output");
      translateDirection = translateDirection === "vi-en" ? "en-vi" : "vi-en";
      const prevOut = outputEl.value.trim();
      if (prevOut) {
        outputEl.value = inputEl.value.trim();
        inputEl.value = prevOut;
      }
      document.getElementById("translate-status").textContent = "";
      updateTranslatorUI();
    });

    document.getElementById("btn-copy-translation").addEventListener("click", async () => {
      const outText = document.getElementById("translate-output").value.trim();
      const btn = document.getElementById("btn-copy-translation");
      if (!outText) {
        document.getElementById("translate-status").textContent = "Nothing to copy yet.";
        return;
      }
      const ok = await copyTextToClipboard(outText);
      flashButtonLabel(btn, ok ? "Copied ✓" : "Copy failed", "Copy Text");
    });

    document.getElementById("btn-speak-translation").addEventListener("click", () => {
      const enText =
        translateDirection === "vi-en"
          ? document.getElementById("translate-output").value.trim()
          : document.getElementById("translate-input").value.trim();
      if (!enText) {
        document.getElementById("translate-status").textContent = "No English text to speak.";
        return;
      }
      speakSingleUtterance(enText, assistantVoiceProfile);
    });

    document.getElementById("btn-clear-translate").addEventListener("click", () => {
      document.getElementById("translate-input").value = "";
      document.getElementById("translate-output").value = "";
      document.getElementById("translate-status").textContent = "";
    });

    // Auth modal (simple Google / Facebook connect)
    document.getElementById("btn-open-auth").addEventListener("click", () => {
      renderSavedAccounts();
      openModal("auth-modal");
    });

    document.querySelectorAll("[data-social-connect]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const provider = btn.dataset.socialConnect;
        authProvider = provider;
        const typedName = document.getElementById("auth-fullname").value.trim();
        const fullName = typedName || (provider === "google" ? "Google Learner" : "Facebook Learner");
        const users = loadUsers();
        const existing = users.find(
          (u) => u.provider === provider && u.fullName.trim().toLowerCase() === fullName.toLowerCase()
        );

        if (existing) {
          localStorage.setItem(ACTIVE_USER_KEY, existing.id);
        } else {
          const newUser = {
            id: `user-${Date.now()}`,
            fullName,
            email: "",
            provider,
            passwordHash: hashPass(`oauth:${provider}:${fullName.toLowerCase()}`),
            progress: createDefaultProgress()
          };
          users.push(newUser);
          saveUsers(users);
          localStorage.setItem(ACTIVE_USER_KEY, newUser.id);
        }

        document.getElementById("auth-fullname").value = "";
        closeModal("auth-modal");
        switchView(currentView);
      });
    });

    document.getElementById("btn-demo-hien").addEventListener("click", () => {
      const users = loadUsers();
      localStorage.setItem(ACTIVE_USER_KEY, users[0].id);
      closeModal("auth-modal");
      switchView(currentView);
    });

    document.getElementById("saved-accounts-list").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-switch-user]");
      if (!btn) return;
      localStorage.setItem(ACTIVE_USER_KEY, btn.dataset.switchUser);
      closeModal("auth-modal");
      switchView(currentView);
    });

    // Goal Modal
    document.getElementById("btn-open-goal-modal").addEventListener("click", () => {
      const g = getActiveUser().progress.goals;
      document.getElementById("input-vocab-goal").value = g.vocabTarget;
      document.getElementById("input-dialogue-goal").value = g.dialogueTarget;
      document.getElementById("input-days-goal").value = g.daysLeft;
      openModal("goal-modal");
    });

    document.getElementById("goal-form").addEventListener("submit", (e) => {
      e.preventDefault();
      updateActiveUserProgress((prog) => {
        prog.goals.vocabTarget = Number(document.getElementById("input-vocab-goal").value) || 100;
        prog.goals.dialogueTarget = Number(document.getElementById("input-dialogue-goal").value) || 5;
        prog.goals.daysLeft = Number(document.getElementById("input-days-goal").value) || 25;
      });
      closeModal("goal-modal");
      renderGoals();
    });

    // Search Modal
    document.getElementById("btn-open-search").addEventListener("click", () => {
      openModal("search-modal");
      document.getElementById("global-search-input").focus();
    });

    document.getElementById("global-search-input").addEventListener("input", (e) => {
      const q = e.target.value.trim().toLowerCase();
      const results = getAllUnits()
        .filter((u) => {
          if (!q) return true;
          const text = `${u.title_en} ${u.title_vi} ${u.vocabulary.map((v) => v.term).join(" ")}`.toLowerCase();
          return text.includes(q);
        })
        .slice(0, 8);

      document.getElementById("global-search-results").innerHTML = results
        .map(
          (u) => `
          <li>
            <button type="button" class="search-result-btn" data-jump-unit="${u.unit_number}">
              <span><strong>Unit ${u.unit_number}:</strong> ${esc(u.title_en)}</span>
              <span>Level ${u.level}</span>
            </button>
          </li>
        `
        )
        .join("");
    });

    document.getElementById("global-search-results").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-jump-unit]");
      if (!btn) return;
      closeModal("search-modal");
      openUnit(btn.dataset.jumpUnit);
    });

    // Settings / Help Modal (with Saved Progress Summary, Export, Import, Reset)
    document.getElementById("btn-open-settings").addEventListener("click", () => {
      const user = getActiveUser();
      const p = user.progress;
      const totalUnits = getAllUnits().length || 21;
      const stepsDone = Object.keys(p.stepChecks || {}).filter((k) => p.stepChecks[k]).length;
      const savedTime = p.lastSavedAt ? new Date(p.lastSavedAt).toLocaleString() : "Not saved yet";

      document.getElementById("info-modal-title").textContent = "Settings & Saved Progress";
      document.getElementById("info-modal-body").innerHTML = `
        <p><strong>Active Learner:</strong> ${esc(user.fullName)}</p>
        <p><strong>Progress Auto-Saved:</strong> ${esc(savedTime)}</p>
        <ul style="margin:8px 0 14px;padding-left:18px;font-size:0.86rem">
          <li>Units Completed: <strong>${p.completedUnits.length} / ${totalUnits}</strong></li>
          <li>Vocabulary Practiced: <strong>${(p.learnedVocabTerms || []).length}</strong> terms</li>
          <li>Dialogues Completed: <strong>${(p.practicedDialogues || []).length}</strong> units</li>
          <li>4-Step Practice Checked: <strong>${stepsDone} / ${totalUnits * 4}</strong> steps</li>
          <li>Last Opened Unit: <strong>Unit ${p.lastOpenedUnit || 1}</strong></li>
        </ul>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          <button type="button" class="btn-outline-pill" id="btn-export-progress">Export Progress (.json)</button>
          <label class="btn-outline-pill" style="display:inline-flex;align-items:center;cursor:pointer">
            Import Progress
            <input type="file" id="input-import-progress" accept=".json,application/json" hidden />
          </label>
          <button type="button" class="btn-outline-pill" id="btn-reset-progress-data" style="border-color:#fca5a5;color:#b91c1c">Reset Progress to 0%</button>
        </div>
        <p id="settings-progress-msg" class="vi-note-sm" style="margin-top:10px"></p>
      `;
      openModal("info-modal");

      document.getElementById("btn-export-progress").addEventListener("click", () => {
        const payload = JSON.stringify({ user: user.fullName, email: user.email, progress: getActiveUser().progress }, null, 2);
        const blob = new Blob([payload], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `ecourse-progress-${user.id}.json`;
        a.click();
        URL.revokeObjectURL(url);
        document.getElementById("settings-progress-msg").textContent = "✓ Progress file exported.";
      });

      document.getElementById("input-import-progress").addEventListener("change", (ev) => {
        const file = ev.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || ""));
            const incoming = parsed.progress || parsed;
            incoming.version = PROGRESS_VERSION;
            updateActiveUserProgress((prog) => {
              Object.assign(prog, normalizeProgress(incoming));
            });
            closeModal("info-modal");
            switchView(currentView);
          } catch (_) {
            document.getElementById("settings-progress-msg").textContent = "Invalid progress JSON file.";
          }
        };
        reader.readAsText(file);
      });

      document.getElementById("btn-reset-progress-data").addEventListener("click", () => {
        updateActiveUserProgress((prog) => {
          Object.assign(prog, createDefaultProgress());
        });
        closeModal("info-modal");
        switchView("dashboard");
      });
    });

    document.getElementById("btn-open-help").addEventListener("click", () => {
      document.getElementById("info-modal-title").textContent = "How to Use ECourse";
      document.getElementById("info-modal-body").innerHTML = `
        <p><strong>1. Audio Practice:</strong> Open any unit and click <em>Play Dialogue</em>. Adjust speed from 0.6x to 1.35x or switch to Roleplay mode.</p>
        <p><strong>2. Bilingual Support:</strong> All UI navigation is in English, while context, dialogue translations, and policy rules include Vietnamese explanations.</p>
        <p><strong>3. Local Google / Facebook Auth:</strong> Click the top-right avatar to register or switch accounts locally.</p>
      `;
      openModal("info-modal");
    });

    // Close modal buttons
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-backdrop:not(#student-modal)").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) bd.hidden = true;
      });
    });
  }

  // ---------- Bootstrap ----------
  async function loadCurriculum() {
    const [idxRes, l1Res, l2Res, l3Res, l4Res, addRes] = await Promise.all([
      fetch("data/curriculum-index.json"),
      fetch("data/level-1.json"),
      fetch("data/level-2.json"),
      fetch("data/level-3.json"),
      fetch("data/level-4.json"),
      fetch("data/curriculum-addons.json")
    ]);
    curriculumIndex = await idxRes.json();
    levelsData[1] = await l1Res.json();
    levelsData[2] = await l2Res.json();
    levelsData[3] = await l3Res.json();
    levelsData[4] = await l4Res.json();
    addonsData = await addRes.json();
  }

  async function init() {
    try {
      await loadCurriculum();
      bindEvents();
      renderDashboard();
    } catch (err) {
      document.getElementById("dashboard-lessons-stack").innerHTML = `
        <div style="padding:20px;background:#fef2f2;border-radius:14px;color:#991b1b">
          <h3>Unable to load ECourse JSON files</h3>
          <p>Please serve this folder over HTTP (for example using <code>serve.ps1</code>) so the browser can load <code>data/</code>.</p>
          <p>You can still use <strong>Live Bus Console</strong> in the sidebar.</p>
          <pre>${esc(err.message)}</pre>
        </div>
      `;
      bindEvents();
    }
  }

  init();
})();
