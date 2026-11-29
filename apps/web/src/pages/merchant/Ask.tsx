import { useEffect, useRef, useState } from 'react';
import { Send, Volume2, Square, Keyboard, Mic, Trash2, LoaderCircle } from 'lucide-react';
import { api, ApiError, speechUrl, transcribeIn, type Lang } from '../../lib/api';
import { MicButton } from '../../components/MicButton';
import { useToast } from '../../components/Toast';

type InputMode = 'type' | 'speak';
type ReplyMode = 'text' | 'voice' | 'both';
interface Prefs { lang: Lang; input: InputMode; reply: ReplyMode }
interface Msg { id: string; role: 'user' | 'assistant'; text: string; outOfScope?: boolean; audio?: string | null; showText?: boolean }

const LANGS: { id: Lang; label: string; htmlLang: string }[] = [
  { id: 'en', label: 'English', htmlLang: 'en' },
  { id: 'hi', label: 'हिंदी', htmlLang: 'hi' },
  { id: 'mr', label: 'मराठी', htmlLang: 'mr' },
];

const SUGGEST: Record<Lang, string[]> = {
  en: ['How were sales this week vs last week?', 'Who owes me the most?', 'Which items are running low?', 'What sold best this month?', 'Analyse my udhaar and tell me what to do'],
  hi: ['इस हफ़्ते की बिक्री पिछले हफ़्ते से कैसी रही?', 'सबसे ज़्यादा उधार किसका बाकी है?', 'कौन सा माल कम हो रहा है?', 'इस महीने सबसे ज़्यादा क्या बिका?', 'मेरे उधार का विश्लेषण करो और सलाह दो'],
  mr: ['या आठवड्याची विक्री मागच्या आठवड्यापेक्षा कशी होती?', 'सर्वात जास्त उधारी कोणाची आहे?', 'कोणता माल कमी झाला आहे?', 'या महिन्यात सर्वात जास्त काय विकले?', 'माझ्या उधारीचे विश्लेषण करा आणि सल्ला द्या'],
};

const PLACEHOLDER: Record<Lang, string> = { en: 'Ask about your sales, udhaar, stock…', hi: 'बिक्री, उधार, स्टॉक के बारे में पूछिए…', mr: 'विक्री, उधारी, स्टॉकबद्दल विचारा…' };

const load = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return fallback; } };

