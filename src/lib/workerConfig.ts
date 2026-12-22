type VersionBlockedListener = (minVersion: string) => void;
const versionBlockedListeners = new Set<VersionBlockedListener>();
let lastBlockedMinVersion: string | null = null;
let mainListenerBound = false;

function ensureMainBlockedListener(): void {
  if (mainListenerBound) return;
  const sub = typeof window !== 'undefined' ? window.obsidianAPI?.economy?.onVersionBlocked : undefined;
  if (!sub) return;
  mainListenerBound = true;
  try {
    sub((minVer) => {
      notifyVersionBlocked(typeof minVer === 'string' && minVer ? minVer : '2.2.0');
    });
  } catch {
    mainListenerBound = false;
  }
}

export function clearVersionBlocked(): void {
  lastBlockedMinVersion = null;
}

export function onVersionBlocked(cb: VersionBlockedListener): () => void {
  ensureMainBlockedListener();
  versionBlockedListeners.add(cb);
  if (lastBlockedMinVersion) {
    try {
      cb(lastBlockedMinVersion);
    } catch {}
  }
  return () => {
    versionBlockedListeners.delete(cb);
  };
}

function notifyVersionBlocked(minVersion: string): void {
  lastBlockedMinVersion = minVersion;
  for (const cb of versionBlockedListeners) {
    try {
      cb(minVersion);
    } catch {}
  }
}

export async function callReitWorker<T = Record<string, unknown>>(params: {
  endpoint: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  authToken?: string;
}): Promise<{ ok: boolean; status: number; data: T | null }> {
  ensureMainBlockedListener();
  try {
    const fn = typeof window !== 'undefined' ? window.obsidianAPI?.economy?.workerCall : undefined;
    if (!fn) {
      return { ok: false, status: 0, data: null };
    }
    const res = await fn(params);
    const status = Number(res?.status || 0);
    const data = (res?.data as T) ?? null;
    const dataObj = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
    if (status === 426 || dataObj?.blocked === true) {
      const mv = (typeof dataObj?.minVersion === 'string' ? dataObj.minVersion : '') || '2.2.0';
      notifyVersionBlocked(mv);
    } else if (res?.ok && params.endpoint === '/health') {
      lastBlockedMinVersion = null;
    }
    return {
      ok: Boolean(res?.ok),
      status,
      data
    };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}
