/* Tableau de comparaison (AG Grid Community) : colonnes dynamiques par
   entreprise, couleurs d'indice de confiance, filtres, tri, regroupement
   manuel par chapitre (technique de "row spanning", compatible Community
   Edition qui ne dispose pas du Row Grouping natif -- reserve a Enterprise). */
const GridModule = (() => {
  let gridApi = null;
  let rawTable = null;
  let companies = [];
  let grouped = true;
  let statutFilter = "";

  function cellClass(cell) {
    if (!cell) return "";
    if (cell.statut === "MANQUANT") return "status-MANQUANT";
    if (cell.statut === "HORS_DPGF") return "status-HORS_DPGF";
    if (cell.statut === "OK") {
      if (cell.confidence === "VERT") return "status-VALIDE";
      if (cell.confidence === "ORANGE") return "status-VERIFICATION";
      return "status-CONTROLE";
    }
    return "";
  }

  function fmtMoney(v) {
    if (v === null || v === undefined) return "";
    return v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  }

  function flatten(table) {
    const rows = table.rows.map((r) => {
      const scores = Object.values(r.prix || {}).filter((c) => c.statut === "OK").map((c) => c.score_global);
      return { ...r, indice_ia: scores.length ? Math.min(...scores) : null };
    });
    const extra = table.extra_rows.map((r) => {
      const prix = {};
      prix[r.entreprise] = {
        statut: "HORS_DPGF",
        prix_unitaire: r.prix_unitaire,
        prix_total: r.prix_total,
        match_id: r.match_id,
        validation_status: r.validation_status,
        comment: r.comment,
      };
      return { ...r, prix, indice_ia: null };
    });
    return rows.concat(extra);
  }

  function buildColumnDefs() {
    const cols = [
      { field: "reference", headerName: "Reference", pinned: "left", width: 130,
        colSpan: (params) => (params.data && params.data.isGroupHeader ? 30 : 1),
        cellRenderer: (params) => {
          if (params.data && params.data.isGroupHeader) {
            return `<strong>${params.data.chapitre || "Sans chapitre"}</strong> <span class="text-muted">(${params.data.count} ligne${params.data.count > 1 ? "s" : ""} — total DPGF ${fmtMoney(params.data.total_dpgf)})</span>`;
          }
          return params.value || "";
        },
      },
      { field: "chapitre", headerName: "Chapitre", width: 160 },
      { field: "sous_chapitre", headerName: "Sous-chapitre", width: 160 },
      { field: "designation", headerName: "Designation", width: 320, tooltipField: "designation" },
      { field: "unite", headerName: "Unite", width: 80 },
      { field: "quantite_dpgf", headerName: "Qte DPGF", width: 100, valueFormatter: (p) => (p.value ?? ""), type: "numericColumn" },
    ];

    companies.forEach((c) => {
      cols.push({
        headerName: `Prix ${c}`,
        colId: `prix_${c}`,
        width: 150,
        type: "numericColumn",
        valueGetter: (p) => (p.data && p.data.prix && p.data.prix[c] ? p.data.prix[c].prix_unitaire : null),
        cellRenderer: (p) => {
          if (p.data && p.data.isGroupHeader) return "";
          const cell = p.data && p.data.prix && p.data.prix[c];
          if (!cell) return '<span class="text-muted">—</span>';
          if (cell.statut === "MANQUANT") return '<span class="status-pill status-MANQUANT">MANQUANT</span>';
          const pill = cell.statut === "HORS_DPGF" ? "HORS DPGF" : (cell.confidence || "");
          const variant = cell.variant_detected ? ' <span title="Variante technique detectee">⚠</span>' : "";
          return `${fmtMoney(cell.prix_unitaire)}${variant} <span class="status-pill ${cellClass(cell)}">${pill}</span>`;
        },
        cellClass: (p) => cellClass(p.data && p.data.prix && p.data.prix[c]),
        onCellClicked: (p) => {
          if (p.data && p.data.isGroupHeader) return;
          const cell = p.data && p.data.prix && p.data.prix[c];
          if (cell && cell.match_id) RowDetailModal.open(p.data, c, cell);
        },
      });
    });

    cols.push(
      { field: "prix_moyen", headerName: "Prix moyen", width: 120, type: "numericColumn", valueFormatter: (p) => fmtMoney(p.value) },
      { field: "prix_mini", headerName: "Prix mini", width: 110, type: "numericColumn", valueFormatter: (p) => fmtMoney(p.value) },
      { field: "prix_maxi", headerName: "Prix maxi", width: 110, type: "numericColumn", valueFormatter: (p) => fmtMoney(p.value) },
      { field: "indice_ia", headerName: "Indice IA", width: 100, type: "numericColumn",
        valueFormatter: (p) => (p.value === null || p.value === undefined ? "" : p.value.toFixed(1) + "%"),
        cellClass: (p) => {
          if (p.value === null || p.value === undefined) return "";
          if (p.value >= 95) return "status-VALIDE";
          if (p.value >= 85) return "status-VERIFICATION";
          return "status-CONTROLE";
        },
      },
      { field: "statut_global", headerName: "Statut", width: 130,
        cellRenderer: (p) => (p.data && p.data.isGroupHeader) ? "" : `<span class="status-pill status-${p.value}">${p.value}</span>`,
      },
      { field: "commentaires", headerName: "Commentaires", width: 260, tooltipField: "commentaires" }
    );
    return cols;
  }

  function applyGrouping(rows) {
    if (!grouped) return rows;
    const byChap = {};
    const order = [];
    rows.forEach((r) => {
      const key = r.chapitre || "Sans chapitre";
      if (!byChap[key]) { byChap[key] = []; order.push(key); }
      byChap[key].push(r);
    });
    const out = [];
    order.forEach((key) => {
      const items = byChap[key];
      const totalDpgf = items.reduce((s, r) => s + (r.prix_total_dpgf || 0), 0);
      out.push({ isGroupHeader: true, chapitre: key, count: items.length, total_dpgf: totalDpgf, id: "grp-" + key });
      out.push(...items);
    });
    return out;
  }

  function applyStatutFilter(rows) {
    if (!statutFilter) return rows;
    return rows.filter((r) => r.isGroupHeader || r.statut_global === statutFilter);
  }

  function render() {
    if (!rawTable) return;
    companies = rawTable.companies;
    let rows = flatten(rawTable);
    rows = applyStatutFilter(rows);
    rows = applyGrouping(rows);

    if (!gridApi) {
      const gridDiv = document.getElementById("comparison-grid");
      const isDark = ThemeManager.current() === "dark";
      gridDiv.classList.add(isDark ? "ag-theme-alpine-dark" : "ag-theme-alpine");
      gridApi = agGrid.createGrid(gridDiv, {
        columnDefs: buildColumnDefs(),
        rowData: rows,
        defaultColDef: { sortable: !grouped, filter: false, resizable: true },
        animateRows: true,
        rowHeight: 34,
        tooltipShowDelay: 200,
        getRowId: (params) => String(params.data.id),
        onGridReady: () => {},
      });
    } else {
      gridApi.setGridOption("columnDefs", buildColumnDefs());
      gridApi.setGridOption("defaultColDef", { sortable: !grouped, filter: false, resizable: true });
      gridApi.setGridOption("rowData", rows);
    }
  }

  async function reload() {
    if (!AppState.projectId) return;
    try {
      rawTable = await API.getComparison(AppState.projectId);
      render();
    } catch (e) {
      showToast("Impossible de charger le tableau de comparaison : " + e.message, "danger");
    }
  }

  function setup() {
    document.getElementById("grid-quick-filter").addEventListener("input", (e) => {
      if (gridApi) gridApi.setGridOption("quickFilterText", e.target.value);
    });
    document.getElementById("grid-statut-filter").addEventListener("change", (e) => {
      statutFilter = e.target.value;
      render();
    });
    document.getElementById("btn-group-chapter").addEventListener("click", (e) => {
      grouped = !grouped;
      e.currentTarget.classList.toggle("active", grouped);
      render();
    });
    document.getElementById("btn-refresh-comparison").addEventListener("click", reload);
  }

  return { setup, reload, render: () => render() };
})();

