import { Router } from 'express';
import { customerSchema, DEFAULT_CREDIT_LIMIT } from '@udhaar/shared';
import type { Deps } from '../deps';
import { h, parse } from '../http';
import { actorId } from '../auth';
import { newId, newToken } from '../db/client';
import type { CustomerRow, PaymentRow, UdhaarRow, BillRow } from '../db/types';
import { customerCredit, customerTelegramLink, listCustomers, merchantOf } from '../services/customers';
import { customerDetail } from '../services/ledger';

export function customerRoutes(deps: Deps) {
  const { db } = deps;
  const r = Router();
  r.get('/', h((req) => listCustomers(db, actorId(req), deps.now())));

  r.get('/:id', h((req) => {
    const c = customerDetail(deps, actorId(req), String(req.params.id));
    const { outstanding, ...credit } = customerCredit(db, c, merchantOf(db, c.merchantId).scoreThreshold, deps.now());
    const entries = db.all<UdhaarRow>('SELECT * FROM udhaarEntries WHERE customerId = ? ORDER BY takenAt DESC', c.id);
    const payments = db.all<PaymentRow>('SELECT * FROM payments WHERE customerId = ? ORDER BY createdAt DESC', c.id);
    const bills = db.all<BillRow>('SELECT * FROM bills WHERE customerId = ? ORDER BY createdAt DESC LIMIT 30', c.id);
    return {
      id: c.id, name: c.name, phone: c.phone, creditLimit: c.creditLimit, createdAt: c.createdAt,
      telegramLinked: !!c.telegramChatId, telegramLink: customerTelegramLink(c),
      outstanding, credit, entries, payments, bills,
    };
  }));

  r.post('/', h((req) => {
    const body = parse(customerSchema, req.body);
    const id = newId('c');
    db.insert('customers', { id, merchantId: actorId(req), name: body.name, phone: body.phone ?? null,
      creditLimit: body.creditLimit ?? DEFAULT_CREDIT_LIMIT, telegramLinkToken: newToken(), createdAt: deps.now().getTime() });
    return db.get<CustomerRow>('SELECT * FROM customers WHERE id = ?', id);
  }));

  r.patch('/:id', h((req) => {
    const c = customerDetail(deps, actorId(req), String(req.params.id));
    const body = parse(customerSchema.partial(), req.body);
    db.run('UPDATE customers SET name=?, phone=?, creditLimit=? WHERE id=?',
      body.name ?? c.name, body.phone ?? c.phone, body.creditLimit ?? c.creditLimit, c.id);
    return db.get<CustomerRow>('SELECT * FROM customers WHERE id = ?', c.id);
  }));
  return r;
}
