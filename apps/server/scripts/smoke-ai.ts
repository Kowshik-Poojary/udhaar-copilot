/** Manual smoke test against real Groq + ElevenLabs. Run: npm run smoke:ai -w apps/server */
import { emptyDraft } from '@udhaar/shared';
import { Db } from '../src/db/client';
import { seed } from '../src/seed';
import { makeDeps } from '../src/deps';
import { runAgent } from '../src/agent/billingAgent';
import { transcribe } from '../src/integrations/voice';

const db = new Db(':memory:');
seed(db, new Date());
const deps = makeDeps(db);
const ctx = { deps, merchantId: 'm_sharma' };

for (const msg of ['do kilo chawal aur teen parle g', 'दो किलो चावल, एक तेल और Ramesh के उधार में डाल दो', 'Anita ne 300 rupaye diye']) {
  const t0 = Date.now();
  const out = await runAgent(ctx, emptyDraft(), msg);
  console.log(`\n> ${msg}  (${Date.now() - t0} ms)\n  reply: ${out.reply}\n  draft:`, JSON.stringify({ ...out.draft, credit: out.draft.credit?.band }));
}

const audio = await deps.ai.tts('Ek kilo cheeni aur do Maggi');
console.log('\nTTS bytes', audio.length);
console.log('STT', await transcribe(deps.ai.stt, audio, 'audio/mpeg'));
