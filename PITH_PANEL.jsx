/**
 * PITH_PANEL.jsx — точка входа
 *
 * Установка (докируемая панель):
 *   1. PITH_PANEL.jsx  → Scripts/ScriptUI Panels/
 *   2. Папка «PITH PANEL» → Scripts/ScriptUI Panels/PITH PANEL/
 *   После перезапуска AE: меню Window → PITH_PANEL
 *
 * Запуск без установки:
 *   File > Scripts > Run Script File > PITH_PANEL.jsx
 *   (в этом случае «PITH PANEL» должна лежать рядом с PITH_PANEL.jsx)
 */
(function (thisObj) {

    // Два режима:
    //   Установка:   PITH_PANEL.jsx в ScriptUI Panels/, поддержка в ScriptUI Panels/PITH PANEL/
    //   Разработка:  PITH_PANEL.jsx и core/ ui/ scripts/ лежат рядом в одной папке
    var SELF = File($.fileName);
    var HERE = SELF.parent;
    var sub  = new Folder(HERE.fsName + "/PITH PANEL");
    var PANEL_DIR = sub.exists ? sub : HERE;

    // ── Загрузка модулей ────────────────────────────────────────────────────
    var Config        = $.evalFile(new File(PANEL_DIR.fsName + "/core/config.jsx"));
    Config.scriptsDir = PANEL_DIR.fsName + "/scripts";

    var Runner    = $.evalFile(new File(PANEL_DIR.fsName + "/core/runner.jsx"));
    var buildMain = $.evalFile(new File(PANEL_DIR.fsName + "/ui/main.jsx"));

    // ── Построение и показ панели ───────────────────────────────────────────
    var panel = buildMain(thisObj, Config, Runner);

    if (panel instanceof Window) {
        panel.center();
        panel.show();
    }

}(this));
