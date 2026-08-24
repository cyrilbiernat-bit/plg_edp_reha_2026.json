#!/usr/bin/env node
/*
 * Test de bout en bout du moteur JS (web/src/reconciliation.js), exécuté
 * dans un bac à sable imitant un navigateur (sans `require`/`module`, pour
 * s'assurer que le code fonctionne bien tel qu'il tournera réellement dans
 * la page HTML).
 *
 * Usage : node web/tests/test_reconciliation.js
 */

"use strict";

var fs = require("fs");
var path = require("path");
var vm = require("vm");

function loadInBrowserLikeSandbox() {
  var sandbox = {};
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  var vendorCode = fs.readFileSync(path.join(__dirname, "..", "vendor", "xlsx.bundle.js"), "utf8");
  vm.runInContext(vendorCode, sandbox, { filename: "xlsx.bundle.js" });

  var appCode = fs.readFileSync(path.join(__dirname, "..", "src", "js", "reconciliation.js"), "utf8");
  vm.runInContext(appCode, sandbox, { filename: "reconciliation.js" });

  return sandbox;
}

var sandbox = loadInBrowserLikeSandbox();
var XLSX = sandbox.XLSX;
var Rapprochement = sandbox.RapprochementCleviaDpgf;

if (!XLSX || !Rapprochement) {
  console.error("Echec du chargement du bac à sable (XLSX ou RapprochementCleviaDpgf manquant).");
  process.exit(1);
}

var failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

// ---------------------------------------------------------------------
// Construction du classeur de démonstration (miroir du test Python)
// ---------------------------------------------------------------------

function buildDemoWorkbook() {
  var wb = XLSX.utils.book_new();

  var wsClevia = XLSX.utils.aoa_to_sheet([
    ["Ref", "Désignation", "Unité", "Quantité", "Prix U."],
    ["1", "Tube cuivre 22mm", "m", 100, 12.5],
    ["2", "  Vanne d'arrêt  1/2\"  ", "u", 5, 45.0],
    ["3", "Radiateur acier 1000W", "u", 8, 210.0],
    ["4", "Coude PVC 32mm", "u", 20, 3.2],
    ["5", "Coude PVC 32mm", "u", 15, 3.2],
    ["6", "Pompe de relevage", "u", 2, 350.0],
  ]);
  XLSX.utils.book_append_sheet(wb, wsClevia, "CLEVIA");

  var wsDpgf = {};
  function setStr(addr, v) {
    wsDpgf[addr] = { t: "s", v: v };
  }
  function setNum(addr, v) {
    wsDpgf[addr] = { t: "n", v: v };
  }
  function setFormula(addr, f) {
    wsDpgf[addr] = { t: "n", f: f, v: 0 };
  }

  setStr("E1", "Désignation");
  setStr("P1", "Quantité");
  setStr("Q1", "Prix U.");

  function dataRow(row, designation, qty, prix, montantRow, unite, lot, chapitre, code) {
    setStr("E" + row, designation);
    if (unite !== undefined) setStr("F" + row, unite);
    if (lot !== undefined) setStr("G" + row, lot);
    if (chapitre !== undefined) setStr("H" + row, chapitre);
    if (code !== undefined) setStr("I" + row, code);
    setNum("P" + row, qty);
    setNum("Q" + row, prix);
    setFormula("R" + row, "P" + montantRow + "*Q" + montantRow);
  }

  dataRow(2, "Tube cuivre 22mm", 80, 12.0, 2, "u", "Lot 1", "Chap A", "ART-002");
  dataRow(3, "VANNE D'ARRÊT 1/2\"", 4, 40.0, 3, "u", "Lot 1", "Chap A", "ART-003");
  dataRow(4, "Coude PVC 32mm", 10, 3.0, 4, "u", "Lot 2", "Chap B", "ART-004");
  dataRow(5, "Coude PVC 32mm", 12, 3.0, 5, "u", "Lot 2", "Chap B", "ART-005");

  setStr("E6", "SOUS-TOTAL");
  setFormula("R6", "SUM(R2:R5)");

  setStr("E8", "TOTAL GENERAL");
  setFormula("R8", "DPGF!R6");

  wsDpgf["!ref"] = "A1:R8";
  wsDpgf["!cols"] = [];
  wsDpgf["!cols"][4] = { wch: 42 };

  XLSX.utils.book_append_sheet(wb, wsDpgf, "DPGF");
  return wb;
}

var wb = buildDemoWorkbook();
var result = Rapprochement.runReconciliation(wb, { onLog: function (msg) { console.log(msg); } });

check(result.matches.length === 4, "attendu 4 lignes mises à jour, obtenu " + result.matches.length);
check(result.inserted.length === 2, "attendu 2 lignes insérées, obtenu " + result.inserted.length);
check(result.duplicates.length === 1, "attendu 1 doublon détecté, obtenu " + result.duplicates.length);

var ws = wb.Sheets["DPGF"];
function cellVal(addr) {
  var c = ws[addr];
  return c ? c.v : undefined;
}
function cellFormula(addr) {
  var c = ws[addr];
  return c ? c.f : undefined;
}

