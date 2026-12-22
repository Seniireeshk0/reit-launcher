import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Search, Stethoscope, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { LanguageCode, LogEntry } from '../types/launcher';
import { t, tr } from '../lib/i18n';

interface ConsoleViewProps {
  logs: LogEntry[];
  lang: LanguageCode;
  activeInstanceDir?: string;
  onClearLogs: () => void;
}

export const ConsoleView: React.FC<ConsoleViewProps> = ({
  logs,
  lang,
  activeInstanceDir,
  onClearLogs
}) => {
  const [levelFilter, setLevelFilter] = useState<'ALL' | 'INFO' | 'WARN' | 'ERROR'>('ALL');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [autoScroll, setAutoScroll] = useState(true);
  const [diagIssues, setDiagIssues] = useState<{ id: string; title: string; advice: string }[] | null>(null);
  const diagnosingRef = useRef(false);
  const logContainerRef = useRef<HTMLPreElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (q && !entry.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [logs, levelFilter, deferredQuery]);
  const visibleLogs = useMemo(() => filtered.slice(-400), [filtered]);

  useEffect(() => {
    if (!autoScroll) return;
    const rafId = window.requestAnimationFrame(() => {
      const el = logContainerRef.current;
      if (el) {
        const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (dist <= 160) {
          el.scrollTop = el.scrollHeight;
        }
      } else {
        bottomRef.current?.scrollIntoView({ behavior: 'auto' });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [visibleLogs[visibleLogs.length - 1]?.id, visibleLogs.length, autoScroll]);

  const handleCopy = async () => {
    const raw = filtered.map((l) => `[${l.time}] [${l.level}] ${l.text}`).join('\n');
    try {
      await navigator.clipboard.writeText(raw);
      toast.success(tr(lang, { ru: 'Логи скопированы', uk: 'Логи скопійовано', en: 'Logs copied' }));
    } catch {
      toast.error(tr(lang, { ru: 'Не удалось скопировать', uk: 'Не вдалося скопіювати', en: 'Copy failed' }));
    }
  };

  const handleDiagnose = async () => {
    if (diagnosingRef.current) return;
    diagnosingRef.current = true;
    const rawLogs = logs.map((l) => `[${l.time}] [${l.level}] ${l.text}`).join('\n');
    try {
      const res = await window.obsidianAPI?.tools?.diagnoseCrash?.({
        instanceDir: activeInstanceDir,
        rawLogs
      });
      if (!res) {
        toast.info(tr(lang, { ru: 'Диагностика доступна только в приложении Reit Launcher', uk: 'Діагностика доступна лише у додатку Reit Launcher', en: 'Diagnostics require desktop launcher' }));
        return;
      }
      const list = (res.issues || []).map((iss) => ({
        id: iss.id,
        title: tr(lang, { ru: iss.titleRu, uk: iss.titleUk, en: iss.titleEn }),
        advice: tr(lang, { ru: iss.adviceRu, uk: iss.adviceUk, en: iss.adviceEn })
      }));
      setDiagIssues(list);
      if (list.length === 0) {
        toast.success(tr(lang, { ru: 'Ошибок и причин вылетов не обнаружено', uk: 'Помилок та причин вильотів не знайдено', en: 'No crash causes detected' }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Diagnostics failed');
    } finally {
      diagnosingRef.current = false;
    }
  };

  return (
    <div className="view-container">
      <header className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'consoleTitle')}</h1>
          <p className="page-subtitle">{t(lang, 'consoleSubtitle')}</p>
        </div>

        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={handleDiagnose}>
            <Stethoscope size={14} style={{ color: 'var(--lime)' }} />
            <span>{tr(lang, { ru: 'Диагностика вылетов', uk: 'Діагностика вильотів', en: 'Diagnose Crashes' })}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleCopy}>
            <Copy size={14} />
            <span>{t(lang, 'copyLogs')}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClearLogs}>
            <Trash2 size={14} />
            <span>{t(lang, 'clearLogs')}</span>
          </button>
        </div>
      </header>

      {diagIssues && diagIssues.length > 0 && (
        <section className="panel" style={{ borderColor: 'var(--lime-border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 13.5 }}>
              {tr(lang, { ru: 'Результаты диагностики вылетов', uk: 'Результати діагностики вильотів', en: 'Crash Diagnostics' })}
            </strong>
            <button type="button" className="btn btn-ghost" style={{ height: 24, fontSize: 12 }} onClick={() => setDiagIssues(null)}>✕</button>
          </div>
          {diagIssues.map((iss) => (
            <div key={iss.id} className="empty-state-box" style={{ padding: '8px 12px', borderColor: 'var(--warning)' }}>
              <div style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--warning)' }}>{iss.title}</div>
              <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{iss.advice}</div>
            </div>
          ))}
        </section>
      )}

      <div className="toolbar">
        <div className="search-box">
          <Search size={15} className="search-icon" />
          <input
            type="text"
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr(lang, { ru: 'Фильтр по тексту лога…', uk: 'Фільтр за текстом логу…', en: 'Filter log text…' })}
            aria-label="Filter logs"
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 13,
              color: 'var(--ink-secondary)',
              cursor: 'pointer'
            }}
          >
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
            />
            <span>{tr(lang, { ru: 'Автопрокрутка', uk: 'Автопрокрутка', en: 'Auto-scroll' })}</span>
          </label>

          <div className="segmented">
            {(['ALL', 'INFO', 'WARN', 'ERROR'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                className={`seg-btn ${levelFilter === lvl ? 'active' : ''}`}
                onClick={() => setLevelFilter(lvl)}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>
      </div>

      <section className="console-surface" aria-label="JVM console output">
        <pre ref={logContainerRef} className="console-logs">
          {filtered.length === 0 ? (
            <span style={{ color: 'var(--ink-muted)' }}>
              {tr(lang, {
                ru: 'Вывод пуст. Запустите профиль, чтобы увидеть события JVM.',
                uk: 'Вивід порожній. Запустіть профіль, щоб побачити події JVM.',
                en: 'Output is empty. Launch a profile to stream JVM events.'
              })}
            </span>
          ) : (
            <>
              {filtered.length > 400 && (
                <div className="log-line" style={{ color: 'var(--ink-muted)', fontStyle: 'italic' }}>
                  {tr(lang, {
                    ru: `…показаны последние 400 из ${filtered.length} строк (все попадут в копирование/диагностику)`,
                    uk: `…показано останні 400 з ${filtered.length} рядків (усі потраплять у копіювання/діагностику)`,
                    en: `…showing last 400 of ${filtered.length} lines (all included in copy/diagnostics)`
                  })}
                </div>
              )}
              {visibleLogs.map((line) => (
                <div key={line.id} className="log-line">
                  <span className="log-time tabular">{line.time}</span>
                  <span className={`log-lvl ${line.level}`}>{line.level}</span>
                  <span>{line.text}</span>
                </div>
              ))}
            </>
          )}
          <div ref={bottomRef} />
        </pre>
      </section>
    </div>
  );
};
