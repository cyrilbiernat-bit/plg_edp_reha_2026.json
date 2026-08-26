/* Lancement et suivi (asynchrone) du rapprochement multi-niveaux. */
const MatchingModule = (() => {
  let pollTimer = null;

  const STAGE_LABELS = {
    init: "Initialisation...",
    chargement: "Chargement des lignes...",
    index_semantique_dpgf: "Indexation semantique de la DPGF (Sentence-Transformers + FAISS)...",
    rapprochement: "Rapprochement multi-niveaux (exact / approche / IA)...",
    analyse_prix: "Analyse statistique des prix...",
    termine: "Termine.",
    erreur: "Erreur.",
  };

  function setup() {
    document.getElementById("btn-run-matching").addEventListener("click", run);
  }

  async function run() {
    if (!AppState.projectId) return;
    const btn = document.getElementById("btn-run-matching");
    btn.disabled = true;
    document.getElementById("matching-result").innerHTML = "";
    document.getElementById("matching-progress-wrap").classList.remove("d-none");

    try {
      const { job_id } = await API.runMatching(AppState.projectId);
      const start = Date.now();
      clearInterval(pollTimer);
      pollTimer = setInterval(async () => {
        try {
          const status = await API.getJobStatus(AppState.projectId, job_id);
          updateProgress(status, start);
          if (status.done) {
            clearInterval(pollTimer);
            btn.disabled = false;
            if (status.error) {
              showToast("Erreur pendant le rapprochement : " + status.error, "danger");
            } else {
              showToast("Rapprochement termine avec succes.", "success");
              renderResult(status.result, (Date.now() - start) / 1000);
              if (window.AppModule) window.AppModule.refreshProjectSummary();
              if (window.GridModule) window.GridModule.reload();
              if (window.DashboardModule) window.DashboardModule.reload();
            }
          }
        } catch (e) {
          clearInterval(pollTimer);
          btn.disabled = false;
          showToast("Erreur : " + e.message, "danger");
        }
      }, 800);
    } catch (e) {
      btn.disabled = false;
      showToast("Impossible de lancer le rapprochement : " + e.message, "danger");
    }
  }

  function updateProgress(status, startMs) {
    const pct = status.total > 0 ? Math.round((status.processed / status.total) * 100) : (status.done ? 100 : 8);
    document.getElementById("matching-progress-bar").style.width = pct + "%";
    document.getElementById("matching-stage-label").textContent = STAGE_LABELS[status.stage] || status.stage;
    document.getElementById("matching-progress-label").textContent = status.total ? `${status.processed} / ${status.total} lignes` : "";
    document.getElementById("matching-timer").textContent = `Temps ecoule : ${((Date.now() - startMs) / 1000).toFixed(1)} s`;
  }

  function renderResult(result, seconds) {
    if (!result) return;
    const rows = Object.entries(result.companies || {}).map(
      ([name, info]) => `<tr><td>${name}</td><td>${info.total_offer_lines}</td></tr>`
    ).join("");
    document.getElementById("matching-result").innerHTML = `
      <div class="alert alert-success">
        <i class="bi bi-check-circle-fill"></i> Rapprochement termine en <strong>${seconds.toFixed(1)} s</strong>.
      </div>
      <table class="table table-sm w-auto">
        <thead><tr><th>Entreprise</th><th>Lignes traitees</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <a class="btn btn-primary btn-sm" data-view="view-comparison" onclick="AppModule.switchView('view-comparison')">
        <i class="bi bi-table"></i> Voir le tableau de comparaison
      </a>`;
  }

  return { setup };
})();
