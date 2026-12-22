import { kv } from 'sdk/kv';

const QUEUE_KEY = 'mwai_relay_events_v1';
const MAX_EVENTS = 300;

/**
 * Telegram Serverless update handler.
 * Appends EVERY incoming Telegram update (message, /start, callback_query)
 * to a shared queue so all connected mwai devices can read the full stream
 * and filter/sort locally by target device or event category.
 */
export default async function handleUpdate(update) {
  const updateId = Number(update?.update_id ?? 0);
  if (!updateId) return;

  const cb = update?.callback_query;
  const msg = update?.message;

  let normalized = null;
  if (cb && typeof cb.data === 'string') {
    const cbMsg = cb.message || {};
    const chatId = cbMsg.chat?.id ?? cb.from?.id ?? '';
    normalized = {
      update_id: updateId,
      message_id: Number(cbMsg.message_id ?? 0) || 0,
      chat_id: String(chatId),
      from_id: cb.from?.id != null ? String(cb.from.id) : null,
      from_name: cb.from?.username
        ? `@${cb.from.username}`
        : cb.from?.first_name || null,
      text: cb.data,
      date_unix: Number(cbMsg.date ?? Math.floor(Date.now() / 1000)) || 0,
      callback_query_id: cb.id || null,
      is_callback: true,
      update_kind: 'callback_query',
      callback_message_text: String(cbMsg.text || cbMsg.caption || '').slice(0, 1200) || null,
      raw_json: JSON.stringify(update).slice(0, 4000),
    };
  } else if (msg && typeof msg.text === 'string') {
    const reply = msg.reply_to_message || null;
    normalized = {
      update_id: updateId,
      message_id: Number(msg.message_id ?? 0) || 0,
      chat_id: String(msg.chat?.id ?? ''),
      from_id: msg.from?.id != null ? String(msg.from.id) : null,
      from_name: msg.from?.username
        ? `@${msg.from.username}`
        : msg.from?.first_name || null,
      text: msg.text,
      date_unix: Number(msg.date ?? Math.floor(Date.now() / 1000)) || 0,
      callback_query_id: null,
      is_callback: false,
      update_kind: 'message',
      reply_to_message_id: reply?.message_id ?? null,
      reply_to_text: reply ? String(reply.text || reply.caption || '').slice(0, 1200) : null,
      raw_json: JSON.stringify(update).slice(0, 4000),
    };
  }

  if (!normalized || !normalized.chat_id) return;

  const existing = (await kv.get(QUEUE_KEY)) || [];
  const next = Array.isArray(existing) ? existing.filter((e) => e.update_id !== updateId) : [];
  next.push(normalized);
  next.sort((a, b) => a.update_id - b.update_id);
  const trimmed = next.slice(-MAX_EVENTS);
  await kv.set(QUEUE_KEY, trimmed);
}
