/*
 * Rapprochement automatisé CLEVIA -> DPGF (moteur, sans dépendance au DOM)
 * ==========================================================================
 *
 * Portage JavaScript du script Python `rapprocher_clevia_dpgf.py`, pour une
 * exécution 100% dans le navigateur (aucun envoi du fichier à un serveur).
 *
 * Dépend uniquement de la bibliothèque globale `XLSX` (fournie par
 * `vendor/xlsx.bundle.js`, un fork de SheetJS avec écriture des styles de
 * cellule -- la version communautaire officielle ne sait pas écrire les
 * styles). Ce fichier ne touche pas au DOM : il est utilisable aussi bien
 * dans la page web que dans un test Node (voir web/tests/).
 */

(function (global) {
  "use strict";

  var RED_FONT_RGB = "FFCC0000";
  var RED_FILL_RGB = "FFFDE0E0"; // fond rouge clair
  var REPORT_HEADER_FILL_RGB = "FFDDEBF7";

  // -------------------------------------------------------------------
  // Normalisation
  // -------------------------------------------------------------------

  // Espaces "exotiques" unicode (insécable, cadratin, etc.) -> espace simple
  var SPACE_VARIANTS_RE = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
  // Caractères invisibles usuels (contrôle, marques de largeur nulle, BOM...)
  var INVISIBLE_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

  function normalize(text) {
    if (text === null || text === undefined) return "";
    var s = String(text);
    s = s.replace(INVISIBLE_RE, "");
    s = s.replace(SPACE_VARIANTS_RE, " ");
    s = s.replace(/\s+/g, " ");
    s = s.trim();
    return s.toLocaleLowerCase();
  }

  // -------------------------------------------------------------------
  // Utilitaires colonnes / cellules (1-indexé, comme dans le classeur)
  // -------------------------------------------------------------------

  function colLetterToIndex(letter) {
    return XLSX.utils.decode_col(letter) + 1;
  }

  function colIndexToLetter(index1) {
    return XLSX.utils.encode_col(index1 - 1);
  }

  function cellAddr(row1, col1) {
    return XLSX.utils.encode_cell({ r: row1 - 1, c: col1 - 1 });
  }

  function sheetMaxRow(ws) {
    if (!ws["!ref"]) return 0;
    return XLSX.utils.decode_range(ws["!ref"]).e.r + 1;
  }

  function sheetMaxCol(ws) {
    if (!ws["!ref"]) return 0;
    return XLSX.utils.decode_range(ws["!ref"]).e.c + 1;
  }

  function getCellValue(ws, row1, col1) {
    var cell = ws[cellAddr(row1, col1)];
    return cell ? cell.v : undefined;
  }

  // -------------------------------------------------------------------
  // Lecture des onglets
  // -------------------------------------------------------------------

  function readSourceRows(ws, headerRow, colDesignation, colQuantite, colPrix) {
    var colD = colLetterToIndex(colDesignation);
    var colQ = colLetterToIndex(colQuantite);
    var colP = colLetterToIndex(colPrix);
    var maxRow = sheetMaxRow(ws);
    var rows = [];
    for (var r = headerRow + 1; r <= maxRow; r++) {
      var raw = getCellValue(ws, r, colD);
      var norm = normalize(raw);
      if (!norm) continue;
      rows.push({
        row: r,
        designationRaw: String(raw),
        designationNorm: norm,
        quantite: getCellValue(ws, r, colQ),
        prix: getCellValue(ws, r, colP),
      });
    }
    return rows;
  }

  function readTargetIndex(ws, headerRow, colDesignation) {
    var colD = colLetterToIndex(colDesignation);
    var maxRow = sheetMaxRow(ws);
    var index = {};
    for (var r = headerRow + 1; r <= maxRow; r++) {
      var raw = getCellValue(ws, r, colD);
      var norm = normalize(raw);
      if (!norm) continue;
      if (!index[norm]) index[norm] = [];
      index[norm].push(r);
    }
    return index;
  }

  // -------------------------------------------------------------------
  // Rapprochement
  // -------------------------------------------------------------------

  function reconcile(sourceRows, targetIndex, firstTargetDataRow) {
    var matches = [];
    var duplicates = [];
    var inserted = [];
    var usedTargetRows = {};
    var lastAssignedRow = firstTargetDataRow - 1;
    var distinctDesignations = {};

    sourceRows.forEach(function (src) {
      distinctDesignations[src.designationNorm] = true;
    });

    sourceRows.forEach(function (src) {
      var all = targetIndex[src.designationNorm] || [];
      var candidates = all.filter(function (r) {
        return !usedTargetRows[r];
      });

      if (candidates.length === 0) {
        inserted.push({ source: src, anchorOldRow: lastAssignedRow, finalRow: 0, contextValues: {} });
        return;
      }

      var chosen;
      if (candidates.length === 1) {
        chosen = candidates[0];
      } else {
        var forward = candidates.filter(function (r) {
          return r >= lastAssignedRow;
        });
        chosen = forward.length ? Math.min.apply(null, forward) : Math.min.apply(null, candidates);
        duplicates.push({
          designationNorm: src.designationNorm,
          designationRaw: src.designationRaw,
          sourceRow: src.row,
          candidateRows: candidates.slice(),
          chosenRow: chosen,
          remark: forward.length
            ? "Choix de la ligne la plus proche (>= dernière ligne rapprochée) pour respecter l'ordre du bordereau."
            : "Aucune ligne candidate après la dernière ligne rapprochée : choix de la première occurrence disponible.",
        });
      }

      usedTargetRows[chosen] = true;
      matches.push({ source: src, targetRow: chosen, contextValues: {} });
      lastAssignedRow = chosen;
    });

    return {
      matches: matches,
      duplicates: duplicates,
      inserted: inserted,
      totalSourceRows: sourceRows.length,
      totalSourceDesignations: Object.keys(distinctDesignations).length,
    };
  }

  // -------------------------------------------------------------------
  // Plan d'insertion final
  // -------------------------------------------------------------------

  function buildInsertionPlan(inserted, maxOldRow) {
    var insertsAfter = {};
    inserted.forEach(function (item) {
      var key = item.anchorOldRow;
      if (!insertsAfter[key]) insertsAfter[key] = [];
      insertsAfter[key].push(item);
    });

    var oldToNew = {};
    var finalRow = 0;

    function flush(anchor) {
      (insertsAfter[anchor] || []).forEach(function (item) {
        finalRow += 1;
        item.finalRow = finalRow;
      });
    }

    flush(0);
    for (var oldRow = 1; oldRow <= maxOldRow; oldRow++) {
      finalRow += 1;
      oldToNew[oldRow] = finalRow;
      flush(oldRow);
    }

    return { oldToNew: oldToNew, insertsAfter: insertsAfter, totalFinalRows: finalRow };
  }

  // -------------------------------------------------------------------
  // Décalage (best effort) des références de lignes dans les formules
  // -------------------------------------------------------------------

  // Référence de cellule Excel, avec préfixe de feuille optionnel :
  //   ['Ma Feuille'!]$A$1  ou  DPGF!P10
  var CELL_REF_RE = /((?:'(?:[^']|'')+'|[A-Za-z_À-ÿ][A-Za-z0-9_.À-ÿ]*)!)?(\$?)([A-Z]{1,3})(\$?)(\d{1,7})/g;

  function splitOutsideStrings(formula) {
    var segments = [];
    var buf = "";
    var inString = false;
    for (var i = 0; i < formula.length; i++) {
      var ch = formula[i];
      if (ch === '"') {
        segments.push({ text: buf, inString: inString });
        buf = ch;
        inString = !inString;
        continue;
      }
      buf += ch;
    }
    if (buf) segments.push({ text: buf, inString: inString });
    return segments;
  }

  function shiftFormulaRowReferences(formula, currentSheetName, targetSheetName, oldToNew, maxOldRow) {
    if (!formula) return formula;
    var sameSheetImplicit = currentSheetName.toLocaleLowerCase() === targetSheetName.toLocaleLowerCase();

    function shiftSegment(segment) {
      return segment.replace(CELL_REF_RE, function (whole, prefix, absCol, col, absRow, rowStr) {
        var row = parseInt(rowStr, 10);
        var applies = false;
        if (prefix) {
          var sheetRef = prefix.slice(0, -1).replace(/^'|'$/g, "").replace(/''/g, "'");
          if (sheetRef.toLocaleLowerCase() === targetSheetName.toLocaleLowerCase()) applies = true;
        } else if (sameSheetImplicit) {
          applies = true;
        }
        if (!applies || row > maxOldRow || !(row in oldToNew)) return whole;
        var newRow = oldToNew[row];
        if (newRow === row) return whole;
        return (prefix || "") + absCol + col + absRow + newRow;
      });
    }

    return splitOutsideStrings(formula)
      .map(function (seg) {
        return seg.inString ? seg.text : shiftSegment(seg.text);
      })
      .join("");
  }

  function shiftAllFormulas(workbook, targetSheetName, oldToNew, maxOldRow) {
    var changed = 0;
    workbook.SheetNames.forEach(function (name) {
      var ws = workbook.Sheets[name];
      Object.keys(ws).forEach(function (addr) {
        if (addr[0] === "!") return;
        var cell = ws[addr];
        if (cell && typeof cell.f === "string") {
          var updated = shiftFormulaRowReferences(cell.f, name, targetSheetName, oldToNew, maxOldRow);
          if (updated !== cell.f) {
            cell.f = updated;
            changed += 1;
          }
        }
      });
    });
    return changed;
  }

  function shiftRangeRef(ref, sheetName, oldToNew, maxOldRow) {
    if (!ref) return ref;
    return shiftFormulaRowReferences(ref, sheetName, sheetName, oldToNew, maxOldRow);
  }

  // -------------------------------------------------------------------
  // Reconstruction de la feuille cible (insertions + mises à jour)
  // -------------------------------------------------------------------

  function cloneCell(cell) {
    if (!cell) return undefined;
    var copy = { t: cell.t, v: cell.v };
    if (cell.f !== undefined) copy.f = cell.f;
    if (cell.z !== undefined) copy.z = cell.z;
    if (cell.s !== undefined) copy.s = cell.s; // partagé (lecture seule)
    if (cell.w !== undefined) copy.w = cell.w;
    return copy;
  }

  function deepCloneStyle(style) {
    return style ? JSON.parse(JSON.stringify(style)) : {};
  }

  function withRedHighlight(style) {
    var s = deepCloneStyle(style);
    s.font = s.font || {};
    s.font.color = { rgb: RED_FONT_RGB };
    s.fill = { patternType: "solid", fgColor: { rgb: RED_FILL_RGB }, bgColor: { rgb: RED_FILL_RGB } };
    return s;
  }

  function translateFormulaByRowOffset(formula, colLetter, originRow, destRow) {
    // Traduction "façon copier/coller Excel" limitée aux références de
    // lignes relatives (suffisant pour les formules ligne à ligne d'un
    // bordereau, ex. montant = quantité * prix unitaire).
    var delta = destRow - originRow;
    if (delta === 0) return formula;
    return formula.replace(CELL_REF_RE, function (whole, prefix, absCol, col, absRow, rowStr) {
      if (prefix) return whole; // référence à une autre feuille : inchangée
      if (absRow === "$") return whole; // référence absolue : inchangée
      var row = parseInt(rowStr, 10) + delta;
      return absCol + col + absRow + row;
    });
  }

  function rebuildTargetSheet(workbook, targetSheetName, matches, insertsAfter, oldToNew, totalFinalRows, colDesignation, colQuantite, colPrix, maxCol, contextColumns, targetHeaderRow, onProgress) {
    var ws = workbook.Sheets[targetSheetName];
    var maxOldRow = sheetMaxRow(ws);
    var colD = colLetterToIndex(colDesignation);
    var colQ = colLetterToIndex(colQuantite);
    var colP = colLetterToIndex(colPrix);
    var contextCols = (contextColumns || [])
      .map(colLetterToIndex)
      .filter(function (c) {
        return c !== colD && c !== colQ && c !== colP;
      });

    var matchesByRow = {};
    matches.forEach(function (m) {
      matchesByRow[m.targetRow] = m;
    });

    var newToOld = {};
    Object.keys(oldToNew).forEach(function (oldRow) {
      newToOld[oldToNew[oldRow]] = parseInt(oldRow, 10);
    });

    var newWs = {};

    function writeOldRow(oldRow, dstRow) {
      var match = matchesByRow[oldRow];
      for (var col = 1; col <= maxCol; col++) {
        var srcCell = ws[cellAddr(oldRow, col)];
        if (!srcCell) continue;
        var dstCell = cloneCell(srcCell);
        newWs[cellAddr(dstRow, col)] = dstCell;
        if (match && contextCols.indexOf(col) !== -1) {
          match.contextValues[colIndexToLetter(col)] = srcCell.v;
        }
      }
      if (match) {
        setCellValue(newWs, dstRow, colQ, match.source.quantite);
        setCellValue(newWs, dstRow, colP, match.source.prix);
      }
    }

    function styleTemplateFor(finalRow) {
      var candidate = finalRow - 1;
      if (candidate >= 1) {
        if (candidate in newToOld) {
          var oldCandidate = newToOld[candidate];
          // La ligne d'en-tête n'a généralement aucune valeur de contexte
          // (F/G/H/I...) : mieux vaut chercher la prochaine ligne réelle.
          if (oldCandidate > targetHeaderRow) return { sheet: "old", row: oldCandidate };
        } else {
          return { sheet: "new", row: candidate };
        }
      }
      candidate = finalRow + 1;
      while (candidate <= totalFinalRows) {
        if (candidate in newToOld) return { sheet: "old", row: newToOld[candidate] };
        candidate += 1;
      }
      return null;
    }

    function writeNewRow(item) {
      var finalRow = item.finalRow;
      var tmpl = styleTemplateFor(finalRow);
      var tmplOriginRow = tmpl && tmpl.sheet === "old" ? oldToNew[tmpl.row] : tmpl ? tmpl.row : finalRow;

      for (var col = 1; col <= maxCol; col++) {
        var tmplCell = tmpl ? (tmpl.sheet === "old" ? ws[cellAddr(tmpl.row, col)] : newWs[cellAddr(tmpl.row, col)]) : undefined;
        if (!tmplCell) continue;
        var dstCell = cloneCell(tmplCell);
        if (dstCell.f !== undefined && col !== colD && col !== colQ && col !== colP) {
          dstCell.f = translateFormulaByRowOffset(dstCell.f, colIndexToLetter(col), tmplOriginRow, finalRow);
          delete dstCell.v;
        } else if (dstCell.f === undefined && contextCols.indexOf(col) !== -1) {
          // Colonne de contexte (unité, lot, chapitre...) : on recopie la
          // valeur telle quelle depuis la ligne voisine, pour rester
          // cohérent et permettre la comparaison.
          item.contextValues[colIndexToLetter(col)] = dstCell.v;
        }
        newWs[cellAddr(finalRow, col)] = dstCell;
      }

      setCellValue(newWs, finalRow, colD, item.source.designationRaw);
      setCellValue(newWs, finalRow, colQ, item.source.quantite);
      setCellValue(newWs, finalRow, colP, item.source.prix);

      for (var c = 1; c <= maxCol; c++) {
        var addr = cellAddr(finalRow, c);
        var cell = newWs[addr];
        if (!cell) {
          cell = { t: "z" };
          newWs[addr] = cell;
        }
        cell.s = withRedHighlight(cell.s);
      }
    }

    (insertsAfter[0] || []).forEach(writeNewRow);
    for (var oldRow = 1; oldRow <= maxOldRow; oldRow++) {
      writeOldRow(oldRow, oldToNew[oldRow]);
      (insertsAfter[oldRow] || []).forEach(writeNewRow);
      if (onProgress && oldRow % 2000 === 0) onProgress(oldRow, maxOldRow);
    }

    newWs["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: totalFinalRows - 1, c: maxCol - 1 } });

    if (ws["!cols"]) newWs["!cols"] = ws["!cols"].map(function (c) { return Object.assign({}, c); });

    if (ws["!rows"]) {
      var newRows = [];
      ws["!rows"].forEach(function (rowInfo, idx0) {
        if (!rowInfo) return;
        var oldRow1 = idx0 + 1;
        var newRow1 = oldToNew[oldRow1];
        if (newRow1 === undefined) return;
        newRows[newRow1 - 1] = Object.assign({}, rowInfo);
      });
      newWs["!rows"] = newRows;
    }

    if (ws["!merges"]) {
      newWs["!merges"] = ws["!merges"].map(function (m) {
        var startOld = m.s.r + 1;
        var endOld = m.e.r + 1;
        var startNew = oldToNew[startOld] !== undefined ? oldToNew[startOld] : startOld;
        var endNew = oldToNew[endOld] !== undefined ? oldToNew[endOld] : endOld;
        return { s: { r: startNew - 1, c: m.s.c }, e: { r: endNew - 1, c: m.e.c } };
      });
    }

    if (ws["!autofilter"] && ws["!autofilter"].ref) {
      newWs["!autofilter"] = { ref: shiftRangeRef(ws["!autofilter"].ref, targetSheetName, oldToNew, maxOldRow) };
    }

    var idx = workbook.SheetNames.indexOf(targetSheetName);
    workbook.Sheets[targetSheetName] = newWs;
    return newWs;
  }

  function setCellValue(ws, row1, col1, value) {
    var addr = cellAddr(row1, col1);
    var cell = ws[addr];
    if (!cell) {
      cell = {};
      ws[addr] = cell;
    }
    if (typeof value === "number") {
      cell.t = "n";
      cell.v = value;
    } else if (value === null || value === undefined) {
      cell.t = "z";
      delete cell.v;
    } else {
      cell.t = "s";
      cell.v = String(value);
    }
    delete cell.f;
    delete cell.w;
  }

  // -------------------------------------------------------------------
  // Onglet Rapport_Ecarts
  // -------------------------------------------------------------------

  function writeReportSheet(workbook, result, reportSheetName, sourceSheetName, targetSheetName, contextColumns) {
    contextColumns = contextColumns || [];
    var ws = {};
    var headerStyle = { font: { bold: true }, fill: { patternType: "solid", fgColor: { rgb: REPORT_HEADER_FILL_RGB } } };

    function setStr(row, col, text, style) {
      var addr = cellAddr(row, col);
      ws[addr] = { t: "s", v: String(text) };
      if (style) ws[addr].s = style;
    }
    function setNum(row, col, num, style) {
      var addr = cellAddr(row, col);
      ws[addr] = { t: "n", v: num };
      if (style) ws[addr].s = style;
    }
    function setAny(row, col, value, style) {
      if (typeof value === "number") setNum(row, col, value, style);
      else setStr(row, col, value === undefined || value === null ? "" : value, style);
    }

    var r = 1;
    setStr(r, 1, "Rapport d'écarts - Rapprochement CLEVIA -> DPGF", { font: { bold: true, sz: 14 } });
    r += 1;
    setStr(r, 1, "Généré le " + new Date().toLocaleString("fr-FR"));
    r += 1;
    setStr(r, 1, "Source : onglet " + sourceSheetName + " | Cible : onglet " + targetSheetName);
    r += 2;

    var stats = [
      ["Nombre total de lignes analysées (CLEVIA)", result.totalSourceRows],
      ["Nombre total de désignations distinctes (CLEVIA)", result.totalSourceDesignations],
      ["Nombre de lignes DPGF mises à jour", result.matches.length],
      ["Nombre de lignes ajoutées dans DPGF", result.inserted.length],
      ["Nombre de désignations non retrouvées dans DPGF", result.inserted.length],
      ["Nombre de doublons de désignation détectés", result.duplicates.length],
    ];
    setStr(r, 1, "Indicateur", headerStyle);
    setStr(r, 2, "Valeur", headerStyle);
    r += 1;
    stats.forEach(function (row) {
      setStr(r, 1, row[0]);
      setNum(r, 2, row[1]);
      r += 1;
    });

    var contextHeaders = contextColumns.map(function (c) {
      return "DPGF colonne " + c + " (contexte)";
    });

    function writeTable(title, headers, rowsIter) {
      r += 2;
      setStr(r, 1, title, { font: { bold: true, sz: 12 } });
      r += 1;
      headers.forEach(function (h, i) {
        setStr(r, i + 1, h, headerStyle);
      });
      r += 1;
      rowsIter.forEach(function (rowValues) {
        rowValues.forEach(function (v, i) {
          setAny(r, i + 1, v);
        });
        r += 1;
      });
    }

    var updatedRows = result.matches
      .slice()
      .sort(function (a, b) {
        return a.targetRow - b.targetRow;
      })
      .map(function (m) {
        var row = [m.source.row, m.source.designationRaw, m.source.quantite, m.source.prix, m.targetRow];
        contextColumns.forEach(function (c) {
          row.push(m.contextValues[c]);
        });
        return row;
      });

    var insertedRows = result.inserted
      .slice()
      .sort(function (a, b) {
        return a.finalRow - b.finalRow;
      })
      .map(function (item) {
        var row = [item.source.row, item.source.designationRaw, item.source.quantite, item.source.prix, item.finalRow];
        contextColumns.forEach(function (c) {
          row.push(item.contextValues[c]);
        });
        return row;
      });

    var duplicateRows = result.duplicates.map(function (dup) {
      return [dup.designationRaw, dup.sourceRow, dup.candidateRows.join(", "), dup.chosenRow, dup.remark];
    });

    writeTable(
      "Lignes mises à jour dans DPGF",
      ["Ligne CLEVIA", "Désignation", "Quantité", "Prix unitaire", "Ligne DPGF"].concat(contextHeaders),
      updatedRows
    );
    writeTable(
      "Lignes ajoutées dans DPGF",
      ["Ligne CLEVIA", "Désignation", "Quantité", "Prix unitaire", "Ligne DPGF insérée"].concat(contextHeaders),
      insertedRows
    );
    writeTable(
      "Doublons de désignation détectés",
      ["Désignation", "Ligne CLEVIA source", "Lignes DPGF candidates", "Ligne DPGF retenue", "Justification"],
      duplicateRows
    );

    var maxRow = r;
    var maxCol = 4 + contextColumns.length;
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(maxRow, 1) - 1, c: maxCol } });
    var cols = [{ wch: 16 }, { wch: 55 }, { wch: 12 }, { wch: 14 }, { wch: 16 }];
    contextColumns.forEach(function () {
      cols.push({ wch: 22 });
    });
    ws["!cols"] = cols;

    if (workbook.SheetNames.indexOf(reportSheetName) !== -1) {
      delete workbook.Sheets[reportSheetName];
    } else {
      workbook.SheetNames.push(reportSheetName);
    }
    workbook.Sheets[reportSheetName] = ws;
  }

  // -------------------------------------------------------------------
  // Orchestration
  // -------------------------------------------------------------------

  function runReconciliation(workbook, options) {
    var opts = Object.assign(
      {
        sourceSheet: "CLEVIA",
        targetSheet: "DPGF",
        sourceHeaderRow: 1,
        targetHeaderRow: 1,
        sourceColDesignation: "B",
        sourceColQuantite: "D",
        sourceColPrix: "E",
        targetColDesignation: "E",
        targetColQuantite: "P",
        targetColPrix: "Q",
        reportSheet: "Rapport_Ecarts",
        contextColumns: ["F", "G", "H", "I"],
        onLog: function () {},
      },
      options || {}
    );

    if (workbook.SheetNames.indexOf(opts.sourceSheet) === -1) {
      throw new Error(
        "Onglet source introuvable : " + opts.sourceSheet + " (onglets disponibles : " + workbook.SheetNames.join(", ") + ")"
      );
    }
    if (workbook.SheetNames.indexOf(opts.targetSheet) === -1) {
      throw new Error(
        "Onglet cible introuvable : " + opts.targetSheet + " (onglets disponibles : " + workbook.SheetNames.join(", ") + ")"
      );
    }

    var wsSource = workbook.Sheets[opts.sourceSheet];
    var wsTarget = workbook.Sheets[opts.targetSheet];

    opts.onLog("Lecture de l'onglet source " + opts.sourceSheet + "...");
    var sourceRows = readSourceRows(wsSource, opts.sourceHeaderRow, opts.sourceColDesignation, opts.sourceColQuantite, opts.sourceColPrix);
    opts.onLog("  -> " + sourceRows.length + " désignations lues dans " + opts.sourceSheet + ".");

    opts.onLog("Indexation de l'onglet cible " + opts.targetSheet + "...");
    var targetIndex = readTargetIndex(wsTarget, opts.targetHeaderRow, opts.targetColDesignation);

    opts.onLog("Rapprochement en cours...");
    var result = reconcile(sourceRows, targetIndex, opts.targetHeaderRow + 1);
    opts.onLog(
      "  -> " + result.matches.length + " lignes mises à jour, " + result.inserted.length + " lignes à insérer, " + result.duplicates.length + " doublons détectés."
    );

    var maxOldRow = sheetMaxRow(wsTarget);
    var maxCol = sheetMaxCol(wsTarget);
    (opts.contextColumns || []).forEach(function (c) {
      maxCol = Math.max(maxCol, colLetterToIndex(c));
    });
    var plan = buildInsertionPlan(result.inserted, maxOldRow);

    opts.onLog("Décalage préalable des formules existantes du DPGF...");
    var changed = shiftAllFormulas(workbook, opts.targetSheet, plan.oldToNew, maxOldRow);
    opts.onLog("  -> " + changed + " formule(s) ajustée(s).");

    opts.onLog("Reconstruction de la feuille " + opts.targetSheet + " (insertions + mises à jour)...");
    rebuildTargetSheet(
      workbook,
      opts.targetSheet,
      result.matches,
      plan.insertsAfter,
      plan.oldToNew,
      plan.totalFinalRows,
      opts.targetColDesignation,
      opts.targetColQuantite,
      opts.targetColPrix,
      maxCol,
      opts.contextColumns,
      opts.targetHeaderRow,
      function (done, total) {
        opts.onLog("  ... " + done + "/" + total + " lignes DPGF traitées");
      }
    );

    opts.onLog("Génération de l'onglet " + opts.reportSheet + "...");
    writeReportSheet(workbook, result, opts.reportSheet, opts.sourceSheet, opts.targetSheet, opts.contextColumns);

    opts.onLog("Terminé.");
    return result;
  }

  var api = {
    normalize: normalize,
    readSourceRows: readSourceRows,
    readTargetIndex: readTargetIndex,
    reconcile: reconcile,
    buildInsertionPlan: buildInsertionPlan,
    shiftFormulaRowReferences: shiftFormulaRowReferences,
    shiftAllFormulas: shiftAllFormulas,
    rebuildTargetSheet: rebuildTargetSheet,
    writeReportSheet: writeReportSheet,
    runReconciliation: runReconciliation,
    RED_FONT_RGB: RED_FONT_RGB,
    RED_FILL_RGB: RED_FILL_RGB,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.RapprochementCleviaDpgf = api;
  }
})(typeof window !== "undefined" ? window : this);
