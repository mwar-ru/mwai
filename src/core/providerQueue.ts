export interface ProviderQueueStatusItem {
  active: number;
  waiting: number;
  waitingLabels: string[];
}

export type ProviderQueueSnapshot = Record<string, ProviderQueueStatusItem>;

interface QueueWaiter {
  id: string;
  label: string;
  maxConcurrent: number;
  resolve: (release: () => void) => void;
  reject: (err: Error) => void;
  onQueueChange?: (info: { position: number; totalWaiting: number }) => void;
  cleanupAbort?: () => void;
}

export function createQueueAbortError(message = 'Запрос отменён пользователем в очереди провайдера'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

export function isProviderBusyErrorText(raw?: string | null): boolean {
  if (!raw) return false;
  const text = raw.toLowerCase();
  return (
    /провайдер[\s\S]*занят/i.test(text) ||
    /provider[\s\S]*(busy|slot|concurrent)/i.test(text) ||
    text.includes('ограничение параллельности') ||
    text.includes('max_concurrent') ||
    text.includes('busy_provider')
  );
}

/**
 * Global FIFO request slot queue keyed by `providerId`.
 * Shared across all chats, agent projects, and Watch AI background analyses so
 * single-slot local providers (e.g. llama-swap 1/1) wait their turn cleanly
 * instead of failing mid-run with "Провайдер занят (1/1)".
 */
export class ProviderSlotQueue {
  private activeByProvider = new Map<string, number>();
  private waitersByProvider = new Map<string, QueueWaiter[]>();
  private listeners = new Set<(snapshot: ProviderQueueSnapshot) => void>();
  private seq = 0;

  subscribe(listener: (snapshot: ProviderQueueSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): ProviderQueueSnapshot {
    const out: ProviderQueueSnapshot = {};
    const keys = new Set<string>([
      ...this.activeByProvider.keys(),
      ...this.waitersByProvider.keys(),
    ]);
    for (const pid of keys) {
      const active = this.activeByProvider.get(pid) ?? 0;
      const waiters = this.waitersByProvider.get(pid) ?? [];
      if (active > 0 || waiters.length > 0) {
        out[pid] = {
          active,
          waiting: waiters.length,
          waitingLabels: waiters.map((w) => w.label),
        };
      }
    }
    return out;
  }

  getWaitingCount(providerId: string): number {
    return (this.waitersByProvider.get(providerId) ?? []).length;
  }

  getActiveCount(providerId: string): number {
    return this.activeByProvider.get(providerId) ?? 0;
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // ignore listener error
      }
    }
  }

  private notifyWaiterPositions(providerId: string): void {
    const list = this.waitersByProvider.get(providerId);
    if (!list || list.length === 0) return;
    const totalWaiting = list.length;
    for (let i = 0; i < list.length; i++) {
      try {
        list[i].onQueueChange?.({ position: i + 1, totalWaiting });
      } catch {
        // ignore callback error
      }
    }
  }

  private createRelease(providerId: string): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const current = this.activeByProvider.get(providerId) ?? 0;
      const next = Math.max(0, current - 1);
      if (next === 0) {
        this.activeByProvider.delete(providerId);
      } else {
        this.activeByProvider.set(providerId, next);
      }
      this.pump(providerId);
      this.emit();
    };
  }

  private pump(providerId: string): void {
    const waiters = this.waitersByProvider.get(providerId);
    if (!waiters || waiters.length === 0) return;

    while (waiters.length > 0) {
      const head = waiters[0];
      const active = this.activeByProvider.get(providerId) ?? 0;
      const limit = Math.max(1, Math.floor(head.maxConcurrent || 1));
      if (active >= limit) break;

      waiters.shift();
      head.cleanupAbort?.();
      this.activeByProvider.set(providerId, active + 1);
      head.onQueueChange?.({ position: 0, totalWaiting: waiters.length });
      head.resolve(this.createRelease(providerId));
    }

    if (waiters.length === 0) {
      this.waitersByProvider.delete(providerId);
    } else {
      this.notifyWaiterPositions(providerId);
    }
  }

  acquire(params: {
    providerId: string;
    maxConcurrent: number;
    label?: string;
    signal?: AbortSignal;
    onQueueChange?: (info: { position: number; totalWaiting: number }) => void;
  }): Promise<() => void> {
    const providerId = params.providerId.trim();
    const limit = Math.max(1, Math.floor(params.maxConcurrent || 1));

    if (params.signal?.aborted) {
      return Promise.reject(createQueueAbortError());
    }

    const active = this.activeByProvider.get(providerId) ?? 0;
    const existingWaiters = this.waitersByProvider.get(providerId) ?? [];

    if (active < limit && existingWaiters.length === 0) {
      this.activeByProvider.set(providerId, active + 1);
      params.onQueueChange?.({ position: 0, totalWaiting: 0 });
      this.emit();
      return Promise.resolve(this.createRelease(providerId));
    }

    return new Promise<() => void>((resolve, reject) => {
      const waiterId = `qw-${++this.seq}`;
      const list = this.waitersByProvider.get(providerId) ?? [];
      const waiter: QueueWaiter = {
        id: waiterId,
        label: params.label?.trim() || 'Запрос',
        maxConcurrent: limit,
        resolve,
        reject,
        onQueueChange: params.onQueueChange,
      };

      if (params.signal) {
        const onAbort = () => {
          const curList = this.waitersByProvider.get(providerId);
          if (curList) {
            const idx = curList.findIndex((w) => w.id === waiterId);
            if (idx !== -1) {
              curList.splice(idx, 1);
              if (curList.length === 0) {
                this.waitersByProvider.delete(providerId);
              } else {
                this.notifyWaiterPositions(providerId);
              }
              this.emit();
            }
          }
          reject(createQueueAbortError());
        };
        params.signal.addEventListener('abort', onAbort, { once: true });
        waiter.cleanupAbort = () => {
          params.signal?.removeEventListener('abort', onAbort);
        };
      }

      list.push(waiter);
      this.waitersByProvider.set(providerId, list);
      this.notifyWaiterPositions(providerId);
      this.emit();
    });
  }
}

export const globalProviderSlotQueue = new ProviderSlotQueue();
