# PITH PANEL — After Effects ScriptUI Panel

Панель автоматизации рабочего процесса для Adobe After Effects.  
Содержит набор скриптов для работы с текстом, видео, аудио и рендером.

---

## Требования

| Компонент | Версия | Ссылка |
|---|---|---|
| Adobe After Effects | CC 2019 или новее | [adobe.com](https://www.adobe.com/products/aftereffects.html) |
| Windows | 10 / 11 | — |
| ffmpeg | последняя стабильная | [скачать ниже](#установка-ffmpeg) |
| Python *(опционально)* | 3.10+ | [python.org/downloads](https://www.python.org/downloads/) |

---

## Установка — шаг за шагом

### 1. Скачать репозиторий

Нажмите **Code → Download ZIP** на этой странице, распакуйте архив.

Или через Git:
```bash
git clone https://github.com/YOUR_USERNAME/PITH-PANEL.git
```

### 2. Установить ffmpeg

ffmpeg не входит в репозиторий из-за размера. Скачайте вручную:

1. Перейдите на страницу сборок для Windows:  
   **https://github.com/BtbN/FFmpeg-Builds/releases**

2. Скачайте архив `ffmpeg-master-latest-win64-gpl.zip`

3. Распакуйте и скопируйте три файла в папку проекта:
   ```
   PITH PANEL\scripts\ffmpeg\
     ffmpeg.exe
     ffplay.exe
     ffprobe.exe
   ```

### 3. Скопировать файлы в After Effects

After Effects ищет панели только в папке **ScriptUI Panels**:

**Windows:**
```
C:\Program Files\Adobe\Adobe After Effects <версия>\Support Files\Scripts\ScriptUI Panels\
```

Скопируйте:
```
ScriptUI Panels\
  PITH_PANEL.jsx          ← файл панели (в корень)
  PITH PANEL\             ← папка поддержки (рядом с файлом)
    core\
    ui\
    scripts\
      ffmpeg\             ← сюда кладёте ffmpeg.exe, ffplay.exe, ffprobe.exe
```

### 4. Открыть панель

Перезапустите After Effects → меню **Window → PITH_PANEL**

---

## Запуск без установки (тест)

Положите `PITH_PANEL.jsx` и папку `PITH PANEL` в одну папку, затем в After Effects:  
**File → Scripts → Run Script File** → выберите `PITH_PANEL.jsx`

---

## Функция Normalize + Slow Motion (удаление музыки)

Скрипт `normalize_and_slowmotion.jsx` умеет автоматически вырезать фоновую музыку из видео, оставляя только замедленный голос. Использует нейросеть [Demucs](https://github.com/facebookresearch/demucs).

Если музыки в клипе нет — шаг вырезания пропускается, Python не нужен.

### Шаг 1 — Установить Python

Скачайте с официального сайта: **https://www.python.org/downloads/**

> **Важно:** при установке поставьте галку **"Add python.exe to PATH"**

### Шаг 2 — Установить пакеты

Откройте командную строку (cmd) и выполните:
```bash
pip install demucs soundfile torchcodec
```

### Шаг 3 — Прописать путь к Python в скрипте

Откройте файл `PITH PANEL\scripts\normalize_and_slowmotion.jsx`, найдите строку `PYTHON_PATH` и укажите полный путь:

```javascript
PYTHON_PATH: "C:\\Users\\ИМЯ_ПОЛЬЗОВАТЕЛЯ\\AppData\\Local\\Programs\\Python\\Python3XX\\python.exe"
```

Узнать путь можно командой в cmd:
```bash
where python
```

### Шаг 4 — Первый запуск

При первом запуске Demucs скачает модель `htdemucs` (~300 MB).  
After Effects зависнет на несколько минут — это нормально.  
Последующие запуски работают полностью офлайн.

> **Примечание:** если имя пользователя Windows содержит кириллицу — скрипт автоматически конвертирует путь в короткий формат (8.3), дополнительных действий не требуется.

---

## Настройки

Файл `pith_settings.json` создаётся автоматически при первом сохранении настроек.  
Для сброса настроек — удалите `pith_settings.json`.

---

## Структура проекта

```
PITH_PANEL.jsx          — точка входа (загружает панель в AE)
PITH PANEL\
  core\
    config.jsx          — конфигурация скриптов
    runner.jsx          — запуск скриптов из панели
  ui\
    main.jsx            — главное окно панели
    styles.jsx          — стили
    tabs\
      tab_pith.jsx      — основная вкладка
      tab_settings.jsx  — вкладка настроек
  scripts\
    *.jsx               — скрипты автоматизации AE
    demucs_runner.py    — Python-скрипт для разделения аудио
    ffmpeg\             — сюда кладёте ffmpeg (не включён в репо)
```
