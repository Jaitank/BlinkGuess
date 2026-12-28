/**
 * Blink Guess — Admin CMS Dashboard Logic
 */
(() => {
  const TOKEN_KEY = "blink_guess_admin_token";
  const DIFF_LABELS = { 1: "Easy", 2: "Medium", 3: "Hard" };

  let authToken = "";
  try {
    authToken = sessionStorage.getItem(TOKEN_KEY) || "";
  } catch {
    authToken = "";
  }

  let topics = [];
  let currentTab = "questions";
  let currentPage = 1;
  let totalPages = 1;
  let searchDebounce = null;
  let editingQuestionId = null;
  let editingTopicId = null;
  let toastTimer = null;

  const el = {
    authGate: document.getElementById("authGate"),
    authForm: document.getElementById("authForm"),
    pinInput: document.getElementById("pinInput"),
    authError: document.getElementById("authError"),
    adminShell: document.getElementById("adminShell"),

    statTopics: document.getElementById("statTopics"),
    statQuestions: document.getElementById("statQuestions"),
    statDiffMix: document.getElementById("statDiffMix"),

    exportBtn: document.getElementById("exportBtn"),
    openImportBtn: document.getElementById("openImportBtn"),
    resetSeedBtn: document.getElementById("resetSeedBtn"),
    logoutBtn: document.getElementById("logoutBtn"),

    tabs: document.querySelectorAll(".tab"),
    questionsPanel: document.getElementById("questionsPanel"),
    topicsPanel: document.getElementById("topicsPanel"),
    newQuestionBtn: document.getElementById("newQuestionBtn"),
    newTopicBtn: document.getElementById("newTopicBtn"),

    searchInput: document.getElementById("searchInput"),
    filterTopic: document.getElementById("filterTopic"),
    filterDifficulty: document.getElementById("filterDifficulty"),
    filterStatus: document.getElementById("filterStatus"),
    questionsTbody: document.getElementById("questionsTbody"),
    paginationInfo: document.getElementById("paginationInfo"),
    pageIndicator: document.getElementById("pageIndicator"),
    prevPageBtn: document.getElementById("prevPageBtn"),
    nextPageBtn: document.getElementById("nextPageBtn"),

    topicsTbody: document.getElementById("topicsTbody"),

    questionModal: document.getElementById("questionModal"),
    questionModalTitle: document.getElementById("questionModalTitle"),
    questionForm: document.getElementById("questionForm"),
    qIdInput: document.getElementById("qIdInput"),
    qTopicInput: document.getElementById("qTopicInput"),
    qDiffInput: document.getElementById("qDiffInput"),
    qClueInput: document.getElementById("qClueInput"),
    qClueCount: document.getElementById("qClueCount"),
    qOpt0: document.getElementById("qOpt0"),
    qOpt1: document.getElementById("qOpt1"),
    qOpt2: document.getElementById("qOpt2"),
    qFactInput: document.getElementById("qFactInput"),
    qSourceInput: document.getElementById("qSourceInput"),
    qActiveInput: document.getElementById("qActiveInput"),
    questionFormError: document.getElementById("questionFormError"),

    topicModal: document.getElementById("topicModal"),
    topicModalTitle: document.getElementById("topicModalTitle"),
    topicForm: document.getElementById("topicForm"),
    tIdInput: document.getElementById("tIdInput"),
    tNameInput: document.getElementById("tNameInput"),
    tCategoryInput: document.getElementById("tCategoryInput"),
    tIconInput: document.getElementById("tIconInput"),
    tAccentPicker: document.getElementById("tAccentPicker"),
    tAccentHex: document.getElementById("tAccentHex"),
    tTitleLow: document.getElementById("tTitleLow"),
    tTitleMid: document.getElementById("tTitleMid"),
    tTitleHigh: document.getElementById("tTitleHigh"),
    tActiveInput: document.getElementById("tActiveInput"),
    topicFormError: document.getElementById("topicFormError"),

    importModal: document.getElementById("importModal"),
    importFileInput: document.getElementById("importFileInput"),
    importJsonInput: document.getElementById("importJsonInput"),
    importReport: document.getElementById("importReport"),
    runImportBtn: document.getElementById("runImportBtn"),

    toast: document.getElementById("adminToast"),
  };

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = String(str ?? "");
    return div.innerHTML;
  }

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2400);
  }

  function setToken(token) {
    authToken = token;
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore
    }
  }

  function showAuthGate(errorMsg = "") {
    el.adminShell.classList.add("hidden");
    el.authGate.classList.remove("hidden");
    if (errorMsg) {
      el.authError.textContent = errorMsg;
      el.authError.classList.remove("hidden");
    } else {
      el.authError.classList.add("hidden");
    }
    el.pinInput.focus();
  }

  function showDashboard() {
    el.authGate.classList.add("hidden");
    el.adminShell.classList.remove("hidden");
  }

  async function apiFetch(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (authToken) headers["X-Admin-Token"] = authToken;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    const res = await fetch(path, {
      ...options,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const isJson = (res.headers.get("content-type") || "").includes("application/json");
    const data = isJson ? await res.json() : await res.text();

    if (res.status === 401 && path !== "/api/admin/auth") {
      setToken("");
      showAuthGate("Session expired. Please enter your PIN again.");
      throw new Error("Unauthorized");
    }

    if (!res.ok && res.status !== 207) {
      const msg = isJson && data
        ? (data.details ? data.details.join(" ") : data.error || `HTTP ${res.status}`)
        : `HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return { status: res.status, data };
  }

  // ------------------------------------------------------------------
  // Data Loading
  // ------------------------------------------------------------------

  async function refreshAll() {
    await Promise.all([loadStats(), loadTopics()]);
    await loadQuestions(currentPage);
  }

  async function loadStats() {
    const { data } = await apiFetch("/api/admin/stats");
    el.statTopics.textContent = `${data.topics_active} / ${data.topics_total}`;
    el.statQuestions.textContent = `${data.questions_active} / ${data.questions_total}`;
    const d = data.by_difficulty || {};
    el.statDiffMix.textContent = `${d["1"] || 0} / ${d["2"] || 0} / ${d["3"] || 0}`;
  }

  async function loadTopics() {
    const { data } = await apiFetch("/api/topics?active_only=false");
    topics = data.topics || [];
    populateTopicSelects();
    renderTopicsTable();
  }

  function populateTopicSelects() {
    const prevFilter = el.filterTopic.value;
    const prevModal = el.qTopicInput.value;

    el.filterTopic.innerHTML = `<option value="">All Topics</option>`;
    el.qTopicInput.innerHTML = "";

    topics.forEach((t) => {
      const opt1 = document.createElement("option");
      opt1.value = t.id;
      opt1.textContent = `${t.icon} ${t.name}`;
      el.filterTopic.appendChild(opt1);

      const opt2 = document.createElement("option");
      opt2.value = t.id;
      opt2.textContent = `${t.icon} ${t.name}`;
      el.qTopicInput.appendChild(opt2);
    });

    if (prevFilter) el.filterTopic.value = prevFilter;
    if (prevModal) el.qTopicInput.value = prevModal;
  }

  function getTopicById(id) {
    return topics.find((t) => t.id === id);
  }

  async function loadQuestions(page = 1) {
    currentPage = page;
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("per_page", "20");
    if (el.filterTopic.value) params.set("topic_id", el.filterTopic.value);
    if (el.filterDifficulty.value) params.set("difficulty", el.filterDifficulty.value);
    if (el.filterStatus.value) params.set("is_active", el.filterStatus.value);
    if (el.searchInput.value.trim()) params.set("q", el.searchInput.value.trim());

    const { data } = await apiFetch(`/api/admin/questions?${params.toString()}`);
    totalPages = data.total_pages || 1;
    renderQuestionsTable(data.items || []);

    const start = data.total ? (data.page - 1) * data.per_page + 1 : 0;
    const end = Math.min(data.page * data.per_page, data.total);
    el.paginationInfo.textContent = data.total
      ? `Showing ${start}–${end} of ${data.total} questions`
      : "0 questions matched";
    el.pageIndicator.textContent = `Page ${data.page} / ${totalPages}`;
    el.prevPageBtn.disabled = data.page <= 1;
    el.nextPageBtn.disabled = data.page >= totalPages;
  }

  // ------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------

  function renderQuestionsTable(items) {
    if (!items.length) {
      el.questionsTbody.innerHTML = `<tr><td colspan="6" class="empty-cell">No questions found. Try clearing filters or add a new question.</td></tr>`;
      return;
    }

    el.questionsTbody.innerHTML = "";
    items.forEach((q) => {
      const tr = document.createElement("tr");
      const topic = getTopicById(q.topic_id);
      const topicLabel = topic ? `${topic.icon} ${topic.name}` : q.topic_id;

      const optionsHtml = q.options
        .map(
          (opt, idx) =>
            `<span class="opt-mini ${idx === q.answer_index ? "is-answer" : ""}">${idx === q.answer_index ? "✓ " : ""}${escapeHtml(opt)}</span>`
        )
        .join("");

      tr.innerHTML = `
        <td><span class="id-pill">${escapeHtml(q.id)}</span></td>
        <td><span class="topic-badge">${escapeHtml(topicLabel)}</span></td>
        <td><span class="diff-chip diff-${q.difficulty}">${DIFF_LABELS[q.difficulty] || q.difficulty}</span></td>
        <td class="clue-cell">
          <div class="clue-text">${escapeHtml(q.clue)}</div>
          <div class="options-mini">${optionsHtml}</div>
        </td>
        <td>
          <button type="button" class="status-toggle ${q.is_active ? "active" : "inactive"}" data-action="toggle">
            ${q.is_active ? "Active" : "Archived"}
          </button>
        </td>
        <td class="col-actions">
          <div class="row-actions">
            <button type="button" class="btn btn-secondary btn-xs" data-action="edit">Edit</button>
            <button type="button" class="btn btn-ghost btn-xs" data-action="duplicate">Dup</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-action="delete">Del</button>
          </div>
        </td>
      `;

      tr.querySelector('[data-action="toggle"]').addEventListener("click", () => toggleQuestionActive(q));
      tr.querySelector('[data-action="edit"]').addEventListener("click", () => openQuestionModal(q, false));
      tr.querySelector('[data-action="duplicate"]').addEventListener("click", () => openQuestionModal(q, true));
      tr.querySelector('[data-action="delete"]').addEventListener("click", () => deleteQuestion(q));
      el.questionsTbody.appendChild(tr);
    });
  }

  function renderTopicsTable() {
    if (!topics.length) {
      el.topicsTbody.innerHTML = `<tr><td colspan="7" class="empty-cell">No topics yet. Create one to begin.</td></tr>`;
      return;
    }

    el.topicsTbody.innerHTML = "";
    topics.forEach((t) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>
          <span class="topic-badge">
            <span class="swatch" style="background:${escapeHtml(t.accent)}"></span>
            <span>${t.icon}</span>
            <strong>${escapeHtml(t.name)}</strong>
          </span>
        </td>
        <td><span class="id-pill">${escapeHtml(t.id)}</span></td>
        <td>${escapeHtml(t.category)}</td>
        <td><strong>${t.question_count}</strong> <span style="color:var(--text-dim)">/ ${t.total_question_count}</span></td>
        <td class="titles-cell">${escapeHtml(t.title_low)} / ${escapeHtml(t.title_mid)} / ${escapeHtml(t.title_high)}</td>
        <td>
          <button type="button" class="status-toggle ${t.is_active ? "active" : "inactive"}" data-action="toggle">
            ${t.is_active ? "Active" : "Archived"}
          </button>
        </td>
        <td class="col-actions">
          <div class="row-actions">
            <button type="button" class="btn btn-secondary btn-xs" data-action="edit">Edit</button>
            <button type="button" class="btn btn-danger-outline btn-xs" data-action="delete">Del</button>
          </div>
        </td>
      `;

      tr.querySelector('[data-action="toggle"]').addEventListener("click", () => toggleTopicActive(t));
      tr.querySelector('[data-action="edit"]').addEventListener("click", () => openTopicModal(t));
      tr.querySelector('[data-action="delete"]').addEventListener("click", () => deleteTopic(t));
      el.topicsTbody.appendChild(tr);
    });
  }

  // ------------------------------------------------------------------
  // Modals
  // ------------------------------------------------------------------

  function openModal(modal) {
    modal.classList.remove("hidden");
  }

  function closeModal(modal) {
    modal.classList.add("hidden");
  }

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.close;
      closeModal(document.getElementById(id));
    });
  });

  function updateClueCount() {
    const len = el.qClueInput.value.trim().length;
    el.qClueCount.textContent = `${len} / 180`;
    el.qClueCount.classList.toggle("invalid", len > 0 && (len < 10 || len > 180));
  }

  function openQuestionModal(q = null, duplicate = false) {
    el.questionFormError.classList.add("hidden");
    if (q && !duplicate) {
      editingQuestionId = q.id;
      el.questionModalTitle.textContent = `Edit Question (${q.id})`;
      el.qIdInput.value = q.id;
      el.qIdInput.disabled = true;
    } else {
      editingQuestionId = null;
      el.questionModalTitle.textContent = duplicate ? "Duplicate Question" : "New Question";
      el.qIdInput.value = "";
      el.qIdInput.disabled = false;
    }

    el.qTopicInput.value = q ? q.topic_id : (el.filterTopic.value || (topics[0] && topics[0].id) || "");
    el.qDiffInput.value = q ? String(q.difficulty) : "1";
    el.qClueInput.value = q ? q.clue : "";
    el.qOpt0.value = q ? q.options[0] : "";
    el.qOpt1.value = q ? q.options[1] : "";
    el.qOpt2.value = q ? q.options[2] : "";
    const ansIdx = q ? q.answer_index : 0;
    const radio = el.questionForm.querySelector(`input[name="qAnswer"][value="${ansIdx}"]`);
    if (radio) radio.checked = true;
    el.qFactInput.value = q ? q.fun_fact || "" : "";
    el.qSourceInput.value = q && !duplicate ? q.source || "admin" : "admin";
    el.qActiveInput.checked = q ? Boolean(q.is_active) : true;
    updateClueCount();

    openModal(el.questionModal);
  }

  function openTopicModal(t = null) {
    el.topicFormError.classList.add("hidden");
    if (t) {
      editingTopicId = t.id;
      el.topicModalTitle.textContent = `Edit Topic (${t.id})`;
      el.tIdInput.value = t.id;
      el.tIdInput.disabled = true;
    } else {
      editingTopicId = null;
      el.topicModalTitle.textContent = "New Topic";
      el.tIdInput.value = "";
      el.tIdInput.disabled = false;
    }

    el.tNameInput.value = t ? t.name : "";
    el.tCategoryInput.value = t ? t.category : "Entertainment";
    el.tIconInput.value = t ? t.icon : "🎯";
    const accent = t ? t.accent : "#6366F1";
    el.tAccentHex.value = accent;
    el.tAccentPicker.value = /^#[0-9A-Fa-f]{6}$/.test(accent) ? accent : "#6366F1";
    el.tTitleLow.value = t ? t.title_low : "";
    el.tTitleMid.value = t ? t.title_mid : "";
    el.tTitleHigh.value = t ? t.title_high : "";
    el.tActiveInput.checked = t ? Boolean(t.is_active) : true;

    openModal(el.topicModal);
  }

  // ------------------------------------------------------------------
  // CRUD Actions
  // ------------------------------------------------------------------

  async function toggleQuestionActive(q) {
    try {
      await apiFetch(`/api/admin/questions/${encodeURIComponent(q.id)}`, {
        method: "PUT",
        body: { is_active: q.is_active ? 0 : 1 },
      });
      showToast(q.is_active ? "Question archived" : "Question activated");
      await Promise.all([loadStats(), loadTopics(), loadQuestions(currentPage)]);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteQuestion(q) {
    if (!confirm(`Delete question '${q.id}'? This cannot be undone.`)) return;
    try {
      await apiFetch(`/api/admin/questions/${encodeURIComponent(q.id)}`, { method: "DELETE" });
      showToast(`Deleted ${q.id}`);
      await Promise.all([loadStats(), loadTopics(), loadQuestions(currentPage)]);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function toggleTopicActive(t) {
    try {
      await apiFetch(`/api/admin/topics/${encodeURIComponent(t.id)}`, {
        method: "PUT",
        body: { is_active: t.is_active ? 0 : 1 },
      });
      showToast(t.is_active ? `Archived ${t.name}` : `Activated ${t.name}`);
      await Promise.all([loadStats(), loadTopics()]);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function deleteTopic(t) {
    if (!confirm(`Delete topic '${t.name}' (${t.id})?`)) return;
    try {
      await apiFetch(`/api/admin/topics/${encodeURIComponent(t.id)}`, { method: "DELETE" });
      showToast(`Deleted topic ${t.name}`);
      await Promise.all([loadStats(), loadTopics(), loadQuestions(1)]);
    } catch (err) {
      showToast(err.message);
    }
  }

  // ------------------------------------------------------------------
  // Export / Import / Reset Seed
  // ------------------------------------------------------------------

  async function exportJson() {
    try {
      const { data } = await apiFetch("/api/admin/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "blink_guess_export.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("Exported blink_guess_export.json");
    } catch (err) {
      showToast(err.message);
    }
  }

  async function runImport() {
    el.importReport.classList.remove("hidden");
    let parsed;
    try {
      parsed = JSON.parse(el.importJsonInput.value.trim());
    } catch {
      el.importReport.innerHTML = `<strong style="color:#f87171">Invalid JSON syntax. Please check your input.</strong>`;
      return;
    }

    try {
      const { data } = await apiFetch("/api/admin/import", {
        method: "POST",
        body: parsed,
      });
      const errList = (data.errors || [])
        .map(
          (e) =>
            `<li>${escapeHtml(e.type)} #${e.row}${e.id ? ` (${escapeHtml(e.id)})` : ""}: ${escapeHtml((e.messages || []).join("; "))}</li>`
        )
        .join("");

      el.importReport.innerHTML = `
        <strong style="color:#4ade80">Upserted ${data.topics_upserted} topic(s) and ${data.questions_upserted} question(s).</strong>
        ${errList ? `<ul>${errList}</ul>` : `<div style="margin-top:4px;color:#9aa0b4">Zero validation errors!</div>`}
      `;
      await refreshAll();
    } catch (err) {
      el.importReport.innerHTML = `<strong style="color:#f87171">${escapeHtml(err.message)}</strong>`;
    }
  }

  async function resetSeed() {
    if (
      !confirm(
        "Reset the entire database back to the 10 default topics and 200 seed questions?\nAny custom edits will be overwritten."
      )
    ) {
      return;
    }
    try {
      const { data } = await apiFetch("/api/admin/reset-seed", { method: "POST" });
      showToast(`Restored ${data.restored.topics} topics & ${data.restored.questions} questions!`);
      await refreshAll();
    } catch (err) {
      showToast(err.message);
    }
  }

  // ------------------------------------------------------------------
  // Event Listeners
  // ------------------------------------------------------------------

  el.authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    el.authError.classList.add("hidden");
    const pin = el.pinInput.value.trim();
    try {
      const { data } = await apiFetch("/api/admin/auth", {
        method: "POST",
        body: { pin },
      });
      setToken(data.token);
      el.pinInput.value = "";
      showDashboard();
      await refreshAll();
    } catch (err) {
      el.authError.textContent = err.message || "Invalid PIN.";
      el.authError.classList.remove("hidden");
    }
  });

  el.logoutBtn.addEventListener("click", () => {
    setToken("");
    showAuthGate();
  });

  el.tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      currentTab = tab.dataset.tab;
      el.tabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle("active", active);
        t.setAttribute("aria-selected", String(active));
      });
      el.questionsPanel.classList.toggle("active", currentTab === "questions");
      el.topicsPanel.classList.toggle("active", currentTab === "topics");
      el.newQuestionBtn.classList.toggle("hidden", currentTab !== "questions");
      el.newTopicBtn.classList.toggle("hidden", currentTab !== "topics");
    });
  });

  el.newQuestionBtn.addEventListener("click", () => openQuestionModal(null, false));
  el.newTopicBtn.addEventListener("click", () => openTopicModal(null));
  el.exportBtn.addEventListener("click", exportJson);
  el.resetSeedBtn.addEventListener("click", resetSeed);

  el.openImportBtn.addEventListener("click", () => {
    el.importReport.classList.add("hidden");
    el.importJsonInput.value = "";
    el.importFileInput.value = "";
    openModal(el.importModal);
  });

  el.importFileInput.addEventListener("change", async () => {
    const file = el.importFileInput.files && el.importFileInput.files[0];
    if (!file) return;
    el.importJsonInput.value = await file.text();
  });

  el.runImportBtn.addEventListener("click", runImport);

  // Filters
  el.searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => loadQuestions(1), 240);
  });
  el.filterTopic.addEventListener("change", () => loadQuestions(1));
  el.filterDifficulty.addEventListener("change", () => loadQuestions(1));
  el.filterStatus.addEventListener("change", () => loadQuestions(1));
  el.prevPageBtn.addEventListener("click", () => loadQuestions(Math.max(1, currentPage - 1)));
  el.nextPageBtn.addEventListener("click", () => loadQuestions(Math.min(totalPages, currentPage + 1)));

  // Clue counter & Accent sync
  el.qClueInput.addEventListener("input", updateClueCount);
  el.tAccentPicker.addEventListener("input", () => {
    el.tAccentHex.value = el.tAccentPicker.value.toUpperCase();
  });
  el.tAccentHex.addEventListener("input", () => {
    if (/^#[0-9A-Fa-f]{6}$/.test(el.tAccentHex.value.trim())) {
      el.tAccentPicker.value = el.tAccentHex.value.trim();
    }
  });

  // Question Submit
  el.questionForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    el.questionFormError.classList.add("hidden");

    const clue = el.qClueInput.value.trim();
    const options = [el.qOpt0.value.trim(), el.qOpt1.value.trim(), el.qOpt2.value.trim()];

    if (clue.length < 10 || clue.length > 180) {
      el.questionFormError.textContent = "Clue must be between 10 and 180 characters.";
      el.questionFormError.classList.remove("hidden");
      return;
    }
    if (options.some((o) => !o) || new Set(options.map((o) => o.toLowerCase())).size !== 3) {
      el.questionFormError.textContent = "All 3 options must be non-empty and unique.";
      el.questionFormError.classList.remove("hidden");
      return;
    }

    const ansRadio = el.questionForm.querySelector('input[name="qAnswer"]:checked');
    const body = {
      topic_id: el.qTopicInput.value,
      difficulty: Number(el.qDiffInput.value),
      clue,
      options,
      answer_index: ansRadio ? Number(ansRadio.value) : 0,
      fun_fact: el.qFactInput.value.trim(),
      source: el.qSourceInput.value,
      is_active: el.qActiveInput.checked ? 1 : 0,
    };

    const customId = el.qIdInput.value.trim();
    if (!editingQuestionId && customId) body.id = customId;

    try {
      if (editingQuestionId) {
        await apiFetch(`/api/admin/questions/${encodeURIComponent(editingQuestionId)}`, {
          method: "PUT",
          body,
        });
        showToast("Question updated");
      } else {
        await apiFetch("/api/admin/questions", {
          method: "POST",
          body,
        });
        showToast("Question created");
      }
      closeModal(el.questionModal);
      await Promise.all([loadStats(), loadTopics(), loadQuestions(editingQuestionId ? currentPage : 1)]);
    } catch (err) {
      el.questionFormError.textContent = err.message;
      el.questionFormError.classList.remove("hidden");
    }
  });

  // Topic Submit
  el.topicForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    el.topicFormError.classList.add("hidden");

    const body = {
      id: el.tIdInput.value.trim().toLowerCase(),
      name: el.tNameInput.value.trim(),
      category: el.tCategoryInput.value,
      icon: el.tIconInput.value.trim() || "🎯",
      accent: el.tAccentHex.value.trim().toUpperCase(),
      title_low: el.tTitleLow.value.trim(),
      title_mid: el.tTitleMid.value.trim(),
      title_high: el.tTitleHigh.value.trim(),
      is_active: el.tActiveInput.checked ? 1 : 0,
    };

    try {
      if (editingTopicId) {
        await apiFetch(`/api/admin/topics/${encodeURIComponent(editingTopicId)}`, {
          method: "PUT",
          body,
        });
        showToast("Topic updated");
      } else {
        await apiFetch("/api/admin/topics", {
          method: "POST",
          body,
        });
        showToast("Topic created");
      }
      closeModal(el.topicModal);
      await Promise.all([loadStats(), loadTopics()]);
    } catch (err) {
      el.topicFormError.textContent = err.message;
      el.topicFormError.classList.remove("hidden");
    }
  });

  // Boot
  if (authToken) {
    showDashboard();
    refreshAll().catch(() => {});
  } else {
    showAuthGate();
  }
})();
