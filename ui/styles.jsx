/**
 * ui/styles.jsx — цвета и утилиты для рисования в ScriptUI
 *
 * ScriptUI принимает цвета в диапазоне 0..1.
 * Цвета подобраны под тёмную тему After Effects.
 *
 * Возвращает объект Styles через $.evalFile().
 */
(function () {

    var Styles = {

        // ── Палитра AE dark ─────────────────────────────────────────────────
        c: {
            bg:       [0.157, 0.157, 0.157], // #282828  — фон панели
            bgPanel:  [0.196, 0.196, 0.196], // #323232  — фон групп
            bgRow:    [0.216, 0.216, 0.216], // #373737  — строки в Settings
            bgRowAlt: [0.235, 0.235, 0.235], // #3C3C3C  — чередующийся фон
            bgClear:  [0.200, 0.110, 0.110], // #331C1C  — зона CLEAR
            accent:   [0.227, 0.420, 0.698], // #3A6BB2  — синий AE
            danger:   [0.620, 0.200, 0.200], // #9E3333  — красный
            text:     [0.867, 0.867, 0.867], // #DDDDDD  — основной текст
            textDim:  [0.510, 0.510, 0.510], // #828282  — приглушённый текст
            sep:      [0.118, 0.118, 0.118]  // #1E1E1E  — разделитель
        },

        // ── Установить цвет фона элемента ───────────────────────────────────
        setBg: function (el, color) {
            try {
                el.graphics.backgroundColor = el.graphics.newBrush(
                    el.graphics.BrushType.SOLID_COLOR, color
                );
            } catch (e) {}
        },

        // ── Установить цвет текста элемента ─────────────────────────────────
        setFg: function (el, color) {
            try {
                el.graphics.foregroundColor = el.graphics.newPen(
                    el.graphics.PenType.SOLID_COLOR, color, 1
                );
            } catch (e) {}
        },

        // ── Применить оба цвета сразу ────────────────────────────────────────
        style: function (el, fgColor, bgColor) {
            if (fgColor) { this.setFg(el, fgColor); }
            if (bgColor) { this.setBg(el, bgColor); }
        }
    };

    return Styles;

}());
