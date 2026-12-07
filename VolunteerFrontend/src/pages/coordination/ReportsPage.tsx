import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { coordinationApi, type ExportFormat, type ReportFilter } from '../../api/coordination';
import { Card, CardHeader } from '../../components/ui/Card';
import { Field, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/PageStates';
import { useNotification } from '../../context/NotificationContext';
import { useLatestRequest } from '../../hooks/useListHelpers';
import type { ReportData } from '../../types/coordination';
import { adminErrorMessage } from '../../utils/adminErrors';
import { formatDate, formatHours } from '../../utils/coordination';
import { ExportButtons } from './ExportButtons';
import { useCoordinatorOrganizations } from './useCoordinatorOrganizations';

/** Отчёты и статистика по мероприятиям, волонтёрам и направлениям за период. */
export function ReportsPage() {
  const { notify } = useNotification();
  const begin = useLatestRequest();
  const orgs = useCoordinatorOrganizations();
  const [filter, setFilter] = useState<ReportFilter>({});
  const [report, setReport] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invalid = !!filter.from && !!filter.to && filter.from > filter.to;

  const load = useCallback(async () => {
    if (invalid) return;
    const isCurrent = begin();
    setError(null);
    try {
      const data = await coordinationApi.report(filter);
      if (isCurrent()) setReport(data);
    } catch (err) {
      if (isCurrent()) setError(adminErrorMessage(err, 'Не удалось построить отчёт.'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);
  useEffect(() => { void load(); }, [load]);

  const exportReport = async (format: ExportFormat) => {
    try {
      await coordinationApi.exportReport(format, filter);
    } catch (err) {
      notify(adminErrorMessage(err, 'Не удалось выгрузить отчёт.'), 'error');
    }
  };

  const tiles: [string, string, string][] = report ? [
    ['Мероприятий', String(report.events.total), `завершено ${report.events.completed}, отменено ${report.events.cancelled}`],
    ['Волонтёров участвовало', String(report.volunteers), `заявок ${report.applications.total}, одобрено ${report.applications.accepted}`],
    ['Отработано', formatHours(report.hours.confirmed), `на проверке ${formatHours(report.hours.pending)}`],
    ['Задач выполнено', `${report.tasks.done} из ${report.tasks.total}`, `просрочено ${report.tasks.overdue}`],
    ['Ресурсы обеспечены', `${report.resources.fulfilled} из ${report.resources.total}`, 'позиций потребностей'],
    ['Заявки на помощь', String(report.helpRequests.total), `выполнено ${report.helpRequests.completed}, новых ${report.helpRequests.new}`],
  ] : [];

  return (
    <div className="space-y-5">
      <PageHeader title="Отчёты и статистика" description="Отбор по дате начала мероприятия и по организации." actions={<ExportButtons onExport={exportReport} />} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="С даты"><input type="date" className="px-3 py-2 text-sm" value={filter.from ?? ''} onChange={e => setFilter(f => ({ ...f, from: e.target.value || undefined }))} /></Field>
        <Field label="По дату"><input type="date" className="px-3 py-2 text-sm" value={filter.to ?? ''} onChange={e => setFilter(f => ({ ...f, to: e.target.value || undefined }))} /></Field>
        {orgs.length > 1 && (
          <Select label="Организация" value={filter.organizationId ?? ''} onChange={e => setFilter(f => ({ ...f, organizationId: e.target.value || undefined }))}>
            <option value="">Все организации</option>
            {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        )}
      </div>
      {invalid && <p role="alert" className="text-sm text-danger-700">Начало периода должно быть раньше его конца.</p>}

      {error ? <ErrorState message={error} onRetry={load} /> : !report ? <LoadingState /> : (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {tiles.map(([label, value, hint]) => (
              <Card key={label} className="p-5">
                <p className="text-[13px] font-medium text-ink-500">{label}</p>
                <p className="text-3xl font-bold text-ink-900 mt-2">{value}</p>
                <p className="meta mt-1">{hint}</p>
              </Card>
            ))}
          </div>
          <Table title="По мероприятиям" head={['Мероприятие', 'Дата', 'Участников', 'Присутствовали', 'Задачи', 'Часов', 'Ресурсы']}
            rows={report.byEvent.map(e => [e.eventId, e.title, formatDate(e.startsAt), e.participants, e.attended, `${e.tasksDone} из ${e.tasks}`, formatHours(e.hours), `${e.needsFulfilled} из ${e.needs}`])} />
          <Table title="По волонтёрам" head={['Волонтёр', 'Мероприятий', 'Присутствовал(а)', 'Задач выполнено', 'Часов']}
            rows={report.byVolunteer.map(v => [v.userId, v.name, v.events, v.attended, v.tasksDone, formatHours(v.hours)])} />
          <Table title="По направлениям деятельности" head={['Направление', 'Задач', 'Выполнено', 'Часов']}
            rows={report.byDirection.map(d => [d.direction, d.direction, d.tasks, d.tasksDone, formatHours(d.hours)])} />
        </>
      )}
    </div>
  );
}

/** Первый элемент строки — ключ, остальные — ячейки. */
function Table({ title, head, rows }: { title: string; head: string[]; rows: [string, ...ReactNode[]][] }) {
  return (
    <Card>
      <CardHeader title={title} />
      {rows.length === 0 ? <p className="px-5 py-4 meta">Нет данных за выбранный период.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label={title}>
            <thead className="text-left meta"><tr>{head.map(h => <th key={h} scope="col" className="px-4 py-2.5 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map(([key, ...cells]) => <tr key={key}>{cells.map((c, i) => <td key={i} className="px-4 py-2.5">{c}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
