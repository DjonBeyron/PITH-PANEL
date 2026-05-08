(function () {

    // ── Helpers ──────────────────────────────────────────────────────────────

    function findComp(name) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof CompItem && item.name === name) return item;
        }
        return null;
    }

    function findLayer(comp, name) {
        for (var i = 1; i <= comp.numLayers; i++) {
            if (comp.layer(i).name === name) return comp.layer(i);
        }
        return null;
    }

    function f2t(frames, fps) { return frames / fps; }
    function t2f(time, fps)   { return Math.round(time * fps); }

    function getTopLayerDuration(comp) {
        if (comp.numLayers < 1) return 0;
        var lyr = comp.layer(1);
        return lyr.outPoint - lyr.inPoint;
    }

    // Удаляет 3й ключ Time Remap, ставит новый по длине видео.
    // Второй маркер слоя переставляет на key3Pos + 2 кадра.
    function setupTimeRemap(vsCompName, layerName, videoLengthSec, fps) {
        var vsComp = findComp(vsCompName);
        if (!vsComp) {
            alert("Ошибка Time Remap: Композиция \"" + vsCompName + "\" не найдена.");
            return false;
        }

        var vsLayer = findLayer(vsComp, layerName);
        if (!vsLayer) {
            alert("Ошибка Time Remap: Слой \"" + layerName + "\" не найден в \"" + vsCompName + "\".");
            return false;
        }

        var tr = vsLayer.property("Time Remap");
        if (!tr || !tr.isTimeVarying) {
            alert("Ошибка Time Remap: На слое \"" + layerName + "\" в \"" + vsCompName + "\" нет активного Time Remap.");
            return false;
        }

        if (tr.numKeys < 2) {
            alert("Ошибка Time Remap: В \"" + vsCompName + "\" / \"" + layerName + "\" ожидается минимум 2 ключа, найдено: " + tr.numKeys + ".");
            return false;
        }

        while (tr.numKeys >= 3) { tr.removeKey(3); }

        var videoFrames = Math.max(1, t2f(videoLengthSec, fps));
        var key2Time    = tr.keyTime(2);
        var key3Pos     = key2Time + f2t(videoFrames - 1, fps);
        var key3Value   = f2t(videoFrames - 1, fps);

        tr.setValueAtTime(key3Pos, key3Value);

        // Второй маркер слоя → key3Pos + 2 кадра
        var layerMarkers = vsLayer.property("Marker");
        if (layerMarkers.numKeys >= 2) {
            var mv2 = layerMarkers.keyValue(2);
            layerMarkers.removeKey(2);
            layerMarkers.setValueAtTime(key3Pos + f2t(2, fps), mv2);
        }

        return true;
    }

    function setLayerState(layer, visible, audio) {
        if (!layer) return;
        layer.enabled      = visible;
        layer.audioEnabled = audio;
    }

    function openInTimeline(comp) {
        if (comp) comp.openInViewer();
    }

    // ── Main ─────────────────────────────────────────────────────────────────

    var vs1 = findComp("VIDEO SOURCE");
    var vs2 = findComp("VIDEO SOURCE 2");
    var vs3 = findComp("VIDEO SOURCE 3");

    if (!vs1) { alert("Ошибка: Композиция \"VIDEO SOURCE\" не найдена.");   return; }
    if (!vs2) { alert("Ошибка: Композиция \"VIDEO SOURCE 2\" не найдена."); return; }
    if (!vs3) { alert("Ошибка: Композиция \"VIDEO SOURCE 3\" не найдена."); return; }

    var mode = null; // "single" | "triple"

    app.beginUndoGroup("Video Source Switch");

    try {

        var fps  = vs1.frameRate;
        var dur1 = getTopLayerDuration(vs1);
        var dur2 = getTopLayerDuration(vs2);
        var dur3 = getTopLayerDuration(vs3);

        var eps      = 1 / fps;

        var elemComp = findComp("ELEMENTS");
        if (!elemComp) { alert("Ошибка: Композиция \"ELEMENTS\" не найдена."); app.endUndoGroup(); return; }

        var layerVideo   = findLayer(elemComp, "VIDEO");
        var layerVideo13 = findLayer(elemComp, "VIDEO (1-3)");

        if (!layerVideo)   { alert("Ошибка: Слой \"VIDEO\" не найден в \"ELEMENTS\".");       app.endUndoGroup(); return; }
        if (!layerVideo13) { alert("Ошибка: Слой \"VIDEO (1-3)\" не найден в \"ELEMENTS\"."); app.endUndoGroup(); return; }

        var strokeComp = findComp("VIDEO_STROK");
        if (!strokeComp) { alert("Ошибка: Композиция \"VIDEO_STROK\" не найдена."); app.endUndoGroup(); return; }

        var strokeVS1 = findLayer(strokeComp, "Video settings 1");
        var strokeVS3 = findLayer(strokeComp, "Video settings 3");

        if (!strokeVS1) { alert("Ошибка: Слой \"Video settings 1\" не найден в \"VIDEO_STROK\"."); app.endUndoGroup(); return; }
        if (!strokeVS3) { alert("Ошибка: Слой \"Video settings 3\" не найден в \"VIDEO_STROK\"."); app.endUndoGroup(); return; }

        // Toggle: если сейчас активен VIDEO(1-3) → переключаем в single, иначе → triple
        var goTriple = !layerVideo13.enabled;

        if (!goTriple) {

            setLayerState(layerVideo,   true,  true);
            setLayerState(layerVideo13, false, false);
            setLayerState(strokeVS1,    true,  true);
            setLayerState(strokeVS3,    false, false);

            if (!setupTimeRemap("Video settings", "VIDEO SOURCE", dur1, fps)) { app.endUndoGroup(); return; }

            mode = "single";

        } else {

            setLayerState(layerVideo,   false, false);
            setLayerState(layerVideo13, true,  true);
            setLayerState(strokeVS1,    false, false);
            setLayerState(strokeVS3,    true,  true);

            if (!setupTimeRemap("Video settings",   "VIDEO SOURCE",   dur1, fps)) { app.endUndoGroup(); return; }
            if (!setupTimeRemap("Video settings 2", "VIDEO SOURCE 2", dur2, fps)) { app.endUndoGroup(); return; }
            if (!setupTimeRemap("Video settings 3", "VIDEO SOURCE 3", dur3, fps)) { app.endUndoGroup(); return; }

            mode = "triple";

        }

    } catch (e) {
        alert("Необработанная ошибка: " + e.toString());
    }

    app.endUndoGroup();

    if (mode === "single") {
        openInTimeline(vs1);
    } else if (mode === "triple") {
        openInTimeline(vs1);
        openInTimeline(vs2);
        openInTimeline(vs3);
    }

}());
