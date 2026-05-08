// tracking_off.jsx
// Отменяет результаты fix_punct_tracking.jsx:
//   1. Удаляет аниматор PunctTracking со всех затронутых слоёв
//   2. Убирает вставленный пробел перед пунктуацией (возвращает исходный текст)
//   3. Включает expressions на свойстве Source Text (если expression есть)

(function () {

    app.beginUndoGroup("Tracking Off");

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

    function findComp(name) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof CompItem && it.name === name) { return it; }
        }
        return null;
    }

    function isTextLayer(layer) {
        try { return !!(layer.property("Source Text")); } catch (e) { return false; }
    }

    function cleanAnimators(layer) {
        try {
            var grp = layer.property("ADBE Text Properties").property("ADBE Text Animators");
            for (var a = grp.numProperties; a >= 1; a--) {
                if (grp.property(a).name === ANIMATOR_NAME) { grp.property(a).remove(); }
            }
        } catch (e) {}
    }

    function findSpaceIndices(text) {
        var idxs = [];
        for (var i = 1; i < text.length; i++) {
            if (PUNCT.indexOf(text[i]) >= 0 && text[i - 1] === " ") {
                idxs.push(i - 1);
            }
        }
        return idxs;
    }

    function removeInsertedSpaces(text) {
        var result = "";
        for (var i = 0; i < text.length; i++) {
            if (text[i] === " " && i + 1 < text.length && PUNCT.indexOf(text[i + 1]) >= 0) {
                continue;
            }
            result += text[i];
        }
        result = result.replace(/([.,!?])  /g, "$1 ");
        return result;
    }

    function resetLayer(layer, compName, errors) {
        if (!isTextLayer(layer)) { return; }

        var wasLocked = layer.locked;
        if (wasLocked) { layer.locked = false; }

        try {
            cleanAnimators(layer);

            var tp = layer.property("Source Text");

            var exprExists = false;
            try { exprExists = tp.expression && tp.expression.length > 0; } catch (e) {}

            if (exprExists) {
                try { tp.expressionEnabled = true; } catch (e) {}
            }

            var hasActiveExpr = false;
            try { hasActiveExpr = tp.expressionEnabled && exprExists; } catch (e) {}

            if (!hasActiveExpr) {
                var doc      = tp.value;
                var origText = doc.text;
                var cleaned  = removeInsertedSpaces(origText);

                if (cleaned !== origText) {
                    doc.text = cleaned;
                    tp.setValue(doc);
                }

                var doc2 = tp.value;
                var idxs = findSpaceIndices(doc2.text);
                if (idxs.length > 0) {
                    for (var s = 0; s < idxs.length; s++) {
                        try {
                            var rng = doc2.characterRange(idxs[s], idxs[s] + 1);
                            rng.tracking = 0;
                        } catch (e) {}
                    }
                    tp.setValue(doc2);
                }
            }

        } catch (e) {
            errors.push("ERROR [" + compName + "/" + layer.name + "]: " + e);
        }

        if (wasLocked) { layer.locked = true; }
    }

    function processGroup(group, errors) {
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

        resetLayer(mainLayer, group.mainComp, errors);

        for (var t = 0; t < group.targets.length; t++) {
            var target = group.targets[t];
            var comp   = findComp(target.comp);
            if (!comp) { errors.push("Comp not found: \"" + target.comp + "\""); continue; }

            if (target.allTextLayers) {
                for (var li = 1; li <= comp.numLayers; li++) {
                    var lyr = comp.layer(li);
                    if (isTextLayer(lyr)) { resetLayer(lyr, target.comp, errors); }
                }
            } else {
                for (var ln = 0; ln < target.layers.length; ln++) {
                    var lyr = null;
                    for (var li = 1; li <= comp.numLayers; li++) {
                        if (comp.layer(li).name === target.layers[ln]) { lyr = comp.layer(li); break; }
                    }
                    if (!lyr) { errors.push("Layer not found: \"" + target.layers[ln] + "\" in \"" + target.comp + "\""); continue; }
                    resetLayer(lyr, target.comp, errors);
                }
            }
        }
    }

    var errors = [];

    for (var g = 0; g < GROUPS.length; g++) {
        processGroup(GROUPS[g], errors);
    }

    if (errors.length > 0) { alert(errors.join("\n\n")); }

    app.endUndoGroup();

}());
