/**
 * Blink Guess — REST API Fetch Wrapper
 * Automatically targets same-origin Python Flask backend.
 */
window.BlinkAPI = (() => {
  const BASE = "";

  async function request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined && !(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(`${BASE}${path}`, {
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

  return {
    request,
    getTopics({ activeOnly = true, category = "" } = {}) {
      const params = new URLSearchParams();
      params.set("active_only", activeOnly ? "true" : "false");
      if (category && category !== "All") {
        params.set("category", category);
      }
      return request(`/api/topics?${params.toString()}`);
    },
    getSession(topicId) {
      return request(`/api/session/${encodeURIComponent(topicId)}`);
    },
  };
})();
