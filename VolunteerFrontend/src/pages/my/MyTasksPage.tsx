import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { myCoordinationApi } from '../../api/coordination';
import { Card } from '../../components/ui/Card';
import { PublicEmpty, PublicError } from '../../components/PublicStates';
import { LoadingState } from '../../components/ui/PageStates';
import { PublicStatus } from '../../components/PublicStatus';
import type { MyWork } from '../../types/coordination';
import { adminErrorMessage } from '../../utils/adminErrors';
import { TASK_LIFECYCLE_LOOK, formatDateTime, placeOf } from '../../utils/coordination';

/** Личные задачи волонтёра на мероприятиях и его команды. Черновики задач волонтёр не видит. */
export function MyTasksPage() {
  const [work, setWork] = useState<MyWork | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setWork(await myCoordinationApi.work());
    } catch (err) {
      setError(adminErrorMessage(err, 'Не удалось загрузить задачи.'));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Задачи, с которых волонтёра сняли, — уже не его: показываем только текущие.
  const tasks = work?.tasks.filter(t => !t.removed) ?? [];

  return (
    <div className="wrap py-8 sm:py-12 space-y-8">
      <header className="space-y-2">
        <h1 className="vol-h1">Мои задачи</h1>
        <p className="vol-lead">Что вам поручено на мероприятиях и в каких вы командах.</p>
      </header>

      {error ? <PublicError message={error} onRetry={load} /> : !work ? <LoadingState /> : (
        <>
          <section aria-labelledby="tasks-title" className="space-y-4">
            <h2 id="tasks-title" className="vol-h2">Задачи</h2>
            {tasks.length === 0 ? (
              <PublicEmpty icon="fa-list-check" title="Задач пока нет" hint="Они появятся, когда организатор распределит участников мероприятия." />
            ) : tasks.map(t => {
              const look = t.taskStatus ? TASK_LIFECYCLE_LOOK[t.taskStatus] : null;
              return (
                <Card key={t.id} tone="public" padding="md" as="article" className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="vol-h3">{t.title}</h3>
                      <p className="vol-meta">
                        <Link to={`/events/${t.eventId}`} className="underline">{t.eventTitle}</Link>
                        {t.direction && <> · {t.direction}</>}
                        {placeOf(t) && <> · {placeOf(t)}</>}
                        {t.teamName && <> · команда «{t.teamName}»</>}
                        {t.responsibleName && <> · ответственный: {t.responsibleName}</>}
                        {t.startsAt && <> · начало {formatDateTime(t.startsAt)}</>}
                        {t.dueAt && <> · срок {formatDateTime(t.dueAt)}</>}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {look && <PublicStatus tone={look.tone}>{look.label}</PublicStatus>}
                      {t.overdue && <PublicStatus tone="error">Просрочена</PublicStatus>}
                    </div>
                  </div>
                  {t.description && <p className="vol-text-sm whitespace-pre-line">{t.description}</p>}
                </Card>
              );
            })}
          </section>

          {work.teams.length > 0 && (
            <section aria-labelledby="teams-title" className="space-y-4">
              <h2 id="teams-title" className="vol-h2">Мои команды</h2>
              <div className="grid sm:grid-cols-2 gap-4">
                {work.teams.map(team => (
                  <Card key={team.id} tone="public" padding="md">
                    <h3 className="vol-h3">{team.name}</h3>
                    <p className="vol-meta">{team.eventTitle}{team.direction && <> · {team.direction}</>}</p>
                    <p className="vol-text-sm mt-2">{team.isLeader ? 'Вы — ответственный за команду.' : `Ответственный: ${team.leaderName ?? 'не назначен'}`}</p>
                    <p className="vol-text-sm">Участники: {team.members.join(', ') || 'пока никого'}</p>
                  </Card>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
