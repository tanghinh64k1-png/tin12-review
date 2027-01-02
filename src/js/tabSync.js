// C: Cross-tab local-first state sync using BroadcastChannel (zero deps)

const CHANNEL_NAME = 'mthong_study_sync_v1';

export function createTabSync(onRemoteChange) {
  const tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  if (typeof globalThis.BroadcastChannel !== 'function') {
    return {
      tabId,
      broadcast() {},
      close() {},
    };
  }

  let channel = null;
  try {
    channel = new globalThis.BroadcastChannel(CHANNEL_NAME);
  } catch {
    return {
      tabId,
      broadcast() {},
      close() {},
    };
  }

  const handleMessage = (event) => {
    const data = event?.data;
    if (!data || typeof data !== 'object') return;
    if (data.tabId === tabId) return; // Ignore our own writes
    if (typeof onRemoteChange === 'function') {
      onRemoteChange(data);
    }
  };

  if (typeof channel.addEventListener === 'function') {
    channel.addEventListener('message', handleMessage);
  } else {
    channel.onmessage = handleMessage;
  }

  return {
    tabId,
    broadcast(scope = 'all') {
      try {
        channel?.postMessage({ tabId, scope, at: Date.now() });
      } catch {
        // Ignore closed channel or serialization errors
      }
    },
    close() {
      try {
        if (typeof channel?.removeEventListener === 'function') {
          channel.removeEventListener('message', handleMessage);
        }
        channel?.close();
      } catch {
        // ignore
      }
      channel = null;
    },
  };
}
