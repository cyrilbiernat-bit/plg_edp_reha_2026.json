/* Wrapper d'appels a l'API backend (FastAPI). */
const API = (() => {
  const BASE = "";

  async function request(method, path, { json, formData } = {}) {
    const opts = { method, headers: {} };
    if (json !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(json);
    }
    if (formData !== undefined) {
      opts.body = formData;
    }
    const res = await fetch(BASE + path, opts);
    if (!res.ok) {
      let detail = res.statusText;
      try {
        const data = await res.json();
        detail = data.detail || JSON.stringify(data);
      } catch (e) { /* ignore */ }
      const err = new Error(detail);
      err.status = res.status;
      throw err;
    }
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return res.json();
    }
    return res;
  }

  return {
    // Projets
    listProjects: () => request("GET", "/api/projects"),
    createProject: (body) => request("POST", "/api/projects", { json: body }),
    getProject: (id) => request("GET", `/api/projects/${id}`),
    updateProject: (id, body) => request("PATCH", `/api/projects/${id}`, { json: body }),
    deleteProject: (id) => request("DELETE", `/api/projects/${id}`),

    // Presets de mapping
    listMappingPresets: () => request("GET", "/api/mapping-presets"),
    createMappingPreset: (body) => request("POST", "/api/mapping-presets", { json: body }),

    // Fichiers
    listFiles: (projectId) => request("GET", `/api/projects/${projectId}/files`),
    uploadFile: (projectId, formData) => request("POST", `/api/projects/${projectId}/files/upload`, { formData }),
    previewFile: (projectId, fileId, sheetName, headerRow) =>
      request("GET", `/api/projects/${projectId}/files/${fileId}/preview?sheet_name=${encodeURIComponent(sheetName)}&header_row=${headerRow}`),
    importFile: (projectId, fileId, body) => request("POST", `/api/projects/${projectId}/files/${fileId}/import`, { json: body }),
    deleteFile: (projectId, fileId) => request("DELETE", `/api/projects/${projectId}/files/${fileId}`),

    // Rapprochement
    runMatching: (projectId) => request("POST", `/api/projects/${projectId}/matching/run`),
    getJobStatus: (projectId, jobId) => request("GET", `/api/projects/${projectId}/matching/jobs/${jobId}`),

    // Comparaison
    getComparison: (projectId) => request("GET", `/api/projects/${projectId}/comparison`),
    searchDpgfLines: (projectId, q) => request("GET", `/api/projects/${projectId}/dpgf-lines/search?q=${encodeURIComponent(q || "")}`),
    getLineStats: (projectId, lineId) => request("GET", `/api/projects/${projectId}/dpgf-lines/${lineId}/stats`),

    // Dashboard
    getDashboard: (projectId) => request("GET", `/api/projects/${projectId}/dashboard`),

    // Validation
    acceptMatch: (projectId, matchId, body) => request("POST", `/api/projects/${projectId}/matches/${matchId}/accept`, { json: body || {} }),
    modifyMatch: (projectId, matchId, body) => request("POST", `/api/projects/${projectId}/matches/${matchId}/modify`, { json: body || {} }),
    forceMatch: (projectId, matchId, body) => request("POST", `/api/projects/${projectId}/matches/${matchId}/force`, { json: body || {} }),
    cancelMatch: (projectId, matchId, body) => request("POST", `/api/projects/${projectId}/matches/${matchId}/cancel`, { json: body || {} }),

    // Export
    exportUrl: (projectId) => `/api/projects/${projectId}/export`,
  };
})();

function showToast(message, variant = "primary") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = `toast align-items-center text-bg-${variant} border-0`;
  el.setAttribute("role", "alert");
  el.innerHTML = `<div class="d-flex">
    <div class="toast-body">${message}</div>
    <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
  </div>`;
  container.appendChild(el);
  const toast = new bootstrap.Toast(el, { delay: 4500 });
  toast.show();
  el.addEventListener("hidden.bs.toast", () => el.remove());
}
