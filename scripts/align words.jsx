// Скрипт для позиционирования слоев Word_X
// Обрабатывает две композиции:
//   CONTROL_ENG_DESCRIPTION — фраза из TEXT ENG, слои Word_1..Word_15
//   CONTROL_WORDS           — фраза из RU,       слои Word_1..Word_15

(function () {

    var TARGETS = [
        { compName: "CONTROL_ENG_DESCRIPTION", textLayerName: "TEXT ENG" },
        { compName: "CONTROL_WORDS",           textLayerName: "RUS" }
    ];

    // -------------------------------------------------------------------------
    // Helper: найти компу по имени
    // -------------------------------------------------------------------------
    function findComp(name) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof CompItem && it.name === name) { return it; }
        }
        return null;
    }

    // -------------------------------------------------------------------------
    // Основная функция: выравнивание Word_X в одной компе
    // -------------------------------------------------------------------------
    function alignWords(comp, textLayerName) {

        // Найти текстовый слой с фразой
        var textEngLayer = null;
        for (var i = 1; i <= comp.numLayers; i++) {
            if (comp.layer(i).name === textLayerName) {
                textEngLayer = comp.layer(i);
                break;
            }
        }

        if (!textEngLayer || !textEngLayer.property("Source Text")) {
            alert("Ошибка [" + comp.name + "]: Слой '" + textLayerName + "' не найден.");
            return;
        }

        var currentTime = comp.time;
        var mainTD      = textEngLayer.property("Source Text").value;
        var fullText    = mainTD.text;

        if (!fullText || fullText.trim() === "") {
            alert("Ошибка [" + comp.name + "]: Слой '" + textLayerName + "' не содержит текста.");
            return;
        }

        var words = fullText.split(" ").filter(function (w) { return w.length > 0; });

        if (words.length === 0) {
            alert("Ошибка [" + comp.name + "]: Не найдено слов в тексте.");
            return;
        }

        var mainRect   = textEngLayer.sourceRectAtTime(currentTime, false);
        var mainPos    = textEngLayer.property("Position").valueAtTime(currentTime, false);
        var mainAnchor = textEngLayer.property("Anchor Point").valueAtTime(currentTime, false);

        // Левая граница реального текста
        var mainLeftEdge = mainPos[0] - mainAnchor[0] + mainRect.left;

        // Собрать Word_1..Word_15
        var wordLayers  = [];
        var wordPattern = /^Word_(\d+)$/;

        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            var match = layer.name.match(wordPattern);
            if (match) {
                var wordNum = parseInt(match[1]);
                if (wordNum >= 1 && wordNum <= 15 && wordNum <= words.length) {
                    wordLayers.push({ layer: layer, wordNumber: wordNum });
                }
            }
        }

        if (wordLayers.length === 0) {
            alert("Ошибка [" + comp.name + "]: Не найдено слоёв Word_X.");
            return;
        }

        wordLayers.sort(function (a, b) { return a.wordNumber - b.wordNumber; });

        // Считываем per-character tracking из оригинального текстового слоя
        // (например -250 на пробелах перед пунктуацией)
        var charTrackings = [];
        for (var ci = 0; ci < fullText.length; ci++) {
            try { charTrackings.push(mainTD.characterRange(ci, ci + 1).tracking); }
            catch (e) { charTrackings.push(0); }
        }

        // Применяет per-character tracking на текущий TextDocument temp-слоя
        // srcOffset — смещение: какому символу fullText соответствует символ 0 в подстроке
        function applyCharTracking(prop, subLen, srcOffset) {
            var d = prop.value;
            var hasCustom = false;
            for (var ci = 0; ci < subLen; ci++) {
                var t = charTrackings[srcOffset + ci] || 0;
                if (t !== 0) { hasCustom = true; break; }
            }
            if (!hasCustom) { return; } // оптимизация — не трогаем если нет кастомного трекинга
            for (var ci = 0; ci < subLen; ci++) {
                var t = charTrackings[srcOffset + ci] || 0;
                if (t !== 0) {
                    try { var r = d.characterRange(ci, ci + 1); r.tracking = t; } catch (e) {}
                }
            }
            prop.setValue(d);
        }

        var tempLayer = null;

        try {
            // Временный слой для измерений — копируем стиль из текстового слоя
            tempLayer = comp.layers.addText("");
            var td    = tempLayer.property("Source Text").value;
            td.font          = mainTD.font;
            td.fontSize      = mainTD.fontSize;
            td.applyFill     = mainTD.applyFill;
            td.fillColor     = mainTD.fillColor;
            td.justification = mainTD.justification;
            td.tracking      = mainTD.tracking;
            td.leading       = mainTD.leading;
            tempLayer.property("Source Text").setValue(td);
            tempLayer.enabled = false;

            var tempProp       = tempLayer.property("Source Text");
            var processedCount = 0;
            var skippedCount   = 0;
            var searchPos      = 0;

            for (var w = 0; w < wordLayers.length; w++) {
                var wordInfo  = wordLayers[w];
                var wordNum   = wordInfo.wordNumber;
                var wordLayer = wordInfo.layer;

                var xPos = wordLayer.property("Transform").property("X Position");
                var yPos = wordLayer.property("Transform").property("Y Position");
                if (!xPos || !yPos) { skippedCount++; continue; }

                var currentWord = words[wordNum - 1];
                if (!currentWord || currentWord.length === 0) { skippedCount++; continue; }

                var startIndex = fullText.indexOf(currentWord, searchPos);
                if (startIndex === -1) { startIndex = fullText.indexOf(currentWord); }
                if (startIndex === -1) { skippedCount++; continue; }

                var endIndex  = startIndex + currentWord.length;
                searchPos     = endIndex;

                // Измеряем подстроку до конца слова (с per-char tracking от начала)
                td.text = fullText.substring(0, endIndex);
                tempProp.setValue(td);
                applyCharTracking(tempProp, endIndex, 0);
                var rectUntilWord = tempLayer.sourceRectAtTime(currentTime, false);

                // Измеряем ширину самого слова (с per-char tracking слова)
                td.text = currentWord;
                tempProp.setValue(td);
                applyCharTracking(tempProp, currentWord.length, startIndex);
                var rectWord = tempLayer.sourceRectAtTime(currentTime, false);

                if (rectWord.width === 0) { skippedCount++; continue; }

                var wordX = mainLeftEdge + (rectUntilWord.width - rectWord.width / 2);
                wordX     = Math.round(wordX * 2) / 2;

                if (isNaN(wordX) || !isFinite(wordX)) { skippedCount++; continue; }

                xPos.setValue(wordX);
                processedCount++;
            }


        } catch (e) {
            alert("ОШИБКА [" + comp.name + "]:\n" + e.toString() + "\nLine: " + e.line);
        } finally {
            try { if (tempLayer) { tempLayer.remove(); } } catch (e) {}
            // Удаляем безымянные слои на случай аварийного выхода
            for (var i = comp.numLayers; i >= 1; i--) {
                try { if (comp.layer(i).name === "") { comp.layer(i).remove(); } } catch (e) {}
            }
        }
    }

    // -------------------------------------------------------------------------
    // Запуск для обеих компов
    // -------------------------------------------------------------------------
    app.beginUndoGroup("Align Word Layers");

    for (var t = 0; t < TARGETS.length; t++) {
        var tgt  = TARGETS[t];
        var comp = findComp(tgt.compName);
        if (!comp) {
            alert("Ошибка: Композиция \"" + tgt.compName + "\" не найдена в проекте.");
            continue;
        }
        alignWords(comp, tgt.textLayerName);
    }

    app.endUndoGroup();

}());
