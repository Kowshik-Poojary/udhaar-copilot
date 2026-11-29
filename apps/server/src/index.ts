import { Db } from './db/client';
import { env } from './env';
import { makeDeps } from './deps';
import { createApp } from './app';
import { seed } from './seed';
import { closeDuePools } from './services/pools';
import { telegramBot } from './integrations/telegram';
import { startBots } from './notify/bots';
import { startScheduler } from './jobs/scheduler';

const db = new Db(env.databasePath);
if (!db.get('SELECT id FROM merchants LIMIT 1')) {
  console.log('Empty database — seeding demo data');
  seed(db, new Date());
}
const deps = makeDeps(db, {
  bots: env.telegramDisabled ? { merchant: null, customer: null } : {
    merchant: env.merchantBotToken ? telegramBot(env.merchantBotToken, 'merchant-bot') : null,
    customer: env.customerBotToken ? telegramBot(env.customerBotToken, 'customer-bot') : null,
  },
});
closeDuePools(deps);
const app = createApp(deps);
startBots(deps);
if (!env.schedulerDisabled) startScheduler(deps);
app.listen(env.port, () => console.log(`Udhaar Copilot API on http://localhost:${env.port}`));
