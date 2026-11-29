import { rupees } from '@udhaar/shared';
import type { Deps } from '../deps';
import type { CustomerRow, MerchantRow } from '../db/types';
import type { BotUpdate } from '../integrations/telegram';
import { customerCredit } from '../services/customers';
import { lowProducts } from '../services/inventory';
import { periodStats, istStartOfDay } from './stats';

const reply = async (deps: Deps, which: 'merchant' | 'customer', chatId: string, text: string) => {
  await deps.bots[which]?.send(chatId, { text });
};

export async function handleCustomerUpdate(deps: Deps, u: BotUpdate) {
  const { db } = deps;
  const [cmd, arg] = u.text.trim().split(/\s+/, 2);
  if (cmd === '/start' && arg?.startsWith('c_')) {
    const c = db.get<CustomerRow & { shop: string }>('SELECT c.*, m.name AS shop FROM customers c JOIN merchants m ON m.id = c.merchantId WHERE c.telegramLinkToken = ?', arg.slice(2));
    if (!c) return reply(deps, 'customer', u.chatId, 'Yeh link purana ya galat hai. Dukaan se naya link maangiye.');
    db.run('UPDATE customers SET telegramChatId = ? WHERE id = ?', u.chatId, c.id);
    return reply(deps, 'customer', u.chatId, `✅ Namaste ${c.name}! Aap ${c.shop} se jud gaye hain.\nAapko udhaar ki yaad aur payment ki rasid yahin milegi.\n/balance — apna baaki dekhein`);
  }
  if (cmd === '/balance') {
    const rows = db.all<CustomerRow & { shop: string; threshold: number }>(
      'SELECT c.*, m.name AS shop, m.scoreThreshold AS threshold FROM customers c JOIN merchants m ON m.id = c.merchantId WHERE c.telegramChatId = ?', u.chatId);
    if (!rows.length) return reply(deps, 'customer', u.chatId, 'Aapka account abhi juda nahi hai. Dukaan wale se link maangiye.');
    const lines = rows.map((c) => {
      const cr = customerCredit(db, c, c.threshold, deps.now());
      return `🏪 ${c.shop}: ${cr.outstanding ? `${rupees(cr.outstanding)} baaki` : 'koi baaki nahi 🎉'} · Credit score ${cr.score}`;
    });
    return reply(deps, 'customer', u.chatId, lines.join('\n'));
  }
  return reply(deps, 'customer', u.chatId, 'Main Udhaar Customer bot hoon.\n/balance — apna baaki dekhein');
}

export async function handleMerchantUpdate(deps: Deps, u: BotUpdate) {
  const { db } = deps;
  const [cmd, arg] = u.text.trim().split(/\s+/, 2);
  if (cmd === '/start' && arg?.startsWith('m_')) {
    const m = db.get<MerchantRow>('SELECT * FROM merchants WHERE telegramLinkToken = ?', arg.slice(2));
    if (!m) return reply(deps, 'merchant', u.chatId, 'Yeh link galat hai. App ke Settings se naya link lijiye.');
    db.run('UPDATE merchants SET telegramChatId = ? WHERE id = ?', u.chatId, m.id);
    return reply(deps, 'merchant', u.chatId, `✅ ${m.name} jud gaya!\nYahan milenge: kam stock alert, risky udhaar warning, pool updates, weekly/monthly report.\n/today · /lowstock · /help`);
  }
  const m = db.get<MerchantRow>('SELECT * FROM merchants WHERE telegramChatId = ?', u.chatId);
  if (!m) return reply(deps, 'merchant', u.chatId, 'Pehle app ke Settings mein "Connect Telegram" dabaiye.');
  if (cmd === '/lowstock') {
    const low = lowProducts(db, m.id);
    return reply(deps, 'merchant', u.chatId, low.length ? `📦 Kam stock:\n${low.map((p) => `• ${p.name}: ${p.stockQty} ${p.unit}`).join('\n')}` : 'Sab stock theek hai 👍');
  }
  if (cmd === '/today') {
    const from = istStartOfDay(deps.now());
    const s = periodStats(deps, m.id, from, deps.now().getTime());
    return reply(deps, 'merchant', u.chatId, `📅 Aaj: sales ${rupees(s.sales)} (${s.bills} bills)\nUdhaar diya ${rupees(s.udhaarGiven)} · Wapas aaya ${rupees(s.collected)}`);
  }
  return reply(deps, 'merchant', u.chatId, '/today — aaj ki sale\n/lowstock — kam stock\nAlerts apne aap aayenge.');
}

export function startBots(deps: Deps) {
  deps.bots.merchant?.start((u) => handleMerchantUpdate(deps, u));
  deps.bots.customer?.start((u) => handleCustomerUpdate(deps, u));
}
