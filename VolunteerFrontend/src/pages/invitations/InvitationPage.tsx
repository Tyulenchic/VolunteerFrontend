import { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { invitationsApi, type Invitation } from '../../api/invitations';
import { publicEventsApi, type PublicTask } from '../../api/publicEvents';
import { EventImage } from '../../components/EventImage';
import { PublicError } from '../../components/PublicStates';
import { TaskWishList } from '../../components/afisha/TaskWishList';
import { Button } from '../../components/ui/Button';
import { LoadingState } from '../../components/ui/PageStates';
import { useNotification } from '../../context/NotificationContext';
import type { EventResponseDto } from '../../types/event';
import { adminErrorMessage } from '../../utils/adminErrors';

const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/**
 * Приглашение на мероприятие: страница мероприятия с кнопками «Принять» и «Отклонить» и галочками задач.
 * Принявший сразу становится участником и попадает на отмеченные задачи, если там есть места.
 */
export function InvitationPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { notify } = useNotification();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [event, setEvent] = useState<EventResponseDto | null>(null);
  const [tasks, setTasks] = useState<PublicTask[]>([]);
  const [tasksFailed, setTasksFailed] = useState(false);
  const [wishes, setWishes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const inv = await invitationsApi.get(id);
        // Задачи не обязательны для ответа, но молча прятать их нельзя: человек должен знать, что они есть.
        const [ev, work] = await Promise.all([publicEventsApi.getById(inv.eventId), publicEventsApi.tasks(inv.eventId).catch(() => null)]);
        if (!alive) return;
        setInvitation(inv); setEvent(ev); setTasks(work?.tasks ?? []); setTasksFailed(work === null); setWishes(inv.wishedTaskIds ?? []);
      } catch (err) {
        if (!alive) return;
        // Чужое или удалённое приглашение — 404: говорим о приглашении, а не админское «запись не найдена».
        if (axios.isAxiosError(err) && err.response?.status === 404) setError('Приглашение не найдено или больше не действует.');
        else setError(adminErrorMessage(err, 'Не удалось загрузить приглашение. Попробуйте ещё раз.'));
      }
    })();
    return () => { alive = false; };
  }, [id]);

  const answer = async (kind: 'accept' | 'decline') => {
    if (!invitation) return;
    setBusy(kind);
    try {
      if (kind === 'accept') {
        const { assignedTaskIds } = await invitationsApi.accept(invitation.id, wishes);
        const missed = wishes.length - assignedTaskIds.length;
        notify(missed > 0 ? 'Вы участник мероприятия. На некоторые задачи мест не хватило: организатор увидит ваш выбор.' : 'Вы участник мероприятия');
        navigate(`/events/${invitation.eventId}`);
      } else {
        await invitationsApi.decline(invitation.id);
        notify('Приглашение отклонено', 'info');
        setInvitation({ ...invitation, status: 'Declined' });
      }
    } catch (err) {
      notify(adminErrorMessage(err, 'Не удалось ответить на приглашение.'), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (error) return <div className="wrap py-10"><PublicError message={error} onRetry={() => window.location.reload()} /></div>;
  if (!invitation || !event) return <div className="wrap py-10"><LoadingState /></div>;
  const answered = invitation.status !== 'Pending';

  return (
    <div className="wrap py-8 sm:py-12 space-y-6 max-w-3xl">
      <header className="space-y-2">
        <p className="vol-label text-primary"><i className="fas fa-envelope-open-text mr-1.5" aria-hidden />Приглашение{invitation.invitedByName && ` от ${invitation.invitedByName}`}</p>
        <h1 className="vol-h1">{event.title}</h1>
        <p className="vol-meta">{when(event.startsAt)} · {event.location} · <Link to={`/events/${event.id}`} className="underline">страница мероприятия</Link></p>
      </header>
      <EventImage src={event.imageUrl} alt={event.title} variant="hero" />
      <div className="vol-text space-y-3 whitespace-pre-line">{event.description}</div>

      {invitation.status === 'Accepted' && <p role="status" className="vol-text font-semibold text-success-700">Вы приняли приглашение и уже участвуете.</p>}
      {invitation.status === 'Declined' && <p role="status" className="vol-text text-vol-muted">Вы отклонили приглашение. Передумали — примите его снова.</p>}

      {invitation.status !== 'Accepted' && (
        <>
          {tasksFailed && (
            <p role="alert" className="vol-text text-danger-700">
              Не удалось загрузить задачи мероприятия. Принять приглашение можно и сейчас, а задачи выбрать позже — или обновите страницу.
            </p>
          )}
          <TaskWishList tasks={tasks} selected={wishes} onChange={setWishes} />
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => answer('accept')} loading={busy === 'accept'} disabled={busy !== null}>Принять приглашение</Button>
            {!answered && <Button variant="secondary" onClick={() => answer('decline')} loading={busy === 'decline'} disabled={busy !== null}>Отклонить</Button>}
          </div>
        </>
      )}
    </div>
  );
}
