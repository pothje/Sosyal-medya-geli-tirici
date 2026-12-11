import type { ModelInfo } from "@/api";

export type AudioFrameSync = {
  frames: number;
  actualSeconds: number;
  exceededMax: boolean;
  maxSeconds: number;
  minSeconds: number;
};

/**
 * Ses süresini seçili video modelinin geçerli kare adımına (frame_base + k * frame_step)
 * söz kesilmeyecek şekilde yukarı yuvarlayarak eşler.
 */
export function snapFramesForAudioDuration(
  durationSec: number,
  constraints?: ModelInfo["constraints"] | null,
): AudioFrameSync {
  const fps = Math.max(1, constraints?.fps ?? 24);
  const minF = constraints?.min_frames ?? 17;
  const maxF = constraints?.max_frames ?? 257;
  const step = Math.max(1, constraints?.frame_step ?? 1);
  const base = constraints?.frame_base ?? 1;

  // Son hecenin kesilmemesi için küçük bir nefes payı (+0.12 sn)
  const raw = Math.ceil((Math.max(0.5, durationSec) + 0.12) * fps);
  const exceededMax = raw > maxF;

  let frames: number;
  if (raw <= minF) {
    frames = minF;
  } else if (raw >= maxF) {
    // En büyük geçerli kare sayısı
    const kMax = Math.floor((maxF - base) / step);
    frames = Math.max(minF, base + kMax * step);
  } else {
    const k = Math.max(0, Math.ceil((raw - base) / step));
    frames = base + k * step;
    while (frames < minF) frames += step;
    while (frames > maxF) frames -= step;
  }

  const maxValidK = Math.floor((maxF - base) / step);
  const maxValidFrames = Math.max(minF, base + maxValidK * step);

  return {
    frames,
    actualSeconds: Number((frames / fps).toFixed(1)),
    exceededMax,
    maxSeconds: Number((maxValidFrames / fps).toFixed(1)),
    minSeconds: Number((minF / fps).toFixed(1)),
  };
}
