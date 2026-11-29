import { env } from '../env';
import { groqTranscribe } from './groq';
import { withTimeout } from '../timeout';

export type SttFn = (audio: Buffer, mime: string) => Promise<string>;
export type TtsFn = (text: string) => Promise<Buffer>;
export interface Stt { primary: SttFn; fallback: SttFn }

const XI = 'https://api.elevenlabs.io/v1';

export const elevenStt: SttFn = async (audio, mime) => {
  const form = new FormData();
  form.append('model_id', process.env.ELEVENLABS_STT_MODEL ?? 'scribe_v1');
  form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), 'speech.webm');
  const res = await fetch(`${XI}/speech-to-text`, { method: 'POST', headers: { 'xi-api-key': env.elevenKey }, body: form, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`ElevenLabs STT ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { text?: string };
  return (body.text ?? '').trim();
};

export const elevenTts: TtsFn = async (text) => {
  const res = await fetch(`${XI}/text-to-speech/${env.elevenVoiceId}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': env.elevenKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: text.slice(0, 160), model_id: process.env.ELEVENLABS_TTS_MODEL ?? 'eleven_flash_v2_5' }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`ElevenLabs TTS ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};

/** ElevenLabs first; Groq Whisper if it fails (quota, outage). */
export async function transcribe(stt: Stt, audio: Buffer, mime: string, timeoutMs = 8_000): Promise<{ text: string; provider: 'elevenlabs' | 'groq' }> {
  try {
    return { text: await withTimeout(stt.primary(audio, mime), timeoutMs, 'ElevenLabs STT'), provider: 'elevenlabs' };
  } catch (e) {
    console.warn('[stt] ElevenLabs failed, falling back to Groq:', (e as Error).message);
    return { text: await stt.fallback(audio, mime), provider: 'groq' };
  }
}

export const defaultStt: Stt = { primary: elevenStt, fallback: groqTranscribe };
