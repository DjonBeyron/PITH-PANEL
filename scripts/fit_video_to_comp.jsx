// fit_video_to_comp.jsx
// Находит композицию VIDEO SOURCE, берёт видеослой,
// определяет высоту исходника и масштабирует слой
// чтобы его высота совпала с высотой композиции.
// После — раскрывает Scale и Audio Waveform в таймлайне (LL, Shift+S).

(function () {

    app.beginUndoGroup("Fit Video to Comp Height");

    // -------------------------------------------------------------------------
    // Обрабатываем все три композиции VIDEO SOURCE
    // -------------------------------------------------------------------------
    var compNames = ["VIDEO SOURCE", "VIDEO SOURCE 2", "VIDEO SOURCE 3"];
    var lastComp = null;
    var lastVideoLayer = null;
    var lastHasAudio = false;

    for (var c = 0; c < compNames.length; c++) {
        var targetComp = null;
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it instanceof CompItem && it.name === compNames[c]) { targetComp = it; break; }
        }
        if (!targetComp) continue;

        // Найти видеослой (первый FootageItem с видео)
        var videoLayer = null;
        for (var i = 1; i <= targetComp.numLayers; i++) {
            var layer = targetComp.layer(i);
            if (layer.source && layer.source instanceof FootageItem && layer.source.hasVideo) {
                videoLayer = layer;
                break;
            }
        }
        if (!videoLayer) continue;

        var sourceHeight = videoLayer.source.height;
        var compHeight   = targetComp.height;
        if (sourceHeight === 0) continue;

        // Округляем вверх до целого чтобы гарантированно перекрыть высоту компы
        var scaleFactor = Math.ceil((compHeight / sourceHeight) * 100);
        videoLayer.property("Transform").property("Scale").setValue([scaleFactor, scaleFactor]);

        lastComp = targetComp;
        lastVideoLayer = videoLayer;
        lastHasAudio = videoLayer.source.hasAudio;
    }

    if (!lastComp) {
        alert("Ни одна из композиций VIDEO SOURCE не найдена в проекте.");
        app.endUndoGroup(); return;
    }

    app.endUndoGroup();

    // -------------------------------------------------------------------------
    // Открываем последнюю обработанную компу и выделяем нужный слой
    // -------------------------------------------------------------------------
    var targetComp = lastComp;
    var videoLayer = lastVideoLayer;
    var hasAudio = lastHasAudio;

    targetComp.openInViewer();
    for (var i = 1; i <= targetComp.numLayers; i++) {
        targetComp.layer(i).selected = false;
    }
    videoLayer.selected = true;

    // -------------------------------------------------------------------------
    // Посылаем клавиши через keybd_event (VK-коды, CapsLock не влияет)
    // VK: L=0x4C, S=0x53, SHIFT=0x10
    // keybd_event flags: 0=key down, 2=key up (KEYEVENTF_KEYUP)
    //
    // Логика детерминирована — не требует проверки текущего состояния:
    //   LL   → всегда открывает Audio Waveform (не тоглит, просто показывает)
    //   Sh+S → добавляет Scale поверх уже открытого Waveform
    //   S    → если аудио нет, просто открывает Scale
    // -------------------------------------------------------------------------
    var psLines = [
        'Add-Type @"',
        'using System;',
        'using System.Runtime.InteropServices;',
        'public class AeKeys {',
        '    [DllImport("user32.dll")]',
        '    public static extern void keybd_event(byte vk, byte sc, uint flags, IntPtr ei);',
        '}',
        '"@',
        '$wsh = New-Object -ComObject WScript.Shell',
        '$null = $wsh.AppActivate("After Effects")',
        'Start-Sleep -Milliseconds 150'
    ];

    if (hasAudio) {
        // LL — Audio Waveform (детерминировано открывает)
        psLines.push('[AeKeys]::keybd_event(0x4C, 0, 0, [IntPtr]::Zero)');
        psLines.push('[AeKeys]::keybd_event(0x4C, 0, 2, [IntPtr]::Zero)');
        psLines.push('Start-Sleep -Milliseconds 60');
        psLines.push('[AeKeys]::keybd_event(0x4C, 0, 0, [IntPtr]::Zero)');
        psLines.push('[AeKeys]::keybd_event(0x4C, 0, 2, [IntPtr]::Zero)');
        psLines.push('Start-Sleep -Milliseconds 60');
        // Shift+S — добавляет Scale не закрывая Waveform
        psLines.push('[AeKeys]::keybd_event(0x10, 0, 0, [IntPtr]::Zero)');
        psLines.push('[AeKeys]::keybd_event(0x53, 0, 0, [IntPtr]::Zero)');
        psLines.push('[AeKeys]::keybd_event(0x53, 0, 2, [IntPtr]::Zero)');
        psLines.push('[AeKeys]::keybd_event(0x10, 0, 2, [IntPtr]::Zero)');
    } else {
        // Только Scale (аудио нет)
        psLines.push('[AeKeys]::keybd_event(0x53, 0, 0, [IntPtr]::Zero)');
        psLines.push('[AeKeys]::keybd_event(0x53, 0, 2, [IntPtr]::Zero)');
    }

    // Записываем .ps1
    var tmpPs  = Folder.temp.fsName + "/ae_reveal_props.ps1";
    var tmpVbs = Folder.temp.fsName + "/ae_reveal_props.vbs";

    var psFile = new File(tmpPs);
    psFile.open("w");
    psFile.write(psLines.join("\r\n"));
    psFile.close();

    // VBScript запускает PowerShell скрытно (0=hidden) и ждёт (True)
    // wscript не создаёт консольное окно — мигания нет
    var psWin = tmpPs.replace(/\//g, "\\");
    var vbsFile = new File(tmpVbs);
    vbsFile.open("w");
    vbsFile.write('Set sh = CreateObject("WScript.Shell")\r\n');
    vbsFile.write('sh.Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & "' + psWin + '" & """", 0, True\r\n');
    vbsFile.close();

    var vbsWin = tmpVbs.replace(/\//g, "\\");
    system.callSystem('wscript //nologo "' + vbsWin + '"');

    try { psFile.remove(); } catch(e) {}
    try { vbsFile.remove(); } catch(e) {}

}());
