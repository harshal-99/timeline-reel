// Encodes the reel to MP4 (H.264 + AAC, the pair Instagram and phones accept) on this device.
import type { Renderer } from './renderer';
import { FPS, H, W } from './math';
import { renderScore } from './score';

export class ExportError extends Error {}
export type Progress = { stage: 'images' | 'music' | 'video' | 'saving'; done: number };

/** Stops waiting the moment the user cancels, even for work that can't itself be interrupted. */
function orCancel<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((ok, no) => {
    const stop = () => no(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(ok, no).finally(() => signal.removeEventListener('abort', stop));
  });
}

export async function exportVideo(r: Renderer, canvas: HTMLCanvasElement, opt: { music: boolean; signal: AbortSignal; onProgress: (p: Progress) => void }): Promise<Blob> {
  const { signal, onProgress, music } = opt;
  const mb = await import('mediabunny'); // only downloaded when someone exports
  const quality = new mb.Quality({ bitrate: 14e6, bitrateMode: 'variable' });
  if (typeof VideoEncoder === 'undefined' || !(await mb.canEncodeVideo('avc', { width: W, height: H, frameRate: FPS, quality })))
    throw new ExportError('This browser can’t make MP4 videos. Open the app in an up-to-date Chrome, Edge or Safari.');
  if (music && !(await mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000 }))) (await import('@mediabunny/aac-encoder')).registerAacEncoder();

  onProgress({ stage: 'images', done: 0 });
  await r.whenLoaded(signal); // never bake half-loaded ground into the file
  const out = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
  try {
    const video = new mb.CanvasSource(canvas, { codec: 'avc', quality, keyFrameInterval: 1 });
    out.addVideoTrack(video, { frameRate: FPS });
    let score: AudioBuffer | null = null, audio: InstanceType<typeof mb.AudioBufferSource> | null = null;
    if (music) {
      onProgress({ stage: 'music', done: 0 });
      score = await orCancel(renderScore(r.track), signal);
      audio = new mb.AudioBufferSource({ codec: 'aac', quality: new mb.Quality({ bitrate: 192000 }) });
      out.addAudioTrack(audio);
    }
    await orCancel(out.start(), signal);
    const sound = audio && score ? audio.add(score).then(() => audio!.close()) : null;
    sound?.catch(() => {}); // reported by the await below
    const g = canvas.getContext('2d')!, n = r.track.duration;
    for (let f = 0; f < n; f++) {
      signal.throwIfAborted();
      r.draw(g, f);
      await video.add(f / FPS, 1 / FPS);
      if (f % 12 === 0) { onProgress({ stage: 'video', done: f / n }); await new Promise((ok) => setTimeout(ok)); } // let the page breathe
    }
    video.close();
    await orCancel(Promise.resolve(sound), signal);
    onProgress({ stage: 'saving', done: 1 });
    await out.finalize();
    return new Blob([out.target.buffer!], { type: 'video/mp4' });
  } catch (e) {
    await out.cancel().catch(() => {});
    throw e;
  }
}
