// fix_punct_tracking.jsx
// Группа 1: главный слой CONTROL_ENG_DESCRIPTION / TEXT ENG → копии в связанные слои
// Группа 2: главный слой CONTROL_WORDS / RUS → копии в WORD RU (все текстовые) + RUS YELLOW

(function () {

    app.beginUndoGroup("Fix Punct Tracking");

    var PUNCT         = ".,!?";
    var ANIMATOR_NAME = "PunctTracking";

    var GROUPS = [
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
                { comp: "WORD RU", allTextLayers: true },
                { comp: "CONTROL_WORDS", layers: ["RUS YELLOW"] }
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

    function isTextLayer(layer) {
        try { return !!(layer.property("Source Text")); } catch(e) { return false; }
    }

    function cleanAnimators(layer) {
        try {
            var grp = layer.property("ADBE Text Properties").property("ADBE Text Animators");
            for (var a = grp.numProperties; a >= 1; a--) {
                if (grp.property(a).name === ANIMATOR_NAME) { grp.property(a).remove(); }
            }
        } catch(e) {}
    }

    function getSpaceIndices(origText, addMissing) {
        var newText = "", idxs = [];
        for (var i = 0; i < origText.length; i++) {
            var ch = origText[i], isPunct = PUNCT.indexOf(ch) >= 0;
            if (isPunct) {
                var lastNS = "";
                for (var j = newText.length - 1; j >= 0; j--) {
                    if (newText[j] !== " ") { lastNS = newText[j]; break; }
                }
                if (PUNCT.indexOf(lastNS) < 0) {
                    var prev = newText.length > 0 ? newText[newText.length - 1] : "";
                    if (prev !== " ") { if (addMissing) { idxs.push(newText.length); newText += " "; } }
                    else { idxs.push(newText.length - 1); }
                }
            }
            newText += ch;
        }
        return { text: newText, indices: idxs };
    }

    // Применяет текст + tracking к одному слою, сохраняя его собственный стиль
    function applyToLayer(layer, compName, parsedText, idxs, errors) {
        if (!isTextLayer(layer)) { return; }

        var wasLocked = layer.locked;
        if (wasLocked) { layer.locked = false; }

        try {
            cleanAnimators(layer);
            var tp = layer.property("Source Text");

            if (tp.numKeys > 0) {
                errors.push("WARNING [" + compName + "/" + layer.name + "]: has keyframes — only base value updated.");
            }

            // Отключаем expression чтобы получить и записать базовый стиль слоя
            if (tp.expressionEnabled) { tp.expressionEnabled = false; }

            // Проверка — уже применено?
            var alreadyApplied = false;
            try {
                if (tp.value.characterRange(idxs[0], idxs[0] + 1).tracking === -250) { alreadyApplied = true; }
            } catch(e) {}

            if (!alreadyApplied) {
                // Берём собственный стиль слоя, меняем только текст
                var targetDoc  = tp.value;
                targetDoc.text = parsedText;
                tp.setValue(targetDoc);

                // Применяем tracking -250 через characterRange
                var targetDoc2 = tp.value;
                for (var s = 0; s < idxs.length; s++) {
                    try { var rng = targetDoc2.characterRange(idxs[s], idxs[s] + 1); rng.tracking = -250; } catch(e) {}
                }
                tp.setValue(targetDoc2);
            }

        } catch(e) {
            errors.push("ERROR [" + compName + "/" + layer.name + "]: " + e);
        }

        if (wasLocked) { layer.locked = true; }
    }

    // -------------------------------------------------------------------------
    // Обрабатывает одну группу (главный слой + его копии)
    // -------------------------------------------------------------------------
    function processGroup(group, errors) {
        // Найти главный слой
        var mainComp = findComp(group.mainComp);
        if (!mainComp) { errors.push("Comp not found: \"" + group.mainComp + "\""); return; }

        var mainLayer = null;
        for (var li = 1; li <= mainComp.numLayers; li++) {
            if (mainComp.layer(li).name === group.mainLayer) { mainLayer = mainComp.layer(li); break; }
        }
        if (!mainLayer || !isTextLayer(mainLayer)) {
            errors.push("Layer not found: \"" + group.mainLayer + "\" in \"" + group.mainComp + "\"");
            return;
        }

        cleanAnimators(mainLayer);

        var mainTextProp = mainLayer.property("Source Text");
        var mainDoc      = mainTextProp.value;
        var parsed       = getSpaceIndices(mainDoc.text, true);
        var idxs         = parsed.indices;

        // Нет пунктуации — ничего не делаем, expressions не трогаем
        if (idxs.length === 0) { return; }

        // Применяем на главный слой
        var mainDone = true;
        for (var s = 0; s < idxs.length; s++) {
            try { if (mainDoc.characterRange(idxs[s], idxs[s] + 1).tracking !== -250) { mainDone = false; break; } }
            catch(e) { mainDone = false; break; }
        }

        if (!mainDone) {
            if (parsed.text !== mainDoc.text) { mainDoc.text = parsed.text; mainTextProp.setValue(mainDoc); }
            var doc2 = mainTextProp.value;
            for (var s = 0; s < idxs.length; s++) {
                try { var r = doc2.characterRange(idxs[s], idxs[s] + 1); r.tracking = -250; } catch(e) {}
            }
            mainTextProp.setValue(doc2);
        }

        // Обходим все targets
        for (var t = 0; t < group.targets.length; t++) {
            var target = group.targets[t];
            var comp   = findComp(target.comp);
            if (!comp) { errors.push("Comp not found: \"" + target.comp + "\""); continue; }

            if (target.allTextLayers) {
                // Все текстовые слои в компе
                for (var li = 1; li <= comp.numLayers; li++) {
                    var layer = comp.layer(li);
                    if (isTextLayer(layer)) {
                        applyToLayer(layer, target.comp, parsed.text, idxs, errors);
                    }
                }
            } else {
                // Конкретные именованные слои
                for (var ln = 0; ln < target.layers.length; ln++) {
                    var layerName = target.layers[ln];
                    var layer     = null;
                    for (var li = 1; li <= comp.numLayers; li++) {
                        if (comp.layer(li).name === layerName) { layer = comp.layer(li); break; }
                    }
                    if (!layer) { errors.push("Layer not found: \"" + layerName + "\" in \"" + target.comp + "\""); continue; }
                    applyToLayer(layer, target.comp, parsed.text, idxs, errors);
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // Запуск всех групп
    // -------------------------------------------------------------------------
    var errors = [];

    for (var g = 0; g < GROUPS.length; g++) {
        processGroup(GROUPS[g], errors);
    }

    if (errors.length > 0) { alert(errors.join("\n\n")); }

    app.endUndoGroup();

}());
