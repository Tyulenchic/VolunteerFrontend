import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { coordinationApi, type ExportFormat } from '../../api/coordination';
import { Modal } from '../../components/Modal';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ColumnsToggle } from '../../components/ui/ColumnsToggle';
import { SearchInput, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/PageStates';
import { Pagination } from '../../components/ui/Pagination';
import { ListSkeleton } from '../../components/ui/Skeleton';
import { useNotification } from '../../context/NotificationContext';
import { useHiddenColumns, type ColumnDef } from '../../hooks/useHiddenColumns';
import { useDebounced, useLatestRequest, usePaging } from '../../hooks/useListHelpers';
import type { Volunteer, VolunteerDetail } from '../../types/coordination';
import { adminErrorMessage } from '../../utils/adminErrors';
import { ASSIGNMENT_LOOK, formatDate, formatHours } from '../../utils/coordination';
import { ExportButtons } from './ExportButtons';
import { useCoordinatorOrganizations } from './useCoordinatorOrganizations';

const TAKE = 20;

const COLUMNS: ColumnDef[] = [
  { key: 'name', label: 'Волонтёр' },
  { key: 'contacts', label: 'Контакты' },
  { key: 'organizations', label: 'Организации' },
  { key: 'applications', label: 'Заявок' },
  { key: 'attended', label: 'Участий' },
  { key: 'tasks', label: 'Задач' },
  { key: 'hours', label: 'Часов' },
];

/** База волонтёров координатора: контакты, организации, участие и отработанные часы. */
export function VolunteerBasePage() {
  const { notify } = useNotification();
  const begin = useLatestRequest();
  const orgs = useCoordinatorOrganizations();
  const [search, setSearch] = useState('');
  const query = useDebounced(search);
  const [organizationId, setOrganizationId] = useState('');
  const [skip, setSkip] = usePaging(`${query}|${organizationId}`);
  const [items, setItems] = useState<Volunteer[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Volunteer | null>(null);
  const cols = useHiddenColumns('volunteerBase', COLUMNS);
  const { shown } = cols;

  const load = useCallback(async () => {
    const isCurrent = begin();
    setError(null);
    try {
      const page = await coordinationApi.volunteers({ search: query, organizationId, skip, take: TAKE });
      if (!isCurrent()) return;
      setItems(page.items); setTotal(page.totalCount);
    } catch (err) {
      if (isCurrent()) setError(adminErrorMessage(err, 'Не удалось загрузить базу волонтёров.'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, organizationId, skip]);
  useEffect(() => { void load(); }, [load]);

  const exportList = async (format: ExportFormat) => {
    try {
      await coordinationApi.exportVolunteers(format, { search: query, organizationId });
    } catch (err) {
      notify(adminErrorMessage(err, 'Не удалось выгрузить файл.'), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="База волонтёров" description="Участники ваших мероприятий и организаций. В файле выгрузки есть персональные данные."
        actions={<ExportButtons onExport={exportList} />} />
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput label="Поиск волонтёра" placeholder="ФИО, e-mail, телефон или город" value={search} onChange={setSearch} />
        {orgs.length > 1 && (
          <Select label="Организация" value={organizationId} onChange={e => setOrganizationId(e.target.value)}>
            <option value="">Все организации</option>
            {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        )}
        <div className="ml-auto"><ColumnsToggle state={cols} /></div>
      </div>

      {error ? <ErrorState message={error} onRetry={load} />
        : !items ? <ListSkeleton />
        : items.length === 0 ? <EmptyState icon="fa-users" title="Никого не найдено" />
        : (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left meta">
                <tr>
                  {COLUMNS.filter(c => shown(c.key)).map(c => <th key={c.key} scope="col" className="px-4 py-3 font-medium">{c.label}</th>)}
                  <th scope="col" className="px-4 py-3 w-px"><span className="sr-only">Действия</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {items.map(v => (
                  <tr key={v.userId}>
                    {shown('name') && (
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={v.name} thumb={v.avatarThumbnailUrl} size="sm" />
                          <div className="min-w-0">
                            <Link to={`/users/${v.userId}`} className="font-medium text-ink-900 hover:underline no-underline">{v.name}</Link>
                            {v.city && <span className="block meta">{v.city}</span>}
                          </div>
                        </div>
                      </td>
                    )}
                    {shown('contacts') && <td className="px-4 py-3"><a href={`mailto:${v.email}`} className="hover:underline">{v.email}</a>{v.phone && <span className="block meta">{v.phone}</span>}</td>}
                    {shown('organizations') && <td className="px-4 py-3">{v.organizations.join(', ') || '—'}</td>}
                    {shown('applications') && <td className="px-4 py-3">{v.applications}</td>}
                    {shown('attended') && <td className="px-4 py-3">{v.attended}</td>}
                    {shown('tasks') && <td className="px-4 py-3">{v.tasksDone}</td>}
                    {shown('hours') && <td className="px-4 py-3 whitespace-nowrap">{formatHours(v.hours)}</td>}
                    <td className="px-4 py-3 w-px text-right whitespace-nowrap"><Button size="sm" variant="secondary" onClick={() => setOpened(v)}>История</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      {total > TAKE && <Pagination skip={skip} take={TAKE} total={total} onChange={setSkip} />}
      {opened && <History volunteer={opened} onClose={() => setOpened(null)} />}
    </div>
  );
}

function History({ volunteer, onClose }: { volunteer: Volunteer; onClose: () => void }) {
  const [detail, setDetail] = useState<VolunteerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    coordinationApi.volunteer(volunteer.userId).then(setDetail).catch(err => setError(adminErrorMessage(err, 'Не удалось загрузить историю.')));
  }, [volunteer.userId]);

  return (
    <Modal isOpen onClose={onClose} title={`История участия: ${volunteer.name}`} maxWidth="max-w-2xl">
      {error ? <p role="alert" className="text-sm text-danger-700">{error}</p> : !detail ? <LoadingState /> : (
        <div className="space-y-5 text-sm">
          <section>
            <h4 className="card-title mb-2">Мероприятия</h4>
            {detail.history.length === 0 ? <p className="meta">Заявок на мероприятия нет.</p> : (
              <ul className="divide-y divide-line">
                {detail.history.map(h => (
                  <li key={h.eventId} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="text-ink-900">{h.title}</span>
                    <span className="meta">{formatDate(h.startsAt)} · {PARTICIPATION[h.status] ?? h.status} · {formatHours(h.hours)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h4 className="card-title mb-2">Задачи</h4>
            {detail.tasks.length === 0 ? <p className="meta">Задач не было.</p> : (
              <ul className="divide-y divide-line">
                {detail.tasks.map((t, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="text-ink-900">{t.title} <span className="meta">«{t.eventTitle}»</span></span>
                    <span className="meta">{ASSIGNMENT_LOOK[t.status].label}{t.hours !== null && ` · ${formatHours(t.hours)}`}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}

const PARTICIPATION: Record<string, string> = {
  Pending: 'ждёт решения', Approved: 'одобрена', Rejected: 'отклонена', AttendanceConfirmed: 'присутствовал(а)', Withdrawn: 'отозвана',
};
