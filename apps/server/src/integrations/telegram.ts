export interface BotMessage {
  text: string;
  /** PNG to send as a photo, with `text` as its caption. */
  photo?: Buffer;
  buttons?: { text: string; url: string }[][];
}
export interface BotUpdate { chatId: string; text: string; firstName: string }

export interface Bot {
  send(chatId: string, msg: BotMessage): Promise<void>;
  start(onUpdate: (u: BotUpdate) => Promise<void>): void;
  stop(): void;
}

/** Minimal Telegram Bot API client using long polling (no public URL needed). */
export function telegramBot(token: string, name: string): Bot {
  const api = (method: string) => `https://api.telegram.org/bot${token}/${method}`;
  let running = false;
  let offset = 0;

  async function call(method: string, body: Record<string, unknown> | FormData, timeoutMs = 10_000) {
    const isForm = body instanceof FormData;
    const res = await fetch(api(method), {
      method: 'POST',
      headers: isForm ? undefined : { 'Content-Type': 'application/json' },
      body: isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
    if (!json.ok) throw new Error(`Telegram ${method}: ${json.description}`);
    return json.result;
  }

  return {
    async send(chatId, msg) {
      const reply_markup = msg.buttons ? { inline_keyboard: msg.buttons } : undefined;
      if (msg.photo) {
        const form = new FormData();
        form.append('chat_id', chatId);
        form.append('caption', msg.text.slice(0, 1024));
        form.append('photo', new Blob([new Uint8Array(msg.photo)], { type: 'image/png' }), 'pay.png');
        if (reply_markup) form.append('reply_markup', JSON.stringify(reply_markup));
        await call('sendPhoto', form);
      } else {
        await call('sendMessage', { chat_id: chatId, text: msg.text, reply_markup, link_preview_options: { is_disabled: true } });
      }
    },
    start(onUpdate) {
      if (running) return;
      running = true;
      (async () => {
        await call('deleteWebhook', {}).catch(() => {});
        while (running) {
          try {
            const updates = (await call('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] }, 35_000)) as {
              update_id: number; message?: { chat: { id: number }; text?: string; from?: { first_name?: string } };
            }[];
            for (const u of updates) {
              offset = u.update_id + 1;
              if (!u.message?.text) continue;
              onUpdate({ chatId: String(u.message.chat.id), text: u.message.text, firstName: u.message.from?.first_name ?? '' })
                .catch((e) => console.error(`[${name}] handler error`, e));
            }
          } catch (e) {
            console.warn(`[${name}] polling error: ${(e as Error).message}`);
            await new Promise((r) => setTimeout(r, 5000));
          }
        }
      })();
      console.log(`[${name}] polling Telegram`);
    },
    stop() { running = false; },
  };
}
