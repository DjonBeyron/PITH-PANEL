// fill_text_layers.jsx
// Заполняет текстовые слои из ELEMENTS / GLOBAL TEXT SOURCE.
// Запускается через File > Scripts > Run Script File — без панели.

(function () {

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

    function setLayerText(compName, layerName, text, errors) {
        var comp = findComp(compName);
        if (!comp) { errors.push('Компа не найдена: "' + compName + '"'); return; }

        var layer = null;
        for (var i = 1; i <= comp.numLayers; i++) {
            if (comp.layer(i).name === layerName) { layer = comp.layer(i); break; }
        }
        if (!layer) { errors.push('Слой не найден: "' + layerName + '" в "' + compName + '"'); return; }

        var wasLocked = layer.locked;
        if (wasLocked) { layer.locked = false; }
        try {
            var tp = layer.property("Source Text");
            if (tp.expressionEnabled) { tp.expressionEnabled = false; }
            var doc  = tp.value;
            doc.text = text;
            tp.setValue(doc);
        } catch(e) {
            errors.push('Ошибка ["' + compName + '" / "' + layerName + '"]: ' + e);
        }
        if (wasLocked) { layer.locked = true; }
    }

    // Парсит ввод → { "1": "...", "2": "...", ... }
    function parseInput(rawText) {
        var result = {};
        var flat = rawText.replace(/\r\n|\r|\n/g, " ");
        var re   = /(\d+)\s*\.\s*\[([^\]]*)\]/g;
        var m;
        while ((m = re.exec(flat)) !== null) {
            result[m[1]] = m[2].trim();
        }
        return result;
    }

    // Порядковый номер слова в sentence — знаки препинания игнорируются
    function getWordPosition(sentence, searchWord) {
        var tokens = sentence.split(/\s+/);
        var pos    = 0;
        var needle = searchWord.toLowerCase().trim();
        for (var i = 0; i < tokens.length; i++) {
            var w = tokens[i].replace(/^[.,!?—\-«»"']+|[.,!?—\-«»"']+$/g, "").trim();
            if (w.length === 0) { continue; }
            pos++;
            if (w.toLowerCase() === needle) { return pos; }
        }
        return -1;
    }

    // N-е слово из строки транскрипции "| soʊ | | haʊ | ..."
    function getTranscriptionWord(transcription, position) {
        var parts = transcription.split("|");
        var words = [];
        for (var i = 0; i < parts.length; i++) {
            var p = parts[i].trim();
            if (p.length > 0) { words.push(p); }
        }
        if (position < 1 || position > words.length) { return null; }
        return "| " + words[position - 1] + " |";
    }

    // Удаляет все виды кавычек (русские, английские, типографские и пр.)
    function stripQuotes(text) {
        return text.replace(/["""«»„‟″]/g, "");
    }

    // Удаляет скобки и содержимое: "Морец (гл. актер)" → "Морец"
    function cleanParens(text) {
        return text.replace(/\s*\([^)]*\)/g, "").trim();
    }

    // Читает текст из буфера обмена через temp PS1-файл.
    // $env:TEMP внутри PS1 чтобы не хранить кириллический путь в теле скрипта.
    function readClipboard() {
        try {
            var tmpDir  = Folder.temp.fsName.replace(/\//g, "\\");
            var ps1Path = tmpDir + "\\pith_getclip.ps1";
            var outPath = tmpDir + "\\pith_clip.txt";

            var ps1File = new File(ps1Path);
            ps1File.encoding = "UTF-8";
            if (!ps1File.open("w")) { return null; }
            ps1File.write(
                '$text = Get-Clipboard\r\n' +
                'if ($text -ne $null -and $text.Length -gt 0) {\r\n' +
                '    [System.IO.File]::WriteAllText("$env:TEMP\\pith_clip.txt", $text, [System.Text.Encoding]::UTF8)\r\n' +
                '}'
            );
            ps1File.close();

            system.callSystem('cmd /c powershell -noprofile -executionpolicy bypass -file "' + ps1Path + '"');
            try { new File(ps1Path).remove(); } catch (e2) {}

            var outFile = new File(outPath);
            if (outFile.exists) {
                outFile.encoding = "UTF-8";
                if (outFile.open("r")) {
                    var text = outFile.read();
                    outFile.close();
                    try { outFile.remove(); } catch (e3) {}
                    text = text.replace(/[\r\n]+$/, "");
                    if (text.length > 0) { return text; }
                }
            }
        } catch (e) {}
        return null;
    }

    // Читает текст из ELEMENTS / GLOBAL TEXT SOURCE
    function readSourceLayer() {
        var comp = findComp("ELEMENTS");
        if (!comp) { return null; }

        var layer = null;
        for (var i = 1; i <= comp.numLayers; i++) {
            if (comp.layer(i).name === "GLOBAL TEXT SOURCE") { layer = comp.layer(i); break; }
        }
        if (!layer) { return null; }

        try {
            var text = layer.property("Source Text").value.text;
            if (typeof text === "string" && text.length > 0) { return text; }
        } catch (e) {}
        return null;
    }

    // Буфер → слой → алерт + throw (останавливает runner-цепочку)
    function readSourceText() {
        var text = readClipboard();
        if (text !== null) { return text; }

        text = readSourceLayer();
        if (text !== null) { return text; }

        alert(
            "Не удалось получить текст.\n\n" +
            "Проверено:\n" +
            "• Буфер обмена — пуст или не текст\n" +
            "• ELEMENTS / GLOBAL TEXT SOURCE — пуст или не найден"
        );
        throw new Error("fill_text_layers: текст не найден — цепочка остановлена");
    }

    // -------------------------------------------------------------------------
    // Apply
    // -------------------------------------------------------------------------
    function applyText() {
        var rawInput = readSourceText(); // при неудаче бросит исключение — дальше не идём

        var data = parseInput(rawInput);

        if (!data["1"]) {
            alert("Не удалось разобрать текст.\nПроверьте формат в слое GLOBAL TEXT SOURCE:\n1.  [ текст ]");
            return;
        }

        var errors = [];
        app.beginUndoGroup("Fill Text Layers");

        // --- Пункт 1 → CONTROL_ENG_DESCRIPTION / TEXT ENG ---
        setLayerText("CONTROL_ENG_DESCRIPTION", "TEXT ENG", data["1"] || "", errors);

        // --- Пункт 2: вычисляем TRANSCRIPTION ---
        // Режим А: п.5 — обычное слово ("about")
        //   → ищем в п.1 → позиция N → берём N-е слово транскрипции из п.2 → TRANSCRIPTION
        // Режим Б: п.5 — транскрипция ("| əˈbaʊt |")
        //   → ищем в п.2 → позиция N → берём N-е слово из п.1 → Word ENG; п.5 → TRANSCRIPTION
        var wordEngB = null;

        if (data["2"] && data["5"]) {
            var item5   = data["5"];
            var isTrans = /^\s*\|/.test(item5);

            if (!isTrans) {
                // --- Режим А ---
                var wordPos = getWordPosition(data["1"], item5);
                if (wordPos > 0) {
                    var tw = getTranscriptionWord(data["2"], wordPos);
                    if (tw) {
                        setLayerText("CONTROL_WORDS", "TRANSCRIPTION", tw, errors);
                    } else {
                        errors.push('Транскрипция А: позиция ' + wordPos + ' не найдена в п.2.');
                    }
                } else {
                    errors.push('Транскрипция А: слово "' + item5 + '" не найдено в п.1.');
                }
            } else {
                // --- Режим Б ---
                var innerWord = item5.replace(/\|/g, "").trim();
                var tParts = data["2"].split("|");
                var tWords = [];
                for (var ti = 0; ti < tParts.length; ti++) {
                    var tp2 = tParts[ti].trim();
                    if (tp2.length > 0) { tWords.push(tp2); }
                }
                var tPos = -1;
                for (var ti2 = 0; ti2 < tWords.length; ti2++) {
                    if (tWords[ti2].toLowerCase() === innerWord.toLowerCase()) { tPos = ti2 + 1; break; }
                }
                if (tPos > 0) {
                    setLayerText("CONTROL_WORDS", "TRANSCRIPTION", item5, errors);
                    var engTokens = (data["1"] || "").split(/\s+/);
                    var engWords  = [];
                    for (var ei = 0; ei < engTokens.length; ei++) {
                        var ew = engTokens[ei].replace(/^[.,!?—\-«»"']+|[.,!?—\-«»"']+$/g, "").trim();
                        if (ew.length > 0) { engWords.push(ew); }
                    }
                    if (tPos <= engWords.length) {
                        wordEngB = engWords[tPos - 1];
                    } else {
                        errors.push('Транскрипция Б: позиция ' + tPos + ' не найдена в п.1.');
                    }
                } else {
                    errors.push('Транскрипция Б: "' + innerWord + '" не найдена в п.2.');
                }
            }
        }

        // --- Пункт 3 → CONTROL_WORDS / RUS ---
        if (data["3"]) { setLayerText("CONTROL_WORDS", "RUS", data["3"], errors); }

        // --- Пункт 4 → CONTROL_ENG_DESCRIPTION / DESCRIPTION RUS ---
        if (data["4"]) {
            setLayerText("CONTROL_ENG_DESCRIPTION", "DESCRIPTION RUS", stripQuotes(data["4"]), errors);
        }

        // --- Пункт 5 → CONTROL_WORDS / Word ENG ---
        var wordEngValue = (wordEngB !== null) ? wordEngB : (data["5"] || "");
        if (wordEngValue) { setLayerText("CONTROL_WORDS", "Word ENG", wordEngValue, errors); }

        // --- Пункт 6 → CONTROL_WORDS / WORDS RU ---
        if (data["6"]) {
            setLayerText("CONTROL_WORDS", "WORDS RU", stripQuotes(data["6"]), errors);
        }

        // --- Пункт 7 → CONTROL_FINAL / TEXT NAME ACTOR 1 (без скобок) ---
        var actor = data["7"] ? cleanParens(data["7"]) : "";
        if (data["7"]) { setLayerText("CONTROL_FINAL", "TEXT NAME ACTOR 1", actor, errors); }

        // --- Пункт 8 → CONTROL_FINAL / TEXT NAME FILM ---
        if (data["8"]) { setLayerText("CONTROL_FINAL", "TEXT NAME FILM", data["8"], errors); }

        app.endUndoGroup();

        if (errors.length > 0) { alert("=== Итоговые ошибки ===\n" + errors.join("\n")); }
    }

    applyText();

}());
