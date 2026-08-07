(function(){
const pdfjsWorkerSrc = document.getElementById('pdfjsWorkerSrcData').textContent;
const pdfjsWorkerBlobUrl = URL.createObjectURL(new Blob([pdfjsWorkerSrc], {type:'text/javascript'}));
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerBlobUrl;

// ============================================================
// ÉTAT GLOBAL
// ============================================================
const state = {
  plans: [],          // {id, name, numPages, currentPage, calib:{ [page]: scaleMetersPerUnit }}
  activePlanId: null,
  measures: [],        // {id, planId, planName, page, type, points(pdf-space), rawQty, unit, chapitre, designation, coef, comment}
  designationColors: {}, // désignation -> couleur hex, assignée automatiquement et stable
  designationShapes: {}, // désignation -> forme du marqueur de comptage, assignée automatiquement et stable
  designationCoefs: {},  // désignation -> dernier coefficient de chute/perte utilisé, repris automatiquement
  favoriteDesignations: {}, // désignation -> true si marquée favorite (rappel rapide en un clic)
  presets: [],           // {id, name, designation, unite, coef} — modèles de poste nommés, rappelables en un clic
  niveauHauteurs: {},    // niveau -> dernière hauteur sous plafond utilisée sur ce niveau (outil Volume), reprise automatiquement
  chapterEnabled: {},    // chapitre -> false si désactivé (masqué des tableaux/plan) ; absent = activé
  chapterLocked: {},     // chapitre -> true si verrouillé (protégé contre édition/suppression)
  customChapters: [],    // chapitres ajoutés manuellement via la liste déroulante (avant même d'avoir une mesure)
  pendingPlanLinks: [],  // {oldId, name, calib} — plans d'un projet rechargé pas encore réimportés (PDF), en attente de rattachement par nom de fichier
  annotations: [],       // notes libres épinglées sur le plan : {id, planId, page, point(pdf-space), text}
  showAnnotations: true, // affiche/masque les annotations libres + étiquettes de mesures sur le plan
  nextId: 1
};

// Runtime uniquement (non persisté) : documents PDF chargés en mémoire
const runtime = {
  pdfDocs: {},     // planId -> pdfjs document proxy
  renderScale: 1.3,
  effectiveScale: 1.3, // échelle réellement appliquée au rendu (peut être bridée pour les très grands plans)
  tool: 'none',
  tempPoints: [],  // points de la mesure en cours (linéaire/surface), en espace PDF (scale=1)
  comptageSessions: new Map(), // clé "chapitre|||designation" -> {chapitre, designation, points:[]} — plusieurs comptages en parallèle
  comptageOrder: [],           // pile des clés dans l'ordre d'ajout des points, pour "annuler dernier point"
  mousePdf: null,
  renderTask: null,  // tâche de rendu pdf.js en cours (pour l'annuler proprement si un nouveau rendu démarre)
  renderGen: 0,      // numéro de génération pour ignorer les rendus devenus obsolètes (zoom/pan rapides)
  selectedColor: null, // couleur choisie manuellement dans la palette (null = attribution automatique)
  selectedShape: null, // forme de comptage choisie manuellement (null = attribution automatique)
  selectedLineStyle: 'solid', // style de trait pour linéaire/surface/volume : 'solid'/'dashed'/'dotted'
  currentVolumeHauteur: 1, // hauteur (m) choisie via la modale à la sélection de l'outil Volume
  viewport1: null,  // viewport scale=1 de la page actuellement affichée (pour conversions)
  zoomWarnedPages: new Set(), // pages "plan|numéro" déjà averties du zoom bridé (évite de spammer le toast)
  pdfBytes: {},      // planId -> ArrayBuffer original du PDF importé, gardé pour pouvoir l'embarquer dans une sauvegarde de projet
  snapEnabled: true, // accrochage aux extrémités des tracés existants (linéaire/surface/volume)
  snapActive: false, // vrai quand le point sous le curseur est actuellement accroché (pour l'indicateur visuel)
  hoveredMeasureId: null, // id de la mesure survolée dans le tableau détail, pour la surligner sur le plan
  selectedAnnotationId: null, // id de l'annotation sélectionnée/en cours de déplacement sur le plan
  justLongPressed: false, // vrai juste après un appui long tactile, pour ignorer le tap fantôme qui suit
  justDraggedAnnotation: false, // vrai juste après un glisser d'annotation, pour ignorer le clic qui suit
  workDirHandle: null // FileSystemDirectoryHandle du dossier de travail choisi (non sérialisable, donc ici et non dans state)
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function uid(){ return 'm' + (state.nextId++); }
function toast(msg){
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._h); toast._h = setTimeout(()=>t.classList.remove('show'), 2200);
}
function fmtNum(n, d=2){ return n.toLocaleString('fr-FR', {minimumFractionDigits:d, maximumFractionDigits:d}); }

// ============================================================
// THÈME CLAIR / SOMBRE — toutes les couleurs de l'interface sont pilotées par des variables CSS
// (voir :root et :root[data-theme="light"] dans style.css) ; basculer ne fait qu'ajouter/retirer
// cet attribut sur <html>. Appliqué tout de suite (avant le premier rendu) pour éviter un flash
// du mauvais thème ; préférence mémorisée dans ce navigateur. Ne concerne que l'interface — les
// couleurs de tracé sur le plan restent fixes, choisies pour rester lisibles sur n'importe quel
// fond de plan, indépendamment du thème de l'appli.
const THEME_KEY = 'metre_cvc_plb_theme_v1';
function applyTheme(theme){
  document.documentElement.setAttribute('data-theme', theme);
  const btn = $('#btnTheme');
  if(btn){
    btn.textContent = theme==='light' ? '🌙' : '☀️';
    btn.title = theme==='light' ? 'Passer en thème sombre' : 'Passer en thème clair';
  }
}
(function initTheme(){
  let theme = 'dark';
  try{ theme = localStorage.getItem(THEME_KEY) || 'dark'; }catch(err){}
  applyTheme(theme);
})();
$('#btnTheme').addEventListener('click', ()=>{
  const next = document.documentElement.getAttribute('data-theme')==='light' ? 'dark' : 'light';
  applyTheme(next);
  try{ localStorage.setItem(THEME_KEY, next); }catch(err){}
});

// ============================================================
// DOSSIER DE TRAVAIL (File System Access API) — plans importés, sauvegarde de projet et
// exports écrits directement dans un dossier choisi, au lieu de téléchargements séparés.
// Masquée pour l'instant : bien que l'API soit détectée (showDirectoryPicker existe), elle ne
// fonctionne pas de façon fiable sous Edge en pratique. Le bloc correspondant est aussi masqué
// dans body.html ; ce false suffit à rendre le reste de la fonctionnalité inerte (pas de lecture/
// écriture ni de bannière de réactivation), sans rien casser côté téléchargement classique.
// ============================================================
const FS_ACCESS_SUPPORTED = false;
const WORKDIR_IDB_NAME = 'metre_cvc_plb_fs';
const WORKDIR_IDB_STORE = 'handles';
const WORKDIR_IDB_KEY = 'workDir';

function idbOpen(){
  return new Promise((resolve, reject)=>{
    const req = indexedDB.open(WORKDIR_IDB_NAME, 1);
    req.onupgradeneeded = ()=>{ req.result.createObjectStore(WORKDIR_IDB_STORE); };
    req.onsuccess = ()=>resolve(req.result);
    req.onerror = ()=>reject(req.error);
  });
}
async function idbSet(key, val){
  const db = await idbOpen();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(WORKDIR_IDB_STORE, 'readwrite');
    tx.objectStore(WORKDIR_IDB_STORE).put(val, key);
    tx.oncomplete = ()=>resolve();
    tx.onerror = ()=>reject(tx.error);
  });
}
async function idbGet(key){
  const db = await idbOpen();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(WORKDIR_IDB_STORE, 'readonly');
    const req = tx.objectStore(WORKDIR_IDB_STORE).get(key);
    req.onsuccess = ()=>resolve(req.result);
    req.onerror = ()=>reject(req.error);
  });
}
async function idbDelete(key){
  const db = await idbOpen();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(WORKDIR_IDB_STORE, 'readwrite');
    tx.objectStore(WORKDIR_IDB_STORE).delete(key);
    tx.oncomplete = ()=>resolve();
    tx.onerror = ()=>reject(tx.error);
  });
}

function renderWorkDirUI(){
  const statusEl = $('#workDirStatus');
  const chooseBtn = $('#btnChooseWorkDir');
  const clearBtn = $('#btnClearWorkDir');
  if(!statusEl) return;
  if(!FS_ACCESS_SUPPORTED){
    statusEl.textContent = 'Non pris en charge par ce navigateur (Chrome/Edge requis) — téléchargement classique.';
    statusEl.style.color = 'var(--muted)';
    chooseBtn.disabled = true;
    return;
  }
  if(runtime.workDirHandle){
    statusEl.innerHTML = '✓ <b>'+escapeHtml(runtime.workDirHandle.name)+'</b>';
    statusEl.style.color = 'var(--surf)';
    clearBtn.style.display = '';
  } else {
    statusEl.textContent = 'Aucun dossier choisi — téléchargement classique.';
    statusEl.style.color = 'var(--muted)';
    clearBtn.style.display = 'none';
  }
}

async function chooseWorkDir(){
  if(!FS_ACCESS_SUPPORTED){ toast('Cette fonctionnalité nécessite un navigateur Chrome/Edge.'); return; }
  try{
    const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
    runtime.workDirHandle = handle;
    try{ await idbSet(WORKDIR_IDB_KEY, handle); }catch(err){ console.error('Mémorisation du dossier impossible', err); }
    renderWorkDirUI();
    toast('Dossier de travail : "'+handle.name+'". Plans, sauvegarde et exports y seront enregistrés.');
  }catch(err){
    if(err && err.name === 'AbortError') return; // annulé par l'utilisateur
    console.error(err);
    toast('Impossible de choisir ce dossier.');
  }
}
async function clearWorkDir(){
  runtime.workDirHandle = null;
  try{ await idbDelete(WORKDIR_IDB_KEY); }catch(err){}
  renderWorkDirUI();
  toast('Dossier de travail oublié — retour au téléchargement classique.');
}
$('#btnChooseWorkDir').addEventListener('click', chooseWorkDir);
$('#btnClearWorkDir').addEventListener('click', clearWorkDir);

// Écrit dans <dossier de travail>/<subpath> (créant les sous-dossiers manquants) ; renvoie
// true si l'écriture a réussi, false sinon (dossier non choisi, permission refusée…) — les
// appelants retombent alors sur le téléchargement classique.
async function writeFileToWorkDir(subpath, data){
  if(!runtime.workDirHandle) return false;
  try{
    let perm = await runtime.workDirHandle.queryPermission({mode:'readwrite'});
    if(perm !== 'granted') perm = await runtime.workDirHandle.requestPermission({mode:'readwrite'});
    if(perm !== 'granted') return false;
    const parts = subpath.split('/');
    let dir = runtime.workDirHandle;
    for(let i=0;i<parts.length-1;i++){
      dir = await dir.getDirectoryHandle(parts[i], {create:true});
    }
    const fileHandle = await dir.getFileHandle(parts[parts.length-1], {create:true});
    const writable = await fileHandle.createWritable();
    await writable.write(data);
    await writable.close();
    return true;
  }catch(err){
    console.error('Écriture dans le dossier de travail impossible', subpath, err);
    return false;
  }
}

// Restauration du dossier précédemment choisi (si la permission est encore valide) ; sinon,
// une bannière propose de la redemander — un geste utilisateur est requis pour ré-autoriser.
(async function restoreWorkDir(){
  if(!FS_ACCESS_SUPPORTED){ renderWorkDirUI(); return; }
  let handle = null;
  try{ handle = await idbGet(WORKDIR_IDB_KEY); }catch(err){}
  if(!handle){ renderWorkDirUI(); return; }
  try{
    const perm = await handle.queryPermission({mode:'readwrite'});
    if(perm === 'granted'){
      runtime.workDirHandle = handle;
      renderWorkDirUI();
      return;
    }
  }catch(err){ renderWorkDirUI(); return; }
  $('#workDirBannerText').textContent = 'Dossier de travail précédent : "'+handle.name+'".';
  $('#workDirBanner').style.display = 'flex';
  $('#workDirReactivate').addEventListener('click', async ()=>{
    try{
      const req = await handle.requestPermission({mode:'readwrite'});
      if(req === 'granted'){
        runtime.workDirHandle = handle;
        renderWorkDirUI();
        toast('Dossier de travail réactivé : "'+handle.name+'".');
      }
    }catch(err){ console.error(err); }
    $('#workDirBanner').style.display = 'none';
  });
  $('#workDirBannerDismiss').addEventListener('click', ()=>{ $('#workDirBanner').style.display = 'none'; });
  renderWorkDirUI();
})();

// ============================================================
// GESTION DES PLANS
// ============================================================
$('#btnImportPlan').addEventListener('click', ()=>{ $('#fileInput').click(); });
$('#fileInput').addEventListener('change', async (e)=>{
  for(const file of Array.from(e.target.files)){
    await addPlan(file);
  }
  e.target.value = '';
});

async function addPlan(file){
  if(state.plans.some(p=>p.name===file.name)){
    const proceed = confirm('Un plan nommé "'+file.name+'" est déjà chargé. L’importer quand même comme plan distinct (import en double par erreur ?) ?');
    if(!proceed) return;
  }
  try{
    const buf = await file.arrayBuffer();
    // .slice(0) : copie l'ArrayBuffer avant de le passer à pdf.js, qui peut transférer/détacher
    // le buffer d'origine — on garde 'buf' intact pour pouvoir l'embarquer dans une sauvegarde.
    const doc = await pdfjsLib.getDocument({data: buf.slice(0)}).promise;
    const id = uid();
    runtime.pdfDocs[id] = doc;
    runtime.pdfBytes[id] = buf;
    // Copie le plan dans le dossier de travail (si choisi), pour regrouper plans + métré au
    // même endroit sur le disque. Échec silencieux (juste loggé) : ne bloque jamais l'import.
    if(runtime.workDirHandle){
      writeFileToWorkDir('plans/'+file.name, buf.slice(0)).then(ok=>{
        if(!ok) console.error('Copie du plan dans le dossier de travail impossible : '+file.name);
      });
    }
    const plan = { id, name: file.name, numPages: doc.numPages, currentPage: 1, calib: {}, niveau: '' };
    state.plans.push(plan);
    state.activePlanId = id;

    // Réassociation avec un projet rechargé (.json) : si des mesures/annotations attendaient
    // ce plan par son nom de fichier, on les rattache au plan qui vient d'être importé.
    const pendingIdx = (state.pendingPlanLinks||[]).findIndex(pl=>pl.name===file.name);
    let reattached = false;
    if(pendingIdx !== -1){
      const pending = state.pendingPlanLinks[pendingIdx];
      remapPlanId(pending.oldId, id);
      plan.calib = pending.calib || {};
      plan.niveau = pending.niveau || '';
      state.pendingPlanLinks.splice(pendingIdx, 1);
      reattached = true;
      renderTables();
    }

    renderPlanList();
    await renderActivePage();
    toast(reattached
      ? 'Plan "'+file.name+'" chargé — mesures et étalonnage du projet rechargé rattachés.'
      : 'Plan "'+file.name+'" chargé ('+doc.numPages+' page(s))');

    // Demande le niveau (étage) du plan pour préremplir le commentaire des mesures — sauf si
    // déjà connu via un projet rechargé. Attend la réponse avant de traiter le fichier suivant
    // en cas d'import multiple, pour ne pas mélanger les demandes de plusieurs plans.
    if(!reattached){
      await openPlanNiveauModal(plan);
      renderPlanList();
      updateHdrInfo();
    }
    applyActivePlanContext();
  }catch(err){
    console.error(err);
    toast('Erreur de lecture du PDF : '+file.name);
  }
}

function allKnownNiveaux(){
  return [...new Set(state.plans.map(p=>p.niveau).filter(Boolean))];
}
function niveauForMeasure(m){
  const p = state.plans.find(pp=>pp.id===m.planId);
  return p ? (p.niveau||'') : '';
}

// Reprend automatiquement le dernier coefficient de chute/perte utilisé pour cette désignation
// (comme la couleur et la forme), sans écraser une valeur que l'utilisateur vient d'ajuster à
// la main pour ce poste précis : ne remplace que si le champ est encore à sa valeur par défaut
// (1, vide) ou à la dernière valeur qu'on y avait nous-même déposée.
function applyDesignationCoef(){
  const field = $('#fCoef'); if(!field) return;
  const designation = ($('#fDesignation').value||'').trim();
  const known = designation ? state.designationCoefs[designation] : undefined;
  if(known == null) return;
  const isDefaultish = !field.value || parseFloat(field.value)===1 || field.value===field.dataset.autoCoef;
  if(isDefaultish){
    field.value = known;
    field.dataset.autoCoef = String(known);
  }
}
$('#fDesignation').addEventListener('input', applyDesignationCoef);
function renderNiveauDatalist(){
  const dl = $('#niveauxList'); if(!dl) return;
  dl.innerHTML = allKnownNiveaux().map(n=>'<option value="'+escapeAttr(n)+'">').join('');
}
// Préremplit le commentaire du poste en cours avec le niveau du plan actif, sans écraser une
// note déjà saisie à la main : ne remplace que si le champ est vide ou contenait encore le
// niveau auto-rempli précédemment (même logique que l'unité auto-remplie selon l'outil).
function applyActivePlanNiveauToComment(){
  const field = $('#fComment'); if(!field) return;
  const p = getActivePlan();
  const niveau = p ? (p.niveau||'') : '';
  if(!field.value || field.value === field.dataset.autoNiveau){
    field.value = niveau;
  }
  field.dataset.autoNiveau = niveau;
}
// Synchronise les champs qui dépendent du plan/niveau actif (commentaire) — à appeler chaque
// fois que le plan actif ou son niveau change. La hauteur (outil Volume) n'est plus un champ
// permanent du panneau : elle est demandée via une modale à la sélection de l'outil (voir
// openVolumeHauteurModal), qui reprend elle-même la dernière hauteur du niveau.
function applyActivePlanContext(){
  applyActivePlanNiveauToComment();
}
// Ouvre la fenêtre de saisie du niveau pour un plan donné (nouvel import ou modification depuis
// la liste) ; retourne une promesse résolue une fois la fenêtre fermée (Valider ou Passer).
function openPlanNiveauModal(plan){
  return new Promise(resolve=>{
    renderNiveauDatalist();
    $('#planNiveauInput').value = plan.niveau || '';
    $('#modalPlanNiveau').classList.add('show');
    setTimeout(()=>{ $('#planNiveauInput').focus(); $('#planNiveauInput').select(); }, 50);
    const okBtn = $('#planNiveauOk'), skipBtn = $('#planNiveauSkip');
    function cleanup(){
      $('#modalPlanNiveau').classList.remove('show');
      okBtn.removeEventListener('click', onOk);
      skipBtn.removeEventListener('click', onSkip);
    }
    function onOk(){
      plan.niveau = ($('#planNiveauInput').value||'').trim();
      cleanup();
      resolve(true);
    }
    function onSkip(){ cleanup(); resolve(false); }
    okBtn.addEventListener('click', onOk);
    skipBtn.addEventListener('click', onSkip);
  });
}
$('#planNiveauInput').addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); $('#planNiveauOk').click(); } });

function renderPlanList(){
  const wrap = $('#planList'); wrap.innerHTML = '';
  state.plans.forEach(p=>{
    const div = document.createElement('div');
    div.className = 'plan-item' + (p.id===state.activePlanId ? ' active' : '');
    const niveauBadge = p.niveau
      ? '<span class="niveau-badge" data-id="'+p.id+'" title="Niveau — cliquer pour modifier">'+escapeHtml(p.niveau)+'</span>'
      : '<span class="niveau-badge niveau-badge-empty" data-id="'+p.id+'" title="Définir un niveau">+ niveau</span>';
    div.innerHTML = '<span class="name-wrap"><span class="name" title="'+escapeHtml(p.name)+'">'+escapeHtml(p.name)+'</span>'+niveauBadge+'</span><span class="del" data-id="'+p.id+'">✕</span>';
    div.addEventListener('click', async (ev)=>{
      if(ev.target.classList.contains('del')) return;
      if(ev.target.classList.contains('niveau-badge')){
        ev.stopPropagation();
        await openPlanNiveauModal(p);
        renderPlanList();
        updateHdrInfo();
        applyActivePlanContext();
        scheduleAutosave();
        return;
      }
      state.activePlanId = p.id; renderPlanList(); await renderActivePage(); applyActivePlanContext();
    });
    div.querySelector('.del').addEventListener('click', ()=>removePlan(p.id));
    wrap.appendChild(div);
  });
}

function removePlan(id){
  state.plans = state.plans.filter(p=>p.id!==id);
  delete runtime.pdfDocs[id];
  delete runtime.pdfBytes[id];
  if(state.activePlanId===id){ state.activePlanId = state.plans.length ? state.plans[0].id : null; }
  renderPlanList();
  renderActivePage();
  applyActivePlanContext();
}

function getActivePlan(){ return state.plans.find(p=>p.id===state.activePlanId) || null; }
// Recalcule le texte de l'en-tête (nom du plan, niveau, page) — appelé au rendu de page mais
// aussi quand le niveau d'un plan est saisi/modifié après coup, sans forcément re-rendre le PDF.
function updateHdrInfo(){
  const p = getActivePlan();
  $('#hdrInfo').textContent = p
    ? p.name+(p.niveau ? ' — '+p.niveau : '')+' — page '+p.currentPage+'/'+p.numPages
    : 'Aucun plan chargé';
}
function isCurrentPageCalibrated(){
  const p = getActivePlan();
  return !!(p && p.calib && p.calib[p.currentPage]);
}

$('#btnPrevPage').addEventListener('click', ()=>{
  const p = getActivePlan(); if(!p) return;
  if(p.currentPage>1){ p.currentPage--; renderActivePage(); }
});
$('#btnNextPage').addEventListener('click', ()=>{
  const p = getActivePlan(); if(!p) return;
  if(p.currentPage<p.numPages){ p.currentPage++; renderActivePage(); }
});

