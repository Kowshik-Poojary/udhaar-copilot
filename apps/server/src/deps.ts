import type { Db } from './db/client';
import { events, type Events } from './events';

/** Everything a route or job needs, injectable for tests. Later tasks extend this. */
export interface Deps {
  db: Db;
  now: () => Date;
  events: Events;
}

export function makeDeps(db: Db, overrides: Partial<Deps> = {}): Deps {
  return { db, now: () => new Date(), events: events(), ...overrides };
}
