export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'include',
    headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.details);
  return data as T;
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  patch: <T>(p: string, b: unknown) => request<T>('PATCH', p, b),
  del: <T>(p: string) => request<T>('DELETE', p),
};

/** Fetch TTS audio; resolves null when the server had nothing to say (204) or failed. */
export async function speak(text: string): Promise<HTMLAudioElement | null> {
  try {
    const res = await fetch('/api/voice/speak', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
    });
    if (res.status !== 200) return null;
    const url = URL.createObjectURL(await res.blob());
    const audio = new Audio(url);
    audio.addEventListener('ended', () => URL.revokeObjectURL(url));
    await audio.play().catch(() => {});
    return audio;
  } catch {
    return null;
  }
}

export type Lang = 'en' | 'hi' | 'mr';

/** Long-form speech in a language; resolves an object URL for an <audio>, or null if TTS was unavailable. */
export async function speechUrl(text: string, lang: Lang): Promise<string | null> {
  try {
    const res = await fetch('/api/voice/speak', {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang, long: true }),
    });
    if (res.status !== 200) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

export async function transcribeIn(blob: Blob, lang: Lang): Promise<string> {
  const form = new FormData();
  form.append('lang', lang);
  form.append('audio', blob, 'speech.webm');
  return (await request<{ text: string }>('POST', '/voice/transcribe', form)).text;
}