async function renderActivePage(){
  const p = getActivePlan();
  const wrap = $('#canvasWrap'), empty = $('#emptyPlan'), pageNav = $('#pageNav');
  cancelCurrentDraw();
  if(!p){
    wrap.style.display = 'none'; empty.style.display = 'block'; pageNav.style.display = 'none';
    updateHdrInfo();
    updateCalibStatus(); renderOverlay();
    hideMinimap();
    return;
  }
  wrap.style.display = 'inline-block'; empty.style.display = 'none'; pageNav.style.display = 'flex';
  $('#pageLabel').textContent = 'Page '+p.currentPage+'/'+p.numPages;
  updateHdrInfo();

  // Numéro de génération : si un rendu plus récent démarre avant que celui-ci ne finisse
  // (zoom/molette rapide, navigation de page), ce rendu devenu obsolète s'arrête proprement
  // au lieu de venir écraser/annuler l'affichage plus récent — c'est ce qui provoquait la
  // disparition du plan par moments.
  const myGen = ++runtime.renderGen;
  const doc = runtime.pdfDocs[p.id];
  const page = await doc.getPage(p.currentPage);
  if(myGen !== runtime.renderGen) return;

  const viewport1 = page.getViewport({scale:1});
  let effectiveScale = runtime.renderScale;
  let viewport = page.getViewport({scale: effectiveScale});

  // Garde-fou : au-delà d'une certaine taille, un canvas devient invalide dans la plupart des
  // navigateurs (limite ~16384px par côté / ~200-268 Mpx au total) et le plan disparaît sans
  // erreur visible. On réduit alors l'échelle réellement utilisée pour rester dans les clous.
  const MAX_DIM = 14000, MAX_AREA = 190000000;
  if(viewport.width > MAX_DIM || viewport.height > MAX_DIM || viewport.width*viewport.height > MAX_AREA){
    const shrinkDim = Math.min(MAX_DIM/viewport.width, MAX_DIM/viewport.height);
    const shrinkArea = Math.sqrt(MAX_AREA/(viewport.width*viewport.height));
    effectiveScale = effectiveScale * Math.min(shrinkDim, shrinkArea) * 0.98;
    viewport = page.getViewport({scale: effectiveScale});
    const warnKey = p.id+'|'+p.currentPage;
    if(!runtime.zoomWarnedPages.has(warnKey)){
      runtime.zoomWarnedPages.add(warnKey);
      toast('Zoom limité pour ce plan (format trop grand pour un rendu plus poussé).');
    }
  }

  const canvas = $('#pdfCanvas'), overlay = $('#overlayCanvas');
  canvas.width = viewport.width; canvas.height = viewport.height;
  overlay.width = viewport.width; overlay.height = viewport.height;
  wrap.style.width = viewport.width+'px'; wrap.style.height = viewport.height+'px';

  if(runtime.renderTask){
    try{ runtime.renderTask.cancel(); }catch(e){}
  }
  const ctx = canvas.getContext('2d');
  const task = page.render({canvasContext: ctx, viewport});
  runtime.renderTask = task;
  try{
    await task.promise;
  }catch(err){
    if(err && err.name === 'RenderingCancelledException') return; // un rendu plus récent a pris le relais
    console.error(err);
    return;
  }
  if(myGen !== runtime.renderGen) return;

  runtime.effectiveScale = effectiveScale; // échelle réellement rendue (peut différer de runtime.renderScale si bridée)
  runtime.viewport1 = viewport1;
  $('#zoomLabel').textContent = Math.round(effectiveScale/1.3*100)+'%';
  updateCalibStatus();
  if(['lineaire','surface','volume','comptage'].includes(runtime.tool) && !isCurrentPageCalibrated()){
    runtime.tool = 'none';
    $$('.tool-btn').forEach(b=>b.classList.remove('active-lin','active-surf','active-cnt','active-vol','active-annot'));
    updateDrawStatus(); updateCursor();
  }
  renderOverlay();
  updateMinimapContent();
}

// ============================================================
// ZOOM
// ============================================================
$('#btnZoomIn').addEventListener('click', ()=>{ runtime.renderScale = Math.min(6.5, runtime.renderScale*1.2); afterZoom(); });
$('#btnZoomOut').addEventListener('click', ()=>{ runtime.renderScale = Math.max(0.3, runtime.renderScale/1.2); afterZoom(); });
$('#btnZoomReset').addEventListener('click', ()=>{ runtime.renderScale = 1.3; afterZoom(); });

$('#btnTogglePanel').addEventListener('click', (e)=>{
  const panel = $('#panelRight');
  const hidden = panel.classList.toggle('hidden');
  e.currentTarget.textContent = hidden ? '◨ Afficher panneau' : '◧ Masquer panneau';
  updateMinimapPosition();
});
function afterZoom(){
  $('#zoomLabel').textContent = Math.round(runtime.renderScale/1.3*100)+'%';
  if(getActivePlan()) renderActivePage();
}

// Applique un niveau de zoom en gardant le point (clientX,clientY) visuellement immobile —
// utilisé par le zoom à la molette (souris) et le pincement à deux doigts (tactile).
function applyZoomAtPoint(newScaleRaw, clientX, clientY){
  if(!getActivePlan()) return;
  const rect = $('#overlayCanvas').getBoundingClientRect();
  const pdfPt = canvasToPdf(clientX - rect.left, clientY - rect.top);
  const oldScale = runtime.renderScale;
  const newScale = Math.min(6.5, Math.max(0.3, newScaleRaw));
  const deltaX = (newScale - oldScale) * pdfPt.x;
  const deltaY = (newScale - oldScale) * pdfPt.y;
  runtime.renderScale = newScale;
  $('#zoomLabel').textContent = Math.round(newScale/1.3*100)+'%';
  return renderActivePage().then(()=>{
    $('#canvasArea').scrollLeft += deltaX;
    $('#canvasArea').scrollTop += deltaY;
  });
}

// Zoom à la molette (Ctrl/Cmd + molette), centré sur le curseur ; la molette seule garde le défilement normal
$('#canvasArea').addEventListener('wheel', (evt)=>{
  if(!(evt.ctrlKey || evt.metaKey)) return;
  if(!getActivePlan()) return;
  evt.preventDefault();
  const factor = evt.deltaY < 0 ? 1.15 : 1/1.15;
  applyZoomAtPoint(runtime.renderScale*factor, evt.clientX, evt.clientY);
}, {passive:false});

// ============================================================
// MINI-CARTE DE NAVIGATION — vignette du plan courant avec un cadre montrant la zone visible
// (utile sur les grands plans où le zoom dépasse la fenêtre) ; cliquer/glisser dessus fait
// défiler le plan principal jusqu'à cet endroit.
// ============================================================
const MINIMAP_MAX_W = 170, MINIMAP_MAX_H = 130, MINIMAP_MARGIN = 24; // marge = .canvas-wrap{margin:24px}

function hideMinimap(){
  const mm = $('#minimap'); if(mm) mm.style.display = 'none';
}

function updateMinimapContent(){
  const mm = $('#minimap');
  const pdfCanvas = $('#pdfCanvas');
  if(!getActivePlan() || !pdfCanvas.width){ hideMinimap(); return; }
  mm.style.display = 'block';
  const scale = Math.min(MINIMAP_MAX_W/pdfCanvas.width, MINIMAP_MAX_H/pdfCanvas.height, 1);
  const mmCanvas = $('#minimapCanvas');
  mmCanvas.width = Math.max(1, Math.round(pdfCanvas.width*scale));
  mmCanvas.height = Math.max(1, Math.round(pdfCanvas.height*scale));
  mm.style.width = mmCanvas.width+'px';
  mm.style.height = mmCanvas.height+'px';
  mmCanvas.getContext('2d').drawImage(pdfCanvas, 0, 0, mmCanvas.width, mmCanvas.height);
  updateMinimapViewport();
  updateMinimapPosition();
}

// Cadre représentant la partie du plan actuellement visible dans la zone de défilement.
function updateMinimapViewport(){
  const mm = $('#minimap'); if(!mm || mm.style.display==='none') return;
  const pdfCanvas = $('#pdfCanvas'), mmCanvas = $('#minimapCanvas'), area = $('#canvasArea');
  if(!pdfCanvas.width) return;
  const scaleX = mmCanvas.width/pdfCanvas.width, scaleY = mmCanvas.height/pdfCanvas.height;
  const visLeft = Math.max(0, area.scrollLeft-MINIMAP_MARGIN), visTop = Math.max(0, area.scrollTop-MINIMAP_MARGIN);
  const visW = Math.min(pdfCanvas.width, area.clientWidth), visH = Math.min(pdfCanvas.height, area.clientHeight);
  const vp = $('#minimapViewport');
  vp.style.left = (visLeft*scaleX)+'px'; vp.style.top = (visTop*scaleY)+'px';
  vp.style.width = (visW*scaleX)+'px'; vp.style.height = (visH*scaleY)+'px';
}

// Repositionne la vignette en bas à droite de la zone de plan (recalculé à chaque fois : la
// zone change de taille quand le panneau de droite ou la barre latérale sont masqués).
function updateMinimapPosition(){
  const mm = $('#minimap'); if(!mm || mm.style.display==='none') return;
  const rect = $('#canvasArea').getBoundingClientRect();
  mm.style.left = (rect.right - mm.offsetWidth - 18)+'px';
  mm.style.top = (rect.bottom - mm.offsetHeight - 18)+'px';
}

// Fait défiler le plan principal pour centrer le point du plan cliqué/glissé sur la vignette.
function minimapNavigateToEvent(e){
  const mmCanvas = $('#minimapCanvas'), area = $('#canvasArea'), pdfCanvas = $('#pdfCanvas');
  const rect = mmCanvas.getBoundingClientRect();
  const x = Math.min(Math.max(e.clientX-rect.left, 0), rect.width);
  const y = Math.min(Math.max(e.clientY-rect.top, 0), rect.height);
  const targetX = x*(pdfCanvas.width/mmCanvas.width), targetY = y*(pdfCanvas.height/mmCanvas.height);
  area.scrollLeft = Math.max(0, targetX - area.clientWidth/2);
  area.scrollTop = Math.max(0, targetY - area.clientHeight/2);
}
let minimapDragging = false;
$('#minimap').addEventListener('mousedown', (e)=>{ minimapDragging = true; minimapNavigateToEvent(e); e.preventDefault(); });
window.addEventListener('mousemove', (e)=>{ if(minimapDragging) minimapNavigateToEvent(e); });
window.addEventListener('mouseup', ()=>{ minimapDragging = false; });
$('#canvasArea').addEventListener('scroll', updateMinimapViewport);
window.addEventListener('resize', updateMinimapPosition);

// ============================================================
// CONVERSION COORDONNÉES  (espace PDF scale=1  <->  pixels canvas)
// ============================================================
function canvasToPdf(x,y){
  return { x: x/runtime.effectiveScale, y: y/runtime.effectiveScale };
}
function pdfToCanvas(x,y){
  return { x: x*runtime.effectiveScale, y: y*runtime.effectiveScale };
}
function getCanvasPosFromClient(clientX, clientY){
  const rect = $('#overlayCanvas').getBoundingClientRect();
  return { x: clientX-rect.left, y: clientY-rect.top };
}
function getCanvasPos(evt){
  return getCanvasPosFromClient(evt.clientX, evt.clientY);
}
function distPdf(a,b){ return Math.hypot(a.x-b.x, a.y-b.y); }

// ============================================================
// ACCROCHAGE (SNAP) AUX EXTRÉMITÉS DES TRACÉS EXISTANTS
// ============================================================
// Aide à aligner un nouveau tracé (linéaire/surface/volume) sur les réseaux déjà mesurés :
// aimante le point posé sur l'extrémité la plus proche d'une mesure existante sur la même
// page (les deux bouts d'un linéaire, tous les sommets d'une surface/volume).
const SNAP_TOL_PX = 12;
function getSnapCandidates(planId, page){
  const pts = [];
  state.measures.forEach(m=>{
    if(m.planId!==planId || m.page!==page || !isChapterEnabled(m.chapitre)) return;
    if(m.type==='lineaire'){
      if(m.points.length){ pts.push(m.points[0]); pts.push(m.points[m.points.length-1]); }
    } else if(m.type==='surface' || m.type==='volume'){
      m.points.forEach(p=>pts.push(p));
    }
  });
  return pts;
}
// Retourne le point canvas éventuellement aimanté ; renvoie littéralement le même objet
// 'canvasPt' reçu quand rien n'accroche, pour permettre un test d'égalité par référence.
function snapCanvasPoint(canvasPt, planId, page){
  if(!runtime.snapEnabled) return canvasPt;
  let bestDist = SNAP_TOL_PX, best = null;
  getSnapCandidates(planId, page).forEach(pt=>{
    const cp = pdfToCanvas(pt.x, pt.y);
    const d = Math.hypot(cp.x-canvasPt.x, cp.y-canvasPt.y);
    if(d <= bestDist){ bestDist = d; best = cp; }
  });
  return best || canvasPt;
}
// Point PDF à utiliser pour poser un sommet de tracé (linéaire/surface/volume), avec
// accrochage ; pour tout autre outil, renvoie simplement le point brut sous le curseur.
function computeDrawPdfPoint(c){
  const p = getActivePlan();
  if(p && ['lineaire','surface','volume'].includes(runtime.tool)){
    const snapped = snapCanvasPoint(c, p.id, p.currentPage);
    return canvasToPdf(snapped.x, snapped.y);
  }
  return canvasToPdf(c.x, c.y);
}

// ============================================================
// OUTILS DE MESURE
// ============================================================
// Sélectionne un outil de mesure par son nom (ex. 'lineaire') — factorisé pour être
// appelable aussi bien par un clic sur un bouton que par un raccourci clavier. Pour l'outil
// Volume, demande d'abord la hauteur via une modale (voir openVolumeHauteurModal) ; l'outil ne
// s'active que si elle est validée. Les autres outils s'activent directement via activateTool.
function selectTool(toolName){
  const btn = $$('.tool-btn').find(b=>b.dataset.tool===toolName);
  if(!btn) return;
  const measureTools = ['lineaire','surface','comptage','volume'];
  if(measureTools.includes(toolName) && !isCurrentPageCalibrated()){
    toast('⚠ Étalonnez d’abord cette page du plan avant de saisir une mesure.');
    return;
  }
  if(toolName==='volume'){
    openVolumeHauteurModal().then(confirmed=>{ if(confirmed) activateTool(toolName); });
    return;
  }
  activateTool(toolName);
}
function activateTool(toolName){
  const btn = $$('.tool-btn').find(b=>b.dataset.tool===toolName);
  if(!btn) return;
  cancelCurrentDraw();
  runtime.tool = toolName;
  if(runtime.selectedAnnotationId){ runtime.selectedAnnotationId = null; renderOverlay(); } // la sélection sur plan n'a de sens qu'en mode "Aucun"
  $$('.tool-btn').forEach(b=>b.classList.remove('active-lin','active-surf','active-cnt','active-vol','active-annot','active-calib'));
  if(runtime.tool==='lineaire') btn.classList.add('active-lin');
  if(runtime.tool==='surface') btn.classList.add('active-surf');
  if(runtime.tool==='comptage') btn.classList.add('active-cnt');
  if(runtime.tool==='volume') btn.classList.add('active-vol');
  if(runtime.tool==='annotation') btn.classList.add('active-annot');
  updateDrawStatus();
  const autoUnits = {lineaire:'ml', surface:'m²', comptage:'u', volume:'m³'};
  if(!$('#fUnite').value || Object.values(autoUnits).includes($('#fUnite').value)){
    $('#fUnite').value = autoUnits[runtime.tool] || '';
  }
}
$$('.tool-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>selectTool(btn.dataset.tool));
});

// Demande la hauteur à appliquer aux volumes tracés avec l'outil Volume, préremplie avec la
// dernière hauteur connue pour le niveau du plan actif (ou la dernière valeur choisie dans cette
// session, sinon 1m par défaut). Résout à true si validée (et mémorise le choix dans
// runtime.currentVolumeHauteur + state.niveauHauteurs), à false si annulée.
function openVolumeHauteurModal(){
  return new Promise(resolve=>{
    const p = getActivePlan();
    const niveau = p ? (p.niveau||'') : '';
    const known = niveau ? state.niveauHauteurs[niveau] : undefined;
    $('#volumeHauteurInput').value = known != null ? known : (runtime.currentVolumeHauteur || 1);
    $('#modalVolumeHauteur').classList.add('show');
    setTimeout(()=>{ $('#volumeHauteurInput').focus(); $('#volumeHauteurInput').select(); }, 50);
    const okBtn = $('#volumeHauteurOk'), cancelBtn = $('#volumeHauteurCancel');
    function cleanup(){
      $('#modalVolumeHauteur').classList.remove('show');
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
    }
    function onOk(){
      const val = parseFloat($('#volumeHauteurInput').value);
      if(!val || val<=0){ toast('Entrez une hauteur valide.'); return; }
      runtime.currentVolumeHauteur = val;
      if(niveau) state.niveauHauteurs[niveau] = val;
      cleanup();
      resolve(true);
    }
    function onCancel(){ cleanup(); resolve(false); }
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
  });
}

function selectCalibTool(){
  if(!getActivePlan()){ toast('Chargez un plan avant d’étalonner.'); return; }
  cancelCurrentDraw();
  runtime.tool = 'calib';
  $$('.tool-btn').forEach(b=>b.classList.remove('active-lin','active-surf','active-cnt','active-vol','active-annot'));
  $('#btnCalibMode').classList.add('active-calib');
  updateDrawStatus();
}
$('#btnCalibMode').addEventListener('click', selectCalibTool);

// Raccourcis clavier 1-6 pour changer d'outil rapidement sans quitter le plan des yeux —
// désactivés quand la saisie se fait dans un champ de texte (pour ne pas gêner la frappe).
const TOOL_SHORTCUT_KEYS = {
  '1': 'lineaire', '2': 'surface', '3': 'volume',
  '4': 'comptage', '5': 'annotation', '6': 'none'
};
document.addEventListener('keydown', (e)=>{
  const ae = document.activeElement;
  const isEditable = ae && (ae.tagName==='INPUT' || ae.tagName==='TEXTAREA' || ae.isContentEditable);
  if(isEditable || e.ctrlKey || e.metaKey || e.altKey) return;
  if(TOOL_SHORTCUT_KEYS[e.key]){
    e.preventDefault();
    selectTool(TOOL_SHORTCUT_KEYS[e.key]);
  } else if(e.key==='0'){
    e.preventDefault();
    selectCalibTool();
  }
});

function updateDrawStatus(){
  const el = $('#drawStatus');
  const n = runtime.tempPoints.length;
  updateCursor();
  let html = '';
  if(runtime.tool==='none'){
    html = 'Navigation libre — cliquez-glissez sur le plan pour vous déplacer, ou cliquez (gauche ou droit) sur une mesure existante pour la supprimer.';
  } else if(runtime.tool==='annotation'){
    html = 'Cliquez à l\u2019endroit du plan où ajouter une note libre.';
  } else if(runtime.tool==='calib'){
    html = n===0 ? 'Cliquez le <b>premier point</b> du segment de référence.' :
      'Cliquez le <b>second point</b> du segment de référence.';
  } else if(runtime.tool==='lineaire'){
    html = n===0 ? 'Cliquez pour poser le <b>premier point</b> du tracé.' :
      '<b>'+n+'</b> point(s) — clic droit, double-clic ou "Terminer" pour valider.<br><button class="small" id="btnFinishDraw" style="margin-top:4px;width:100%;">✓ Terminer le tracé</button> <button class="small" id="btnUndoPt" style="margin-top:4px;width:100%;">↺ Retirer dernier point</button> <button class="small" id="btnCancelDraw" style="margin-top:4px;width:100%;">✕ Annuler</button>';
  } else if(runtime.tool==='surface'){
    html = n===0 ? 'Cliquez pour poser le <b>premier sommet</b> du contour.' :
      '<b>'+n+'</b> sommet(s) — clic droit, double-clic ou "Terminer" pour fermer et valider.<br><button class="small" id="btnFinishDraw" style="margin-top:4px;width:100%;">✓ Fermer et valider</button> <button class="small" id="btnUndoPt" style="margin-top:4px;width:100%;">↺ Retirer dernier point</button> <button class="small" id="btnCancelDraw" style="margin-top:4px;width:100%;">✕ Annuler</button>';
  } else if(runtime.tool==='volume'){
    html = n===0 ? 'Cliquez pour poser le <b>premier sommet</b> de l\u2019emprise au sol (le volume = surface × hauteur, renseignée ci-dessous).' :
      '<b>'+n+'</b> sommet(s) — clic droit, double-clic ou "Terminer" pour fermer et valider.<br><button class="small" id="btnFinishDraw" style="margin-top:4px;width:100%;">✓ Fermer et valider</button> <button class="small" id="btnUndoPt" style="margin-top:4px;width:100%;">↺ Retirer dernier point</button> <button class="small" id="btnCancelDraw" style="margin-top:4px;width:100%;">✕ Annuler</button>';
  } else if(runtime.tool==='comptage'){
    const sessions = Array.from(runtime.comptageSessions.values());
    const totalPts = sessions.reduce((s,x)=>s+x.points.length, 0);
    const list = sessions.length
      ? sessions.map(s=>'<div style="display:flex;justify-content:space-between;padding:2px 0;"><span><span class="color-dot" style="background:'+colorForDesignation(s.designation)+';"></span>'+escapeHtml(s.designation)+'</span><b>'+s.points.length+'</b></div>').join('')
      : '<span style="color:var(--muted);">Aucun pointage pour l’instant.</span>';
    html = 'Cliquez chaque occurrence sur le plan — la désignation active en dessous détermine le compteur ; changez-la pour compter un autre équipement sans perdre les autres.'+
      '<div style="margin-top:6px;">'+list+'</div>'+
      '<button class="small" id="btnFinishDraw" style="margin-top:6px;width:100%;">✓ Valider tous les comptages ('+totalPts+')</button> '+
      '<button class="small" id="btnUndoPt" style="margin-top:4px;width:100%;">↺ Retirer dernier point</button>'+
      (totalPts ? ' <button class="small" id="btnCancelDraw" style="margin-top:4px;width:100%;">✕ Annuler tout</button>' : '');
  }
  // Rappel : clic droit pour supprimer une mesure existante, possible avec n'importe quel outil
  // tant qu'aucun tracé/comptage n'est en cours (sinon le clic droit termine ce tracé).
  const midDraw = (['lineaire','surface','volume'].includes(runtime.tool) && n>0) ||
    (runtime.tool==='comptage' && runtime.comptageSessions.size>0);
  if(runtime.tool!=='none' && runtime.tool!=='calib' && !midDraw){
    html += '<div style="margin-top:8px;color:var(--muted);font-size:10.5px;">Astuce : clic droit sur une mesure existante pour la supprimer (un seul pointage à la fois pour un comptage).</div>';
  }
  // Note persistante : des comptages restent en attente même si on a changé d'outil (ex. pour naviguer)
  if(runtime.tool!=='comptage'){
    const pending = Array.from(runtime.comptageSessions.values()).reduce((s,x)=>s+x.points.length, 0);
    if(pending>0){
      html += '<div style="margin-top:8px;padding-top:8px;border-top:1px solid #333;color:var(--accent);font-size:11px;">'+pending+' pointage(s) de comptage en attente de validation.<br><button class="small" id="btnFinishPending" style="margin-top:4px;width:100%;">✓ Valider ces comptages</button></div>';
    }
  }
  el.innerHTML = html;
  const f = $('#btnFinishDraw'); if(f) f.addEventListener('click', finishCurrentMeasure);
  const u = $('#btnUndoPt'); if(u) u.addEventListener('click', undoLastPoint);
  const fp = $('#btnFinishPending'); if(fp) fp.addEventListener('click', finishAllComptages);
  const c = $('#btnCancelDraw'); if(c) c.addEventListener('click', cancelCurrentMeasureUI);
}

