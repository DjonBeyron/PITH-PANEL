// slice_at_silence.jsx
// 1. Находит аудиослой "test" в ELEMENTS, удаляет тишины, нарезает на куски
// 2. Распределяет куски по композициям:
//    кусок 1 → ENG_VOICE
//    кусок 2 → RU_VOICE
//    кусок 3 → DESCRIPTION_VOICE
//    куски 4,5,6 → ENG_WORD_VOICE (с промежутком 20 кадров)
// 3. Подрезает длину каждой целевой компы под вставленное аудио
// 4. Синхронизирует outPoint слоя компы в ELEMENTS
//
// FFmpeg берётся из папки PITH PANEL/ffmpeg/ffmpeg.exe

(function () {

    // -------------------------------------------------------------------------
    // Настройки
    // -------------------------------------------------------------------------
    var COMP_NAME        = "ELEMENTS";
    var MIN_LAYER_FRAMES = 150;   // минимальная длина слоя в кадрах для поиска
    var SILENCE_FRAMES   = 21;
    var NOISE_THRESHOLD  = "-45dB";
    var GAP_FRAMES       = 20;   // промежуток между кусками в ENG_WORD_VOICE
    var MIN_PIECE_FRAMES = 10;   // куски короче этого отбрасываются как артефакт детектора

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------
    function findComp(name) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof CompItem && it.name === name) { return it; }
        }
        return null;
    }

    function clearComp(comp) {
        for (var i = comp.numLayers; i >= 1; i--) {
            try { comp.layer(i).remove(); } catch (e) {}
        }
    }

    // Вставить кусок в targetComp начиная с compStart (секунды)
    function placePiece(piece, targetComp, compStart) {
        var srcStart = piece.inPoint - piece.startTime;
        var duration = piece.outPoint - piece.inPoint;
        var newLayer       = targetComp.layers.add(piece.source);
        newLayer.startTime = compStart - srcStart;
        newLayer.inPoint   = compStart;
        newLayer.outPoint  = compStart + duration;
        return duration;
    }

    // Растягивает слой targetComp в ELEMENTS до полной длины компы
    function syncLayerInElements(elementsComp, targetComp) {
        for (var i = 1; i <= elementsComp.numLayers; i++) {
            try {
                var lyr = elementsComp.layer(i);
                if ((lyr instanceof AVLayer) && lyr.source === targetComp) {
                    lyr.outPoint = lyr.startTime + targetComp.duration;
                    break;
                }
            } catch (e) {}
        }
    }

    // -------------------------------------------------------------------------
    // Pre-flight: все нужные компы должны существовать до старта
    // -------------------------------------------------------------------------
    var REQUIRED_COMPS = ["ELEMENTS", "ENG_VOICE", "RU_VOICE", "DESCRIPTION_VOICE", "ENG_WORD_VOICE",
                          "CONTROL_ENG_DESCRIPTION", "CONTROL_WORDS"];
    var missingComps = [];
    for (var rc = 0; rc < REQUIRED_COMPS.length; rc++) {
        if (!findComp(REQUIRED_COMPS[rc])) { missingComps.push(REQUIRED_COMPS[rc]); }
    }
    if (missingComps.length > 0) {
        alert("Pre-flight failed — не найдены композиции:\n\n• " + missingComps.join("\n• ") + "\n\nСкрипт остановлен.");
        return;
    }

    // -------------------------------------------------------------------------
    // Найти компу ELEMENTS
    // -------------------------------------------------------------------------
    var targetComp = findComp(COMP_NAME);
    if (!targetComp) { alert('Композиция "' + COMP_NAME + '" не найдена.'); return; }

    // -------------------------------------------------------------------------
    // Найти аудиослой
    // -------------------------------------------------------------------------
    var audioLayer = null;
    var minLenSec  = MIN_LAYER_FRAMES / targetComp.frameRate;

    for (var i = 1; i <= targetComp.numLayers; i++) {
        var lyr = targetComp.layer(i);
        if (!(lyr instanceof AVLayer)) { continue; }
        if (!(lyr.source instanceof FootageItem) || !lyr.source.hasAudio) { continue; }
        var layerDuration = lyr.outPoint - lyr.inPoint;
        if (layerDuration >= minLenSec) { audioLayer = lyr; break; }
    }
    if (!audioLayer) {
        alert('Аудиослой длиннее ' + MIN_LAYER_FRAMES + ' кадров не найден в "' + COMP_NAME + '".');
        return;
    }

    var srcFile = audioLayer.source.file;
    if (!srcFile || !srcFile.exists) { alert('Исходный файл слоя не найден.'); return; }

    // -------------------------------------------------------------------------
    // FFmpeg рядом со скриптом
    // -------------------------------------------------------------------------
    var scriptDir = File($.fileName).parent.fsName;
    var ffmpegExe = new File(scriptDir + "/ffmpeg/ffmpeg.exe");
    if (!ffmpegExe.exists) {
        alert('FFmpeg не найден:\n' + ffmpegExe.fsName);
        return;
    }

    var fps           = targetComp.frameRate;
    var oneFrame      = 1 / fps;
    var silenceMinSec = SILENCE_FRAMES / fps;
    var gapSec        = GAP_FRAMES / fps;
    var filePath      = srcFile.fsName;
    var detectMinSec  = oneFrame;

    // -------------------------------------------------------------------------
    // PowerShell: FFmpeg silence detection
    // -------------------------------------------------------------------------
    var tmpOut = Folder.temp.fsName + "/ae_silence_out.txt";
    var tmpPs  = Folder.temp.fsName + "/ae_silence.ps1";
    var tmpVbs = Folder.temp.fsName + "/ae_silence.vbs";

    var ffWin  = ffmpegExe.fsName.replace(/\\/g, "\\\\");
    var fpWin  = filePath.replace(/\\/g, "\\\\");
    var outWin = tmpOut.replace(/\//g, "\\\\");

    var psLines = [
        '$fp  = "' + fpWin  + '"',
        '$out = "' + outWin + '"',
        '$dur = ' + detectMinSec.toFixed(4),
        'try {',
        '    $res    = & "' + ffWin + '" -i $fp -af "silencedetect=noise=' + NOISE_THRESHOLD + ':d=$dur" -f null - 2>&1 | Out-String',
        '    $starts = [regex]::Matches($res, "silence_start: ([0-9.]+)") | ForEach-Object { $_.Groups[1].Value }',
        '    $ends   = [regex]::Matches($res, "silence_end: ([0-9.]+)")   | ForEach-Object { $_.Groups[1].Value }',
        '    if ($starts.Count -eq 0) {',
        '        "NONE" | Set-Content $out -NoNewline',
        '    } else {',
        '        $lines = @()',
        '        for ($i = 0; $i -lt $starts.Count; $i++) {',
        '            $e = if ($i -lt $ends.Count) { $ends[$i] } else { "-1" }',
        '            $lines += ($starts[$i] + "|" + $e)',
        '        }',
        '        ($lines -join "`n") | Set-Content $out -NoNewline',
        '    }',
        '} catch {',
        '    ("ERROR: " + $_.Exception.Message) | Set-Content $out -NoNewline',
        '}'
    ];

    var psFile = new File(tmpPs);
    psFile.open("w");
    psFile.write(psLines.join("\r\n"));
    psFile.close();

    var psWin   = tmpPs.replace(/\//g, "\\");
    var vbsFile = new File(tmpVbs);
    vbsFile.open("w");
    vbsFile.write('Set sh = CreateObject("WScript.Shell")\r\n');
    vbsFile.write('sh.Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & "' + psWin + '" & """", 0, True\r\n');
    vbsFile.close();

    system.callSystem('wscript //nologo "' + tmpVbs.replace(/\//g, "\\") + '"');

    // -------------------------------------------------------------------------
    // Читаем результат
    // -------------------------------------------------------------------------
    var outFile = new File(tmpOut);
    if (!outFile.exists) {
        alert('Файл результата не создан.\nПроверьте FFmpeg: ' + ffmpegExe.fsName);
        return;
    }
    outFile.open("r");
    var raw = outFile.read().replace(/\r/g, "").replace(/^\s+|\s+$/g, "");
    outFile.close();

    try { psFile.remove(); }  catch (e) {}
    try { vbsFile.remove(); } catch (e) {}
    try { outFile.remove(); } catch (e) {}

    if (raw.indexOf("ERROR") === 0) { alert(raw); return; }
    if (raw === "NONE") { alert("Тишина не найдена — нечего резать."); return; }

    // -------------------------------------------------------------------------
    // Парсим тишины
    // -------------------------------------------------------------------------
    var srcStart = audioLayer.inPoint  - audioLayer.startTime;
    var srcEnd   = audioLayer.outPoint - audioLayer.startTime;

    var silences = [];
    var lines    = raw.split("\n");
    for (var i = 0; i < lines.length; i++) {
        var parts = lines[i].split("|");
        if (parts.length < 2) { continue; }
        var sStart = parseFloat(parts[0]);
        var sEnd   = parseFloat(parts[1]);
        if (isNaN(sStart)) { continue; }
        if (isNaN(sEnd) || sEnd < 0) { sEnd = srcEnd; }
        silences.push({ start: sStart, end: sEnd });
    }
    if (silences.length === 0) { alert("Не удалось разобрать данные о тишинах."); return; }

    // -------------------------------------------------------------------------
    // Строим звуковые интервалы
    // -------------------------------------------------------------------------
    var keeps = [];
    var prev  = srcStart;

    for (var j = 0; j < silences.length; j++) {
        var sil  = silences[j];
        var silS = Math.max(sil.start, srcStart);
        var silE = Math.min(sil.end,   srcEnd);

        var atStart = (silS <= srcStart + oneFrame);
        var atEnd   = (silE >= srcEnd   - oneFrame);
        var isLong  = ((silE - silS) >= silenceMinSec - oneFrame * 0.5);

        if (atStart || atEnd || isLong) {
            if (prev < silS - oneFrame) {
                keeps.push({ start: prev, end: silS });
            }
            prev = Math.max(prev, silE);
        }
    }
    if (prev < srcEnd - oneFrame) {
        keeps.push({ start: prev, end: srcEnd });
    }

    if (keeps.length === 0) { alert("После удаления тишин не осталось аудио."); return; }

    // Отбрасываем куски короче MIN_PIECE_FRAMES кадров (артефакты детектора тишины)
    var minPieceSec = MIN_PIECE_FRAMES / fps;
    var filtered = [];
    for (var f = 0; f < keeps.length; f++) {
        if (keeps[f].end - keeps[f].start >= minPieceSec) { filtered.push(keeps[f]); }
    }
    keeps = filtered;

    if (keeps.length === 0) { alert("После фильтрации коротких сегментов не осталось аудио."); return; }

    // -------------------------------------------------------------------------
    // Валидация: ожидается ровно 6 кусков
    // -------------------------------------------------------------------------
    var dbgKeeps = ["Найдено кусков: " + keeps.length + " (ожидается 6)", ""];
    for (var d = 0; d < keeps.length; d++) {
        var dest = d === 0 ? "→ ENG_VOICE" :
                   d === 1 ? "→ RU_VOICE" :
                   d === 2 ? "→ DESCRIPTION_VOICE" :
                   d <= 5  ? "→ ENG_WORD_VOICE[" + (d - 2) + "]" : "→ ЛИШНИЙ";
        dbgKeeps.push(
            "  " + (d + 1) + " " + dest + ":  " +
            keeps[d].start.toFixed(3) + "s → " + keeps[d].end.toFixed(3) + "s" +
            "  (" + (keeps[d].end - keeps[d].start).toFixed(3) + "s)"
        );
    }

    if (keeps.length !== 6) {
        dbgKeeps.push("");
        dbgKeeps.push("Скорректируй NOISE_THRESHOLD или SILENCE_FRAMES и запусти снова.");
        alert(dbgKeeps.join("\n"));
        return;
    }

    // -------------------------------------------------------------------------
    // Нарезаем слои в ELEMENTS, собираем в массив pieces
    // -------------------------------------------------------------------------
    app.beginUndoGroup("Slice & Distribute Audio");

    var cursor = audioLayer.inPoint;
    var pieces = [];

    for (var k = 0; k < keeps.length; k++) {
        var kStart   = keeps[k].start;
        var kEnd     = keeps[k].end;
        var duration = kEnd - kStart;

        var piece       = audioLayer.duplicate();
        piece.startTime = cursor - kStart;
        piece.inPoint   = cursor;
        piece.outPoint  = cursor + duration;

        pieces.push(piece);
        cursor += duration;
    }

    audioLayer.remove();

    // -------------------------------------------------------------------------
    // Распределяем по компам
    // -------------------------------------------------------------------------
    var errors = [];

    var singles = [
        { name: "ENG_VOICE",         idx: 0, parent: "CONTROL_ENG_DESCRIPTION" },
        { name: "RU_VOICE",          idx: 1, parent: "CONTROL_WORDS" },
        { name: "DESCRIPTION_VOICE", idx: 2, parent: "CONTROL_ENG_DESCRIPTION" }
    ];

    for (var s = 0; s < singles.length; s++) {
        var def   = singles[s];
        var piece = pieces[def.idx];
        if (!piece) { errors.push('Кусок ' + (def.idx + 1) + ' отсутствует → ' + def.name + ' пропущена.'); continue; }

        var comp = findComp(def.name);
        if (!comp)  { errors.push('Композиция "' + def.name + '" не найдена.'); continue; }

        clearComp(comp);
        comp.duration = 3600;
        var dur = placePiece(piece, comp, 0);
        comp.duration = dur;
        syncLayerInElements(targetComp, comp);

        var parentComp = findComp(def.parent);
        if (parentComp) { syncLayerInElements(parentComp, comp); }

        piece.remove();
        pieces[def.idx] = null;
    }

    // ENG_WORD_VOICE: куски 4, 5, 6
    var wordComp = findComp("ENG_WORD_VOICE");
    if (!wordComp) {
        errors.push('Композиция "ENG_WORD_VOICE" не найдена.');
    } else {
        clearComp(wordComp);
        wordComp.duration = 3600;
        var wordCursor  = 0;
        var wordIndices = [3, 4, 5];

        for (var w = 0; w < wordIndices.length; w++) {
            var wp = pieces[wordIndices[w]];
            if (!wp) { errors.push('Кусок ' + (wordIndices[w] + 1) + ' отсутствует → ENG_WORD_VOICE неполная.'); continue; }

            var wDur = placePiece(wp, wordComp, wordCursor);
            wordCursor += wDur;
            if (w < wordIndices.length - 1) { wordCursor += gapSec; }
            wp.remove();
            pieces[wordIndices[w]] = null;
        }

        wordComp.duration = wordCursor;
        syncLayerInElements(targetComp, wordComp);

        var wordsParent = findComp("CONTROL_WORDS");
        if (wordsParent) { syncLayerInElements(wordsParent, wordComp); }
    }

    app.endUndoGroup();

    if (errors.length > 0) { alert(errors.join("\n")); }

}());