export function AskPage() {
  const toast = useToast();
  const [prefs, setPrefs] = useState<Prefs>(() => load('ask.prefs', { lang: 'en', input: 'type', reply: 'both' }));
  const [msgs, setMsgs] = useState<Msg[]>(() => load<Msg[]>('ask.history', []).map((m) => ({ ...m, audio: null, showText: true })));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => { localStorage.setItem('ask.prefs', JSON.stringify(prefs)); }, [prefs]);
  useEffect(() => {
    localStorage.setItem('ask.history', JSON.stringify(msgs.slice(-30).map(({ audio: _a, ...m }) => m)));
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs]);
  useEffect(() => () => { audioEl.current?.pause(); }, []);

  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setPrefs((p) => ({ ...p, [k]: v }));
  const htmlLang = LANGS.find((l) => l.id === prefs.lang)!.htmlLang;

  function play(m: Msg) {
    audioEl.current?.pause();
    if (playing === m.id || !m.audio) { setPlaying(null); return; }
    const a = new Audio(m.audio);
    audioEl.current = a;
    a.onended = () => setPlaying(null);
    a.play().then(() => setPlaying(m.id)).catch(() => setPlaying(null));
  }

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const history = msgs.slice(-10).map((m) => ({ role: m.role, content: m.text }));
    setMsgs((xs) => [...xs, { id: crypto.randomUUID(), role: 'user', text: q }]);
    setText('');
    setBusy(true);
    try {
      const r = await api.post<{ reply: string; outOfScope: boolean }>('/assistant', { message: q, lang: prefs.lang, history });
      const id = crypto.randomUUID();
      const wantsVoice = prefs.reply !== 'text';
      // Show the answer at once; the voice (slower, esp. Marathi) is attached when ready. undefined = still preparing.
      setMsgs((xs) => [...xs, { id, role: 'assistant', text: r.reply, outOfScope: r.outOfScope, audio: wantsVoice ? undefined : null }]);
      setBusy(false);
      if (wantsVoice) {
        const audio = await speechUrl(r.reply, prefs.lang);
        setMsgs((xs) => xs.map((x) => (x.id === id ? { ...x, audio, showText: x.showText || !audio } : x)));
        if (audio) play({ id, role: 'assistant', text: r.reply, audio });
        else toast('Voice is unavailable right now, showing the text', 'error');
      }
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not reach the assistant', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function onAudio(blob: Blob) {
    setBusy(true);
    try {
      const said = await transcribeIn(blob, prefs.lang);
      setBusy(false);
      if (!said.trim()) { toast('Did not catch that. Try again a little closer.', 'error'); return; }
      await ask(said);
    } catch (e) {
      setBusy(false);
      toast(e instanceof ApiError ? e.message : 'Voice failed. Switch to typing.', 'error');
    }
  }

  const voiceOnly = prefs.reply === 'voice';

  return (
    <main className="page ask-layout" lang={htmlLang}>
      <div className="split">
        <h1 style={{ fontSize: 22 }}>Ask your shop</h1>
        {msgs.length > 0 && <button className="btn ghost small" onClick={() => { audioEl.current?.pause(); setMsgs([]); }}><Trash2 />Clear chat</button>}
      </div>

      <section className="ask-prefs" aria-label="How to talk to the assistant">
        <div className="pref"><span className="pref-label" id="pl-lang">Language</span>
          <div className="segmented" role="group" aria-labelledby="pl-lang">
            {LANGS.map((l) => <button key={l.id} lang={l.htmlLang} aria-pressed={prefs.lang === l.id} onClick={() => set('lang', l.id)}>{l.label}</button>)}
          </div>
        </div>
        <div className="pref"><span className="pref-label" id="pl-in">I will</span>
          <div className="segmented" role="group" aria-labelledby="pl-in">
            <button aria-pressed={prefs.input === 'type'} onClick={() => set('input', 'type')}><Keyboard />Type</button>
            <button aria-pressed={prefs.input === 'speak'} onClick={() => set('input', 'speak')}><Mic />Speak</button>
          </div>
        </div>
        <div className="pref"><span className="pref-label" id="pl-out">Reply in</span>
          <div className="segmented" role="group" aria-labelledby="pl-out">
            <button aria-pressed={prefs.reply === 'text'} onClick={() => set('reply', 'text')}>Text</button>
            <button aria-pressed={prefs.reply === 'voice'} onClick={() => set('reply', 'voice')}>Voice</button>
            <button aria-pressed={prefs.reply === 'both'} onClick={() => set('reply', 'both')}>Both</button>
          </div>
        </div>
      </section>

      <section className="chat" aria-live="polite" aria-label="Conversation">
        {msgs.length === 0 && (
          <div className="stack" style={{ gap: 10 }}>
            <p className="muted small">Answers come from your own bills, udhaar, stock and pools. Try one of these:</p>
            <div className="suggestions">
              {SUGGEST[prefs.lang].map((s) => <button key={s} className="chip" onClick={() => ask(s)} disabled={busy}>{s}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m) => m.role === 'user' ? (
          <div key={m.id} className="bubble me">{m.text}</div>
        ) : (
          <div key={m.id} className={`bubble bot ${m.outOfScope ? 'refused' : ''}`}>
            {(!voiceOnly || m.showText || m.audio === null) && <p>{m.text}</p>}
            {m.audio === undefined && <span className="small muted preparing"><LoaderCircle className="spin" size={14} />Preparing voice reply…</span>}
            {m.audio && (
              <div className="bubble-actions">
                <button className="btn secondary small" onClick={() => play(m)} aria-label={playing === m.id ? 'Stop the voice reply' : 'Play the voice reply'}>
                  {playing === m.id ? <><Square />Stop</> : <><Volume2 />{voiceOnly ? 'Play reply' : 'Listen'}</>}
                </button>
                {voiceOnly && <button className="btn ghost small" onClick={() => setMsgs((xs) => xs.map((x) => (x.id === m.id ? { ...x, showText: !x.showText } : x)))}>{m.showText ? 'Hide text' : 'Show text'}</button>}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="bubble bot thinking" aria-label="Thinking"><LoaderCircle className="spin" size={18} />Checking your shop's data…</div>}
        <div ref={end} />
      </section>

      <div className="composer">
        {prefs.input === 'speak' ? (
          <div className="composer-row" style={{ justifyContent: 'center', gap: 14 }}>
            <MicButton busy={busy} onAudio={onAudio} onError={(msg) => toast(msg, 'error')} />
            <span className="small muted">Hold to ask in {LANGS.find((l) => l.id === prefs.lang)!.label}, or tap once to start and again to stop</span>
          </div>
        ) : (
          <form className="composer-row" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
            <input className="input" lang={htmlLang} placeholder={PLACEHOLDER[prefs.lang]} aria-label="Your question" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} />
            <button className="btn primary" aria-label="Ask" disabled={!text.trim() || busy}><Send /></button>
          </form>
        )}
      </div>
    </main>
  );
}