function cancelCurrentMeasureUI(){
  if(runtime.tool==='comptage'){
    runtime.comptageSessions.clear();
    runtime.comptageOrder = [];
  } else {
    runtime.tempPoints = [];
  }
  updateDrawStatus(); renderOverlay();
  toast('Tracé en cours annulé.');
}

function undoLastPoint(){
  if(runtime.tool==='comptage'){
    const key = runtime.comptageOrder.pop();
    if(!key) return;
    const s = runtime.comptageSessions.get(key);
    if(s){ s.points.pop(); if(s.points.length===0) runtime.comptageSessions.delete(key); }
  } else {
    runtime.tempPoints.pop();
  }
  updateDrawStatus(); renderOverlay();
}

// ---- Glisser-déplacer (pan) sur le plan et glisser d'une annotation, actifs uniquement en
// mode "Aucun" ; déclarés avant updateCursor() pour que celle-ci puisse s'y référer.
let panState = null;
let annotDragState = null; // { annot, moved, snapshotTaken } — non-null pendant le glisser d'une annotation

function updateCursor(){
  const ov = $('#overlayCanvas');
  if(!ov) return;
  if(annotDragState){ ov.style.cursor = 'grabbing'; return; }
  ov.style.cursor = runtime.tool==='none' ? (runtime.panning ? 'grabbing' : 'grab') : 'crosshair';
}

$('#overlayCanvas').addEventListener('mousedown', (evt)=>{
  if(runtime.tool !== 'none') return;
  const p0 = getActivePlan();
  if(p0){
    const hitA = hitTestAnnotationAt(getCanvasPos(evt), p0.id, p0.currentPage);
    if(hitA){
      annotDragState = { annot: hitA, moved: false, snapshotTaken: false };
      runtime.selectedAnnotationId = hitA.id;
      $('#measurePopover').style.display = 'none';
      updateCursor(); renderOverlay();
      evt.preventDefault();
      return;
    }
  }
  panState = {
    startX: evt.clientX, startY: evt.clientY,
    scrollLeft: $('#canvasArea').scrollLeft, scrollTop: $('#canvasArea').scrollTop,
    moved: false
  };
  runtime.panning = true; updateCursor();
  evt.preventDefault();
});
window.addEventListener('mousemove', (evt)=>{
  if(annotDragState){
    if(!annotDragState.snapshotTaken){ pushUndoSnapshot('Déplacement d’une annotation'); annotDragState.snapshotTaken = true; }
    const c = getCanvasPos(evt);
    annotDragState.annot.point = canvasToPdf(c.x, c.y);
    annotDragState.moved = true;
    renderOverlay();
    return;
  }
  if(!panState) return;
  const dx = evt.clientX - panState.startX;
  const dy = evt.clientY - panState.startY;
  if(Math.abs(dx)>3 || Math.abs(dy)>3) panState.moved = true;
  $('#canvasArea').scrollLeft = panState.scrollLeft - dx;
  $('#canvasArea').scrollTop = panState.scrollTop - dy;
});
window.addEventListener('mouseup', ()=>{
  if(annotDragState){
    runtime.justDraggedAnnotation = !!annotDragState.moved;
    if(annotDragState.moved){ renderAnnotationsList(); toast('Annotation déplacée.'); }
    annotDragState = null;
    updateCursor();
    return;
  }
  if(panState){ runtime.justPanned = !!panState.moved; panState = null; runtime.panning = false; updateCursor(); }
});

// ============================================================
// TACTILE (tablette) : glisser à un doigt pour naviguer, pincer à deux doigts pour zoomer,
// appui long pour supprimer (équivalent du clic droit, qui n'existe pas au doigt). Placer un
// point d'un tracé (linéaire/surface/...) reste un simple tap, déjà couvert par l'événement
// "click" que les navigateurs synthétisent nativement après un tap sans déplacement — aucun
// code dédié n'est donc nécessaire pour ça.
const overlayEl = $('#overlayCanvas');

// ---- glisser à un doigt (mode "Aucun" uniquement, comme au clic-glisser souris) : déplace une
// annotation si le doigt se pose dessus, sinon navigue sur le plan comme avant ----
let touchPanState = null;
overlayEl.addEventListener('touchstart', (evt)=>{
  if(runtime.tool !== 'none' || evt.touches.length !== 1) { touchPanState = null; return; }
  const t = evt.touches[0];
  const p0 = getActivePlan();
  if(p0){
    const hitA = hitTestAnnotationAt(getCanvasPosFromClient(t.clientX, t.clientY), p0.id, p0.currentPage);
    if(hitA){
      annotDragState = { annot: hitA, moved: false, snapshotTaken: false };
      runtime.selectedAnnotationId = hitA.id;
      $('#measurePopover').style.display = 'none';
      renderOverlay();
      return;
    }
  }
  touchPanState = {
    startX: t.clientX, startY: t.clientY,
    scrollLeft: $('#canvasArea').scrollLeft, scrollTop: $('#canvasArea').scrollTop,
    moved: false
  };
  runtime.panning = true; updateCursor();
}, {passive:true});
overlayEl.addEventListener('touchmove', (evt)=>{
  if(annotDragState && evt.touches.length === 1){
    if(!annotDragState.snapshotTaken){ pushUndoSnapshot('Déplacement d’une annotation'); annotDragState.snapshotTaken = true; }
    const t = evt.touches[0];
    const c = getCanvasPosFromClient(t.clientX, t.clientY);
    annotDragState.annot.point = canvasToPdf(c.x, c.y);
    annotDragState.moved = true;
    renderOverlay();
    evt.preventDefault();
    return;
  }
  if(!touchPanState || evt.touches.length !== 1) return;
  const t = evt.touches[0];
  const dx = t.clientX - touchPanState.startX;
  const dy = t.clientY - touchPanState.startY;
  if(Math.abs(dx)>3 || Math.abs(dy)>3) touchPanState.moved = true;
  $('#canvasArea').scrollLeft = touchPanState.scrollLeft - dx;
  $('#canvasArea').scrollTop = touchPanState.scrollTop - dy;
  evt.preventDefault(); // empêche la page elle-même de défiler pendant qu'on déplace le plan
}, {passive:false});
function endTouchPan(){
  if(annotDragState){
    runtime.justDraggedAnnotation = !!annotDragState.moved;
    if(annotDragState.moved){ renderAnnotationsList(); toast('Annotation déplacée.'); }
    annotDragState = null;
    updateCursor();
    return;
  }
  if(touchPanState){ runtime.justPanned = !!touchPanState.moved; touchPanState = null; runtime.panning = false; updateCursor(); }
}
overlayEl.addEventListener('touchend', endTouchPan);
overlayEl.addEventListener('touchcancel', endTouchPan);

// ---- pincement à deux doigts pour zoomer, centré sur le point médian des deux doigts ----
// Aperçu instantané via un simple transform CSS (pas de re-rendu PDF à chaque frame, trop
// coûteux) ; le zoom réel n'est appliqué et re-rendu qu'une fois les doigts relevés.
let pinchState = null;
function touchDist(t1,t2){ return Math.hypot(t2.clientX-t1.clientX, t2.clientY-t1.clientY); }
function touchMid(t1,t2){ return { x:(t1.clientX+t2.clientX)/2, y:(t1.clientY+t2.clientY)/2 }; }
overlayEl.addEventListener('touchstart', (evt)=>{
  if(evt.touches.length !== 2 || !getActivePlan()) return;
  touchPanState = null; runtime.panning = false; // un pincement annule un éventuel glisser en cours
  annotDragState = null; updateCursor(); // ... y compris un glisser d'annotation en cours
  const [t1,t2] = evt.touches;
  pinchState = { startDist: touchDist(t1,t2), startScale: runtime.renderScale, mid: touchMid(t1,t2), liveFactor: 1 };
  evt.preventDefault();
}, {passive:false});
overlayEl.addEventListener('touchmove', (evt)=>{
  if(!pinchState || evt.touches.length !== 2) return;
  const [t1,t2] = evt.touches;
  const rawFactor = touchDist(t1,t2) / pinchState.startDist;
  pinchState.liveFactor = Math.min(6.5/pinchState.startScale, Math.max(0.3/pinchState.startScale, rawFactor));
  const wrap = $('#canvasWrap');
  wrap.style.transformOrigin = (pinchState.mid.x - overlayEl.getBoundingClientRect().left)+'px '+(pinchState.mid.y - overlayEl.getBoundingClientRect().top)+'px';
  wrap.style.transform = 'scale('+pinchState.liveFactor+')';
  evt.preventDefault();
}, {passive:false});
overlayEl.addEventListener('touchend', (evt)=>{
  if(!pinchState || evt.touches.length >= 2) return;
  const wrap = $('#canvasWrap');
  wrap.style.transform = ''; wrap.style.transformOrigin = '';
  const finalFactor = pinchState.liveFactor;
  const mid = pinchState.mid;
  const startScale = pinchState.startScale;
  pinchState = null;
  applyZoomAtPoint(startScale*finalFactor, mid.x, mid.y);
});

// ---- appui long = équivalent tactile du clic droit (terminer un tracé, ou supprimer) ----
let longPressTimer = null, longPressStart = null;
function clearLongPress(){ clearTimeout(longPressTimer); longPressTimer = null; longPressStart = null; }
overlayEl.addEventListener('touchstart', (evt)=>{
  clearLongPress();
  if(evt.touches.length !== 1) return;
  const t = evt.touches[0];
  longPressStart = { x: t.clientX, y: t.clientY };
  longPressTimer = setTimeout(()=>{
    if(!longPressStart) return;
    runtime.justLongPressed = true;
    handleContextAction(longPressStart.x, longPressStart.y);
  }, 550);
}, {passive:true});
overlayEl.addEventListener('touchmove', (evt)=>{
  if(!longPressStart || evt.touches.length !== 1) return;
  const t = evt.touches[0];
  if(Math.hypot(t.clientX-longPressStart.x, t.clientY-longPressStart.y) > 10) clearLongPress();
});
overlayEl.addEventListener('touchend', clearLongPress);
overlayEl.addEventListener('touchcancel', clearLongPress);

// ---- Sélection d'une mesure existante sur le plan (clic en mode "Aucun") pour la supprimer ----
function distToSegmentCanvas(p,a,b){
  const dx=b.x-a.x, dy=b.y-a.y;
  const lenSq = dx*dx+dy*dy;
  let t = lenSq ? ((p.x-a.x)*dx+(p.y-a.y)*dy)/lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a.x+t*dx, py = a.y+t*dy;
  return Math.hypot(p.x-px, p.y-py);
}
function pointInPolygonCanvas(p, pts){
  let inside = false;
  for(let i=0, j=pts.length-1; i<pts.length; j=i++){
    const xi=pts[i].x, yi=pts[i].y, xj=pts[j].x, yj=pts[j].y;
    const intersect = ((yi>p.y)!==(yj>p.y)) && (p.x < (xj-xi)*(p.y-yi)/(yj-yi)+xi);
    if(intersect) inside = !inside;
  }
  return inside;
}
// Retourne {measure, pointIndex} — pointIndex n'est renseigné (et pertinent) que pour un
// comptage : il désigne le pointage précis cliqué, pour pouvoir le supprimer seul plutôt
// que tout le lot de comptage de cette désignation.
function hitTestMeasureAt(canvasPt, planId, page){
  const TOL = 8;
  const list = state.measures.filter(m=>m.planId===planId && m.page===page && isChapterEnabled(m.chapitre));
  for(let i=list.length-1; i>=0; i--){
    const m = list[i];
    const cpts = m.points.map(pt=>pdfToCanvas(pt.x, pt.y));
    if(m.type==='comptage'){
      for(let k=cpts.length-1; k>=0; k--){
        if(Math.hypot(cpts[k].x-canvasPt.x, cpts[k].y-canvasPt.y) <= TOL+6) return {measure:m, pointIndex:k};
      }
    } else if(m.type==='lineaire'){
      for(let k=1;k<cpts.length;k++){ if(distToSegmentCanvas(canvasPt, cpts[k-1], cpts[k]) <= TOL) return {measure:m, pointIndex:null}; }
    } else {
      let onEdge = false;
      for(let k=0;k<cpts.length;k++){
        const a = cpts[k], b = cpts[(k+1)%cpts.length];
        if(distToSegmentCanvas(canvasPt, a, b) <= TOL){ onEdge = true; break; }
      }
      if(onEdge || pointInPolygonCanvas(canvasPt, cpts)) return {measure:m, pointIndex:null};
    }
  }
  return null;
}
// Annotation libre la plus proche du point cliqué/survolé sur cette page (dans le rayon du
// marqueur), pour la sélectionner, la déplacer ou ouvrir son menu d'actions. Ignore les
// annotations masquées (case "afficher les annotations" décochée) : rien à sélectionner sur
// ce qui n'est pas visible.
function hitTestAnnotationAt(canvasPt, planId, page){
  if(!state.showAnnotations) return null;
  const TOL = 12;
  const list = state.annotations.filter(a=>a.planId===planId && a.page===page);
  for(let i=list.length-1; i>=0; i--){
    const a = list[i];
    const c = pdfToCanvas(a.point.x, a.point.y);
    if(Math.hypot(c.x-canvasPt.x, c.y-canvasPt.y) <= TOL) return a;
  }
  return null;
}
function openMeasureDeletePopover(hit, evt){
  const { measure, pointIndex } = hit;
  if(isChapterLocked(measure.chapitre)){ toast('⚠ Chapitre « '+measure.chapitre+' » verrouillé — cette mesure est protégée.'); return; }
  const isSinglePoint = measure.type==='comptage' && pointIndex!=null && measure.points.length>1;
  const pop = $('#measurePopover');
  const label = isSinglePoint
    ? escapeHtml(measure.designation)+' — pointage '+(pointIndex+1)+'/'+measure.points.length
    : escapeHtml(measure.designation)+' — '+fmtNum(measure.qty*measure.coef)+' '+escapeHtml(measure.unit);
  const deleteLabel = isSinglePoint ? '✕ Supprimer ce pointage' : '✕ Supprimer';
  pop.innerHTML = '<div style="font-size:11.5px; margin-bottom:6px; max-width:200px;">'+label+'</div>'+
    '<div style="display:flex; gap:6px;"><button class="small" id="measurePopoverDelete">'+deleteLabel+'</button><button class="small" id="measurePopoverCancel">Annuler</button></div>';
  pop.style.left = Math.min(evt.clientX, window.innerWidth-220)+'px';
  pop.style.top = Math.min(evt.clientY, window.innerHeight-90)+'px';
  pop.style.display = 'block';
  $('#measurePopoverDelete').addEventListener('click', (e)=>{
    e.stopPropagation();
    pushUndoSnapshot(isSinglePoint ? 'Suppression d’un pointage : '+measure.designation : 'Suppression mesure : '+measure.designation);
    if(isSinglePoint){
      measure.points.splice(pointIndex, 1);
      measure.qty = measure.points.length;
      measure.rawQty = measure.points.length;
      toast('Pointage supprimé ('+measure.points.length+' restant(s) pour "'+measure.designation+'").');
    } else {
      state.measures = state.measures.filter(x=>x.id!==measure.id);
      toast('Mesure supprimée.');
    }
    pop.style.display = 'none';
    renderTables(); renderOverlay();
  });
  $('#measurePopoverCancel').addEventListener('click', (e)=>{
    e.stopPropagation();
    pop.style.display = 'none';
  });
}
// Menu d'actions ouvert au clic sur une annotation existante (mode "Aucun") : modifier son
// texte ou la supprimer, sans passer par la liste "Annotations" du panneau latéral. Le
// déplacement, lui, se fait directement par glisser sur le plan (voir plus bas).
function openAnnotationActionsPopover(ann, evt){
  const pop = $('#measurePopover');
  const firstLine = ann.text.split('\n')[0];
  const preview = escapeHtml(firstLine.length>40 ? firstLine.slice(0,40)+'…' : firstLine);
  pop.innerHTML = '<div style="font-size:11.5px; margin-bottom:6px; max-width:200px;">'+preview+'</div>'+
    '<div style="display:flex; gap:6px;"><button class="small" id="annotPopoverEdit">✎ Modifier</button><button class="small" id="annotPopoverDelete">✕ Supprimer</button></div>';
  pop.style.left = Math.min(evt.clientX, window.innerWidth-220)+'px';
  pop.style.top = Math.min(evt.clientY, window.innerHeight-90)+'px';
  pop.style.display = 'block';
  $('#annotPopoverEdit').addEventListener('click', (e)=>{
    e.stopPropagation();
    pop.style.display = 'none';
    openAnnotationModal(ann.point, ann);
  });
  $('#annotPopoverDelete').addEventListener('click', (e)=>{
    e.stopPropagation();
    pushUndoSnapshot('Suppression d’une annotation');
    state.annotations = state.annotations.filter(a=>a.id!==ann.id);
    if(runtime.selectedAnnotationId===ann.id) runtime.selectedAnnotationId = null;
    pop.style.display = 'none';
    renderAnnotationsList(); renderOverlay();
    toast('Annotation supprimée.');
  });
}
document.addEventListener('click', (e)=>{
  if(!e.target.closest('#measurePopover')) $('#measurePopover').style.display = 'none';
});

function cancelCurrentDraw(){
  runtime.tempPoints = [];
  if(runtime.tool && runtime.tool!=='none') updateDrawStatus();
}

// ---- interactions canvas ----
$('#overlayCanvas').addEventListener('click', (evt)=>{
  if(runtime.justLongPressed){ runtime.justLongPressed = false; return; } // évite un tap fantôme juste après un appui long tactile
  const p0 = getActivePlan();
  if(!p0) return;
  const c = getCanvasPos(evt);
  const pdfPt = canvasToPdf(c.x, c.y);

  if(runtime.tool==='none'){
    if(runtime.justPanned){ runtime.justPanned = false; return; }
    if(runtime.justDraggedAnnotation){ runtime.justDraggedAnnotation = false; return; } // le glisser vient de terminer, n'ouvre pas en plus le menu d'actions
    const hitA = hitTestAnnotationAt(c, p0.id, p0.currentPage);
    if(hitA){
      evt.stopPropagation(); // sinon le gestionnaire "clic en dehors" (plus bas) referme la popover aussitôt ouverte
      runtime.selectedAnnotationId = hitA.id;
      renderOverlay();
      openAnnotationActionsPopover(hitA, evt);
      return;
    }
    const hit = hitTestMeasureAt(c, p0.id, p0.currentPage);
    if(hit){ openMeasureDeletePopover(hit, evt); return; }
    if(runtime.selectedAnnotationId){ runtime.selectedAnnotationId = null; renderOverlay(); } // clic dans le vide : désélectionne
    return;
  }

  if(runtime.tool==='annotation'){
    openAnnotationModal(pdfPt);
    return;
  }
  if(runtime.tool==='calib'){
    runtime.tempPoints.push(pdfPt);
    if(runtime.tempPoints.length===2){ openCalibModal(); }
    updateDrawStatus(); renderOverlay();
    return;
  }
  if(['lineaire','surface','volume','comptage'].includes(runtime.tool) && !isCurrentPageCalibrated()){
    toast('⚠ Étalonnez d’abord cette page du plan avant de saisir une mesure.');
    runtime.tool = 'none';
    $$('.tool-btn').forEach(b=>b.classList.remove('active-lin','active-surf','active-cnt','active-vol','active-annot'));
    updateDrawStatus(); updateCursor();
    return;
  }
  if(runtime.tool==='lineaire' || runtime.tool==='surface' || runtime.tool==='volume'){
    runtime.tempPoints.push(computeDrawPdfPoint(c));
    updateDrawStatus(); renderOverlay();
    return;
  }
  if(runtime.tool==='comptage'){
    const chapitre = ($('#fChapitre').value||'Sans chapitre').trim() || 'Sans chapitre';
    if(isChapterLocked(chapitre)){ toast('⚠ Chapitre « '+chapitre+' » verrouillé — déverrouillez-le pour y ajouter un pointage.'); return; }
    const designation = ($('#fDesignation').value||'').trim();
    if(!designation){ toast('Indiquez une désignation avant de pointer.'); return; }
    applySelectedColor(designation);
    applySelectedShape(designation);
    const key = chapitre+'|||'+designation;
    if(!runtime.comptageSessions.has(key)){
      runtime.comptageSessions.set(key, {
        chapitre, designation, points: [],
        coef: parseFloat($('#fCoef').value) || 1,
        lineWidth: parseFloat($('#fLineWidth').value) || 2.5,
        comment: ($('#fComment').value||'').trim()
      });
    }
    runtime.comptageSessions.get(key).points.push(pdfPt);
    runtime.comptageOrder.push(key);
    updateDrawStatus(); renderOverlay();
    return;
  }
});

$('#overlayCanvas').addEventListener('dblclick', (evt)=>{
  if(runtime.tool==='lineaire' || runtime.tool==='surface' || runtime.tool==='volume'){
    evt.preventDefault();
    finishCurrentMeasure();
  }
});

// Termine la mesure/le comptage en cours s'il y en a un (linéaire, surface, volume ou
// comptage) ; sinon, supprime la mesure (ou le pointage de comptage précis) à cet endroit —
// utilisable quel que soit l'outil actif, pas seulement en mode "Aucun". Partagé par le clic
// droit (souris) et l'appui long (tactile), les deux équivalents de ce geste "secondaire".
function handleContextAction(clientX, clientY){
  if((runtime.tool==='lineaire' || runtime.tool==='surface' || runtime.tool==='volume') && runtime.tempPoints.length){
    finishCurrentMeasure();
    return;
  }
  if(runtime.tool==='comptage' && runtime.comptageSessions.size){
    finishAllComptages();
    return;
  }
  if(runtime.tool==='calib') return; // étalonnage en cours : rien à supprimer ici
  const p0 = getActivePlan();
  if(!p0) return;
  const rect = $('#overlayCanvas').getBoundingClientRect();
  const c = { x: clientX-rect.left, y: clientY-rect.top };
  const hit = hitTestMeasureAt(c, p0.id, p0.currentPage);
  if(hit) openMeasureDeletePopover(hit, { clientX, clientY });
}
$('#overlayCanvas').addEventListener('contextmenu', (evt)=>{
  evt.preventDefault();
  handleContextAction(evt.clientX, evt.clientY);
});

$('#overlayCanvas').addEventListener('mousemove', (evt)=>{
  if(!getActivePlan()) return;
  const c = getCanvasPos(evt);
  if(runtime.tool==='lineaire' || runtime.tool==='surface' || runtime.tool==='volume'){
    const p = getActivePlan();
    const snapped = snapCanvasPoint(c, p.id, p.currentPage);
    runtime.snapActive = snapped !== c;
    runtime.mousePdf = canvasToPdf(snapped.x, snapped.y);
    renderOverlay();
  } else if(runtime.tool==='calib'){
    runtime.snapActive = false;
    runtime.mousePdf = canvasToPdf(c.x, c.y);
    renderOverlay();
  } else {
    runtime.mousePdf = canvasToPdf(c.x, c.y);
    // curseur "déplacer" au survol d'une annotation (mode "Aucun", hors glisser en cours) — indice
    // visuel qu'elle peut être attrapée, distinct du curseur "main" utilisé pour naviguer sur le plan.
    if(runtime.tool==='none' && !panState && !annotDragState){
      const p = getActivePlan();
      const hitA = p && hitTestAnnotationAt(c, p.id, p.currentPage);
      $('#overlayCanvas').style.cursor = hitA ? 'move' : 'grab';
    }
  }
});

