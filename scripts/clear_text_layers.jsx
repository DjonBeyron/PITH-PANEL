// clear_text_layers.jsx
// 1. Очищает текстовые слои.
// 2. Читает текст из CONTROL_ENG_DESCRIPTION / TEXT ENG,
//    находит все аудио/видео FootageItem с таким именем (без расширения),
//    удаляет их со всех таймлайнов и из проекта.
// 3. Если TEXT ENG / RUS содержат знаки пунктуации — отменяет эффекты
//    fix_punct_tracking.jsx (удаляет PunctTracking-аниматоры, восстанавливает expressions).
// Запускается через File > Scripts > Run Script File — без панели.

(function () {

    // -------------------------------------------------------------------------
    // Те же группы, что в fix_punct_tracking.jsx
    // -------------------------------------------------------------------------
    var PUNCT_GROUPS = [
        {
            mainComp:  "CONTROL_ENG_DESCRIPTION",
            mainLayer: "TEXT ENG",
            targets: [
                { comp: "CONTROL_ENG_DESCRIPTION", layers: ["TEXT ARR"] },
                { comp: "CONTROL_WORDS",           layers: ["TEXT ENG", "ENG YELLOW"] },
                { comp: "ENG SET 1",               layers: ["TEXT ENG", "TEXT ENG GREEN WHITE", "TEXT ENG GREEN LIGTH", "TEXT ENG GREEN"] },
                { comp: "TEXT COLOR ARROW 1",      layers: ["TEXT"] }
            ]
        },
        {
            mainComp:  "CONTROL_WORDS",
            mainLayer: "RUS",
            targets: [
                { comp: "WORD RU",        allTextLayers: true },
                { comp: "CONTROL_WORDS",  layers: ["RUS YELLOW"] }
            ]
        }
    ];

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

    // Нормализация для сравнения имён:
    // убирает пробелы вокруг знаков препинания, схлопывает множественные пробелы, trim, lowercase.
    // "What are , you ?" → "what are, you?"
    function normalizeName(s) {
        return s
            .replace(/\s*([,!.?])\s*/g, "$1")  // убрать пробелы вокруг знаков препинания
            .replace(/\s+/g, " ")               // схлопнуть множественные пробелы
            .trim()
            .toLowerCase();
    }

    // Удаляет расширение файла: "clip.mp4" → "clip", "test.file.wav" → "test.file"
    function stripExtension(filename) {
        var dot = filename.lastIndexOf(".");
        if (dot > 0) { return filename.substring(0, dot); }
        return filename;
    }

    // -------------------------------------------------------------------------
    // Читает текст из TEXT ENG перед очисткой
    // -------------------------------------------------------------------------
    function getTextEng() {
        var comp = findComp("CONTROL_ENG_DESCRIPTION");
        if (!comp) { return null; }
        for (var i = 1; i <= comp.numLayers; i++) {
            if (comp.layer(i).name === "TEXT ENG") {
                try {
                    return comp.layer(i).property("Source Text").value.text;
                } catch(e) { return null; }
            }
        }
        return null;
    }

    // -------------------------------------------------------------------------
    // Удаление слоёв в каждой композиции, использующих данный FootageItem
    // -------------------------------------------------------------------------
    function removeLayersUsingItem(footageItem) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (!(it instanceof CompItem)) { continue; }
            // Идём с конца, чтобы индексы не съезжали при удалении
            for (var j = it.numLayers; j >= 1; j--) {
                try {
                    var lyr = it.layer(j);
                    if (lyr.source && lyr.source === footageItem) {
                        lyr.locked = false;
                        lyr.remove();
                    }
                } catch(e) { /* слой без source — пропускаем */ }
            }
        }
    }

    // -------------------------------------------------------------------------
    // Поиск и удаление медиафайлов по имени TEXT ENG
    // -------------------------------------------------------------------------
    function removeMediaByTextEng(textEng, errors) {
        if (!textEng || textEng.replace(/\s/g, "").length === 0) { return; }

        var needle = normalizeName(textEng);

        // Собираем подходящие FootageItem в массив (не удаляем сразу — индексы сдвигаются)
        var toRemove = [];
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (!(it instanceof FootageItem)) { continue; }

            // Пропускаем solid/null/placeholder (у них нет реального файла)
            if (it.mainSource instanceof SolidSource) { continue; }

            var itemNorm = normalizeName(stripExtension(it.name));
            if (itemNorm === needle) { toRemove.push(it); }
        }

        for (var k = 0; k < toRemove.length; k++) {
            removeLayersUsingItem(toRemove[k]);
            toRemove[k].remove();
        }
    }

    // -------------------------------------------------------------------------
    // Общая функция: удалить все слои из компа + их FootageItem-источники
    // -------------------------------------------------------------------------
    function clearCompLayers(compName, errors) {
        var comp = findComp(compName);
        if (!comp) {
            errors.push('Компа не найдена: "' + compName + '"');
            return;
        }

        // Собираем уникальные FootageItem-источники до удаления слоёв
        var sources = [];
        for (var i = 1; i <= comp.numLayers; i++) {
            try {
                var src = comp.layer(i).source;
                if (src instanceof FootageItem) {
                    var found = false;
                    for (var k = 0; k < sources.length; k++) {
                        if (sources[k] === src) { found = true; break; }
                    }
                    if (!found) { sources.push(src); }
                }
            } catch(e) {}
        }

        // Удаляем все слои из компа (с конца, чтобы индексы не съезжали)
        for (var j = comp.numLayers; j >= 1; j--) {
            try {
                comp.layer(j).locked = false;
                comp.layer(j).remove();
            } catch(e) {}
        }

        // Удаляем источники из проекта если они больше нигде не используются
        for (var m = 0; m < sources.length; m++) {
            try {
                sources[m].remove();
            } catch(e) {
                // Источник используется в другом месте — не трогаем
            }
        }
    }

    // -------------------------------------------------------------------------
    // Revert fix_punct_tracking: cleanAnimators + restore expressions
    // -------------------------------------------------------------------------

    var ANIMATOR_NAME = "PunctTracking";

    function hasPunct(text) {
        return /[.,!?]/.test(text);
    }

    function getLayerText(comp, layerName) {
        for (var i = 1; i <= comp.numLayers; i++) {
            if (comp.layer(i).name === layerName) {
                try { return comp.layer(i).property("Source Text").value.text; } catch(e) {}
            }
        }
        return "";
    }

    function cleanAnimators(layer) {
        try {
            var grp = layer.property("ADBE Text Properties").property("ADBE Text Animators");
            for (var a = grp.numProperties; a >= 1; a--) {
                if (grp.property(a).name === ANIMATOR_NAME) { grp.property(a).remove(); }
            }
        } catch(e) {}
    }

    function enableExpression(layer) {
        try {
            var tp = layer.property("Source Text");
            if (!tp.expressionEnabled && tp.expression && tp.expression !== "") {
                tp.expressionEnabled = true;
            }
        } catch(e) {}
    }

    function isTextLayer(layer) {
        try { return !!(layer.property("Source Text")); } catch(e) { return false; }
    }

    // Шаг 1 (до clearLayers): удалить PunctTracking-аниматоры на всех затронутых слоях
    function cleanPunctAnimators() {
        for (var g = 0; g < PUNCT_GROUPS.length; g++) {
            var group = PUNCT_GROUPS[g];

            var mainComp = findComp(group.mainComp);
            if (!mainComp) { continue; }

            var text = getLayerText(mainComp, group.mainLayer);
            if (!hasPunct(text)) { continue; }

            // Очищаем аниматоры на главном слое
            for (var i = 1; i <= mainComp.numLayers; i++) {
                if (mainComp.layer(i).name === group.mainLayer) {
                    cleanAnimators(mainComp.layer(i));
                    break;
                }
            }

            // Очищаем аниматоры на target-слоях
            for (var t = 0; t < group.targets.length; t++) {
                var target = group.targets[t];
                var comp = findComp(target.comp);
                if (!comp) { continue; }

                if (target.allTextLayers) {
                    for (var li = 1; li <= comp.numLayers; li++) {
                        if (isTextLayer(comp.layer(li))) { cleanAnimators(comp.layer(li)); }
                    }
                } else {
                    for (var ln = 0; ln < target.layers.length; ln++) {
                        for (var li = 1; li <= comp.numLayers; li++) {
                            if (comp.layer(li).name === target.layers[ln]) {
                                cleanAnimators(comp.layer(li));
                                break;
                            }
                        }
                    }
                }
            }
        }
    }

    // Шаг 2 (после clearLayers): восстановить expressions на target-слоях
    // (main-слои TEXT ENG / RUS очищены clearLayers — их expression не трогаем)
    function restorePunctExpressions(punctWasActive) {
        for (var g = 0; g < PUNCT_GROUPS.length; g++) {
            var group = PUNCT_GROUPS[g];
            if (!punctWasActive[g]) { continue; }

            for (var t = 0; t < group.targets.length; t++) {
                var target = group.targets[t];
                var comp = findComp(target.comp);
                if (!comp) { continue; }

                if (target.allTextLayers) {
                    for (var li = 1; li <= comp.numLayers; li++) {
                        if (isTextLayer(comp.layer(li))) { enableExpression(comp.layer(li)); }
                    }
                } else {
                    for (var ln = 0; ln < target.layers.length; ln++) {
                        for (var li = 1; li <= comp.numLayers; li++) {
                            if (comp.layer(li).name === target.layers[ln]) {
                                enableExpression(comp.layer(li));
                                break;
                            }
                        }
                    }
                }
            }
        }
    }

    // Запоминаем до очистки, в каких группах была пунктуация
    function snapshotPunctState() {
        var state = [];
        for (var g = 0; g < PUNCT_GROUPS.length; g++) {
            var group = PUNCT_GROUPS[g];
            var mainComp = findComp(group.mainComp);
            if (!mainComp) { state.push(false); continue; }
            var text = getLayerText(mainComp, group.mainLayer);
            state.push(hasPunct(text));
        }
        return state;
    }

    // -------------------------------------------------------------------------
    // Очистка текстовых слоёв
    // -------------------------------------------------------------------------
    function clearLayers(errors) {
        var targets = [
            { comp: "ELEMENTS",                 layer: "GLOBAL TEXT SOURCE" },
            { comp: "CONTROL_ENG_DESCRIPTION",  layer: "TEXT ENG"           },
            { comp: "CONTROL_WORDS",            layer: "TRANSCRIPTION"      },
            { comp: "CONTROL_WORDS",            layer: "RUS"                },
            { comp: "CONTROL_ENG_DESCRIPTION",  layer: "DESCRIPTION RUS"    },
            { comp: "CONTROL_WORDS",            layer: "Word ENG"           },
            { comp: "CONTROL_WORDS",            layer: "WORDS RU"           },
            { comp: "CONTROL_FINAL",            layer: "TEXT NAME ACTOR 1"  },
            { comp: "CONTROL_FINAL",            layer: "TEXT NAME FILM"     }
        ];
        for (var t = 0; t < targets.length; t++) {
            setLayerText(targets[t].comp, targets[t].layer, "", errors);
        }
    }

    // -------------------------------------------------------------------------
    // Main
    // -------------------------------------------------------------------------
    function run() {
        // Читаем TEXT ENG ДО очистки
        var textEng = getTextEng();

        // Запоминаем, в каких punct-группах была пунктуация (до очистки)
        var punctState = [false, false];
        try { punctState = snapshotPunctState(); } catch(e) {}

        var errors = [];
        app.beginUndoGroup("Clear Text Layers + Remove Media");

        // 0. Удаляем PunctTracking-аниматоры (если была пунктуация)
        try { cleanPunctAnimators(); } catch(e) {}

        // 1. Удаляем медиафайлы по имени TEXT ENG
        removeMediaByTextEng(textEng, errors);

        // 2. Очищаем VIDEO SOURCE и VIDEO SOURCE SM (все слои + их источники)
        clearCompLayers("VIDEO SOURCE",    errors);
        clearCompLayers("VIDEO SOURCE SM", errors);

        // 3. Очищаем текстовые слои (всегда, независимо от пунктуации)
        clearLayers(errors);

        // 4. Восстанавливаем expressions на target-слоях punct-групп
        try { restorePunctExpressions(punctState); } catch(e) {}

        app.endUndoGroup();

        if (errors.length > 0) {
            alert("=== Ошибки ===\n" + errors.join("\n"));
        }
    }

    run();

}());
