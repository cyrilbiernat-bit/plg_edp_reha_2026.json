/* PRESENT HVAC DESIGNER — application
   Outil HTML autonome (aucune dépendance réseau, aucun backend) : tout
   l'état vit en mémoire + localStorage. Fichier volontairement en un seul
   bloc (comme metre_cvc_plb.html) pour rester copiable/distribuable sans
   étape de build côté utilisateur final. */
(function () {
  'use strict';

  /* ============================================================
   * Constantes & utilitaires
   * ============================================================ */
  var SLIDE_W = 1280, SLIDE_H = 720;
  var GRID_SIZE = 20, SNAP_THRESHOLD = 6;
  var MIN_SIZE = 24;
  var INDEX_KEY = 'phd:index';
  var THEME_KEY = 'phd:theme';
  function presKey(id) { return 'phd:presentation:' + id; }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function nowIso() { return new Date().toISOString(); }
  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function on(el, evt, handler) { el.addEventListener(evt, handler); }
  function debounce(fn, wait) {
    var t;
    return function () {
      var args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, wait);
    };
  }

  /* ============================================================
   * Bibliothèque métier CVC / Plomberie
   * ============================================================ */
  var LIBRARY_CATEGORIES = [
    { key: 'CTA', label: 'CTA', color: '#0b5fff' },
    { key: 'VENTILATION', label: 'Ventilation', color: '#0ea5e9' },
    { key: 'HYDRAULIQUE', label: 'Hydraulique', color: '#f97316' },
    { key: 'PLOMBERIE', label: 'Plomberie', color: '#22c55e' },
    { key: 'DESENFUMAGE', label: 'Désenfumage', color: '#ef4444' },
    { key: 'ENERGIE', label: 'Énergie', color: '#a855f7' }
  ];

  var HVAC_LIBRARY = [
    { key: 'cta-double-flux', category: 'CTA', label: 'CTA double flux', description: "Centrale de traitement d'air double flux avec récupération d'énergie", iconKey: 'ahu', tags: ['cta', 'double flux', 'récupération'] },
    { key: 'cta-simple-flux', category: 'CTA', label: 'CTA simple flux', description: "Centrale de traitement d'air simple flux", iconKey: 'ahu', tags: ['cta', 'simple flux'] },
    { key: 'rooftop', category: 'CTA', label: 'Rooftop', description: 'Unité de toiture tout-en-un', iconKey: 'rooftop', tags: ['rooftop', 'toiture'] },
    { key: 'echangeur-roue', category: 'CTA', label: 'Échangeur à roue', description: 'Récupérateur rotatif haut rendement', iconKey: 'wheel', tags: ['échangeur', 'roue'] },
    { key: 'batterie-chaude', category: 'CTA', label: 'Batterie chaude', description: 'Batterie de chauffe eau chaude ou électrique', iconKey: 'coilhot', tags: ['batterie', 'chaude'] },
    { key: 'batterie-froide', category: 'CTA', label: 'Batterie froide', description: 'Batterie froide à eau glacée ou détente directe', iconKey: 'coilcold', tags: ['batterie', 'froide'] },

    { key: 'reseau-gaines', category: 'VENTILATION', label: 'Réseau de gaines', description: 'Tronçon de gaine aéraulique', iconKey: 'duct', tags: ['gaine', 'réseau'] },
    { key: 'bouche', category: 'VENTILATION', label: 'Bouche', description: 'Bouche de soufflage / extraction', iconKey: 'diffuser', tags: ['bouche', 'diffuseur'] },
    { key: 'registre', category: 'VENTILATION', label: 'Registre', description: "Registre d'équilibrage ou coupe-feu", iconKey: 'damper', tags: ['registre'] },
    { key: 'vav', category: 'VENTILATION', label: 'VAV', description: 'Boîte à débit variable', iconKey: 'vav', tags: ['vav'] },
    { key: 'ventilateur', category: 'VENTILATION', label: 'Ventilateur', description: 'Ventilateur centrifuge ou hélicoïde', iconKey: 'fan', tags: ['ventilateur'] },

    { key: 'pac', category: 'HYDRAULIQUE', label: 'PAC', description: 'Pompe à chaleur air/eau ou eau/eau', iconKey: 'heatpump', tags: ['pac', 'pompe à chaleur'] },
    { key: 'groupe-froid', category: 'HYDRAULIQUE', label: 'Groupe froid', description: "Groupe de production d'eau glacée", iconKey: 'chiller', tags: ['groupe froid'] },
    { key: 'chaudiere', category: 'HYDRAULIQUE', label: 'Chaudière', description: 'Chaudière gaz condensation ou biomasse', iconKey: 'boiler', tags: ['chaudière'] },
    { key: 'ballon-ecs', category: 'HYDRAULIQUE', label: 'Ballon ECS', description: "Ballon de stockage d'eau chaude sanitaire", iconKey: 'tank', tags: ['ballon', 'ecs'] },
    { key: 'echangeur', category: 'HYDRAULIQUE', label: 'Échangeur', description: 'Échangeur à plaques', iconKey: 'plateexchanger', tags: ['échangeur'] },
    { key: 'pompe', category: 'HYDRAULIQUE', label: 'Pompe', description: 'Pompe de circulation à vitesse variable', iconKey: 'pump', tags: ['pompe'] },

    { key: 'production-ecs', category: 'PLOMBERIE', label: 'Production ECS', description: "Poste de production d'eau chaude sanitaire", iconKey: 'tank', tags: ['ecs'] },
    { key: 'bouclage', category: 'PLOMBERIE', label: 'Bouclage', description: 'Réseau de bouclage ECS', iconKey: 'loop', tags: ['bouclage'] },
    { key: 'reseau-ef-ecs', category: 'PLOMBERIE', label: 'Réseaux EF/ECS', description: "Réseau d'eau froide / eau chaude sanitaire", iconKey: 'pipe', tags: ['ef', 'ecs'] },
    { key: 'traitement-eau', category: 'PLOMBERIE', label: "Traitement d'eau", description: 'Adoucisseur, filtration, anti-légionelle', iconKey: 'filter', tags: ['traitement'] },

    { key: 'tourelle', category: 'DESENFUMAGE', label: 'Tourelle', description: "Tourelle d'extraction de désenfumage", iconKey: 'turret', tags: ['tourelle'] },
    { key: 'volet', category: 'DESENFUMAGE', label: 'Volet', description: 'Volet de désenfumage motorisé', iconKey: 'shutter', tags: ['volet'] },
    { key: 'conduit-desenfumage', category: 'DESENFUMAGE', label: 'Conduit', description: 'Conduit coupe-feu de désenfumage', iconKey: 'duct', tags: ['conduit'] },

    { key: 'panneaux-pv', category: 'ENERGIE', label: 'Panneaux PV', description: 'Champ photovoltaïque', iconKey: 'solar', tags: ['photovoltaïque'] },
    { key: 'gtb', category: 'ENERGIE', label: 'GTB', description: 'Gestion technique du bâtiment', iconKey: 'bms', tags: ['gtb'] },
    { key: 'comptage', category: 'ENERGIE', label: 'Comptage', description: "Comptage d'énergie et sous-comptage", iconKey: 'meter', tags: ['comptage'] }
  ];

  function findLibraryItem(key) {
    for (var i = 0; i < HVAC_LIBRARY.length; i++) if (HVAC_LIBRARY[i].key === key) return HVAC_LIBRARY[i];
    return null;
  }
  function categoryColor(catKey) {
    for (var i = 0; i < LIBRARY_CATEGORIES.length; i++) if (LIBRARY_CATEGORIES[i].key === catKey) return LIBRARY_CATEGORIES[i].color;
    return '#0b5fff';
  }

  /* Icônes schématiques — trait unique 24x24 (stroke=currentColor), style
     cohérent volontairement simplifié (voir docs/DESIGN_SYSTEM du dépôt) */
  var ICON_PATHS = {
    ahu: '<rect x="2" y="7" width="20" height="10" rx="1.5"/><line x1="7" y1="7" x2="7" y2="17"/><line x1="12" y1="7" x2="12" y2="17"/><line x1="17" y1="7" x2="17" y2="17"/><path d="M2 12h4M22 12h-4"/>',
    rooftop: '<rect x="3" y="9" width="18" height="9" rx="1.5"/><path d="M3 9l9-5 9 5"/><circle cx="12" cy="13.5" r="2"/>',
    wheel: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3L6.3 17.7"/>',
    coilhot: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M8 4v16M12 4v16M16 4v16" stroke="#f97316"/>',
    coilcold: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M8 4v16M12 4v16M16 4v16" stroke="#0ea5e9"/>',
    duct: '<rect x="2" y="9" width="20" height="6" rx="1"/><line x1="6" y1="9" x2="6" y2="15"/><line x1="18" y1="9" x2="18" y2="15"/>',
    diffuser: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
    damper: '<rect x="3" y="8" width="18" height="8" rx="1"/><line x1="6" y1="10" x2="18" y2="14"/>',
    vav: '<rect x="4" y="6" width="16" height="12" rx="1.5"/><path d="M8 10l4 4 4-4"/>',
    fan: '<circle cx="12" cy="12" r="2"/><path d="M12 10c0-3 2-6 5-6s3 4 0 6M12 14c0 3-2 6-5 6s-3-4 0-6M10 12c-3 0-6-2-6-5s4-3 6 0M14 12c3 0 6 2 6 5s-4 3-6 0"/>',
    heatpump: '<rect x="2" y="6" width="14" height="12" rx="1.5"/><path d="M18 10c1.5 0 4 1 4 4s-2.5 4-4 4"/><line x1="5" y1="9" x2="5" y2="15"/><line x1="9" y1="9" x2="9" y2="15"/>',
    chiller: '<rect x="2" y="5" width="20" height="14" rx="1.5"/><path d="M7 5v14M12 5v14M17 5v14"/>',
    boiler: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 8c0-1.5 1-2 1-3.5M13 8c0-1.5 1-2 1-3.5" stroke="#f97316"/><line x1="6" y1="14" x2="18" y2="14"/>',
    tank: '<rect x="7" y="2" width="10" height="20" rx="5"/><line x1="7" y1="9" x2="17" y2="9"/>',
    plateexchanger: '<rect x="4" y="3" width="16" height="18" rx="1"/><line x1="8" y1="3" x2="8" y2="21"/><line x1="12" y1="3" x2="12" y2="21"/><line x1="16" y1="3" x2="16" y2="21"/>',
    pump: '<circle cx="10" cy="12" r="6"/><path d="M16 12h5l-2-2m2 2l-2 2"/>',
    loop: '<path d="M4 12a8 4 0 1 0 16 0 8 4 0 1 0-16 0"/><path d="M12 8v8" stroke-dasharray="2 2"/>',
    pipe: '<path d="M3 8h10a4 4 0 0 1 4 4v4"/><circle cx="19" cy="19" r="2"/>',
    filter: '<path d="M4 4h16l-6 8v6l-4 2v-8L4 4z"/>',
    turret: '<path d="M8 21V9l4-6 4 6v12"/><line x1="6" y1="21" x2="18" y2="21"/><line x1="8" y1="13" x2="16" y2="13"/>',
    shutter: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="14" x2="20" y2="14"/><line x1="4" y1="19" x2="20" y2="19"/>',
    solar: '<rect x="2" y="6" width="20" height="12" rx="1" transform="skewX(-6)"/><line x1="8" y1="6" x2="8" y2="18"/><line x1="14" y1="6" x2="14" y2="18"/><line x1="2" y1="12" x2="22" y2="12"/>',
    bms: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M7 20h10M12 16v4"/><path d="M7 9l3 3 3-4 4 3"/>',
    meter: '<circle cx="12" cy="13" r="8"/><path d="M12 13l4-4"/><path d="M9 5.5V4M15 5.5V4"/>'
  };
  function iconSvg(iconKey, extraAttrs) {
    var inner = ICON_PATHS[iconKey] || ICON_PATHS.duct;
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" ' +
      'stroke-linecap="round" stroke-linejoin="round" ' + (extraAttrs || '') + '>' + inner + '</svg>';
  }

  /* ============================================================
   * Templates de présentation
   * ============================================================ */
  var TEMPLATES = [
    { key: 'soutenance-ao', name: 'Soutenance AO', description: "Trame de soutenance d'appel d'offres CVC/Plomberie", sections: ['Couverture', 'Équipe projet', 'Compréhension du besoin', 'Solutions techniques', 'Méthodologie', 'Planning', 'Conclusion'] },
    { key: 'conception-realisation', name: 'Conception-réalisation', description: 'Dossier de conception pour marché en conception-réalisation', sections: ['Couverture', 'Analyse du programme', 'Concept énergétique', 'Dimensionnements', 'Estimations', 'Planning', 'Conclusion'] },
    { key: 'rehabilitation', name: 'Réhabilitation', description: "Présentation d'un projet de réhabilitation CVC/Plomberie", sections: ['Couverture', 'État des lieux', 'Contraintes', 'Solutions proposées', 'Phasage travaux', 'Estimations', 'Conclusion'] },
    { key: 'offre-commerciale', name: 'Offre commerciale', description: 'Présentation commerciale synthétique orientée bénéfices client', sections: ['Couverture', "Compréhension de l'enjeu", 'Notre solution', 'Références', 'Chiffrage', 'Prochaines étapes'] },
    { key: 'note-methodologique', name: 'Note méthodologique', description: "Note méthodologique détaillée pour dossier d'offre", sections: ['Couverture', 'Organisation', 'Phasage', 'Moyens', 'Contrôle qualité', 'Sécurité/Environnement'] }
  ];
  function findTemplate(key) {
    for (var i = 0; i < TEMPLATES.length; i++) if (TEMPLATES[i].key === key) return TEMPLATES[i];
    return null;
  }

  /* ============================================================
   * Assistants métier — calculs de pré-dimensionnement indicatifs
   * ============================================================ */
  var AIR_FACTOR = 0.34;   // Wh/(m3.K)
  var WATER_FACTOR = 1.163; // Wh/(L.K)

  function computeCTA(inp) {
    var deltaT = Math.abs(inp.tempExtraction - inp.tempSoufflage);
    var brute = (AIR_FACTOR * inp.debitM3h * deltaT) / 1000;
    var recuperee = brute * inp.rendementRoue;
    return {
      'ΔT (K)': round1(deltaT),
      'Puissance récupérée (kW)': round1(recuperee),
      'Puissance brute sans roue (kW)': round1(brute),
      'Économie annuelle estimée (kWh)': Math.round(recuperee * 2000)
    };
  }
  function computeECS(inp) {
    var deltaT = inp.temperatureConsigne - 10;
    var energie = (WATER_FACTOR * inp.besoinJournalierLitres * deltaT) / 1000;
    return {
      'Énergie journalière (kWh)': round1(energie),
      'Puissance moyenne (kW)': round2(energie / 24),
      'Taux de renouvellement / jour': round2(inp.besoinJournalierLitres / inp.volumeStockageLitres)
    };
  }
  function computePAC(inp) {
    var deltaT = Math.abs(inp.regimeEauDepart - inp.regimeEauRetour);
    var elec = inp.puissanceKw / inp.cop;
    var debit = deltaT > 0 ? (inp.puissanceKw * 1000) / (WATER_FACTOR * deltaT) / 1000 : 0;
    return {
      'ΔT (K)': round1(deltaT),
      'Puissance électrique (kW)': round1(elec),
      'Débit eau (m³/h)': round2(debit),
      'Puissance frigorifique récupérée (kW)': round1(inp.puissanceKw - elec)
    };
  }
  function round1(v) { return Math.round(v * 10) / 10; }
  function round2(v) { return Math.round(v * 100) / 100; }

  /* ============================================================
   * Persistance locale (localStorage)
   * ============================================================ */
  function readIndex() {
    try { return JSON.parse(localStorage.getItem(INDEX_KEY) || '[]'); } catch (e) { return []; }
  }
  function writeIndex(list) {
    try { localStorage.setItem(INDEX_KEY, JSON.stringify(list)); } catch (e) { /* stockage plein — non bloquant */ }
  }
  function persistPresentation(pres) {
    try {
      localStorage.setItem(presKey(pres.id), JSON.stringify(pres));
      var index = readIndex().filter(function (e) { return e.id !== pres.id; });
      index.unshift({ id: pres.id, title: pres.title, templateKey: pres.templateKey, updatedAt: pres.updatedAt });
      writeIndex(index);
    } catch (e) { /* ignore */ }
  }
  function listPresentations() {
    return readIndex().sort(function (a, b) { return a.updatedAt < b.updatedAt ? 1 : -1; });
  }
  function loadPresentationById(id) {
    try {
      var raw = localStorage.getItem(presKey(id));
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function deletePresentationById(id) {
    localStorage.removeItem(presKey(id));
    writeIndex(readIndex().filter(function (e) { return e.id !== id; }));
  }

  /* ============================================================
   * Fabriques présentation / slide / élément
   * ============================================================ */
  function emptySlide(order) {
    return { id: uid('slide'), order: order, background: { value: '#FFFFFF' }, notes: '', elements: [] };
  }

  function titleSlide(text, order) {
    var slide = emptySlide(order);
    slide.elements.push({
      id: uid('el'), type: 'text', x: 64, y: 300, width: SLIDE_W - 128, height: 100,
      rotation: 0, zIndex: 1, locked: false,
      props: { text: text, fontSize: 34, fontWeight: 700, color: '#0a2540', align: 'left', lineHeight: 1.15 }
    });
    return slide;
  }

  function createPresentation(title, templateKey) {
    var tpl = templateKey ? findTemplate(templateKey) : null;
    var slides = tpl ? tpl.sections.map(function (s, i) { return titleSlide(s, i); }) : [emptySlide(0)];
    return {
      id: uid('pres'), title: title || 'Présentation sans titre', templateKey: templateKey || null,
      theme: { colorPrimary: '#0b5fff', colorSecondary: '#0a2540', colorAccent: '#00c2a8' },
      slides: slides, updatedAt: nowIso()
    };
  }

  /* ============================================================
   * État applicatif
   * ============================================================ */
  var state = {
    view: 'dashboard',
    presentation: null,
    activeSlideId: null,
    selectedElementId: null,
    zoom: 0.75,
    gridEnabled: true,
    history: { past: [], future: [] },
    libCategory: 'CTA',
    libQuery: '',
    rpTab: 'properties',
    assistantKind: 'CTA'
  };

  function currentSlide() {
    if (!state.presentation) return null;
    var slides = state.presentation.slides;
    for (var i = 0; i < slides.length; i++) if (slides[i].id === state.activeSlideId) return slides[i];
    return slides[0] || null;
  }
  function currentElement() {
    var slide = currentSlide();
    if (!slide || !state.selectedElementId) return null;
    for (var i = 0; i < slide.elements.length; i++) if (slide.elements[i].id === state.selectedElementId) return slide.elements[i];
    return null;
  }
  function touch() { state.presentation.updatedAt = nowIso(); }
  function persist() { if (state.presentation) persistPresentation(state.presentation); }
  function commitHistory() {
    state.history.past.push(deepClone(state.presentation));
    if (state.history.past.length > 50) state.history.past.shift();
    state.history.future = [];
  }
  function undo() {
    if (!state.history.past.length) return;
    state.history.future.unshift(deepClone(state.presentation));
    state.presentation = state.history.past.pop();
    if (!currentSlide()) state.activeSlideId = state.presentation.slides[0].id;
    state.selectedElementId = null;
    persist(); renderEditor(); updateHistoryButtons();
  }
  function redo() {
    if (!state.history.future.length) return;
    state.history.past.push(deepClone(state.presentation));
    state.presentation = state.history.future.shift();
    state.selectedElementId = null;
    persist(); renderEditor(); updateHistoryButtons();
  }

  /* ============================================================
   * Thème clair / sombre
   * ============================================================ */
  function initTheme() {
    var t = 'light';
    try { t = localStorage.getItem(THEME_KEY) || 'light'; } catch (e) { /* ignore */ }
    applyTheme(t);
  }
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    qsa('.btn.icon[id^="btn-theme"]').forEach(function (b) { b.textContent = t === 'dark' ? '🌙' : '☀️'; });
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* ignore */ }
  }
  function toggleTheme() {
    var t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(t);
  }

  /* ============================================================
   * Navigation entre vues
   * ============================================================ */
  function goDashboard() {
    state.view = 'dashboard';
    state.presentation = null;
    qs('#view-dashboard').hidden = false;
    qs('#view-editor').hidden = true;
    renderDashboard();
  }
  function goEditor(presentation) {
    state.view = 'editor';
    state.presentation = presentation;
    state.activeSlideId = presentation.slides[0].id;
    state.selectedElementId = null;
    state.history = { past: [], future: [] };
    qs('#view-dashboard').hidden = true;
    qs('#view-editor').hidden = false;
    renderEditor();
  }
  function createAndOpen(templateKey, title) {
    var pres = createPresentation(title, templateKey);
    persistPresentation(pres);
    goEditor(pres);
  }

  /* ============================================================
   * Rendu — Dashboard
   * ============================================================ */
  function renderDashboard() {
    var grid = qs('#template-grid');
    grid.innerHTML = TEMPLATES.map(function (tpl) {
      return '' +
        '<div class="card template-card" data-tpl="' + tpl.key + '">' +
        '  <div class="thumb">' + escapeHtml(tpl.name) + '</div>' +
        '  <div class="body">' +
        '    <h3>' + escapeHtml(tpl.name) + '</h3>' +
        '    <p>' + escapeHtml(tpl.description) + '</p>' +
        '    <div class="meta">' + tpl.sections.length + ' sections · ' + escapeHtml(tpl.sections.slice(0, 3).join(', ')) + '…</div>' +
        '  </div>' +
        '</div>';
    }).join('');
    qsa('.template-card', grid).forEach(function (card) {
      on(card, 'click', function () {
        var tpl = findTemplate(card.getAttribute('data-tpl'));
        createAndOpen(tpl.key, tpl.name);
      });
    });

    var recent = listPresentations();
    qs('#recent-empty').hidden = recent.length > 0;
    var rgrid = qs('#recent-grid');
    rgrid.innerHTML = recent.map(function (p) {
      var date = new Date(p.updatedAt).toLocaleString('fr-FR');
      return '' +
        '<div class="card recent-card" data-id="' + p.id + '">' +
        '  <button class="del" data-del="' + p.id + '">Supprimer</button>' +
        '  <h3>' + escapeHtml(p.title) + '</h3>' +
        '  <p>' + date + '</p>' +
        '</div>';
    }).join('');
    qsa('.recent-card', rgrid).forEach(function (card) {
      on(card, 'click', function (e) {
        if (e.target.hasAttribute('data-del')) return;
        var pres = loadPresentationById(card.getAttribute('data-id'));
        if (pres) goEditor(pres);
      });
    });
    qsa('[data-del]', rgrid).forEach(function (btn) {
      on(btn, 'click', function (e) {
        e.stopPropagation();
        deletePresentationById(btn.getAttribute('data-del'));
        renderDashboard();
      });
    });
  }

  /* ============================================================
   * Historique (undo/redo)
   * ============================================================ */
  function updateHistoryButtons() {
    var u = qs('#btn-undo'), r = qs('#btn-redo');
    if (u) u.disabled = state.history.past.length === 0;
    if (r) r.disabled = state.history.future.length === 0;
  }
  function pushHistorySnapshot() {
    state.history.past.push(deepClone(state.presentation));
    if (state.history.past.length > 50) state.history.past.shift();
    state.history.future = [];
    updateHistoryButtons();
  }

  /* ============================================================
   * Magnétisme & guides d'alignement
   * ============================================================ */
  function candidateXs(box) { return [box.x, box.x + box.width / 2, box.x + box.width]; }
  function candidateYs(box) { return [box.y, box.y + box.height / 2, box.y + box.height]; }

  function snapBox(box, others, gridEnabled) {
    var targetsX = [0, SLIDE_W / 2, SLIDE_W];
    var targetsY = [0, SLIDE_H / 2, SLIDE_H];
    others.forEach(function (el) {
      targetsX = targetsX.concat(candidateXs(el));
      targetsY = targetsY.concat(candidateYs(el));
    });

    var bestDx = gridEnabled ? SNAP_THRESHOLD + 1 : Infinity;
    var snappedX = box.x, vGuides = [];
    candidateXs(box).forEach(function (cx) {
      targetsX.forEach(function (t) {
        var d = Math.abs(cx - t);
        if (d <= SNAP_THRESHOLD && d < bestDx) { bestDx = d; snappedX = box.x + (t - cx); }
      });
    });
    if (snappedX !== box.x) {
      candidateXs({ x: snappedX, width: box.width }).forEach(function (cx) {
        if (targetsX.some(function (t) { return Math.abs(cx - t) < 0.5; })) vGuides.push(cx);
      });
    } else if (gridEnabled) {
      snappedX = Math.round(box.x / GRID_SIZE) * GRID_SIZE;
    }

    var bestDy = gridEnabled ? SNAP_THRESHOLD + 1 : Infinity;
    var snappedY = box.y, hGuides = [];
    candidateYs(box).forEach(function (cy) {
      targetsY.forEach(function (t) {
        var d = Math.abs(cy - t);
        if (d <= SNAP_THRESHOLD && d < bestDy) { bestDy = d; snappedY = box.y + (t - cy); }
      });
    });
    if (snappedY !== box.y) {
      candidateYs({ y: snappedY, height: box.height }).forEach(function (cy) {
        if (targetsY.some(function (t) { return Math.abs(cy - t) < 0.5; })) hGuides.push(cy);
      });
    } else if (gridEnabled) {
      snappedY = Math.round(box.y / GRID_SIZE) * GRID_SIZE;
    }

    return { x: snappedX, y: snappedY, verticalGuides: vGuides, horizontalGuides: hGuides };
  }

  function drawGuides(vList, hList) {
    qsa('.guide-v, .guide-h', qs('#slide-inner')).forEach(function (n) { n.remove(); });
    var inner = qs('#slide-inner');
    (vList || []).forEach(function (x) {
      var d = document.createElement('div');
      d.className = 'guide-v'; d.style.left = x + 'px'; inner.appendChild(d);
    });
    (hList || []).forEach(function (y) {
      var d = document.createElement('div');
      d.className = 'guide-h'; d.style.top = y + 'px'; inner.appendChild(d);
    });
  }
  function clearGuides() { qsa('.guide-v, .guide-h', qs('#slide-inner')).forEach(function (n) { n.remove(); }); }

  /* ============================================================
   * Rendu des éléments de slide
   * ============================================================ */
  function findElementById(slide, id) {
    for (var i = 0; i < slide.elements.length; i++) if (slide.elements[i].id === id) return slide.elements[i];
    return null;
  }

  function elementContentHtml(elData) {
    var p = elData.props;
    switch (elData.type) {
      case 'text':
        return '<div class="el-content el-text" style="font-size:' + p.fontSize + 'px;font-weight:' + p.fontWeight +
          ';color:' + p.color + ';text-align:' + p.align + ';line-height:' + p.lineHeight + ';">' + escapeHtml(p.text) + '</div>';
      case 'image':
        return '<div class="el-content"><img src="' + p.src + '" style="width:100%;height:100%;object-fit:' + p.fit + ';border-radius:' + p.radius + 'px;" draggable="false"/></div>';
      case 'icon': {
        var item = findLibraryItem(p.libraryKey);
        return '<div class="el-content el-icon-box" style="color:' + p.color + ';">' +
          iconSvg(item ? item.iconKey : 'duct') + '<span>' + escapeHtml(item ? item.label : '') + '</span></div>';
      }
      case 'shape': {
        var inner;
        if (p.kind === 'ellipse') inner = '<ellipse cx="50%" cy="50%" rx="50%" ry="50%" fill="' + p.fill + '" stroke="' + p.stroke + '" stroke-width="' + p.strokeWidth + '"/>';
        else if (p.kind === 'line' || p.kind === 'arrow') inner = '<line x1="0" y1="50%" x2="100%" y2="50%" stroke="' + p.stroke + '" stroke-width="' + p.strokeWidth + '"/>';
        else inner = '<rect x="0" y="0" width="100%" height="100%" rx="' + (p.radius || 0) + '" fill="' + p.fill + '" stroke="' + p.stroke + '" stroke-width="' + p.strokeWidth + '"/>';
        return '<div class="el-content el-shape"><svg preserveAspectRatio="none">' + inner + '</svg></div>';
      }
      case 'table': {
        var head = '<tr>' + p.columns.map(function (c) { return '<th style="background:' + p.headerColor + ';">' + escapeHtml(c) + '</th>'; }).join('') + '</tr>';
        var body = p.rows.map(function (row) { return '<tr>' + row.map(function (c) { return '<td>' + escapeHtml(c) + '</td>'; }).join('') + '</tr>'; }).join('');
        return '<div class="el-content"><table class="el-table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
      }
      default:
        return '<div class="el-content"></div>';
    }
  }

  var HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

  function elementHtml(elData, selected) {
    var style = 'left:' + elData.x + 'px;top:' + elData.y + 'px;width:' + elData.width + 'px;height:' + elData.height + 'px;' +
      'z-index:' + elData.zIndex + ';' + (elData.rotation ? 'transform:rotate(' + elData.rotation + 'deg);' : '');
    var handles = '';
    if (selected && !elData.locked) {
      handles = HANDLES.map(function (h) { return '<div class="handle ' + h + '" data-handle="' + h + '"></div>'; }).join('');
    }
    return '<div class="el' + (selected ? ' selected' : '') + '" data-id="' + elData.id + '" style="' + style + '">' +
      elementContentHtml(elData) + handles + '</div>';
  }

  /* ============================================================
   * Rendu — Canvas
   * ============================================================ */
  function renderCanvas() {
    var slide = currentSlide();
    if (!slide) return;
    var canvas = qs('#slide-canvas');
    canvas.style.width = (SLIDE_W * state.zoom) + 'px';
    canvas.style.height = (SLIDE_H * state.zoom) + 'px';
    canvas.style.background = slide.background.value;

    var inner = qs('#slide-inner');
    inner.className = 'slide-inner' + (state.gridEnabled ? ' slide-grid' : '');
    inner.style.transform = 'scale(' + state.zoom + ')';

    var sorted = slide.elements.slice().sort(function (a, b) { return a.zIndex - b.zIndex; });
    inner.innerHTML = sorted.map(function (el) { return elementHtml(el, el.id === state.selectedElementId); }).join('');
  }

  /* ============================================================
   * Interactions canvas — sélection / déplacement / redimensionnement
   * ============================================================ */
  var dragCtx = null;

  function toSlideSpace(clientX, clientY) {
    var rect = qs('#slide-canvas').getBoundingClientRect();
    return { x: (clientX - rect.left) / state.zoom, y: (clientY - rect.top) / state.zoom };
  }

  function selectElement(id) {
    state.selectedElementId = id;
    renderCanvas();
    renderRightPanel();
  }

  function bindCanvasInteractions() {
    var inner = qs('#slide-inner');
    on(inner, 'pointerdown', function (e) {
      var handleEl = e.target.closest ? e.target.closest('.handle') : null;
      var elNode = e.target.closest ? e.target.closest('.el') : null;
      if (handleEl && elNode) { e.stopPropagation(); startResize(e, handleEl.getAttribute('data-handle'), elNode); return; }
      if (elNode) { e.stopPropagation(); startMove(e, elNode); return; }
    });
    on(qs('#slide-canvas'), 'pointerdown', function (e) {
      if (e.target === qs('#slide-canvas')) { selectElement(null); }
    });
    on(qs('#slide-canvas'), 'dragover', function (e) { e.preventDefault(); });
    on(qs('#slide-canvas'), 'drop', onLibraryDrop);
  }

  function startMove(e, node) {
    var slide = currentSlide();
    var id = node.getAttribute('data-id');
    var elData = findElementById(slide, id);
    if (!elData || elData.locked) { selectElement(id); return; }
    if (state.selectedElementId !== id) {
      selectElement(id);
      node = qs('.el[data-id="' + id + '"]');
    }
    var maxZ = 0;
    slide.elements.forEach(function (el) { if (el.zIndex > maxZ) maxZ = el.zIndex; });
    node.style.zIndex = maxZ + 1;

    var p = toSlideSpace(e.clientX, e.clientY);
    dragCtx = {
      kind: 'move', elId: id, node: node,
      startPointer: p,
      startBox: { x: elData.x, y: elData.y, width: elData.width, height: elData.height },
      finalBox: { x: elData.x, y: elData.y }, newZ: maxZ + 1
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
  }

  function startResize(e, handle, node) {
    var slide = currentSlide();
    var id = node.getAttribute('data-id');
    var elData = findElementById(slide, id);
    if (!elData) return;
    var p = toSlideSpace(e.clientX, e.clientY);
    dragCtx = {
      kind: 'resize', handle: handle, elId: id, node: node,
      startPointer: p,
      startBox: { x: elData.x, y: elData.y, width: elData.width, height: elData.height },
      finalBox: { x: elData.x, y: elData.y, width: elData.width, height: elData.height }
    };
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
  }

  function onDragMove(e) {
    if (!dragCtx) return;
    var slide = currentSlide();
    var others = slide.elements.filter(function (el) { return el.id !== dragCtx.elId; });
    var p = toSlideSpace(e.clientX, e.clientY);
    var dx = p.x - dragCtx.startPointer.x, dy = p.y - dragCtx.startPointer.y;

    if (dragCtx.kind === 'move') {
      var proposed = { x: dragCtx.startBox.x + dx, y: dragCtx.startBox.y + dy, width: dragCtx.startBox.width, height: dragCtx.startBox.height };
      var snapped = snapBox(proposed, others, state.gridEnabled);
      var x = clamp(snapped.x, 0, SLIDE_W - proposed.width);
      var y = clamp(snapped.y, 0, SLIDE_H - proposed.height);
      dragCtx.node.style.left = x + 'px';
      dragCtx.node.style.top = y + 'px';
      dragCtx.finalBox = { x: x, y: y };
      drawGuides(snapped.verticalGuides, snapped.horizontalGuides);
    } else if (dragCtx.kind === 'resize') {
      var b = dragCtx.startBox, h = dragCtx.handle;
      var nx = b.x, ny = b.y, nw = b.width, nh = b.height;
      if (h.indexOf('e') !== -1) nw = Math.max(MIN_SIZE, b.width + dx);
      if (h.indexOf('s') !== -1) nh = Math.max(MIN_SIZE, b.height + dy);
      if (h.indexOf('w') !== -1) { nw = Math.max(MIN_SIZE, b.width - dx); nx = b.x + b.width - nw; }
      if (h.indexOf('n') !== -1) { nh = Math.max(MIN_SIZE, b.height - dy); ny = b.y + b.height - nh; }
      dragCtx.node.style.left = nx + 'px';
      dragCtx.node.style.top = ny + 'px';
      dragCtx.node.style.width = nw + 'px';
      dragCtx.node.style.height = nh + 'px';
      dragCtx.finalBox = { x: nx, y: ny, width: nw, height: nh };
    }
  }

  function onDragEnd() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    if (!dragCtx) return;
    clearGuides();
    var slide = currentSlide();
    var elData = findElementById(slide, dragCtx.elId);
    if (elData) {
      pushHistorySnapshot();
      elData.x = dragCtx.finalBox.x;
      elData.y = dragCtx.finalBox.y;
      if (dragCtx.kind === 'resize') { elData.width = dragCtx.finalBox.width; elData.height = dragCtx.finalBox.height; }
      if (dragCtx.newZ) elData.zIndex = dragCtx.newZ;
      touch(); persist();
      renderCanvas(); renderSlidesStrip(); renderRightPanel();
    }
    dragCtx = null;
  }

  function onLibraryDrop(e) {
    e.preventDefault();
    var raw = e.dataTransfer.getData('text/plain') || '';
    if (raw.indexOf('hvaclib:') !== 0) return;
    var key = raw.slice('hvaclib:'.length);
    var item = findLibraryItem(key);
    if (!item) return;
    var slide = currentSlide();
    var p = toSlideSpace(e.clientX, e.clientY);
    var size = 120;
    var maxZ = 0;
    slide.elements.forEach(function (el) { if (el.zIndex > maxZ) maxZ = el.zIndex; });
    pushHistorySnapshot();
    slide.elements.push({
      id: uid('el'), type: 'icon',
      x: clamp(p.x - size / 2, 0, SLIDE_W - size), y: clamp(p.y - size / 2, 0, SLIDE_H - size),
      width: size, height: size, rotation: 0, zIndex: maxZ + 1, locked: false,
      props: { libraryKey: item.key, color: categoryColor(item.category) }
    });
    touch(); persist();
    state.selectedElementId = slide.elements[slide.elements.length - 1].id;
    renderCanvas(); renderSlidesStrip(); renderRightPanel();
  }

  /* ============================================================
   * Rendu — Bibliothèque métiers (sidebar)
   * ============================================================ */
  function renderLibrary() {
    var catWrap = qs('#lib-categories');
    catWrap.innerHTML = LIBRARY_CATEGORIES.map(function (c) {
      var active = !state.libQuery && state.libCategory === c.key;
      return '<button class="cat-btn' + (active ? ' active' : '') + '" data-cat="' + c.key + '" style="' +
        (active ? 'background:' + c.color + ';' : '') + '">' + escapeHtml(c.label) + '</button>';
    }).join('');
    qsa('.cat-btn', catWrap).forEach(function (btn) {
      on(btn, 'click', function () {
        state.libCategory = btn.getAttribute('data-cat');
        state.libQuery = '';
        qs('#lib-search-input').value = '';
        renderLibrary();
      });
    });

    var items;
    if (state.libQuery.trim()) {
      var q = state.libQuery.toLowerCase();
      items = HVAC_LIBRARY.filter(function (i) {
        return i.label.toLowerCase().indexOf(q) !== -1 || i.tags.some(function (t) { return t.indexOf(q) !== -1; });
      });
    } else {
      items = HVAC_LIBRARY.filter(function (i) { return i.category === state.libCategory; });
    }

    var grid = qs('#lib-grid');
    if (!items.length) {
      grid.innerHTML = '<div class="lib-empty">Aucun résultat.</div>';
      return;
    }
    grid.innerHTML = items.map(function (item) {
      return '<div class="lib-item" draggable="true" data-key="' + item.key + '" title="' + escapeHtml(item.description) + '">' +
        iconSvg(item.iconKey) + '<span>' + escapeHtml(item.label) + '</span></div>';
    }).join('');
    qsa('.lib-item', grid).forEach(function (node) {
      on(node, 'dragstart', function (e) {
        e.dataTransfer.setData('text/plain', 'hvaclib:' + node.getAttribute('data-key'));
        e.dataTransfer.effectAllowed = 'copy';
      });
    });
  }

  /* ============================================================
   * Rendu — Bandeau de slides
   * ============================================================ */
  function renderSlidesStrip() {
    var strip = qs('#slides-strip');
    var slides = state.presentation.slides.slice().sort(function (a, b) { return a.order - b.order; });
    var scale = 140 / SLIDE_W;
    var html = slides.map(function (slide, i) {
      var thumbEls = slide.elements.map(function (el) {
        return '<div style="position:absolute;left:' + el.x + 'px;top:' + el.y + 'px;width:' + el.width + 'px;height:' + el.height + 'px;background:rgba(100,116,139,0.35);border-radius:2px;"></div>';
      }).join('');
      return '' +
        '<div class="slide-thumb-wrap">' +
        '  <div class="slide-thumb' + (slide.id === state.activeSlideId ? ' active' : '') + '" data-slide="' + slide.id + '" style="background:' + slide.background.value + ';">' +
        '    <div style="position:absolute;left:0;top:0;width:' + SLIDE_W + 'px;height:' + SLIDE_H + 'px;transform:scale(' + scale + ');transform-origin:top left;">' + thumbEls + '</div>' +
        '    <span class="num">' + (i + 1) + '</span>' +
        '  </div>' +
        '  <div class="slide-thumb-actions">' +
        '    <button data-dup="' + slide.id + '">Dupliquer</button><span>·</span><button class="del" data-delslide="' + slide.id + '">Supprimer</button>' +
        '  </div>' +
        '</div>';
    }).join('');
    strip.innerHTML = html + '<button id="btn-add-slide" class="add-slide-btn">+ Slide</button>';

    qsa('.slide-thumb', strip).forEach(function (t) {
      on(t, 'click', function () {
        state.activeSlideId = t.getAttribute('data-slide');
        state.selectedElementId = null;
        renderCanvas(); renderSlidesStrip(); renderRightPanel();
      });
    });
    qsa('[data-dup]', strip).forEach(function (b) {
      on(b, 'click', function (e) { e.stopPropagation(); duplicateSlide(b.getAttribute('data-dup')); });
    });
    qsa('[data-delslide]', strip).forEach(function (b) {
      on(b, 'click', function (e) { e.stopPropagation(); removeSlide(b.getAttribute('data-delslide')); });
    });
    on(qs('#btn-add-slide'), 'click', function () { addSlide(); });
  }

  function addSlide() {
    pushHistorySnapshot();
    var slides = state.presentation.slides;
    var idx = slides.findIndex(function (s) { return s.id === state.activeSlideId; }) + 1;
    var ns = emptySlide(idx);
    slides.splice(idx, 0, ns);
    slides.forEach(function (s, i) { s.order = i; });
    touch(); persist();
    state.activeSlideId = ns.id; state.selectedElementId = null;
    renderCanvas(); renderSlidesStrip(); renderRightPanel();
  }
  function duplicateSlide(id) {
    pushHistorySnapshot();
    var slides = state.presentation.slides;
    var idx = slides.findIndex(function (s) { return s.id === id; });
    if (idx === -1) return;
    var clone = deepClone(slides[idx]);
    clone.id = uid('slide');
    clone.elements.forEach(function (el) { el.id = uid('el'); });
    slides.splice(idx + 1, 0, clone);
    slides.forEach(function (s, i) { s.order = i; });
    touch(); persist();
    state.activeSlideId = clone.id; state.selectedElementId = null;
    renderCanvas(); renderSlidesStrip(); renderRightPanel();
  }
  function removeSlide(id) {
    if (state.presentation.slides.length <= 1) return;
    pushHistorySnapshot();
    var slides = state.presentation.slides.filter(function (s) { return s.id !== id; });
    slides.forEach(function (s, i) { s.order = i; });
    state.presentation.slides = slides;
    touch(); persist();
    if (state.activeSlideId === id) { state.activeSlideId = slides[0].id; state.selectedElementId = null; }
    renderCanvas(); renderSlidesStrip(); renderRightPanel();
  }

  /* ============================================================
   * Insertion rapide d'éléments (barre d'outils)
   * ============================================================ */
  function addElementToActiveSlide(elData) {
    var slide = currentSlide();
    var maxZ = 0;
    slide.elements.forEach(function (el) { if (el.zIndex > maxZ) maxZ = el.zIndex; });
    elData.zIndex = maxZ + 1;
    pushHistorySnapshot();
    slide.elements.push(elData);
    touch(); persist();
    state.selectedElementId = elData.id;
    renderCanvas(); renderSlidesStrip(); renderRightPanel();
  }

  function insertText() {
    addElementToActiveSlide({
      id: uid('el'), type: 'text', x: SLIDE_W / 2 - 200, y: 260, width: 400, height: 60, rotation: 0, locked: false,
      props: { text: 'Nouveau texte', fontSize: 20, fontWeight: 600, color: '#0a2540', align: 'left', lineHeight: 1.2 }
    });
  }
  function insertShape() {
    addElementToActiveSlide({
      id: uid('el'), type: 'shape', x: SLIDE_W / 2 - 100, y: 260, width: 200, height: 140, rotation: 0, locked: false,
      props: { kind: 'rect', fill: '#0b5fff', stroke: '#0a2540', strokeWidth: 0, radius: 10 }
    });
  }
  function insertTable() {
    addElementToActiveSlide({
      id: uid('el'), type: 'table', x: SLIDE_W / 2 - 220, y: 220, width: 440, height: 160, rotation: 0, locked: false,
      props: { columns: ['Équipement', 'Puissance', 'Rendement'], rows: [['CTA 1', '18 kW', '78%'], ['CTA 2', '18 kW', '78%']], headerColor: '#0b5fff' }
    });
  }
  function insertImage(dataUrl) {
    addElementToActiveSlide({
      id: uid('el'), type: 'image', x: SLIDE_W / 2 - 200, y: 180, width: 400, height: 280, rotation: 0, locked: false,
      props: { src: dataUrl, fit: 'cover', radius: 8 }
    });
  }

  /* ============================================================
   * Rendu — Éditeur (assemble toolbar + library + canvas + strip + panel)
   * ============================================================ */
  function renderEditor() {
    qs('#input-title').value = state.presentation.title;
    qs('#zoom-label').textContent = Math.round(state.zoom * 100) + '%';
    qs('#btn-grid').classList.toggle('active', state.gridEnabled);
    updateHistoryButtons();

    renderLibrary();
    renderCanvas();
    renderSlidesStrip();
    renderRightPanel();
  }

  /* ============================================================
   * Rendu — Panneau droit (Propriétés / Assistants)
   * ============================================================ */
  function renderRightPanel() {
    qs('#panel-properties').classList.toggle('active', state.rpTab === 'properties');
    qs('#panel-assistants').classList.toggle('active', state.rpTab === 'assistants');
    if (state.rpTab === 'properties') renderPropertiesPanel(); else renderAssistantsPanel();
  }

  /** Câble un champ pour prendre un snapshot d'historique une seule fois par
   * session de saisie (focus→blur), appliquer en direct sur `input`, et
   * rafraîchir bandeau + panneau sur `blur`/`change`. */
  function wireField(node, applyFn, opts) {
    var snapshotTaken = false;
    on(node, 'focus', function () { snapshotTaken = false; });
    var evt = (opts && opts.event) || 'input';
    on(node, evt, function (e) {
      if (!snapshotTaken) { pushHistorySnapshot(); snapshotTaken = true; }
      applyFn(e.target.value);
      touch(); persist();
      renderCanvas();
    });
    on(node, 'blur', function () { renderSlidesStrip(); if (opts && opts.refreshPanel) renderRightPanel(); });
    on(node, 'change', function () { renderSlidesStrip(); });
  }

  function renderPropertiesPanel() {
    var panel = qs('#panel-properties');
    var slide = currentSlide();
    var elData = currentElement();

    if (!elData) {
      panel.innerHTML =
        '<p class="section-title" style="display:block;margin-bottom:10px;">Slide</p>' +
        '<div class="field"><label>Fond de la slide</label><input id="pf-bg" type="color" class="input" value="' + toHexColor(slide.background.value) + '"/></div>' +
        '<p class="rp-empty-hint" style="margin-top:16px;">Sélectionnez un élément sur la slide pour modifier ses propriétés.</p>';
      wireField(qs('#pf-bg'), function (v) { slide.background.value = v; }, { event: 'input' });
      return;
    }

    var html = '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">' +
      '<p class="section-title">' + elData.type + '</p>' +
      '<button id="pf-delete" class="btn destructive sm">Supprimer</button></div>' +
      '<div class="row2">' +
      field('pf-x', 'X', 'number', Math.round(elData.x)) +
      field('pf-y', 'Y', 'number', Math.round(elData.y)) +
      field('pf-w', 'Largeur', 'number', Math.round(elData.width)) +
      field('pf-h', 'Hauteur', 'number', Math.round(elData.height)) +
      '</div>';

    if (elData.type === 'text') {
      var p = elData.props;
      html += '<div class="block">' +
        '<div class="field"><label>Texte</label><textarea id="pf-text" class="input" rows="4">' + escapeHtml(p.text) + '</textarea></div>' +
        '<div class="row2" style="margin-top:8px;">' +
        field('pf-fontsize', 'Taille', 'number', p.fontSize) +
        '<div class="field"><label>Couleur</label><input id="pf-color" type="color" class="input" value="' + toHexColor(p.color) + '"/></div>' +
        '</div>' +
        '<div class="align-row">' +
        ['left', 'center', 'right'].map(function (a) {
          return '<button class="btn sm ' + (p.align === a ? '' : 'outline') + '" data-align="' + a + '">' + (a === 'left' ? 'Gauche' : a === 'center' ? 'Centre' : 'Droite') + '</button>';
        }).join('') +
        '</div></div>';
    } else if (elData.type === 'icon') {
      html += '<div class="block"><div class="field"><label>Couleur de l\'icône</label><input id="pf-iconcolor" type="color" class="input" value="' + toHexColor(elData.props.color) + '"/></div></div>';
    } else if (elData.type === 'shape') {
      html += '<div class="block row2">' +
        '<div class="field"><label>Remplissage</label><input id="pf-fill" type="color" class="input" value="' + toHexColor(elData.props.fill) + '"/></div>' +
        '<div class="field"><label>Contour</label><input id="pf-stroke" type="color" class="input" value="' + toHexColor(elData.props.stroke) + '"/></div>' +
        '</div>';
    } else if (elData.type === 'table') {
      html += '<div class="block"><div class="field"><label>Couleur d\'en-tête</label><input id="pf-headcolor" type="color" class="input" value="' + toHexColor(elData.props.headerColor) + '"/></div></div>';
    }

    panel.innerHTML = html;

    on(qs('#pf-delete'), 'click', function () {
      pushHistorySnapshot();
      slide.elements = slide.elements.filter(function (el) { return el.id !== elData.id; });
      touch(); persist();
      state.selectedElementId = null;
      renderCanvas(); renderSlidesStrip(); renderRightPanel();
    });
    wireField(qs('#pf-x'), function (v) { elData.x = Number(v) || 0; });
    wireField(qs('#pf-y'), function (v) { elData.y = Number(v) || 0; });
    wireField(qs('#pf-w'), function (v) { elData.width = Math.max(MIN_SIZE, Number(v) || MIN_SIZE); });
    wireField(qs('#pf-h'), function (v) { elData.height = Math.max(MIN_SIZE, Number(v) || MIN_SIZE); });

    if (elData.type === 'text') {
      wireField(qs('#pf-text'), function (v) { elData.props.text = v; });
      wireField(qs('#pf-fontsize'), function (v) { elData.props.fontSize = Number(v) || 12; });
      wireField(qs('#pf-color'), function (v) { elData.props.color = v; });
      qsa('[data-align]', panel).forEach(function (btn) {
        on(btn, 'click', function () {
          pushHistorySnapshot();
          elData.props.align = btn.getAttribute('data-align');
          touch(); persist();
          renderCanvas(); renderRightPanel();
        });
      });
    } else if (elData.type === 'icon') {
      wireField(qs('#pf-iconcolor'), function (v) { elData.props.color = v; });
    } else if (elData.type === 'shape') {
      wireField(qs('#pf-fill'), function (v) { elData.props.fill = v; });
      wireField(qs('#pf-stroke'), function (v) { elData.props.stroke = v; });
    } else if (elData.type === 'table') {
      wireField(qs('#pf-headcolor'), function (v) { elData.props.headerColor = v; });
    }
  }

  function field(id, label, type, value) {
    return '<div class="field"><label>' + label + '</label><input id="' + id + '" type="' + type + '" class="input" value="' + value + '"/></div>';
  }
  function toHexColor(v) {
    if (!v) return '#ffffff';
    if (v.charAt(0) === '#') return v;
    return '#ffffff';
  }

  /* ============================================================
   * Rendu — Assistants métier (CTA / ECS / PAC)
   * ============================================================ */
  var assistantInputs = {
    CTA: { debitM3h: 8000, tempSoufflage: 18, tempExtraction: 24, rendementRoue: 0.78 },
    ECS: { besoinJournalierLitres: 3000, temperatureConsigne: 55, volumeStockageLitres: 2000 },
    PAC: { puissanceKw: 120, regimeEauDepart: 45, regimeEauRetour: 40, cop: 4.2 }
  };
  var assistantFieldDefs = {
    CTA: [['debitM3h', 'Débit (m³/h)', 1], ['rendementRoue', 'Rendement roue', 0.01], ['tempSoufflage', 'T° soufflage (°C)', 1], ['tempExtraction', 'T° extraction (°C)', 1]],
    ECS: [['besoinJournalierLitres', 'Besoin (L/j)', 1], ['temperatureConsigne', 'T° consigne (°C)', 1], ['volumeStockageLitres', 'Stockage (L)', 1]],
    PAC: [['puissanceKw', 'Puissance (kW)', 1], ['cop', 'COP', 0.1], ['regimeEauDepart', 'Départ (°C)', 1], ['regimeEauRetour', 'Retour (°C)', 1]]
  };
  var lastAssistantOutput = null;

  function renderAssistantsPanel() {
    var panel = qs('#panel-assistants');
    var kind = state.assistantKind;
    var fields = assistantFieldDefs[kind];
    var values = assistantInputs[kind];

    var html = '<p class="section-title" style="display:block;margin-bottom:10px;">Assistants métier</p>' +
      '<div class="assist-kind-row">' +
      ['CTA', 'ECS', 'PAC'].map(function (k) {
        return '<button class="btn sm ' + (kind === k ? '' : 'outline') + '" data-kind="' + k + '">' + k + '</button>';
      }).join('') + '</div>' +
      '<div class="row2">' + fields.map(function (f) { return field('as-' + f[0], f[1], 'number', values[f[0]]); }).join('') + '</div>' +
      '<button id="as-run" class="btn sm" style="width:100%;margin-top:10px;">Calculer</button>' +
      '<div id="as-output"></div>';
    panel.innerHTML = html;

    qsa('[data-kind]', panel).forEach(function (btn) {
      on(btn, 'click', function () {
        state.assistantKind = btn.getAttribute('data-kind');
        lastAssistantOutput = null;
        renderAssistantsPanel();
      });
    });
    fields.forEach(function (f) {
      on(qs('#as-' + f[0]), 'change', function (e) { values[f[0]] = Number(e.target.value) || 0; });
    });
    on(qs('#as-run'), 'click', function () {
      var fn = kind === 'CTA' ? computeCTA : kind === 'ECS' ? computeECS : computePAC;
      lastAssistantOutput = fn(values);
      renderAssistantOutput();
    });
    renderAssistantOutput();
  }

  function renderAssistantOutput() {
    var out = qs('#as-output');
    if (!out) return;
    if (!lastAssistantOutput) { out.innerHTML = ''; return; }
    var rows = Object.keys(lastAssistantOutput).map(function (k) {
      return '<div class="row"><span class="k">' + escapeHtml(k) + '</span><span class="v">' + lastAssistantOutput[k] + '</span></div>';
    }).join('');
    out.innerHTML = '<div class="assist-output">' + rows + '<button id="as-insert" class="btn outline sm" style="width:100%;margin-top:8px;">Insérer sur la slide</button></div>';
    on(qs('#as-insert'), 'click', function () {
      var lines = Object.keys(lastAssistantOutput).map(function (k) { return k + ' : ' + lastAssistantOutput[k]; }).join('\n');
      addElementToActiveSlide({
        id: uid('el'), type: 'text', x: 100, y: 100, width: 420, height: 170, rotation: 0, locked: false,
        props: { text: lines, fontSize: 14, fontWeight: 500, color: '#0a2540', align: 'left', lineHeight: 1.6 }
      });
    });
  }

  /* ============================================================
   * Exports — PNG / PDF (rendu Canvas 2D natif, sans dépendance) et
   * PPTX (natif, modifiable, via PptxGenJS vendorisé)
   *
   * Note : le rendu passe par un moteur de dessin Canvas 2D dédié
   * (drawTextElement/drawShapeElement/drawIconElement/drawTableElement/
   * drawImageElement) plutôt que par la technique "SVG <foreignObject> +
   * drawImage" — Chrome marque en effet tout canvas ayant reçu une image
   * SVG contenant un <foreignObject> comme "tainted" (export toDataURL/
   * toBlob bloqué), y compris pour un contenu 100% local sans aucune
   * ressource externe. Le rendu Canvas natif reproduit fidèlement les
   * mêmes props (position, couleurs, typo) sans cette limitation.
   * ============================================================ */
  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapText(ctx, text, maxWidth) {
    if (!text) return [''];
    var words = String(text).split(' ');
    var lines = [], current = '';
    words.forEach(function (w) {
      var test = current ? current + ' ' + w : w;
      if (current && ctx.measureText(test).width > maxWidth) { lines.push(current); current = w; }
      else current = test;
    });
    if (current || !lines.length) lines.push(current);
    return lines;
  }

  /** Dessine une icône métier (vectoriel) sur le canvas à partir de sa
   * définition SVG déjà déclarée dans ICON_PATHS — parsée comme de vrais
   * noeuds SVG puis retranscrite en appels Canvas 2D (aucune image
   * chargée, donc aucun risque de "tainted canvas"). */
  var _iconDom = {};
  function getIconNodes(iconKey) {
    if (_iconDom[iconKey]) return _iconDom[iconKey];
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.innerHTML = ICON_PATHS[iconKey] || ICON_PATHS.duct;
    var nodes = Array.prototype.slice.call(svg.children);
    _iconDom[iconKey] = nodes;
    return nodes;
  }
  function drawIconGlyph(ctx, iconKey, x, y, size, color) {
    var scale = size / 24;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.5;
    getIconNodes(iconKey).forEach(function (node) {
      var tag = node.tagName.toLowerCase();
      var strokeAttr = node.getAttribute('stroke');
      var fillAttr = node.getAttribute('fill');
      var dash = node.getAttribute('stroke-dasharray');
      ctx.save();
      ctx.strokeStyle = (strokeAttr && strokeAttr !== 'currentColor') ? strokeAttr : color;
      ctx.fillStyle = (fillAttr && fillAttr !== 'currentColor' && fillAttr !== 'none') ? fillAttr : color;
      if (dash) ctx.setLineDash(dash.split(' ').map(Number));
      var num = function (attr) { return parseFloat(node.getAttribute(attr)) || 0; };
      if (tag === 'rect') {
        roundRectPath(ctx, num('x'), num('y'), num('width'), num('height'), num('rx'));
        ctx.stroke();
      } else if (tag === 'line') {
        ctx.beginPath(); ctx.moveTo(num('x1'), num('y1')); ctx.lineTo(num('x2'), num('y2')); ctx.stroke();
      } else if (tag === 'circle') {
        ctx.beginPath(); ctx.arc(num('cx'), num('cy'), num('r'), 0, Math.PI * 2);
        if (fillAttr === 'currentColor') ctx.fill(); else ctx.stroke();
      } else if (tag === 'ellipse') {
        ctx.beginPath(); ctx.ellipse(num('cx'), num('cy'), num('rx'), num('ry'), 0, 0, Math.PI * 2); ctx.stroke();
      } else if (tag === 'path') {
        ctx.stroke(new Path2D(node.getAttribute('d')));
      }
      ctx.restore();
    });
    ctx.restore();
  }

  function drawTextElement(ctx, el) {
    var p = el.props;
    ctx.save();
    ctx.beginPath(); ctx.rect(el.x, el.y, el.width, el.height); ctx.clip();
    ctx.fillStyle = p.color;
    ctx.font = (p.fontWeight >= 600 ? '700 ' : '400 ') + p.fontSize + 'px Inter, ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.textAlign = p.align === 'center' ? 'center' : p.align === 'right' ? 'right' : 'left';
    var x = p.align === 'center' ? el.x + el.width / 2 : p.align === 'right' ? el.x + el.width : el.x;
    var lineHeightPx = p.fontSize * p.lineHeight;
    var y = el.y;
    String(p.text).split('\n').forEach(function (para) {
      wrapText(ctx, para, el.width).forEach(function (line) { ctx.fillText(line, x, y); y += lineHeightPx; });
    });
    ctx.restore();
  }

  function drawShapeElement(ctx, el) {
    var p = el.props;
    ctx.save();
    if (p.kind === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(el.x + el.width / 2, el.y + el.height / 2, el.width / 2, el.height / 2, 0, 0, Math.PI * 2);
      ctx.fillStyle = p.fill; ctx.fill();
      if (p.strokeWidth > 0) { ctx.strokeStyle = p.stroke; ctx.lineWidth = p.strokeWidth; ctx.stroke(); }
    } else if (p.kind === 'line' || p.kind === 'arrow') {
      var midY = el.y + el.height / 2;
      ctx.beginPath(); ctx.moveTo(el.x, midY); ctx.lineTo(el.x + el.width, midY);
      ctx.strokeStyle = p.stroke; ctx.lineWidth = p.strokeWidth || 2; ctx.stroke();
      if (p.kind === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(el.x + el.width - 10, midY - 6);
        ctx.lineTo(el.x + el.width, midY);
        ctx.lineTo(el.x + el.width - 10, midY + 6);
        ctx.fillStyle = p.stroke; ctx.fill();
      }
    } else {
      roundRectPath(ctx, el.x, el.y, el.width, el.height, p.radius || 0);
      ctx.fillStyle = p.fill; ctx.fill();
      if (p.strokeWidth > 0) { ctx.strokeStyle = p.stroke; ctx.lineWidth = p.strokeWidth; ctx.stroke(); }
    }
    ctx.restore();
  }

  function drawIconElement(ctx, el) {
    var p = el.props;
    var item = findLibraryItem(p.libraryKey);
    var size = Math.min(el.width, el.height) * 0.62;
    var cx = el.x + el.width / 2, top = el.y + (el.height - size) / 2 - 6;
    drawIconGlyph(ctx, item ? item.iconKey : 'duct', cx - size / 2, top, size, p.color);
    ctx.save();
    ctx.fillStyle = p.color; ctx.globalAlpha = 0.85;
    ctx.font = '600 10px Inter, ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(item ? item.label : '', cx, top + size + 5);
    ctx.restore();
  }

  function drawTableElement(ctx, el) {
    var p = el.props;
    var cols = p.columns.length, rowsCount = p.rows.length + 1;
    var rowH = el.height / rowsCount, colW = el.width / cols;
    ctx.save();
    ctx.font = '11px Inter, ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = p.headerColor; ctx.fillRect(el.x, el.y, el.width, rowH);
    ctx.fillStyle = '#ffffff';
    p.columns.forEach(function (c, i) { ctx.fillText(String(c), el.x + i * colW + 7, el.y + rowH / 2); });
    p.rows.forEach(function (row, ri) {
      var ry = el.y + rowH * (ri + 1);
      if (ri % 2 === 1) { ctx.fillStyle = 'rgba(100,116,139,0.08)'; ctx.fillRect(el.x, ry, el.width, rowH); }
      ctx.fillStyle = '#12181f';
      row.forEach(function (cell, ci) { ctx.fillText(String(cell), el.x + ci * colW + 7, ry + rowH / 2); });
    });
    ctx.strokeStyle = '#dde3ea'; ctx.lineWidth = 1;
    for (var r = 0; r <= rowsCount; r++) { ctx.beginPath(); ctx.moveTo(el.x, el.y + r * rowH); ctx.lineTo(el.x + el.width, el.y + r * rowH); ctx.stroke(); }
    for (var c = 0; c <= cols; c++) { ctx.beginPath(); ctx.moveTo(el.x + c * colW, el.y); ctx.lineTo(el.x + c * colW, el.y + el.height); ctx.stroke(); }
    ctx.restore();
  }

  function drawImageElement(ctx, el, img) {
    if (!img) return;
    ctx.save();
    roundRectPath(ctx, el.x, el.y, el.width, el.height, el.props.radius || 0);
    ctx.clip();
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var elRatio = el.width / el.height, imgRatio = iw / ih;
    var dw, dh, dx, dy;
    if (el.props.fit === 'contain') {
      if (imgRatio > elRatio) { dw = el.width; dh = dw / imgRatio; } else { dh = el.height; dw = dh * imgRatio; }
      dx = el.x + (el.width - dw) / 2; dy = el.y + (el.height - dh) / 2;
    } else { // cover
      if (imgRatio > elRatio) { dh = el.height; dw = dh * imgRatio; } else { dw = el.width; dh = dw / imgRatio; }
      dx = el.x + (el.width - dw) / 2; dy = el.y + (el.height - dh) / 2;
    }
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  function preloadImages(slide, callback) {
    var imgEls = slide.elements.filter(function (el) { return el.type === 'image' && el.props.src; });
    if (!imgEls.length) { callback({}); return; }
    var map = {}; var remaining = imgEls.length;
    imgEls.forEach(function (el) {
      var img = new Image();
      img.onload = function () { map[el.id] = img; if (--remaining === 0) callback(map); };
      img.onerror = function () { if (--remaining === 0) callback(map); };
      img.src = el.props.src;
    });
  }

  /** Rasterise une slide en PNG haute résolution. `callback(canvas)`. */
  function slideToPngCanvas(slide, scale, callback) {
    preloadImages(slide, function (imgMap) {
      var canvas = document.createElement('canvas');
      canvas.width = SLIDE_W * scale;
      canvas.height = SLIDE_H * scale;
      var ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.fillStyle = slide.background.value || '#ffffff';
      ctx.fillRect(0, 0, SLIDE_W, SLIDE_H);
      var sorted = slide.elements.slice().sort(function (a, b) { return a.zIndex - b.zIndex; });
      sorted.forEach(function (el) {
        if (el.type === 'text') drawTextElement(ctx, el);
        else if (el.type === 'shape') drawShapeElement(ctx, el);
        else if (el.type === 'icon') drawIconElement(ctx, el);
        else if (el.type === 'table') drawTableElement(ctx, el);
        else if (el.type === 'image') drawImageElement(ctx, el, imgMap[el.id]);
      });
      callback(canvas);
    });
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function safeFileName(s) { return (s || 'presentation').replace(/[^\w\-]+/g, '_'); }

  function exportPng() {
    var slide = currentSlide();
    slideToPngCanvas(slide, 2, function (canvas) {
      if (!canvas) { alert("Échec de l'export PNG."); return; }
      canvas.toBlob(function (blob) {
        if (!blob) { alert("Échec de l'export PNG."); return; }
        downloadBlob(blob, safeFileName(state.presentation.title) + '.png');
      }, 'image/png');
    });
  }

  function exportPdf() {
    var slides = state.presentation.slides.slice().sort(function (a, b) { return a.order - b.order; });
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: 'px', format: [SLIDE_W, SLIDE_H], orientation: 'landscape' });
    var i = 0;
    function next() {
      if (i >= slides.length) { doc.save(safeFileName(state.presentation.title) + '.pdf'); return; }
      slideToPngCanvas(slides[i], 2, function (canvas) {
        if (!canvas) { i++; next(); return; }
        if (i > 0) doc.addPage([SLIDE_W, SLIDE_H], 'landscape');
        doc.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, SLIDE_W, SLIDE_H);
        i++; next();
      });
    }
    next();
  }

  function exportPptx() {
    var PPTX_W_IN = 13.333, PPTX_H_IN = 7.5;
    var SX = PPTX_W_IN / SLIDE_W, SY = PPTX_H_IN / SLIDE_H;
    var px2x = function (v) { return Number((v * SX).toFixed(3)); };
    var px2y = function (v) { return Number((v * SY).toFixed(3)); };
    var toHex = function (c) { return (c || '#000000').replace('#', ''); };

    var pptx = new window.PptxGenJS();
    pptx.defineLayout({ name: 'PHD_16x9', width: PPTX_W_IN, height: PPTX_H_IN });
    pptx.layout = 'PHD_16x9';
    pptx.author = 'PRESENT HVAC DESIGNER';
    pptx.title = state.presentation.title;

    var slides = state.presentation.slides.slice().sort(function (a, b) { return a.order - b.order; });
    slides.forEach(function (slide) {
      var s = pptx.addSlide();
      s.background = { color: toHex(slide.background.value) };
      var sorted = slide.elements.slice().sort(function (a, b) { return a.zIndex - b.zIndex; });
      sorted.forEach(function (el) {
        var x = px2x(el.x), y = px2y(el.y), w = px2x(el.width), h = px2y(el.height);
        var p = el.props;
        if (el.type === 'text') {
          s.addText(p.text || '', { x: x, y: y, w: w, h: h, fontSize: Math.round(p.fontSize * SY * 4), bold: p.fontWeight >= 600, color: toHex(p.color), align: p.align, fontFace: 'Inter', valign: 'top' });
        } else if (el.type === 'shape') {
          var shapeType = p.kind === 'ellipse' ? 'ellipse' : (p.kind === 'line' || p.kind === 'arrow') ? 'line' : 'rect';
          s.addShape(shapeType, { x: x, y: y, w: w, h: h, fill: { color: toHex(p.fill) }, line: { color: toHex(p.stroke), width: p.strokeWidth || 0 } });
        } else if (el.type === 'image') {
          if (p.src && p.src.indexOf('data:') === 0) s.addImage({ data: p.src, x: x, y: y, w: w, h: h });
        } else if (el.type === 'table') {
          var rows = [p.columns].concat(p.rows);
          var tableRows = rows.map(function (row, ri) {
            return row.map(function (cell) {
              return { text: cell, options: ri === 0 ? { bold: true, fill: { color: toHex(p.headerColor) }, color: 'FFFFFF' } : {} };
            });
          });
          s.addTable(tableRows, { x: x, y: y, w: w, h: h, fontSize: 11, border: { type: 'solid', color: 'DDDDDD', pt: 0.5 } });
        } else if (el.type === 'icon') {
          var item = findLibraryItem(p.libraryKey);
          s.addShape('rect', { x: x, y: y, w: w, h: h, fill: { color: 'F1F5F9' }, line: { color: 'CBD5E1', width: 1 } });
          s.addText((item ? item.label : 'ICONE').toUpperCase(), { x: x, y: y, w: w, h: h, fontSize: 9, color: '64748B', align: 'center', valign: 'middle' });
        }
      });
    });

    pptx.writeFile({ fileName: safeFileName(state.presentation.title) + '.pptx' });
  }

  /* ============================================================
   * Câblage des contrôles statiques (une seule fois au démarrage)
   * ============================================================ */
  function initStaticListeners() {
    // Dashboard
    on(qs('#btn-new-blank'), 'click', function () { createAndOpen(null, 'Présentation sans titre'); });
    on(qs('#btn-theme-dashboard'), 'click', toggleTheme);

    // Toolbar
    on(qs('#btn-back'), 'click', goDashboard);
    on(qs('#input-title'), 'input', function (e) {
      state.presentation.title = e.target.value;
      touch(); persist();
    });
    on(qs('#btn-undo'), 'click', undo);
    on(qs('#btn-redo'), 'click', redo);
    on(qs('#btn-zoom-out'), 'click', function () { state.zoom = clamp(state.zoom - 0.1, 0.25, 2); renderCanvas(); qs('#zoom-label').textContent = Math.round(state.zoom * 100) + '%'; });
    on(qs('#btn-zoom-in'), 'click', function () { state.zoom = clamp(state.zoom + 0.1, 0.25, 2); renderCanvas(); qs('#zoom-label').textContent = Math.round(state.zoom * 100) + '%'; });
    on(qs('#btn-grid'), 'click', function () { state.gridEnabled = !state.gridEnabled; qs('#btn-grid').classList.toggle('active', state.gridEnabled); renderCanvas(); });
    on(qs('#btn-add-text'), 'click', insertText);
    on(qs('#btn-add-shape'), 'click', insertShape);
    on(qs('#btn-add-table'), 'click', insertTable);
    on(qs('#btn-add-image'), 'click', function () { qs('#input-image-file').click(); });
    on(qs('#input-image-file'), 'change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { insertImage(reader.result); };
      reader.readAsDataURL(file);
      e.target.value = '';
    });
    on(qs('#btn-export-png'), 'click', exportPng);
    on(qs('#btn-export-pdf'), 'click', exportPdf);
    on(qs('#btn-export-pptx'), 'click', exportPptx);
    on(qs('#btn-theme-editor'), 'click', toggleTheme);

    // Recherche bibliothèque
    on(qs('#lib-search-input'), 'input', debounce(function (e) {
      state.libQuery = e.target.value;
      renderLibrary();
    }, 150));

    // Onglets panneau droit
    qsa('.tab-btn[data-rp-tab]').forEach(function (btn) {
      on(btn, 'click', function () {
        qsa('.tab-btn[data-rp-tab]').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.rpTab = btn.getAttribute('data-rp-tab');
        renderRightPanel();
      });
    });

    // Interactions du canvas (délégation, une seule fois)
    bindCanvasInteractions();

    // Raccourcis clavier
    on(window, 'keydown', function (e) {
      if (state.view !== 'editor') return;
      var tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      var mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedElementId) {
        e.preventDefault();
        var slide = currentSlide();
        pushHistorySnapshot();
        slide.elements = slide.elements.filter(function (el) { return el.id !== state.selectedElementId; });
        touch(); persist();
        state.selectedElementId = null;
        renderCanvas(); renderSlidesStrip(); renderRightPanel();
      }
    });

    // Avertir avant de fermer l'onglet si une présentation est ouverte
    on(window, 'beforeunload', function (e) {
      if (state.view === 'editor' && state.presentation) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /* ============================================================
   * Démarrage
   * ============================================================ */
  function boot() {
    initTheme();
    initStaticListeners();
    goDashboard();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