// ---- annotations libres ----
let pendingAnnotPoint = null;
let editingAnnotId = null;
function openAnnotationModal(pdfPt, existing){
  pendingAnnotPoint = pdfPt;
  editingAnnotId = existing ? existing.id : null;
  $('#annotText').value = existing ? existing.text : '';
  $('#modalAnnotation').classList.add('show');
  setTimeout(()=>$('#annotText').focus(), 50);
}
$('#annotCancel').addEventListener('click', ()=>{
  $('#modalAnnotation').classList.remove('show');
  pendingAnnotPoint = null; editingAnnotId = null;
});
$('#annotOk').addEventListener('click', ()=>{
  const txt = ($('#annotText').value||'').trim();
  if(!txt){ toast('Entrez un texte.'); return; }
  pushUndoSnapshot(editingAnnotId ? 'Modification d’une annotation' : 'Ajout d’une annotation');
  const p = getActivePlan();
  if(editingAnnotId){
    const a = state.annotations.find(x=>x.id===editingAnnotId);
    if(a) a.text = txt;
  } else if(p){
    state.annotations.push({ id: uid(), planId: p.id, page: p.currentPage, point: pendingAnnotPoint, text: txt });
  }
  $('#modalAnnotation').classList.remove('show');
  pendingAnnotPoint = null; editingAnnotId = null;
  renderOverlay(); renderAnnotationsList();
});

$('#chkShowAnnotations').addEventListener('change', (e)=>{
  state.showAnnotations = e.target.checked;
  renderOverlay();
});

$('#chkCompactDetail').addEventListener('change', (e)=>{
  $('#detailTable').classList.toggle('compact-detail', e.target.checked);
});

$('#detailSortMode').addEventListener('change', ()=>{
  renderDetail();
});

$('#detailSearchInput').addEventListener('input', ()=>{ renderDetail(); });

$('#recapGroupMode').addEventListener('change', ()=>{ renderRecap(); });

$('#chkSnap').addEventListener('change', (e)=>{ runtime.snapEnabled = e.target.checked; });

// Curseur d'épaisseur de trait : valeur numérique et aperçu (barre) mis à jour en direct pendant
// le glisser, pour voir l'effet du réglage sans avoir à taper une valeur.
function updateLineWidthPreview(){
  const w = parseFloat($('#fLineWidth').value) || 2.5;
  $('#fLineWidthValue').textContent = w.toFixed(1).replace(/\.0$/, '');
  $('#fLineWidthPreview').style.borderTopWidth = w+'px';
}
$('#fLineWidth').addEventListener('input', updateLineWidthPreview);
updateLineWidthPreview();

function renderAnnotationsList(){
  const wrap = $('#annotBody'); if(!wrap) return;
  wrap.innerHTML = '';
  if(!state.annotations.length){
    wrap.innerHTML = '<div style="color:var(--muted); padding:8px 2px;">Aucune annotation pour le moment. Utilisez l\u2019outil ✎ Annotation pour en ajouter sur le plan.</div>';
    return;
  }
  state.annotations.forEach(a=>{
    const plan = state.plans.find(p=>p.id===a.planId);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex; justify-content:space-between; gap:8px; padding:6px 2px; border-bottom:1px solid #2a2a2a; font-size:12px;';
    row.innerHTML = '<div style="flex:1;"><span style="color:var(--muted); font-size:10px;">'+escapeHtml(plan?plan.name:'?')+' — p.'+a.page+'</span><br>'+escapeHtml(a.text)+'</div>'+
      '<div style="display:flex; gap:6px; align-items:flex-start;"><span class="mini-edit" data-id="'+a.id+'" title="Modifier">✎</span><span class="mini-del" data-id="'+a.id+'" title="Supprimer">✕</span></div>';
    wrap.appendChild(row);
  });
  $$('#annotBody .mini-edit').forEach(el=>{
    el.addEventListener('click', ()=>{
      const a = state.annotations.find(x=>x.id===el.dataset.id);
      if(a) openAnnotationModal(a.point, a);
    });
  });
  $$('#annotBody .mini-del').forEach(el=>{
    el.addEventListener('click', ()=>{
      pushUndoSnapshot('Suppression d’une annotation');
      state.annotations = state.annotations.filter(a=>a.id!==el.dataset.id);
      if(runtime.selectedAnnotationId===el.dataset.id) runtime.selectedAnnotationId = null;
      renderAnnotationsList(); renderOverlay();
    });
  });
}

// ---- calibration ----
function openCalibModal(){
  $('#calibDist').value = '';
  $('#modalCalib').classList.add('show');
  setTimeout(()=>$('#calibDist').focus(), 50);
}
$('#calibCancel').addEventListener('click', ()=>{
  $('#modalCalib').classList.remove('show');
  runtime.tempPoints = []; renderOverlay(); updateDrawStatus();
});
$('#calibOk').addEventListener('click', ()=>{
  const d = parseFloat($('#calibDist').value);
  if(!d || d<=0){ toast('Entrez une longueur réelle valide.'); return; }
  const [a,b] = runtime.tempPoints;
  const pxDist = distPdf(a,b);
  if(!pxDist || pxDist<0.01){
    toast('⚠ Les deux points d’étalonnage sont confondus — retracez un segment de longueur non nulle.');
    return;
  }
  const p = getActivePlan();
  p.calib[p.currentPage] = d / pxDist; // mètres par unité PDF(scale1)
  $('#modalCalib').classList.remove('show');
  runtime.tempPoints = [];
  updateCalibStatus(); renderOverlay(); updateDrawStatus();
  scheduleAutosave();
  toast('Plan étalonné : page '+p.currentPage+' → '+fmtNum(p.calib[p.currentPage],5)+' m/unité');
});

function updateCalibStatus(){
  const p = getActivePlan();
  const el = $('#calibStatus');
  if(!p){ el.className='calib-status warn'; el.textContent='Aucun plan actif.'; return; }
  const c = p.calib[p.currentPage];
  if(c){
    el.className = 'calib-status ok';
    el.textContent = '✓ Page '+p.currentPage+' étalonnée ('+fmtNum(c,5)+' m/unité)';
  }else{
    el.className = 'calib-status warn';
    el.textContent = '⚠ Page '+p.currentPage+' non étalonnée — les quantités seront en unités brutes.';
  }
}

// ---- validation d'une mesure ----
function finishCurrentMeasure(){
  if(runtime.tool==='comptage'){ finishAllComptages(); return; }
  const p = getActivePlan();
  if(!p) return;
  const tool = runtime.tool;
  const pts = runtime.tempPoints.slice();
  if(tool==='lineaire' && pts.length<2){ toast('Tracez au moins 2 points.'); return; }
  if(tool==='surface' && pts.length<3){ toast('Tracez au moins 3 sommets.'); return; }
  if(tool==='volume' && pts.length<3){ toast('Tracez au moins 3 sommets pour l\u2019emprise au sol.'); return; }

  const chapitre = ($('#fChapitre').value||'Sans chapitre').trim() || 'Sans chapitre';
  if(isChapterLocked(chapitre)){ toast('⚠ Chapitre « '+chapitre+' » verrouillé — déverrouillez-le pour y ajouter une mesure.'); return; }
  const designation = ($('#fDesignation').value||'').trim();
  const unite = ($('#fUnite').value||'').trim() || (tool==='lineaire'?'ml':tool==='surface'?'m²':'m³');
  const coef = parseFloat($('#fCoef').value) || 1;
  const comment = ($('#fComment').value||'').trim();
  const hauteur = tool==='volume' ? (runtime.currentVolumeHauteur || 1) : null;
  const lineWidth = parseFloat($('#fLineWidth').value) || 2.5;
  const lineStyle = runtime.selectedLineStyle || 'solid';

  if(!designation){ toast('Indiquez une désignation pour ce poste.'); return; }
  pushUndoSnapshot('Ajout mesure : '+designation);
  applySelectedColor(designation);
  state.designationCoefs[designation] = coef;
  if(tool==='volume' && p.niveau) state.niveauHauteurs[p.niveau] = hauteur;

  const calib = p.calib[p.currentPage] || null;
  let rawQty = 0;
  if(tool==='lineaire'){
    for(let i=1;i<pts.length;i++) rawQty += distPdf(pts[i-1], pts[i]);
  } else if(tool==='surface' || tool==='volume'){
    rawQty = Math.abs(shoelace(pts));
  }
  // conversion en unité réelle si calibré
  let qty = rawQty;
  if(calib && tool==='lineaire') qty = rawQty * calib;
  if(calib && tool==='surface') qty = rawQty * calib * calib;
  if(tool==='volume') qty = (calib ? rawQty * calib * calib : rawQty) * hauteur;

  state.measures.push({
    id: uid(), planId: p.id, planName: p.name, page: p.currentPage, type: tool,
    points: pts, rawQty, qty, calibrated: !!calib,
    unit: unite, chapitre, designation, coef, comment, hauteur, lineWidth, lineStyle
  });

  runtime.tempPoints = [];
  updateDrawStatus(); renderOverlay(); renderTables();
  toast('Mesure ajoutée : '+designation+' ('+fmtNum(qty*coef)+' '+unite+')');
}

function finishAllComptages(){
  const p = getActivePlan();
  if(!p) return;
  if(runtime.comptageSessions.size===0){ toast('Aucun pointage à valider.'); return; }
  pushUndoSnapshot('Validation comptage(s)');
  let count = 0;
  for(const session of runtime.comptageSessions.values()){
    if(!session.points.length) continue;
    state.designationCoefs[session.designation] = session.coef;
    state.measures.push({
      id: uid(), planId: p.id, planName: p.name, page: p.currentPage, type: 'comptage',
      points: session.points.slice(), rawQty: session.points.length, qty: session.points.length,
      calibrated: true, unit: 'u', chapitre: session.chapitre, designation: session.designation,
      coef: session.coef, comment: session.comment, lineWidth: session.lineWidth
    });
    count++;
  }
  runtime.comptageSessions.clear();
  runtime.comptageOrder = [];
  updateDrawStatus(); renderOverlay(); renderTables();
  toast(count+' comptage(s) validé(s).');
}

function shoelace(pts){
  let s = 0;
  for(let i=0;i<pts.length;i++){
    const a = pts[i], b = pts[(i+1)%pts.length];
    s += a.x*b.y - b.x*a.y;
  }
  return s/2;
}

// ============================================================
// RENDU DE L'OVERLAY (mesures + tracé en cours)
// ============================================================
function renderOverlay(){
  const canvas = $('#overlayCanvas');
  if(!canvas.width) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const p = getActivePlan();
  if(!p) return;

  // mesures déjà validées sur cette page (chapitres désactivés masqués)
  const pageMeasures = state.measures.filter(m=>m.planId===p.id && m.page===p.currentPage && isChapterEnabled(m.chapitre));
  pageMeasures.forEach(m=>{
    drawShape(ctx, m.points.map(pt=>pdfToCanvas(pt.x,pt.y)), m.type, colorForDesignation(m.designation), false, shapeForDesignation(m.designation), m.lineWidth, m.lineStyle);
  });

  // surbrillance de la mesure survolée dans le tableau détail (si elle est sur cette page)
  if(runtime.hoveredMeasureId){
    const hovered = pageMeasures.find(m=>m.id===runtime.hoveredMeasureId);
    if(hovered) drawHoverHighlight(ctx, hovered);
  }

  // comptages en cours (plusieurs postes simultanés, indépendants du zoom/pan)
  if(runtime.comptageSessions.size){
    for(const session of runtime.comptageSessions.values()){
      const pts = session.points.map(pt=>pdfToCanvas(pt.x,pt.y));
      drawShape(ctx, pts, 'comptage', colorForDesignation(session.designation), false, shapeForDesignation(session.designation), session.lineWidth);
    }
  }

  // tracé en cours
  if(runtime.tempPoints.length){
    const pts = runtime.tempPoints.map(pt=>pdfToCanvas(pt.x,pt.y));
    const previewPts = pts.slice();
    if(runtime.mousePdf && (runtime.tool==='lineaire' || runtime.tool==='surface' || runtime.tool==='volume' || runtime.tool==='calib')){
      previewPts.push(pdfToCanvas(runtime.mousePdf.x, runtime.mousePdf.y));
    }
    const col = runtime.tool==='calib' ? '#f0a03c' : colorForDesignation($('#fDesignation').value);
    const lw = parseFloat($('#fLineWidth').value) || 2.5;
    drawShape(ctx, previewPts, runtime.tool==='calib'?'lineaire':runtime.tool, col, true, shapeForDesignation($('#fDesignation').value), lw, runtime.selectedLineStyle);
  }

  // repère visuel : le point sous le curseur est actuellement accroché à une extrémité existante
  if(runtime.snapActive && runtime.mousePdf && ['lineaire','surface','volume'].includes(runtime.tool)){
    const sc = pdfToCanvas(runtime.mousePdf.x, runtime.mousePdf.y);
    ctx.save();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(sc.x, sc.y, 9, 0, Math.PI*2); ctx.stroke();
    ctx.restore();
  }

  // étiquettes de mesures + annotations libres (masquables via la case à cocher)
  if(state.showAnnotations){
    state.measures.filter(m=>m.planId===p.id && m.page===p.currentPage && isChapterEnabled(m.chapitre)).forEach(m=>{
      drawMeasureLabel(ctx, m);
    });
    // surbrillance de l'annotation sélectionnée/en cours de déplacement, sous son marqueur
    if(runtime.selectedAnnotationId){
      const selAnn = state.annotations.find(a=>a.id===runtime.selectedAnnotationId && a.planId===p.id && a.page===p.currentPage);
      if(selAnn) drawAnnotationHighlight(ctx, selAnn);
    }
    state.annotations.filter(a=>a.planId===p.id && a.page===p.currentPage).forEach(a=>drawAnnotationMarker(ctx, a));
  }
}

function measureLabelLines(m){
  const lines = [m.designation];
  if(m.type==='lineaire'){
    lines.push(fmtNum(m.qty*m.coef)+' '+m.unit);
  } else if(m.type==='surface'){
    lines.push('Surface '+fmtNum(m.qty*m.coef)+' '+m.unit);
    const plan = state.plans.find(pp=>pp.id===m.planId);
    const calib = plan ? plan.calib[m.page] : null;
    if(calib && m.points.length>1){
      let peri = 0;
      for(let i=0;i<m.points.length;i++){
        const a = m.points[i], b = m.points[(i+1)%m.points.length];
        peri += distPdf(a,b);
      }
      lines.push('Périmètre '+fmtNum(peri*calib)+' m');
    }
  } else if(m.type==='volume'){
    lines.push('Volume '+fmtNum(m.qty*m.coef)+' '+m.unit+(m.hauteur?' (h='+fmtNum(m.hauteur)+'m)':''));
  } else if(m.type==='comptage'){
    lines.push(fmtNum(m.qty*m.coef)+' '+m.unit);
  }
  return lines;
}

function drawMeasureLabel(ctx, m){
  if(!m.points.length) return;
  const canvasPts = m.points.map(pt=>pdfToCanvas(pt.x, pt.y));
  let cx=0, cy=0;
  canvasPts.forEach(pt=>{ cx+=pt.x; cy+=pt.y; });
  cx/=canvasPts.length; cy/=canvasPts.length;
  drawLabelBox(ctx, cx, cy, measureLabelLines(m), colorForDesignation(m.designation));
}

function drawAnnotationMarker(ctx, ann){
  const c = pdfToCanvas(ann.point.x, ann.point.y);
  ctx.beginPath(); ctx.arc(c.x, c.y, 4.5, 0, Math.PI*2);
  ctx.fillStyle = '#ffd54f'; ctx.fill();
  ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.stroke();
  const lines = ann.text.split('\n').slice(0,5);
  drawLabelBox(ctx, c.x, c.y-20, lines, '#ffd54f');
}

function drawLabelBox(ctx, x, y, lines, accentColor){
  ctx.font = '11px -apple-system, Segoe UI, Roboto, sans-serif';
  ctx.setLineDash([]);
  const paddingX = 6, paddingY = 4, lineH = 14;
  let maxW = 0;
  lines.forEach(l=>{ maxW = Math.max(maxW, ctx.measureText(l).width); });
  const w = maxW + paddingX*2;
  const h = lines.length*lineH + paddingY*2;
  const bx = x - w/2, by = y - h/2;
  ctx.fillStyle = 'rgba(18,18,18,0.85)';
  ctx.strokeStyle = accentColor; ctx.lineWidth = 1.3;
  ctx.beginPath();
  if(ctx.roundRect){ ctx.roundRect(bx, by, w, h, 4); } else { ctx.rect(bx, by, w, h); }
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f0f0f0'; ctx.textBaseline = 'middle';
  lines.forEach((l,i)=>{ ctx.fillText(l, bx+paddingX, by+paddingY+lineH*i+lineH/2); });
}

function colorFor(type){
  return type==='lineaire' ? '#4fc3f7' : type==='surface' ? '#66bb6a' : type==='volume' ? '#ba68c8' : '#ef5350';
}

// Palette étendue (24 teintes, vive + soutenue pour chacune des 12 couleurs de base) au choix
// pour les comptages et mesures (sélection manuelle dans le panneau "Poste en cours", ou depuis
// la pastille dans le détail/récapitulatif) — complétée par un sélecteur chromatique libre
// (roue de couleurs du système, via <input type="color">) pour choisir n'importe quelle teinte.
const COLOR_PALETTE = [
  '#e64c4c','#ad1f1f', '#e6994c','#ad661f', '#e6e64c','#adad1f', '#99e64c','#66ad1f',
  '#4ce64c','#1fad1f', '#4ce699','#1fad66', '#4ce6e6','#1fadad', '#4c99e6','#1f66ad',
  '#4c4ce6','#1f1fad', '#994ce6','#661fad', '#e64ce6','#ad1fad', '#e64c99','#ad1f66'
];
function colorForDesignation(designation){
  const key = (designation||'').trim();
  if(!key) return '#8f8f8f';
  if(!state.designationColors[key]){
    const idx = Object.keys(state.designationColors).length % COLOR_PALETTE.length;
    state.designationColors[key] = COLOR_PALETTE[idx];
  }
  return state.designationColors[key];
}
function applySelectedColor(designation){
  const key = (designation||'').trim();
  if(!key || !runtime.selectedColor) return;
  state.designationColors[key] = runtime.selectedColor;
}

// Formes de marqueur pour le comptage (10 au choix), même logique que les couleurs :
// attribution automatique et stable par désignation, sélection manuelle prioritaire.
const SHAPE_PALETTE = ['circle','square','triangle','diamond','cross','plus','star','pentagon','hexagon','ring'];
const SHAPE_ICON = {circle:'●', square:'■', triangle:'▲', diamond:'◆', cross:'✕', plus:'✚', star:'★', pentagon:'⬠', hexagon:'⬡', ring:'◯'};
const SHAPE_LABEL = {circle:'Cercle', square:'Carré', triangle:'Triangle', diamond:'Losange', cross:'Croix (X)', plus:'Plus (+)', star:'Étoile', pentagon:'Pentagone', hexagon:'Hexagone', ring:'Anneau'};
// Pentagone/hexagone : dessinés en CSS (clip-path) plutôt qu'avec un caractère Unicode, dont le
// glyphe est absent de trop de polices système pour un affichage fiable sur n'importe quel poste.
function shapeIconHtml(s){
  if(s==='pentagon' || s==='hexagon') return '<i class="shape-icon shape-icon-'+s+'"></i>';
  return SHAPE_ICON[s];
}
function shapeForDesignation(designation){
  const key = (designation||'').trim();
  if(!key) return 'circle';
  if(!state.designationShapes[key]){
    const idx = Object.keys(state.designationShapes).length % SHAPE_PALETTE.length;
    state.designationShapes[key] = SHAPE_PALETTE[idx];
  }
  return state.designationShapes[key];
}
function applySelectedShape(designation){
  const key = (designation||'').trim();
  if(!key || !runtime.selectedShape) return;
  state.designationShapes[key] = runtime.selectedShape;
}

// Pastille "Autre couleur…" : un cercle en dégradé arc-en-ciel qui ouvre le sélecteur
// chromatique natif du système (roue/curseurs de teinte, saturation, luminosité) au clic,
// pour choisir absolument n'importe quelle couleur au-delà des 24 teintes proposées.
function customColorSwatchHtml(currentColor){
  return '<label class="swatch swatch-custom" title="Autre couleur (roue chromatique)…">'+
    '<input type="color" value="'+(currentColor||'#4fc3f7')+'">'+
    '</label>';
}

function renderColorPicker(){
  const wrap = $('#colorPicker'); if(!wrap) return;
  wrap.innerHTML = COLOR_PALETTE.map(c=>'<span class="swatch" data-color="'+c+'" style="background:'+c+';"></span>').join('')
    + customColorSwatchHtml(runtime.selectedColor);
  $$('#colorPicker .swatch[data-color]').forEach(sw=>{
    sw.addEventListener('click', ()=>{
      // reclic sur la même couleur = revenir à l'automatique
      runtime.selectedColor = (runtime.selectedColor === sw.dataset.color) ? null : sw.dataset.color;
      $$('#colorPicker .swatch').forEach(s=>s.classList.toggle('active', s.dataset.color===runtime.selectedColor));
    });
  });
  const customInput = $('#colorPicker .swatch-custom input');
  customInput.addEventListener('input', ()=>{
    runtime.selectedColor = customInput.value;
    $$('#colorPicker .swatch[data-color]').forEach(s=>s.classList.remove('active'));
    $('#colorPicker .swatch-custom').classList.add('active');
  });
}

function openColorPopover(anchorEl, designation){
  const pop = $('#colorPopover');
  const key = (designation||'').trim();
  pop.innerHTML = COLOR_PALETTE.map(c=>'<span class="swatch" data-color="'+c+'" style="background:'+c+';"></span>').join('')
    + customColorSwatchHtml(colorForDesignation(key));
  const rect = anchorEl.getBoundingClientRect();
  pop.style.left = Math.min(rect.left, window.innerWidth-140)+'px';
  pop.style.top = (rect.bottom+4)+'px';
  pop.style.display = 'flex';
  $$('#colorPopover .swatch[data-color]').forEach(sw=>{
    sw.addEventListener('click', (e)=>{
      e.stopPropagation();
      pushUndoSnapshot('Changement de couleur : '+key);
      state.designationColors[key] = sw.dataset.color;
      pop.style.display = 'none';
      renderTables(); renderOverlay();
    });
  });
  $('#colorPopover .swatch-custom input').addEventListener('change', (e)=>{
    e.stopPropagation();
    pushUndoSnapshot('Changement de couleur : '+key);
    state.designationColors[key] = e.target.value;
    pop.style.display = 'none';
    renderTables(); renderOverlay();
  });
  $('#colorPopover .swatch-custom').addEventListener('click', (e)=>e.stopPropagation());
}
document.addEventListener('click', (e)=>{
  if(!e.target.closest('#colorPopover') && !e.target.classList.contains('color-dot') && !e.target.classList.contains('shape-dot')){
    $('#colorPopover').style.display = 'none';
  }
});

