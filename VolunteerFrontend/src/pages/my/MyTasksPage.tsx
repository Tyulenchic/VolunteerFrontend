import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { myCoordinationApi } from '../../api/coordination';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PublicEmpty, PublicError } from '../../components/PublicStates';
import { LoadingState } from '../../components/ui/PageStates';
import { PublicStatus } from '../../components/PublicStatus';
import { useNotification } from '../../context/NotificationContext';
import type { MyTask, MyWork } from '../../types/coordination';
import { adminErrorMessage } from '../../utils/adminErrors';
import { ASSIGNMENT_LOOK, formatDateTime, formatHours, parseHours } from '../../utils/coordination';

const control = 'w-full px-3.5 py-2.5 text-body-sm bg-vol-surface border border-vol-ctrl rounded-control focus:ring-2 focus:ring-primary/40 focus:border-primary outline-none';

/** Личные задачи волонтёра: взять в работу, отчитаться о времени, увидеть засчитанные часы и свои команды. */
export function MyTasksPage() {
  const { notify } = useNotification();
  const [work, setWork] = useState<MyWork | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<MyTask | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setWork(await myCoordinationApi.work());
    } catch (err) {
      setError(adminErrorMessage(err, 'Не удалось загрузить задачи.'));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const start = async (task: MyTask) => {
    try {
      await myCoordinationApi.start(task.id);
      notify('Задача в работе');
    } catch (err) {
      notify(adminErrorMessage(err, 'Не удалось взять задачу в работу.'), 'error');
    }
    await load();
  };

  return (
    <div className="wrap py-8 sm:py-12 space-y-8">
      <header className="space-y-2">
        <h1 className="vol-h1">Мои задачи</h1>
        <p className="vol-lead">Что вам поручено на мероприятиях, сколько часов уже засчитано и в каких вы командах.</p>
      </header>

      {error ? <PublicError message={error} onRetry={load} /> : !work ? <LoadingState /> : (
        <>
          <div className="grid sm:grid-cols-3 gap-4">
            {[
              ['Засчитано', formatHours(work.confirmedHours)],
              ['Ждёт проверки', formatHours(work.pendingHours)],
              ['Задач', String(work.tasks.length)],
            ].map(([label, value]) => (
              <Card key={label} tone="public" padding="md">
                <p className="vol-meta">{label}</p>
                <p className="text-h3 font-bold text-vol-head">{value}</p>
              </Card>
            ))}
          </div>

          <section aria-labelledby="tasks-title" className="space-y-4">
            <h2 id="tasks-title" className="vol-h2">Задачи</h2>
            {work.tasks.length === 0 ? (
              <PublicEmpty icon="fa-list-check" title="Задач пока нет" hint="Они появятся, когда координатор распределит участников мероприятия." />
            ) : work.tasks.map(t => (
              <Card key={t.id} tone="public" padding="md" as="article" className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="vol-h3">{t.title}</h3>
                    <p className="vol-meta">
                      <Link to={`/events/${t.eventId}`} className="underline">{t.eventTitle}</Link>
                      {t.direction && <> · {t.direction}</>}
                      {t.teamName && <> · команда «{t.teamName}»</>}
                      {t.responsibleName && <> · ответственный: {t.responsibleName}</>}
                      {t.dueAt && <> · срок {formatDateTime(t.dueAt)}</>}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <PublicStatus tone={ASSIGNMENT_LOOK[t.status].tone}>{ASSIGNMENT_LOOK[t.status].label}</PublicStatus>
                    {t.overdue && <PublicStatus tone="error">Просрочена</PublicStatus>}
                  </div>
                </div>
                {t.description && <p className="vol-text-sm whitespace-pre-line">{t.description}</p>}
                {t.reviewComment && <p className="vol-text-sm">Комментарий координатора: {t.reviewComment}</p>}
                {t.status === 'Submitted' && t.reportedHours !== null && <p className="vol-meta">Отправлено на проверку: {formatHours(t.reportedHours)}</p>}
                {t.status === 'Accepted' && t.confirmedHours !== null && <p className="vol-meta">Засчитано: {formatHours(t.confirmedHours)}</p>}
                {t.open && t.status !== 'Accepted' && t.status !== 'Submitted' && (
                  <div className="flex flex-wrap gap-2">
                    {(t.status === 'Assigned' || t.status === 'Returned') && <Button variant="secondary" onClick={() => start(t)}>Взять в работу</Button>}
                    <Button onClick={() => setReporting(t)}>Отчитаться</Button>
                  </div>
                )}
              </Card>
            ))}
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

      {reporting && <ReportDialog task={reporting} onClose={() => setReporting(null)} onDone={async () => { setReporting(null); await load(); }} />}
    </div>
  );
}

function ReportDialog({ task, onClose, onDone }: { task: MyTask; onClose: () => void; onDone: () => Promise<void> }) {
  const { notify } = useNotification();
  const [hours, setHours] = useState('');
  const [report, setReport] = useState('');
  const [busy, setBusy] = useState(false);
  const value = parseHours(hours);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (value === null || busy) return;
    setBusy(true);
    try {
      await myCoordinationApi.submit(task.id, value, report);
      notify('Отчёт отправлен на проверку');
      await onDone();
    } catch (err) {
      notify(adminErrorMessage(err, 'Не удалось отправить отчёт.'), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Отчёт по задаче" maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4">
        <p className="vol-text-sm">{task.title}</p>
        <label className="block text-ctrl font-medium">
          Отработано часов
          <input inputMode="decimal" className={`${control} mt-1.5`} value={hours} onChange={e => setHours(e.target.value)} placeholder="Например, 2,5" />
        </label>
        {hours.trim() !== '' && value === null && <p role="alert" className="text-meta text-danger-700">Укажите число от 0,1 до 200.</p>}
        <label className="block text-ctrl font-medium">
          Что сделано (необязательно)
          <textarea className={`${control} mt-1.5`} rows={3} maxLength={1000} value={report} onChange={e => setReport(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Отмена</Button>
          <Button type="submit" loading={busy} disabled={value === null}>Отправить</Button>
        </div>
      </form>
    </Modal>
  );
}
