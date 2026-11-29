import type { Db } from './db/client';
import { events, type Events } from './events';
import { groqLlm, type Llm } from './integrations/groq';
import { defaultStt, elevenTts, type Stt, type TtsFn } from './integrations/voice';
import type { Bot } from './integrations/telegram';

export interface Ai { llm: Llm; stt: Stt; tts: TtsFn }

/** Everything a route or job needs, injectable for tests. Later tasks extend this. */
export interface Deps {
  db: Db;
  now: () => Date;
  events: Events;
  ai: Ai;
  bots: { merchant: Bot | null; customer: Bot | null };
}

export function makeDeps(db: Db, overrides: Partial<Deps> = {}): Deps {
  return { db, now: () => new Date(), events: events(), ai: { llm: groqLlm, stt: defaultStt, tts: elevenTts }, bots: { merchant: null, customer: null }, ...overrides };
}