function renderShapePicker(){
  const wrap = $('#shapePicker'); if(!wrap) return;
  wrap.innerHTML = SHAPE_PALETTE.map(s=>'<span class="swatch shape-swatch" data-shape="'+s+'" title="'+SHAPE_LABEL[s]+'">'+shapeIconHtml(s)+'</span>').join('');
  $$('#shapePicker .shape-swatch').forEach(sw=>{
    sw.addEventListener('click', ()=>{
      if(runtime.selectedShape === sw.dataset.shape){
        runtime.selectedShape = null; // reclic sur la même forme = revenir à l'automatique
      } else {
        runtime.selectedShape = sw.dataset.shape;
      }
      $$('#shapePicker .shape-swatch').forEach(s=>s.classList.toggle('active', s.dataset.shape===runtime.selectedShape));
    });
  });
}

// Boutons pleine largeur avec aperçu + libellé texte (au lieu d'un simple trait sans légende,
// où tirets/pointillé étaient difficiles à distinguer d'un coup d'œil à cette taille). L'aperçu
// pointillé est fait en dégradé répété (points nets) plutôt qu'en border-style, peu fiable selon
// les navigateurs à faible épaisseur.
const LINE_STYLES = ['solid','dashed','dotted'];
const LINE_STYLE_LABEL = {solid:'Plein', dashed:'Tirets', dotted:'Pointillé'};
function renderLineStylePicker(){
  const wrap = $('#lineStylePicker'); if(!wrap) return;
  wrap.innerHTML = LINE_STYLES.map(s=>
    '<button type="button" class="line-style-btn'+(s===runtime.selectedLineStyle?' active':'')+'" data-style="'+s+'">'+
      '<span class="line-style-preview line-style-preview-'+s+'"></span>'+
      '<span class="line-style-btn-label">'+LINE_STYLE_LABEL[s]+'</span>'+
    '</button>'
  ).join('');
  $$('#lineStylePicker .line-style-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      runtime.selectedLineStyle = btn.dataset.style;
      $$('#lineStylePicker .line-style-btn').forEach(b=>b.classList.toggle('active', b.dataset.style===runtime.selectedLineStyle));
      renderOverlay();
    });
  });
}

function openShapePopover(anchorEl, designation){
  const pop = $('#colorPopover'); // popover réutilisé pour les formes
  pop.innerHTML = SHAPE_PALETTE.map(s=>'<span class="swatch shape-swatch" data-shape="'+s+'" title="'+SHAPE_LABEL[s]+'">'+shapeIconHtml(s)+'</span>').join('');
  const rect = anchorEl.getBoundingClientRect();
  pop.style.left = Math.min(rect.left, window.innerWidth-140)+'px';
  pop.style.top = (rect.bottom+4)+'px';
  pop.style.display = 'flex';
  $$('#colorPopover .shape-swatch').forEach(sw=>{
    sw.addEventListener('click', (e)=>{
      e.stopPropagation();
      pushUndoSnapshot('Changement de forme : '+(designation||'').trim());
      state.designationShapes[(designation||'').trim()] = sw.dataset.shape;
      pop.style.display = 'none';
      renderTables(); renderOverlay();
    });
  });
}

// Style de trait (plein/tirets/pointillé) pour linéaire/surface/volume — les pointillés utilisent
// un tout petit tiret avec bouts arrondis (astuce canvas classique) pour un rendu de vrais points
// plutôt que des tirets courts, l'espacement s'ajustant à l'épaisseur du trait.
function applyLineStyleDash(ctx, style, lineWidth){
  if(style==='dashed'){ ctx.setLineDash([lineWidth*3, lineWidth*2]); ctx.lineCap = 'butt'; }
  else if(style==='dotted'){ ctx.setLineDash([0.001, lineWidth*2.2]); ctx.lineCap = 'round'; }
  else { ctx.setLineDash([]); ctx.lineCap = 'butt'; }
}

function drawShape(ctx, pts, type, color, isPreview, shape, lineWidth, lineStyle){
  if(!pts.length) return;
  const w = lineWidth || (isPreview?2:2.5);
  ctx.strokeStyle = color; ctx.fillStyle = color+'33'; ctx.lineWidth = w;
  if(isPreview){ ctx.setLineDash([6,4]); ctx.lineCap = 'butt'; }
  else { applyLineStyleDash(ctx, lineStyle, w); }

  if(type==='comptage'){
    pts.forEach(pt=>drawMarker(ctx, pt, shape||'circle', color));
    return;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x, pts[i].y);
  if((type==='surface' || type==='volume') && !isPreview){ ctx.closePath(); ctx.fill(); }
  else if((type==='surface' || type==='volume') && isPreview && pts.length>2){ ctx.closePath(); }
  ctx.stroke();
  pts.forEach((pt,i)=>{
    ctx.beginPath(); ctx.arc(pt.x, pt.y, 3.5, 0, Math.PI*2); ctx.fillStyle=color; ctx.fill();
  });
  ctx.setLineDash([]); ctx.lineCap = 'butt';
}

// Halo à deux tons (contour sombre + trait clair vif) par-dessus un élément, pour le repérer
// d'un coup d'œil quelle que soit la couleur du plan en dessous. Un halo d'une seule teinte
// claire (l'ancien halo blanc uni) se fondait dans les plans à fond blanc, quasi invisible.
function drawTwoToneHalo(ctx, buildPath, width){
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.lineWidth = width + 4;
  buildPath(); ctx.stroke();
  ctx.strokeStyle = '#ff2fa0';
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = width;
  buildPath(); ctx.stroke();
  ctx.restore();
}

// Surbrillance d'une mesure, pour la repérer d'un coup d'œil quand sa ligne est survolée dans
// le tableau détail.
function drawHoverHighlight(ctx, m){
  const pts = m.points.map(pt=>pdfToCanvas(pt.x, pt.y));
  if(!pts.length) return;
  if(m.type==='comptage'){
    pts.forEach(pt=>{
      drawTwoToneHalo(ctx, ()=>{ ctx.beginPath(); ctx.arc(pt.x, pt.y, 13, 0, Math.PI*2); }, 3);
    });
  } else {
    drawTwoToneHalo(ctx, ()=>{
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x, pts[i].y);
      if(m.type==='surface' || m.type==='volume') ctx.closePath();
    }, (m.lineWidth||2.5) + 5);
  }
}

// Surbrillance d'une annotation sélectionnée ou en cours de déplacement sur le plan.
function drawAnnotationHighlight(ctx, ann){
  const c = pdfToCanvas(ann.point.x, ann.point.y);
  drawTwoToneHalo(ctx, ()=>{ ctx.beginPath(); ctx.arc(c.x, c.y, 10, 0, Math.PI*2); }, 2.5);
}

// Sommets d'un polygone régulier à N côtés (pointe vers le haut), centré sur (cx,cy).
function regularPolygonPoints(cx, cy, r, sides){
  const pts = [];
  for(let i=0;i<sides;i++){
    const angle = -Math.PI/2 + i*2*Math.PI/sides;
    pts.push({ x: cx + r*Math.cos(angle), y: cy + r*Math.sin(angle) });
  }
  return pts;
}
// Sommets d'une étoile à N branches (alterne rayon extérieur/intérieur).
function starPoints(cx, cy, rOuter, rInner, spikes){
  const pts = [];
  let angle = -Math.PI/2;
  const step = Math.PI/spikes;
  for(let i=0;i<spikes;i++){
    pts.push({ x: cx + rOuter*Math.cos(angle), y: cy + rOuter*Math.sin(angle) });
    angle += step;
    pts.push({ x: cx + rInner*Math.cos(angle), y: cy + rInner*Math.sin(angle) });
    angle += step;
  }
  return pts;
}
function pathThroughPoints(ctx, pts){
  ctx.moveTo(pts[0].x, pts[0].y);
  for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function drawMarker(ctx, pt, shape, color){
  const r = 7;
  ctx.setLineDash([]);
  if(shape==='cross'){
    ctx.strokeStyle = color; ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(pt.x-r, pt.y-r); ctx.lineTo(pt.x+r, pt.y+r);
    ctx.moveTo(pt.x+r, pt.y-r); ctx.lineTo(pt.x-r, pt.y+r);
    ctx.stroke();
    return;
  }
  if(shape==='plus'){
    ctx.strokeStyle = color; ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(pt.x-r, pt.y); ctx.lineTo(pt.x+r, pt.y);
    ctx.moveTo(pt.x, pt.y-r); ctx.lineTo(pt.x, pt.y+r);
    ctx.stroke();
    return;
  }
  if(shape==='ring'){
    ctx.strokeStyle = color; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, r, 0, Math.PI*2); ctx.stroke();
    return;
  }
  ctx.beginPath();
  if(shape==='square'){
    ctx.rect(pt.x-r, pt.y-r, r*2, r*2);
  } else if(shape==='triangle'){
    ctx.moveTo(pt.x, pt.y-r); ctx.lineTo(pt.x+r, pt.y+r*0.8); ctx.lineTo(pt.x-r, pt.y+r*0.8); ctx.closePath();
  } else if(shape==='diamond'){
    ctx.moveTo(pt.x, pt.y-r); ctx.lineTo(pt.x+r, pt.y); ctx.lineTo(pt.x, pt.y+r); ctx.lineTo(pt.x-r, pt.y); ctx.closePath();
  } else if(shape==='pentagon'){
    pathThroughPoints(ctx, regularPolygonPoints(pt.x, pt.y, r*1.05, 5));
  } else if(shape==='hexagon'){
    pathThroughPoints(ctx, regularPolygonPoints(pt.x, pt.y, r, 6));
  } else if(shape==='star'){
    pathThroughPoints(ctx, starPoints(pt.x, pt.y, r*1.15, r*0.48, 5));
  } else {
    ctx.arc(pt.x, pt.y, r, 0, Math.PI*2); // circle par défaut
  }
  ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5;
  ctx.stroke();
}

// ============================================================
// TABLEAUX (détail + récapitulatif)
// ============================================================
$$('.tabs button').forEach(b=>{
  b.addEventListener('click', ()=>{
    $$('.tabs button').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');
    $('#tabDetail').style.display = b.dataset.tab==='detail' ? 'block':'none';
    $('#tabRecap').style.display = b.dataset.tab==='recap' ? 'block':'none';
    $('#tabAnnot').style.display = b.dataset.tab==='annot' ? 'block':'none';
  });
});

function renderTables(){
  renderDetail();
  renderRecap();
  renderAnnotationsList();
  renderDesignationSelect();
  renderChapitreSelect();
  renderFavoritesRow();
  renderPresetsRow();
  scheduleAutosave();
}

function buildMeasureRowHtml(m, seq){
  const badge = m.type==='lineaire' ? '<span class="badge lin">LIN</span>' : m.type==='surface' ? '<span class="badge surf">SURF</span>' : m.type==='volume' ? '<span class="badge vol">VOL</span>' : '<span class="badge cnt">CPT</span>';
  const effQty = m.qty*m.coef;
  const locked = isChapterLocked(m.chapitre);
  const dot = '<span class="color-dot" data-designation="'+escapeAttr(m.designation)+'" style="background:'+colorForDesignation(m.designation)+';"></span>';
  const shapeDot = m.type==='comptage' ? '<span class="shape-dot" data-designation="'+escapeAttr(m.designation)+'" title="Modifier la forme ('+SHAPE_LABEL[shapeForDesignation(m.designation)]+')" style="cursor:pointer;margin-right:3px;">'+shapeIconHtml(shapeForDesignation(m.designation))+'</span>' : '';
  const lockMark = locked ? '<span title="Chapitre verrouillé — protégé contre modification/suppression" style="margin-right:3px;">🔒</span>' : '';
  const editIcon = locked ? '' : ' <span class="mini-edit" data-id="'+m.id+'" title="Modifier la désignation">✎</span>';
  const favActive = isFavoriteDesignation(m.designation);
  const starIcon = ' <span class="mini-star" data-designation="'+escapeAttr(m.designation)+'" title="'+(favActive?'Retirer des favoris':'Ajouter aux favoris')+'" style="cursor:pointer;font-size:11px;color:'+(favActive?'var(--accent)':'var(--muted)')+';">'+(favActive?'★':'☆')+'</span>'+
    ' <span class="mini-fit" data-designation="'+escapeAttr(m.designation)+'" title="Cadrer la vue sur toutes les mesures de cette désignation" style="cursor:pointer;font-size:11px;color:var(--muted);">🎯</span>';
  const commentLine = locked
    ? (m.comment ? '<br><span style="color:var(--muted);font-size:10px;">'+escapeHtml(m.comment)+'</span>' : '')
    : (m.comment
      ? '<br><span class="comment-text" data-id="'+m.id+'" style="color:var(--muted);font-size:10px;">'+escapeHtml(m.comment)+'</span> <span class="mini-edit-comment" data-id="'+m.id+'" title="Modifier le commentaire" style="cursor:pointer;font-size:10px;">✎</span>'
      : '<br><span class="mini-edit-comment" data-id="'+m.id+'" title="Ajouter un commentaire" style="cursor:pointer;color:var(--muted);font-size:10px;">+ commentaire</span>');
  const seqLabel = seq ? '<span style="color:var(--muted);font-size:9.5px;margin-right:4px;" title="Ordre de saisie">#'+seq+'</span>' : '';
  const chapLabel = seq ? '<br><span style="color:var(--muted);font-size:9.5px;">'+escapeHtml(m.chapitre)+'</span>' : '';
  // Hauteur (outil Volume uniquement) : plus de champ permanent dans le panneau (demandée par
  // modale à la sélection de l'outil) — reste modifiable ici après coup, avec recalcul de la
  // quantité (qté = surface × hauteur).
  const hauteurLine = m.type!=='volume' ? '' : (locked
    ? '<br><span style="color:var(--muted);font-size:9.5px;">h='+fmtNum(m.hauteur||0,2)+'m</span>'
    : '<br><span class="mini-hauteur" data-id="'+m.id+'" title="Modifier la hauteur" style="cursor:pointer;color:var(--muted);font-size:9.5px;">h='+fmtNum(m.hauteur||0,2)+'m ✎</span>');
  return '<td>'+(locked?'':'<input type="checkbox" class="row-select" data-id="'+m.id+'">')+'</td>'+
    '<td>'+seqLabel+badge+'</td>'+
    '<td>'+dot+shapeDot+lockMark+'<span class="desig-text" data-id="'+m.id+'">'+escapeHtml(m.designation)+'</span>'+editIcon+starIcon+
    commentLine+
    (!m.calibrated ? '<br><span style="color:var(--accent);font-size:10px;">⚠ non étalonné</span>' : '')+
    chapLabel+'</td>'+
    '<td class="qty">'+fmtNum(effQty)+hauteurLine+'</td>'+
    '<td>'+escapeHtml(m.unit)+'</td>'+
    '<td>'+(locked ? '' : '<span class="mini-del" data-id="'+m.id+'">✕</span>')+'</td>';
}

// Survoler une ligne du tableau détail surligne la mesure correspondante sur le plan (si elle
// est bien sur la page actuellement affichée). mouseenter/mouseleave ne bouillonnent pas, donc
// restent attachés par ligne ; le clic (bascule plan/page + centrage), lui, est délégué sur
// #detailBody (voir plus bas) plutôt que réattaché à chaque ligne à chaque rendu.
function attachRowHoverHighlight(tr, m){
  tr.addEventListener('mouseenter', ()=>{ runtime.hoveredMeasureId = m.id; renderOverlay(); });
  tr.addEventListener('mouseleave', ()=>{
    if(runtime.hoveredMeasureId===m.id){ runtime.hoveredMeasureId = null; renderOverlay(); }
  });
  tr.style.cursor = 'pointer';
}

// Bascule sur le plan/page de la mesure si nécessaire, puis centre la vue du plan dessus.
async function goToMeasure(m){
  if(state.activePlanId !== m.planId){
    if(!state.plans.some(p=>p.id===m.planId)){ toast('Le plan de cette mesure n’est pas chargé.'); return; }
    state.activePlanId = m.planId;
    renderPlanList();
  }
  const plan = getActivePlan();
  if(!plan) return;
  if(plan.currentPage !== m.page) plan.currentPage = m.page;
  await renderActivePage();
  applyActivePlanContext();
  centerViewOnMeasure(m);
  runtime.hoveredMeasureId = m.id;
  renderOverlay();
}

// Centre la zone de défilement du plan sur le centroïde des points de la mesure.
function centerViewOnMeasure(m){
  if(!m.points.length) return;
  let cx=0, cy=0;
  m.points.forEach(pt=>{ cx+=pt.x; cy+=pt.y; });
  cx/=m.points.length; cy/=m.points.length;
  const c = pdfToCanvas(cx, cy);
  const area = $('#canvasArea');
  area.scrollLeft = Math.max(0, c.x - area.clientWidth/2);
  area.scrollTop = Math.max(0, c.y - area.clientHeight/2);
}

// Cadre la vue sur un ensemble de mesures (toutes celles d'un chapitre, ou toutes celles d'une
// désignation) : bascule sur le plan/page de la première d'entre elles si besoin, dézoome si
// nécessaire pour que l'ensemble tienne dans la zone visible (jamais de zoom avant automatique,
// pour ne pas surprendre), puis centre la vue sur leur boîte englobante.
async function fitViewToMeasures(measures, label){
  if(!measures.length){ toast('Aucune mesure trouvée pour « '+label+' ».'); return; }
  const target = measures[0];
  if(state.activePlanId !== target.planId){
    if(!state.plans.some(p=>p.id===target.planId)){ toast('Le plan concerné n’est pas chargé.'); return; }
    state.activePlanId = target.planId;
    renderPlanList();
  }
  const plan = getActivePlan(); if(!plan) return;
  if(plan.currentPage !== target.page) plan.currentPage = target.page;
  await renderActivePage();
  applyActivePlanContext();

  const group = measures.filter(m=>m.planId===plan.id && m.page===plan.currentPage);
  if(!group.length) return;

  let minX=Infinity, minY=Infinity, maxX=-Infinity, maxY=-Infinity;
  group.forEach(m=>m.points.forEach(pt=>{
    minX=Math.min(minX,pt.x); minY=Math.min(minY,pt.y);
    maxX=Math.max(maxX,pt.x); maxY=Math.max(maxY,pt.y);
  }));
  const bboxW = maxX-minX, bboxH = maxY-minY;
  const area = $('#canvasArea');
  const marginPx = 60;
  const availW = Math.max(100, area.clientWidth - marginPx*2);
  const availH = Math.max(100, area.clientHeight - marginPx*2);

  if(bboxW>0 && bboxH>0){
    const neededScale = Math.min(availW/bboxW, availH/bboxH);
    if(neededScale < runtime.renderScale){
      runtime.renderScale = Math.max(0.3, neededScale);
      $('#zoomLabel').textContent = Math.round(runtime.renderScale/1.3*100)+'%';
      await renderActivePage();
    }
  }

  const centerCanvas = pdfToCanvas((minX+maxX)/2, (minY+maxY)/2);
  area.scrollLeft = Math.max(0, centerCanvas.x - area.clientWidth/2);
  area.scrollTop = Math.max(0, centerCanvas.y - area.clientHeight/2);
  toast('Vue cadrée sur « '+label+' » ('+group.length+' mesure(s)).');
}

// Filtre texte du tableau détail : insensible aux accents et à la casse, sur désignation,
// chapitre et commentaire.
function normalizeSearch(s){
  return (s||'').toString().normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();
}
function measureMatchesSearch(m, term){
  if(!term) return true;
  return normalizeSearch(m.designation+' '+m.chapitre+' '+(m.comment||'')).includes(term);
}

// Construit toutes les lignes dans un DocumentFragment hors-DOM puis les insère en un seul
// bloc (au lieu d'un appendChild par ligne) : évite un reflow par ligne, sensible sur les
// projets à plusieurs centaines de mesures.
function renderDetail(){
  const tbody = $('#detailBody');
  const frag = document.createDocumentFragment();
  const mode = $('#detailSortMode') ? $('#detailSortMode').value : 'chapitre';
  const searchInput = $('#detailSearchInput');
  const searchTerm = normalizeSearch(searchInput ? searchInput.value : '');
  let hiddenCount = 0;
  const hiddenChaptersSet = new Set();
  let anyVisible = false;

  if(mode==='ordre'){
    state.measures.forEach((m,idx)=>{
      if(!measureMatchesSearch(m, searchTerm)) return;
      if(!isChapterEnabled(m.chapitre)){ hiddenCount++; hiddenChaptersSet.add(m.chapitre); return; }
      anyVisible = true;
      const tr = document.createElement('tr');
      tr.dataset.measureId = m.id;
      tr.innerHTML = buildMeasureRowHtml(m, idx+1);
      attachRowHoverHighlight(tr, m);
      frag.appendChild(tr);
    });
  } else {
    const byChap = {};
    state.measures.forEach(m=>{
      if(!measureMatchesSearch(m, searchTerm)) return;
      if(!isChapterEnabled(m.chapitre)){ hiddenCount++; hiddenChaptersSet.add(m.chapitre); return; }
      (byChap[m.chapitre] = byChap[m.chapitre]||[]).push(m);
    });
    Object.keys(byChap).forEach(chap=>{
      anyVisible = true;
      const trh = document.createElement('tr'); trh.className='chap-hdr';
      const chapLocked = isChapterLocked(chap);
      trh.innerHTML = '<td>'+(chapLocked?'':'<input type="checkbox" class="chap-select-all" data-chap="'+escapeAttr(chap)+'" title="Sélectionner toutes les mesures de ce chapitre">')+'</td>'+
        '<td colspan="5">'+
        '<span class="chap-toggle2" data-chap="'+escapeAttr(chap)+'" title="'+(isChapterEnabled(chap)?'Désactiver':'Réactiver')+' ce chapitre (masquer ses mesures)" style="cursor:pointer;margin-right:4px;">●</span>'+
        '<span class="chap-lock-toggle" data-chap="'+escapeAttr(chap)+'" title="'+(chapLocked?'Déverrouiller':'Verrouiller')+' ce chapitre (protège ses mesures contre modification/suppression)" style="cursor:pointer;margin-right:4px;">'+(chapLocked?'🔒':'🔓')+'</span>'+
        '<span class="chap-fit" data-chap="'+escapeAttr(chap)+'" title="Cadrer la vue sur toutes les mesures de ce chapitre" style="cursor:pointer;margin-right:4px;">🎯</span>'+
        '<span class="chap-text" data-chap="'+escapeAttr(chap)+'">'+escapeHtml(chap)+'</span> '+
        (chapLocked ? '' : '<span class="mini-edit-chap" data-chap="'+escapeAttr(chap)+'" title="Modifier le nom du chapitre" style="cursor:pointer;font-size:10px;">✎</span>')+
        '</td>';
      frag.appendChild(trh);
      byChap[chap].forEach(m=>{
        const tr = document.createElement('tr');
        tr.dataset.measureId = m.id;
        tr.innerHTML = buildMeasureRowHtml(m, null);
        attachRowHoverHighlight(tr, m);
        frag.appendChild(tr);
      });
    });
  }
  if(!state.measures.length){
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="6" style="color:var(--muted); padding:14px 4px;">Aucune mesure pour le moment. Sélectionnez un outil et cliquez sur le plan.</td>';
    frag.appendChild(tr);
  } else if(!anyVisible && searchTerm){
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="6" style="color:var(--muted); padding:14px 4px;">Aucun résultat pour « '+escapeHtml(searchInput.value.trim())+' ».</td>';
    frag.appendChild(tr);
  } else if(!anyVisible){
    const tr = document.createElement('tr');
    tr.innerHTML = '<td colspan="6" style="color:var(--accent); padding:14px 4px;">Toutes les mesures sont masquées (chapitres désactivés ci-dessous).</td>';
    frag.appendChild(tr);
  }
  if(hiddenChaptersSet.size){
    const trNote = document.createElement('tr');
    const chapList = [...hiddenChaptersSet].map(c=>
      '<span class="chap-toggle2" data-chap="'+escapeAttr(c)+'" title="Réactiver ce chapitre" style="cursor:pointer; margin-right:3px;">○</span>'+escapeHtml(c)
    ).join('<br>');
    trNote.innerHTML = '<td colspan="6" style="color:var(--muted); font-size:10.5px; padding:6px 4px; border-top:1px dashed #3a3a3a;">'+hiddenCount+' mesure(s) masquée(s) — chapitre(s) désactivé(s), cliquez ○ pour réactiver :<br>'+chapList+'</td>';
    frag.appendChild(trNote);
  }
  tbody.textContent = '';
  tbody.appendChild(frag);
  $$('#detailBody .row-select').forEach(el=>{ el.checked = selectedMeasureIds.has(el.dataset.id); });
  highlightCurrentRow();
  updateBulkActionBar();
}