check(Rapprochement.normalize(cellVal("E2")) === Rapprochement.normalize("Tube cuivre 22mm") && cellVal("P2") === 100 && cellVal("Q2") === 12.5, "maj Tube cuivre incorrecte");
check(cellVal("P3") === 5 && cellVal("Q3") === 45.0, "maj Vanne incorrecte");
check(Rapprochement.normalize(cellVal("E4")) === Rapprochement.normalize("Radiateur acier 1000W") && cellVal("P4") === 8 && cellVal("Q4") === 210.0, "insertion Radiateur incorrecte : " + cellVal("E4"));
check(cellVal("P5") === 20 && cellVal("Q5") === 3.2, "maj Coude PVC #1 incorrecte");
check(cellVal("P6") === 15 && cellVal("Q6") === 3.2, "maj Coude PVC #2 incorrecte");
check(Rapprochement.normalize(cellVal("E7")) === Rapprochement.normalize("Pompe de relevage"), "insertion Pompe incorrecte : " + cellVal("E7"));

// Styles rouges sur les lignes insérées (E4 et E7)
["E4", "P4", "Q4", "E7", "P7", "Q7"].forEach(function (addr) {
  var cell = ws[addr];
  check(cell && cell.s && cell.s.font && cell.s.font.color && cell.s.font.color.rgb === Rapprochement.RED_FONT_RGB, "style rouge manquant sur " + addr);
  check(cell && cell.s && cell.s.fill && cell.s.fill.fgColor && cell.s.fill.fgColor.rgb === Rapprochement.RED_FILL_RGB, "fond rouge manquant sur " + addr);
});

// Formule ligne à ligne copiée/traduite pour les lignes insérées
check(cellFormula("R4") === "P4*Q4", "formule ligne-à-ligne incorrecte pour la ligne insérée 4 : " + cellFormula("R4"));
check(cellFormula("R7") === "P7*Q7", "formule ligne-à-ligne incorrecte pour la ligne insérée 7 : " + cellFormula("R7"));

// Sous-total élargi (E8 est désormais la ligne SOUS-TOTAL après l'insertion
// des lignes 4 et 7 -> décalage de +2 par rapport à l'original E6)
var subtotalRow = null;
for (var r = 1; r <= 20; r++) {
  if (cellVal("E" + r) === "SOUS-TOTAL") {
    subtotalRow = r;
    break;
  }
}
check(subtotalRow === 8, "ligne SOUS-TOTAL attendue en 8, trouvée en " + subtotalRow);
check(cellFormula("R" + subtotalRow) === "SUM(R2:R6)", "formule sous-total non décalée correctement : " + cellFormula("R" + subtotalRow));

var totalRow = null;
for (var r2 = 1; r2 <= 20; r2++) {
  if (cellVal("E" + r2) === "TOTAL GENERAL") {
    totalRow = r2;
    break;
  }
}
check(totalRow !== null, "ligne TOTAL GENERAL introuvable");
if (totalRow !== null && subtotalRow !== null) {
  check(cellFormula("R" + totalRow) === "DPGF!R" + subtotalRow, "référence de feuille non décalée correctement : " + cellFormula("R" + totalRow));
}

// Colonnes de contexte F/G/H/I : les lignes insérées doivent reprendre les
// valeurs de la ligne voisine (unité, lot, chapitre, code article).
function contextOf(row) {
  return [cellVal("F" + row), cellVal("G" + row), cellVal("H" + row), cellVal("I" + row)];
}
check(
  JSON.stringify(contextOf(4)) === JSON.stringify(["u", "Lot 1", "Chap A", "ART-003"]),
  "contexte F/G/H/I non recopié pour la ligne insérée Radiateur (4) : " + JSON.stringify(contextOf(4))
);
check(
  JSON.stringify(contextOf(7)) === JSON.stringify(["u", "Lot 2", "Chap B", "ART-005"]),
  "contexte F/G/H/I non recopié pour la ligne insérée Pompe (7) : " + JSON.stringify(contextOf(7))
);
check(
  JSON.stringify(contextOf(2)) === JSON.stringify(["u", "Lot 1", "Chap A", "ART-002"]),
  "contexte altéré pour la ligne 2 : " + JSON.stringify(contextOf(2))
);
check(
  JSON.stringify(contextOf(5)) === JSON.stringify(["u", "Lot 2", "Chap B", "ART-004"]),
  "contexte altéré pour la ligne 5 : " + JSON.stringify(contextOf(5))
);

// Rapport_Ecarts
check(wb.SheetNames.indexOf("Rapport_Ecarts") !== -1, "onglet Rapport_Ecarts manquant");
var wsRep = wb.Sheets["Rapport_Ecarts"];
var contextHeaderCount = 0;
Object.keys(wsRep).forEach(function (addr) {
  if (addr[0] === "!") return;
  if (wsRep[addr].v === "DPGF colonne F (contexte)") contextHeaderCount += 1;
});
check(contextHeaderCount === 2, "en-tête 'DPGF colonne F (contexte)' attendu 2 fois (maj + ajout) dans le rapport, trouvé " + contextHeaderCount);

// Largeur de colonne conservée
check(ws["!cols"] && ws["!cols"][4] && ws["!cols"][4].wch === 42, "largeur de colonne E non conservée");

// Le classeur doit pouvoir être ré-écrit sans erreur (round-trip complet)
try {
  var out = XLSX.write(wb, { type: "buffer", bookType: "xlsx", cellStyles: true });
  check(out && out.length > 0, "l'écriture du classeur de sortie a produit un buffer vide");
  fs.writeFileSync(path.join(__dirname, "_demo_output.xlsx"), out);
} catch (e) {
  failures.push("échec de l'écriture du classeur final : " + e.message);
}

if (failures.length) {
  console.log("ECHECS :");
  failures.forEach(function (f) {
    console.log("  - " + f);
  });
  process.exit(1);
}

console.log("Tous les contrôles sont passés avec succès.");
console.log("Fichier de sortie généré : " + path.join(__dirname, "_demo_output.xlsx"));
