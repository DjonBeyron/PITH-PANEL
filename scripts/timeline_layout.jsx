(function () {

    // ── Helpers ──────────────────────────────────────────────────────────────

    function findComp(name) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var item = app.project.item(i);
            if (item instanceof CompItem && item.name === name) {
                return item;
            }
        }
        return null;
    }

    function findLayer(comp, name) {
        for (var i = 1; i <= comp.numLayers; i++) {
            if (comp.layer(i).name === name) {
                return comp.layer(i);
            }
        }
        return null;
    }

    // Shift layer so its inPoint lands at targetCompTime (preserves duration)
    function moveLayer(layer, targetCompTime) {
        layer.startTime = targetCompTime - (layer.inPoint - layer.startTime);
    }

    function f2t(frames, fps) {
        return frames / fps;
    }

    function t2f(time, fps) {
        return Math.round(time * fps);
    }

    // Возвращает длину (в кадрах) видеослоя с inPoint≈0 из указанной SOURCE-компы.
    // Возвращает -1 если комп или слой не найден.
    function getVideoLengthFromComp(sourceCompName, fps) {
        var comp = findComp(sourceCompName);
        if (!comp) return -1;
        for (var i = 1; i <= comp.numLayers; i++) {
            var lyr = comp.layer(i);
            if (!(lyr instanceof AVLayer)) continue;
            if (Math.abs(lyr.inPoint) <= 1 / fps) return t2f(lyr.outPoint, fps);
        }
        return -1;
    }

    // ── Time Remap: Video settings N / VIDEO SOURCE ───────────────────────────
    // vsCompName — имя компа ("Video settings" / "Video settings 2" / "Video settings 3")
    // videoLength — длина в кадрах
    // Запускается до позиционирования слоёв.
    // Если есть 3й ключ — удаляет его.
    // Если нет — добавляет: позиция = key2_time + videoLength, значение = videoLength (в секундах).
    function setupTimeRemap(vsCompName, vsLayerName, videoLength, fps) {
        var vsComp = findComp(vsCompName);
        if (!vsComp) {
            alert("Time Remap: Композиция \"" + vsCompName + "\" не найдена.");
            return false;
        }

        var vsLayer = findLayer(vsComp, vsLayerName);
        if (!vsLayer) {
            alert("Time Remap: Слой \"" + vsLayerName + "\" не найден в \"" + vsCompName + "\".");
            return false;
        }

        var tr = vsLayer.property("Time Remap");
        if (!tr || !tr.isTimeVarying) {
            alert("Time Remap: На слое \"VIDEO SOURCE\" нет свойства Time Remap или оно неактивно (\"" + vsCompName + "\").");
            return false;
        }

        if (tr.numKeys < 2) {
            alert("Time Remap: Ожидается минимум 2 ключа, найдено: " + tr.numKeys + " (\"" + vsCompName + "\"). Операция пропущена.");
            return false;
        }

        // Удаляем 3й ключ если есть (и любые последующие)
        while (tr.numKeys >= 3) { tr.removeKey(3); }

        // Добавляем новый 3й ключ
        var key2Time  = tr.keyTime(2);
        var key3Pos   = key2Time + f2t(videoLength - 1, fps);
        var key3Value = f2t(videoLength - 1, fps);

        tr.setValueAtTime(key3Pos, key3Value);

        // Ставим 2й маркер слоя VIDEO SOURCE на key3Pos + 1 кадр
        var layerMarkers = vsLayer.property("Marker");
        if (layerMarkers.numKeys < 2) {
            alert("Time Remap: На слое \"" + vsLayerName + "\" менее 2 маркеров — маркер не перемещён (\"" + vsCompName + "\").");
        } else {
            var mv2 = layerMarkers.keyValue(2);
            layerMarkers.removeKey(2);
            layerMarkers.setValueAtTime(key3Pos + f2t(1, fps), mv2);
        }

        return true;
    }

    // ── CONTROL_ENG_DESCRIPTION: VIDEO SOURCE SM → ENG_VOICE → DESCRIPTION_VOICE ──
    function setupControlEngDescription(fps) {
        var comp = findComp("CONTROL_ENG_DESCRIPTION");
        if (!comp) { alert("Ошибка: Композиция \"CONTROL_ENG_DESCRIPTION\" не найдена."); return false; }

        var videoSourceSM = findLayer(comp, "VIDEO SOURCE SM");
        if (!videoSourceSM) { alert("Ошибка: Слой \"VIDEO SOURCE SM\" не найден в CONTROL_ENG_DESCRIPTION."); return false; }

        var engVoice = findLayer(comp, "ENG_VOICE");
        if (!engVoice) { alert("Ошибка: Слой \"ENG_VOICE\" не найден в CONTROL_ENG_DESCRIPTION."); return false; }

        var descVoice = findLayer(comp, "DESCRIPTION_VOICE");
        if (!descVoice) { alert("Ошибка: Слой \"DESCRIPTION_VOICE\" не найден в CONTROL_ENG_DESCRIPTION."); return false; }

        // VIDEO SOURCE SM всегда с начала компы
        moveLayer(videoSourceSM, 0);

        // ENG_VOICE через 20 кадров после VIDEO SOURCE SM
        moveLayer(engVoice, videoSourceSM.outPoint + f2t(20, fps));

        // DESCRIPTION_VOICE через 20 кадров после ENG_VOICE
        moveLayer(descVoice, engVoice.outPoint + f2t(20, fps));

        // Длительность компы = VIDEO SOURCE SM + 20 + ENG_VOICE + 20 + DESCRIPTION_VOICE + 20
        comp.duration = descVoice.outPoint + f2t(20, fps);

        return true;
    }

    // ── CONTROL_WORDS: позиционирование RU_VOICE + ENG_WORD_VOICE ────────────
    function setupControlWords(fps) {
        var comp = findComp("CONTROL_WORDS");
        if (!comp) { alert("Ошибка: Композиция \"CONTROL_WORDS\" не найдена."); return false; }

        var ruVoice = findLayer(comp, "RU_VOICE");
        if (!ruVoice) { alert("Ошибка: Слой \"RU_VOICE\" не найден в CONTROL_WORDS."); return false; }

        var engWordVoice = findLayer(comp, "ENG_WORD_VOICE");
        if (!engWordVoice) { alert("Ошибка: Слой \"ENG_WORD_VOICE\" не найден в CONTROL_WORDS."); return false; }

        // RU_VOICE с начала компы
        moveLayer(ruVoice, 0);

        // ENG_WORD_VOICE через 20 кадров после RU_VOICE
        moveLayer(engWordVoice, ruVoice.outPoint + f2t(20, fps));

        // Длительность компы = RU_VOICE + 20 + ENG_WORD_VOICE + 20
        comp.duration = engWordVoice.outPoint + f2t(20, fps);

        return true;
    }

    // ── Main ─────────────────────────────────────────────────────────────────

    app.beginUndoGroup("Timeline Layout");

    try {

        // ── Step 1: Find ELEMENTS comp ────────────────────────────────────────
        var elemComp = findComp("ELEMENTS");
        if (!elemComp) {
            alert("Ошибка: Композиция \"ELEMENTS\" не найдена.");
            app.endUndoGroup();
            return;
        }
        var fps = elemComp.frameRate;

        // ── Step 2: Find [ CONTROL ] PROGRESS BAR ────────────────────────────
        var progressBar = findLayer(elemComp, "[ CONTROL ] PROGRESS BAR");
        if (!progressBar) {
            alert("Ошибка: Слой \"[ CONTROL ] PROGRESS BAR\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }

        // ── Step 3: Считываем длины из всех трёх VIDEO SOURCE компов ─────────
        var sourceCompNames    = ["VIDEO SOURCE",   "VIDEO SOURCE 2",   "VIDEO SOURCE 3"];
        var settingsCompNames  = ["Video settings", "Video settings 2", "Video settings 3"];
        var settingsLayerNames = ["VIDEO SOURCE",   "VIDEO SOURCE 2",   "VIDEO SOURCE 3"];
        var videoLengths       = [];

        for (var si = 0; si < sourceCompNames.length; si++) {
            var vl = getVideoLengthFromComp(sourceCompNames[si], fps);
            if (vl < 0) {
                alert("Ошибка: В \"" + sourceCompNames[si] + "\" не найден слой начинающийся с 0 (или комп не существует).");
                app.endUndoGroup();
                return;
            }
            videoLengths.push(vl);
        }

        var videoLength = videoLengths[0]; // основная длина (VIDEO SOURCE) — для прогресс-бара и прочих шагов

        // ── Time Remap (до позиционирования слоёв) ────────────────────────────
        // Если все три длины равны — time remap только для Video settings 1.
        // Если хотя бы одна отличается — time remap для каждого Video settings N.
        var allEqual = true;
        for (var si = 1; si < videoLengths.length; si++) {
            if (videoLengths[si] !== videoLengths[0]) { allEqual = false; break; }
        }

        if (allEqual) {
            if (!setupTimeRemap(settingsCompNames[0], settingsLayerNames[0], videoLengths[0], fps)) {
                app.endUndoGroup(); return;
            }
        } else {
            for (var si = 0; si < settingsCompNames.length; si++) {
                if (!setupTimeRemap(settingsCompNames[si], settingsLayerNames[si], videoLengths[si], fps)) {
                    app.endUndoGroup(); return;
                }
            }
        }

        // ── CONTROL_ENG_DESCRIPTION ───────────────────────────────────────────
        if (!setupControlEngDescription(fps)) { app.endUndoGroup(); return; }

        // ── CONTROL_WORDS ─────────────────────────────────────────────────────
        if (!setupControlWords(fps)) { app.endUndoGroup(); return; }

        // ── Steps 4-5: Move PROGRESS BAR → frame 152 + videoLength ───────────
        moveLayer(progressBar, f2t(152 + videoLength, fps));

        // ── Step 6: Move [ CONTROL ] TITLE → progressBar.outPoint + длительность "VOICE <x2" ──
        var voiceX2Comp = findComp("VIDEO SOURCE SM");
        if (!voiceX2Comp) {
            alert("Ошибка: Композиция \"VIDEO SOURCE SM\" не найдена.");
            app.endUndoGroup();
            return;
        }
        var voiceX2Duration = voiceX2Comp.duration; // секунды

        var titleLayer = findLayer(elemComp, "[ CONTROL ] TITLE");
        if (!titleLayer) {
            alert("Ошибка: Слой \"[ CONTROL ] TITLE\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(titleLayer, progressBar.outPoint + voiceX2Duration - 1 / fps);

        // ── Step 7: Move ENG_VOICE → TITLE marker #1 ─────────────────────────
        var titleMarkers = titleLayer.property("Marker");
        if (titleMarkers.numKeys < 1) {
            alert("Ошибка: У слоя \"[ CONTROL ] TITLE\" нет маркера #1.");
            app.endUndoGroup();
            return;
        }
        var markerCompTime = titleMarkers.keyTime(1);

        var engVoice = findLayer(elemComp, "ENG_VOICE");
        if (!engVoice) {
            alert("Ошибка: Слой \"ENG_VOICE\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(engVoice, markerCompTime);

        // ── Step 8: Move RU_VOICE → engVoice.outPoint + 20 ───────────────────
        var ruVoice = findLayer(elemComp, "RU_VOICE");
        if (!ruVoice) {
            alert("Ошибка: Слой \"RU_VOICE\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(ruVoice, engVoice.outPoint + f2t(10, fps));

        // ── Step 9: Move [ CONTROL ] DESCRIPTION → ruVoice.outPoint + 10 ─────
        var descriptionCtrl = findLayer(elemComp, "[ CONTROL ] DESCRIPTION");
        if (!descriptionCtrl) {
            alert("Ошибка: Слой \"[ CONTROL ] DESCRIPTION\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(descriptionCtrl, ruVoice.outPoint + f2t(10, fps));

        // ── Step 10: Move DESCRIPTION_VOICE → ruVoice.outPoint + 24 ──────────
        var descVoice = findLayer(elemComp, "DESCRIPTION_VOICE");
        if (!descVoice) {
            alert("Ошибка: Слой \"DESCRIPTION_VOICE\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(descVoice, ruVoice.outPoint + f2t(10, fps));

        // ── Step 11: Move TRANSITION 1 → descVoice.outPoint + 20 ─────────────
        var transition1 = findLayer(elemComp, "TRANSITION 1");
        if (!transition1) {
            alert("Ошибка: Слой \"TRANSITION 1\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(transition1, descVoice.outPoint + f2t(20, fps));

        // ── Step 12: Move [ CONTROL ] WORD → transition1.outPoint + 50 + videoLength
        var ctrlWord = findLayer(elemComp, "[ CONTROL ]  WORD");
        if (!ctrlWord) {
            alert("Ошибка: Слой \"[ CONTROL ]  WORD\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(ctrlWord, transition1.outPoint + f2t(30 + videoLength, fps));
        var ctrlWordStart = ctrlWord.inPoint;

        // ── Step 14: Move ENG_WORD_VOICE → ctrlWordStart ─────────────────────
        var engWordVoice = findLayer(elemComp, "ENG_WORD_VOICE");
        if (!engWordVoice) {
            alert("Ошибка: Слой \"ENG_WORD_VOICE\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(engWordVoice, ctrlWordStart);

        // ── Step 15: Set markers on [ CONTROL ] WORD from EWV audio ──────────
        var ewvSource = engWordVoice.source;
        if (!ewvSource || !(ewvSource instanceof CompItem)) {
            alert("Ошибка: Источник слоя \"ENG_WORD_VOICE\" не является композицией.");
            app.endUndoGroup();
            return;
        }

        var audioLayers = [];
        for (var i = 1; i <= ewvSource.numLayers; i++) {
            audioLayers.push(ewvSource.layer(i));
        }
        if (audioLayers.length < 2) {
            alert("Ошибка: В \"ENG_WORD_VOICE\" меньше 2 слоёв (найдено: " + audioLayers.length + ").");
            app.endUndoGroup();
            return;
        }
        audioLayers.sort(function (a, b) { return a.inPoint - b.inPoint; });

        var marker1_ewv_time  = audioLayers[0].outPoint + f2t(20, fps);
        var marker2_ewv_time  = audioLayers[1].outPoint + f2t(20, fps);
        var marker1_comp_time = engWordVoice.inPoint + marker1_ewv_time;
        var marker2_comp_time = engWordVoice.inPoint + marker2_ewv_time;

        var cwMarkerProp = ctrlWord.property("Marker");
        while (cwMarkerProp.numKeys > 0) { cwMarkerProp.removeKey(1); }
        cwMarkerProp.setValueAtTime(marker1_comp_time, new MarkerValue(""));
        cwMarkerProp.setValueAtTime(marker2_comp_time, new MarkerValue(""));

        // ── Step 16: Move TRANSITION 2 → engWordVoice.outPoint + 20 ──────────
        var transition2 = findLayer(elemComp, "TRANSITION 2");
        if (!transition2) {
            alert("Ошибка: Слой \"TRANSITION 2\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(transition2, engWordVoice.outPoint + f2t(20, fps));

        // ── Step 17: Move [ CONTROL ] END → transition2.outPoint + 5 + endVideoLength ──
        // Если в ELEMENTS активен (глазик) слой "VIDEO (1-3)" —
        // используем длину VIDEO SOURCE 3, иначе VIDEO SOURCE.
        var _videoLayer    = findLayer(elemComp, "VIDEO (1-3)");
        var endVideoLength = (_videoLayer && _videoLayer.enabled) ? videoLengths[2] : videoLengths[0];

        var theEnd = findLayer(elemComp, "[ CONTROL ] END");
        if (!theEnd) {
            alert("Ошибка: Слой \"[ CONTROL ] END\" не найден в ELEMENTS.");
            app.endUndoGroup();
            return;
        }
        moveLayer(theEnd, transition2.outPoint + f2t(5 + endVideoLength, fps));

        // ── Step 18: Set ELEMENTS work area ───────────────────────────────────
        elemComp.workAreaStart    = f2t(152, fps);
        elemComp.workAreaDuration = theEnd.inPoint - elemComp.workAreaStart;

    } catch (e) {
        alert("Необработанная ошибка: " + e.toString());
    }

    app.endUndoGroup();

}());
