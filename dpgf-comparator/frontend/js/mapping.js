/* Modale de configuration des colonnes (mapping), memorisable en modeles reutilisables. */
const MappingModal = (() => {
  const FIELD_LABELS = {
    reference: "Reference",
    chapitre: "Chapitre",
    sous_chapitre: "Sous-chapitre",
    designation: "Designation *",
    unite: "Unite",
    quantite: "Quantite",
    prix_unitaire: "Prix unitaire",
    prix_total: "Prix total",
  };

  let modalEl, modal;
  let ctx = null; // { projectId, fileId, kind, headers, columnLetters, onDone }

  function el(id) { return document.getElementById(id); }

  function buildFieldsTable(mapping, columnLetters, headers) {
    const tbody = document.querySelector("#mapping-fields-table tbody");
    tbody.innerHTML = "";
    const options = ['<option value="">-- non utilisee --</option>']
      .concat(columnLetters.map((letter, i) => `<option value="${letter}">${letter} — ${headers[i] || "(vide)"}</option>`));
    Object.keys(FIELD_LABELS).forEach((field) => {
      const tr = document.createElement("tr");
      const selected = mapping[field] || "";
      tr.innerHTML = `<td>${FIELD_LABELS[field]}</td>
        <td><select class="form-select form-select-sm mapping-field-select" data-field="${field}">
          ${options.join("")}
        </select></td>`;
      tbody.appendChild(tr);
      const select = tr.querySelector("select");
      select.value = selected;
    });
  }

  function buildPreview(headers, sampleRows) {
    const table = el("mapping-preview-table");
    let thead = "<thead><tr>" + headers.map((h) => `<th>${h}</th>`).join("") + "</tr></thead>";
    let tbody = "<tbody>" + sampleRows.slice(0, 5).map((row) =>
      "<tr>" + row.map((c) => `<td>${c === null || c === undefined ? "" : c}</td>`).join("") + "</tr>"
    ).join("") + "</tbody>";
    table.innerHTML = thead + tbody;
  }

  function currentMapping() {
    const mapping = {};
    document.querySelectorAll(".mapping-field-select").forEach((sel) => {
      if (sel.value) mapping[sel.dataset.field] = sel.value;
    });
    return mapping;
  }

  async function refreshPreview() {
    const sheetName = el("mapping-sheet").value;
    const headerRow = parseInt(el("mapping-header-row").value || "0", 10);
    try {
      const preview = await API.previewFile(ctx.projectId, ctx.fileId, sheetName, headerRow);
      ctx.headers = preview.headers;
      ctx.columnLetters = preview.column_letters;
      const mapping = currentMapping();
      const merged = Object.keys(mapping).length ? mapping : preview.suggested_mapping;
      buildFieldsTable(merged, preview.column_letters, preview.headers);
      buildPreview(preview.headers, preview.sample_rows);
    } catch (e) {
      showToast("Erreur lors du chargement de l'apercu : " + e.message, "danger");
    }
  }

  async function loadPresetIntoForm() {
    try {
      const presets = await API.listMappingPresets();
      if (!presets.length) {
        showToast("Aucun modele de colonnes enregistre pour le moment.", "warning");
        return;
      }
      const names = presets.map((p) => p.name);
      const choice = prompt("Modeles disponibles :\n" + names.join("\n") + "\n\nSaisissez le nom exact du modele a charger :");
      const preset = presets.find((p) => p.name === choice);
      if (!preset) return;
      buildFieldsTable(preset.mapping, ctx.columnLetters, ctx.headers);
      showToast(`Modele "${preset.name}" charge.`, "success");
    } catch (e) {
      showToast("Erreur : " + e.message, "danger");
    }
  }

  function init() {
    modalEl = document.getElementById("modal-mapping");
    modal = new bootstrap.Modal(modalEl);
    el("mapping-sheet").addEventListener("change", refreshPreview);
    el("mapping-header-row").addEventListener("change", refreshPreview);
    el("btn-mapping-preset-load").addEventListener("click", loadPresetIntoForm);
    el("mapping-save-preset").addEventListener("change", (e) => {
      el("mapping-preset-name").classList.toggle("d-none", !e.target.checked);
    });
    el("btn-confirm-mapping").addEventListener("click", onConfirm);
  }

  async function onConfirm() {
    const mapping = currentMapping();
    if (!mapping.designation) {
      showToast("Merci de configurer au minimum la colonne 'Designation'.", "warning");
      return;
    }
    const body = {
      sheet_name: el("mapping-sheet").value,
      header_row: parseInt(el("mapping-header-row").value || "0", 10),
      mapping,
      company_name: ctx.kind === "OFFER" ? el("mapping-company-name").value : null,
    };
    try {
      const result = await API.importFile(ctx.projectId, ctx.fileId, body);
      if (el("mapping-save-preset").checked) {
        const name = el("mapping-preset-name").value.trim();
        if (name) {
          await API.createMappingPreset({ name, mapping });
          showToast(`Modele de colonnes "${name}" enregistre.`, "success");
        }
      }
      modal.hide();
      showToast(`Fichier importe : ${result.row_count} lignes chargees.`, "success");
      if (ctx.onDone) ctx.onDone(result);
    } catch (e) {
      showToast("Erreur lors de l'import : " + e.message, "danger");
    }
  }

  return {
    init,
    open({ projectId, fileId, kind, sheets, headers, columnLetters, sampleRows, suggestedMapping, companyName, label, onDone }) {
      ctx = { projectId, fileId, kind, headers, columnLetters, onDone };
      el("mapping-file-label").textContent = label || "";
      el("mapping-company-wrap").classList.toggle("d-none", kind !== "OFFER");
      el("mapping-company-name").value = companyName || "";
      el("mapping-header-row").value = 0;
      el("mapping-save-preset").checked = false;
      el("mapping-preset-name").classList.add("d-none");
      el("mapping-preset-name").value = "";

      const sheetSelect = el("mapping-sheet");
      sheetSelect.innerHTML = sheets.map((s) => `<option value="${s}">${s}</option>`).join("");

      buildFieldsTable(suggestedMapping || {}, columnLetters, headers);
      buildPreview(headers, sampleRows);
      modal.show();
    },
  };
})();
