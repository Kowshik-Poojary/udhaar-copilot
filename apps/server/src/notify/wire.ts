import { rupees } from '@udhaar/shared';
import type { Deps } from '../deps';
import type { CustomerRow, PoolRow, PoolShareRow, SupplierProductRow } from '../db/types';
import { notify } from './index';
import { runLowStockCheck } from './jobs';
import { getCustomerCredit } from '../services/customers';

const safe = (label: string, fn: () => Promise<unknown>) => { fn().catch((e) => console.error(`[wire] ${label}`, e)); };

const STATUS_TEXT: Record<string, string> = {
  accepted: '✅ Supplier ne order accept kar liya',
  dispatched: '🚚 Order nikal chuka hai',
  delivered: '📦 Order deliver ho gaya — stock app mein add ho gaya',
  cancelled: '❌ Order cancel ho gaya',
};

/** Turn domain events into notifications. */
export function wireNotifications(deps: Deps) {
  const { db, events } = deps;
  const poolInfo = (poolId: string) => {
    const pool = db.get<PoolRow>('SELECT * FROM pools WHERE id = ?', poolId)!;
    const sp = db.get<SupplierProductRow>('SELECT * FROM supplierProducts WHERE id = ?', pool.supplierProductId)!;
    const shares = db.all<PoolShareRow>('SELECT * FROM poolShares WHERE poolId = ?', poolId);
    return { pool, sp, shares };
  };

  events.on('stock.changed', (merchantId, productIds) => safe('lowstock', () => runLowStockCheck(deps, merchantId, productIds)));

  events.on('udhaar.risky', (merchantId, customerId, total) => safe('risky', async () => {
    const c = db.get<CustomerRow>('SELECT * FROM customers WHERE id = ?', customerId)!;
    const cr = getCustomerCredit(db, customerId, deps.now())!;
    await notify(deps, { audience: 'merchant', merchantId, kind: 'risky_udhaar',
      text: `⚠️ ${c.name} ko ${rupees(total)} udhaar diya — credit score ${cr.score} (risky).\n${cr.reasons[0]}\nKul baaki: ${rupees(cr.outstanding)}` });
  }));

  events.on('payment.received', (merchantId, customerId, amount) => safe('payment', async () => {
    const cr = getCustomerCredit(db, customerId, deps.now())!;
    const shop = db.get<{ name: string }>('SELECT name FROM merchants WHERE id = ?', merchantId)!.name;
    await notify(deps, { audience: 'customer', merchantId, customerId, kind: 'payment_receipt',
      text: `🧾 ${shop}: ${rupees(amount)} mil gaye, dhanyavaad!\nAb baaki: ${rupees(cr.outstanding)}` });
  }));

  events.on('pool.joined', (poolId, joinerId) => safe('pool.joined', async () => {
    const { sp, shares } = poolInfo(poolId);
    const joiner = db.get<{ name: string }>('SELECT name FROM merchants WHERE id = ?', joinerId)!.name;
    const total = shares.reduce((s, x) => s + x.qty, 0);
    for (const s of shares.filter((x) => x.merchantId !== joinerId)) {
      await notify(deps, { audience: 'merchant', merchantId: s.merchantId, kind: 'pool_joined',
        text: `🤝 ${joiner} ${sp.name} pool mein jud gaye. Ab total ${total} ${sp.unit}.` });
    }
  }));

  events.on('pool.closed', (poolId) => safe('pool.closed', async () => {
    const { pool, sp, shares } = poolInfo(poolId);
    for (const s of shares) {
      await notify(deps, { audience: 'merchant', merchantId: s.merchantId, kind: 'pool_closed',
        text: `🔒 ${sp.name} pool band — ${pool.totalQty} ${sp.unit} @ ${pool.discountPct}% off.\nAapka hissa: ${s.qty} ${sp.unit} = ${rupees(s.total ?? 0)} (delivery ${rupees(s.delivery ?? 0)}).\nBachat: ${rupees(s.savedVsAlone ?? 0)} 🎉` });
    }
  }));

  events.on('pool.status', (poolId, status) => safe('pool.status', async () => {
    const { sp, shares } = poolInfo(poolId);
    for (const s of shares) {
      await notify(deps, { audience: 'merchant', merchantId: s.merchantId, kind: 'pool_status',
        text: `${STATUS_TEXT[status] ?? status}: ${sp.name} (${s.qty} ${sp.unit}).` });
    }
  }));
}
