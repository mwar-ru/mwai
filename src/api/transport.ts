declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      transformCallback?: (callback: (payload: unknown) => void, once?: boolean) => number;
    };
    __TAURI__?: {
      event?: {
        listen: <T>(
          event: string,
          handler: (event: { event: string; id: number; payload: T }) => void,
        ) => Promise<() => void>;
      };
    };
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

export async function invokeBackend<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return window.__TAURI_INTERNALS__!.invoke<T>(command, args);
}

export async function listenBackendEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }

  if (window.__TAURI__?.event?.listen) {
    try {
      return await window.__TAURI__.event.listen<T>(eventName, (ev) => {
        handler(ev.payload);
      });
    } catch {
      // Fallback to __TAURI_INTERNALS__ below
    }
  }

  const internals = window.__TAURI_INTERNALS__;
  if (!internals?.invoke || !internals.transformCallback) {
    return () => {};
  }

  try {
    const callbackId = internals.transformCallback((rawEvent) => {
      if (rawEvent && typeof rawEvent === 'object' && 'payload' in rawEvent) {
        handler((rawEvent as { payload: T }).payload);
      } else {
        handler(rawEvent as T);
      }
    });
    const eventId = await internals.invoke<number>('plugin:event|listen', {
      event: eventName,
      target: { kind: 'Any' },
      handler: callbackId,
    });
    return () => {
      void internals
        .invoke('plugin:event|unlisten', { event: eventName, eventId })
        .catch(() => {});
    };
  } catch {
    return () => {};
  }
}

export function formatError(err: unknown, fallback: string): string {
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '').trim();
    if (msg) return msg;
  }
  return fallback;
}


