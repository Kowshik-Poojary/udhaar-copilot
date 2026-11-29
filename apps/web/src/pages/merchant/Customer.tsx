import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Copy, ExternalLink, Send, CircleCheck } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import type { CustomerDetail } from '../../lib/types';
import { rupees, shortDate, dueLabel } from '../../lib/format';
import { Qr, SectionHead, Skeleton, bandLabel } from '../../components/bits';
import { useToast } from '../../components/Toast';

export function CustomerPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { data: c, isLoading } = useQuery({ queryKey: ['customer', id], queryFn: () => api.get<CustomerDetail>(`/customers/${id}`), refetchInterval: (q) => (q.state.data?.telegramLinked ? false : 5000) });
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<'cash' | 'upi'>('upi');
  const [limit, setLimit] = useState<string | null>(null);

  const refresh = () => { for (const k of ['customer', 'customers', 'home', 'notifications']) qc.invalidateQueries({ queryKey: [k] }); };
  const pay = useMutation({
    mutationFn: () => api.post('/payments/confirm', { customerId: id, amount: Math.round(Number(amount) * 100), mode }),
    onSuccess: () => { toast(`${rupees(Math.round(Number(amount) * 100))} recorded`); setAmount(''); refresh(); },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not record payment', 'error'),
  });
  const saveLimit = useMutation({
    mutationFn: () => api.patch(`/customers/${id}`, { creditLimit: Math.round(Number(limit) * 100) }),
    onSuccess: () => { toast('Credit limit updated'); setLimit(null); refresh(); },
  });
  const remind = useMutation({
    mutationFn: () => api.post<{ count: number }>('/notifications/run/dues', { customerId: id }),
    onSuccess: (r) => toast(r.count ? 'Reminder sent on Telegram' : 'Nothing due in the next 3 days, or already reminded today'),
  });

  if (isLoading || !c) return <main className="page"><Skeleton h={160} /><Skeleton h={90} n={3} /></main>;

  const util = c.creditLimit ? Math.min(1, c.outstanding / c.creditLimit) : 0;
  const amountPaise = Math.round(Number(amount) * 100);
  const payInvalid = !(amountPaise > 0) || amountPaise > c.outstanding;

  return (
    <main className="page">
      <Link to="/m/udhaar" className="back"><ChevronLeft size={18} />All customers</Link>

      <section className={`plate ${c.credit.band}`} aria-label="Credit score">
        <div className="plate-row">
          <div>
            <div className="plate-label">{c.name}, credit score</div>
            <span className="plate-num">{c.credit.score}</span>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="plate-label">{bandLabel(c.credit.band)}</div>
            <div style={{ font: '600 30px/1 var(--font-plate)', paddingTop: 6 }}>{rupees(c.outstanding)}</div>
            <div className="plate-sub">owed</div>
          </div>
        </div>
        <ul style={{ margin: '10px 0 0', paddingLeft: 18, color: 'var(--plate-label)', fontSize: 15 }}>
          {c.credit.reasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      </section>

      <section className="sheet-card" aria-labelledby="limit">
        <div className="split">
          <h3 id="limit">Credit limit {rupees(c.creditLimit)}</h3>
          {limit === null ? <button className="btn ghost small" onClick={() => setLimit(String(c.creditLimit / 100))}>Change</button> : null}
        </div>
        <div className={`meter ${util > 0.8 ? 'risky' : util > 0.5 ? 'watch' : ''}`} role="meter" aria-valuenow={Math.round(util * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Credit used">
          <span style={{ width: `${util * 100}%` }} />
        </div>
        <span className="small muted">{Math.round((c.creditLimit ? c.outstanding / c.creditLimit : 0) * 100)}% used{c.phone ? `, phone ${c.phone}` : ''}</span>
        {limit !== null && (
          <form className="composer-row" onSubmit={(e) => { e.preventDefault(); saveLimit.mutate(); }}>
            <input className="input" inputMode="numeric" aria-label="New credit limit in rupees" value={limit} onChange={(e) => setLimit(e.target.value)} />
            <button className="btn primary small" disabled={!(Number(limit) > 0)}>Save</button>
            <button type="button" className="btn ghost small" onClick={() => setLimit(null)}>Cancel</button>
          </form>
        )}
      </section>

      {c.outstanding > 0 && (
        <form className="sheet-card" onSubmit={(e) => { e.preventDefault(); pay.mutate(); }} aria-labelledby="pay">
          <h3 id="pay">Record a payment</h3>
          <div className="composer-row">
            <input className="input" inputMode="decimal" placeholder="Amount in ₹" aria-label="Amount in rupees" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <div className="segmented" role="group" aria-label="Paid by" style={{ flex: 'none' }}>
              <button type="button" aria-pressed={mode === 'upi'} onClick={() => setMode('upi')}>UPI</button>
              <button type="button" aria-pressed={mode === 'cash'} onClick={() => setMode('cash')}>Cash</button>
            </div>
          </div>
          {amount && amountPaise > c.outstanding && <p className="error-text">{c.name} only owes {rupees(c.outstanding)}.</p>}
          <div className="split">
            <button type="button" className="btn ghost small" onClick={() => setAmount(String(c.outstanding / 100))}>Full amount {rupees(c.outstanding)}</button>
            <button className="btn primary" disabled={payInvalid || pay.isPending}><CircleCheck />Record</button>
          </div>
        </form>
      )}

      <section className="sheet-card" aria-labelledby="tg">
        <h3 id="tg">{c.telegramLinked ? 'Telegram reminders are on' : 'Connect on Telegram'}</h3>
        {c.telegramLinked ? (
          <div className="split">
            <span className="status good"><CircleCheck size={14} />Linked</span>
            <button className={`btn secondary small ${remind.isPending ? 'loading' : ''}`} onClick={() => remind.mutate()}><Send />Send dues reminder now</button>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <Qr value={c.telegramLink} label={`Telegram link for ${c.name}`} />
            <div className="stack" style={{ flex: 1, minWidth: 160 }}>
              <p className="small">Ask {c.name.split(' ')[0]} to scan this, or send the link. They get due-date reminders with a UPI QR and can check their balance any time.</p>
              <button className="btn secondary small" onClick={() => { navigator.clipboard.writeText(c.telegramLink); toast('Link copied'); }}><Copy />Copy link</button>
              <a className="btn ghost small" href={c.telegramLink} target="_blank" rel="noreferrer"><ExternalLink />Open in Telegram</a>
            </div>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="ledger">
        <SectionHead title="Udhaar ledger" aside={`${c.entries.length} entries`} />
        <div className="panel">
          <ul className="rows">
            {c.entries.map((e) => {
              const d = dueLabel(e);
              return (
                <li key={e.id}>
                  <div className="row">
                    <span className="main">
                      <span className="title">{rupees(e.amount)}</span>
                      <span className="meta">Taken {shortDate(e.takenAt)}{e.remaining && e.remaining < e.amount ? `, ${rupees(e.remaining)} left` : ''}</span>
                    </span>
                    <span className={`status ${d.tone}`}>{d.text}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {c.payments.length > 0 && (
        <section className="section" aria-labelledby="pays">
          <SectionHead title="Payments received" />
          <div className="panel">
            <ul className="rows">
              {c.payments.slice(0, 12).map((p) => (
                <li key={p.id}><div className="row"><span className="main"><span className="title">{rupees(p.amount)}</span><span className="meta">{shortDate(p.createdAt)} by {p.mode.toUpperCase()}</span></span></div></li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </main>
  );
}