// Toutes les interactions du tableau détail (icônes, cases à cocher, clic sur une ligne) passent
// par une délégation d'événements unique sur #detailBody, posée une seule fois au chargement,
// plutôt que par ~12 recherches + rattachements d'écouteurs à chaque rendu (renderDetail
// reconstruit les lignes à chaque modification — coûteux à répéter sur un projet de plusieurs
// centaines de mesures). Seul le survol (mouseenter/mouseleave, non-bouillonnant) reste attaché
// par ligne dans attachRowHoverHighlight.
$('#detailBody').addEventListener('click', (e)=>{
  const starEl = e.target.closest('.mini-star');
  if(starEl){
    toggleFavoriteDesignation(starEl.dataset.designation);
    renderDetail();
    renderFavoritesRow();
    return;
  }
  const fitEl = e.target.closest('.mini-fit');
  if(fitEl){
    fitViewToMeasures(state.measures.filter(m=>m.designation===fitEl.dataset.designation), fitEl.dataset.designation);
    return;
  }
  const editCommentEl = e.target.closest('.mini-edit-comment');
  if(editCommentEl){
    const m = state.measures.find(x=>x.id===editCommentEl.dataset.id);
    if(!m) return;
    const td = editCommentEl.closest('td');
    const input = document.createElement('input');
    input.type = 'text'; input.value = m.comment||''; input.placeholder = 'Commentaire...';
    input.style.width = '100%'; input.style.marginTop = '4px'; input.style.fontSize = '11px';
    td.appendChild(document.createElement('br'));
    td.appendChild(input); input.focus(); input.select();
    let done = false;
    const commit = ()=>{
      if(done) return; done = true;
      const val = input.value.trim();
      if(val !== (m.comment||'')){ pushUndoSnapshot('Modification commentaire : '+m.designation); m.comment = val; }
      renderTables(); renderOverlay();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); input.blur(); } });
    return;
  }
  const editEl = e.target.closest('.mini-edit');
  if(editEl){
    const m = state.measures.find(x=>x.id===editEl.dataset.id);
    if(!m) return;
    const span = $$('#detailBody .desig-text').find(s=>s.dataset.id===editEl.dataset.id);
    const td = span.closest('td');
    const input = document.createElement('input');
    input.type = 'text'; input.value = m.designation; input.style.width = '100%';
    td.innerHTML = ''; td.appendChild(input); input.focus(); input.select();
    let done = false;
    const commit = ()=>{
      if(done) return; done = true;
      const val = input.value.trim();
      if(val && val !== m.designation){ pushUndoSnapshot('Renommage désignation : '+m.designation+' → '+val); m.designation = val; }
      renderTables(); renderOverlay();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); input.blur(); } });
    return;
  }
  const hauteurEl = e.target.closest('.mini-hauteur');
  if(hauteurEl){
    const m = state.measures.find(x=>x.id===hauteurEl.dataset.id);
    if(!m) return;
    const td = hauteurEl.closest('td');
    const input = document.createElement('input');
    input.type = 'number'; input.step = '0.01'; input.min = '0'; input.value = m.hauteur||1;
    input.style.width = '80px'; input.style.marginTop = '4px'; input.style.fontSize = '11px';
    td.appendChild(document.createElement('br'));
    td.appendChild(input); input.focus(); input.select();
    let done = false;
    const commit = ()=>{
      if(done) return; done = true;
      const val = parseFloat(input.value);
      if(val && val>0 && val !== m.hauteur){
        pushUndoSnapshot('Modification hauteur : '+m.designation);
        const plan = state.plans.find(x=>x.id===m.planId);
        const calib = plan ? plan.calib[m.page] : null;
        m.hauteur = val;
        m.qty = (calib ? m.rawQty * calib * calib : m.rawQty) * val;
        if(plan && plan.niveau) state.niveauHauteurs[plan.niveau] = val;
      }
      renderTables(); renderOverlay();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); input.blur(); } });
    return;
  }
  const delEl = e.target.closest('.mini-del');
  if(delEl){
    const m = state.measures.find(x=>x.id===delEl.dataset.id);
    pushUndoSnapshot('Suppression mesure : '+(m?m.designation:''));
    state.measures = state.measures.filter(x=>x.id!==delEl.dataset.id);
    renderTables(); renderOverlay();
    return;
  }
  const colorDotEl = e.target.closest('.color-dot');
  if(colorDotEl){ openColorPopover(colorDotEl, colorDotEl.dataset.designation); return; }
  const shapeDotEl = e.target.closest('.shape-dot');
  if(shapeDotEl){ openShapePopover(shapeDotEl, shapeDotEl.dataset.designation); return; }
  const editChapEl = e.target.closest('.mini-edit-chap');
  if(editChapEl){
    const oldName = editChapEl.dataset.chap;
    const span = $$('#detailBody .chap-text').find(s=>s.dataset.chap===oldName);
    const td = span.closest('td');
    const input = document.createElement('input');
    input.type = 'text'; input.value = oldName; input.style.width = '260px'; input.style.fontSize='11px';
    td.innerHTML = ''; td.appendChild(input); input.focus(); input.select();
    let done = false;
    const commit = ()=>{
      if(done) return; done = true;
      const newName = input.value.trim();
      if(newName && newName !== oldName){
        pushUndoSnapshot('Renommage chapitre : '+oldName+' → '+newName);
        state.measures.forEach(m=>{ if(m.chapitre===oldName) m.chapitre = newName; });
        if(Object.prototype.hasOwnProperty.call(state.chapterEnabled, oldName)){
          state.chapterEnabled[newName] = state.chapterEnabled[oldName];
          delete state.chapterEnabled[oldName];
        }
      }
      renderTables(); renderOverlay(); renderChapitreSelect();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); input.blur(); } });
    return;
  }
  const toggle2El = e.target.closest('.chap-toggle2');
  if(toggle2El){
    pushUndoSnapshot((isChapterEnabled(toggle2El.dataset.chap)?'Désactivation':'Activation')+' chapitre : '+toggle2El.dataset.chap);
    toggleChapterEnabled(toggle2El.dataset.chap);
    renderTables(); renderOverlay();
    return;
  }
  const lockToggleEl = e.target.closest('.chap-lock-toggle');
  if(lockToggleEl){
    const locked = isChapterLocked(lockToggleEl.dataset.chap);
    pushUndoSnapshot((locked?'Déverrouillage':'Verrouillage')+' chapitre : '+lockToggleEl.dataset.chap);
    toggleChapterLocked(lockToggleEl.dataset.chap);
    if(locked===false) selectedMeasureIds.forEach(id=>{ const m=state.measures.find(x=>x.id===id); if(m && m.chapitre===lockToggleEl.dataset.chap) selectedMeasureIds.delete(id); });
    renderTables(); renderOverlay();
    return;
  }
  const chapFitEl = e.target.closest('.chap-fit');
  if(chapFitEl){
    fitViewToMeasures(state.measures.filter(m=>m.chapitre===chapFitEl.dataset.chap), chapFitEl.dataset.chap);
    return;
  }
  // Clic sur la ligne elle-même (hors icônes et cases ci-dessus) : centre la vue sur cette mesure
  // et en fait la ligne "courante" pour la navigation clavier (flèches haut/bas).
  const row = e.target.closest('tr[data-measure-id]');
  if(row && !e.target.closest('input')){
    const m = state.measures.find(x=>x.id===row.dataset.measureId);
    if(m){ currentRowMeasureId = m.id; goToMeasure(m); highlightCurrentRow(); }
  }
});
$('#detailBody').addEventListener('change', (e)=>{
  const rowSelEl = e.target.closest('.row-select');
  if(rowSelEl){
    if(rowSelEl.checked) selectedMeasureIds.add(rowSelEl.dataset.id); else selectedMeasureIds.delete(rowSelEl.dataset.id);
    updateBulkActionBar();
    return;
  }
  const chapSelAllEl = e.target.closest('.chap-select-all');
  if(chapSelAllEl){
    state.measures.forEach(m=>{
      if(m.chapitre!==chapSelAllEl.dataset.chap || isChapterLocked(m.chapitre)) return;
      if(chapSelAllEl.checked) selectedMeasureIds.add(m.id); else selectedMeasureIds.delete(m.id);
    });
    renderDetail();
    updateBulkActionBar();
  }
});

// ---- Navigation clavier (flèches haut/bas) dans le tableau détail, comme dans un tableur :
// parcourt les mesures affichées (dans l'ordre du tri courant, en ignorant les en-têtes de
// chapitre), centre la vue sur le plan et surligne la ligne courante.
let currentRowMeasureId = null;
function highlightCurrentRow(){
  $$('#detailBody tr[data-measure-id]').forEach(tr=>{
    tr.classList.toggle('current-row', tr.dataset.measureId===currentRowMeasureId);
  });
}
function navigateDetailRow(direction){
  const rows = $$('#detailBody tr[data-measure-id]');
  if(!rows.length) return;
  let idx = rows.findIndex(tr=>tr.dataset.measureId===currentRowMeasureId);
  idx = idx===-1 ? (direction>0 ? 0 : rows.length-1) : Math.min(rows.length-1, Math.max(0, idx+direction));
  const tr = rows[idx];
  const m = state.measures.find(x=>x.id===tr.dataset.measureId);
  if(!m) return;
  currentRowMeasureId = m.id;
  goToMeasure(m);
  highlightCurrentRow();
  tr.scrollIntoView({ block: 'nearest' });
}
document.addEventListener('keydown', (e)=>{
  if(e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const ae = document.activeElement;
  const isEditable = ae && (ae.tagName==='INPUT' || ae.tagName==='TEXTAREA' || ae.isContentEditable);
  if(isEditable) return;
  if($('#tabDetail').style.display === 'none') return;
  e.preventDefault();
  navigateDetailRow(e.key==='ArrowDown' ? 1 : -1);
});

// ============================================================
// SÉLECTION MULTIPLE (tableau détail) : cases à cocher par ligne + barre d'actions groupées
// (changer de chapitre / supprimer), pour agir sur plusieurs mesures à la fois. Les mesures
// d'un chapitre verrouillé ne sont pas sélectionnables (pas de case à cocher affichée).
// ============================================================
let selectedMeasureIds = new Set();

function updateBulkActionBar(){
  // Ignore les ids devenus obsolètes (mesure supprimée depuis, ou chapitre verrouillé entre temps)
  selectedMeasureIds.forEach(id=>{
    const m = state.measures.find(x=>x.id===id);
    if(!m || isChapterLocked(m.chapitre)) selectedMeasureIds.delete(id);
  });
  const bar = $('#bulkActionBar'); if(!bar) return;
  const n = selectedMeasureIds.size;
  bar.style.display = n ? 'flex' : 'none';
  if(!n) return;
  $('#bulkActionCount').textContent = n+' mesure(s) sélectionnée(s)';
  const sel = $('#bulkChapterSelect');
  const current = sel.value;
  sel.innerHTML = allKnownChapters().map(c=>'<option value="'+escapeAttr(c)+'">'+escapeHtml(c)+'</option>').join('');
  if(allKnownChapters().includes(current)) sel.value = current;
}
$('#detailSelectAll').addEventListener('change', (e)=>{
  const checked = e.target.checked;
  $$('#detailBody .row-select').forEach(el=>{
    if(checked) selectedMeasureIds.add(el.dataset.id); else selectedMeasureIds.delete(el.dataset.id);
  });
  renderDetail();
  updateBulkActionBar();
});
$('#bulkClearSelection').addEventListener('click', ()=>{
  selectedMeasureIds.clear();
  renderDetail();
  updateBulkActionBar();
});
$('#bulkDelete').addEventListener('click', ()=>{
  const n = selectedMeasureIds.size; if(!n) return;
  if(!confirm('Supprimer les '+n+' mesure(s) sélectionnée(s) ? Cette action est annulable (Ctrl+Z).')) return;
  pushUndoSnapshot('Suppression groupée : '+n+' mesure(s)');
  state.measures = state.measures.filter(m=>!selectedMeasureIds.has(m.id));
  selectedMeasureIds.clear();
  renderTables(); renderOverlay();
});
$('#bulkChapterApply').addEventListener('click', ()=>{
  const n = selectedMeasureIds.size; if(!n) return;
  const newChap = $('#bulkChapterSelect').value; if(!newChap) return;
  pushUndoSnapshot('Changement de chapitre groupé : '+n+' mesure(s) → '+newChap);
  state.measures.forEach(m=>{ if(selectedMeasureIds.has(m.id)) m.chapitre = newChap; });
  selectedMeasureIds.clear();
  renderTables(); renderOverlay();
  toast(n+' mesure(s) déplacée(s) vers « '+newChap+' ».');
});

function groupRecap(onlyEnabled){
  const groups = {}; // key = chapitre||designation||unite
  state.measures.forEach(m=>{
    if(onlyEnabled && !isChapterEnabled(m.chapitre)) return;
    const key = m.chapitre+'|||'+m.designation+'|||'+m.unit;
    if(!groups[key]) groups[key] = {chapitre:m.chapitre, designation:m.designation, unit:m.unit, qty:0};
    groups[key].qty += m.qty*m.coef;
  });
  const chapMap = {};
  Object.values(groups).forEach(g=>{ (chapMap[g.chapitre]=chapMap[g.chapitre]||[]).push(g); });
  return chapMap;
}

// Regroupement pour l'onglet "Récapitulatif" à l'écran uniquement (par chapitre ou par niveau,
// au choix). Distinct de groupRecap() ci-dessus, qui reste toujours par chapitre : c'est celui
// utilisé par les exports Excel/PDF, dont le format est fixe (import chiffrage_cvc.html).
function groupRecapByNiveau(onlyEnabled){
  const groups = {};
  state.measures.forEach(m=>{
    if(onlyEnabled && !isChapterEnabled(m.chapitre)) return;
    const niveau = niveauForMeasure(m) || 'Sans niveau';
    const key = niveau+'|||'+m.designation+'|||'+m.unit;
    if(!groups[key]) groups[key] = {group:niveau, designation:m.designation, unit:m.unit, qty:0};
    groups[key].qty += m.qty*m.coef;
  });
  const niveauMap = {};
  Object.values(groups).forEach(g=>{ (niveauMap[g.group]=niveauMap[g.group]||[]).push(g); });
  return niveauMap;
}

function renderRecap(){
  const wrap = $('#recapBody'); wrap.innerHTML = '';
  const mode = $('#recapGroupMode') ? $('#recapGroupMode').value : 'chapitre';
  const groupMap = mode==='niveau' ? groupRecapByNiveau(true) : groupRecap(true);
  const groupNames = Object.keys(groupMap);
  if(!groupNames.length){
    wrap.innerHTML = '<div style="color:var(--muted); padding:8px 2px;">Rien à récapituler pour le moment.</div>';
    return;
  }
  groupNames.forEach(name=>{
    const h = document.createElement('div'); h.className='recap-chap'; h.textContent = name;
    wrap.appendChild(h);
    groupMap[name].forEach(g=>{
      const row = document.createElement('div'); row.className='recap-row';
      const dot = '<span class="color-dot" data-designation="'+escapeAttr(g.designation)+'" style="background:'+colorForDesignation(g.designation)+';"></span>';
      row.innerHTML = '<span>'+dot+escapeHtml(g.designation)+'</span><span class="qty">'+fmtNum(g.qty)+' '+escapeHtml(g.unit)+'</span>';
      wrap.appendChild(row);
    });
  });
  const tot = document.createElement('div'); tot.className='recap-row total';
  tot.innerHTML = '<span>Total lignes</span><span>'+state.measures.length+' mesure(s) → '+Object.values(groupMap).flat().length+' poste(s)</span>';
  wrap.appendChild(tot);
  $$('#recapBody .color-dot').forEach(el=>{
    el.addEventListener('click', (e)=>{ e.stopPropagation(); openColorPopover(el, el.dataset.designation); });
  });
}

function escapeHtml(s){ return (s||'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function escapeAttr(s){ return escapeHtml(s); }

// ============================================================
// DÉSIGNATIONS DE BASE (prestations courantes) — liste déroulante
// ============================================================
const BASE_DESIGNATIONS = [
  'Tube', 'Gaines', 'Vannes', 'Bouche soufflage', 'Bouche reprise',
  'Lavabo', 'WC', 'Douche', 'Baignoire', 'Évier'
];

function allKnownDesignations(){
  const used = [...new Set(state.measures.map(m=>m.designation))];
  return [...new Set([...BASE_DESIGNATIONS, ...used])];
}

function renderDesignationSelect(){
  const dl = $('#designationsList'); if(!dl) return;
  dl.innerHTML = allKnownDesignations().map(d=>'<option value="'+escapeAttr(d)+'">').join('');
}

// ============================================================
// DÉSIGNATIONS FAVORITES — bouton ★ dans le tableau détail pour marquer une désignation, puis
// la rappeler en un clic (préremplit le champ Désignation, ce qui redéclenche l'auto-remplissage
// du coefficient déjà en place) sans repasser par la liste déroulante ou la retaper. Volontairement
// non suivi par Annuler/Rétablir : un simple marque-page, pas une donnée de métré.
// ============================================================
function isFavoriteDesignation(designation){
  return !!state.favoriteDesignations[(designation||'').trim()];
}
function toggleFavoriteDesignation(designation){
  const key = (designation||'').trim(); if(!key) return;
  state.favoriteDesignations[key] = !isFavoriteDesignation(key);
}
function renderFavoritesRow(){
  const field = $('#favoritesField'), wrap = $('#favoritesPicker');
  if(!field || !wrap) return;
  const favs = Object.keys(state.favoriteDesignations).filter(d=>state.favoriteDesignations[d]).sort((a,b)=>a.localeCompare(b));
  if(!favs.length){ field.style.display = 'none'; return; }
  field.style.display = 'block';
  wrap.innerHTML = favs.map(d=>'<span class="chip" data-designation="'+escapeAttr(d)+'" title="Rappeler cette désignation">★ '+escapeHtml(d)+'</span>').join('');
  $$('#favoritesPicker .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{
      const field = $('#fDesignation');
      field.value = chip.dataset.designation;
      field.dispatchEvent(new Event('input', {bubbles:true}));
      toast('Désignation « '+chip.dataset.designation+' » rappelée.');
    });
  });
}

// ============================================================
// MODÈLES DE POSTE — contrairement aux favoris (qui ne rappellent que la désignation), un
// modèle mémorise aussi l'unité et le coefficient sous un nom choisi : utile quand une même
// désignation de base (ex. "Tube") s'utilise avec plusieurs diamètres/coefficients différents.
// Non suivi par Annuler/Rétablir, comme les favoris.
// ============================================================
function applyPreset(p){
  const field = $('#fDesignation');
  field.value = p.designation;
  field.dispatchEvent(new Event('input', {bubbles:true}));
  $('#fUnite').value = p.unite;
  $('#fCoef').value = p.coef;
  toast('Modèle « '+p.name+' » appliqué.');
}
function renderPresetsRow(){
  const field = $('#presetsField'), wrap = $('#presetsPicker');
  if(!field || !wrap) return;
  if(!state.presets.length){ field.style.display = 'none'; return; }
  field.style.display = 'block';
  wrap.innerHTML = state.presets.map(p=>
    '<span class="chip preset-chip" data-id="'+p.id+'" title="'+escapeAttr(p.designation+' — '+p.unite+' — coef '+p.coef)+'">'+escapeHtml(p.name)+
    '<span class="chip-toggle" data-id="'+p.id+'" title="Supprimer ce modèle">✕</span></span>'
  ).join('');
  $$('#presetsPicker .preset-chip').forEach(chip=>{
    chip.addEventListener('click', (e)=>{
      if(e.target.classList.contains('chip-toggle')) return;
      const p = state.presets.find(x=>x.id===chip.dataset.id);
      if(p) applyPreset(p);
    });
  });
  $$('#presetsPicker .chip-toggle').forEach(del=>{
    del.addEventListener('click', (e)=>{
      e.stopPropagation();
      state.presets = state.presets.filter(x=>x.id!==del.dataset.id);
      renderPresetsRow();
    });
  });
}
$('#btnSavePreset').addEventListener('click', ()=>{
  const designation = ($('#fDesignation').value||'').trim();
  if(!designation){ toast('Indiquez une désignation avant d’enregistrer un modèle.'); return; }
  const unite = ($('#fUnite').value||'').trim();
  const coef = parseFloat($('#fCoef').value) || 1;
  const name = (prompt('Nom du modèle de poste :', designation)||'').trim();
  if(!name) return;
  state.presets.push({ id: uid(), name, designation, unite, coef });
  renderPresetsRow();
  toast('Modèle « '+name+' » enregistré.');
});

// ============================================================
// CHAPITRES DE BASE (catalogue CVC/plomberie) — liste déroulante
// ============================================================
const BASE_CHAPTERS = [
  'Chauffage', 'Ventilation', 'Climatisation', 'Réseau CH', 'Réseau PLB',
  'Réseau Evacuation', 'Appareils sanitaires', 'Production Ch/Froid'
];

