import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Minus, Plus, Send, Volume2, VolumeX, Banknote, Smartphone, NotebookPen, TriangleAlert, UserRound, X, MessageSquareQuote, Store, CircleCheck } from 'lucide-react';
import { emptyDraft } from '@udhaar/shared';
import { api, speak, ApiError } from '../../lib/api';
import type { CustomerSummary, Draft, Credit } from '../../lib/types';
import { rupees } from '../../lib/format';
import { MicButton } from '../../components/MicButton';
import { Score, bandLabel } from '../../components/bits';
import { useToast } from '../../components/Toast';

const EXAMPLES = ['do kilo chawal aur teen Parle-G', 'ek tel, Ramesh ke udhaar mein', 'Anita ne 300 rupaye diye'];
const total = (d: Draft) => d.lines.reduce((s, l) => s + Math.round(l.qty * l.unitPrice), 0);

interface Saved { kind: 'bill' | 'payment'; amount: number; who?: string; mode: string; warning?: Credit }

export function BillPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [text, setText] = useState('');
  const [reply, setReply] = useState<string | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [thinking, setThinking] = useState<false | 'listening' | 'thinking'>(false);
  const [voiceOn, setVoiceOn] = useState(() => localStorage.getItem('udhaar.voice') !== 'off');
  const [picking, setPicking] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);

  useEffect(() => { localStorage.setItem('udhaar.voice', voiceOn ? 'on' : 'off'); }, [voiceOn]);

  async function ask(message: string) {
    setThinking('thinking');
    setSaved(null);
    try {
      const out = await api.post<{ draft: Draft; reply: string }>('/agent/bill', { message, draft });
      setDraft(out.draft);
      setReply(out.reply);
      if (voiceOn && out.reply) speak(out.reply);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Could not reach the copilot', 'error');
    } finally {
      setThinking(false);
    }
  }

  async function onAudio(blob: Blob) {
    setThinking('listening');
    try {
      const form = new FormData();
      form.append('audio', blob, 'speech.webm');
      const { text: said } = await api.post<{ text: string }>('/voice/transcribe', form);
      if (!said.trim()) { toast('Did not catch that. Try again a little closer.', 'error'); setThinking(false); return; }
      setHeard(said);
      await ask(said);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Voice failed, type the bill instead', 'error');
      setThinking(false);
    }
  }

  const confirm = useMutation({
    mutationFn: async () => {
      if (draft.kind === 'payment') {
        await api.post('/payments/confirm', { customerId: draft.customerId, amount: draft.amount, mode: draft.paymentMode === 'upi' ? 'upi' : 'cash' });
        return { kind: 'payment', amount: draft.amount ?? 0, who: draft.customerName, mode: draft.paymentMode } as Saved;
      }
      const out = await api.post<{ bill: { total: number }; warning?: Credit }>('/bills/confirm', {
        customerId: draft.customerId, paymentMode: draft.paymentMode, lines: draft.lines.map((l) => ({ productId: l.productId, qty: l.qty })),
      });
      return { kind: 'bill', amount: out.bill.total, who: draft.customerName, mode: draft.paymentMode, warning: out.warning } as Saved;
    },
    onSuccess: (s) => {
      setSaved(s);
      setDraft(emptyDraft());
      setReply(null); setHeard(null);
      toast(s.kind === 'payment' ? `Payment of ${rupees(s.amount)} recorded` : `Bill of ${rupees(s.amount)} saved`);
      for (const k of ['home', 'customers', 'customer', 'products', 'notifications']) qc.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save', 'error'),
  });

  const setQty = (productId: string, qty: number) =>
    setDraft((d) => ({ ...d, lines: qty <= 0 ? d.lines.filter((l) => l.productId !== productId) : d.lines.map((l) => (l.productId === productId ? { ...l, qty } : l)) }));

  const isPayment = draft.kind === 'payment';
  const amount = isPayment ? draft.amount ?? 0 : total(draft);
  const risky = draft.paymentMode === 'udhaar' && draft.credit?.band === 'risky';
  const needsCustomer = (draft.paymentMode === 'udhaar' || isPayment) && !draft.customerId;
  const canConfirm = amount > 0 && !needsCustomer && !confirm.isPending && !thinking;

  return (
    <main className="page bill-layout">
      <div className="split">
        <h1 style={{ fontSize: 22 }}>{isPayment ? 'Record a payment' : 'New bill'}</h1>
        <button className="btn ghost small" onClick={() => setVoiceOn((v) => !v)} aria-pressed={voiceOn}>
          {voiceOn ? <Volume2 /> : <VolumeX />}{voiceOn ? 'Spoken replies on' : 'Spoken replies off'}
        </button>
      </div>

      {saved && <SavedCard s={saved} />}

      {/* Customer */}
      {(draft.customerId || draft.paymentMode === 'udhaar' || isPayment || picking) && (
        <CustomerBlock draft={draft} picking={picking || needsCustomer} setPicking={setPicking}
          onPick={(c) => { setDraft((d) => ({ ...d, customerId: c.id, customerName: c.name, credit: c.credit, outstanding: c.outstanding })); setPicking(false); }}
          onClear={() => setDraft((d) => ({ ...d, customerId: undefined, customerName: undefined, credit: undefined, outstanding: undefined }))} />
      )}

      {/* Draft */}
      {isPayment ? (
        <section className="plate good" aria-label="Payment">
          <div className="plate-label">Payment from {draft.customerName}</div>
          <span className="plate-num">{rupees(amount)}</span>
          <div className="plate-sub">Owes {rupees((draft.outstanding ?? 0) - amount)} after this</div>
        </section>
      ) : (
        <section className="receipt" aria-label="Draft bill">
          <div className="receipt-head">
            <strong>{draft.lines.length ? `${draft.lines.length} item${draft.lines.length > 1 ? 's' : ''}` : 'Draft bill'}</strong>
            {draft.lines.length > 0 && <button className="btn ghost small" onClick={() => { setDraft(emptyDraft()); setReply(null); setHeard(null); }}>Clear</button>}
          </div>
          {draft.lines.length === 0 ? (
            <div className="receipt-empty">
              <span className="say">Hold the mic and say the items</span>
              <span className="small">Hindi, English or both. Nothing is saved until you confirm.</span>
            </div>
          ) : draft.lines.map((l) => (
            <div className="receipt-line" key={l.productId}>
              <div><div className="name">{l.name}</div><div className="each">{rupees(l.unitPrice)} per {l.unit ?? 'unit'}</div></div>
              <div className="stepper">
                <button aria-label={`One less ${l.name}`} onClick={() => setQty(l.productId, l.qty - 1)}><Minus size={16} /></button>
                <span>{l.qty}</span>
                <button aria-label={`One more ${l.name}`} onClick={() => setQty(l.productId, l.qty + 1)}><Plus size={16} /></button>
              </div>
              <div className="amount" style={{ minWidth: 72, textAlign: 'right' }}>{rupees(Math.round(l.qty * l.unitPrice))}</div>
            </div>
          ))}
        </section>
      )}

      {/* Payment mode */}
      {(draft.lines.length > 0 || isPayment) && (
        <div className="segmented" role="group" aria-label="Payment mode">
          <button aria-pressed={draft.paymentMode === 'cash'} onClick={() => setDraft((d) => ({ ...d, paymentMode: 'cash' }))}><Banknote />Cash</button>
          <button aria-pressed={draft.paymentMode === 'upi'} onClick={() => setDraft((d) => ({ ...d, paymentMode: 'upi' }))}><Smartphone />UPI</button>
          {!isPayment && <button className="udhaar" aria-pressed={draft.paymentMode === 'udhaar'} onClick={() => setDraft((d) => ({ ...d, paymentMode: 'udhaar' }))}><NotebookPen />Udhaar</button>}
        </div>
      )}

      {risky && draft.credit && (
        <div className="notice risky" role="alert">
          <TriangleAlert size={22} />
          <div><strong>{draft.customerName} is risky, score {draft.credit.score}</strong>{draft.credit.reasons[0]}. Already owes {rupees(draft.outstanding ?? 0)}.</div>
        </div>
      )}

      {(draft.lines.length > 0 || isPayment) && (
        <button className={`btn block ${risky ? 'danger' : 'primary'} ${confirm.isPending ? 'loading' : ''}`} disabled={!canConfirm} onClick={() => confirm.mutate()} style={{ minHeight: 56, fontSize: 18 }}>
          <CircleCheck />
          {needsCustomer ? 'Choose a customer first'
            : isPayment ? `Record payment ${rupees(amount)}`
            : risky ? `Give udhaar anyway, ${rupees(amount)}`
            : `Confirm ${draft.paymentMode === 'udhaar' ? 'udhaar' : 'bill'}, ${rupees(amount)}`}
        </button>
      )}

      {!draft.lines.length && !isPayment && !thinking && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="small muted">Try saying</span>
          <div className="chip-row" style={{ flexWrap: 'wrap' }}>
            {EXAMPLES.map((e) => <button key={e} className="chip" onClick={() => { setHeard(null); ask(e); }}><MessageSquareQuote size={15} />{e}</button>)}
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="composer">
        {(reply || heard || thinking) && (
          <div className="reply" aria-live="polite">
            <span className="who"><Store size={15} /></span>
            <div>
              {heard && <div className="heard">You said: “{heard}”</div>}
              <div>{thinking === 'listening' ? 'Listening to the recording…' : thinking === 'thinking' ? 'Making the bill…' : reply}</div>
            </div>
          </div>
        )}
        <form className="composer-row" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { setHeard(null); ask(text.trim()); setText(''); } }}>
          <input className="input" aria-label="Type the bill" placeholder="Type: 2 kilo chawal, ek Parle-G" value={text} onChange={(e) => setText(e.target.value)} disabled={!!thinking} />
          {text.trim()
            ? <button className="mic" aria-label="Send" disabled={!!thinking}><Send size={22} /></button>
            : <MicButton busy={!!thinking} onAudio={onAudio} onError={(m) => toast(m, 'error')} />}
        </form>
      </div>
    </main>
  );
}

