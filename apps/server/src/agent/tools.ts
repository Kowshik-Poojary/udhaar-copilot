import { rupees, type Draft } from '@udhaar/shared';
import type { Deps } from '../deps';
import type { CustomerRow, ProductRow } from '../db/types';
import { getCustomerCredit } from '../services/customers';
import type { ToolDef } from '../integrations/groq';

export interface ToolCtx { deps: Deps; merchantId: string }
export interface ToolOutcome { draft: Draft; result: unknown }

const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required });
const fn = (name: string, description: string, parameters: Record<string, unknown>): ToolDef =>
  ({ type: 'function', function: { name, description, parameters } });

export const TOOL_DEFS: ToolDef[] = [
  fn('add_items', 'FASTEST way to bill: give every spoken item at once as {query, qty}; each is matched to the best stock product and added. Returns what was added and what could not be matched.',
    obj({ items: { type: 'array', items: obj({ query: { type: 'string', description: 'Item name as spoken, any language' }, qty: { type: 'number' } }, ['query', 'qty']) } }, ['items'])),
  fn('search_products', 'Search this shop\'s stock by name or alias. Works with English, Hinglish or Hindi words (e.g. "chawal", "चावल", "rice"). Returns productId, name, unit, price and stock.',
    obj({ query: { type: 'string' } }, ['query'])),
  fn('add_line', 'Add a product to the draft bill (adds to existing quantity if already present).',
    obj({ productId: { type: 'string' }, qty: { type: 'number', description: 'Quantity in the product unit' } }, ['productId', 'qty'])),
  fn('set_quantity', 'Set the quantity of a product already in the draft bill.',
    obj({ productId: { type: 'string' }, qty: { type: 'number' } }, ['productId', 'qty'])),
  fn('remove_line', 'Remove a product from the draft bill.', obj({ productId: { type: 'string' } }, ['productId'])),
  fn('find_customer', 'Find this shop\'s customers by name or phone. Returns customerId, name, credit score and outstanding udhaar.',
    obj({ query: { type: 'string' } }, ['query'])),
  fn('set_customer', 'Attach a customer to the draft (needed for udhaar). Returns their credit score.',
    obj({ customerId: { type: 'string' } }, ['customerId'])),
  fn('set_payment_mode', 'How the bill is paid: cash, upi, or udhaar (pay later, needs a customer). For a payment draft: cash or upi.',
    obj({ mode: { type: 'string', enum: ['cash', 'upi', 'udhaar'] } }, ['mode'])),
  fn('get_customer_credit', 'Get a customer\'s credit score, band and reasons.', obj({ customerId: { type: 'string' } }, ['customerId'])),
  fn('check_stock', 'Check how much of a product is in stock.', obj({ productId: { type: 'string' } }, ['productId'])),
  fn('start_payment', 'Switch the draft to recording a repayment of udhaar by a customer (e.g. "Ramesh ne 500 diye").',
    obj({ customerId: { type: 'string' }, amountRupees: { type: 'number' } }, ['customerId', 'amountRupees'])),
  fn('clear_draft', 'Start over with an empty draft bill.', obj({}, [])),
];

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

