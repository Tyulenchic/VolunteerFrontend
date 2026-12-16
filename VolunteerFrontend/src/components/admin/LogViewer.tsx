import { useCallback, useEffect, useRef, useState, type UIEvent } from 'react';
import { systemApi, type LogEntryDto, type LogKind } from '../../api/system';
import { adminErrorMessage } from '../../utils/adminErrors';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Segmented } from '../ui/Segmented';

export const LOG_PORTION = 20;
/** За сколько пикселей до конца списка начинать подгружать следующую порцию. */
const NEAR_END_PX = 80;

const when = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('ru-RU');
};

/** Журнал в окне фиксированной высоты: прокрутка до конца подгружает следующую порцию. */
export function LogViewer({ errorsToday, slowToday }: { errorsToday: number; slowToday: number }) {
  const [kind, setKind] = useState<LogKind>('errors');
  const [items, setItems] = useState<LogEntryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Ответ на прежний отбор не должен смешаться с новым; пока порция в пути, вторая не запрашивается.
  const request = useRef(0);
  const busy = useRef(false);

  const load = useCallback(async (from: number, wanted: LogKind) => {
    const id = ++request.current;
    busy.current = true;
    setLoading(true); setError(null);
    try {
      const page = await systemApi.getLog(wanted, from, LOG_PORTION);
      if (id !== request.current) return;
      setItems(previous => (from === 0 ? page.items : [...previous, ...page.items]));
      setTotal(page.total);
    } catch (err) {
      if (id === request.current) setError(adminErrorMessage(err, 'Не удалось прочитать журнал.'));
    } finally {
      if (id === request.current) { busy.current = false; setLoading(false); }
    }
  }, []);

  useEffect(() => {
    setItems([]); setTotal(0);
    void load(0, kind);
  }, [kind, load]);

  const more = items.length < total;
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const box = e.currentTarget;
    if (more && !busy.current && box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END_PX) void load(items.length, kind);
  };

  return (
    <Card>
      <CardHeader title="Журнал API" action={<Button size="sm" variant="secondary" onClick={() => load(0, kind)} disabled={loading}>Обновить журнал</Button>} />
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-line">
        <Segmented<LogKind> label="Какие записи" value={kind} onChange={setKind} options={[
          { value: 'errors', label: `Ошибки${errorsToday ? ` (сегодня ${errorsToday})` : ''}` },
          { value: 'slow', label: `Медленные запросы${slowToday ? ` (сегодня ${slowToday})` : ''}` },
          { value: 'all', label: 'Всё с предупреждениями' },
        ]} />
        <span className="meta">Показано {items.length} из {total}</span>
      </div>
      <div tabIndex={0} role="log" aria-label="Записи журнала" aria-busy={loading} onScroll={onScroll} className="max-h-[28rem] overflow-y-auto scroll-soft">
        <ul className="divide-y divide-line">
          {items.map((entry, i) => (
            <li key={i} className="px-5 py-2.5 text-sm">
              <p className="text-ink-900 break-words font-mono text-[12.5px]">{entry.message}</p>
              <p className="meta">{when(entry.at)} · {entry.level}{entry.traceId && ` · код ${entry.traceId}`}</p>
            </li>
          ))}
        </ul>
        {!loading && !error && total === 0 && <p className="px-5 py-6 meta text-center">Таких записей нет.</p>}
        {loading && <p role="status" className="px-5 py-4 meta text-center">Загружается…</p>}
        {error && <p role="alert" className="px-5 py-4 text-sm text-danger-700 text-center">{error}</p>}
        {!loading && more && (
          <div className="flex justify-center py-3"><Button size="sm" variant="secondary" onClick={() => load(items.length, kind)}>Показать ещё</Button></div>
        )}
      </div>
    </Card>
  );
}