function SavedCard({ s }: { s: Saved }) {
  return (
    <div className={`notice ${s.warning ? 'risky' : 'good'}`}>
      <CircleCheck size={22} />
      <div>
        <strong>{s.kind === 'payment' ? `${rupees(s.amount)} received from ${s.who}` : `${rupees(s.amount)} saved${s.mode === 'udhaar' ? ` to ${s.who}'s udhaar` : ` as ${s.mode}`}`}</strong>
        {s.warning ? `${s.who}'s score is now ${s.warning.score}. You got a Telegram alert.` : s.kind === 'payment' ? 'The customer gets a receipt on Telegram if linked.' : 'Stock updated.'}
      </div>
    </div>
  );
}

function CustomerBlock({ draft, picking, setPicking, onPick, onClear }: {
  draft: Draft; picking: boolean; setPicking: (v: boolean) => void; onPick: (c: CustomerSummary) => void; onClear: () => void;
}) {
  const [q, setQ] = useState('');
  const { data: customers } = useQuery({ queryKey: ['customers'], queryFn: () => api.get<CustomerSummary[]>('/customers'), enabled: picking });
  const matches = useMemo(() => (customers ?? []).filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 6), [customers, q]);

  if (draft.customerId && !picking) {
    return (
      <div className="panel">
        <div className="row">
          <span className="lead-icon quiet"><UserRound size={20} /></span>
          <span className="main">
            <Link to={`/m/udhaar/${draft.customerId}`} className="title" style={{ color: 'inherit' }}>{draft.customerName}</Link>
            {draft.credit && <span className={`meta ${draft.credit.band === 'good' ? '' : draft.credit.band}`}>{bandLabel(draft.credit.band)}, owes {rupees(draft.outstanding ?? 0)}</span>}
          </span>
          {draft.credit && <Score score={draft.credit.score} band={draft.credit.band} />}
          <button className="icon-btn" aria-label="Remove customer" onClick={onClear}><X size={20} /></button>
        </div>
      </div>
    );
  }
  return (
    <div className="sheet-card">
      <div className="split"><h3>Whose udhaar is this?</h3>{draft.customerId && <button className="btn ghost small" onClick={() => setPicking(false)}>Cancel</button>}</div>
      <input className="input" placeholder="Search customer name" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <ul className="rows">
        {matches.map((c) => (
          <li key={c.id}>
            <button className="row" onClick={() => onPick(c)} style={{ padding: '10px 4px' }}>
              <span className="main"><span className="title">{c.name}</span><span className="meta">Owes {rupees(c.outstanding)}</span></span>
              <Score score={c.credit.score} band={c.credit.band} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
