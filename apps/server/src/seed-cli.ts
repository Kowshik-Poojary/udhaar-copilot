import { Db } from './db/client';
import { env } from './env';
import { seed } from './seed';

const db = new Db(env.databasePath);
const out = seed(db, new Date());
console.log(`Seeded ${out.merchants} merchants, ${out.suppliers} suppliers into ${env.databasePath}`);