function isChapterEnabled(chap){
  return state.chapterEnabled[chap] !== false;
}
function toggleChapterEnabled(chap){
  state.chapterEnabled[chap] = !isChapterEnabled(chap);
}

// Verrouillage d'un chapitre : protège ses mesures (déjà vérifiées/validées) contre une
// suppression ou une modification accidentelle, et empêche d'y ajouter de nouvelles mesures.
// Ne s'applique volontairement pas aux couleurs/formes (attributs globaux à la désignation,
// pas propres au chapitre) ni à l'affichage (activer/désactiver reste possible verrouillé).
function isChapterLocked(chap){
  return !!state.chapterLocked[chap];
}
function toggleChapterLocked(chap){
  state.chapterLocked[chap] = !isChapterLocked(chap);
}

function allKnownChapters(){
  const used = [...new Set(state.measures.map(m=>m.chapitre))];
  return [...new Set([...BASE_CHAPTERS, ...state.customChapters, ...used])];
}

function renderChapitreSelect(){
  const sel = $('#fChapitre'); if(!sel) return;
  const current = sel.value;
  const all = allKnownChapters();
  sel.innerHTML = '<option value="">— Choisir un chapitre —</option>'+
    all.map(c=>'<option value="'+escapeAttr(c)+'">'+escapeHtml(c)+'</option>').join('')+
    '<option value="__add__">+ Ajouter un chapitre…</option>';
  sel.value = all.includes(current) ? current : '';
}

$('#fChapitre').addEventListener('change', ()=>{
  if($('#fChapitre').value === '__add__'){
    openNewChapitreModal();
  }
});

function openNewChapitreModal(){
  $('#newChapitreInput').value = '';
  $('#modalNewChapitre').classList.add('show');
  setTimeout(()=>$('#newChapitreInput').focus(), 50);
}
$('#newChapitreCancel').addEventListener('click', ()=>{
  $('#modalNewChapitre').classList.remove('show');
  $('#fChapitre').value = '';
});
$('#newChapitreOk').addEventListener('click', ()=>{
  const name = ($('#newChapitreInput').value||'').trim();
  if(!name){ toast('Entrez un nom de chapitre.'); return; }
  if(!allKnownChapters().includes(name)) state.customChapters.push(name);
  renderChapitreSelect();
  $('#fChapitre').value = name;
  $('#modalNewChapitre').classList.remove('show');
  $('#fDesignation').focus();
});

// ============================================================
// EXPORT EXCEL (compatible import "Désignations" de chiffrage_cvc.html)
// ============================================================
$('#btnExport').addEventListener('click', async ()=>{
  const chapMap = groupRecap(true);
  const chaps = Object.keys(chapMap);
  if(!chaps.length){ toast('Aucune mesure à exporter (chapitres tous masqués ?).'); return; }

  const aoa = [['Désignation','Unité','Quantité']];
  chaps.forEach(chap=>{
    aoa.push([chap, '', '']); // ligne d'en-tête de chapitre (reconnue comme telle par chiffrage_cvc.html)
    chapMap[chap].forEach(g=>{
      aoa.push([g.designation, g.unit, Math.round(g.qty*1000)/1000]);
    });
  });
  const wsRecap = XLSX.utils.aoa_to_sheet(aoa);
  wsRecap['!cols'] = [{wch:45},{wch:8},{wch:12}];

  // Feuille détail (traçabilité par mesure individuelle) — les chapitres masqués (désactivés)
  // sont exclus, comme du récapitulatif ci-dessus et de l'export PDF.
  const detAoa = [['Chapitre','Désignation','Type','Plan','Niveau','Page','Hauteur (m)','Qté brute','Qté effective (coef. inclus)','Unité','Étalonné','Commentaire']];
  state.measures.filter(m=>isChapterEnabled(m.chapitre)).forEach(m=>{
    detAoa.push([m.chapitre, m.designation, m.type, m.planName, niveauForMeasure(m), m.page, m.hauteur||'',
      Math.round(m.qty*1000)/1000, Math.round(m.qty*m.coef*1000)/1000, m.unit, m.calibrated?'Oui':'Non', m.comment||'']);
  });
  const wsDet = XLSX.utils.aoa_to_sheet(detAoa);
  wsDet['!cols'] = [{wch:22},{wch:35},{wch:10},{wch:22},{wch:12},{wch:6},{wch:10},{wch:12},{wch:16},{wch:8},{wch:9},{wch:30}];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsRecap, 'Métré (import chiffrage)');
  XLSX.utils.book_append_sheet(wb, wsDet, 'Détail mesures');

  const ts = new Date().toISOString().slice(0,10);
  const filename = 'Metre_CVC_PLB_'+ts+'.xlsx';

  const arrayBuf = XLSX.write(wb, {type:'array', bookType:'xlsx'});
  const wroteToWorkDir = await writeFileToWorkDir(filename, arrayBuf);
  if(wroteToWorkDir){
    toast('Export enregistré dans "'+runtime.workDirHandle.name+'/'+filename+'" — à importer dans chiffrage_cvc.html.');
    return;
  }
  XLSX.writeFile(wb, filename);
  toast('Export généré — à importer dans chiffrage_cvc.html via "Importer des désignations (Excel)"');
});

// ============================================================
// EXPORT PDF (plans annotés des mesures + tableaux récap/détail)
// ============================================================
const PDF_PT_PER_MM = 72/25.4; // 1 mm = 72/25.4 pt
const PDF_EXPORT_MAX_DIM = 2200; // résolution max (px) du plus grand côté d'une page de plan exportée

// Redessine les mesures/annotations d'une page (plan+page) sur un canvas fourni, à l'échelle donnée
// (points stockés en espace PDF scale=1 -> canvas = point * scale, comme pdfToCanvas mais indépendant du runtime affiché)
function exportDrawMeasuresOnCanvas(ctx, planId, pageNum, scale){
  const toC = (pt)=>({x: pt.x*scale, y: pt.y*scale});
  state.measures.filter(m=>m.planId===planId && m.page===pageNum && isChapterEnabled(m.chapitre)).forEach(m=>{
    drawShape(ctx, m.points.map(toC), m.type, colorForDesignation(m.designation), false, shapeForDesignation(m.designation), m.lineWidth, m.lineStyle);
  });
  state.measures.filter(m=>m.planId===planId && m.page===pageNum && isChapterEnabled(m.chapitre)).forEach(m=>{
    if(!m.points.length) return;
    const pts = m.points.map(toC);
    let cx=0, cy=0; pts.forEach(pt=>{ cx+=pt.x; cy+=pt.y; }); cx/=pts.length; cy/=pts.length;
    drawLabelBox(ctx, cx, cy, measureLabelLines(m), colorForDesignation(m.designation));
  });
  state.annotations.filter(a=>a.planId===planId && a.page===pageNum).forEach(a=>{
    const c = toC(a.point);
    ctx.beginPath(); ctx.arc(c.x, c.y, 4.5, 0, Math.PI*2);
    ctx.fillStyle = '#ffd54f'; ctx.fill();
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.stroke();
    drawLabelBox(ctx, c.x, c.y-20, a.text.split('\n').slice(0,5), '#ffd54f');
  });
}

// Rend une page (plan pdf.js + surcouche mesures) dans un canvas hors-écran, prêt à insérer dans le PDF
async function renderPlanPageForExport(plan, pageNum){
  const doc = runtime.pdfDocs[plan.id];
  const page = await doc.getPage(pageNum);
  const viewport1 = page.getViewport({scale:1});
  let scale = Math.min(PDF_EXPORT_MAX_DIM/viewport1.width, PDF_EXPORT_MAX_DIM/viewport1.height);
  scale = Math.max(scale, 0.5); // ne pas descendre sous une résolution minimale lisible
  const viewport = page.getViewport({scale});
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext: ctx, viewport}).promise;
  exportDrawMeasuresOnCanvas(ctx, plan.id, pageNum, scale);
  return { canvas, widthMm: viewport1.width/PDF_PT_PER_MM, heightMm: viewport1.height/PDF_PT_PER_MM };
}

// Dessine un tableau simple (en-têtes + lignes) dans le doc jsPDF, avec pagination automatique
function pdfDrawTable(doc, title, headers, colWidths, rows){
  const marginX = 10, marginTop = 15, lineH = 6;
  const pageW = doc.internal.pageSize.getWidth(), pageH = doc.internal.pageSize.getHeight();
  let y = marginTop;
  function newPage(){
    doc.addPage('a4','landscape');
    y = marginTop;
    drawHeaderRow();
  }
  function drawHeaderRow(){
    doc.setFont(undefined,'bold'); doc.setFontSize(9);
    let x = marginX;
    headers.forEach((h,i)=>{ doc.text(String(h), x, y); x += colWidths[i]; });
    y += 2;
    doc.setDrawColor(120); doc.line(marginX, y, pageW-marginX, y);
    y += lineH;
    doc.setFont(undefined,'normal');
  }
  doc.addPage('a4','landscape');
  doc.setFont(undefined,'bold'); doc.setFontSize(13);
  doc.text(title, marginX, y); y += 9;
  drawHeaderRow();
  doc.setFontSize(8.5);
  rows.forEach(row=>{
    if(y > pageH - 12){ newPage(); doc.setFontSize(8.5); }
    let x = marginX;
    const maxLinesForRow = row.map((cell,i)=> doc.splitTextToSize(String(cell==null?'':cell), colWidths[i]-2).length);
    const nLines = Math.max(1, ...maxLinesForRow);
    row.forEach((cell,i)=>{
      const lines = doc.splitTextToSize(String(cell==null?'':cell), colWidths[i]-2);
      doc.text(lines, x, y);
      x += colWidths[i];
    });
    y += lineH*nLines;
  });
}

// ---- Sélection des pages à inclure dans l'export PDF ----
function getExportablePages(){
  const list = [];
  state.plans.forEach(p=>{
    for(let pageNum=1; pageNum<=p.numPages; pageNum++){
      const hasContent = state.measures.some(m=>m.planId===p.id && m.page===pageNum && isChapterEnabled(m.chapitre))
        || state.annotations.some(a=>a.planId===p.id && a.page===pageNum);
      if(hasContent) list.push({planId:p.id, planName:p.name, page:pageNum});
    }
  });
  return list;
}
let exportPdfPagesCache = [];
function openExportPdfModal(){
  const pages = getExportablePages();
  if(!pages.length){ toast('Aucune mesure à exporter sur les plans chargés.'); return; }
  exportPdfPagesCache = pages;
  const wrap = $('#exportPdfPagesList');
  wrap.innerHTML = pages.map((pg,i)=>
    '<label style="display:flex;align-items:center;gap:6px;padding:3px 0;font-size:12px;">'+
    '<input type="checkbox" class="expPdfPageChk" data-idx="'+i+'" checked> '+escapeHtml(pg.planName)+' — page '+pg.page+
    '</label>'
  ).join('');
  $('#modalExportPdf').classList.add('show');
}
$('#btnExportPdf').addEventListener('click', ()=>{
  if(!state.plans.length){ toast('Aucun plan chargé.'); return; }
  openExportPdfModal();
});
$('#exportPdfSelectAll').addEventListener('click', ()=>{ $$('.expPdfPageChk').forEach(c=>{ c.checked=true; }); });
$('#exportPdfSelectNone').addEventListener('click', ()=>{ $$('.expPdfPageChk').forEach(c=>{ c.checked=false; }); });
$('#exportPdfCancel').addEventListener('click', ()=>{ $('#modalExportPdf').classList.remove('show'); });
$('#exportPdfConfirm').addEventListener('click', async ()=>{
  const selected = $$('.expPdfPageChk').filter(c=>c.checked).map(c=>exportPdfPagesCache[parseInt(c.dataset.idx,10)]);
  if(!selected.length){ toast('Sélectionnez au moins une page.'); return; }
  $('#modalExportPdf').classList.remove('show');
  await runPdfExport(selected);
});

async function runPdfExport(selectedPages){
  const btn = $('#btnExportPdf'); const oldLabel = btn.textContent;
  btn.disabled = true; btn.textContent = '⏳ Génération du PDF…';
  try{
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({unit:'mm', format:'a4', orientation:'landscape'}); // page 1 provisoire, supprimée à la fin

    for(const pg of selectedPages){
      const plan = state.plans.find(p=>p.id===pg.planId);
      if(!plan) continue;
      const { canvas, widthMm, heightMm } = await renderPlanPageForExport(plan, pg.page);
      const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';
      doc.addPage([widthMm, heightMm], orientation);
      const imgData = canvas.toDataURL('image/jpeg', 0.9);
      doc.addImage(imgData, 'JPEG', 0, 0, widthMm, heightMm);
      doc.setFontSize(9); doc.setTextColor(200,0,0);
      const label = plan.name+(plan.niveau ? ' — '+plan.niveau : '')+' — page '+pg.page+'/'+plan.numPages;
      const tw = doc.getTextWidth(label);
      doc.setFillColor(255,255,255); doc.setDrawColor(200,0,0);
      doc.rect(2, 2, tw+4, 6, 'FD');
      doc.text(label, 4, 6.3);
      doc.setTextColor(0,0,0);
    }

    // Tableau récapitulatif (identique au 1er onglet de l'export Excel — total du projet,
    // indépendant des pages choisies ci-dessus pour l'impression des plans).
    const chapMap = groupRecap(true);
    const recapRows = [];
    Object.keys(chapMap).forEach(chap=>{
      recapRows.push([chap, '', '']);
      chapMap[chap].forEach(g=>{ recapRows.push([g.designation, g.unit, fmtNum(g.qty)]); });
    });
    pdfDrawTable(doc, 'Récapitulatif (import chiffrage)', ['Désignation / Chapitre','Unité','Quantité'], [140,25,25], recapRows);

    // Tableau détail, restreint aux pages sélectionnées pour rester cohérent avec les plans imprimés
    const selectedSet = new Set(selectedPages.map(pg=>pg.planId+'|||'+pg.page));
    const detailRows = state.measures
      .filter(m=>isChapterEnabled(m.chapitre) && selectedSet.has(m.planId+'|||'+m.page))
      .map(m=>[m.chapitre, m.designation, m.type, m.planName, niveauForMeasure(m), m.page, m.hauteur||'', fmtNum(m.qty), fmtNum(m.qty*m.coef), m.unit, m.calibrated?'Oui':'Non', m.comment||'']);
    pdfDrawTable(doc, 'Détail des mesures', ['Chapitre','Désignation','Type','Plan','Niv.','Pg','H(m)','Qté brute','Qté eff.','Unité','Étal.','Commentaire'],
      [28,42,16,40,16,9,13,19,19,13,13,45], detailRows);

    doc.deletePage(1); // retire la page vierge provisoire créée à l'instanciation

    const ts = new Date().toISOString().slice(0,10);
    const filename = 'Metre_CVC_PLB_'+ts+'.pdf';
    const wroteToWorkDir = await writeFileToWorkDir(filename, doc.output('blob'));
    if(wroteToWorkDir){
      toast('Export PDF enregistré dans "'+runtime.workDirHandle.name+'/'+filename+'" ('+selectedPages.length+' page(s) de plan).');
    } else {
      doc.save(filename);
      toast('Export PDF généré ('+selectedPages.length+' page(s) de plan).');
    }
  }catch(err){
    console.error(err);
    toast('Erreur lors de la génération du PDF.');
  }finally{
    btn.disabled = false; btn.textContent = oldLabel;
  }
}

// ============================================================
// SAUVEGARDE / CHARGEMENT DU PROJET (mesures + étalonnages, PDF en option)
// ============================================================
const AUTOSAVE_KEY = 'metre_cvc_plb_autosave_v1';

// Encodage base64 par blocs (évite "Maximum call stack size exceeded" sur un gros PDF avec
// String.fromCharCode.apply sur tout le tableau d'un coup).
function arrayBufferToBase64(buf){
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for(let i=0; i<bytes.length; i+=chunkSize){
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i+chunkSize));
  }
  return btoa(binary);
}
function base64ToArrayBuffer(b64){
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function buildSaveData(){
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    plans: state.plans.map(p=>({id:p.id, name:p.name, numPages:p.numPages, calib:p.calib, niveau:p.niveau||''})),
    measures: state.measures,
    designationColors: state.designationColors,
    designationShapes: state.designationShapes,
    designationCoefs: state.designationCoefs,
    favoriteDesignations: state.favoriteDesignations,
    presets: state.presets,
    niveauHauteurs: state.niveauHauteurs,
    chapterEnabled: state.chapterEnabled,
    chapterLocked: state.chapterLocked,
    customChapters: state.customChapters,
    annotations: state.annotations,
    showAnnotations: state.showAnnotations,
    nextId: state.nextId
  };
}
function remapPlanId(oldId, newId){
  if(!oldId || oldId===newId) return;
  state.measures.forEach(m=>{ if(m.planId===oldId) m.planId = newId; });
  state.annotations.forEach(a=>{ if(a.planId===oldId) a.planId = newId; });
}

// Un chargement (fichier .json ou sauvegarde auto) remplace intégralement l'état courant :
// si des mesures/annotations non enregistrées sont déjà en cours, on demande confirmation
// pour éviter une perte de saisie accidentelle.
function confirmOverwriteIfNeeded(){
  if(!state.measures.length && !state.annotations.length) return true;
  return confirm('Charger ce projet remplacera les '+state.measures.length+' mesure(s) et '+state.annotations.length+' annotation(s) en cours, non enregistrées. Continuer ?');
}

async function applySaveData(data){
  pushUndoSnapshot('Chargement du projet');
  state.measures = data.measures || [];
  state.designationColors = data.designationColors || {};
  state.designationShapes = data.designationShapes || {};
  state.designationCoefs = data.designationCoefs || {};
  state.favoriteDesignations = data.favoriteDesignations || {};
  state.presets = data.presets || [];
  state.niveauHauteurs = data.niveauHauteurs || {};
  state.chapterEnabled = data.chapterEnabled || {};
  state.chapterLocked = data.chapterLocked || {};
  state.customChapters = data.customChapters || [];
  state.annotations = data.annotations || [];
  state.showAnnotations = data.showAnnotations !== false;
  $('#chkShowAnnotations').checked = state.showAnnotations;
  state.nextId = data.nextId || (state.measures.length+1);
  state.pendingPlanLinks = [];
  const planFiles = data.planFiles || {};
  for(const saved of (data.plans||[])){
    const existing = state.plans.find(p=>p.name===saved.name);
    if(existing){
      existing.calib = saved.calib || {};
      existing.niveau = saved.niveau || existing.niveau || '';
      remapPlanId(saved.id, existing.id);
      continue;
    }
    if(planFiles[saved.id]){
      // Le PDF du plan était embarqué dans la sauvegarde : on le recharge automatiquement,
      // sans avoir à le réimporter à la main.
      try{
        const buf = base64ToArrayBuffer(planFiles[saved.id]);
        const doc = await pdfjsLib.getDocument({data: buf.slice(0)}).promise;
        const newId = uid();
        runtime.pdfDocs[newId] = doc;
        runtime.pdfBytes[newId] = buf;
        state.plans.push({ id:newId, name: saved.name, numPages: doc.numPages, currentPage:1, calib: saved.calib || {}, niveau: saved.niveau || '' });
        remapPlanId(saved.id, newId);
      }catch(err){
        console.error('Impossible de recharger le plan embarqué', saved.name, err);
        state.pendingPlanLinks.push({ oldId: saved.id, name: saved.name, calib: saved.calib || {}, niveau: saved.niveau || '' });
      }
    } else {
      state.pendingPlanLinks.push({ oldId: saved.id, name: saved.name, calib: saved.calib || {}, niveau: saved.niveau || '' });
    }
  }
  renderPlanList();
  if(state.plans.length && !getActivePlan()){ state.activePlanId = state.plans[0].id; }
  await renderActivePage();
  applyActivePlanContext();
  renderTables(); renderOverlay(); renderChapitreSelect();
}

// Ajoute un projet exporté (.json) au projet en cours, sans rien écraser — utile quand plusieurs
// personnes mesurent des zones différentes du même chantier et doivent recombiner leurs fichiers.
// Les ids de mesures/annotations sont régénérés pour éviter toute collision avec la session en
// cours ; les plans sont rattachés à un plan déjà chargé de même nom, sinon mis en attente de
// réimport (même mécanisme que le rechargement normal d'un projet). Les réglages globaux
// (couleurs, formes, favoris, coefficients, chapitres activés/verrouillés…) ne sont complétés
// qu'avec les clés absentes côté session en cours, pour ne jamais écraser un réglage déjà fait.
async function mergeSaveData(data){
  pushUndoSnapshot('Fusion de projet');
  const planIdMap = {};
  let pendingAdded = 0;
  const planFiles = data.planFiles || {};
  for(const saved of (data.plans||[])){
    const existing = state.plans.find(p=>p.name===saved.name);
    if(existing){
      planIdMap[saved.id] = existing.id;
      continue;
    }
    if(planFiles[saved.id]){
      try{
        const buf = base64ToArrayBuffer(planFiles[saved.id]);
        const doc = await pdfjsLib.getDocument({data: buf.slice(0)}).promise;
        const newId = uid();
        runtime.pdfDocs[newId] = doc;
        runtime.pdfBytes[newId] = buf;
        state.plans.push({ id:newId, name: saved.name, numPages: doc.numPages, currentPage:1, calib: saved.calib || {}, niveau: saved.niveau || '' });
        planIdMap[saved.id] = newId;
        continue;
      }catch(err){ console.error('Impossible de recharger le plan embarqué', saved.name, err); }
    }
    const newId = uid();
    planIdMap[saved.id] = newId;
    state.pendingPlanLinks.push({ oldId: newId, name: saved.name, calib: saved.calib || {}, niveau: saved.niveau || '' });
    pendingAdded++;
  }

  const mergedMeasures = (data.measures||[]).map(m=>({ ...m, id: uid(), planId: planIdMap[m.planId] || m.planId }));
  const mergedAnnotations = (data.annotations||[]).map(a=>({ ...a, id: uid(), planId: planIdMap[a.planId] || a.planId }));
  state.measures = state.measures.concat(mergedMeasures);
  state.annotations = state.annotations.concat(mergedAnnotations);

  const mergeMapAdditive = (target, source)=>{
    Object.keys(source||{}).forEach(k=>{ if(!(k in target)) target[k] = source[k]; });
  };
  mergeMapAdditive(state.designationColors, data.designationColors);
  mergeMapAdditive(state.designationShapes, data.designationShapes);
  mergeMapAdditive(state.designationCoefs, data.designationCoefs);
  mergeMapAdditive(state.favoriteDesignations, data.favoriteDesignations);
  mergeMapAdditive(state.niveauHauteurs, data.niveauHauteurs);
  mergeMapAdditive(state.chapterEnabled, data.chapterEnabled);
  mergeMapAdditive(state.chapterLocked, data.chapterLocked);
  ((data.presets)||[]).forEach(p=>{ if(!state.presets.some(x=>x.name===p.name)) state.presets.push({ ...p, id: uid() }); });
  (data.customChapters||[]).forEach(c=>{ if(!state.customChapters.includes(c)) state.customChapters.push(c); });

  renderPlanList();
  if(state.plans.length && !getActivePlan()){ state.activePlanId = state.plans[0].id; }
  await renderActivePage();
  renderTables(); renderOverlay(); renderChapitreSelect();
  toast('Projet fusionné : '+mergedMeasures.length+' mesure(s), '+mergedAnnotations.length+' annotation(s) ajoutée(s)'+
    (pendingAdded ? ' — '+pendingAdded+' plan(s) à réimporter (même nom de fichier) pour les rattacher.' : '.'));
}
$('#btnMerge').addEventListener('click', ()=>{ $('#mergeFileInput').click(); });
$('#mergeFileInput').addEventListener('change', async (e)=>{
  const file = e.target.files[0]; if(!file) return;
  try{
    const text = await file.text();
    const data = JSON.parse(text);
    await mergeSaveData(data);
  }catch(err){
    console.error(err); toast('Fichier de projet invalide.');
  }
  e.target.value = '';
});

