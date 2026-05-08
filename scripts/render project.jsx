// УЛУЧШЕННАЯ ВЕРСИЯ с дополнительными защитами
// Более надёжное переименование и обработка ошибок

function sanitizeFileName(text) {
    var sanitized = text;
    sanitized = sanitized.replace(/\\/g, '-');
    sanitized = sanitized.replace(/\//g, '-');
    sanitized = sanitized.replace(/:/g, '-');
    sanitized = sanitized.replace(/\*/g, '_');
    sanitized = sanitized.replace(/\?/g, '¿');
    sanitized = sanitized.replace(/"/g, "'");
    sanitized = sanitized.replace(/</g, '(');
    sanitized = sanitized.replace(/>/g, ')');
    sanitized = sanitized.replace(/\|/g, '-');
    sanitized = sanitized.replace(/\s+/g, ' ');
    sanitized = sanitized.replace(/^\s+/, '');
    sanitized = sanitized.replace(/\s+$/, '');
    if (sanitized.length > 200) {
        sanitized = sanitized.substring(0, 200);
    }
    return sanitized;
}

function findComposition(name) {
    for (var i = 1; i <= app.project.numItems; i++) {
        var item = app.project.item(i);
        if (item instanceof CompItem && item.name === name) {
            return item;
        }
    }
    return null;
}

function findLayer(comp, layerName) {
    for (var i = 1; i <= comp.numLayers; i++) {
        var layer = comp.layer(i);
        if (layer.name === layerName) {
            return layer;
        }
    }
    for (var i = 1; i <= comp.numLayers; i++) {
        var layer = comp.layer(i);
        var normalizedName = layer.name.replace(/\s+/g, ' ').trim();
        if (normalizedName === layerName.replace(/\s+/g, ' ').trim()) {
            return layer;
        }
    }
    return null;
}

function getTextFromLayer(compName, layerName) {
    try {
        var comp = findComposition(compName);
        if (!comp) return "";
        var layer = findLayer(comp, layerName);
        if (!layer) return "";
        var sourceProp = layer.property("ADBE Text Properties");
        if (!sourceProp) return "";
        var textProp = sourceProp.property("ADBE Text Document");
        if (!textProp) return "";
        return textProp.value.text;
    } catch (error) {
        return "";
    }
}

function setupWorkArea(renderComp) {
    try {
        var elementsComp = findComposition("ELEMENTS");
        if (!elementsComp) return false;
        var controlLayer = findLayer(elementsComp, "[ CONTROL ] END");
        if (!controlLayer) return false;
        renderComp.workAreaStart = 0;
        renderComp.workAreaDuration = controlLayer.outPoint;
        return true;
    } catch (error) {
        return false;
    }
}

function enableEffectsCheckbox() {
    try {
        var controlComp = findComposition("CONTROL_FINAL");
        if (!controlComp) return false;

        var dotLayer = findLayer(controlComp, "DOT_ACTIV_EFFECT_ON_OFF");
        if (!dotLayer) return false;

        var refX = 480;
        var onX  = refX + 10; // 490 = вправо = включено

        var transform = dotLayer.property("ADBE Transform Group");
        if (!transform) return false;

        // Разделённые оси (Separate Dimensions)
        var xPosProp = transform.property("ADBE Position_0");
        if (xPosProp) {
            xPosProp.setValue(onX);
        } else {
            // Обычная Position [x, y]
            var posProp = transform.property("ADBE Position");
            if (!posProp) return false;
            var pos = posProp.value;
            pos[0] = onX;
            posProp.setValue(pos);
        }

        app.project.save();
        app.executeCommand(5265);
        app.executeCommand(5231);
        return true;
    } catch (error) {
        return false;
    }
}

function toggleMotionBlur() {
    try {
        var renderComp = findComposition("RENDER FULL");
        if (!renderComp) return;
        
        if (renderComp.motionBlur) {
            renderComp.motionBlur = false;
            renderComp.motionBlur = true;
        } else {
            renderComp.motionBlur = true;
            renderComp.motionBlur = false;
            renderComp.motionBlur = true;
        }
    } catch (error) {
        // ignore
    }
}

function prepareForRender() {
    var renderComp = null;
    var originalName = "";

    try {
        // Проверка текстовых слоев
        var emptyLayers = [];
        var layerChecks = [
            { displayName: "ENG", compName: "ENG SET 1", layerName: "TEXT ENG" },
            { displayName: "RUS", compName: "RUS SET 1", layerName: "RUS" },
            { displayName: "DESCRIPTION", compName: "DESCRIPTION", layerName: "DESCRIPTION RUS" },
            { displayName: "TRANSCRIPTION", compName: "ENG | TRANSKRIB | RU", layerName: "TRANSCRIPTION" },
            { displayName: "RU WORDS", compName: "ENG | TRANSKRIB | RU", layerName: "WORDS RU" },
            { displayName: "ENG WORD", compName: "ENG | TRANSKRIB | RU", layerName: "Word ENG" },
            { displayName: "NAME FILM", compName: "THE END", layerName: "NAME FILM" },
            { displayName: "NAME ACTOR", compName: "ACTOR", layerName: "TEXT NAME ACTOR" }
        ];

        for (var i = 0; i < layerChecks.length; i++) {
            var check = layerChecks[i];
            var text = getTextFromLayer(check.compName, check.layerName);
            if (text === "") {
                emptyLayers.push(check.displayName + " пуст!");
            }
        }

        if (emptyLayers.length > 0) {
            alert("Рендер приостановлен: Текстовые слои не заполнены!\n\n" + emptyLayers.join("\n"));
            return;
        }

        // Проверка сохранения проекта
        if (app.project.file == null) {
            var savePath = Folder.desktop.fsName + "/" + sanitizeFileName(app.project.name) + ".aep";
            app.project.save(File(savePath));
        }

        // Поиск композиции
        renderComp = findComposition("RENDER FULL");
        if (!renderComp) {
            alert("Композиция RENDER FULL не найдена!");
            return;
        }

        // Получение текста
        var engText = getTextFromLayer("ENG SET 1", "TEXT ENG");
        var rusText = getTextFromLayer("RUS SET 1", "RUS");

        if (engText === "" || rusText === "") {
            alert("Не удалось получить текст из слоёв!");
            return;
        }

        var newName = engText + " — " + rusText;
        var sanitizedName = sanitizeFileName(newName);
        
        // ЗАЩИТА: Сохраняем оригинальное имя до любых изменений
        originalName = renderComp.name;

        // Настройка проекта
        if (!setupWorkArea(renderComp)) {
            alert("Не удалось настроить work area");
            return;
        }

        if (!enableEffectsCheckbox()) {
            alert("Не удалось включить чекбокс эффектов");
            return;
        }

        toggleMotionBlur();

        app.beginUndoGroup("Подготовка к рендеру");

        // Открываем композицию
        renderComp.openInViewer();

        // УЛУЧШЕННАЯ ЛОГИКА ПЕРЕИМЕНОВАНИЯ:
        // Переименовываем -> добавляем в очередь -> сразу возвращаем имя
        renderComp.name = sanitizedName;
        var renderQueueItem = app.project.renderQueue.items.add(renderComp);
        
        // ВАЖНО: Немедленно возвращаем оригинальное имя
        // После добавления в RenderQueue имя композиции в очереди уже зафиксировано
        renderComp.name = originalName;

        // Настройка пути вывода
        var outputModule = renderQueueItem.outputModule(1);
        var projectFile = app.project.file;
        
        if (!projectFile) {
            alert("Проект не сохранён!");
            return;
        }
        
        // Находим PITH (parent.parent.parent от .aep файла)
        var pithFolder = projectFile.parent.parent.parent;
        var outputFolderPath = pithFolder.fsName + "\\3. Finished videos";
        
        var outputFolder = new Folder(outputFolderPath);
        if (!outputFolder.exists) {
            if (!outputFolder.create()) {
                alert("Не удалось создать папку вывода!");
                return;
            }
        }
        
        var outputPath = outputFolderPath + "\\" + sanitizedName + ".mp4";
        outputModule.file = new File(outputPath);

        // ЗАЩИТА: Финальное сохранение проекта
        app.project.save();

        // ЗАЩИТА: Проверяем что имя вернулось
        if (renderComp.name !== originalName) {
            renderComp.name = originalName;
        }

    } catch (e) {
        alert("Ошибка выполнения скрипта:\n" + e.toString() + "\n\nСтрока: " + e.line);
        
        // ЗАЩИТА: В случае ошибки пытаемся вернуть имя
        if (renderComp && originalName !== "") {
            try {
                renderComp.name = originalName;
            } catch (err) {
                // ignore
            }
        }
    } finally {
        if (app.undoGroupOpen) {
            app.endUndoGroup();
        }
    }
}

prepareForRender();