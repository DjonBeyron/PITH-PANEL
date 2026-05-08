/*
 * PITH Panel — Normalize + SlowMotion Audio Processor
 *
 * Последовательность:
 *   1. Нормализует аудио в "VIDEO SOURCE" (2-pass loudnorm + alimiter, -6 LUFS)
 *      → заменяет футаж прямо в "VIDEO SOURCE"
 *      → одновременно извлекает нормализованный WAV (2 выхода, 1 ffmpeg-вызов)
 *   2. [Demucs] Отделяет голос от музыки/фона — остаётся только vocals.wav
 *   3. Замедляет голос в 2 раза (Rubber Band HQ, fallback → FFmpeg atempo)
 *   4. Помещает замедлённый голос в "VIDEO SOURCE SM" (удаляя старые аудио-слои)
 *   5. Подрезает длительность "VIDEO SOURCE SM" под длину замедлённого аудио
 *
 * Мульти-комп: VIDEO SOURCE, VIDEO SOURCE 2, VIDEO SOURCE 3
 *   - Исходное видео берётся из VIDEO SOURCE (главная)
 *   - Длина обработки = максимальный usedLen среди всех трёх компов
 *   - Нормализованное видео + vocals + оригинал помещаются во все три компа
 *
 * Оптимизации:
 *   - Trim всегда по реальным in/outPoint слоя AE (не обрабатывается лишнее)
 *   - pass2 нормализации и извлечение WAV — один ffmpeg-вызов (сохраняет 1 проход)
 *   - -threads 0 везде (все ядра CPU)
 *   - WAV получает точный -t trimLen (без 1s видео-буфера)
 *
 * Требования для Demucs:
 *   pip install demucs
 *   При первом запуске скачает модель htdemucs (~300 MB), далее работает офлайн
 */

