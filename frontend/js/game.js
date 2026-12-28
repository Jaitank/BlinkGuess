/**
 * Blink Guess — Core Game Loop, Theme Switcher, Animations, Timers, Scoring & Share Card
 */
(() => {
  const BEST_SCORES_KEY = "blink_guess_best_scores_v1";
  const THEME_KEY = "blink_guess_theme";
  const FEEDBACK_MS = 1500;
  const BADGE_PALETTE = [
    ["#6366F1", "#4338CA"],
    ["#EC4899", "#BE185D"],
    ["#06B6D4", "#0E7490"],
  ];

  // Difficulty answer timers (ms) per BRD FR-04
  const ANSWER_TIMER_MS = {
    1: 5000,
    2: 4000,
    3: 3500,
  };

  const DIFF_META = {
    1: { label: "Easy", cls: "easy" },
    2: { label: "Medium", cls: "medium" },
    3: { label: "Hard", cls: "hard" },
  };

  // DOM References
  const el = {
    appShell: document.getElementById("appShell"),
    metaThemeColor: document.getElementById("metaThemeColor"),
    vignetteFlash: document.getElementById("vignetteFlash"),
    fxLayer: document.getElementById("fxLayer"),
    brandHomeBtn: document.getElementById("brandHomeBtn"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    themeSunIcon: document.getElementById("themeSunIcon"),
    themeMoonIcon: document.getElementById("themeMoonIcon"),
    muteToggleBtn: document.getElementById("muteToggleBtn"),
    soundOnIcon: document.getElementById("soundOnIcon"),
    soundOffIcon: document.getElementById("soundOffIcon"),

    hubScreen: document.getElementById("hubScreen"),
    arenaScreen: document.getElementById("arenaScreen"),
    resultScreen: document.getElementById("resultScreen"),

    categoryFilters: document.getElementById("categoryFilters"),
    topicsGrid: document.getElementById("topicsGrid"),
    hubError: document.getElementById("hubError"),
    hubErrorMsg: document.getElementById("hubErrorMsg"),
    retryTopicsBtn: document.getElementById("retryTopicsBtn"),

    exitArenaBtn: document.getElementById("exitArenaBtn"),
    roundCounter: document.getElementById("roundCounter"),
    diffPill: document.getElementById("diffPill"),
    streakBadge: document.getElementById("streakBadge"),
    heartsDisplay: document.getElementById("heartsDisplay"),
    arenaTopicIcon: document.getElementById("arenaTopicIcon"),
    arenaTopicName: document.getElementById("arenaTopicName"),
    liveScore: document.getElementById("liveScore"),
    timerFill: document.getElementById("timerFill"),
    phaseLabel: document.getElementById("phaseLabel"),
    timerText: document.getElementById("timerText"),
    clueCard: document.getElementById("clueCard"),
    clueText: document.getElementById("clueText"),
    blurPrompt: document.getElementById("blurPrompt"),
    skipReadBtn: document.getElementById("skipReadBtn"),
    optionsPanel: document.getElementById("optionsPanel"),
    feedbackBanner: document.getElementById("feedbackBanner"),
    feedbackStatus: document.getElementById("feedbackStatus"),
    feedbackPoints: document.getElementById("feedbackPoints"),
    feedbackFact: document.getElementById("feedbackFact"),
    feedbackProgressFill: document.getElementById("feedbackProgressFill"),

    resultTopicChip: document.getElementById("resultTopicChip"),
    newBestBadge: document.getElementById("newBestBadge"),
    resultPersona: document.getElementById("resultPersona"),
    resultScore: document.getElementById("resultScore"),
    resultAccuracy: document.getElementById("resultAccuracy"),
    resultCorrect: document.getElementById("resultCorrect"),
    resultBestStreak: document.getElementById("resultBestStreak"),
    resultEmojiStrip: document.getElementById("resultEmojiStrip"),
    resultEndReason: document.getElementById("resultEndReason"),
    copyChallengeBtn: document.getElementById("copyChallengeBtn"),
    playAgainBtn: document.getElementById("playAgainBtn"),
    backToTopicsBtn: document.getElementById("backToTopicsBtn"),

    toast: document.getElementById("toast"),
  };

  // App State
  let allTopics = [];
  let activeCategory = "All";
  let rafId = null;
  let feedbackTimeoutId = null;
  let toastTimeoutId = null;
  let session = null;

  // ------------------------------------------------------------------
  // Theme Switching (Light / Dark)
  // ------------------------------------------------------------------

  function getCurrentTheme() {
    return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  }

  function applyTheme(theme, playSound = false) {
    const valid = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", valid);
    if (el.metaThemeColor) {
      el.metaThemeColor.setAttribute("content", valid === "light" ? "#F4F6FB" : "#09090D");
    }
    try {
      localStorage.setItem(THEME_KEY, valid);
    } catch {
      // ignore storage errors
    }

    const isLight = valid === "light";
    el.themeSunIcon.classList.toggle("hidden", isLight);
    el.themeMoonIcon.classList.toggle("hidden", !isLight);
    el.themeToggleBtn.setAttribute("aria-pressed", String(isLight));
    el.themeToggleBtn.setAttribute(
      "aria-label",
      isLight ? "Switch to dark theme" : "Switch to light theme"
    );
    if (playSound) {
      window.BlinkAudio.playThemeToggle(isLight);
    }
  }

  // ------------------------------------------------------------------
  // Helpers & Feedback Effects
  // ------------------------------------------------------------------

  function loadBestScores() {
    try {
      const raw = localStorage.getItem(BEST_SCORES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveBestScore(topicId, score) {
    const scores = loadBestScores();
    const prev = Number(scores[topicId] || 0);
    if (score > prev) {
      scores[topicId] = score;
      try {
        localStorage.setItem(BEST_SCORES_KEY, JSON.stringify(scores));
      } catch {
        // ignore quota errors
      }
      return true;
    }
    return false;
  }

  function setAccent(colorHex) {
    document.documentElement.style.setProperty("--accent", colorHex || "#6366F1");
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimeoutId);
    toastTimeoutId = setTimeout(() => {
      el.toast.classList.remove("show");
    }, 2100);
  }

  function switchScreen(target, viewName) {
    [el.hubScreen, el.arenaScreen, el.resultScreen].forEach((s) =>
      s.classList.toggle("active", s === target)
    );
    el.appShell.setAttribute("data-view", viewName);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function cancelTimers() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (feedbackTimeoutId !== null) {
      clearTimeout(feedbackTimeoutId);
      feedbackTimeoutId = null;
    }
  }

  function computeDisplayMs(clue) {
    const words = clue.trim().split(/\s+/).filter(Boolean).length;
    return Math.min(6000, Math.max(2500, words * 420));
  }

  function getStreakMultiplier(streak) {
    if (streak >= 7) return 3;
    if (streak >= 4) return 2;
    if (streak >= 2) return 1.5;
    return 1;
  }

  function getInitials(label) {
    const cleaned = String(label || "").replace(/[()\-_/+:]/g, " ").trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase() || "?";
  }

  function updateMuteUI() {
    const muted = window.BlinkAudio.isMuted();
    el.muteToggleBtn.setAttribute("aria-pressed", String(muted));
    el.soundOnIcon.classList.toggle("hidden", muted);
    el.soundOffIcon.classList.toggle("hidden", !muted);
  }

  function triggerVignette(variant) {
    el.vignetteFlash.classList.remove("is-correct", "is-wrong");
    void el.vignetteFlash.offsetWidth;
    el.vignetteFlash.classList.add(variant);
    setTimeout(() => {
      el.vignetteFlash.classList.remove(variant);
    }, 580);
  }

  function spawnConfettiBurst(anchorEl, accentHex = "#6366F1", count = 22) {
    if (!anchorEl || !el.fxLayer) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const rect = anchorEl.getBoundingClientRect();
    const originX = rect.left + rect.width / 2;
    const originY = rect.top + rect.height / 2;
    const colors = ["#22C55E", "#4ADE80", "#FACC15", accentHex, "#38BDF8", "#F472B6"];

    for (let i = 0; i < count; i++) {
      const piece = document.createElement("span");
      piece.className = "confetti-piece" + (i % 3 === 0 ? " round" : "");
      piece.style.left = `${originX}px`;
      piece.style.top = `${originY}px`;
      piece.style.background = colors[i % colors.length];

      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const dist = 58 + Math.random() * 88;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 28;
      const rot = (Math.random() - 0.5) * 520;
      const dur = 580 + Math.random() * 260;

      piece.style.setProperty("--dx", `${dx.toFixed(1)}px`);
      piece.style.setProperty("--dy", `${dy.toFixed(1)}px`);
      piece.style.setProperty("--rot", `${rot.toFixed(0)}deg`);
      piece.style.setProperty("--dur", `${dur.toFixed(0)}ms`);

      el.fxLayer.appendChild(piece);
      setTimeout(() => piece.remove(), dur + 60);
    }
  }

  function spawnFloatingText(anchorEl, text, variant = "correct") {
    if (!anchorEl || !el.fxLayer) return;
    const rect = anchorEl.getBoundingClientRect();
    const badge = document.createElement("span");
    badge.className = `floating-fx ${variant}`;
    badge.textContent = text;
    badge.style.left = `${rect.left + rect.width / 2}px`;
    badge.style.top = `${rect.top + rect.height * 0.35}px`;
    el.fxLayer.appendChild(badge);
    setTimeout(() => badge.remove(), 1000);
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = String(str ?? "");
    return div.innerHTML;
  }

  // ------------------------------------------------------------------
  // Hub Screen
  // ------------------------------------------------------------------

  function renderSkeletons() {
    el.topicsGrid.innerHTML = Array.from({ length: 10 })
      .map(() => `<div class="skeleton-card" aria-hidden="true"></div>`)
      .join("");
  }

  function renderTopics() {
    const bestScores = loadBestScores();
    const filtered =
      activeCategory === "All"
        ? allTopics
        : allTopics.filter((t) => t.category === activeCategory);

    if (!filtered.length) {
      el.topicsGrid.innerHTML = "";
      el.hubError.classList.remove("hidden");
      el.hubErrorMsg.textContent = "No active topics in this category yet.";
      return;
    }

    el.hubError.classList.add("hidden");
    el.topicsGrid.innerHTML = "";

    filtered.forEach((topic) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "topic-card" + (topic.question_count === 0 ? " disabled" : "");
      btn.style.setProperty("--card-accent", topic.accent);
      btn.disabled = topic.question_count === 0;

      const best = Number(bestScores[topic.id] || 0);
      const bestLabel = best > 0 ? `Best ${best}` : "New";

      btn.innerHTML = `
        <div class="topic-card-top">
          <span class="topic-icon">${topic.icon}</span>
          <span class="topic-count">${topic.question_count} Qs</span>
        </div>
        <div class="topic-name">${escapeHtml(topic.name)}</div>
        <div class="topic-meta-bottom">
          <span>${escapeHtml(topic.category)}</span>
          <span class="topic-best">${bestLabel}</span>
        </div>
      `;

      btn.addEventListener("click", () => {
        window.BlinkAudio.unlock();
        window.BlinkAudio.playTap();
        startTopicSession(topic.id);
      });

      el.topicsGrid.appendChild(btn);
    });
  }

  async function fetchTopics() {
    renderSkeletons();
    el.hubError.classList.add("hidden");
    try {
      const data = await window.BlinkAPI.getTopics({ activeOnly: true });
      allTopics = data.topics || [];
      renderTopics();
    } catch (err) {
      el.topicsGrid.innerHTML = "";
      el.hubError.classList.remove("hidden");
      el.hubErrorMsg.textContent = err.message || "Failed to load topics from server.";
    }
  }

  // ------------------------------------------------------------------
  // Arena Screen — Game Loop
  // ------------------------------------------------------------------

  async function startTopicSession(topicId) {
    cancelTimers();
    try {
      const data = await window.BlinkAPI.getSession(topicId);
      if (!data.questions || !data.questions.length) {
        showToast("No active questions in this topic.");
        return;
      }

      session = {
        topic: data.topic,
        questions: data.questions,
        index: 0,
        score: 0,
        hearts: 3,
        streak: 0,
        bestStreak: 0,
        correctCount: 0,
        outcomes: [],
        phase: "idle",
        guessEndsAt: 0,
        guessDurationMs: 0,
        lastTickSec: null,
        endReason: "",
      };

      setAccent(session.topic.accent);
      el.arenaTopicIcon.textContent = session.topic.icon;
      el.arenaTopicName.textContent = session.topic.name;

      switchScreen(el.arenaScreen, "arena");
      startRound();
    } catch (err) {
      showToast(err.message || "Could not start game session.");
    }
  }

  function updateHud({ lostHeartIndex = -1, scoreBumped = false } = {}) {
    const total = session.questions.length;
    el.roundCounter.textContent = `${Math.min(session.index + 1, total)}/${total}`;

    const q = session.questions[session.index];
    const diff = DIFF_META[q.difficulty] || DIFF_META[1];
    el.diffPill.textContent = diff.label;
    el.diffPill.className = `diff-pill ${diff.cls}`;

    const mult = getStreakMultiplier(session.streak);
    el.streakBadge.textContent = `${mult}×`;
    el.streakBadge.className = "streak-badge";
    if (mult >= 2) el.streakBadge.classList.add("fire");
    else if (mult >= 1.5) el.streakBadge.classList.add("hot");

    el.heartsDisplay.setAttribute("aria-label", `${session.hearts} hearts remaining`);
    el.heartsDisplay.innerHTML = Array.from({ length: 3 })
      .map((_, i) => {
        if (i === lostHeartIndex) return `<span class="heart breaking">♥</span>`;
        return `<span class="heart ${i < session.hearts ? "alive" : "lost"}">♥</span>`;
      })
      .join("");

    el.liveScore.textContent = session.score.toLocaleString();
    if (scoreBumped) {
      el.liveScore.classList.remove("bump");
      void el.liveScore.offsetWidth;
      el.liveScore.classList.add("bump");
      setTimeout(() => el.liveScore.classList.remove("bump"), 360);
    }
  }

  function setTimerBar(ratio, msLeft, mode) {
    const clamped = Math.max(0, Math.min(1, ratio));
    el.timerFill.style.transform = `scaleX(${clamped})`;
    el.timerFill.classList.remove("warn", "danger");
    if (mode === "guess") {
      if (clamped < 0.25) el.timerFill.classList.add("danger");
      else if (clamped < 0.45) el.timerFill.classList.add("warn");
    }
    el.timerText.textContent = `${Math.max(0, msLeft / 1000).toFixed(1)}s`;
  }

  function startRound() {
    cancelTimers();
    const q = session.questions[session.index];
    session.phase = "read";
    session.lastTickSec = null;

    updateHud();

    el.clueCard.classList.remove("blurred", "revealed-soft");
    el.clueText.textContent = q.clue;
    el.blurPrompt.classList.add("hidden");
    el.skipReadBtn.classList.remove("hidden");

    el.optionsPanel.classList.add("hidden");
    el.optionsPanel.innerHTML = "";
    el.feedbackBanner.classList.add("hidden");
    el.phaseLabel.textContent = "READ THE CLUE";

    const displayMs = computeDisplayMs(q.clue);
    const startTs = performance.now();

    function tickRead(now) {
      if (!session || session.phase !== "read") return;
      const elapsed = now - startTs;
      const remaining = displayMs - elapsed;
      if (remaining <= 0) {
        setTimerBar(0, 0, "read");
        enterGuessPhase();
        return;
      }
      setTimerBar(remaining / displayMs, remaining, "read");
      rafId = requestAnimationFrame(tickRead);
    }

    rafId = requestAnimationFrame(tickRead);
  }

  function enterGuessPhase() {
    if (!session || session.phase !== "read") return;
    cancelTimers();

    const q = session.questions[session.index];
    session.phase = "guess";

    window.BlinkAudio.playBlur();

    el.clueCard.classList.add("blurred");
    el.blurPrompt.classList.remove("hidden");
    el.skipReadBtn.classList.add("hidden");
    el.phaseLabel.textContent = "TAP YOUR GUESS";

    el.optionsPanel.innerHTML = "";
    q.options.forEach((optText, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn";
      btn.dataset.index = String(idx);

      const [c1, c2] = BADGE_PALETTE[idx % BADGE_PALETTE.length];
      btn.innerHTML = `
        <span class="option-key">${idx + 1}</span>
        <span class="option-status-icon" aria-hidden="true"></span>
        <span class="option-badge" style="background: linear-gradient(135deg, ${c1}, ${c2});">
          ${escapeHtml(getInitials(optText))}
        </span>
        <span class="option-text">${escapeHtml(optText)}</span>
      `;

      btn.addEventListener("click", () => handleGuess(idx));
      el.optionsPanel.appendChild(btn);
    });
    el.optionsPanel.classList.remove("hidden");

    const answerMs = ANSWER_TIMER_MS[q.difficulty] || 4000;
    session.guessDurationMs = answerMs;
    const startTs = performance.now();
    session.guessEndsAt = startTs + answerMs;
    session.lastTickSec = Math.ceil(answerMs / 1000);

    function tickGuess(now) {
      if (!session || session.phase !== "guess") return;
      const remaining = session.guessEndsAt - now;
      if (remaining <= 0) {
        setTimerBar(0, 0, "guess");
        handleGuess(-1);
        return;
      }

      setTimerBar(remaining / answerMs, remaining, "guess");

      const secCeil = Math.ceil(remaining / 1000);
      if (secCeil <= 2 && secCeil < session.lastTickSec) {
        session.lastTickSec = secCeil;
        window.BlinkAudio.playTick(secCeil === 1);
      }

      rafId = requestAnimationFrame(tickGuess);
    }

    rafId = requestAnimationFrame(tickGuess);
  }

  function handleGuess(selectedIndex) {
    if (!session || session.phase !== "guess") return;
    const remainingMs = Math.max(0, session.guessEndsAt - performance.now());
    cancelTimers();
    session.phase = "feedback";

    const q = session.questions[session.index];
    const isTimeout = selectedIndex === -1;
    const isCorrect = selectedIndex === q.answer_index;

    const buttons = Array.from(el.optionsPanel.querySelectorAll(".option-btn"));
    buttons.forEach((btn, idx) => {
      btn.disabled = true;
      const iconEl = btn.querySelector(".option-status-icon");
      if (idx === q.answer_index) {
        btn.classList.add("correct");
        btn.classList.add(isCorrect ? "picked" : "reveal-only");
        if (iconEl) iconEl.textContent = "✓";
      } else if (idx === selectedIndex && !isCorrect) {
        btn.classList.add("wrong");
        if (iconEl) iconEl.textContent = "✕";
      } else {
        btn.classList.add("dimmed");
      }
    });

    el.blurPrompt.classList.add("hidden");
    el.clueCard.classList.remove("blurred");
    el.clueCard.classList.add("revealed-soft");

    if (isCorrect) {
      const mult = getStreakMultiplier(session.streak);
      const secondsLeft = remainingMs / 1000;
      const basePoints = Math.round(100 * mult);
      const speedBonus = Math.floor(secondsLeft * 20);
      const earned = basePoints + speedBonus;

      session.score += earned;
      session.streak += 1;
      session.bestStreak = Math.max(session.bestStreak, session.streak);
      session.correctCount += 1;
      session.outcomes.push("🟩");

      const pickedBtn = buttons[selectedIndex];
      window.BlinkAudio.playCorrect(session.streak);
      triggerVignette("is-correct");
      spawnConfettiBurst(pickedBtn, session.topic.accent, session.streak >= 3 ? 30 : 22);
      spawnFloatingText(pickedBtn, `+${earned}`, "correct");

      el.feedbackBanner.className = "feedback-banner is-correct";
      el.feedbackStatus.textContent = mult > 1 ? `Correct! (${mult}× Streak)` : "Correct!";
      el.feedbackPoints.textContent = `+${basePoints} + ${speedBonus} speed = +${earned}`;
      updateHud({ scoreBumped: true });
    } else {
      const lostIdx = session.hearts - 1;
      session.hearts = Math.max(0, session.hearts - 1);
      session.streak = 0;
      session.outcomes.push("🟥");

      if (isTimeout) {
        window.BlinkAudio.playTimeout();
        spawnFloatingText(el.clueCard, "TIME'S UP! −1 ♥", "wrong");
      } else {
        window.BlinkAudio.playWrong();
        spawnFloatingText(buttons[selectedIndex], "−1 ♥", "wrong");
      }

      triggerVignette("is-wrong");

      el.arenaScreen.classList.remove("arena-shake");
      void el.arenaScreen.offsetWidth;
      el.arenaScreen.classList.add("arena-shake");

      el.feedbackBanner.className = "feedback-banner is-wrong";
      el.feedbackStatus.textContent = isTimeout ? "Time's up! -1 ♥" : "Wrong! -1 ♥";
      el.feedbackPoints.textContent = `Ans: ${q.options[q.answer_index]}`;
      updateHud({ lostHeartIndex: lostIdx });
    }

    el.feedbackFact.textContent = q.fun_fact || "";
    el.feedbackBanner.classList.remove("hidden");

    el.feedbackProgressFill.style.transition = "none";
    el.feedbackProgressFill.style.transform = "scaleX(1)";
    requestAnimationFrame(() => {
      el.feedbackProgressFill.style.transition = `transform ${FEEDBACK_MS}ms linear`;
      el.feedbackProgressFill.style.transform = "scaleX(0)";
    });

    feedbackTimeoutId = setTimeout(() => {
      el.arenaScreen.classList.remove("arena-shake");
      const outOfHearts = session.hearts <= 0;
      const doneRounds = session.index + 1 >= session.questions.length;

      if (outOfHearts) {
        session.endReason = "Out of hearts!";
        finishSession();
      } else if (doneRounds) {
        session.endReason = "All 10 rounds completed!";
        finishSession();
      } else {
        session.index += 1;
        startRound();
      }
    }, FEEDBACK_MS);
  }

  // ------------------------------------------------------------------
  // Result Screen & Share Card
  // ------------------------------------------------------------------

  function finishSession() {
    cancelTimers();
    session.phase = "done";

    const played = session.outcomes.length;
    const accuracy = played > 0 ? Math.round((session.correctCount / played) * 100) : 0;

    let persona = session.topic.title_low;
    if (accuracy >= 80) persona = session.topic.title_high;
    else if (accuracy >= 50) persona = session.topic.title_mid;

    const isNewBest = saveBestScore(session.topic.id, session.score);
    window.BlinkAudio.playFinish(isNewBest || accuracy >= 80);

    el.resultTopicChip.textContent = `${session.topic.icon} ${session.topic.name}`;
    el.newBestBadge.classList.toggle("hidden", !isNewBest);
    el.resultPersona.textContent = persona;
    el.resultScore.textContent = session.score.toLocaleString();
    el.resultAccuracy.textContent = `${accuracy}%`;
    el.resultCorrect.textContent = `${session.correctCount}/${session.questions.length}`;
    el.resultBestStreak.textContent = `${session.bestStreak}`;
    el.resultEmojiStrip.textContent = session.outcomes.join("");
    el.resultEndReason.textContent = session.endReason;

    session.summary = { accuracy, persona };
    switchScreen(el.resultScreen, "result");

    if (isNewBest || accuracy >= 80) {
      setTimeout(() => {
        spawnConfettiBurst(el.resultScore, session.topic.accent, 28);
      }, 180);
    }
  }

  function buildShareText() {
    if (!session) return "";
    const { accuracy, persona } = session.summary || { accuracy: 0, persona: "" };
    return [
      `⚡ Blink Guess — ${session.topic.icon} ${session.topic.name}`,
      `${session.outcomes.join("")}`,
      `Score: ${session.score} pts | Accuracy: ${accuracy}% | Streak: ${session.bestStreak}`,
      `Rank: ${persona}`,
      `Beat my score!`,
    ].join("\n");
  }

  async function copyChallenge() {
    window.BlinkAudio.playTap();
    const text = buildShareText();
    try {
      await navigator.clipboard.writeText(text);
      showToast("Challenge copied — paste on WhatsApp!");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        showToast("Challenge copied!");
      } catch {
        showToast("Could not copy automatically.");
      }
      document.body.removeChild(ta);
    }
  }

  function goHome() {
    cancelTimers();
    session = null;
    setAccent("#6366F1");
    renderTopics();
    switchScreen(el.hubScreen, "hub");
  }

  // ------------------------------------------------------------------
  // Event Wiring + Desktop Keyboard Shortcuts
  // ------------------------------------------------------------------

  el.brandHomeBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    goHome();
  });

  el.themeToggleBtn.addEventListener("click", () => {
    window.BlinkAudio.unlock();
    const next = getCurrentTheme() === "light" ? "dark" : "light";
    applyTheme(next, true);
  });

  el.muteToggleBtn.addEventListener("click", () => {
    window.BlinkAudio.toggleMute();
    updateMuteUI();
  });

  el.categoryFilters.addEventListener("click", (e) => {
    const pill = e.target.closest(".pill");
    if (!pill) return;
    window.BlinkAudio.unlock();
    window.BlinkAudio.playTap();
    activeCategory = pill.dataset.category;
    el.categoryFilters
      .querySelectorAll(".pill")
      .forEach((p) => p.classList.toggle("active", p === pill));
    renderTopics();
  });

  el.retryTopicsBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    fetchTopics();
  });

  el.exitArenaBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    goHome();
  });

  el.skipReadBtn.addEventListener("click", () => {
    window.BlinkAudio.unlock();
    enterGuessPhase();
  });

  el.copyChallengeBtn.addEventListener("click", copyChallenge);

  el.playAgainBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    if (session && session.topic) {
      startTopicSession(session.topic.id);
    } else {
      goHome();
    }
  });

  el.backToTopicsBtn.addEventListener("click", () => {
    window.BlinkAudio.playTap();
    goHome();
  });

  document.addEventListener("keydown", (e) => {
    if (!session) return;
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;

    if (session.phase === "read" && (e.code === "Space" || e.key === "Enter")) {
      e.preventDefault();
      window.BlinkAudio.unlock();
      enterGuessPhase();
    } else if (session.phase === "guess" && ["1", "2", "3"].includes(e.key)) {
      e.preventDefault();
      window.BlinkAudio.unlock();
      handleGuess(Number(e.key) - 1);
    }
  });

  // Boot
  applyTheme(getCurrentTheme(), false);
  updateMuteUI();
  fetchTopics();
})();
