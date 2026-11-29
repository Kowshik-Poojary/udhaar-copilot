import { Db } from './db/client';
import { env } from './env';
import { makeDeps } from './deps';
import { createApp } from './app';
import { seed } from './seed';

const db = new Db(env.databasePath);
if (!db.get('SELECT id FROM merchants LIMIT 1')) {
  console.log('Empty database — seeding demo data');
  seed(db, new Date());
}
const deps = makeDeps(db);
const app = createApp(deps);
app.listen(env.port, () => console.log(`Udhaar Copilot API on http://localhost:${env.port}`));
