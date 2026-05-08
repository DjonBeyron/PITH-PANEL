/**
 * ui/main.jsx — сборка панели: заголовок + tabbedpanel
 *
 * Возвращает функцию buildMain через $.evalFile().
 * buildMain(thisObj, Config, Runner) → Panel | Window
 *
 * Панель dockable: если запущена внутри AE как ScriptUI Panel —
 * возвращает Panel (закреплённую), иначе создаёт плавающее Window "palette".
 */
(function () {

    function buildMain(thisObj, Config, Runner) {

        var BASE = File($.fileName).parent; // …/ui

        // ── Загружаем зависимости ────────────────────────────────────────────
        var Styles           = $.evalFile(new File(BASE.fsName + "/styles.jsx"));
        var buildTabPith     = $.evalFile(new File(BASE.fsName + "/tabs/tab_pith.jsx"));
        var buildTabSettings = $.evalFile(new File(BASE.fsName + "/tabs/tab_settings.jsx"));

        // ── Корневой контейнер ───────────────────────────────────────────────
        var panel = (thisObj instanceof Panel)
            ? thisObj
            : new Window("palette", "PITH PANEL", undefined, { resizeable: true });

        panel.orientation   = "column";
        panel.alignChildren = ["fill", "top"];
        panel.spacing       = 4;
        panel.margins       = [0, 0, 0, 0];
        Styles.setBg(panel, Styles.c.bg);

        // ── Шапка ────────────────────────────────────────────────────────────
        var grpHeader = panel.add("group");
        grpHeader.orientation   = "row";
        grpHeader.alignment     = ["fill", "top"];
        grpHeader.alignChildren = ["left", "center"];
        grpHeader.margins       = [10, 6, 10, 4];
        grpHeader.spacing       = 0;
        Styles.setBg(grpHeader, Styles.c.bgPanel);

        var lblTitle = grpHeader.add("statictext", undefined, "PITH PANEL");
        Styles.setFg(lblTitle, Styles.c.text);

        var lblVer = grpHeader.add("statictext", undefined, "  v3");
        Styles.setFg(lblVer, Styles.c.textDim);

        // ── Вкладки ──────────────────────────────────────────────────────────
        var tabs = panel.add("tabbedpanel");
        tabs.alignment     = ["fill", "fill"];
        tabs.alignChildren = ["fill", "fill"];
        Styles.setBg(tabs, Styles.c.bg);

        var tab1 = tabs.add("tab", undefined, "Panel Pith");
        tab1.orientation   = "column";
        tab1.alignChildren = ["fill", "top"];

        var tab2 = tabs.add("tab", undefined, "Settings");
        tab2.orientation   = "column";
        tab2.alignChildren = ["fill", "top"];

        buildTabPith(tab1, Config, Runner, Styles);
        buildTabSettings(tab2, Config, Runner, Styles);

        tabs.selection = 0;

        // ── Адаптивный resize ────────────────────────────────────────────────
        panel.onResizing = panel.onResize = function () {
            this.layout.resize();
        };

        panel.layout.layout(true);
        panel.layout.resize();

        return panel;
    }

    return buildMain;

}());
