import Groq, { toFile } from 'groq-sdk';
import { env } from '../env';

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolDef {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ToolCall { id: string; name: string; args: string }
export interface LlmTurn { content: string | null; toolCalls: ToolCall[] }

/** One chat completion turn. Injected so tests can script it. */
export type Llm = (messages: ChatMessage[], tools?: ToolDef[]) => Promise<LlmTurn>;

let client: Groq | null = null;
const groq = () => (client ??= new Groq({ apiKey: env.groqKey, maxRetries: 0, timeout: 20_000 }));

/** Free-tier Groq limits tokens/minute per model, so on 429 we move to the next model instead of waiting. */
const MODEL_CHAIN = [...new Set([env.groqModel, 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'])];

export const groqLlm: Llm = async (messages, tools) => {
  let lastError: unknown;
  for (const model of MODEL_CHAIN) {
    try {
      return await callModel(model, messages, tools);
    } catch (e) {
      lastError = e;
      const status = (e as { status?: number }).status;
      if (status !== 429 && status !== 503 && status !== 498) throw e;
      console.warn(`[groq] ${model} unavailable (${status}), trying next model`);
    }
  }
  throw lastError;
};

async function callModel(model: string, messages: ChatMessage[], tools?: ToolDef[]): Promise<LlmTurn> {
  const res = await groq().chat.completions.create({
    model,
    messages: messages as never,
    tools: tools as never,
    tool_choice: tools?.length ? 'auto' : undefined,
    temperature: 0.2,
    ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' as const } : {}),
  });
  const m = res.choices[0]?.message;
  return {
    content: m?.content ?? null,
    toolCalls: (m?.tool_calls ?? []).map((t) => ({ id: t.id, name: t.function.name, args: t.function.arguments })),
  };
}

export async function groqTranscribe(audio: Buffer, mime: string, lang?: 'en' | 'hi' | 'mr'): Promise<string> {
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('mpeg') ? 'mp3' : 'webm';
  const res = await groq().audio.transcriptions.create({
    file: await toFile(audio, `speech.${ext}`, { type: mime }),
    model: env.groqSttModel,
    ...(lang ? { language: lang } : {}),
  });
  return res.text.trim();
}
