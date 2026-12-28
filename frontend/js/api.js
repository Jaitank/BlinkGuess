/**
 * Blink Guess — REST API Fetch Wrapper with Static Fallback
 * - Uses the Python Flask REST API (`/api/*`) locally and on full-stack cloud hosts.
 * - Automatically uses static `data/seed_data.json` on GitHub Pages (`*.github.io`)
 *   or if no backend API is reachable.
 */
window.BlinkAPI = (() => {
  const IS_GITHUB_PAGES = /\.github\.io$/i.test(window.location.hostname);
  const STATIC_SEED_URL = "data/seed_data.json";
  let seedCachePromise = null;

  async function request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined && !(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(path, {
      ...options,
      headers,
      body:
        options.body !== undefined && typeof options.body !== "string"
          ? JSON.stringify(options.body)
          : options.body,
    });

    const contentType = response.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const data = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      const err = new Error(
        (isJson && data && data.error) || `Request failed (${response.status})`
      );
      err.status = response.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  async function loadSeedData() {
    if (!seedCachePromise) {
      seedCachePromise = fetch(STATIC_SEED_URL).then((res) => {
        if (!res.ok) throw new Error(`Could not load seed data (${res.status})`);
        return res.json();
      });
    }
    return seedCachePromise;
  }

  async function getTopicsStatic({ activeOnly = true, category = "" } = {}) {
    const seed = await loadSeedData();
    const counts = new Map();
    const totals = new Map();

    for (const q of seed.questions || []) {
      totals.set(q.topic_id, (totals.get(q.topic_id) || 0) + 1);
      if (Number(q.is_active ?? 1) !== 0) {
        counts.set(q.topic_id, (counts.get(q.topic_id) || 0) + 1);
      }
    }

    const topics = (seed.topics || [])
      .filter((t) => (!activeOnly || Number(t.is_active ?? 1) !== 0))
      .filter((t) => !category || category === "All" || t.category === category)
      .map((t) => ({
        ...t,
        is_active: Number(t.is_active ?? 1),
        question_count: counts.get(t.id) || 0,
        total_question_count: totals.get(t.id) || 0,
      }));

    return { topics };
  }

  async function getSessionStatic(topicId) {
    const seed = await loadSeedData();
    const tid = String(topicId || "").trim().toLowerCase();
    const topic = (seed.topics || []).find(
      (t) => t.id === tid && Number(t.is_active ?? 1) !== 0
    );
    if (!topic) {
      throw new Error(`Active topic '${tid}' not found.`);
    }

    const pool = (seed.questions || []).filter(
      (q) => q.topic_id === tid && Number(q.is_active ?? 1) !== 0
    );
    if (!pool.length) {
      throw new Error("No active questions available for this topic.");
    }

    const byDiff = {
      1: shuffle(pool.filter((q) => Number(q.difficulty) === 1)),
      2: shuffle(pool.filter((q) => Number(q.difficulty) === 2)),
      3: shuffle(pool.filter((q) => Number(q.difficulty) === 3)),
    };
    const targets = { 1: 3, 2: 4, 3: 3 };
    const selected = [];
    const usedIds = new Set();

    for (const tier of [1, 2, 3]) {
      const picks = byDiff[tier].slice(0, targets[tier]);
      for (const p of picks) {
        selected.push(p);
        usedIds.add(p.id);
      }
    }

    if (selected.length < 10) {
      const leftovers = shuffle(pool.filter((q) => !usedIds.has(q.id)));
      selected.push(...leftovers.slice(0, 10 - selected.length));
    }

    selected.sort((a, b) => Number(a.difficulty) - Number(b.difficulty));

    const questions = selected.map((q) => {
      const rawOpts = Array.isArray(q.options)
        ? q.options
        : [q.option_0, q.option_1, q.option_2];
      const tagged = shuffle(rawOpts.map((text, idx) => ({ text, origIdx: idx })));
      const origAns = Number(q.answer_index);
      const newAns = tagged.findIndex((item) => item.origIdx === origAns);

      return {
        id: q.id,
        topic_id: q.topic_id,
        difficulty: Number(q.difficulty),
        clue: q.clue,
        options: tagged.map((item) => item.text),
        answer_index: newAns >= 0 ? newAns : 0,
        fun_fact: q.fun_fact || "",
      };
    });

    return {
      topic: { ...topic, is_active: Number(topic.is_active ?? 1) },
      total: questions.length,
      questions,
    };
  }

  return {
    request,
    async getTopics(opts = {}) {
      if (IS_GITHUB_PAGES) {
        return getTopicsStatic(opts);
      }
      const params = new URLSearchParams();
      params.set("active_only", opts.activeOnly === false ? "false" : "true");
      if (opts.category && opts.category !== "All") {
        params.set("category", opts.category);
      }
      try {
        return await request(`/api/topics?${params.toString()}`);
      } catch {
        return getTopicsStatic(opts);
      }
    },
    async getSession(topicId) {
      if (IS_GITHUB_PAGES) {
        return getSessionStatic(topicId);
      }
      try {
        return await request(`/api/session/${encodeURIComponent(topicId)}`);
      } catch {
        return getSessionStatic(topicId);
      }
    },
  };
})();
