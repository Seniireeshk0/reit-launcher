import { callReitWorker } from './workerConfig';

export interface ReitGrantPayload {
  v: number;
  targetUsername?: string;
  customTag?: string;
  badges: string[];
  issuedBy: string;
  issuedAt: string;
}

const SHORT_GRANT_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateShortGrantCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const pick = (i: number) => SHORT_GRANT_ALPHABET[bytes[i] % SHORT_GRANT_ALPHABET.length];
  return `TAG-${pick(0)}${pick(1)}${pick(2)}${pick(3)}-${pick(4)}${pick(5)}${pick(6)}${pick(7)}`;
}

export async function createGrantCode(params: {
  code?: string;
  targetUsername?: string;
  customTag?: string;
  badges: string[];
}): Promise<{ code: string; shortSaved: boolean }> {
  const normalizedTarget = params.targetUsername
    ? params.targetUsername.trim().replace(/^@/, '').slice(0, 32)
    : '';
  const normalizedTag = params.customTag ? params.customTag.trim().slice(0, 32) : '';
  const safeBadges = Array.from(new Set((params.badges || []).map(String).filter(Boolean)));
  const rawShort = String(params.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 28);
  const shortCode = rawShort && rawShort.length >= 8 && !rawShort.startsWith('REIT3')
    ? rawShort
    : generateShortGrantCode();

  if (window.obsidianAPI?.auth?.signAdminPayload) {
    try {
      const createdAt = new Date().toISOString();
      const canonical = JSON.stringify({
        type: 'reit_tag_grant_v1',
        code: shortCode,
        targetUsername: normalizedTarget,
        customTag: normalizedTag,
        badges: safeBadges,
        createdAt
      });
      const sig = await window.obsidianAPI.auth.signAdminPayload(canonical);
      if (sig) {
        const res = await callReitWorker<{ ok?: boolean; code?: string }>({
          endpoint: '/grants',
          method: 'POST',
          body: {
            type: 'reit_tag_grant_v1',
            code: shortCode,
            targetUsername: normalizedTarget,
            customTag: normalizedTag,
            badges: safeBadges,
            createdAt,
            sig
          }
        });
        if (res.ok && res.data?.ok) {
          return { code: shortCode, shortSaved: true };
        }
      }
    } catch {
      // Fallback to self-contained signed offline code below
    }
  }

  if (window.obsidianAPI?.auth?.createGrantCode) {
    const legacyCode = await window.obsidianAPI.auth.createGrantCode({
      targetUsername: params.targetUsername,
      customTag: params.customTag,
      badges: params.badges
    });
    return { code: legacyCode, shortSaved: false };
  }
  throw new Error('Grant signing requires Reit Launcher desktop runtime');
}

export async function parseGrantCode(
  rawCode: string,
  currentUsername?: string
): Promise<{
  ok: boolean;
  payload?: ReitGrantPayload;
  errorRu?: string;
  errorUk?: string;
  errorEn?: string;
}> {
  const clean = String(rawCode || '').trim();
  if (!clean) {
    return {
      ok: false,
      errorRu: 'Введите код тега или значка',
      errorUk: 'Введіть код тега або значка',
      errorEn: 'Enter a grant code'
    };
  }

  if (clean.toUpperCase().startsWith('REIT3.')) {
    if (window.obsidianAPI?.auth?.redeemGrantCode) {
      return window.obsidianAPI.auth.redeemGrantCode({
        code: clean,
        currentUsername
      });
    }
    return {
      ok: false,
      errorRu: 'Проверка кода доступна только в приложении Reit Launcher',
      errorUk: 'Перевірка коду доступна лише у додатку Reit Launcher',
      errorEn: 'Grant verification requires desktop runtime'
    };
  }

  const res = await callReitWorker<{
    ok?: boolean;
    payload?: ReitGrantPayload;
    errorRu?: string;
    errorUk?: string;
    errorEn?: string;
  }>({
    endpoint: '/grants/redeem',
    method: 'POST',
    body: {
      code: clean.toUpperCase(),
      username: currentUsername || ''
    }
  });
  if (res.data && typeof res.data.ok === 'boolean') {
    return {
      ok: res.data.ok,
      payload: res.data.payload,
      errorRu: res.data.errorRu,
      errorUk: res.data.errorUk,
      errorEn: res.data.errorEn
    };
  }
  return {
    ok: false,
    errorRu: 'Не удалось проверить код на сервере Reit',
    errorUk: 'Не вдалося перевірити код на сервері Reit',
    errorEn: 'Could not verify grant code on Reit server'
  };
}