/* Modale de detail d'une ligne / validation utilisateur */
const RowDetailModal = (() => {
  let modalEl, modal;

  function init() {
    modalEl = document.getElementById("modal-row-detail");
    modal = new bootstrap.Modal(modalEl);
  }

  function variantHtml(details) {
    if (!details) return "";
    const labels = { brand: "Marque", model: "Modele", power: "Puissance", diameter: "Diametre", flow: "Debit", material: "Materiau" };
    return Object.entries(details).map(([k, v]) =>
      `<span class="variant-badge">${labels[k] || k} : ${v.dpgf} → ${v.offre}</span>`
    ).join(" ");
  }

  async function open(rowData, company, cell) {
    const body = document.getElementById("row-detail-body");
    body.innerHTML = '<div class="text-center py-4"><div class="spinner-border"></div></div>';
    modal.show();

    let stats = { min: null, max: null, mean: null, median: null };
    if (rowData.dpgf_line_id) {
      try { stats = await API.getLineStats(AppState.projectId, rowData.dpgf_line_id); } catch (e) { /* ignore */ }
    }

    const isHorsDpgf = cell.statut === "HORS_DPGF";
    body.innerHTML = `
      <div class="row g-3">
        <div class="col-md-6">
          <h6 class="text-muted small">DESIGNATION DPGF</h6>
          <p>${rowData.designation || "<em>(ligne hors DPGF)</em>"}</p>
          <div class="small text-muted">Ref: ${rowData.reference || "-"} · ${rowData.chapitre || ""} / ${rowData.sous_chapitre || ""}</div>
        </div>
        <div class="col-md-6">
          <h6 class="text-muted small">DESIGNATION OFFRE (${company})</h6>
          <p>${cell.designation_offre || rowData.designation || "-"}</p>
        </div>
      </div>
      <hr>
      <div class="row g-3">
        <div class="col-md-4">
          <h6 class="text-muted small">SCORE GLOBAL</h6>
          <p class="fs-4">${cell.score_global !== undefined ? cell.score_global.toFixed(1) + "%" : "-"}
            <span class="status-pill ${cell.confidence === "VERT" ? "status-VALIDE" : cell.confidence === "ORANGE" ? "status-VERIFICATION" : "status-CONTROLE"}">${cell.confidence || cell.statut}</span>
          </p>
          <div class="small text-muted">Niveau utilise : ${cell.level_used || "-"}</div>
        </div>
        <div class="col-md-4">
          <h6 class="text-muted small">QUANTITES</h6>
          <p>DPGF: ${rowData.quantite_dpgf ?? "-"} ${rowData.unite || ""}<br>
             Offre: ${cell.quantite ?? "-"} ${rowData.unite || ""}<br>
             Ecart: ${cell.ecart_quantite ?? "-"} (${cell.ecart_quantite_pct ?? "-"}%)</p>
        </div>
        <div class="col-md-4">
          <h6 class="text-muted small">PRIX</h6>
          <p>PU offre: ${cell.prix_unitaire ?? "-"} €<br>
             Ecart PU: ${cell.ecart_prix_u ?? "-"} € (${cell.ecart_prix_u_pct ?? "-"}%)<br>
             Surcout: ${cell.surcout ?? 0} € · Economie: ${cell.economie ?? 0} €</p>
        </div>
      </div>
      ${cell.variant_detected ? `<div class="alert alert-warning"><strong>VARIANTE TECHNIQUE DETECTEE</strong><br>${variantHtml(cell.variant_details)}</div>` : ""}
      ${cell.price_anomaly ? `<div class="alert alert-danger"><strong>ANOMALIE TARIFAIRE</strong> : prix ${cell.price_anomaly === "FAIBLE" ? "anormalement faible" : "anormalement eleve"} par rapport a la mediane inter-entreprises.</div>` : ""}
      <h6 class="text-muted small mt-3">STATISTIQUES INTER-ENTREPRISES (prix unitaire)</h6>
      <p>Mini: ${stats.min ?? "-"} € · Maxi: ${stats.max ?? "-"} € · Moyen: ${stats.mean ?? "-"} € · Median: ${stats.median ?? "-"} €</p>

      <hr>
      <div class="mb-2">
        <label class="form-label small text-muted">Commentaire</label>
        <input type="text" id="rd-comment" class="form-control form-control-sm" value="${cell.comment || ""}">
      </div>
      <div class="mb-2">
        <label class="form-label small text-muted">${isHorsDpgf ? "Forcer le rapprochement vers une ligne DPGF" : "Modifier / rechercher une autre ligne DPGF"}</label>
        <input type="text" id="rd-dpgf-search" class="form-control form-control-sm" placeholder="Rechercher une designation DPGF...">
        <div id="rd-dpgf-results" class="list-group mt-1" style="max-height:150px; overflow-y:auto;"></div>
        <input type="hidden" id="rd-dpgf-selected" value="${rowData.dpgf_line_id || ""}">
      </div>
      <div class="d-flex gap-2 flex-wrap mt-3">
        ${!isHorsDpgf ? '<button class="btn btn-success btn-sm" id="rd-accept"><i class="bi bi-check-lg"></i> Accepter</button>' : ""}
        <button class="btn btn-outline-primary btn-sm" id="rd-modify"><i class="bi bi-pencil"></i> Modifier le rapprochement</button>
        <button class="btn btn-warning btn-sm" id="rd-force"><i class="bi bi-hand-index-thumb"></i> Forcer le rapprochement</button>
        <button class="btn btn-outline-danger btn-sm" id="rd-cancel"><i class="bi bi-x-lg"></i> Annuler le rapprochement</button>
      </div>
    `;

    wireActions(cell.match_id);
  }

  function wireActions(matchId) {
    const searchInput = document.getElementById("rd-dpgf-search");
    const resultsWrap = document.getElementById("rd-dpgf-results");
    const selectedInput = document.getElementById("rd-dpgf-selected");
    let searchTimer;
    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        const results = await API.searchDpgfLines(AppState.projectId, searchInput.value);
        resultsWrap.innerHTML = results.map((r) =>
          `<button type="button" class="list-group-item list-group-item-action" data-id="${r.id}">
            <strong>${r.reference || ""}</strong> ${r.designation} <span class="text-muted small">(${r.unite || ""}, ${r.quantite ?? ""})</span>
          </button>`
        ).join("");
        resultsWrap.querySelectorAll("button").forEach((btn) =>
          btn.addEventListener("click", () => {
            selectedInput.value = btn.dataset.id;
            resultsWrap.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
          })
        );
      }, 250);
    });

    const comment = () => document.getElementById("rd-comment").value;

    const acceptBtn = document.getElementById("rd-accept");
    if (acceptBtn) acceptBtn.addEventListener("click", () => act(() => API.acceptMatch(AppState.projectId, matchId, { comment: comment() })));

    document.getElementById("rd-modify").addEventListener("click", () => {
      const dpgfId = parseInt(selectedInput.value, 10);
      if (!dpgfId) { showToast("Selectionnez une ligne DPGF dans la recherche.", "warning"); return; }
      act(() => API.modifyMatch(AppState.projectId, matchId, { dpgf_line_id: dpgfId, comment: comment() }));
    });
    document.getElementById("rd-force").addEventListener("click", () => {
      const dpgfId = parseInt(selectedInput.value, 10);
      if (!dpgfId) { showToast("Selectionnez une ligne DPGF dans la recherche pour forcer le rapprochement.", "warning"); return; }
      act(() => API.forceMatch(AppState.projectId, matchId, { dpgf_line_id: dpgfId, comment: comment() }));
    });
    document.getElementById("rd-cancel").addEventListener("click", () => act(() => API.cancelMatch(AppState.projectId, matchId, { comment: comment() })));
  }

  async function act(fn) {
    try {
      await fn();
      showToast("Rapprochement mis a jour.", "success");
      modal.hide();
      GridModule.reload();
      if (window.DashboardModule) window.DashboardModule.reload();
    } catch (e) {
      showToast("Erreur : " + e.message, "danger");
    }
  }

  return { init, open };
})();
