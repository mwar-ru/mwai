import { kv } from 'sdk/kv';

const QUEUE_KEY = 'mwai_relay_events_v1';

/**
 * Shared read endpoint for mwai devices (Bearer secret required!).
 * Returns all events with update_id >= offset (each device tracks its own offset).
 * Optional query param: ?offset=123
 */
export default async function handleEventsRequest(req, env) {
  const expectedToken = (env?.MWAI_RELAY_SECRET || '').trim();
  const authHeader = req.headers?.get?.('authorization') || req.headers?.authorization || '';
  const provided = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!expectedToken || provided !== expectedToken) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const url = new URL(req.url);
  const offset = Number(url.searchParams.get('offset') || 0) || 0;
  const all = (await kv.get(QUEUE_KEY)) || [];
  const messages = Array.isArray(all)
    ? all.filter((item) => Number(item.update_id || 0) >= offset)
    : [];
  const nextOffset =
    messages.length > 0
      ? Math.max(...messages.map((m) => Number(m.update_id || 0))) + 1
      : offset;

  return new Response(
    JSON.stringify({ ok: true, next_offset: nextOffset, messages }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}
