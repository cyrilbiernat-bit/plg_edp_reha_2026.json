/* Controleur principal : etat applicatif, navigation, gestion des projets. */
const AppState = {
  projectId: null,
  projects: [],
};

const AppModule = (() => {
  function el(id) { return document.getElementById(id); }

  function switchView(viewId) {
    document.querySelectorAll(".app-view").forEach((v) => v.classList.add("d-none"));
    const view = el(viewId);
    if (view) view.classList.remove("d-none");
    document.querySelectorAll(".step-link").forEach((l) => l.classList.toggle("active", l.dataset.view === viewId));

    if (viewId === "view-comparison") GridModule.reload();
    if (viewId === "view-dashboard") DashboardModule.reload();
    if (viewId === "view-import") UploadModule.refreshFileLists();
  }

  async function loadProjects(selectId) {
    AppState.projects = await API.listProjects();
    const select = el("project-select");
    select.innerHTML = AppState.projects.length
      ? AppState.projects.map((p) => `<option value="${p.id}">${p.name}</option>`).join("")
      : '<option value="">Aucun projet</option>';

    let target = selectId || AppState.projectId || (AppState.projects[0] && AppState.projects[0].id);
    if (target && AppState.projects.find((p) => p.id === target)) {
      select.value = target;
      await selectProject(target);
    } else {
      AppState.projectId = null;
      renderProjectView(null);
    }
  }

  async function selectProject(id) {
    AppState.projectId = parseInt(id, 10) || null;
    localStorage.setItem("dpgf_last_project", AppState.projectId || "");
    if (!AppState.projectId) { renderProjectView(null); return; }
    const project = await API.getProject(AppState.projectId);
    renderProjectView(project);
    await UploadModule.refreshFileLists();
  }

  function renderProjectView(project) {
    el("no-project-msg").classList.toggle("d-none", !!project);
    el("project-card").classList.toggle("d-none", !project);
    if (project) {
      el("project-name").value = project.name;
      el("project-domain").value = project.domain || "";
      el("project-description").value = project.description || "";
    }
    refreshProjectSummary(project);
  }

  async function refreshProjectSummary(project) {
    if (!AppState.projectId) { el("project-summary").innerHTML = ""; return; }
    if (!project) {
      try { project = await API.getProject(AppState.projectId); } catch (e) { return; }
    }
    const files = await API.listFiles(AppState.projectId).catch(() => []);
    const dpgf = files.find((f) => f.kind === "DPGF");
    const offers = files.filter((f) => f.kind === "OFFER");

    el("project-summary").innerHTML = `
      <div class="col-md-3">
        <div class="kpi-card">
          <div class="kpi-label">DPGF de reference</div>
          <div class="kpi-value">${dpgf ? "✓" : "—"}</div>
          <div class="small text-muted">${dpgf ? dpgf.row_count + " lignes" : "non chargee"}</div>
        </div>
      </div>
      <div class="col-md-3">
        <div class="kpi-card">
          <div class="kpi-label">Offres entreprises</div>
          <div class="kpi-value">${offers.length}</div>
          <div class="small text-muted">${offers.map((o) => o.company_name).join(", ") || "aucune"}</div>
        </div>
      </div>
      <div class="col-md-3">
        <div class="kpi-card">
          <div class="kpi-label">Statut</div>
          <div class="kpi-value">${project.status}</div>
        </div>
      </div>
      <div class="col-md-3">
        <div class="kpi-card">
          <div class="kpi-label">Actions</div>
          <button class="btn btn-sm btn-primary mt-1" onclick="AppModule.switchView('view-import')">Importer des fichiers</button>
        </div>
      </div>`;
  }

  function wireNav() {
    document.querySelectorAll(".step-link").forEach((link) =>
      link.addEventListener("click", (e) => { e.preventDefault(); switchView(link.dataset.view); })
    );
  }

  function wireProjectControls() {
    el("project-select").addEventListener("change", (e) => selectProject(e.target.value));

    el("btn-new-project").addEventListener("click", () => {
      el("new-project-name").value = "";
      el("new-project-domain").value = "";
      new bootstrap.Modal(el("modal-new-project")).show();
    });

    el("btn-confirm-new-project").addEventListener("click", async () => {
      const name = el("new-project-name").value.trim();
      if (!name) { showToast("Merci de saisir un nom de projet.", "warning"); return; }
      const project = await API.createProject({ name, domain: el("new-project-domain").value || null });
      bootstrap.Modal.getInstance(el("modal-new-project")).hide();
      await loadProjects(project.id);
      switchView("view-import");
      showToast(`Projet "${project.name}" cree.`, "success");
    });

    el("btn-save-project").addEventListener("click", async () => {
      if (!AppState.projectId) return;
      await API.updateProject(AppState.projectId, {
        name: el("project-name").value,
        domain: el("project-domain").value || null,
        description: el("project-description").value || null,
      });
      await loadProjects(AppState.projectId);
      showToast("Projet enregistre.", "success");
    });

    el("btn-delete-project").addEventListener("click", async () => {
      if (!AppState.projectId) return;
      if (!confirm("Supprimer definitivement ce projet et toutes ses donnees ?")) return;
      await API.deleteProject(AppState.projectId);
      AppState.projectId = null;
      await loadProjects();
      switchView("view-project");
      showToast("Projet supprime.", "info");
    });

    el("btn-export").addEventListener("click", () => {
      if (!AppState.projectId) return;
      window.open(API.exportUrl(AppState.projectId), "_blank");
    });
  }

  async function init() {
    ThemeManager.init();
    MappingModal.init();
    RowDetailModal.init();
    UploadModule.setupDropzone("dpgf-dropzone", "dpgf-file-input", "DPGF", false);
    UploadModule.setupDropzone("offer-dropzone", "offer-file-input", "OFFER", true);
    MatchingModule.setup();
    GridModule.setup();
    DashboardModule.setup();
    wireNav();
    wireProjectControls();

    const last = parseInt(localStorage.getItem("dpgf_last_project") || "", 10);
    await loadProjects(last || undefined);
  }

  return { switchView, loadProjects, selectProject, refreshProjectSummary, init };
})();

document.addEventListener("DOMContentLoaded", () => {
  AppModule.init().catch((e) => showToast("Erreur d'initialisation : " + e.message, "danger"));
});