(function () {

// ─── CONFIG ───────────────────────────────────────────────────────────────────

var CONFIG = {
    SOURCE_COMP_NAME:  "VIDEO SOURCE",   // главная — источник видео и srcIn
    SOURCE_COMP_NAMES: ["VIDEO SOURCE", "VIDEO SOURCE 2", "VIDEO SOURCE 3"],
    TARGET_COMP_NAME:  "VIDEO SOURCE SM",

    // Нормализация
    TARGET_LUFS:   -6,
    TARGET_TP:     -1,
    TARGET_LRA:    11,
    LIMIT_DBFS:    -6,
    AUDIO_BITRATE: "320k",
    NORM_SUFFIX:   "_normalized",

    // Demucs — выделение голоса
    USE_DEMUCS:             true,
    PYTHON_PATH:            "C:\\Users\\Балухо Е В\\AppData\\Local\\Programs\\Python\\Python314\\python.exe",   // путь к python.exe если не в PATH
    DEMUCS_MODEL:           "htdemucs", // htdemucs — лучшее качество, офлайн после первого запуска
    MUSIC_DETECT_THRESHOLD: -50,        // dB: если бас тише этого — музыки нет, Demucs пропускается

    // Замедление
    SLOWDOWN_FACTOR: 2.0,
    USE_RUBBERBAND:  true,
    AUDIO_SAMPLE_RATE: 48000,
    AUDIO_CODEC:       "pcm_s24le",
    SLOW_SUFFIX:         "_vocals_2xslow",  // суффикс постоянного WAV-файла замедления
    VOCALS_NORM_SUFFIX:  "_vocals_norm",    // суффикс постоянного WAV-файла голоса без музыки

    // Расположение оригинала после нормализации
    ORIGINAL_GAP_FRAMES: 20  // сколько кадров отступ между нормализованным и оригиналом
};

// ─── ПУТИ ─────────────────────────────────────────────────────────────────────

var panelRoot;
if ($.fileName && $.fileName.length > 0) {
    panelRoot = (new File($.fileName)).parent;
} else {
    panelRoot = new Folder("C:\\PITH\\Development\\PITH PANEL");
}

var FFMPEG_PATH = panelRoot.fsName + "\\ffmpeg\\ffmpeg.exe";
var TEMP_DIR    = Folder.temp.fsName;

// Заменяет длинное имя пользователя в пути на короткое 8.3 (из TEMP_DIR).
// Нужно когда имя пользователя содержит кириллицу — BAT-файлы не понимают такие пути.
// TEMP_DIR = C:\Users\7CAE~1\AppData\Local\Temp → короткая база = C:\Users\7CAE~1
function toShortUserPath(longPath) {
    var parts = TEMP_DIR.split("\\");
    if (parts.length < 3) return longPath;
    var shortBase = parts[0] + "\\" + parts[1] + "\\" + parts[2]; // C:\Users\7CAE~1
    var usersIdx  = longPath.indexOf("\\Users\\");
    if (usersIdx < 0) return longPath;
    var afterUser = longPath.indexOf("\\", usersIdx + 7);
    if (afterUser < 0) return longPath;
    return shortBase + longPath.substring(afterUser);
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────

function runBat(batFilePath, cmd) {
    var bat = new File(batFilePath);
    bat.open("w");
    bat.write("@echo off\r\n" + cmd + "\r\n");
    bat.close();
    system.callSystem('cmd /c ""' + batFilePath + '""');
    (new File(batFilePath)).remove();
}

function readFile(path) {
    var f = new File(path);
    if (!f.exists) return "";
    f.encoding = "UTF-8";
    f.open("r");
    var s = f.read();
    f.close();
    return s;
}

function removeIfExists(path) {
    var f = new File(path);
    if (f.exists) f.remove();
}

function removeDir(dirPath) {
    if (!dirPath) return;
    var bat = new File(TEMP_DIR + "\\pith_rmdir_" + new Date().getTime() + ".bat");
    bat.open("w");
    bat.write('@echo off\r\nrmdir /s /q "' + dirPath + '"\r\n');
    bat.close();
    system.callSystem('cmd /c ""' + bat.fsName + '""');
    bat.remove();
}

function parseField(json, key) {
    var rx = new RegExp('"' + key + '"\\s*:\\s*"([^"]+)"');
    var m  = json.match(rx);
    return m ? m[1] : null;
}

function dbToLinear(db) {
    return Math.pow(10, db / 20).toFixed(6);
}

function tempPath(prefix, ext) {
    return TEMP_DIR + "\\" + prefix + "_" + new Date().getTime() + "_" +
           Math.floor(Math.random() * 9999) + "." + ext;
}

function findComp(name) {
    for (var i = 1; i <= app.project.numItems; i++) {
        var it = app.project.item(i);
        if (it instanceof CompItem && it.name === name) return it;
    }
    return null;
}

// ─── ШАГ 1а: ПОДГОТОВИТЬ КОМП ────────────────────────────────────────────────
//
// Фаза 1 — ЧТЕНИЕ (та же формула что в SCAN.jsx, ничего не меняет):
//   srcIn  = inPoint  - startTime  → секунда в файле где начинается срез
//   srcOut = outPoint - startTime  → секунда в файле где заканчивается срез
//
// Фаза 2 — ИЗМЕНЕНИЕ:
//   Удаляет старые нормализованные / vocals_norm слои.
//   Приводит оригинальный слой к inPoint = 0 (для удобства размещения рядом).

function prepareComp(comp, cleanupList) {
    var videoLayer = null, oldNormLayer = null, oldVocalsNormLayer = null;

    for (var i = 1; i <= comp.numLayers; i++) {
        var layer = comp.layer(i);
        if (!(layer instanceof AVLayer) || !(layer.source instanceof FootageItem) || !layer.source.file) continue;
        var fPath  = layer.source.file.fsName;
        var fName  = fPath.substring(fPath.lastIndexOf("\\") + 1);
        var fBase  = fName.lastIndexOf(".") > 0 ? fName.substring(0, fName.lastIndexOf(".")) : fName;
        if (fBase.length > CONFIG.NORM_SUFFIX.length &&
                fBase.slice(-CONFIG.NORM_SUFFIX.length) === CONFIG.NORM_SUFFIX) {
            oldNormLayer = layer;
        } else if (fBase.length > CONFIG.VOCALS_NORM_SUFFIX.length &&
                fBase.slice(-CONFIG.VOCALS_NORM_SUFFIX.length) === CONFIG.VOCALS_NORM_SUFFIX) {
            oldVocalsNormLayer = layer;
        } else {
            if (!videoLayer) videoLayer = layer;
        }
    }

    if (!videoLayer)
        throw new Error("Оригинальный видео-слой не найден в \"" + comp.name + "\".");

    // ── ФАЗА 1: считываем срез ДО любых изменений ──
    //
    //   srcIn  = inPoint  - startTime
    //   srcOut = outPoint - startTime
    //   usedLen = srcOut - srcIn  (= outPoint - inPoint)
    var srcIn   = videoLayer.inPoint  - videoLayer.startTime;
    var srcOut  = videoLayer.outPoint - videoLayer.startTime;
    var usedLen = srcOut - srcIn;

    // Fallback: если outPoint повреждён — берём usedLen из предыдущего normLayer
    var oldNormUsedLen = (oldNormLayer) ? (oldNormLayer.outPoint - oldNormLayer.inPoint) : 0;
    if (usedLen <= 0 && oldNormUsedLen > 0) {
        usedLen = oldNormUsedLen;
        srcOut  = srcIn + usedLen;
    }
    if (srcIn < 0) { srcOut -= srcIn; srcIn = 0; }
    if (usedLen <= 0)
        throw new Error("Нулевая длина отрезка слоя — проверьте позицию видео-слоя в \"" + comp.name + "\".");

    var footage = videoLayer.source;

    // Кэп: usedLen не может превышать реальную длину источника начиная с srcIn
    var maxPossibleLen = footage.duration - srcIn;
    if (maxPossibleLen > 0 && usedLen > maxPossibleLen) {
        usedLen = maxPossibleLen;
        srcOut  = srcIn + usedLen;
    }

    // ── ФАЗА 2: изменения ──

    // Собираем ссылки на старые футажи ДО удаления слоёв
    var oldNormFootage = oldNormLayer       ? oldNormLayer.source       : null;
    var oldVNFootage   = oldVocalsNormLayer ? oldVocalsNormLayer.source : null;

    // Удаляем старые слои
    if (oldNormLayer)       oldNormLayer.remove();
    if (oldVocalsNormLayer) oldVocalsNormLayer.remove();

    // Добавляем в отложенный список очистки (с дедупликацией)
    function addToCleanup(ftg) {
        if (!ftg) return;
        for (var k = 0; k < cleanupList.footages.length; k++)
            if (cleanupList.footages[k] === ftg) return;
        cleanupList.footages.push(ftg);
        if (ftg.file) cleanupList.files.push(ftg.file.fsName);
    }
    addToCleanup(oldNormFootage);
    addToCleanup(oldVNFootage);

    // Приводим оригинальный слой к inPoint = 0
    // (startTime = -srcIn → кадр источника srcIn появляется в comp-time 0)
    videoLayer.startTime = -srcIn;
    videoLayer.inPoint   = 0;
    videoLayer.outPoint  = usedLen;

    var srcPath   = footage.file.fsName;
    var lastSlash = srcPath.lastIndexOf("\\");
    var srcDir    = (lastSlash >= 0) ? srcPath.substring(0, lastSlash) : "";
    var srcName   = (lastSlash >= 0) ? srcPath.substring(lastSlash + 1) : srcPath;
    var dotIdx    = srcName.lastIndexOf(".");
    var nameNoExt = (dotIdx > 0) ? srcName.substring(0, dotIdx) : srcName;
    var ext       = (dotIdx > 0) ? srcName.substring(dotIdx) : "";

    return {
        comp:       comp,
        videoLayer: videoLayer,
        srcIn:      srcIn,    // начало среза в источнике
        srcOut:     srcOut,   // конец  среза в источнике
        usedLen:    usedLen,  // = srcOut - srcIn
        footage:    footage,
        srcPath:    srcPath,
        srcDir:     srcDir,
        nameNoExt:  nameNoExt,
        ext:        ext
    };
}

// ─── Удаление отложенных футажей и файлов ─────────────────────────────────────

function runCleanup(cleanupList) {
    for (var i = 0; i < cleanupList.footages.length; i++) {
        try { cleanupList.footages[i].remove(); } catch (e) {}
    }
    for (var i = 0; i < cleanupList.files.length; i++) {
        var f = new File(cleanupList.files[i]);
        if (f.exists) f.remove();
    }
}

// ─── ШАГ 1б: НОРМАЛИЗАЦИЯ + ИЗВЛЕЧЕНИЕ WAV ───────────────────────────────────
//
// Принимает данные из prepareComp главного компа + maxUsedLen (из всех компов).
// Возвращает: { normAudioPath, outPath, srcDir, origNameNoExt }

function normalizeAudioFromInfo(primaryInfo, maxUsedLen, overrideSrcIn) {
    var footage   = primaryInfo.footage;
    var fullDur   = footage.duration;
    var srcPath   = primaryInfo.srcPath;
    var srcDir    = primaryInfo.srcDir;
    var nameNoExt = primaryInfo.nameNoExt;
    var ext       = primaryInfo.ext;
    var srcIn     = (overrideSrcIn !== undefined) ? overrideSrcIn : primaryInfo.srcIn;
    var usedLen   = maxUsedLen;
    var outPath   = srcDir + "\\" + nameNoExt + CONFIG.NORM_SUFFIX + ext;

    var trimStart = 0, trimLen = -1;
    if (usedLen > 0 && (fullDur - usedLen) > 0.5) {
        trimStart = srcIn;
        trimLen   = usedLen;
    }

    var TRIM_BUFFER     = 1.0;
    var pass1TrimArgs   = (trimLen > 0) ? ' -ss ' + trimStart.toFixed(3) + ' -t ' + trimLen.toFixed(3) : '';
    // -ss как INPUT (быстрый seek), -t как OUTPUT (ограничивает выход, не вход)
    // Это важно: loudnorm/alimiter имеют задержку ~0.5s, из-за чего INPUT-side -t
    // обрезает файл на 0.5s короче нужного. OUTPUT-side -t гарантирует точную длину выхода.
    var pass2InputArgs  = (trimLen > 0) ? ' -ss ' + trimStart.toFixed(3) : '';
    var pass2OutputTArg = (trimLen > 0) ? ' -t ' + (trimLen + TRIM_BUFFER).toFixed(3) : '';
    var wavTrimArg      = ' -t ' + usedLen.toFixed(3);

    var log1Path = TEMP_DIR + "\\pith_norm_pass1.txt";
    var log2Path = TEMP_DIR + "\\pith_norm_pass2.txt";
    var bat1Path = TEMP_DIR + "\\pith_norm_pass1.bat";
    var bat2Path = TEMP_DIR + "\\pith_norm_pass2.bat";

    // ── Pass 1: анализ loudnorm ──
    var pass1Cmd =
        '"' + FFMPEG_PATH + '" -y -threads 0' +
        pass1TrimArgs +
        ' -i "' + srcPath + '" -vn' +
        ' -af "loudnorm=I=' + CONFIG.TARGET_LUFS + ':TP=' + CONFIG.TARGET_TP +
              ':LRA=' + CONFIG.TARGET_LRA + ':print_format=json"' +
        ' -f null - 2>"' + log1Path + '"';
    runBat(bat1Path, pass1Cmd);

    var log1 = readFile(log1Path);
    removeIfExists(log1Path);

    var jsonStr = null;
    var jStart = log1.lastIndexOf("{"), jEnd = log1.lastIndexOf("}");
    if (jStart >= 0 && jEnd > jStart) jsonStr = log1.substring(jStart, jEnd + 1);

    // ── Pass 2: нормализация + limiter ──
    var loudnormPart;
    if (jsonStr) {
        var mI      = parseField(jsonStr, "input_i");
        var mLRA    = parseField(jsonStr, "input_lra");
        var mTP     = parseField(jsonStr, "input_tp");
        var mThresh = parseField(jsonStr, "input_thresh");
        var mOffset = parseField(jsonStr, "target_offset");
        if (mI && mLRA && mTP && mThresh && mOffset) {
            loudnormPart =
                "loudnorm=I=" + CONFIG.TARGET_LUFS + ":TP=" + CONFIG.TARGET_TP +
                ":LRA=" + CONFIG.TARGET_LRA +
                ":measured_I=" + mI + ":measured_LRA=" + mLRA + ":measured_TP=" + mTP +
                ":measured_thresh=" + mThresh + ":offset=" + mOffset + ":linear=true";
        }
    }
    if (!loudnormPart) {
        loudnormPart = "loudnorm=I=" + CONFIG.TARGET_LUFS + ":TP=" + CONFIG.TARGET_TP +
            ":LRA=" + CONFIG.TARGET_LRA + ":linear=false";
    }

    var limitLin    = dbToLinear(CONFIG.LIMIT_DBFS);
    var audioFilter = loudnormPart +
        ",alimiter=level_in=1:level_out=1:limit=" + limitLin +
        ":attack=1:release=50:level=disabled";

    var pass2Cmd =
        '"' + FFMPEG_PATH + '" -y -threads 0' +
        pass2InputArgs +
        ' -i "' + srcPath + '"' +
        ' -af "' + audioFilter + '"' +
        pass2OutputTArg +
        ' -c:v copy -c:a aac -b:a ' + CONFIG.AUDIO_BITRATE +
        ' "' + outPath + '"' +
        ' 2>"' + log2Path + '"';
    runBat(bat2Path, pass2Cmd);

    if (!(new File(outPath)).exists) {
        var errLog2 = readFile(log2Path); removeIfExists(log2Path);
        throw new Error("Pass2: нормализованное видео не создано.\n\n" + errLog2.slice(-1200));
    }
    removeIfExists(log2Path);

    // ── Pass 3: извлечь WAV из нормализованного видео ──
    var normAudioPath = tempPath("pith_norm_audio", "wav");
    var bat3Path      = tempPath("pith_norm_wav", "bat");
    var log3Path      = TEMP_DIR + "\\pith_norm_wav.txt";

    var wavExtractCmd =
        '"' + FFMPEG_PATH + '" -y -threads 0' +
        ' -i "' + outPath + '"' +
        wavTrimArg +
        ' -vn -acodec ' + CONFIG.AUDIO_CODEC + ' -ar ' + CONFIG.AUDIO_SAMPLE_RATE +
        ' "' + normAudioPath + '"' +
        ' 2>"' + log3Path + '"';
    runBat(bat3Path, wavExtractCmd);

    if (!(new File(normAudioPath)).exists) {
        var errLog3 = readFile(log3Path); removeIfExists(log3Path);
        throw new Error("Pass3: WAV не создан.\n\n" + errLog3.slice(-1200));
    }
    removeIfExists(log3Path);

    return { normAudioPath: normAudioPath, outPath: outPath,
             srcDir: srcDir, origNameNoExt: nameNoExt };
}

// ─── ШАГ 1в: РАЗМЕСТИТЬ СЛОИ В КОМПЕ ────────────────────────────────────────
//
// Добавляет normLayer (+ vocalsNorm если есть) в комп,
// сдвигает оригинал вправо на ORIGINAL_GAP_FRAMES кадров.
//
// globalSrcIn — наименьший srcIn среди всех компов: с него начинается normFootage.
// Для текущего компа:
//   normOffset = info.srcIn - globalSrcIn   → где в normFootage начинается нужный кусок
//   normLayer показывает source[srcIn .. srcOut] = normFootage[normOffset .. normOffset+usedLen]

function placeNormInComp(info, normFootage, vnFootage, globalSrcIn) {
    var comp       = info.comp;
    var videoLayer = info.videoLayer;
    var srcIn      = info.srcIn;
    var srcOut     = info.srcOut;
    var usedLen    = info.usedLen;
    var compEnd    = usedLen;

    // normOffset: offset внутри normFootage для этого компа
    // normFootage[0]          = source[globalSrcIn]
    // normFootage[normOffset] = source[srcIn]
    var normOffset = srcIn - globalSrcIn;   // ≥ 0

    // normLayer: показывает нормализованное видео для куска srcIn..srcOut этого компа
    // startTime = -normOffset → кадр normFootage[normOffset] появляется в comp-time 0
    //                          = кадр source[globalSrcIn + normOffset] = source[srcIn] ✓
    var normLayer = comp.layers.add(normFootage);
    normLayer.moveToEnd();
    normLayer.startTime = -normOffset;
    normLayer.inPoint   = 0;
    var normAvail      = normFootage.duration - normOffset;
    normLayer.outPoint = (normAvail < compEnd) ? normAvail : compEnd;

    try {
        var origScale = videoLayer.property("Transform").property("Scale").value;
        normLayer.property("Transform").property("Scale").setValue(origScale);
    } catch (e) {}

    try {
        var origPos = videoLayer.property("Transform").property("Position").value;
        normLayer.property("Transform").property("Position").setValue(origPos);
    } catch (e) {}

    // vocals_norm слой (если есть)
    if (vnFootage) {
        var vnLayer = comp.layers.add(vnFootage);
        vnLayer.name = "Vocals (no music)";
        vnLayer.moveToEnd();
        vnLayer.startTime = -normOffset;
        vnLayer.inPoint   = 0;
        var vnAvail       = vnFootage.duration - normOffset;
        vnLayer.outPoint  = (vnAvail < compEnd) ? vnAvail : compEnd;
        normLayer.audioEnabled = false;
    }

    // Сдвигаем оригинал правее нормализованного на ORIGINAL_GAP_FRAMES кадров
    var frameLen  = 1.0 / comp.frameRate;
    var origNewIn = normLayer.outPoint + CONFIG.ORIGINAL_GAP_FRAMES * frameLen;
    videoLayer.startTime = origNewIn - srcIn;
    videoLayer.inPoint   = origNewIn;
    videoLayer.outPoint  = origNewIn + usedLen;

    // Расширяем длительность компа если оригинал вылезает за край
    if (videoLayer.outPoint + 1.0 > comp.duration)
        comp.duration = videoLayer.outPoint + 1.0;

    return normLayer;
}

// ─── ШАГ 2а: АВТО-ДЕТЕКТ МУЗЫКИ ──────────────────────────────────────────────
//
// Анализирует энергию в басовом диапазоне (до 150 Hz).
// Чистая речь почти не имеет там контента (mean < -50 dB).
// Музыка/фон почти всегда имеет бас → Demucs запустится.
// При ошибке анализа — возвращает true (запускать Demucs на всякий случай).

function hasMusicContent(inputPath) {
    var logPath = TEMP_DIR + "\\pith_music_detect.txt";
    var batPath = tempPath("pith_detect", "bat");

    var cmd =
        '"' + FFMPEG_PATH + '" -y' +
        ' -i "' + inputPath + '"' +
        ' -af "lowpass=f=150,volumedetect"' +
        ' -f null - 2>"' + logPath + '"';
    runBat(batPath, cmd);

    var log = readFile(logPath);
    removeIfExists(logPath);

    var m = log.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    if (!m) return true; // не смогли определить — запускаем Demucs

    var meanDb = parseFloat(m[1]);
    $.writeln("Bass mean volume: " + meanDb + " dB (threshold: " + CONFIG.MUSIC_DETECT_THRESHOLD + ")");
    return meanDb > CONFIG.MUSIC_DETECT_THRESHOLD;
}

// ─── ШАГ 2б: DEMUCS — ВЫДЕЛЕНИЕ ГОЛОСА ───────────────────────────────────────
//
// Запускает: python -m demucs --two-stems=vocals -n htdemucs -o outDir input.wav
// Результат: outDir\htdemucs\[имя_файла]\vocals.wav
//
// При первом запуске скачает модель (~300 MB), далее полностью офлайн.
// Возвращает: { vocalsPath, demucsDir } — demucsDir нужен для очистки после работы.

function extractVocals(inputPath) {
    var lastSlash = inputPath.lastIndexOf("\\");
    var fname     = (lastSlash >= 0) ? inputPath.substring(lastSlash + 1) : inputPath;
    var dotIdx    = fname.lastIndexOf(".");
    var nameNoExt = (dotIdx > 0) ? fname.substring(0, dotIdx) : fname;

    // Проверяем что python.exe существует
    if (!(new File(CONFIG.PYTHON_PATH)).exists)
        throw new Error("python.exe не найден:\n" + CONFIG.PYTHON_PATH + "\n\nПроверьте PYTHON_PATH в CONFIG.");

    // Конвертируем кириллический путь пользователя в 8.3 короткую форму
    // (BAT-файл не понимает кириллицу в путях)
    var pythonShortPath = toShortUserPath(CONFIG.PYTHON_PATH);

    // Предупреждение о первом запуске: проверяем есть ли кеш модели
    // Demucs хранит модели в %USERPROFILE%\.cache\torch\hub\
    var userProfile    = TEMP_DIR.split("\\AppData\\")[0]; // C:\Users\7CAE~1
    var modelCacheDir  = new Folder(userProfile + "\\.cache\\torch\\hub\\checkpoints");
    var modelCacheDir2 = new Folder(userProfile + "\\.cache\\torch\\hub");
    if (!modelCacheDir.exists && !modelCacheDir2.exists) {
        alert(
            "Первый запуск Demucs\n\n" +
            "Сейчас будет скачана модель htdemucs (~300 MB).\n" +
            "After Effects зависнет на несколько минут — это нормально.\n\n" +
            "Нажми ОК и жди."
        );
    }

    // Используем простой ASCII-путь без пробелов и кириллицы —
    // Python/Demucs не осиливает 8.3 short path при записи выходных файлов
    var ts = new Date().getTime();
    (new Folder("C:\\PithTmp")).create();   // создаём папку если нет

    var outDir          = "C:\\PithTmp\\dm_" + ts;
    var logPath         = "C:\\PithTmp\\dm_" + ts + ".txt";
    var batPath         = "C:\\PithTmp\\dm_" + ts + ".bat";
    var simpleInputPath = "C:\\PithTmp\\in_" + ts + ".wav";

    // Копируем входной WAV в простой путь (без кириллицы / short path)
    var copyBatPath = "C:\\PithTmp\\cp_" + ts + ".bat";
    var copyBatFile = new File(copyBatPath);
    copyBatFile.open("w");
    copyBatFile.write('@echo off\r\ncopy "' + inputPath + '" "' + simpleInputPath + '"\r\n');
    copyBatFile.close();
    system.callSystem('cmd /c ""' + copyBatPath + '""');
    (new File(copyBatPath)).remove();

    if (!(new File(simpleInputPath)).exists)
        throw new Error("Не удалось скопировать WAV:\n" + inputPath + "\n→ " + simpleInputPath);

    // Постоянный Python-скрипт рядом с JSX — пишет лог сам через open()
    var pyRunner = panelRoot.fsName + "\\demucs_runner.py";
    if (!(new File(pyRunner)).exists)
        throw new Error("demucs_runner.py не найден:\n" + pyRunner);

    // Папка с ffmpeg.exe — передаём в runner чтобы Demucs мог загрузить аудио
    var ffmpegDir = FFMPEG_PATH.substring(0, FFMPEG_PATH.lastIndexOf("\\"));

    var cmd =
        '"' + pythonShortPath + '" "' + pyRunner + '"' +
        ' "' + outDir + '"' +
        ' "' + simpleInputPath + '"' +
        ' "' + CONFIG.DEMUCS_MODEL + '"' +
        ' "' + logPath + '"' +
        ' "' + ffmpegDir + '"';
    runBat(batPath, cmd);

    // Ищем vocals.wav в реальной структуре папок (не угадываем имя подпапки)
    var vocalsPath = null;
    var modelFolder = new Folder(outDir + "\\" + CONFIG.DEMUCS_MODEL);

    if (modelFolder.exists) {
        var trackFolders = modelFolder.getFiles();
        for (var i = 0; i < trackFolders.length; i++) {
            if (trackFolders[i] instanceof Folder) {
                var candidate = trackFolders[i].fsName + "\\vocals.wav";
                if ((new File(candidate)).exists) {
                    vocalsPath = candidate;
                    break;
                }
            }
        }
    }

    if (!vocalsPath) {
        var errLog = readFile(logPath);
        removeIfExists(logPath);

        // Собрать дерево папок для диагностики
        var tree = "outDir " + ((new Folder(outDir)).exists ? "создана" : "НЕ создана");
        if (modelFolder.exists) {
            var items = modelFolder.getFiles();
            var itemNames = [];
            for (var j = 0; j < items.length; j++) {
                var sub = items[j];
                itemNames.push(sub.name + (sub instanceof Folder ? "/" : ""));
                if (sub instanceof Folder) {
                    var subFiles = sub.getFiles();
                    for (var k = 0; k < subFiles.length; k++)
                        itemNames.push("  " + sub.name + "\\" + subFiles[k].name);
                }
            }
            tree += "\n" + CONFIG.DEMUCS_MODEL + "/\n" +
                    (itemNames.length ? itemNames.join("\n") : "  (пусто)");
        }

        throw new Error(
            "Demucs не создал vocals.wav.\n\n" +
            tree + "\n\n" +
            "--- Demucs лог ---\n" +
            (errLog || "(лог пуст)")
        );
    }

    removeIfExists(logPath);
    removeIfExists(simpleInputPath);   // временная копия WAV больше не нужна
    return { vocalsPath: vocalsPath, demucsDir: outDir };
}

// ─── ШАГ 3: ЗАМЕДЛИТЬ АУДИО ───────────────────────────────────────────────────

function slowdownAudio(inputPath, outputPath) {
    var tempo = (1.0 / CONFIG.SLOWDOWN_FACTOR).toFixed(4);

    if (CONFIG.USE_RUBBERBAND) {
        var filterChain =
            'rubberband=tempo=' + tempo + ':pitch=1.0:' +
            'transients=crisp:detector=percussive:formant=preserved:' +
            'window=short:smoothing=off:phase=laminar';
        var cmd =
            '"' + FFMPEG_PATH + '" -y -threads 0' +
            ' -i "' + inputPath + '"' +
            ' -filter:a "' + filterChain + '"' +
            ' -acodec ' + CONFIG.AUDIO_CODEC +
            ' -ar '     + CONFIG.AUDIO_SAMPLE_RATE +
            ' "' + outputPath + '"';
        runBat(tempPath("pith_slrb", "bat"), cmd);
        if ((new File(outputPath)).exists) return true;
        $.writeln("RubberBand fallback -> atempo");
        removeIfExists(outputPath);
    }

    // Fallback: FFmpeg atempo
    var cmd2 =
        '"' + FFMPEG_PATH + '" -y -threads 0' +
        ' -i "' + inputPath + '"' +
        ' -filter:a "atempo=' + tempo + '"' +
        ' -acodec ' + CONFIG.AUDIO_CODEC +
        ' -ar '     + CONFIG.AUDIO_SAMPLE_RATE +
        ' "' + outputPath + '"';
    runBat(tempPath("pith_slft", "bat"), cmd2);
    return (new File(outputPath)).exists;
}

// ─── ШАГ 5: ПОМЕСТИТЬ АУДИО В TARGET COMP + ПОДРЕЗАТЬ ДЛИТЕЛЬНОСТЬ ────────────

function addAudioAndTrimComp(comp, audioFootage) {
    // Удаляем старые аудио-слои (только аудио, без видео) + файлы с диска.
    // ВАЖНО: не удаляем файл если его путь совпадает с новым audioFootage —
    // FFmpeg уже перезаписал его содержимое, удаление убьёт только что созданный WAV.
    var newFilePath = (audioFootage.file) ? audioFootage.file.fsName.toLowerCase() : null;
    var sourcesToDelete = [];
    for (var i = comp.numLayers; i >= 1; i--) {
        var layer = comp.layer(i);
        if (layer instanceof AVLayer && layer.hasAudio && !layer.hasVideo) {
            if (layer.source) {
                var oldPath = layer.source.file ? layer.source.file.fsName.toLowerCase() : null;
                if (oldPath !== newFilePath) {
                    sourcesToDelete.push(layer.source);
                }
                // Если путь совпадает — footage уже содержит новые данные, просто не трогаем
            }
            layer.remove();
        }
    }
    for (var j = 0; j < sourcesToDelete.length; j++) {
        var oldSrc = sourcesToDelete[j];
        var oldFile = (oldSrc.file) ? new File(oldSrc.file.fsName) : null;
        try { oldSrc.remove(); } catch (e) {}
        if (oldFile && oldFile.exists) oldFile.remove();
    }

    // Добавляем новый аудио-слой
    var audioLayer = comp.layers.add(audioFootage);
    audioLayer.name = "Vocals + 2x Slow";
    audioLayer.startTime = 0;

    // Подрезаем длительность композиции под аудио
    comp.duration = audioFootage.duration;

    return audioLayer;
}

// ─── MAIN ─────────────────────────────────────────────────────────────────────

var cutMusic = confirm("Вырезать музыку из видео файла?");

app.beginUndoGroup("Normalize + Demucs Vocals + SlowMotion");

var normAudioPath   = null;
var demucsDir       = null;
var slowedPath      = null;
var trimForSlowPath = null;

try {
    if (!app.project) throw new Error("Нет открытого проекта");

    if (!(new File(FFMPEG_PATH)).exists)
        throw new Error("ffmpeg не найден:\n" + FFMPEG_PATH);

    var targetComp = findComp(CONFIG.TARGET_COMP_NAME);
    if (!targetComp)
        throw new Error("Композиция \"" + CONFIG.TARGET_COMP_NAME + "\" не найдена");

    // ── 1. Подготовить все исходные компы ──
    // Удаляем старые нормализованные слои, нормализуем позиции оригиналов.
    // Старые FootageItem и файлы удаляются отложенно (после всех prepareComp).

    var cleanupList = { footages: [], files: [] };
    var compInfos   = [];
    var primaryInfo = null;

    for (var ci = 0; ci < CONFIG.SOURCE_COMP_NAMES.length; ci++) {
        var compName = CONFIG.SOURCE_COMP_NAMES[ci];
        var sc = findComp(compName);
        if (!sc) continue;
        try {
            var info = prepareComp(sc, cleanupList);
            compInfos.push(info);
            if (compName === CONFIG.SOURCE_COMP_NAME) primaryInfo = info;
        } catch (prepErr) {
            if (compName === CONFIG.SOURCE_COMP_NAME) throw prepErr;
            // Вторичный комп не готов — пропускаем
            $.writeln("Skipping " + compName + ": " + prepErr.message);
        }
    }

    if (!primaryInfo)
        throw new Error("Главная композиция \"" + CONFIG.SOURCE_COMP_NAME + "\" не найдена.");

    // Удаляем старые FootageItem и файлы с диска
    runCleanup(cleanupList);

    // ── 2. Диапазон обработки по позиции в источнике ──
    //
    // Сравниваем srcIn + usedLen (где именно в источнике заканчивается каждый комп),
    // а не просто usedLen — чтобы корректно учесть разные места подрезки.
    //
    // globalSrcIn   — наиболее ранний srcIn среди всех компов (начало normFootage в источнике)
    // processLen    — сколько секунд источника обрабатывать (от globalSrcIn до maxSrcEnd)
    // minUsedLen    — самый короткий кусок по usedLen → его кусок идёт в SM
    // minSrcEndInfo — комп с минимальным usedLen
    var globalSrcIn   = primaryInfo.srcIn;
    var maxSrcEnd     = 0;
    var minUsedLen    = -1;
    var minSrcEndInfo = null;

    for (var ci = 0; ci < compInfos.length; ci++) {
        var _info  = compInfos[ci];
        var srcEnd = _info.srcIn + _info.usedLen;
        if (_info.srcIn < globalSrcIn) globalSrcIn = _info.srcIn;
        if (srcEnd > maxSrcEnd) maxSrcEnd = srcEnd;
        if (minUsedLen < 0 || _info.usedLen < minUsedLen) {
            minUsedLen    = _info.usedLen;
            minSrcEndInfo = _info;
        }
    }
    if (!minSrcEndInfo) minSrcEndInfo = primaryInfo;

    var processLen = maxSrcEnd - globalSrcIn;   // длина от самого раннего srcIn до дальнего конца

    // Кэп по реальной длине источника — нельзя обрабатывать больше чем есть в файле.
    // Иначе apad создаст WAV нужной «виртуальной» длины и зависнет на записи гигантского файла.
    var srcFileDuration = primaryInfo.footage.duration - globalSrcIn;
    if (srcFileDuration > 0 && processLen > srcFileDuration) processLen = srcFileDuration;

    if (processLen <= 0) throw new Error("Нулевая длина обрабатываемого отрезка.");

    // ── 3. Нормализация + извлечение WAV (один раз, по полному диапазону) ──
    var normResult = normalizeAudioFromInfo(primaryInfo, processLen, globalSrcIn);
    normAudioPath  = normResult.normAudioPath;

    // Импортируем нормализованный видео-футаж (один раз — добавится во все компы)
    var normImport = new ImportOptions(new File(normResult.outPath));
    normImport.importAs = ImportAsType.FOOTAGE;
    var normFootage = app.project.importFile(normImport);
    normFootage.name = normResult.origNameNoExt + CONFIG.NORM_SUFFIX;

    // ── 4. Demucs: выделяем только голос ──
    var inputForSlowdown = normAudioPath;
    var vnFootage = null;

    if (cutMusic && CONFIG.USE_DEMUCS) {
        if (hasMusicContent(normAudioPath)) {
            var demucsResult = extractVocals(normAudioPath);
            demucsDir = demucsResult.demucsDir;

            // Дополняем вокал тишиной до точной длины processLen.
            // Demucs может «съесть» тихие окончания слов — apad восстанавливает длину.
            // -t гарантирует точную длину: если вокал вдруг длиннее — обрезаем.
            var vocRawPath    = demucsResult.vocalsPath;
            var vocPaddedPath = vocRawPath.replace(".wav", "_pad.wav");
            var padBatPath    = tempPath("pith_vocpad", "bat");
            var padLogPath    = TEMP_DIR + "\\pith_vocpad.txt";
            var padCmd =
                '"' + FFMPEG_PATH + '" -y -threads 0' +
                ' -i "' + vocRawPath + '"' +
                ' -af "apad"' +
                ' -t ' + processLen.toFixed(6) +
                ' -acodec ' + CONFIG.AUDIO_CODEC +
                ' -ar '     + CONFIG.AUDIO_SAMPLE_RATE +
                ' "' + vocPaddedPath + '"' +
                ' 2>"' + padLogPath + '"';
            runBat(padBatPath, padCmd);
            removeIfExists(padLogPath);

            var effectiveVocalsPath = (new File(vocPaddedPath)).exists ? vocPaddedPath : vocRawPath;
            inputForSlowdown = effectiveVocalsPath;

            // Копируем padded vocals в постоянный файл рядом с исходником
            var vocalsNormPath = normResult.srcDir + "\\" + normResult.origNameNoExt +
                                 CONFIG.VOCALS_NORM_SUFFIX + ".wav";
            var cpVnBat = new File(TEMP_DIR + "\\pith_cpvn_" + new Date().getTime() + ".bat");
            cpVnBat.open("w");
            cpVnBat.write('@echo off\r\ncopy "' + effectiveVocalsPath + '" "' + vocalsNormPath + '"\r\n');
            cpVnBat.close();
            system.callSystem('cmd /c ""' + cpVnBat.fsName + '""');
            cpVnBat.remove();

            // Импортируем vocals_norm (один раз — добавится во все компы)
            if ((new File(vocalsNormPath)).exists) {
                var vnImportOpt = new ImportOptions(new File(vocalsNormPath));
                vnImportOpt.importAs = ImportAsType.FOOTAGE;
                vnFootage = app.project.importFile(vnImportOpt);
                vnFootage.name = normResult.origNameNoExt + CONFIG.VOCALS_NORM_SUFFIX;
            }
        } else {
            $.writeln("Demucs skipped: музыки не обнаружено");
        }
    }

    // ── 5. Замедление — сохраняем рядом с исходным видео (постоянный файл) ──
    //
    // Берём кусок компа с наименьшим usedLen (minSrcEndInfo).
    //
    // smSrcIn / smSrcOut — точные позиции среза в исходном файле.
    // В нормализованном аудио (normAudioPath) этот кусок начинается с smNormOffset,
    // потому что normAudio стартует с globalSrcIn в источнике.
    var smSrcIn     = minSrcEndInfo.srcIn;            // начало среза SM в источнике
    var smSrcOut    = minSrcEndInfo.srcOut;            // конец  среза SM в источнике
    var smDuration  = smSrcOut - smSrcIn;             // = minSrcEndInfo.usedLen
    var smNormOffset = smSrcIn - globalSrcIn;          // offset в normAudio (≥ 0)

    var slowdownInput = inputForSlowdown;

    if (smNormOffset > 0.001 || smDuration < processLen - 0.001) {
        var trimForSlowPath = tempPath("pith_voc_slow_trim", "wav");
        var trimSlowBat     = tempPath("pith_voctrim", "bat");
        var trimSlowLog     = TEMP_DIR + "\\pith_voctrim.txt";
        // Вырезаем из нормализованного аудио точный кусок по позициям smSrcIn..smSrcOut
        var trimSlowCmd =
            '"' + FFMPEG_PATH + '" -y -threads 0' +
            ' -ss ' + smNormOffset.toFixed(6) +
            ' -i "' + inputForSlowdown + '"' +
            ' -t '  + smDuration.toFixed(6) +
            ' -acodec ' + CONFIG.AUDIO_CODEC +
            ' -ar '     + CONFIG.AUDIO_SAMPLE_RATE +
            ' "' + trimForSlowPath + '"' +
            ' 2>"' + trimSlowLog + '"';
        runBat(trimSlowBat, trimSlowCmd);
        removeIfExists(trimSlowLog);
        if ((new File(trimForSlowPath)).exists) slowdownInput = trimForSlowPath;
    }

    slowedPath = normResult.srcDir + "\\" + normResult.origNameNoExt + CONFIG.SLOW_SUFFIX + ".wav";
    if (!slowdownAudio(slowdownInput, slowedPath))
        throw new Error("Не удалось замедлить аудио");
    if (!(new File(slowedPath)).exists)
        throw new Error("Замедлённый аудио файл не создан");

    // ── 6. Размещаем нормализованные слои во всех исходных компах ──
    for (var ci = 0; ci < compInfos.length; ci++) {
        placeNormInComp(compInfos[ci], normFootage, vnFootage, globalSrcIn);
    }

    // ── 7. Импорт и размещение замедлённого аудио в VIDEO SOURCE SM ──
    var importOptions = new ImportOptions(new File(slowedPath));
    importOptions.importAs = ImportAsType.FOOTAGE;
    var slowedFootage = app.project.importFile(importOptions);
    slowedFootage.name = normResult.origNameNoExt + CONFIG.SLOW_SUFFIX;

    addAudioAndTrimComp(targetComp, slowedFootage);

    // ── 8. Очистка временных файлов (постоянные slowedPath / vocalsNormPath не трогаем) ──
    removeIfExists(normAudioPath);
    if (trimForSlowPath) removeIfExists(trimForSlowPath);
    if (demucsDir) removeDir(demucsDir);

} catch (e) {
    if (normAudioPath)   removeIfExists(normAudioPath);
    if (trimForSlowPath) removeIfExists(trimForSlowPath);
    if (demucsDir)       removeDir(demucsDir);
    if (slowedPath)      removeIfExists(slowedPath);
    alert("\u2717 \u041e\u0448\u0438\u0431\u043a\u0430:\n\n" + e.message);
    $.writeln("ERROR: " + e.message);
} finally {
    app.endUndoGroup();
}

}());
