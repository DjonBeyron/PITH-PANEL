// Find Video Files in PITH/2. Video source/ and Audio in PITH/1. Voice/
// Both searches run in a single PowerShell call for speed.

(function () {

    app.beginUndoGroup("Find Video Files in PITH");

    var VIDEO_SOURCE_FOLDER_NAME = "2. Video source";
    var VOICE_FOLDER_NAME        = "1. Voice";
    var PITH_FOLDER_NAME         = "PITH";

    // -------------------------------------------------------------------------
    // Read search text from "TEXT ENG" in "CONTROL_ENG_DESCRIPTION"
    // -------------------------------------------------------------------------
    var sourceComp = null;
    for (var k = 1; k <= app.project.numItems; k++) {
        var it = app.project.item(k);
        if (it instanceof CompItem && it.name === "CONTROL_ENG_DESCRIPTION") { sourceComp = it; break; }
    }
    if (!sourceComp) {
        alert("Композиция \"CONTROL_ENG_DESCRIPTION\" не найдена в проекте.");
        app.endUndoGroup();
        return;
    }

    var engLayer = null;
    for (var li = 1; li <= sourceComp.numLayers; li++) {
        if (sourceComp.layer(li).name === "TEXT ENG") { engLayer = sourceComp.layer(li); break; }
    }
    if (!engLayer) {
        alert("Слой \"TEXT ENG\" не найден в композиции \"CONTROL_ENG_DESCRIPTION\".");
        app.endUndoGroup();
        return;
    }

    var searchText = engLayer.property("Source Text").value.toString();
    if (!searchText || searchText.replace(/\s/g, "").length === 0) {
        alert("Слой \"TEXT ENG\" пустой.");
        app.endUndoGroup();
        return;
    }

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
        alert("Проект не сохранён или папка PITH не найдена.\nВыберите папку PITH вручную.");
        var picked = Folder.selectDialog("Выберите корневую папку PITH");
        if (!picked) { app.endUndoGroup(); return; }
        pithRoot = (picked.name === PITH_FOLDER_NAME) ? picked : (findPithRoot(picked) || picked);
    }

    // -------------------------------------------------------------------------
    // Verify source folders exist
    // -------------------------------------------------------------------------
    var videoSourceFolder = new Folder(pithRoot.absoluteURI + "/" + VIDEO_SOURCE_FOLDER_NAME);
    if (!videoSourceFolder.exists) {
        alert("Папка \"" + VIDEO_SOURCE_FOLDER_NAME + "\" не найдена в:\n" + pithRoot.fsName);
        app.endUndoGroup();
        return;
    }

    var voiceFolder = new Folder(pithRoot.absoluteURI + "/" + VOICE_FOLDER_NAME);
    if (!voiceFolder.exists) {
        alert("Папка \"" + VOICE_FOLDER_NAME + "\" не найдена в:\n" + pithRoot.fsName);
        app.endUndoGroup();
        return;
    }

    var videoSearchPath = videoSourceFolder.fsName;
    var voiceSearchPath = voiceFolder.fsName;

    var tempDir  = Folder.temp.fsName;
    var ps1Path  = tempDir + "\\ae_search.ps1";
    var batPath  = tempDir + "\\ae_search.bat";
    var txtVideo = tempDir + "\\ae_search_video.txt";
    var txtAudio = tempDir + "\\ae_search_audio.txt";

    // -------------------------------------------------------------------------
    // Build wildcard pattern from query
    // -------------------------------------------------------------------------
    function buildPsPattern(rawQuery) {
        var s = rawQuery;
        s = s.replace(/\s*[.,!?;]\s*/g, "*");
        s = s.replace(/\*+/g, "*");
        s = s.replace(/^\*+|\*+$/g, "");
        s = s.replace(/ /g, "?");
        return "*" + s + "*";
    }

    // -------------------------------------------------------------------------
    // Read lines from a result txt file
    // -------------------------------------------------------------------------
    function readLines(filePath) {
        var found   = [];
        var f       = new File(filePath);
        if (!f.exists) { return found; }
        f.encoding = "UTF-8";
        f.open("r");
        var raw   = f.read();
        f.close();
        f.remove();
        var lines = raw.split(/\r?\n/);
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].replace(/^\s+|\s+$/g, "");
            if (line.length > 0) { found.push(line); }
        }
        return found;
    }

    // -------------------------------------------------------------------------
    // Run a SINGLE PowerShell that does both searches at once
    // -------------------------------------------------------------------------
    function runCombinedSearch(videoPattern, audioPattern) {
        var esc = function(s) { return s.replace(/'/g, "''"); };

        var ps1 = new File(ps1Path);
        ps1.encoding = "UTF-8";
        ps1.open("w");
        ps1.write(
            "$ErrorActionPreference = 'Continue'\n" +

            // --- video search ---
            "$vPath = '" + esc(videoSearchPath) + "'\n" +
            "$vPat  = '" + esc(videoPattern)    + "'\n" +
            "$vOut  = '" + esc(txtVideo)         + "'\n" +
            "Get-ChildItem -Path $vPath -Recurse -File " +
            "| Where-Object { $_.Name -like $vPat } " +
            "| Select-Object -ExpandProperty FullName " +
            "| Out-File -FilePath $vOut -Encoding UTF8\n" +

            // --- audio search ---
            "$aPath = '" + esc(voiceSearchPath) + "'\n" +
            "$aPat  = '" + esc(audioPattern)    + "'\n" +
            "$aOut  = '" + esc(txtAudio)         + "'\n" +
            "Get-ChildItem -Path $aPath -Recurse -File " +
            "| Where-Object { $_.Name -like $aPat -and $_.Extension -match '\\.(wav|mp3|aif|aiff|m4a|ogg|flac|wma)$' } " +
            "| Select-Object -ExpandProperty FullName " +
            "| Out-File -FilePath $aOut -Encoding UTF8\n"
        );
        ps1.close();

        var bat = new File(batPath);
        bat.open("w");
        bat.write(
            "@echo off\r\n" +
            "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass" +
            " -File \"" + ps1Path + "\"\r\n"
        );
        bat.close();

        system.callSystem('cmd /c "' + batPath + '"');

        new File(ps1Path).remove();
        new File(batPath).remove();

        return {
            video: readLines(txtVideo),
            audio: readLines(txtAudio)
        };
    }

    // -------------------------------------------------------------------------
    // Single-folder debug search (used only when something is not found)
    // -------------------------------------------------------------------------
    function searchDebug(rawQuery, folderPath, audioOnly) {
        var psPattern = buildPsPattern(rawQuery);
        var esc       = function(s) { return s.replace(/'/g, "''"); };
        var txtDebug  = tempDir + "\\ae_search_debug.txt";

        var whereClause = audioOnly
            ? "| Where-Object { $_.Name -like $pat -and $_.Extension -match '\\.(wav|mp3|aif|aiff|m4a|ogg|flac|wma)$' } "
            : "| Where-Object { $_.Name -like $pat } ";

        var ps1 = new File(ps1Path);
        ps1.encoding = "UTF-8";
        ps1.open("w");
        ps1.write(
            "$ErrorActionPreference = 'Continue'\n" +
            "$dir = '" + esc(folderPath) + "'\n" +
            "$pat = '" + esc(psPattern)  + "'\n" +
            "$out = '" + esc(txtDebug)   + "'\n" +
            "Get-ChildItem -Path $dir -Recurse -File " +
            whereClause +
            "| Select-Object -ExpandProperty FullName " +
            "| Out-File -FilePath $out -Encoding UTF8\n"
        );
        ps1.close();

        var bat = new File(batPath);
        bat.open("w");
        bat.write(
            "@echo off\r\n" +
            "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass" +
            " -File \"" + ps1Path + "\"\r\n"
        );
        bat.close();

        system.callSystem('cmd /c "' + batPath + '"');
        new File(ps1Path).remove();
        new File(batPath).remove();

        return readLines(txtDebug);
    }

    // -------------------------------------------------------------------------
    // Helper: показать диалог выбора файла и добавить выбранное в компу
    // startFolderPath — папка с которой откроется диалог (Folder.current)
    // -------------------------------------------------------------------------
    function pickAndImport(compNames, dialogTitle, filter, startFolderPath) {
        if (typeof compNames === "string") { compNames = [compNames]; }

        // Устанавливаем стартовую папку для диалога
        if (startFolderPath) { Folder.current = new Folder(startFolderPath); }

        var picked = File.openDialog(dialogTitle, filter, false);
        if (!picked) { return; }

        var existingItem = null;
        for (var k = 1; k <= app.project.numItems; k++) {
            var item = app.project.item(k);
            if (item instanceof FootageItem && item.file && item.file.fsName === picked.fsName) {
                existingItem = item; break;
            }
        }
        var footageItem = existingItem || app.project.importFile(new ImportOptions(picked));

        for (var ci = 0; ci < compNames.length; ci++) {
            var targetComp = null;
            for (var k = 1; k <= app.project.numItems; k++) {
                var it = app.project.item(k);
                if (it instanceof CompItem && it.name === compNames[ci]) { targetComp = it; break; }
            }
            if (!targetComp) {
                alert("Композиция \"" + compNames[ci] + "\" не найдена в проекте.");
                continue;
            }
            var alreadyIn = false;
            for (var l = 1; l <= targetComp.numLayers; l++) {
                if (targetComp.layer(l).source === footageItem) { alreadyIn = true; break; }
            }
            if (!alreadyIn) { targetComp.layers.add(footageItem); }
        }
    }

    // -------------------------------------------------------------------------
    // Run combined search
    // -------------------------------------------------------------------------
    var videoPattern = buildPsPattern(searchText);
    var audioPattern = buildPsPattern(searchText);
    var results      = runCombinedSearch(videoPattern, audioPattern);
    var videoHits    = results.video;
    var audioHits    = results.audio;

    // -------------------------------------------------------------------------
    // Один общий алерт если что-то не найдено
    // -------------------------------------------------------------------------
    var hint3 = searchText.replace(/\s+/g, " ").split(" ").slice(0, 3).join(" ");

    if (videoHits.length === 0 || audioHits.length === 0) {
        var msg = "\"" + searchText + "\"\n";
        msg += "паттерн: " + videoPattern + "\n\n";

        // Статус видео
        if (videoHits.length === 0) {
            var videoHint = searchDebug(hint3, videoSearchPath, false);
            msg += "\u2717 ВИДЕО не найдено\n";
            msg += "   " + videoSearchPath + "\n";
            if (videoHint.length > 0) {
                for (var h = 0; h < videoHint.length; h++) {
                    var vp = videoHint[h].split("\\");
                    msg += "   похожее: " + vp[vp.length - 1] + "\n";
                }
            } else {
                msg += "   похожее: ничего\n";
            }
        } else {
            msg += "\u2713 ВИДЕО найдено (" + videoHits.length + " файл(ов))\n";
        }

        msg += "\n";

        // Статус аудио
        if (audioHits.length === 0) {
            var audioHint = searchDebug(hint3, voiceSearchPath, true);
            msg += "\u2717 АУДИО не найдено\n";
            msg += "   " + voiceSearchPath + "\n";
            if (audioHint.length > 0) {
                for (var h = 0; h < audioHint.length; h++) {
                    var ap = audioHint[h].split("\\");
                    msg += "   похожее: " + ap[ap.length - 1] + "\n";
                }
            } else {
                msg += "   похожее: ничего\n";
            }
        } else {
            msg += "\u2713 АУДИО найдено (" + audioHits.length + " файл(ов))\n";
        }

        alert(msg);
    }

    // -------------------------------------------------------------------------
    // Handle VIDEO results → import into "VIDEO SOURCE" and "VIDEO SOURCE 3"
    // -------------------------------------------------------------------------
    function addPathsToComp(compName, paths) {
        var targetComp = null;
        for (var k = 1; k <= app.project.numItems; k++) {
            var it = app.project.item(k);
            if (it instanceof CompItem && it.name === compName) { targetComp = it; break; }
        }
        if (!targetComp) { return false; }
        for (var p = 0; p < paths.length; p++) {
            var file = new File(paths[p]);
            var existingItem = null;
            for (var k = 1; k <= app.project.numItems; k++) {
                var item = app.project.item(k);
                if (item instanceof FootageItem && item.file && item.file.fsName === file.fsName) {
                    existingItem = item; break;
                }
            }
            var footageItem = existingItem || app.project.importFile(new ImportOptions(file));
            var alreadyIn = false;
            for (var l = 1; l <= targetComp.numLayers; l++) {
                var layer = targetComp.layer(l);
                if (layer.source && layer.source.file && layer.source.file.fsName === file.fsName) {
                    alreadyIn = true; break;
                }
            }
            if (!alreadyIn) { targetComp.layers.add(footageItem); }
        }
        return true;
    }

    if (videoHits.length === 0) {
        pickAndImport(
            ["VIDEO SOURCE", "VIDEO SOURCE 2", "VIDEO SOURCE 3"],
            "Выберите видеофайл для \"" + searchText + "\"",
            "Video:*.mp4;*.mov;*.avi;*.mkv;*.mxf;*.wmv;*.m4v",
            videoSearchPath
        );
    } else {
        var seenPaths   = {};
        var uniquePaths = [];
        for (var i = 0; i < videoHits.length; i++) {
            var low = videoHits[i].toLowerCase();
            if (!seenPaths[low]) { seenPaths[low] = true; uniquePaths.push(videoHits[i]); }
        }

        if (!addPathsToComp("VIDEO SOURCE", uniquePaths)) {
            alert("Композиция \"VIDEO SOURCE\" не найдена в проекте.");
            app.endUndoGroup();
            return;
        }
        addPathsToComp("VIDEO SOURCE 2", uniquePaths);
        addPathsToComp("VIDEO SOURCE 3", uniquePaths);
    }

    // -------------------------------------------------------------------------
    // Handle AUDIO results → import into "ELEMENTS"
    // -------------------------------------------------------------------------
    if (audioHits.length === 0) {
        pickAndImport(
            "ELEMENTS",
            "Выберите аудиофайл для \"" + searchText + "\"",
            "Audio:*.wav;*.mp3;*.aif;*.aiff;*.m4a;*.ogg;*.flac;*.wma",
            voiceSearchPath
        );
    } else {
        var audioFile    = new File(audioHits[0]);
        var existingAudio = null;
        for (var k = 1; k <= app.project.numItems; k++) {
            var item = app.project.item(k);
            if (item instanceof FootageItem && item.file && item.file.fsName === audioFile.fsName) {
                existingAudio = item; break;
            }
        }
        var audioFootage = existingAudio || app.project.importFile(new ImportOptions(audioFile));

        var elementsComp = null;
        for (var k = 1; k <= app.project.numItems; k++) {
            var it = app.project.item(k);
            if (it instanceof CompItem && it.name === "ELEMENTS") { elementsComp = it; break; }
        }
        if (!elementsComp) {
            alert("Композиция \"ELEMENTS\" не найдена в проекте.");
            app.endUndoGroup();
            return;
        }

        var alreadyInElements = false;
        for (var l = 1; l <= elementsComp.numLayers; l++) {
            var layer = elementsComp.layer(l);
            if (layer.source && layer.source.file && layer.source.file.fsName === audioFile.fsName) {
                alreadyInElements = true; break;
            }
        }
        if (!alreadyInElements) { elementsComp.layers.add(audioFootage); }
    }

    // No success alert — silent on success

    app.endUndoGroup();

}());
