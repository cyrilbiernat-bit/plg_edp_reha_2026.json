/* Gestion de l'import des fichiers Excel (DPGF + offres), avec file d'attente
   pour enchainer les modales de configuration de colonnes fichier par fichier. */
const UploadModule = (() => {
  let queue = [];
  let processing = false;

  function setupDropzone(zoneId, inputId, kind, multiple) {
    const zone = document.getElementById(zoneId);
    const input = document.getElementById(inputId);
    zone.addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
      enqueueFiles(Array.from(input.files), kind);
      input.value = "";
    });
    ["dragenter", "dragover"].forEach((evt) =>
      zone.addEventListener(evt, (e) => { e.preventDefault(); zone.classList.add("dragover"); })
    );
    ["dragleave", "drop"].forEach((evt) =>
      zone.addEventListener(evt, (e) => { e.preventDefault(); zone.classList.remove("dragover"); })
    );
    zone.addEventListener("drop", (e) => {
      const files = Array.from(e.dataTransfer.files).filter((f) => /\.(xlsx|xls)$/i.test(f.name));
      if (!multiple && files.length > 1) files.splice(1);
      enqueueFiles(files, kind);
    });
  }

  function enqueueFiles(files, kind) {
    if (!AppState.projectId) {
      showToast("Creez ou selectionnez un projet avant d'importer un fichier.", "warning");
      return;
    }
    files.forEach((f) => queue.push({ file: f, kind }));
    processQueue();
  }

  async function processQueue() {
    if (processing || queue.length === 0) return;
    processing = true;
    const { file, kind } = queue.shift();
    try {
      const formData = new FormData();
      formData.append("kind", kind);
      formData.append("file", file);
      const companyGuess = kind === "OFFER" ? file.name.replace(/\.(xlsx|xls)$/i, "") : "";
      if (companyGuess) formData.append("company_name", companyGuess);

      const result = await API.uploadFile(AppState.projectId, formData);
      MappingModal.open({
        projectId: AppState.projectId,
        fileId: result.file_id,
        kind,
        sheets: result.sheets,
        headers: result.headers,
        columnLetters: result.column_letters,
        sampleRows: result.sample_rows,
        suggestedMapping: result.suggested_mapping,
        companyName: companyGuess,
        label: `${kind === "DPGF" ? "DPGF de reference" : "Offre"} — ${file.name}`,
        onDone: async () => {
          await refreshFileLists();
          processing = false;
          processQueue();
        },
      });

      document.getElementById("modal-mapping").addEventListener(
        "hidden.bs.modal",
        function onHide() {
          document.getElementById("modal-mapping").removeEventListener("hidden.bs.modal", onHide);
          if (processing) {
            processing = false;
            processQueue();
          }
        },
        { once: true }
      );
    } catch (e) {
      showToast(`Erreur lors de l'import de ${file.name} : ${e.message}`, "danger");
      processing = false;
      processQueue();
    }
  }

  async function refreshFileLists() {
    if (!AppState.projectId) return;
    const files = await API.listFiles(AppState.projectId);
    const dpgf = files.filter((f) => f.kind === "DPGF");
    const offers = files.filter((f) => f.kind === "OFFER");

    const dpgfWrap = document.getElementById("dpgf-file-info");
    dpgfWrap.innerHTML = dpgf.length
      ? dpgf.map((f) => fileItemHtml(f)).join("")
      : '<span class="text-muted small">Aucune DPGF chargee.</span>';

    const offersWrap = document.getElementById("offers-list");
    offersWrap.innerHTML = offers.length
      ? offers.map((f) => fileItemHtml(f)).join("")
      : '<span class="text-muted small">Aucune offre chargee.</span>';

    document.querySelectorAll(".btn-delete-file").forEach((btn) =>
      btn.addEventListener("click", async () => {
        if (!confirm("Supprimer ce fichier et ses lignes importees ?")) return;
        await API.deleteFile(AppState.projectId, btn.dataset.fileId);
        await refreshFileLists();
        if (window.AppModule) window.AppModule.refreshProjectSummary();
      })
    );

    if (window.AppModule) window.AppModule.refreshProjectSummary();
  }

  function fileItemHtml(f) {
    const statusBadge = f.status === "READY"
      ? `<span class="badge text-bg-success">${f.row_count} lignes</span>`
      : `<span class="badge text-bg-secondary">${f.status}</span>`;
    return `<div class="offer-item">
      <div>
        <div class="fw-semibold">${f.company_name || f.original_filename}</div>
        <div class="text-muted small">${f.original_filename}</div>
      </div>
      <div class="d-flex align-items-center gap-2">
        ${statusBadge}
        <button class="btn btn-sm btn-outline-danger btn-delete-file" data-file-id="${f.id}"><i class="bi bi-trash"></i></button>
      </div>
    </div>`;
  }

  return { setupDropzone, refreshFileLists };
})();