export function searchProducts(products: ProductRow[], query: string) {
  const q = norm(query);
  if (!q) return [];
  const words = q.split(' ').filter((w) => w.length > 1);
  const scored = products.map((p) => {
    const terms = [p.name, ...(JSON.parse(p.aliases) as string[])].map(norm);
    let score = 0;
    for (const t of terms) {
      if (t === q) score = Math.max(score, 3);
      else if (t.includes(q) || q.includes(t)) score = Math.max(score, 2);
      else if (words.some((w) => t.split(' ').some((tw) => tw.startsWith(w) || w.startsWith(tw)))) score = Math.max(score, 1);
    }
    return { p, score };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 5).map((s) => s.p);
}

const productView = (p: ProductRow) => ({ productId: p.id, name: p.name, unit: p.unit, price: rupees(p.price), stock: p.stockQty });

export function applyTool(ctx: ToolCtx, draft: Draft, name: string, rawArgs: unknown): ToolOutcome {
  const { db, now } = ctx.deps;
  const args = (rawArgs ?? {}) as Record<string, unknown>;
  const fail = (error: string): ToolOutcome => ({ draft, result: { error } });
  const product = (id: unknown) =>
    db.get<ProductRow>('SELECT * FROM products WHERE id = ? AND merchantId = ?', String(id), ctx.merchantId);
  const customer = (id: unknown) =>
    db.get<CustomerRow>('SELECT * FROM customers WHERE id = ? AND merchantId = ?', String(id), ctx.merchantId);
  const creditOf = (c: CustomerRow) => {
    const cr = getCustomerCredit(db, c.id, now())!;
    return { credit: { score: cr.score, band: cr.band, reasons: cr.reasons }, outstanding: cr.outstanding };
  };

  switch (name) {
    case 'add_items': {
      const items = Array.isArray(args.items) ? (args.items as { query?: unknown; qty?: unknown }[]) : [];
      if (!items.length) return fail('Give at least one item');
      const all = db.all<ProductRow>('SELECT * FROM products WHERE merchantId = ?', ctx.merchantId);
      let next = draft;
      const added: unknown[] = [];
      const problems: unknown[] = [];
      for (const it of items) {
        const hit = searchProducts(all, String(it.query ?? ''))[0];
        if (!hit) { problems.push({ query: it.query, error: 'not found in stock' }); continue; }
        const out = applyTool(ctx, next, 'add_line', { productId: hit.id, qty: it.qty ?? 1 });
        const res = out.result as { error?: string; line?: unknown };
        if (res.error) problems.push({ query: it.query, error: res.error });
        else { next = out.draft; added.push(res.line); }
      }
      return { draft: next, result: { added, problems, billTotal: rupees(total(next)) } };
    }
    case 'search_products': {
      const all = db.all<ProductRow>('SELECT * FROM products WHERE merchantId = ?', ctx.merchantId);
      const hits = searchProducts(all, String(args.query ?? ''));
      return { draft, result: hits.length ? hits.map(productView) : { error: `No product matching "${args.query}" in stock — try another word` } };
    }
    case 'add_line':
    case 'set_quantity': {
      const qty = Number(args.qty);
      if (!(qty > 0)) return fail('Quantity must be more than zero');
      const p = product(args.productId);
      if (!p) return fail(`Product ${args.productId} not found in this shop`);
      const existing = draft.lines.find((l) => l.productId === p.id);
      const nextQty = name === 'add_line' ? (existing?.qty ?? 0) + qty : qty;
      if (nextQty > p.stockQty) return fail(`Only ${p.stockQty} ${p.unit} of ${p.name} in stock`);
      const line = { productId: p.id, name: p.name, unit: p.unit, qty: nextQty, unitPrice: p.price };
      const lines = existing ? draft.lines.map((l) => (l.productId === p.id ? line : l)) : [...draft.lines, line];
      const next = { ...draft, kind: 'bill' as const, lines };
      return { draft: next, result: { ok: true, line: { ...line, unitPrice: rupees(p.price) }, billTotal: rupees(total(next)) } };
    }
    case 'remove_line': {
      if (!draft.lines.some((l) => l.productId === args.productId)) return fail('That product is not on the bill');
      const next = { ...draft, lines: draft.lines.filter((l) => l.productId !== args.productId) };
      return { draft: next, result: { ok: true, billTotal: rupees(total(next)) } };
    }
    case 'find_customer': {
      const q = `%${norm(String(args.query ?? ''))}%`;
      const rows = db.all<CustomerRow>('SELECT * FROM customers WHERE merchantId = ? AND (lower(name) LIKE ? OR phone LIKE ?) LIMIT 5', ctx.merchantId, q, q);
      if (!rows.length) return fail(`No customer matching "${args.query}"`);
      return { draft, result: rows.map((c) => { const { credit, outstanding } = creditOf(c); return { customerId: c.id, name: c.name, score: credit.score, band: credit.band, outstanding: rupees(outstanding) }; }) };
    }
    case 'set_customer': {
      const c = customer(args.customerId);
      if (!c) return fail('Customer not found');
      const { credit, outstanding } = creditOf(c);
      return { draft: { ...draft, customerId: c.id, customerName: c.name, credit, outstanding },
        result: { ok: true, name: c.name, score: credit.score, band: credit.band, topReason: credit.reasons[0], outstanding: rupees(outstanding) } };
    }
    case 'get_customer_credit': {
      const c = customer(args.customerId);
      if (!c) return fail('Customer not found');
      const { credit, outstanding } = creditOf(c);
      return { draft, result: { ...credit, outstanding: rupees(outstanding) } };
    }
    case 'set_payment_mode': {
      const mode = String(args.mode);
      if (mode !== 'cash' && mode !== 'upi' && mode !== 'udhaar') return fail('Mode must be cash, upi or udhaar');
      if (draft.kind === 'payment' && mode === 'udhaar') return fail('A repayment cannot be udhaar');
      const result: Record<string, unknown> = { ok: true, mode };
      if (mode === 'udhaar' && !draft.customerId) result.note = 'Udhaar needs a customer — ask who it is for';
      return { draft: { ...draft, paymentMode: mode }, result };
    }
    case 'check_stock': {
      const p = product(args.productId);
      if (!p) return fail('Product not found');
      return { draft, result: productView(p) };
    }
    case 'start_payment': {
      const c = customer(args.customerId);
      if (!c) return fail('Customer not found');
      const amount = Math.round(Number(args.amountRupees) * 100);
      if (!(amount > 0)) return fail('Amount must be more than zero');
      const { credit, outstanding } = creditOf(c);
      if (amount > outstanding) return fail(`${c.name} only owes ${rupees(outstanding)}`);
      return { draft: { kind: 'payment', lines: [], paymentMode: 'cash', customerId: c.id, customerName: c.name, amount, credit, outstanding },
        result: { ok: true, name: c.name, amount: rupees(amount), outstandingAfter: rupees(outstanding - amount) } };
    }
    case 'clear_draft':
      return { draft: { kind: 'bill', lines: [], paymentMode: 'cash' }, result: { ok: true } };
    default:
      return fail(`Unknown tool ${name}`);
  }
}

export const total = (d: Draft) => d.lines.reduce((s, l) => s + Math.round(l.qty * l.unitPrice), 0);
