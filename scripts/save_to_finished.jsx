// Save project to #Finished Projects
// Forms filename from TEXT ENG + " — " + RUS, validates all required layers, saves.

(function () {

    app.beginUndoGroup("Save to Finished Projects");

    var PITH_FOLDER_NAME     = "PITH";
    var FINISHED_FOLDER_PATH = "# PROJECTS PITH #/#Finished Projects";

    // -------------------------------------------------------------------------
    // Find PITH root
    // -------------------------------------------------------------------------
    function findPithRoot(startFolder) {
        var current = startFolder;
        while (current !== null) {
            if (current.name === PITH_FOLDER_NAME) { return current; }
            var parent = current.parent;
            if (!parent || parent.absoluteURI === current.absoluteURI) { break; }
            current = parent;
        }
        return null;
    }

    var pithRoot    = null;
    var projectFile = app.project.file;
    if (projectFile) { pithRoot = findPithRoot(projectFile.parent); }

    if (!pithRoot) {
        alert("\u041F\u0440\u043E\u0435\u043A\u0442 \u043D\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0451\u043D \u0438\u043B\u0438 \u043F\u0430\u043F\u043A\u0430 PITH \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.");
        // Проект не сохранён или папка PITH не найдена.
        app.endUndoGroup();
        return;
    }

    // -------------------------------------------------------------------------
    // Find target folder
    // -------------------------------------------------------------------------
    var finishedFolder = new Folder(pithRoot.absoluteURI + "/" + FINISHED_FOLDER_PATH);
    if (!finishedFolder.exists) {
        alert("\u041F\u0430\u043F\u043A\u0430 \u043D\u0430\u0437\u043D\u0430\u0447\u0435\u043D\u0438\u044F \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430:\n" + finishedFolder.fsName);
        // Папка назначения не найдена:
        app.endUndoGroup();
        return;
    }

    // -------------------------------------------------------------------------
    // Collect all required compositions in one pass
    // -------------------------------------------------------------------------
    var compEngDesc = null;
    var compWords   = null;
    var compFinal   = null;

    for (var k = 1; k <= app.project.numItems; k++) {
        var it = app.project.item(k);
        if (!(it instanceof CompItem)) { continue; }
        if      (it.name === "CONTROL_ENG_DESCRIPTION") { compEngDesc = it; }
        else if (it.name === "CONTROL_WORDS")           { compWords   = it; }
        else if (it.name === "CONTROL_FINAL")           { compFinal   = it; }
    }

    if (!compEngDesc) { alert("\u041A\u043E\u043C\u043F\u043E\u0437\u0438\u0446\u0438\u044F \"CONTROL_ENG_DESCRIPTION\" \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430."); app.endUndoGroup(); return; }
    if (!compWords)   { alert("\u041A\u043E\u043C\u043F\u043E\u0437\u0438\u0446\u0438\u044F \"CONTROL_WORDS\" \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.");           app.endUndoGroup(); return; }
    if (!compFinal)   { alert("\u041A\u043E\u043C\u043F\u043E\u0437\u0438\u0446\u0438\u044F \"CONTROL_FINAL\" \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430.");           app.endUndoGroup(); return; }

    // -------------------------------------------------------------------------
    // Helper: get text layer value (empty string if blank, null if not found)
    // -------------------------------------------------------------------------
    function getLayerText(comp, layerName) {
        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (layer.name === layerName) {
                try { return layer.property("Source Text").value.toString(); }
                catch (e) { return ""; }
            }
        }
        return null;
    }

    // -------------------------------------------------------------------------
    // Dialog with two custom buttons: Пропустить / Отменить
    // Returns true = skip, false = cancel
    // -------------------------------------------------------------------------
    function askSkipOrCancel(compName, layerName) {
        var dlg = new Window("dialog", "\u041D\u0435 \u0437\u0430\u043F\u043E\u043B\u043D\u0435\u043D\u043E");
        // Заголовок: "Не заполнено"

        dlg.orientation = "column";
        dlg.alignChildren = ["fill", "top"];
        dlg.spacing = 12;
        dlg.margins = 18;

        var msg = dlg.add("statictext", undefined,
            "\u0421\u043B\u043E\u0439 \u00AB" + layerName + "\u00BB\n" +
            "\u0432 \u043A\u043E\u043C\u043F\u043E\u0437\u0438\u0446\u0438\u0438 \u00AB" + compName + "\u00BB\n" +
            "\u043D\u0435 \u0437\u0430\u043F\u043E\u043B\u043D\u0435\u043D.",
            // Слой «X» в композиции «Y» не заполнен.
            { multiline: true }
        );
        msg.preferredSize.width = 320;

        var btnGroup = dlg.add("group");
        btnGroup.alignment = "center";
        btnGroup.spacing = 10;

        var skipBtn   = btnGroup.add("button", undefined, "\u041F\u0440\u043E\u043F\u0443\u0441\u0442\u0438\u0442\u044C"); // Пропустить
        var cancelBtn = btnGroup.add("button", undefined, "\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C");             // Отменить

        var result = false;
        skipBtn.onClick   = function () { result = true;  dlg.close(); };
        cancelBtn.onClick = function () { result = false; dlg.close(); };

        dlg.show();
        return result;
    }

    // -------------------------------------------------------------------------
    // Step 1 — Validate ALL required layers first, collect empties
    // -------------------------------------------------------------------------
    var checks = [
        { comp: compEngDesc, compName: "CONTROL_ENG_DESCRIPTION", layer: "TEXT ENG"          },
        { comp: compEngDesc, compName: "CONTROL_ENG_DESCRIPTION", layer: "DESCRIPTION RUS"   },
        { comp: compWords,   compName: "CONTROL_WORDS",            layer: "RUS"               },
        { comp: compWords,   compName: "CONTROL_WORDS",            layer: "TRANSCRIPTION"     },
        { comp: compWords,   compName: "CONTROL_WORDS",            layer: "Word ENG"          },
        { comp: compFinal,   compName: "CONTROL_FINAL",            layer: "TEXT NAME FILM"    },
        { comp: compFinal,   compName: "CONTROL_FINAL",            layer: "TEXT NAME ACTOR 1" },
        { comp: compFinal,   compName: "CONTROL_FINAL",            layer: "TEXT NAME ACTOR 2" }
    ];

    var emptyLayers = [];
    for (var c = 0; c < checks.length; c++) {
        var ch  = checks[c];
        var val = getLayerText(ch.comp, ch.layer);
        if (val === null) { val = ""; }
        if (val.replace(/\s/g, "").length === 0) {
            emptyLayers.push(ch);
        }
    }

    // Ask user about each empty layer
    for (var e = 0; e < emptyLayers.length; e++) {
        var skip = askSkipOrCancel(emptyLayers[e].compName, emptyLayers[e].layer);
        if (!skip) {
            app.endUndoGroup();
            return;
        }
    }

    // -------------------------------------------------------------------------
    // Step 2 — Form filename
    // -------------------------------------------------------------------------
    var textEng = getLayerText(compEngDesc, "TEXT ENG") || "";
    var textRus = getLayerText(compWords,   "RUS")      || "";

    function cleanForFilename(s) {
        s = s.replace(/\s+([!?,.])/g, "$1");           // убрать пробел перед знаками
        s = s.replace(/\?/g, "\u00BF");                // ? → ¿
        s = s.replace(/[\\\/:\*"<>\|]/g, "");          // запрещённые символы Windows
        s = s.replace(/\s+/g, " ");
        return s.replace(/^\s+|\s+$/g, "");
    }

    var engPart = cleanForFilename(textEng);
    var rusPart = cleanForFilename(textRus);

    if (engPart.length === 0 && rusPart.length === 0) {
        alert("\u0421\u043B\u043E\u0438 TEXT ENG \u0438 RUS \u043F\u0443\u0441\u0442\u044B \u2014 \u043D\u0435\u0432\u043E\u0437\u043C\u043E\u0436\u043D\u043E \u0441\u0444\u043E\u0440\u043C\u0438\u0440\u043E\u0432\u0430\u0442\u044C \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0444\u0430\u0439\u043B\u0430.");
        // Слои TEXT ENG и RUS пусты — невозможно сформировать название файла.
        app.endUndoGroup();
        return;
    }

    var fileName = engPart + " \u2014 " + rusPart + ".aep";

    // -------------------------------------------------------------------------
    // Step 3 — Check if file already exists → 3-button dialog
    // Returns: "overwrite" | "both" | "cancel"
    // -------------------------------------------------------------------------
    function askFileConflict(name) {
        var dlg = new Window("dialog", "\u0424\u0430\u0439\u043B \u0443\u0436\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u0435\u0442");
        // Заголовок: "Файл уже существует"
        dlg.orientation   = "column";
        dlg.alignChildren = ["fill", "top"];
        dlg.spacing = 12;
        dlg.margins = 18;

        var msg = dlg.add("statictext", undefined,
            "\u0424\u0430\u0439\u043B \u0443\u0436\u0435 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u0435\u0442:\n" + name,
            // "Файл уже существует:"
            { multiline: true }
        );
        msg.preferredSize.width = 360;

        var btnGroup = dlg.add("group");
        btnGroup.alignment = "center";
        btnGroup.spacing   = 8;

        var overwriteBtn = btnGroup.add("button", undefined, "\u041F\u0435\u0440\u0435\u0437\u0430\u043F\u0438\u0441\u0430\u0442\u044C"); // Перезаписать
        var bothBtn      = btnGroup.add("button", undefined, "\u0421\u043E\u0445\u0440\u0430\u043D\u0438\u0442\u044C \u043E\u0431\u0430"); // Сохранить оба
        var cancelBtn    = btnGroup.add("button", undefined, "\u041E\u0442\u043C\u0435\u043D\u0438\u0442\u044C");                          // Отменить

        var result = "cancel";
        overwriteBtn.onClick = function () { result = "overwrite"; dlg.close(); };
        bothBtn.onClick      = function () { result = "both";      dlg.close(); };
        cancelBtn.onClick    = function () { result = "cancel";    dlg.close(); };

        dlg.show();
        return result;
    }

    var baseName = engPart + " \u2014 " + rusPart; // без .aep
    var destFile = new File(finishedFolder.fsName + "/" + baseName + ".aep");

    if (destFile.exists) {
        var choice = askFileConflict(baseName + ".aep");

        if (choice === "cancel") {
            app.endUndoGroup();
            return;
        }

        if (choice === "both") {
            // Найти свободное имя: "название (2).aep", "(3).aep" и т.д.
            var n = 2;
            while (new File(finishedFolder.fsName + "/" + baseName + " (" + n + ").aep").exists) { n++; }
            destFile = new File(finishedFolder.fsName + "/" + baseName + " (" + n + ").aep");
        }
        // "overwrite" — destFile остаётся прежним
    }

    // -------------------------------------------------------------------------
    // Step 4 — Save
    // -------------------------------------------------------------------------
    app.project.save(destFile);

    app.endUndoGroup();

}());
