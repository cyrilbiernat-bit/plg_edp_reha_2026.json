/* Gestion du theme clair/sombre. */
(function () {
  const KEY = "dpgf_theme";

  function apply(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const icon = document.querySelector("#btn-theme-toggle i");
    if (icon) {
      icon.className = theme === "dark" ? "bi bi-sun-fill" : "bi bi-moon-stars-fill";
    }
    const gridDiv = document.getElementById("comparison-grid");
    if (gridDiv) {
      gridDiv.classList.toggle("ag-theme-alpine-dark", theme === "dark");
      gridDiv.classList.toggle("ag-theme-alpine", theme !== "dark");
    }
  }

  window.ThemeManager = {
    init() {
      const saved = localStorage.getItem(KEY) || "light";
      apply(saved);
      document.getElementById("btn-theme-toggle").addEventListener("click", () => {
        const current = document.documentElement.getAttribute("data-theme");
        const next = current === "dark" ? "light" : "dark";
        localStorage.setItem(KEY, next);
        apply(next);
        if (window.DashboardModule && window.DashboardModule.refreshChartsTheme) {
          window.DashboardModule.refreshChartsTheme();
        }
      });
    },
    current() {
      return document.documentElement.getAttribute("data-theme") || "light";
    },
  };
})();
