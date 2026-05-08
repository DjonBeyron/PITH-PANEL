// move_eng_voice_to_elements.jsx
// 1. Проверяет ENG_VOICE: если есть аудиослой — берёт его.
// 2. Помещает полный аудиофайл (без подрезки) в ELEMENTS с in/out = 0..duration.
// 3. Очищает аудиослои из: RU_VOICE, ENG_WORD_VOICE, ENG_VOICE, DESCRIPTION_VOICE.
// При успехе — тишина. При ошибке — алерт.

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

    function findAudioLayer(comp) {
        for (var i = 1; i <= comp.numLayers; i++) {
            var lyr = comp.layer(i);
            if (lyr.source && lyr.source instanceof FootageItem && lyr.source.hasAudio) {
                return lyr;
            }
        }
        return null;
    }

    function clearAudioLayers(comp) {
        for (var i = comp.numLayers; i >= 1; i--) {
            try {
                var lyr = comp.layer(i);
                if (lyr.source && lyr.source instanceof FootageItem && lyr.source.hasAudio) {
                    lyr.remove();
                }
            } catch (e) {}
        }
    }

    // -------------------------------------------------------------------------
    // Проверяем ENG_VOICE
    // -------------------------------------------------------------------------
    var engVoiceComp = findComp("ENG_VOICE");
    if (!engVoiceComp) {
        alert("Композиция \"ENG_VOICE\" не найдена в проекте."); return;
    }

    var srcLayer = findAudioLayer(engVoiceComp);
    if (!srcLayer) {
        alert("В композиции \"ENG_VOICE\" нет аудиослоёв."); return;
    }

    var audioSource = srcLayer.source;

    // -------------------------------------------------------------------------
    // Проверяем ELEMENTS
    // -------------------------------------------------------------------------
    var elementsComp = findComp("ELEMENTS");
    if (!elementsComp) {
        alert("Композиция \"ELEMENTS\" не найдена в проекте."); return;
    }

    // -------------------------------------------------------------------------
    // Основная работа
    // -------------------------------------------------------------------------
    app.beginUndoGroup("Move ENG_VOICE to ELEMENTS");

    try {
        // Кладём полный файл в ELEMENTS: startTime=0, inPoint=0, outPoint=длина файла
        var newLayer = elementsComp.layers.add(audioSource);
        newLayer.startTime = 0;
        newLayer.inPoint   = 0;
        newLayer.outPoint  = audioSource.duration;

        // Очищаем аудио в четырёх компах (включая ENG_VOICE)
        var clearTargets = ["RU_VOICE", "ENG_WORD_VOICE", "ENG_VOICE", "DESCRIPTION_VOICE"];
        for (var c = 0; c < clearTargets.length; c++) {
            var comp = findComp(clearTargets[c]);
            if (comp) { clearAudioLayers(comp); }
        }

    } catch (e) {
        app.endUndoGroup();
        alert("Ошибка при перемещении аудио:\n" + e.toString());
        return;
    }

    app.endUndoGroup();

}());
