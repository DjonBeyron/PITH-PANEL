/**
 * core/config.jsx — список скриптов и персистентные настройки
 *
 * Возвращает объект Config через $.evalFile().
 * Настройки (enabled + group) сохраняются в pith_settings.json
 * рядом с PITH_PANEL.jsx.
 *
 * Формат JSON:
 *   { "script_id": { "enabled": true, "group": "build" }, ... }
 * Поддерживается старый формат (булевое значение) для обратной совместимости.
 */
(function () {

    var Config = {

        scriptsDir: "", // задаётся из PITH_PANEL.jsx после загрузки

        // ── Все скрипты проекта ─────────────────────────────────────────────
        scripts: [
            { id: "update_project_memory", file: "update_project_memory.jsx",    label: "update_project_memory",    group: "build",  enabled: true },
            { id: "fill_text_layers",      file: "fill_text_layers.jsx",          label: "fill_text_layers",         group: "build",  enabled: true },
            { id: "find_video_voice",      file: "find_video-voice_by_name.jsx",  label: "find_video-voice_by_name", group: "build",  enabled: true },
            { id: "normalize_slowmotion",  file: "normalize_and_slowmotion.jsx",       label: "normalize_and_slowmotion",      group: "build",  enabled: true },
            { id: "normalize_slowmotion_full", file: "normalize_and_slowmotion - v.jsx", label: "normalize_and_slowmotion - v", group: "other",  enabled: true },
            { id: "tracking_off",             file: "tracking_off.jsx",                label: "tracking_off",                group: "other",  enabled: true },
            { id: "move_eng_voice_to_elements", file: "move_eng_voice_to_elements.jsx", label: "move_eng_voice_to_elements",  group: "other",  enabled: true },
            { id: "fit_video_to_comp",     file: "fit_video_to_comp.jsx",         label: "fit_video_to_comp",        group: "build",  enabled: true },
            { id: "slice_at_silence",      file: "slice_at_silence.jsx",          label: "slice_at_silence",         group: "build",  enabled: true },
            { id: "fix_punct_tracking",    file: "fix_punct_tracking.jsx",        label: "fix_punct_tracking",       group: "build",  enabled: true },
            { id: "align_words",           file: "align words.jsx",               label: "align words",              group: "build",  enabled: true },
            { id: "save_to_finished",      file: "save_to_finished.jsx",          label: "save_to_finished",         group: "build",  enabled: true },
            { id: "timeline_layout",       file: "timeline_layout.jsx",           label: "timeline_layout",          group: "edited", enabled: true },
            { id: "render_project",        file: "render project.jsx",            label: "render project",           group: "render", enabled: true },
            { id: "video_source_switch",   file: "video_source_switch.jsx",       label: "video_source_switch",      group: "render", enabled: true },
            { id: "clear_text_layers",     file: "clear_text_layers.jsx",         label: "clear_text_layers",        group: "clear",  enabled: true }
        ],

        // ── Дефолтные группы (для кнопки Reset) ────────────────────────────
        _defaultGroups: {
            "update_project_memory": "build",
            "fill_text_layers":      "build",
            "find_video_voice":      "build",
            "normalize_slowmotion":      "build",
            "normalize_slowmotion_full":   "other",
            "tracking_off":               "other",
            "move_eng_voice_to_elements": "other",
            "fit_video_to_comp":     "build",
            "slice_at_silence":      "build",
            "fix_punct_tracking":    "build",
            "align_words":           "build",
            "save_to_finished":      "build",
            "timeline_layout":       "edited",
            "render_project":        "render",
            "video_source_switch":   "render",
            "clear_text_layers":     "clear"
        },

        // ── Сценарии ────────────────────────────────────────────────────────
        scenarios: [
            { label: "Repeat solo", id: "repeat_solo" }
        ],

        // ── Helpers ─────────────────────────────────────────────────────────
        getScript: function (id) {
            for (var i = 0; i < this.scripts.length; i++) {
                if (this.scripts[i].id === id) { return this.scripts[i]; }
            }
            return null;
        },

        getGroup: function (group) {
            var result = [];
            for (var i = 0; i < this.scripts.length; i++) {
                if (this.scripts[i].group === group) { result.push(this.scripts[i]); }
            }
            return result;
        },

        // ── Сброс групп на дефолт ────────────────────────────────────────────
        resetGroups: function () {
            for (var i = 0; i < this.scripts.length; i++) {
                var id = this.scripts[i].id;
                if (typeof this._defaultGroups[id] !== "undefined") {
                    this.scripts[i].group = this._defaultGroups[id];
                }
            }
            this.save();
        },

        // ── Персистентность ─────────────────────────────────────────────────
        _settingsFile: function () {
            return new File(File($.fileName).parent.parent.fsName + "/pith_settings.json");
        },

        // Сохраняет enabled + group для каждого скрипта
        save: function () {
            var f = this._settingsFile();
            f.encoding = "UTF-8";
            if (!f.open("w")) { return; }
            var parts = [];
            for (var i = 0; i < this.scripts.length; i++) {
                var s = this.scripts[i];
                parts.push(
                    '"' + s.id + '":{"enabled":' + (s.enabled ? "true" : "false") +
                    ',"group":"' + s.group + '"}'
                );
            }
            f.write("{" + parts.join(",") + "}");
            f.close();
        },

        // Загружает настройки; поддерживает старый формат (булевое значение)
        load: function () {
            var f = this._settingsFile();
            if (!f.exists) { return; }
            f.encoding = "UTF-8";
            if (!f.open("r")) { return; }
            var raw = f.read();
            f.close();
            try {
                var data = eval("(" + raw + ")");
                for (var i = 0; i < this.scripts.length; i++) {
                    var id  = this.scripts[i].id;
                    var val = data[id];
                    if (typeof val === "undefined") { continue; }

                    if (typeof val === "boolean") {
                        // Старый формат: только булевое значение enabled
                        this.scripts[i].enabled = val;
                    } else if (typeof val === "object" && val !== null) {
                        // Новый формат: { enabled, group }
                        if (typeof val.enabled !== "undefined") {
                            this.scripts[i].enabled = !!val.enabled;
                        }
                        if (typeof val.group !== "undefined") {
                            this.scripts[i].group = val.group;
                        }
                    }
                }
            } catch (e) { /* повреждённый файл — игнорируем */ }
        }
    };

    Config.load();
    return Config;

}());
