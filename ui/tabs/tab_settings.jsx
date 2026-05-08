/**
 * ui/tabs/tab_settings.jsx — вкладка "Settings"
 *
 * Перемещение скрипта между группами:
 *   1. Кликните [≡] — войти в режим перемещения (кнопки "переместить сюда" мигают)
 *   2. Кликните [≡] повторно — выйти из режима
 *   3. Кликните "переместить сюда" у нужной группы — скрипт перемещается
 *
 * Пустые группы всегда отображаются (чтобы можно было переместить туда файлы).
 *
 * Экспортирует buildTabSettings через $.evalFile().
 */
(function () {

    // Глобальное состояние мигания (живёт между rebuild-ами)
    if (!$.global._PITH_BLINK) {
        $.global._PITH_BLINK = { taskId: null, state: false, btns: [] };
    }

    // ── Мигание ─────────────────────────────────────────────────────────────
    var BLINK_CODE =
        'try {' +
        '  var _b = $.global._PITH_BLINK;' +
        '  _b.state = !_b.state;' +
        '  var _t = _b.state ? "\u25cf  \u043f\u0435\u0440\u0435\u043c\u0435\u0441\u0442\u0438\u0442\u044c \u0441\u044e\u0434\u0430" : "    \u043f\u0435\u0440\u0435\u043c\u0435\u0441\u0442\u0438\u0442\u044c \u0441\u044e\u0434\u0430";' +
        '  for (var _i = 0; _i < _b.btns.length; _i++) { _b.btns[_i].text = _t; }' +
        '} catch(_e) {}';

    function startBlink(btns) {
        stopBlink();
        $.global._PITH_BLINK.btns  = btns;
        $.global._PITH_BLINK.state = false;
        $.global._PITH_BLINK.taskId = app.scheduleTask(BLINK_CODE, 550, true);
    }

    function stopBlink() {
        var b = $.global._PITH_BLINK;
        if (b.taskId !== null) {
            try { app.cancelTask(b.taskId); } catch (e) {}
            b.taskId = null;
        }
        // Сбрасываем текст у всех кнопок
        for (var i = 0; i < b.btns.length; i++) {
            try { b.btns[i].text = "    переместить сюда"; } catch (e) {}
        }
        b.btns  = [];
        b.state = false;
    }

    // ── Константы ────────────────────────────────────────────────────────────
    var GROUP_ORDER  = ["build", "edited", "render", "clear", "other"];
    var GROUP_LABELS = {
        build:  "BUILD PROJECT",
        edited: "EDITED PROJECT",
        render: "RENDER PROJECT",
        clear:  "CLEAR PROJECT",
        other:  "OTHER SCRIPTS"
    };

    var DESCRIPTIONS = {
        "update_project_memory": "Читает историю использованных комбинаций TG + номер карточки из слоя CONTROL_FINAL. Выбирает новую уникальную пару, записывает её в нужные слои и сохраняет проект.",
        "fill_text_layers":      "Берёт текст из GLOBAL TEXT SOURCE и раскладывает его по текстовым слоям: TEXT ENG, RUS, DESCRIPTION RUS, имена актёра и фильма и т.д.",
        "find_video_voice":      "По тексту из TEXT ENG ищет видеофайл в папке '2. Video source' и войс в '1. Voice' через PowerShell. Импортирует найденные файлы и подставляет в нужные компы.",
        "normalize_slowmotion":  "Нормализует аудио исходного видео до -6 LUFS (2-pass loudnorm + alimiter) через FFmpeg.\n\nРаботает с тремя компами одновременно: VIDEO SOURCE, VIDEO SOURCE 2, VIDEO SOURCE 3 (отсутствующие пропускаются). Находит самый длинный отрезок среди всех трёх и нормализует один раз — нормализованное видео + вокал помещаются в каждую компу с обрезкой под её собственную длину.\n\nАвто-детект музыки: если в видео есть фоновая музыка — автоматически отделяет голос через Demucs AI (офлайн после первого запуска, ~300 MB). Вокал дополняется тишиной до точной длины исходника, чтобы не обрезать тихие окончания слов.\n\nЗамедление x2 через Rubber Band (или atempo fallback): берёт самый короткий из трёх отрезков и кладёт результат в VIDEO SOURCE SM.\n\nПри повторном запуске автоматически удаляет старые нормализованные слои и файлы перед новой обработкой.",
        "fit_video_to_comp":     "Масштабирует видеослои чтобы они полностью заполняли размер своей компы (scale to fit).",
        "slice_at_silence":      "Находит паузы тишины в аудиослое 'test' в ELEMENTS через FFmpeg и нарезает его на 6 кусков:\n  1 → ENG_VOICE\n  2 → RU_VOICE\n  3 → DESCRIPTION_VOICE\n  4, 5, 6 → ENG_WORD_VOICE (с промежутком 20 кадров)\n\nПосле вставки синхронизирует длину каждой целевой компы и растягивает её слой в ELEMENTS до полной длины.\n\nЗащиты:\n• Pre-flight: проверяет наличие всех 5 нужных комп до старта — если хоть одна отсутствует, скрипт останавливается\n• Валидация кусков: если найдено не ровно 6 фрагментов — показывает что нашлось и останавливается без изменений. Для коррекции настрой NOISE_THRESHOLD (чувствительность, дефолт -55dB) или SILENCE_FRAMES (минимальная длина тишины, дефолт 21 кадр) в начале скрипта\n• Фильтр артефактов: куски короче MIN_PIECE_FRAMES (дефолт 10 кадров) отбрасываются — исключает ложные фрагменты от граничных тишин",
        "fix_punct_tracking":    "Добавляет пробел перед знаками пунктуации (. , ! ?) и сжимает его трекингом -250, чтобы знаки визуально прилипали к слову. Применяется на TEXT ENG и RUS и все связанные копии слоёв.",
        "align_words":           "Позиционирует слои Word_1..Word_15 в CONTROL_ENG_DESCRIPTION и CONTROL_WORDS по тайм-кодам транскрипции — каждое слово встаёт на нужный момент.",
        "save_to_finished":      "Формирует имя файла из TEXT ENG + RUS. Проверяет что ключевые слои заполнены и сохраняет проект в папку '#Finished Projects' внутри PITH.",
        "timeline_layout":       "Расставляет слои в ELEMENTS по цепочке: VIDEO SOURCE SM → ENG_VOICE → DESCRIPTION_VOICE → TITLE → переходы → WORD → END. Настраивает Time Remap и рабочую область.",
        "render_project":        "Добавляет итоговую компу в очередь рендера After Effects и запускает рендер.",
        "clear_text_layers":     "Очищает текстовые слои (TEXT ENG, RUS, описания, имена), удаляет медиафайлы видео/войса из проекта, очищает VIDEO SOURCE SM. Если был fix_punct_tracking — предварительно отменяет его эффекты.",
        "video_source_switch":   "Сравнивает длины верхних слоёв в трёх компах VIDEO SOURCE, VIDEO SOURCE 2, VIDEO SOURCE 3.\n\nЕсли длины ОДИНАКОВЫ → режим одного видео:\n• В ELEMENTS: слой VIDEO вкл, VIDEO (1-3) выкл\n• В VIDEO_STROK: Video settings 1 вкл, Video settings 3 выкл\n• Time Remap пересчитывается только в «Video settings» (слой VIDEO SOURCE)\n\nЕсли длины РАЗНЫЕ → режим трёх видео:\n• В ELEMENTS: слой VIDEO выкл, VIDEO (1-3) вкл\n• В VIDEO_STROK: Video settings 1 выкл, Video settings 3 вкл\n• Time Remap пересчитывается во всех трёх Video settings компах\n\nВо всех случаях 2-й маркер слоя смещается на позицию 3-го ключа + 2 кадра.",
        "tracking_off":             "Отменяет результаты fix_punct_tracking:\n• Удаляет аниматор PunctTracking со всех затронутых слоёв\n• Снимает tracking -250 с пробелов перед пунктуацией (возвращает 0)\n• Включает expressions на свойстве Source Text\n\nОбрабатывает те же слои и компы что и fix_punct_tracking: CONTROL_ENG_DESCRIPTION, CONTROL_WORDS, ENG SET 1, TEXT COLOR ARROW 1, WORD RU.",
        "normalize_slowmotion_full": "Нормализует аудио исходного видео до -6 LUFS (2-pass loudnorm + alimiter) через FFmpeg — без отделения голоса от музыки.\n\nРаботает с тремя компами: VIDEO SOURCE, VIDEO SOURCE 2, VIDEO SOURCE 3. Нормализует полный аудиотрек целиком.\n\nЗамедление x2 через Rubber Band (или atempo fallback) по длине отрезка из VIDEO SOURCE.\n\nЕсли слой 'Vocals (no music)' присутствует в проекте — удаляет его.\nПри повторном запуске переиспользует уже нормализованный файл (если длина подходит), старый замедленный файл пересоздаётся.",
        "move_eng_voice_to_elements": "Берёт аудиофайл из ENG_VOICE и помещает его полностью (без подрезки) в ELEMENTS начиная с 0.\n\nПосле этого очищает аудиослои из четырёх комп: RU_VOICE, ENG_WORD_VOICE, ENG_VOICE, DESCRIPTION_VOICE.\n\nИспользуется когда нужно вернуть исходный аудиофайл на таймлайн ELEMENTS для повторной нарезки через slice_at_silence."
    };

    var INFO_BTN_W   = 22;
    var HANDLE_W     = 22;
    var RUN_BTN_RATIO = 0.15; // Run-кнопка = 15% ширины контейнера

    // ────────────────────────────────────────────────────────────────────────
    function buildTabSettings(container, Config, Runner, Styles) {

        container.spacing       = 4;
        container.margins       = [6, 6, 6, 6];
        container.orientation   = "column";
        container.alignChildren = ["fill", "top"];

        var runBtns  = [];    // все Run-кнопки — для синхронного ресайза
        var resizing = false; // защита от рекурсии в onResize

        function getRunBtnW() {
            try {
                var w = container.size ? container.size[0] : 0;
                return Math.max(38, Math.round(w * RUN_BTN_RATIO));
            } catch (e) { return 38; }
        }

        function syncRunBtnWidths() {
            var w = getRunBtnW();
            for (var i = 0; i < runBtns.length; i++) {
                try {
                    runBtns[i].minimumSize = [w, 20];
                    runBtns[i].maximumSize = [w, 20];
                } catch (e) {}
            }
        }

        container.onResize = function () {
            if (resizing) { return; }
            resizing = true;
            syncRunBtnWidths();
            try { container.layout.layout(true); } catch (e) {}
            resizing = false;
        };

        // ── Статичный заголовок ──────────────────────────────────────────────
        var lblHint = container.add("statictext", undefined,
            "Снимите галочку, чтобы исключить скрипт из выполнения.");
        lblHint.alignment = ["fill", "top"];
        Styles.setFg(lblHint, Styles.c.textDim);

        var lblStatus = container.add("statictext", undefined, " ");
        lblStatus.alignment = ["fill", "top"];
        Styles.setFg(lblStatus, Styles.c.accent);

        var topSep = container.add("panel", undefined, undefined);
        topSep.alignment   = ["fill", "top"];
        topSep.maximumSize = [9999, 2];
        topSep.margins     = [0, 2, 0, 4];

        // ── Динамический контент ─────────────────────────────────────────────
        var content = container.add("group");
        content.orientation   = "column";
        content.alignment     = ["fill", "top"];
        content.alignChildren = ["fill", "top"];
        content.spacing       = 2;
        content.margins       = [0, 0, 0, 0];

        var moveState = { sc: null };

        function setStatus(msg) { lblStatus.text = msg || " "; }

        function rebuild() {
            stopBlink();
            runBtns = [];
            while (content.children.length > 0) {
                content.remove(content.children[0]);
            }
            var moveBtns = buildContent();
            if (moveState.sc !== null && moveBtns.length > 0) {
                startBlink(moveBtns);
            }
            syncRunBtnWidths();
            try { container.layout.layout(true); } catch (e) {}
            try { container.update(); } catch (e) {}
        }

        // ── Построение контента, возвращает массив кнопок "переместить сюда" ─
        function buildContent() {
            var moveBtns = [];

            // Группируем скрипты
            var grouped = {};
            for (var g = 0; g < GROUP_ORDER.length; g++) {
                grouped[GROUP_ORDER[g]] = [];
            }
            for (var s = 0; s < Config.scripts.length; s++) {
                var sc = Config.scripts[s];
                if (grouped[sc.group]) { grouped[sc.group].push(sc); }
            }

            var rowIndex = 0;
            var isFirst  = true;

            for (var g = 0; g < GROUP_ORDER.length; g++) {
                var groupId    = GROUP_ORDER[g];
                var groupLabel = GROUP_LABELS[groupId];
                var scripts    = grouped[groupId];

                // Разделитель между группами
                if (!isFirst) {
                    var gsep = content.add("panel", undefined, undefined);
                    gsep.alignment   = ["fill", "top"];
                    gsep.maximumSize = [9999, 2];
                    gsep.margins     = [0, 4, 0, 3];
                }
                isFirst = false;

                // ── Заголовок группы ─────────────────────────────────────────
                var hdrRow = content.add("group");
                hdrRow.orientation   = "row";
                hdrRow.alignment     = ["fill", "top"];
                hdrRow.alignChildren = ["left", "center"];
                hdrRow.spacing       = 6;
                hdrRow.margins       = [2, 2, 2, 2];

                var lblGrp = hdrRow.add("statictext", undefined, groupLabel);
                lblGrp.alignment = ["fill", "center"];
                Styles.setFg(lblGrp, Styles.c.accent);

                // Кнопка "переместить сюда" — видна только в режиме перемещения
                if (moveState.sc !== null) {
                    var btnMoveTo = hdrRow.add("button", undefined, "    переместить сюда");
                    btnMoveTo.alignment   = ["right", "center"];
                    btnMoveTo.minimumSize = [120, 18];
                    btnMoveTo.maximumSize = [9999, 18];
                    btnMoveTo.helpTip     = "Переместить «" + moveState.sc.label + "» в " + groupLabel;
                    moveBtns.push(btnMoveTo);

                    (function (gId) {
                        btnMoveTo.onClick = function () {
                            stopBlink();
                            if (moveState.sc && moveState.sc.group !== gId) {
                                moveState.sc.group = gId;
                                Config.save();
                            }
                            moveState.sc = null;
                            setStatus(" ");
                            rebuild();
                        };
                    }(groupId));
                }

                // ── Строки скриптов (пустая группа — только заголовок) ────────
                for (var i = 0; i < scripts.length; i++) {
                    var sc         = scripts[i];
                    var isSelected = (moveState.sc === sc);
                    var normalBg   = (rowIndex % 2 === 0) ? Styles.c.bgRow : Styles.c.bgRowAlt;
                    rowIndex++;

                    // Внешняя строка — без отступов, фон на ней
                    var row = content.add("group");
                    row.orientation   = "row";
                    row.alignment     = ["fill", "top"];
                    row.alignChildren = ["left", "center"];
                    row.spacing       = 0;
                    row.margins       = [0, 0, 0, 0];
                    Styles.setBg(row, isSelected ? Styles.c.accent : normalBg);

                    // Левая часть: handle + cb + label (fill — занимает всё свободное место)
                    var grpLeft = row.add("group");
                    grpLeft.orientation   = "row";
                    grpLeft.alignment     = ["fill", "center"];
                    grpLeft.alignChildren = ["left", "center"];
                    grpLeft.spacing       = 4;
                    grpLeft.margins       = [4, 1, 4, 1];

                    var btnHandle = grpLeft.add("button", undefined, "≡");
                    btnHandle.minimumSize = [HANDLE_W, 18];
                    btnHandle.maximumSize = [HANDLE_W, 18];
                    btnHandle.helpTip     = isSelected
                        ? "Выйти из режима перемещения"
                        : "Выбрать для перемещения в другую группу";

                    var cb   = grpLeft.add("checkbox", undefined, "");
                    cb.value = sc.enabled;
                    cb.size  = [18, 18];

                    var lbl       = grpLeft.add("statictext", undefined, sc.label);
                    lbl.alignment = ["fill", "center"];
                    Styles.setFg(lbl, isSelected ? Styles.c.bg : Styles.c.text);

                    // Правая часть: ? и Run — прижаты к правому краю
                    var grpRight = row.add("group");
                    grpRight.orientation   = "row";
                    grpRight.alignment     = ["right", "center"];
                    grpRight.alignChildren = ["left", "center"];
                    grpRight.spacing       = 4;
                    grpRight.margins       = [0, 1, 4, 1];

                    var btnInfo = grpRight.add("button", undefined, "?");
                    btnInfo.minimumSize = [INFO_BTN_W, 20];
                    btnInfo.maximumSize = [INFO_BTN_W, 20];
                    btnInfo.helpTip     = "Что делает этот скрипт";

                    var btnRun = grpRight.add("button", undefined, "Run");
                    var _rw = getRunBtnW();
                    btnRun.minimumSize = [_rw, 20];
                    btnRun.maximumSize = [_rw, 20];
                    btnRun.helpTip     = "Запустить вручную: " + sc.file;
                    runBtns.push(btnRun);

                    // Handlers
                    (function (sc) {
                        btnHandle.onClick = function () {
                            if (moveState.sc === sc) {
                                // Повторный клик — выход из режима
                                stopBlink();
                                moveState.sc = null;
                                setStatus(" ");
                            } else {
                                moveState.sc = sc;
                                setStatus("Режим перемещения: «" + sc.label + "» — нажмите кнопку нужной группы");
                            }
                            rebuild();
                        };
                    }(sc));

                    (function (sc, cb) {
                        cb.onClick = function () {
                            sc.enabled = cb.value;
                            Config.save();
                        };
                    }(sc, cb));

                    (function (sc) {
                        btnInfo.onClick = function () {
                            var desc = DESCRIPTIONS[sc.id] || "Описание не найдено.";
                            alert(sc.label + "\n\n" + desc);
                        };
                    }(sc));

                    (function (sc) {
                        btnRun.onClick = function () {
                            var filePath = Config.scriptsDir + "/" + sc.file;
                            Runner.runFile(filePath, function (err) {
                                alert("Ошибка:\n" + err);
                            });
                        };
                    }(sc));
                }
            }

            return moveBtns;
        }

        buildContent();

        // ── Разделитель + кнопка Reset ───────────────────────────────────────
        var botSep = container.add("panel", undefined, undefined);
        botSep.alignment   = ["fill", "top"];
        botSep.maximumSize = [9999, 2];
        botSep.margins     = [0, 6, 0, 4];

        var btnReset = container.add("button", undefined, "Reset groups to default");
        btnReset.alignment = ["fill", "top"];
        btnReset.helpTip   = "Сбросить расположение всех скриптов по группам и их состояние на дефолтное";
        btnReset.onClick   = function () {
            var yes = confirm(
                "Сбросить расположение всех скриптов по группам на дефолтное?\n\n" +
                "Состояние включён/выключен не изменится.",
                true,
                "Reset groups"
            );
            if (!yes) { return; }
            Config.resetGroups();
            moveState.sc = null;
            stopBlink();
            setStatus(" ");
            rebuild();
        };
    }

    return buildTabSettings;

}());
