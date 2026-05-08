import sys
import os

def main():
    out_dir    = sys.argv[1]
    inp        = sys.argv[2]
    model      = sys.argv[3]
    log_file   = sys.argv[4]
    ffmpeg_dir = sys.argv[5] if len(sys.argv) > 5 else ""

    if ffmpeg_dir:
        os.environ["PATH"] = ffmpeg_dir + os.pathsep + os.environ.get("PATH", "")

    os.makedirs(os.path.dirname(log_file), exist_ok=True)

    with open(log_file, "w", encoding="utf-8", errors="replace") as lf:
        try:
            import numpy as np
            import torchaudio

            # Soundfile для чтения/записи (без FFmpeg DLLs)
            try:
                import soundfile as sf
                def _save(path, wav, sample_rate, **kwargs):
                    sf.write(str(path), wav.cpu().numpy().T, sample_rate, subtype="PCM_24")
                lf.write("save backend: soundfile PCM_24\n")
            except ImportError:
                import wave
                def _save(path, wav, sample_rate, **kwargs):
                    wav16 = (np.clip(wav.cpu().numpy().T, -1.0, 1.0) * 32767).astype(np.int16)
                    nch = wav16.shape[1] if wav16.ndim > 1 else 1
                    with wave.open(str(path), "w") as wf:
                        wf.setnchannels(nch); wf.setsampwidth(2)
                        wf.setframerate(sample_rate); wf.writeframes(wav16.tobytes())
                sf = None
                lf.write("save backend: wave PCM_16\n")

            torchaudio.save = _save

            # ── Читаем входной WAV и добавляем 1s тишины с обеих сторон ──
            # Demucs без контекста в начале клипа даёт краевой артефакт (хрип)
            lf.write("Adding silence padding...\n"); lf.flush()
            if sf:
                data, sr = sf.read(inp)
            else:
                import scipy.io.wavfile as wavio
                sr, data = wavio.read(inp)
                data = data.astype(np.float32) / 32768.0

            pad_samples = int(sr * 1.0)  # 1 секунда тишины
            if data.ndim == 1:
                pad = np.zeros(pad_samples, dtype=data.dtype)
            else:
                pad = np.zeros((pad_samples, data.shape[1]), dtype=data.dtype)
            padded = np.concatenate([pad, data, pad])

            padded_path = inp.replace(".wav", "_pad.wav")
            if sf:
                sf.write(padded_path, padded, sr, subtype="PCM_24")
            else:
                import wave
                p16 = (np.clip(padded, -1.0, 1.0) * 32767).astype(np.int16)
                nch = p16.shape[1] if p16.ndim > 1 else 1
                with wave.open(padded_path, "w") as wf:
                    wf.setnchannels(nch); wf.setsampwidth(2)
                    wf.setframerate(sr); wf.writeframes(p16.tobytes())

            # ── Запускаем Demucs на padded-аудио ──
            lf.write("Running demucs...\n"); lf.flush()
            from demucs.separate import main as demucs_main
            sys.argv = ["demucs", "--two-stems=vocals", "-n", model, "-o", out_dir, padded_path]
            demucs_main()

            # ── Обрезаем padding из vocals.wav ──
            track_name = os.path.splitext(os.path.basename(padded_path))[0]
            vocals_path = os.path.join(out_dir, model, track_name, "vocals.wav")

            if os.path.exists(vocals_path):
                lf.write("Trimming padding from vocals...\n"); lf.flush()
                if sf:
                    voc, vsr = sf.read(vocals_path)
                    # Demucs может изменить sample rate — пересчитываем pad_samples
                    pad_v = int(vsr * 1.0)
                    trimmed = voc[pad_v : len(voc) - pad_v]
                    # Переименовываем в ожидаемое имя (по оригинальному inp)
                    orig_name = os.path.splitext(os.path.basename(inp))[0]
                    final_dir = os.path.join(out_dir, model, orig_name)
                    os.makedirs(final_dir, exist_ok=True)
                    final_path = os.path.join(final_dir, "vocals.wav")
                    sf.write(final_path, trimmed, vsr, subtype="PCM_24")
                    lf.write("Saved trimmed vocals: " + final_path + "\n")
                else:
                    # Просто переместить без обрезки (wave backend — редкий случай)
                    orig_name = os.path.splitext(os.path.basename(inp))[0]
                    final_dir = os.path.join(out_dir, model, orig_name)
                    os.makedirs(final_dir, exist_ok=True)
                    import shutil
                    shutil.move(vocals_path, os.path.join(final_dir, "vocals.wav"))

                # Удаляем padded файл
                try: os.remove(padded_path)
                except: pass

            lf.write("\nEXIT: 0\n")

        except SystemExit as e:
            lf.write("\nSystemExit: " + str(e.code) + "\n")
        except Exception:
            import traceback
            lf.write("EXCEPTION:\n" + traceback.format_exc())

if __name__ == "__main__":
    main()
