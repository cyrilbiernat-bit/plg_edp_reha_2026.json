/* Dashboard interactif (Chart.js) : totaux, repartitions, histogrammes, heatmap. */
const DashboardModule = (() => {
  let charts = {};
  let lastData = null;

  const PALETTE = ["#2563eb", "#1e8e4f", "#b5730a", "#c0323b", "#7c3aed", "#0891b2", "#db2777"];

  function themeColors() {
    const dark = ThemeManager.current() === "dark";
    return {
      text: dark ? "#cdd6e6" : "#374151",
      grid: dark ? "rgba(255,255,255,.08)" : "rgba(0,0,0,.06)",
    };
  }

  function destroyChart(id) {
    if (charts[id]) { charts[id].destroy(); delete charts[id]; }
  }

  function baseOptions(extra = {}) {
    const colors = themeColors();
    return Object.assign({
      responsive: true,
      plugins: { legend: { labels: { color: colors.text } } },
      scales: {
        x: { ticks: { color: colors.text }, grid: { color: colors.grid } },
        y: { ticks: { color: colors.text }, grid: { color: colors.grid } },
      },
    }, extra);
  }

  function renderKpis(data) {
    const totals = data.totaux_par_entreprise || {};
    const entries = Object.entries(totals);
    const dpgfTotal = totals["DPGF (reference)"] || 0;
    const wrap = document.getElementById("kpi-row");
    wrap.innerHTML = entries.map(([name, total]) => {
      const delta = dpgfTotal ? ((total - dpgfTotal) / dpgfTotal * 100) : 0;
      const deltaHtml = name === "DPGF (reference)" ? "" :
        `<div class="small ${delta >= 0 ? "text-danger" : "text-success"}">${delta >= 0 ? "+" : ""}${delta.toFixed(1)}% vs DPGF</div>`;
      return `<div class="col-md-3">
        <div class="kpi-card">
          <div class="kpi-label">${name}</div>
          <div class="kpi-value">${total.toLocaleString("fr-FR")} €</div>
          ${deltaHtml}
        </div>
      </div>`;
    }).join("");
  }

  function renderTotals(data) {
    destroyChart("totals");
    const ctx = document.getElementById("chart-totals");
    const entries = Object.entries(data.totaux_par_entreprise || {});
    charts.totals = new Chart(ctx, {
      type: "bar",
      data: {
        labels: entries.map((e) => e[0]),
        datasets: [{ label: "Montant total (EUR)", data: entries.map((e) => e[1]), backgroundColor: PALETTE }],
      },
      options: baseOptions({ plugins: { legend: { display: false } } }),
    });
  }

  function renderConfidence(data) {
    destroyChart("confidence");
    const ctx = document.getElementById("chart-confidence");
    const rep = data.repartition_confiance || {};
    charts.confidence = new Chart(ctx, {
      type: "doughnut",
      data: {
        labels: ["Valide (vert)", "Verification (orange)", "Controle (rouge)"],
        datasets: [{ data: [rep.VERT || 0, rep.ORANGE || 0, rep.ROUGE || 0], backgroundColor: ["#1e8e4f", "#b5730a", "#c0323b"] }],
      },
      options: baseOptions(),
    });
  }

  function renderChapters(data) {
    destroyChart("chapters");
    const ctx = document.getElementById("chart-chapters");
    const chapters = (data.analyse_chapitres || []).slice(0, 12);
    const companies = data.entreprises || [];
    charts.chapters = new Chart(ctx, {
      type: "bar",
      data: {
        labels: chapters.map((c) => c.chapitre),
        datasets: companies.map((c, i) => ({
          label: c,
          data: chapters.map((ch) => ch.par_entreprise[c] || 0),
          backgroundColor: PALETTE[i % PALETTE.length],
        })),
      },
      options: baseOptions({ indexAxis: "y" }),
    });
  }

  function renderHistogram(data) {
    destroyChart("histogram");
    const ctx = document.getElementById("chart-histogram");
    const h = data.histogramme_ecarts || { labels: [], values: [] };
    charts.histogram = new Chart(ctx, {
      type: "bar",
      data: { labels: h.labels, datasets: [{ label: "Nombre de lignes", data: h.values, backgroundColor: "#2563eb" }] },
      options: baseOptions({ plugins: { legend: { display: false } } }),
    });
  }

  function renderMissing(data) {
    destroyChart("missing");
    const ctx = document.getElementById("chart-missing");
    const entries = Object.entries(data.lignes_manquantes_par_entreprise || {});
    charts.missing = new Chart(ctx, {
      type: "bar",
      data: { labels: entries.map((e) => e[0]), datasets: [{ label: "Lignes manquantes", data: entries.map((e) => e[1]), backgroundColor: "#c0323b" }] },
      options: baseOptions({ plugins: { legend: { display: false } } }),
    });
  }

  function renderVariants(data) {
    destroyChart("variants");
    const ctx = document.getElementById("chart-variants");
    const types = Object.entries(data.variantes_par_type || {});
    const labels_map = { brand: "Marque", model: "Modele", power: "Puissance", diameter: "Diametre", flow: "Debit", material: "Materiau" };
    charts.variants = new Chart(ctx, {
      type: "pie",
      data: {
        labels: types.map((t) => labels_map[t[0]] || t[0]),
        datasets: [{ data: types.map((t) => t[1]), backgroundColor: PALETTE }],
      },
      options: baseOptions(),
    });
  }

  function renderHeatmap(data) {
    const rows = data.heatmap_ecarts_chapitre || [];
    const companies = data.entreprises || [];
    const container = document.getElementById("heatmap-container");
    if (!rows.length) { container.innerHTML = '<p class="text-muted">Aucune donnee.</p>'; return; }

    function colorFor(v) {
      if (v === null || v === undefined) return "";
      const abs = Math.min(Math.abs(v), 50);
      const alpha = 0.15 + (abs / 50) * 0.55;
      return v >= 0 ? `background-color: rgba(192,50,59,${alpha})` : `background-color: rgba(30,142,79,${alpha})`;
    }

    let html = '<table class="heatmap-table"><thead><tr><th>Chapitre</th>' + companies.map((c) => `<th>${c}</th>`).join("") + "</tr></thead><tbody>";
    rows.forEach((row) => {
      html += `<tr><td class="rowhead">${row.chapitre}</td>` + companies.map((c) => {
        const v = row[c];
        return `<td style="${colorFor(v)}">${v === null || v === undefined ? "-" : v.toFixed(1) + "%"}</td>`;
      }).join("") + "</tr>";
    });
    html += "</tbody></table>";
    container.innerHTML = html;
  }

  function renderAll(data) {
    lastData = data;
    renderKpis(data);
    renderTotals(data);
    renderConfidence(data);
    renderChapters(data);
    renderHistogram(data);
    renderMissing(data);
    renderVariants(data);
    renderHeatmap(data);
  }

  async function reload() {
    if (!AppState.projectId) return;
    try {
      const data = await API.getDashboard(AppState.projectId);
      renderAll(data);
    } catch (e) {
      showToast("Impossible de charger le dashboard : " + e.message, "danger");
    }
  }

  function setup() {
    document.getElementById("btn-refresh-dashboard").addEventListener("click", reload);
  }

  return {
    setup,
    reload,
    refreshChartsTheme() { if (lastData) renderAll(lastData); },
  };
})();
