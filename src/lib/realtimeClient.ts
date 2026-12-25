/**
 * Phase 5 — Browser realtime client (SSE + reconnect backoff).
 */
import { getApiBaseUrl, readStoredToken } from './apiClient';

type Handler = (data: any) => void;

type RealtimeHandlers = {
  onNewMessage?: Handler;
  onTyping?: Handler;
  onPresence?: Handler;
  onCallRing?: Handler;
  onConnected?: Handler;
  onDisconnected?: () => void;
};

let es: EventSource | null = null;
const handlerSubscribers = new Set<RealtimeHandlers>();
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let intentionalClose = false;
let presenceTimer: ReturnType<typeof setInterval> | null = null;

function buildUrl(): string | null {
  const token = readStoredToken();
  if (!token) return null;
  const base = getApiBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
  // Prefer scale realtime endpoint; server also has legacy /api/chat/stream
  return `${base}/api/scale/realtime?token=${encodeURIComponent(token)}`;
}

function clearReconnect(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleReconnect(): void {
  clearReconnect();
  if (intentionalClose || handlerSubscribers.size === 0) return;
  const delay = Math.min(30000, 1000 * Math.pow(2, reconnectAttempt));
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    openConnection();
  }, delay);
}

function dispatch(event: keyof RealtimeHandlers, data?: any): void {
  for (const handlers of handlerSubscribers) {
    const callback = handlers[event];
    if (typeof callback !== 'function') continue;
    if (event === 'onDisconnected') (callback as () => void)();
    else (callback as Handler)(data);
  }
}

function openConnection(): void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined' || intentionalClose || es) return;
  const url = buildUrl();
  if (!url) return;

  let source: EventSource;
  try {
    source = new EventSource(url);
    es = source;
  } catch {
    scheduleReconnect();
    return;
  }

  source.addEventListener('connected', (ev: MessageEvent) => {
    reconnectAttempt = 0;
    try {
      const data = JSON.parse(ev.data);
      dispatch('onConnected', data);
    } catch {
      dispatch('onConnected', {});
    }
  });

  source.addEventListener('new_message', (ev: MessageEvent) => {
    try {
      dispatch('onNewMessage', JSON.parse(ev.data));
    } catch {
      /* ignore */
    }
  });

  source.addEventListener('typing', (ev: MessageEvent) => {
    try {
      dispatch('onTyping', JSON.parse(ev.data));
    } catch {
      /* ignore */
    }
  });

  source.addEventListener('presence', (ev: MessageEvent) => {
    try {
      dispatch('onPresence', JSON.parse(ev.data));
    } catch {
      /* ignore */
    }
  });

  source.addEventListener('call_ring', (ev: MessageEvent) => {
    try {
      dispatch('onCallRing', JSON.parse(ev.data));
    } catch {
      /* ignore */
    }
  });

  source.onerror = () => {
    dispatch('onDisconnected');
    try {
      source.close();
    } catch {
      /* ignore */
    }
    if (es === source) es = null;
    scheduleReconnect();
  };

  // Presence heartbeat via HTTP (SSE is receive-only)
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = setInterval(() => {
    const token = readStoredToken();
    if (!token) return;
    const base = getApiBaseUrl() || '';
    fetch(`${base}/api/scale/presence`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ online: true }),
    }).catch(() => {});
  }, 45000);
}

export function connectRealtime(nextHandlers?: RealtimeHandlers): () => void {
  if (nextHandlers) handlerSubscribers.add(nextHandlers);
  intentionalClose = false;
  openConnection();

  return () => {
    if (nextHandlers) handlerSubscribers.delete(nextHandlers);
    if (handlerSubscribers.size === 0) disconnectRealtime(false);
  };
}

export function disconnectRealtime(clearHandlers = true): void {
  intentionalClose = true;
  clearReconnect();
  if (clearHandlers) handlerSubscribers.clear();
  if (presenceTimer) {
    clearInterval(presenceTimer);
    presenceTimer = null;
  }
  if (es) {
    try {
      es.close();
    } catch {
      /* ignore */
    }
    es = null;
  }
}

export function isRealtimeConnected(): boolean {
  return !!es && es.readyState === EventSource.OPEN;
}
