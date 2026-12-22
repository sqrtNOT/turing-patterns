/** Saving what's on the canvas: a picture, or a video of it running. */

/** Preferred first; Safari only records MP4. */
const VIDEO_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];

const videoType = (): string | undefined =>
  typeof MediaRecorder === 'undefined' ? undefined : VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));

/** Whether this browser can record a canvas to video. */
export const canRecord =
  typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype && !!videoType();

export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 0);
}

/**
 * Records a canvas as it is drawn. The stream picks up each frame as the
 * browser shows it, so a WebGL canvas needs no preserved drawing buffer.
 */
export class CanvasRecorder {
  private readonly recorder: MediaRecorder;
  private readonly chunks: Blob[] = [];
  private readonly stopped: Promise<Blob>;

  constructor(canvas: HTMLCanvasElement, fps = 30) {
    const mimeType = videoType();
    if (!mimeType) throw new Error('This browser cannot record video.');
    this.recorder = new MediaRecorder(canvas.captureStream(fps), { mimeType, videoBitsPerSecond: 12_000_000 });
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.stopped = new Promise((resolve) => {
      this.recorder.onstop = () => resolve(new Blob(this.chunks, { type: mimeType }));
    });
    this.recorder.start(1000);
  }

  /** File extension for the recorded type. */
  get extension(): string {
    return this.recorder.mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';
  }

  stop(): Promise<Blob> {
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    this.recorder.stream.getTracks().forEach((t) => t.stop());
    return this.stopped;
  }
}
