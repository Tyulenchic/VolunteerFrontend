import { useEffect, useState } from 'react';
import { publicEventsApi, type PublicEventTasks } from '../../api/publicEvents';
import { formatDateTime, placeOf } from '../../utils/coordination';

const STATUS: Record<string, string> = { InProgress: 'идёт работа', Completed: 'выполнена' };

/** Задачи мероприятия и «Что взять с собой» на его странице. Пока нет ни того ни другого — раздел не показывается. */
export function EventTasksSection({ eventId }: { eventId: string }) {
  const [data, setData] = useState<PublicEventTasks | null>(null);
  useEffect(() => {
    let alive = true;
    publicEventsApi.tasks(eventId).then(d => { if (alive) setData(d); }).catch(() => { /* раздел необязательный: без него страница работает */ });
    return () => { alive = false; };
  }, [eventId]);

  if (!data || (data.tasks.length === 0 && data.bring.length === 0)) return null;
  return (
    <section aria-labelledby="event-tasks" className="min-w-0 space-y-4">
      {data.tasks.length > 0 && (
        <div className="space-y-3">
          <h2 id="event-tasks" className="vol-h2">Задачи</h2>
          <ul className="space-y-3">
            {data.tasks.map(t => (
              <li key={t.id} className="rounded-panel border border-vol-line bg-vol-surface p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="vol-h3">{t.title}</h3>
                  <span className="vol-meta">
                    {STATUS[t.status] ?? (t.freeSeats === null ? 'нужны волонтёры' : t.freeSeats > 0 ? `свободно мест: ${t.freeSeats} из ${t.volunteersNeeded}` : 'набрано')}
                  </span>
                </div>
                <p className="vol-meta">
                  {[t.direction, placeOf(t), t.teamName && `команда «${t.teamName}»`, t.startsAt && `начало ${formatDateTime(t.startsAt)}`, t.dueAt && `срок ${formatDateTime(t.dueAt)}`].filter(Boolean).join(' · ')}
                </p>
                {t.description && <p className="vol-text-sm mt-1 whitespace-pre-line">{t.description}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.bring.length > 0 && (
        <div className="space-y-2">
          <h2 className="vol-h2" id={data.tasks.length === 0 ? 'event-tasks' : undefined}>Что взять с собой</h2>
          <ul className="list-disc pl-5 vol-text">
            {data.bring.map(b => <li key={b.id}>{b.name}{b.quantity && <span className="text-vol-muted"> — {b.quantity}</span>}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
