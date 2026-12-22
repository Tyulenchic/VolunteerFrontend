import { useCallback, useEffect, useState } from 'react';
import { databaseApi, isDbAccessRequired, type IntegrityCheck } from '../../../api/databaseBrowser';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { ErrorState } from '../../../components/ui/PageStates';
import { ListSkeleton } from '../../../components/ui/Skeleton';
import { StatusBadge } from '../../../components/ui/StatusBadge';

const TONE = { ok: 'success', warning: 'warning', error: 'error' } as const;

/** Проверка целостности данных пользователей: только показывает проблемы, ничего не исправляет сама. */
export function IntegritySection({ onAccessLost }: { onAccessLost: () => void }) {
  const [checks, setChecks] = useState<IntegrityCheck[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setFailed(false);
    try {
      setChecks(await databaseApi.integrity());
    } catch (err) {
      if (isDbAccessRequired(err)) onAccessLost(); else setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [onAccessLost]);

  useEffect(() => { void load(); }, [load]);

  if (failed) return <Card><ErrorState message="Не удалось выполнить проверку" onRetry={load} /></Card>;
  if (!checks) return <Card><ListSkeleton rows={6} /></Card>;

  const problems = checks.filter(c => c.severity !== 'ok').length;
  return (
    <Card padding="md" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink-900">Проверка целостности</h2>
          <p className="meta mt-1">{problems === 0 ? 'Проблем не найдено.' : `Найдено проблем: ${problems}. Сайт ничего не исправляет сам — подсказки ниже.`}</p>
        </div>
        <Button variant="secondary" size="sm" loading={busy} onClick={() => void load()}><i className="fas fa-rotate" aria-hidden />Проверить снова</Button>
      </div>
      <ul className="divide-y divide-line">
        {checks.map(c => (
          <li key={c.key} className="py-3 space-y-1">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-ink-900">{c.title}</span>
              <StatusBadge tone={TONE[c.severity]}>{c.severity === 'ok' ? 'В порядке' : c.count}</StatusBadge>
            </div>
            {c.severity !== 'ok' && (
              <>
                <p className="meta">{c.hint}</p>
                {c.examples.length > 0 && (
                  <ul className="text-xs pl-4 list-disc text-ink-700 mono">
                    {c.examples.map(e => <li key={e}>{e}</li>)}
                    {c.count > c.examples.length && <li className="list-none meta">…и ещё {c.count - c.examples.length}</li>}
                  </ul>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