let autosaveTimer = null;
function scheduleAutosave(){
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(doAutosave, 1500);
}
function doAutosave(){
  if(!state.measures.length && !state.annotations.length) return;
  try{
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(buildSaveData()));
    const el = $('#autosaveIndicator');
    if(el){
      el.textContent = '💾 Sauvegarde auto '+new Date().toLocaleTimeString().slice(0,5);
      el.style.opacity = '1';
      clearTimeout(el._fadeTimer);
      el._fadeTimer = setTimeout(()=>{ el.style.opacity = '0.5'; }, 2500);
    }
  }catch(err){ console.error('Autosave impossible', err); }
}
setInterval(doAutosave, 30000);
// Demande confirmation avant de fermer/quitter l'onglet s'il y a des mesures ou annotations
// (l'autosave locale les couvre déjà, mais tout le monde ne pense pas à exporter avant de
// fermer) ; le texte personnalisé n'est plus affiché par les navigateurs récents, seule
// l'invite générique "quitter la page ?" apparaît.
window.addEventListener('beforeunload', (e)=>{
  doAutosave();
  if(!state.measures.length && !state.annotations.length) return;
  e.preventDefault();
  e.returnValue = '';
});

async function doSaveProject(includePdf){
  const data = buildSaveData();
  if(includePdf){
    toast('Préparation du fichier avec les plans PDF… cela peut prendre un instant.');
    data.planFiles = {};
    for(const p of state.plans){
      const buf = runtime.pdfBytes[p.id];
      if(buf) data.planFiles[p.id] = arrayBufferToBase64(buf);
    }
  }
  const json = includePdf ? JSON.stringify(data) : JSON.stringify(data, null, 2);
  const filename = 'projet_metre_'+(includePdf?'complet_':'')+new Date().toISOString().slice(0,10)+'.json';
  const blob = new Blob([json], {type:'application/json'});

  const wroteToWorkDir = await writeFileToWorkDir(filename, blob);
  if(wroteToWorkDir){
    toast('Projet enregistré dans "'+runtime.workDirHandle.name+'/'+filename+'"'+(includePdf?' (avec les plans PDF).':'.'));
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  toast(includePdf
    ? 'Projet enregistré avec les plans PDF inclus (fichier autonome).'
    : 'Projet enregistré (les PDF ne sont pas inclus — pensez à les garder à portée de main).');
}
$('#btnSave').addEventListener('click', ()=>{
  if(!state.plans.length){ doSaveProject(false); return; }
  $('#modalSaveOptions').classList.add('show');
});
$('#saveOptionsCancel').addEventListener('click', ()=>{ $('#modalSaveOptions').classList.remove('show'); });
$('#saveWithoutPdf').addEventListener('click', ()=>{ $('#modalSaveOptions').classList.remove('show'); doSaveProject(false); });
$('#saveWithPdf').addEventListener('click', ()=>{ $('#modalSaveOptions').classList.remove('show'); doSaveProject(true); });

$('#btnLoad').addEventListener('click', ()=>{ $('#modalLoad').classList.add('show'); });
$('#loadCancel').addEventListener('click', ()=>{ $('#modalLoad').classList.remove('show'); });
$('#loadFileInput').addEventListener('change', async (e)=>{
  const file = e.target.files[0]; if(!file) return;
  if(!confirmOverwriteIfNeeded()){ e.target.value=''; return; }
  try{
    const text = await file.text();
    const data = JSON.parse(text);
    await applySaveData(data);
    $('#modalLoad').classList.remove('show');
    const planNote = data.planFiles && Object.keys(data.planFiles).length
      ? ' Les plans PDF inclus dans la sauvegarde ont été rechargés automatiquement.'
      : ' Rechargez les PDF de même nom pour retrouver les étalonnages.';
    toast('Projet chargé : '+state.measures.length+' mesure(s).'+planNote);
  }catch(err){
    console.error(err); toast('Fichier de projet invalide.');
  }
  e.target.value='';
});

// ---- Sauvegarde silencieuse (localStorage) : restauration au démarrage ----
(function initAutosaveRestore(){
  let saved = null;
  try{
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if(raw) saved = JSON.parse(raw);
  }catch(err){ console.error('Lecture autosave impossible', err); }
  if(!saved || !((saved.measures&&saved.measures.length) || (saved.annotations&&saved.annotations.length))) return;
  const when = saved.savedAt ? new Date(saved.savedAt).toLocaleString() : '';
  $('#autosaveBannerText').textContent = 'Une sauvegarde automatique du '+when+' a été trouvée ('+(saved.measures||[]).length+' mesure(s)).';
  $('#autosaveBanner').style.display = 'flex';
  $('#autosaveRestore').addEventListener('click', async ()=>{
    if(!confirmOverwriteIfNeeded()) return;
    await applySaveData(saved);
    $('#autosaveBanner').style.display = 'none';
    toast('Sauvegarde automatique restaurée. Rechargez les PDF de même nom pour retrouver les étalonnages.');
  });
  $('#autosaveDismiss').addEventListener('click', ()=>{
    $('#autosaveBanner').style.display = 'none';
  });
})();

// ============================================================
// ANNULER / RÉTABLIR (Ctrl+Z / Ctrl+Maj+Z ou Ctrl+Y)
// ============================================================
// Historique par instantané des données du métré (mesures, annotations, couleurs/formes,
// chapitres) : chaque action qui les modifie capture d'abord l'état précédent. Plus simple et
// plus fiable à maintenir qu'un historique d'actions typées, vu le nombre d'endroits qui
// touchent ces données. Les plans PDF eux-mêmes (import/suppression) ne sont pas couverts.
const UNDO_LIMIT = 50;
let undoStack = [];
let redoStack = [];
let restoringSnapshot = false; // évite de ré-empiler un snapshot pendant une restauration

function snapshotDoc(){
  return {
    measures: state.measures,
    annotations: state.annotations,
    designationColors: state.designationColors,
    designationShapes: state.designationShapes,
    designationCoefs: state.designationCoefs,
    chapterEnabled: state.chapterEnabled,
    chapterLocked: state.chapterLocked,
    customChapters: state.customChapters
  };
}
function restoreDoc(snap){
  state.measures = snap.measures;
  state.annotations = snap.annotations;
  state.designationColors = snap.designationColors;
  state.designationShapes = snap.designationShapes;
  state.designationCoefs = snap.designationCoefs;
  state.chapterEnabled = snap.chapterEnabled;
  state.chapterLocked = snap.chapterLocked || {};
  state.customChapters = snap.customChapters;
}
function updateUndoRedoButtons(){
  const bu = $('#btnUndo'), br = $('#btnRedo');
  if(bu) bu.disabled = !undoStack.length;
  if(br) br.disabled = !redoStack.length;
}
// À appeler juste AVANT toute mutation de state.measures/annotations/designationColors/
// designationShapes/chapterEnabled/customChapters, pour pouvoir revenir en arrière. Le libellé
// décrit l'action qui va être faite (affiché dans le panneau Historique et les toasts annuler/
// rétablir) ; un libellé générique est utilisé si omis.
function pushUndoSnapshot(label){
  if(restoringSnapshot) return;
  undoStack.push({ data: JSON.stringify(snapshotDoc()), label: label||'Modification', time: Date.now() });
  if(undoStack.length > UNDO_LIMIT) undoStack.shift();
  redoStack = [];
  updateUndoRedoButtons();
  renderHistoryPanel();
}
// silent : n'affiche pas le toast — utilisé pour enchaîner plusieurs annulations d'un coup
// depuis le panneau Historique, où un seul toast récapitulatif est affiché à la fin.
function doUndo(silent){
  if(!undoStack.length){ if(!silent) toast('Rien à annuler.'); return; }
  restoringSnapshot = true;
  const entry = undoStack.pop();
  redoStack.push({ data: JSON.stringify(snapshotDoc()), label: entry.label, time: entry.time });
  restoreDoc(JSON.parse(entry.data));
  restoringSnapshot = false;
  renderTables(); renderOverlay(); renderChapitreSelect();
  updateUndoRedoButtons();
  renderHistoryPanel();
  if(!silent) toast('Annulé : '+entry.label);
}
function doRedo(silent){
  if(!redoStack.length){ if(!silent) toast('Rien à rétablir.'); return; }
  restoringSnapshot = true;
  const entry = redoStack.pop();
  undoStack.push({ data: JSON.stringify(snapshotDoc()), label: entry.label, time: entry.time });
  restoreDoc(JSON.parse(entry.data));
  restoringSnapshot = false;
  renderTables(); renderOverlay(); renderChapitreSelect();
  updateUndoRedoButtons();
  renderHistoryPanel();
  if(!silent) toast('Rétabli : '+entry.label);
}
$('#btnUndo').addEventListener('click', ()=>doUndo());
$('#btnRedo').addEventListener('click', ()=>doRedo());

// ---- Panneau Historique : liste des dernières actions (annulables directement en un clic) ----
function fmtHistTime(ts){
  return new Date(ts).toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit', second:'2-digit'});
}
function renderHistoryPanel(){
  const pop = $('#historyPopover'); if(!pop) return;
  if(!undoStack.length && !redoStack.length){
    pop.innerHTML = '<div class="hist-empty">Aucune action pour le moment.</div>';
    return;
  }
  let html = '';
  if(undoStack.length){
    html += '<div class="hist-hdr">Actions récentes — cliquer pour y revenir</div>';
    for(let i=undoStack.length-1;i>=0;i--){
      const entry = undoStack[i];
      const stepsBack = undoStack.length-i;
      html += '<div class="hist-row" data-steps="'+stepsBack+'" data-label="'+escapeAttr(entry.label)+'"><span>'+escapeHtml(entry.label)+'</span><span class="hist-time">'+fmtHistTime(entry.time)+'</span></div>';
    }
  }
  if(redoStack.length){
    html += '<div class="hist-hdr">À rétablir</div>';
    for(let i=redoStack.length-1;i>=0;i--){
      const entry = redoStack[i];
      html += '<div class="hist-row hist-redo"><span>'+escapeHtml(entry.label)+'</span><span class="hist-time">'+fmtHistTime(entry.time)+'</span></div>';
    }
  }
  pop.innerHTML = html;
  $$('#historyPopover .hist-row[data-steps]').forEach(row=>{
    row.addEventListener('click', ()=>{
      const steps = parseInt(row.dataset.steps, 10);
      for(let i=0;i<steps;i++) doUndo(true);
      toast('Retour à l’état avant : '+row.dataset.label);
      pop.style.display = 'none';
    });
  });
}
$('#btnHistory').addEventListener('click', (e)=>{
  e.stopPropagation();
  renderHistoryPanel();
  const pop = $('#historyPopover');
  const willOpen = pop.style.display !== 'flex';
  if(willOpen){
    const rect = e.currentTarget.getBoundingClientRect();
    pop.style.left = Math.min(rect.left, window.innerWidth-306)+'px';
    pop.style.top = (rect.bottom+4)+'px';
  }
  pop.style.display = willOpen ? 'flex' : 'none';
});
document.addEventListener('click', (e)=>{
  if(!e.target.closest('#historyPopover') && !e.target.closest('#btnHistory')){
    $('#historyPopover').style.display = 'none';
  }
});

// ============================================================
// DÉTECTION DE MESURES EN DOUBLE — repère les paires de mesures de même désignation/type sur le
// même plan/page dont les points sont très proches (double-clic accidentel probable). Purement
// indicatif : ne supprime rien automatiquement, l'utilisateur navigue vers chacune pour décider.
// ============================================================
function centroidOfPoints(pts){
  let cx=0, cy=0; pts.forEach(p=>{ cx+=p.x; cy+=p.y; }); return { x: cx/pts.length, y: cy/pts.length };
}
function findPotentialDuplicates(){
  const dupes = [];
  for(let i=0;i<state.measures.length;i++){
    for(let j=i+1;j<state.measures.length;j++){
      const a = state.measures[i], b = state.measures[j];
      if(a.designation!==b.designation || a.type!==b.type || a.planId!==b.planId || a.page!==b.page) continue;
      if(!a.points.length || !b.points.length) continue;
      const ca = centroidOfPoints(a.points), cb = centroidOfPoints(b.points);
      const plan = state.plans.find(p=>p.id===a.planId);
      const calib = plan ? plan.calib[a.page] : null;
      const tolUnits = calib ? (0.5/calib) : 5; // ~0.5 m si étalonné, sinon tolérance brute
      if(Math.hypot(ca.x-cb.x, ca.y-cb.y) <= tolUnits) dupes.push({a, b});
    }
  }
  return dupes;
}
function renderDuplicatesPanel(){
  const pop = $('#duplicatesPopover'); if(!pop) return;
  const dupes = findPotentialDuplicates();
  if(!dupes.length){ pop.innerHTML = '<div class="hist-empty">Aucun doublon potentiel détecté.</div>'; return; }
  pop.innerHTML = '<div class="hist-hdr">'+dupes.length+' doublon(s) potentiel(s) — même désignation, points très proches</div>'+
    dupes.map(d=>
      '<div class="hist-row" style="align-items:center;">'+
        '<span>'+escapeHtml(d.a.designation)+' ('+fmtNum(d.a.qty*d.a.coef)+' / '+fmtNum(d.b.qty*d.b.coef)+' '+escapeHtml(d.a.unit)+')</span>'+
        '<span style="display:flex; gap:4px; flex-shrink:0;"><button class="small dup-goto" data-id="'+d.a.id+'">Voir 1</button><button class="small dup-goto" data-id="'+d.b.id+'">Voir 2</button></span>'+
      '</div>'
    ).join('');
  $$('#duplicatesPopover .dup-goto').forEach(btn=>{
    btn.addEventListener('click', (e)=>{
      e.stopPropagation();
      const m = state.measures.find(x=>x.id===btn.dataset.id);
      if(m){ goToMeasure(m); $('#duplicatesPopover').style.display = 'none'; }
    });
  });
}
$('#btnDuplicates').addEventListener('click', (e)=>{
  e.stopPropagation();
  renderDuplicatesPanel();
  const pop = $('#duplicatesPopover');
  const willOpen = pop.style.display !== 'flex';
  if(willOpen){
    const rect = e.currentTarget.getBoundingClientRect();
    pop.style.left = Math.min(rect.left, window.innerWidth-306)+'px';
    pop.style.top = (rect.bottom+4)+'px';
  }
  pop.style.display = willOpen ? 'flex' : 'none';
});
document.addEventListener('click', (e)=>{
  if(!e.target.closest('#duplicatesPopover') && !e.target.closest('#btnDuplicates')){
    $('#duplicatesPopover').style.display = 'none';
  }
});

document.addEventListener('keydown', (e)=>{
  const ae = document.activeElement;
  const isEditable = ae && (ae.tagName==='INPUT' || ae.tagName==='TEXTAREA' || ae.isContentEditable);
  if(isEditable) return;
  if(!(e.ctrlKey || e.metaKey)) return;
  if(e.key==='z' || e.key==='Z'){
    e.preventDefault();
    if(e.shiftKey) doRedo(); else doUndo();
  } else if(e.key==='y' || e.key==='Y'){
    e.preventDefault();
    doRedo();
  }
});

// ============================================================
// RACCOURCIS CLAVIER
// ============================================================
// Échap : ferme la fenêtre modale ouverte, sinon annule le tracé/comptage en cours.
// Entrée : valide les champs à saisie unique des fenêtres modales (étalonnage, nouveau
// chapitre) — le texte d'annotation reste sur Entrée = retour à la ligne, volontairement.
const MODAL_CANCEL_BTN = {
  modalNewChapitre: 'newChapitreCancel',
  modalAnnotation: 'annotCancel',
  modalCalib: 'calibCancel',
  modalVolumeHauteur: 'volumeHauteurCancel',
  modalLoad: 'loadCancel',
  modalExportPdf: 'exportPdfCancel',
  modalSaveOptions: 'saveOptionsCancel',
  modalPlanNiveau: 'planNiveauSkip',
  modalShortcuts: 'shortcutsClose'
};
document.addEventListener('keydown', (e)=>{
  if(e.key !== 'Escape') return;
  const openModal = $$('.modal-bg.show')[0];
  if(openModal){
    const btnId = MODAL_CANCEL_BTN[openModal.id];
    if(btnId) $('#'+btnId).click();
    return;
  }
  $('#measurePopover').style.display = 'none';
  $('#colorPopover').style.display = 'none';
  if(runtime.selectedAnnotationId){ runtime.selectedAnnotationId = null; renderOverlay(); }
  if(runtime.tempPoints.length || runtime.comptageSessions.size){
    cancelCurrentMeasureUI();
  }
});
$('#calibDist').addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); $('#calibOk').click(); } });
$('#volumeHauteurInput').addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); $('#volumeHauteurOk').click(); } });
$('#newChapitreInput').addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); $('#newChapitreOk').click(); } });

// "?" affiche l'aide-mémoire des raccourcis clavier (convention courante — Gmail, Slack, GitHub…)
$('#btnShortcuts').addEventListener('click', ()=>{ $('#modalShortcuts').classList.add('show'); });
$('#shortcutsClose').addEventListener('click', ()=>{ $('#modalShortcuts').classList.remove('show'); });
document.addEventListener('keydown', (e)=>{
  if(e.key !== '?') return;
  const ae = document.activeElement;
  const isEditable = ae && (ae.tagName==='INPUT' || ae.tagName==='TEXTAREA' || ae.isContentEditable);
  if(isEditable) return;
  e.preventDefault();
  $('#modalShortcuts').classList.toggle('show');
});

// ============================================================
// PANNEAU FLOTTANT (outil de mesure + poste en cours)
// ============================================================
// Déplaçable (glisser la barre de titre) et repliable ; position et état repliés mémorisés
// dans ce navigateur (pas dans le fichier projet — c'est une préférence d'affichage locale).
const FLOATING_PANEL_POS_KEY = 'metre_cvc_plb_floating_panel_v1';
(function initFloatingPanel(){
  const panel = $('#floatingPanel');
  const header = $('#floatingPanelHeader');
  const collapseBtn = $('#floatingPanelCollapse');

  function clampToViewport(left, top){
    const rect = panel.getBoundingClientRect();
    const maxLeft = Math.max(window.innerWidth - rect.width, 0);
    const maxTop = Math.max(window.innerHeight - 36, 0);
    return { left: Math.min(Math.max(left, 0), maxLeft), top: Math.min(Math.max(top, 0), maxTop) };
  }
  function applyPosition(left, top){
    panel.style.left = left+'px';
    panel.style.top = top+'px';
    panel.style.right = 'auto';
  }
  function savePanelPrefs(){
    try{
      localStorage.setItem(FLOATING_PANEL_POS_KEY, JSON.stringify({
        left: panel.style.left ? parseFloat(panel.style.left) : null,
        top: panel.style.top ? parseFloat(panel.style.top) : null,
        collapsed: panel.classList.contains('collapsed')
      }));
    }catch(err){ /* localStorage indisponible : la préférence ne sera simplement pas retenue */ }
  }

  let saved = null;
  try{
    const raw = localStorage.getItem(FLOATING_PANEL_POS_KEY);
    if(raw) saved = JSON.parse(raw);
  }catch(err){}
  if(saved && typeof saved.left==='number' && typeof saved.top==='number'){
    const c = clampToViewport(saved.left, saved.top);
    applyPosition(c.left, c.top);
  }
  // Replié par défaut au tout premier lancement (aucune préférence encore enregistrée) : la
  // barre latérale, la zone plan et le panneau de droite occupent déjà tout l'écran, donc
  // n'importe quelle position par défaut du panneau flottant en recouvrirait forcément un bout.
  // Replié, il ne gêne personne ; l'utilisateur le déploie et le place où il veut en un clic,
  // et ce choix (déployé + position) est ensuite mémorisé pour la prochaine fois.
  if(!saved || saved.collapsed !== false){
    panel.classList.add('collapsed');
    collapseBtn.textContent = '▸';
  }

  let dragState = null;
  header.addEventListener('mousedown', (evt)=>{
    if(evt.target===collapseBtn) return;
    const rect = panel.getBoundingClientRect();
    dragState = { startX: evt.clientX, startY: evt.clientY, origLeft: rect.left, origTop: rect.top };
    evt.preventDefault();
  });
  window.addEventListener('mousemove', (evt)=>{
    if(!dragState) return;
    const c = clampToViewport(dragState.origLeft + (evt.clientX-dragState.startX), dragState.origTop + (evt.clientY-dragState.startY));
    applyPosition(c.left, c.top);
  });
  window.addEventListener('mouseup', ()=>{
    if(dragState){ dragState = null; savePanelPrefs(); }
  });
  // Double-clic sur la barre de titre : remet le panneau à sa position par défaut, au cas où
  // il aurait été déplacé quelque part de gênant (par-dessus la barre latérale, hors écran...).
  header.addEventListener('dblclick', ()=>{
    panel.style.left = ''; panel.style.top = ''; panel.style.right = '';
    savePanelPrefs();
  });
  // Garde le panneau visible si la fenêtre est redimensionnée après un déplacement manuel
  window.addEventListener('resize', ()=>{
    const rect = panel.getBoundingClientRect();
    const c = clampToViewport(rect.left, rect.top);
    if(panel.style.left) applyPosition(c.left, c.top);
  });

  collapseBtn.addEventListener('click', ()=>{
    panel.classList.toggle('collapsed');
    collapseBtn.textContent = panel.classList.contains('collapsed') ? '▸' : '▾';
    savePanelPrefs();
  });
})();

// ============================================================
// INIT
// ============================================================
// Blocs de la barre latérale repliables/dépliables au clic sur leur titre
$$('.block > h3').forEach(h=>{
  h.addEventListener('click', ()=>{ h.parentElement.classList.toggle('collapsed'); });
});

renderPlanList(); renderTables(); updateCalibStatus(); updateDrawStatus(); renderChapitreSelect(); renderColorPicker(); renderShapePicker(); renderLineStylePicker(); updateUndoRedoButtons();
})();
