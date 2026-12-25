import test from 'node:test';
import assert from 'node:assert/strict';
import { isProviderBusyErrorText, ProviderSlotQueue } from './providerQueue';

test('ProviderSlotQueue serializes single-slot provider requests in strict FIFO order', async () => {
  const queue = new ProviderSlotQueue();
  const order: string[] = [];
  const positions: number[] = [];

  const rel1 = await queue.acquire({
    providerId: 'local-1',
    maxConcurrent: 1,
    label: 'Agent Project A',
  });
  order.push('start-1');
  assert.equal(queue.getActiveCount('local-1'), 1);

  const p2 = queue
    .acquire({
      providerId: 'local-1',
      maxConcurrent: 1,
      label: 'Watch AI',
      onQueueChange: (info) => positions.push(info.position),
    })
    .then((rel) => {
      order.push('start-2');
      return rel;
    });

  const p3 = queue
    .acquire({
      providerId: 'local-1',
      maxConcurrent: 1,
      label: 'Chat B',
    })
    .then((rel) => {
      order.push('start-3');
      return rel;
    });

  assert.equal(queue.getWaitingCount('local-1'), 2);
  assert.equal(positions[0], 1);
  assert.equal(positions[positions.length - 1], 1);

  rel1();
  const rel2 = await p2;
  assert.equal(positions[positions.length - 1], 0);
  assert.equal(queue.getWaitingCount('local-1'), 1);
  assert.deepEqual(order, ['start-1', 'start-2']);

  rel2();
  const rel3 = await p3;
  assert.equal(queue.getWaitingCount('local-1'), 0);
  assert.deepEqual(order, ['start-1', 'start-2', 'start-3']);

  rel3();
  assert.equal(queue.getActiveCount('local-1'), 0);
});

test('ProviderSlotQueue supports AbortSignal cancellation while waiting and updates remaining positions', async () => {
  const queue = new ProviderSlotQueue();
  const rel1 = await queue.acquire({ providerId: 'local-1', maxConcurrent: 1, label: 'Run 1' });

  const ac = new AbortController();
  const p2 = queue.acquire({
    providerId: 'local-1',
    maxConcurrent: 1,
    label: 'Run 2 (cancelled)',
    signal: ac.signal,
  });

  const p3Positions: number[] = [];
  const p3 = queue.acquire({
    providerId: 'local-1',
    maxConcurrent: 1,
    label: 'Run 3',
    onQueueChange: (info) => p3Positions.push(info.position),
  });

  assert.deepEqual(p3Positions, [2]);
  ac.abort();
  await assert.rejects(p2, (err: Error) => err.name === 'AbortError');
  assert.deepEqual(p3Positions, [2, 1]);

  rel1();
  const rel3 = await p3;
  assert.equal(p3Positions[p3Positions.length - 1], 0);
  rel3();
});

test('ProviderSlotQueue isolates independent providers and detects busy errors', async () => {
  const queue = new ProviderSlotQueue();
  const relA = await queue.acquire({ providerId: 'prov-a', maxConcurrent: 1 });
  const relB = await queue.acquire({ providerId: 'prov-b', maxConcurrent: 1 });
  assert.equal(queue.getActiveCount('prov-a'), 1);
  assert.equal(queue.getActiveCount('prov-b'), 1);
  relA();
  relB();

  assert.equal(
    isProviderBusyErrorText("Провайдер 'llama-swap (Local)' занят (1/1)"),
    true,
  );
  assert.equal(isProviderBusyErrorText('Connection refused'), false);
});
