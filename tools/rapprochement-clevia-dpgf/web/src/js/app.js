(function () {
  "use strict";

  var dropzone = document.getElementById("dropzone");
  var fileInput = document.getElementById("fileInput");
  var fileChip = document.getElementById("fileChip");
  var fileChipName = document.getElementById("fileChipName");
  var fileChipSheets = document.getElementById("fileChipSheets");
  var runButton = document.getElementById("runButton");
  var downloadButton = document.getElementById("downloadButton");
  var logEl = document.getElementById("log");
  var errorAlert = document.getElementById("errorAlert");
  var successAlert = document.getElementById("successAlert");
  var resultsCard = document.getElementById("resultsCard");

  var currentWorkbook = null;
  var currentFileName = null;
  var lastOutputName = "DPGF_RAPPROCHEMENT_FINAL.xlsx";

  function log(msg) {
    logEl.textContent += "\n" + msg;
    logEl.scrollTop = logEl.scrollHeight;
  }

  function resetLog() {
    logEl.textContent = "";
  }

  function showError(msg) {
    errorAlert.textContent = msg;
    errorAlert.classList.remove("hidden");
  }

  function hideError() {
    errorAlert.classList.add("hidden");
  }

  function showSuccess(msg) {
    successAlert.textContent = msg;
    successAlert.classList.remove("hidden");
  }

  function hideSuccess() {
    successAlert.classList.add("hidden");
  }

  function getOptions() {
    return {
      sourceSheet: document.getElementById("sourceSheet").value.trim(),
      targetSheet: document.getElementById("targetSheet").value.trim(),
      reportSheet: document.getElementById("reportSheet").value.trim(),
      sourceHeaderRow: parseInt(document.getElementById("sourceHeaderRow").value, 10) || 0,
      targetHeaderRow: parseInt(document.getElementById("targetHeaderRow").value, 10) || 0,
      sourceColDesignation: document.getElementById("sourceColDesignation").value.trim().toUpperCase(),
      sourceColQuantite: document.getElementById("sourceColQuantite").value.trim().toUpperCase(),
      sourceColPrix: document.getElementById("sourceColPrix").value.trim().toUpperCase(),
      targetColDesignation: document.getElementById("targetColDesignation").value.trim().toUpperCase(),
      targetColQuantite: document.getElementById("targetColQuantite").value.trim().toUpperCase(),
      targetColPrix: document.getElementById("targetColPrix").value.trim().toUpperCase(),
      contextColumns: document
        .getElementById("contextColumns")
        .value.split(",")
        .map(function (c) {
          return c.trim().toUpperCase();
        })
        .filter(Boolean),
    };
  }

  function handleFile(file) {
    hideError();
    hideSuccess();
    resultsCard.classList.add("hidden");
    downloadButton.classList.add("hidden");
    resetLog();
    currentWorkbook = null;
    runButton.disabled = true;

    if (!file) return;

    var reader = new FileReader();
    reader.onload = function (e) {
      try {
        var data = new Uint8Array(e.target.result);
        var wb = XLSX.read(data, {
          type: "array",
          cellStyles: true,
          cellFormula: true,
          cellNF: true,
          cellDates: false,
        });
        currentWorkbook = wb;
        currentFileName = file.name;
        fileChipName.textContent = file.name;
        fileChipSheets.textContent = " — onglets : " + wb.SheetNames.join(", ");
        fileChip.classList.remove("hidden");
        runButton.disabled = false;
        log("Fichier chargé : " + file.name + " (" + wb.SheetNames.length + " onglet(s) : " + wb.SheetNames.join(", ") + ")");
      } catch (err) {
        showError("Impossible de lire ce fichier Excel : " + err.message);
      }
    };
    reader.onerror = function () {
      showError("Erreur de lecture du fichier.");
    };
    reader.readAsArrayBuffer(file);
  }

  dropzone.addEventListener("click", function () {
    fileInput.click();
  });

  fileInput.addEventListener("change", function () {
    handleFile(fileInput.files[0]);
  });

  ["dragenter", "dragover"].forEach(function (evt) {
    dropzone.addEventListener(evt, function (e) {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach(function (evt) {
    dropzone.addEventListener(evt, function (e) {
      e.preventDefault();
      dropzone.classList.remove("dragover");
    });
  });
  dropzone.addEventListener("drop", function (e) {
    var file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  runButton.addEventListener("click", function () {
    if (!currentWorkbook) return;
    hideError();
    hideSuccess();
    resetLog();
    runButton.disabled = true;
    downloadButton.classList.add("hidden");
    resultsCard.classList.add("hidden");

    // Laisse le navigateur peindre le journal vidé avant le calcul (qui
    // peut prendre quelques secondes sur de gros classeurs).
    setTimeout(function () {
      try {
        var opts = getOptions();
        opts.onLog = log;
        var result = RapprochementCleviaDpgf.runReconciliation(currentWorkbook, opts);

        document.getElementById("statAnalysed").textContent = result.totalSourceRows;
        document.getElementById("statUpdated").textContent = result.matches.length;
        document.getElementById("statInserted").textContent = result.inserted.length;
        document.getElementById("statDuplicates").textContent = result.duplicates.length;
        resultsCard.classList.remove("hidden");

        lastOutputName = document.getElementById("outputName").value.trim() || "DPGF_RAPPROCHEMENT_FINAL.xlsx";
        triggerDownload();
        showSuccess("Rapprochement terminé : le fichier « " + lastOutputName + " » a été téléchargé.");
        downloadButton.classList.remove("hidden");
      } catch (err) {
        showError("Erreur pendant le rapprochement : " + err.message);
        log("ERREUR : " + err.message);
      } finally {
        runButton.disabled = false;
      }
    }, 30);
  });

  function triggerDownload() {
    XLSX.writeFile(currentWorkbook, lastOutputName, { cellStyles: true, bookType: "xlsx" });
  }

  downloadButton.addEventListener("click", function () {
    if (!currentWorkbook) return;
    triggerDownload();
  });
})();
