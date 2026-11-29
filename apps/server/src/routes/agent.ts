import { Router } from 'express';
import multer from 'multer';
import { agentRequestSchema, emptyDraft } from '@udhaar/shared';
import type { Deps } from '../deps';
import { h, parse, bad } from '../http';
import { actorId } from '../auth';
import { runAgent } from '../agent/billingAgent';
import { transcribe } from '../integrations/voice';

export function agentRoutes(deps: Deps) {
  const r = Router();
  r.post('/bill', h(async (req) => {
    const { message, draft } = parse(agentRequestSchema, req.body);
    return runAgent({ deps, merchantId: actorId(req) }, draft ?? emptyDraft(), message);
  }));
  return r;
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

export function voiceRoutes(deps: Deps) {
  const r = Router();
  r.post('/transcribe', upload.single('audio'), h(async (req) => {
    if (!req.file) throw bad('Send audio as multipart field "audio"');
    return transcribe(deps.ai.stt, req.file.buffer, req.file.mimetype || 'audio/webm');
  }));
  r.post('/speak', h(async (req, res) => {
    const text = String(req.body?.text ?? '').trim();
    if (!text) throw bad('Nothing to say');
    try {
      const mp3 = await deps.ai.tts(text);
      res.type('audio/mpeg').send(mp3);
    } catch (e) {
      console.warn('[tts] failed:', (e as Error).message);
      res.status(204).end();
    }
  }));
  return r;
}
