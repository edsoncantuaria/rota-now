/** Voice messages in the browser: record with MediaRecorder, send as a data URL. */
export const AUDIO_MAX_MS = 180_000;

export interface Recording {
  audio: string;
  durationMs: number;
}

export interface Recorder {
  stop: () => Promise<Recording | null>;
  cancel: () => void;
}

const TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];

export const canRecord = (): boolean =>
  typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

const toDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Rejects when the microphone is refused or missing. */
export async function startRecording(): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
  const media = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32_000 });
  const chunks: Blob[] = [];
  const startedAt = Date.now();
  media.ondataavailable = (event) => chunks.push(event.data);
  media.start();
  const release = (): void => stream.getTracks().forEach((track) => track.stop());
  return {
    cancel: () => {
      media.onstop = release;
      media.stop();
    },
    stop: () =>
      new Promise((resolve) => {
        media.onstop = () => {
          release();
          const durationMs = Math.min(Date.now() - startedAt, AUDIO_MAX_MS);
          if (durationMs < 300 || chunks.length === 0) return resolve(null);
          const blob = new Blob(chunks, { type: media.mimeType });
          void toDataUrl(blob).then((audio) => resolve({ audio, durationMs }));
        };
        media.stop();
      }),
  };
}
