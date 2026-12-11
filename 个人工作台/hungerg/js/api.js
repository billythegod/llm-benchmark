(function () {
  /* 与后端通信的一层薄封装：统一错误处理与 JSON 收发。 */
  const API = {
    async request(method, url, body) {
      const opts = { method, headers: { Accept: "application/json" } };
      if (body !== undefined) {
        opts.headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(body);
      }
      let res;
      try {
        res = await fetch(url, opts);
      } catch {
        throw new Error("连不上本机服务，可能已经退出。重新运行 npm start");
      }
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) {
        const err = new Error(data.error || `请求失败（${res.status}）`);
        err.status = res.status;
        throw err;
      }
      return data;
    },

    get: (url) => API.request("GET", url),
    post: (url, body = {}) => API.request("POST", url, body),
    patch: (url, body = {}) => API.request("PATCH", url, body),
    put: (url, body = {}) => API.request("PUT", url, body),
    del: (url, body) => API.request("DELETE", url, body ?? {}),

    tasks: {
      list: (params = {}) => {
        const q = new URLSearchParams(
          Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
        ).toString();
        return API.get(`/api/tasks${q ? `?${q}` : ""}`);
      },
      get: (id) => API.get(`/api/tasks/${id}`),
      create: (draft) => API.post("/api/tasks", draft),
      quick: (text, extra = {}) => API.post("/api/tasks/quick", { text, ...extra }),
      update: (id, patch) => API.patch(`/api/tasks/${id}`, patch),
      complete: (id, done = true) => API.post(`/api/tasks/${id}/complete`, { done }),
      remove: (id) => API.del(`/api/tasks/${id}`),
      restore: (id) => API.post(`/api/tasks/${id}/restore`),
      reorder: (ids) => API.post("/api/tasks/reorder", { ids }),
      move: (ids, to) => API.post("/api/tasks/move", { ids, ...to }),
    },
    notes: {
      list: (params = {}) => {
        const q = new URLSearchParams(
          Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
        ).toString();
        return API.get(`/api/notes${q ? `?${q}` : ""}`);
      },
      get: (id) => API.get(`/api/notes/${id}`),
      create: (draft) => API.post("/api/notes", draft),
      update: (id, patch) => API.patch(`/api/notes/${id}`, patch),
      remove: (id) => API.del(`/api/notes/${id}`),
      versions: (id) => API.get(`/api/notes/${id}/versions`),
      restore: (id, versionId) => API.post(`/api/notes/${id}/restore`, { version_id: versionId }),
      daily: (date) => API.get(`/api/daily/${date}`),
      saveDaily: (date, body) => API.post(`/api/daily/${date}`, typeof body === "string" ? { body } : body),
    },
    meta: () => API.get("/api/meta"),
    dashboard: () => API.get("/api/dashboard"),
    search: (q) => API.get(`/api/search?q=${encodeURIComponent(q)}`),
    previewQuickAdd: (text) => API.post("/api/quickadd/preview", { text }),
    settings: {
      get: () => API.get("/api/settings"),
      save: (patch) => API.put("/api/settings", patch),
      stats: () => API.get("/api/stats"),
      backup: () => API.post("/api/backups"),
      backups: () => API.get("/api/backups"),
      restore: (name) => API.post("/api/backups/restore", { name }),
      deleteBackup: (name) => API.del(`/api/backups/${encodeURIComponent(name)}`),
      wipe: () => API.post("/api/reset", { confirm: "DELETE" }),
      sql: (sql) => API.post("/api/sql", { sql }),
    },
  };

  window.API = API;

})();
