/**
 * core/runner.jsx — запуск ExtendScript-файлов
 *
 * Возвращает объект Runner через $.evalFile().
 */
(function () {

    var Runner = {

        /**
         * Запустить один скрипт по абсолютному пути.
         * @param  {String}   filePath
         * @param  {Function} onError   callback(errorMessage) — вызывается при ошибке
         * @returns {Boolean} true = успешно
         */
        runFile: function (filePath, onError) {
            var f = new File(filePath);
            if (!f.exists) {
                if (onError) { onError("Файл не найден:\n" + decodeURI(f.fsName)); }
                return false;
            }
            try {
                $.evalFile(f);
                return true;
            } catch (e) {
                if (onError) { onError(f.name + ":\n" + e.toString()); }
                return false;
            }
        },

        /**
         * Запустить последовательность скриптов по их id из Config.
         * Скипает отключённые (enabled=false).
         * Останавливается при первой ошибке.
         *
         * @param  {Array}    ids      — массив id из Config.scripts
         * @param  {Object}   config   — объект Config
         * @param  {Function} onLog    — callback(message) для пошагового лога (может быть null)
         * @returns {Array}  errors    — массив строк с ошибками (пустой = всё ОК)
         */
        runSequence: function (ids, config, onLog) {
            var errors = [];
            var self   = this;

            for (var i = 0; i < ids.length; i++) {
                var sc = config.getScript(ids[i]);
                if (!sc) { continue; }

                if (!sc.enabled) {
                    if (onLog) { onLog("[SKIP] " + sc.label); }
                    continue;
                }

                var filePath = config.scriptsDir + "/" + sc.file;
                if (onLog) { onLog("[RUN]  " + sc.label + " …"); }

                var ok = self.runFile(filePath, function (err) { errors.push(err); });
                if (!ok) { break; } // стоп при первой ошибке
            }

            return errors;
        }
    };

    return Runner;

}());
