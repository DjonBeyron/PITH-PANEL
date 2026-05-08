/**
 * ui/tabs/tab_pith.jsx — вкладка "Panel Pith"
 */
(function () {

    // ── Короткие описания для лога (3-5 слов) ───────────────────────────────
    var SHORT_DESC = {
        "update_project_memory": "обновляет память проекта",
        "fill_text_layers":      "заполняет текстовые слои",
        "find_video_voice":      "ищет видео и аудио",
        "normalize_slowmotion":      "норм. -6 LUFS + Demucs + x2 slow",
        "normalize_slowmotion_full": "норм. -6 LUFS + x2 slow (без Demucs)",
        "fit_video_to_comp":     "подгоняет видео под компу",
        "slice_at_silence":      "режет по тишине",
        "fix_punct_tracking":    "трекинг пунктуации",
        "align_words":           "выравнивает слова",
        "save_to_finished":      "сохраняет в finished",
        "timeline_layout":       "расставляет таймлайн",
        "render_project":        "запускает рендер",
        "video_source_switch":   "переключает режим видео (1/3)",
        "clear_text_layers":     "очищает проект"
    };

    function getShortDesc(id) {
        return SHORT_DESC[id] || "";
    }

    // Возвращает id-шники скриптов группы в порядке из Config.scripts
    function getGroupIds(Config, group) {
        var result = [];
        var scripts = Config.getGroup(group);
        for (var i = 0; i < scripts.length; i++) {
            result.push(scripts[i].id);
        }
        return result;
    }

    // ── Вспомогательная: горизонтальный разделитель ──────────────────────────
    function addSep(container, topMargin, bottomMargin) {
        var sep = container.add("panel", undefined, undefined);
        sep.alignment   = ["fill", "top"];
        sep.maximumSize = [9999, 2];
        sep.margins     = [0, topMargin || 4, 0, bottomMargin || 4];
        return sep;
    }

    // ── Вспомогательная: большая кнопка ─────────────────────────────────────
    function addBtn(container, label, h, tip) {
        var btn = container.add("button", undefined, label);
        btn.alignment   = ["fill", "top"];
        btn.minimumSize = [0, h || 28];
        btn.maximumSize = [9999, h || 28];
        if (tip) { btn.helpTip = tip; }
        return btn;
    }

    // ────────────────────────────────────────────────────────────────────────
    function buildTabPith(container, Config, Runner, Styles) {

        container.spacing       = 5;
        container.margins       = [8, 8, 8, 8];
        container.orientation   = "column";
        container.alignChildren = ["fill", "top"];

        // ── Scenario ────────────────────────────────────────────────────────
        var grpScenario = container.add("group");
        grpScenario.orientation   = "row";
        grpScenario.alignment     = ["fill", "top"];
        grpScenario.alignChildren = ["left", "center"];
        grpScenario.spacing       = 6;

        var lblScenario = grpScenario.add("statictext", undefined, "Scenario:");
        lblScenario.minimumSize = [58, 20];
        Styles.setFg(lblScenario, Styles.c.textDim);

        var ddScenario = grpScenario.add("dropdownlist", undefined, []);
        ddScenario.alignment = ["fill", "center"];
        for (var s = 0; s < Config.scenarios.length; s++) {
            ddScenario.add("item", Config.scenarios[s].label);
        }
        ddScenario.selection = 0;

        addSep(container, 2, 2);

        // ── BUILD PROJECT ────────────────────────────────────────────────────
        var btnBuild = addBtn(container, "BUILD PROJECT", 36,
            "Запускает все скрипты группы «build»");

        // ── EDITED PROJECT ───────────────────────────────────────────────────
        var btnEdited = addBtn(container, "EDITED PROJECT", 28,
            "Запускает: timeline_layout.jsx");

        // ── RENDER PROJECT ───────────────────────────────────────────────────
        var btnRender = addBtn(container, "RENDER PROJECT", 28,
            "Запускает скрипты группы «render»");

        // ── Разделитель перед CLEAR ──────────────────────────────────────────
        addSep(container, 8, 4);

        // ── CLEAR PROJECT ────────────────────────────────────────────────────
        var btnClear = addBtn(container, "CLEAR PROJECT", 26,
            "Очищает проект.\nПеред выполнением будет запрошено подтверждение.");

        // ── Лог выполнения ───────────────────────────────────────────────────
        addSep(container, 4, 2);

        var logList = container.add("listbox", undefined, [], { multiselect: false });
        logList.alignment   = ["fill", "top"];
        logList.minimumSize = [0, 110];
        logList.maximumSize = [9999, 110];

        // ────────────────────────────────────────────────────────────────────
        // Лог-хелперы
        // ────────────────────────────────────────────────────────────────────

        function logClear() {
            while (logList.items.length > 0) { logList.remove(0); }
        }

        // Добавляет строку и скроллит вниз; возвращает индекс
        function logAdd(text) {
            var item = logList.add("item", text);
            try { logList.revealItem(item); } catch (e) {}
            try { app.refresh(); } catch (e) {}
            return logList.items.length - 1;
        }

        // Обновляет строку по индексу
        function logUpdate(idx, text) {
            if (idx >= 0 && idx < logList.items.length) {
                logList.items[idx].text = text;
                try { logList.revealItem(logList.items[idx]); } catch (e) {}
                try { app.refresh(); } catch (e) {}
            }
        }

        // ────────────────────────────────────────────────────────────────────
        // Запуск последовательности с историей
        // ────────────────────────────────────────────────────────────────────
        function runWithLog(ids) {
            logClear();
            var errors = [];

            // Считаем только enabled скрипты
            var enabled = [];
            for (var i = 0; i < ids.length; i++) {
                var sc = Config.getScript(ids[i]);
                if (sc && sc.enabled) { enabled.push(sc); }
            }
            var total = enabled.length;
            var current = 0;

            for (var i = 0; i < ids.length; i++) {
                var sc = Config.getScript(ids[i]);
                if (!sc) { continue; }

                if (!sc.enabled) {
                    logAdd("—  " + sc.label + "  [skip]");
                    continue;
                }

                current++;
                var progress = "(" + current + "/" + total + ")";
                var desc     = getShortDesc(sc.id);
                var idx      = logAdd("\u25B6  " + sc.label + "  " + progress + "  \u2014  " + desc);

                var ok = Runner.runFile(
                    Config.scriptsDir + "/" + sc.file,
                    function (err) { errors.push(err); }
                );

                if (ok) {
                    logUpdate(idx, "\u2713  " + sc.label + "  " + progress + "  \u2014  done");
                } else {
                    logUpdate(idx, "\u2717  " + sc.label + "  " + progress + "  \u2014  \u043e\u0448\u0438\u0431\u043a\u0430");
                    break;
                }
            }

            if (errors.length > 0) {
                logAdd("! \u041e\u0448\u0438\u0431\u043a\u0438: " + errors.length);
                alert("\u041e\u0448\u0438\u0431\u043a\u0438 \u0432\u044b\u043f\u043e\u043b\u043d\u0435\u043d\u0438\u044f:\n\n" + errors.join("\n\n"));
            }

            return errors;
        }

        // ────────────────────────────────────────────────────────────────────
        // Handlers
        // ────────────────────────────────────────────────────────────────────

        btnBuild.onClick = function () {
            runWithLog(getGroupIds(Config, "build"));
        };

        btnEdited.onClick = function () {
            runWithLog(getGroupIds(Config, "edited"));
        };

        btnRender.onClick = function () {
            runWithLog(getGroupIds(Config, "render"));
        };

        btnClear.onClick = function () {
            var yes = confirm(
                "Вы уверены, что хотите очистить проект?\n\n" +
                "• Все текстовые слои будут сброшены\n" +
                "• Медиафайлы из VIDEO SOURCE будут удалены\n\n" +
                "Это действие нельзя отменить.",
                true,
                "CLEAR PROJECT — подтверждение"
            );
            if (!yes) { return; }

            logClear();
            var sc = Config.getScript("clear_text_layers");
            if (!sc) {
                logAdd("! \u0421\u043a\u0440\u0438\u043f\u0442 clear_text_layers \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d");
                return;
            }

            var idx = logAdd("\u25B6  " + sc.label + "  \u2014  " + getShortDesc(sc.id));
            var ok = Runner.runFile(Config.scriptsDir + "/" + sc.file, function (err) {
                alert("Ошибка clear_text_layers:\n\n" + err);
            });
            logUpdate(idx, ok
                ? "\u2713  " + sc.label + "  \u2014  done"
                : "\u2717  " + sc.label + "  \u2014  \u043e\u0448\u0438\u0431\u043a\u0430"
            );
        };
    }

    return buildTabPith;

}());
