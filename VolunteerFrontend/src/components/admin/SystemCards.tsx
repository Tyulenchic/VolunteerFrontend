import { useState } from 'react';
import { systemApi, type RepairStepDto, type SystemStatusDto } from '../../api/system';
import { useNotification } from '../../context/NotificationContext';
import { adminErrorMessage } from '../../utils/adminErrors';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { useConfirm } from '../ui/ConfirmDialog';

/** Что делать, когда сайт не открывается совсем и кнопка на этой странице недоступна. */
export function EmergencyHelp({ url }: { url: string | null }) {
  return (
    <div className="text-sm text-ink-500 space-y-1">
      <p className="font-medium text-ink-900">Если сайт не открывается совсем</p>
      {url ? (
        <p>Откройте <a href={url} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">{url}</a> и введите ключ починки (CRON_TOKEN из настроек сервера). Сохраните этот адрес в закладки заранее.</p>
      ) : (
        <p>Откройте адрес сервера с окончанием <code>/repair.php</code> и введите ключ починки (CRON_TOKEN из настроек сервера). Если ключ не задан, страница не откроется — обратитесь к разработчику.</p>
      )}
      <p>Если и она не открывается, не работает сам сервер: напишите в поддержку хостинга.</p>
    </div>
  );
}

export function RepairCard({ emergencyUrl, onDone }: { emergencyUrl: string | null; onDone: () => Promise<void> | void }) {
  const { notify } = useNotification();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<RepairStepDto[] | null>(null);

  const repair = async () => {
    const agreed = await confirm({
      title: 'Починить сайт',
      message: 'Будут проверены база и диск, повторно отправлены зависшие письма, выполнены фоновые задачи и очищен кэш. Данные не удаляются. Несколько секунд сайт может отвечать медленнее.',
      confirmLabel: 'Починить', danger: false,
    });
    if (!agreed) return;
    setBusy(true); setSteps(null);
    try {
      const result = await systemApi.repair();
      setSteps(result);
      notify(result.every(s => s.ok) ? 'Починка завершена' : 'Починка завершена, но не всё получилось', result.every(s => s.ok) ? 'success' : 'error');
      await onDone();
    } catch (err) {
      notify(adminErrorMessage(err, 'Починка не запустилась. Откройте страницу аварийной починки.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Сайт тормозит или показывает ошибки?" action={<Button loading={busy} onClick={repair}><i className="fas fa-wrench" aria-hidden /> Починить сайт</Button>} />
      <div className="px-5 py-4 space-y-4">
        <p className="text-sm text-ink-500">Кнопка делает всё, что безопасно сделать без разработчика. Она помогает, когда зависли письма и фоновые задачи, посетители получают «слишком много запросов» или после обновления часть страниц отвечает ошибкой. Мощности серверу она не добавляет: если посетителей слишком много, подождите или обратитесь на хостинг.</p>
        {steps && (
          <ul aria-label="Результат починки" className="space-y-2">
            {steps.map(step => (
              <li key={step.key} className="flex gap-2 text-sm">
                <i className={`fas ${step.ok ? 'fa-circle-check text-success-700' : 'fa-circle-xmark text-danger-700'} mt-0.5`} aria-hidden />
                <span><span className="font-medium text-ink-900">{step.title}{step.ok ? '' : ' — не получилось'}.</span> <span className="text-ink-500">{step.message}</span></span>
              </li>
            ))}
          </ul>
        )}
        <EmergencyHelp url={emergencyUrl} />
      </div>
    </Card>
  );
}

export function SiteOverview({ site }: { site: SystemStatusDto['site'] }) {
  const tiles: [string, number | string, string][] = [
    ['Пользователи', site.users, `волонтёров ${site.volunteers}, организаторов ${site.organizers}, админов ${site.admins}`],
    ['Новые за неделю', site.newUsersThisWeek, `заблокировано всего ${site.blockedUsers}`],
    ['Мероприятия', site.publishedEvents, `опубликовано; черновиков ${site.draftEvents}, завершено ${site.completedEvents}`],
    ['Заявки на участие', site.pendingApplications, 'ждут решения'],
    ['Заявки на помощь', site.newHelpRequests, `новых; в работе ${site.helpRequestsInWork}`],
    ['Отчёты по задачам', site.tasksToReview, `ждут проверки; принято ${site.confirmedHours} ч`],
    ['Организации', site.organizations, 'действующих'],
  ];
  return (
    <section aria-labelledby="overview-title" className="space-y-3">
      <h2 id="overview-title" className="section-title">О сайте</h2>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {tiles.map(([label, value, hint]) => (
          <Card key={label} className="p-4">
            <p className="text-[13px] font-medium text-ink-500">{label}</p>
            <p className="text-2xl font-bold text-ink-900 mt-1">{value}</p>
            <p className="meta mt-0.5">{hint}</p>
          </Card>
        ))}
      </div>
    </section>
  );
}
