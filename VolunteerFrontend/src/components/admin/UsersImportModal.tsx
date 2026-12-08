import { useRef, useState, type ChangeEvent } from 'react';
import { adminApi, type UsersImportChange, type UsersImportLine, type UsersImportReport } from '../../api/admin';
import { adminErrorMessage } from '../../utils/adminErrors';
import { useNotification } from '../../context/NotificationContext';
import { Modal } from '../Modal';
import { Button } from '../ui/Button';

const MAX_BYTES = 2_000_000;

const Lines = ({ title, items, tone }: { title: string; items: UsersImportLine[]; tone: string }) => items.length === 0 ? null : (
  <section className="space-y-1">
    <h3 className={`font-semibold ${tone}`}>{title} ({items.length})</h3>
    <ul className="max-h-40 overflow-y-auto text-xs space-y-0.5 pl-4 list-disc text-ink-700">
      {items.map(i => <li key={`${i.line}-${i.reason}`}>строка {i.line}: {i.reason}</li>)}
    </ul>
  </section>
);

const Changes = ({ title, items, total }: { title: string; items: UsersImportChange[]; total?: number }) => items.length === 0 ? null : (
  <section className="space-y-1">
    <h3 className="font-semibold text-ink-900">{title} ({total ?? items.length})</h3>
    <ul className="max-h-40 overflow-y-auto text-xs space-y-0.5 pl-4 list-disc text-ink-700">
      {items.map(f => <li key={`${f.line}-${f.field}-${f.to}`}>строка {f.line}, {f.field}: «{f.from || '—'}» → «{f.to}»</li>)}
    </ul>
    {total !== undefined && total > items.length && <p className="meta">Показаны первые {items.length}.</p>}
  </section>
);

/**
 * Загрузка профилей пользователей из Excel или CSV (только системный администратор). Файл «Выгрузить Excel» меняют в Excel и
 * загружают обратно: аккаунт находится по почте (или по ID), поменяются фамилия, имя, отчество, год рождения, город и
 * телефон. Новые аккаунты не создаются, пароли и роли не трогаются, пустая ячейка оставляет значение как есть.
 * Сначала «Проверить»: показывается, что изменится, ничего не записывается; «Загрузить» записывает то же самое.
 */
export function UsersImportModal({ onClose, onLoaded }: { onClose: () => void; onLoaded: () => void }) {
  const { notify } = useNotification();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<UsersImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const next = e.target.files?.[0] ?? null;
    setReport(null);
    setError(next && next.size > MAX_BYTES ? 'Файл больше 2 МБ: разбейте его на части.' : null);
    setFile(next && next.size <= MAX_BYTES ? next : null);
  };

  const run = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const result = await adminApi.importUsersCsv(file, dryRun);
      setReport(result);
      if (!dryRun) { notify(`Обновлено профилей: ${result.updated}`); onLoaded(); }
    } catch (e) {
      setError(adminErrorMessage(e, 'Не удалось прочитать файл.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal isOpen onClose={() => (busy ? undefined : onClose())} title="Загрузка пользователей из файла" maxWidth="max-w-3xl">
      <div className="space-y-4 text-sm">
        <p className="text-ink-500">
          Подходит файл из «Выгрузить Excel» (после правки в Excel), таблица CSV и таблица с английскими названиями. Аккаунт ищется по столбцу «Почта», а если его нет — по «ID».
          Меняются: Фамилия, Имя, Отчество, Год рождения, Город, Телефон. Пустая ячейка ничего не стирает. Новых пользователей загрузка не создаёт: человек регистрируется сам.
          Роль, статус и даты в файле только для чтения и игнорируются.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={input} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv,text/plain" onChange={pick} aria-label="Файл Excel или CSV" className="text-sm" />
          <Button variant="secondary" loading={busy} disabled={!file} onClick={() => void run(true)}>Проверить</Button>
          <Button loading={busy} disabled={!file || !report || !report.dryRun || report.updated === 0} onClick={() => void run(false)}>Загрузить</Button>
        </div>
        {error && <div role="alert" className="p-3 bg-danger-50 text-danger-700 border border-danger-200 rounded-lg">{error}</div>}

        {report && (
          <div className="space-y-3" aria-live="polite">
            <p className="font-medium text-ink-900">
              {report.dryRun ? 'Проверка (ничего не записано)' : 'Загрузка выполнена'}: строк {report.lines}, {report.dryRun ? 'будет изменено профилей' : 'изменено профилей'} {report.updated},
              без изменений {report.unchanged}, пропущено {report.skipped.length}, конфликтов {report.conflicts.length}, ошибок {report.errors.length}.
            </p>
            {report.notes.map(n => <p key={n} className="text-warning-700">{n}</p>)}
            <Lines title="Ошибки: строки не загружены" items={report.errors} tone="text-danger-700" />
            <Lines title="Конфликты: строки не загружены" items={report.conflicts} tone="text-warning-700" />
            <Lines title="Пропущено" items={report.skipped} tone="text-ink-500" />
            <Changes title={report.dryRun ? 'Будет изменено' : 'Изменено'} items={report.changes} total={report.changesTotal} />
            <Changes title="Приведено к виду автоматически" items={report.fixes} />
          </div>
        )}
        <div className="flex justify-end"><Button variant="secondary" onClick={onClose} disabled={busy}>Закрыть</Button></div>
      </div>
    </Modal>
  );
}
