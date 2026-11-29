import { z } from 'zod';

export const paymentModes = ['cash', 'upi', 'udhaar'] as const;
export type PaymentMode = (typeof paymentModes)[number];

export const poolStatuses = ['open', 'closed', 'accepted', 'dispatched', 'delivered', 'cancelled'] as const;
export type PoolStatus = (typeof poolStatuses)[number];

/** Allowed supplier/merchant-driven status moves. `open → closed` happens via close. */
export const poolTransitions: Record<PoolStatus, PoolStatus[]> = {
  open: ['closed', 'cancelled'],
  closed: ['accepted', 'cancelled'],
  accepted: ['dispatched'],
  dispatched: ['delivered'],
  delivered: [],
  cancelled: [],
};

export const loginSchema = z.object({ phone: z.string().min(10), otp: z.string() });

export const billConfirmSchema = z.object({
  customerId: z.string().optional(),
  lines: z.array(z.object({ productId: z.string(), qty: z.number().positive() })).min(1),
  paymentMode: z.enum(paymentModes),
});
export type BillConfirm = z.infer<typeof billConfirmSchema>;

export const paymentConfirmSchema = z.object({
  customerId: z.string(),
  amount: z.number().int().positive(),
  mode: z.enum(['cash', 'upi']),
});
export type PaymentConfirm = z.infer<typeof paymentConfirmSchema>;

export const creditSummarySchema = z.object({
  score: z.number(),
  band: z.enum(['good', 'watch', 'risky']),
  reasons: z.array(z.string()),
});

export const draftLineSchema = z.object({
  productId: z.string(),
  name: z.string(),
  unit: z.string().optional(),
  qty: z.number(),
  unitPrice: z.number().int(),
});
export type DraftLine = z.infer<typeof draftLineSchema>;

/** The billing agent's working copy. Never persisted until the merchant confirms (ADR 0002). */
export const draftSchema = z.object({
  kind: z.enum(['bill', 'payment']),
  customerId: z.string().optional(),
  customerName: z.string().optional(),
  lines: z.array(draftLineSchema),
  paymentMode: z.enum(paymentModes),
  amount: z.number().int().optional(),
  credit: creditSummarySchema.optional(),
  outstanding: z.number().int().optional(),
});
export type Draft = z.infer<typeof draftSchema>;

export const emptyDraft = (): Draft => ({ kind: 'bill', lines: [], paymentMode: 'cash' });

export const agentRequestSchema = z.object({ message: z.string().min(1), draft: draftSchema.optional() });

export const tierSchema = z.object({ minQty: z.number().int().nonnegative(), discountPct: z.number().min(0).max(90) });

const supplierProductFields = z.object({
  name: z.string().min(1),
  category: z.string().min(1),
  unit: z.string().min(1),
  listPrice: z.number().int().positive(),
  tiers: z.array(tierSchema).min(1),
  deliveryFee: z.number().int().nonnegative(),
  radiusKm: z.number().positive(),
});
export const supplierProductSchema = supplierProductFields.extend({ radiusKm: z.number().positive().default(10) });
/** Patch schemas carry no defaults, so omitted fields stay untouched. */
export const supplierProductPatchSchema = supplierProductFields.partial();

const productFields = z.object({
  name: z.string().min(1),
  aliases: z.array(z.string()),
  category: z.string().min(1),
  unit: z.string().min(1),
  price: z.number().int().positive(),
  stockQty: z.number().nonnegative(),
  reorderLevel: z.number().nonnegative(),
});
export const productSchema = productFields.extend({ aliases: z.array(z.string()).default([]) });
export const productPatchSchema = productFields.partial();

export const customerSchema = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  creditLimit: z.number().int().positive().optional(),
});

export const createPoolSchema = z.object({
  supplierProductId: z.string(),
  qty: z.number().int().positive(),
  closesInHours: z.number().positive().max(24 * 14).optional(),
});
export const joinPoolSchema = z.object({ qty: z.number().int().positive() });
export const poolStatusSchema = z.object({ status: z.enum(poolStatuses) });

export const notificationJobs = ['dues', 'lowstock', 'weekly', 'monthly', 'closepools'] as const;
export type NotificationJob = (typeof notificationJobs)[number];
