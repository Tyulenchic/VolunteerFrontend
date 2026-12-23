import { useRef, useState, type ChangeEvent } from 'react';
import { databaseApi, isDbAccessRequired, type WordPressReport, type WordPressResult, type WpAction, type WpRow } from '../../../api/databaseBrowser';
import { LongWaitHint } from '../../../components/LongWaitHint';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { StatusBadge, type Tone } from '../../../components/ui/StatusBadge';
import { mapApiError } from '../../../utils/apiError';
import { downloadJson } from './ImportSection';

const MAX_BYTES = 5_000_000;

const STATUS: Record<WpRow['status'], { label: string; tone: Tone }> = {
  new: { label: 'Новый', tone: 'success' },
  matched: { label: 'Совпадение', tone: 'brand' },
  conflict: { label: 'Конфликт', tone: 'warning' },
  skipped: { label: 'Пропуск', tone: 'neutral' },
};

/**
 * Перенос пользователей старого сайта (выгрузка WordPress: ID, user_login, user_pass, user_email, roles, first_name…).
 * Отдельно от обычного импорта: пароли старого сайта переносятся хешами и проверяются при первом входе,
 * совпадения с аккаунтами этого сайта решает администратор, права администратора файлом не выдаются.
 */
export function WordPressMigrationSection({ onAccessLost }: { onAccessLost: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<WordPressReport | null>(null);
  const [result, setResult] = useState<WordPressResult | null>(null);
  const [decisions, setDecisions] = useState<Record<number, WpAction>>({});
  const [acceptErrors, setAcceptErrors] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [protecting, setProtecting] = useState<{ done: number; remaining: number } | null>(null);

  const step = result ? 3 : report ? 2 : 1;
  const reset = () => { setReport(null); setResult(null); setDecisions({}); setAcceptErrors(false); setConsent(false); setError(null); setProtecting(null); };

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const next = e.target.files?.[0] ?? null;
    reset();
    setError(next && next.size > MAX_BYTES ? 'Файл больше 5 МБ: разбейте его на части.' : null);
    setFile(next && next.size <= MAX_BYTES ? next : null);
  };

  const fail = (err: unknown) => {
    if (isDbAccessRequired(err)) { onAccessLost(); return; }
    setError(mapApiError(err));
  };

  const check = async () => {
    if (!file) return;
    setBusy(true);
    reset();
    try { setReport(await databaseApi.checkWordPress(file)); } catch (err) { fail(err); } finally { setBusy(false); }
  };

  /** Старые хеши PHPass/MD5 оборачиваются в bcrypt порциями: так запрос не упирается в лимит времени хостинга. */
  const protect = async (left: number) => {
    let done = 0;
    let remaining = left;
    setProtecting({ done, remaining });
    try {
      while (remaining > 0) {
        const next = await databaseApi.protectWordPressHashes();
        done += next.protected;
        remaining = next.protected === 0 ? 0 : next.remaining;
        setProtecting({ done, remaining });
      }
    } catch (err) { fail(err); }
  };

  const write = async () => {
    if (!file || !report) return;
    setBusy(true);
    setError(null);
    try {
      const done = await databaseApi.runWordPress(file, report.checkToken, decisions, acceptErrors, consent);
      setResult(done);
      if (done.weakHashesLeft > 0) void protect(done.weakHashesLeft);
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const chosen = (row: WpRow): WpAction => decisions[row.line] ?? row.default;
  const plannedCreate = report ? report.rows.filter(r => chosen(r) === 'create').length + Math.max(0, report.rowsTotal - report.rows.length) : 0;
  const plannedLink = report ? report.rows.filter(r => chosen(r) === 'link').length : 0;
  const canWrite = !!report && !report.fatal && plannedCreate + plannedLink > 0
    && (report.errors.length === 0 || acceptErrors) && (plannedCreate === 0 || consent);

  return (
    <div className="space-y-5">
      <Card padding="md" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink-900">Миграция пользователей WordPress</h2>
          <StatusBadge tone="brand">Шаг {step} из 3</StatusBadge>
        </div>
        <div className="rounded-control border border-dashed border-line p-6 text-center space-y-3">
          <i className="fas fa-people-arrows text-3xl text-ink-500" aria-hidden />
          <p className="font-semibold text-ink-900">Загрузите выгрузку пользователей старого сайта</p>
          <p className="meta">CSV, XLSX или JSON со столбцами WordPress (ID, user_login, user_pass, user_email, user_registered, roles, first_name…). До 5 МБ. Файл не сохраняется на сервере.</p>
          <input ref={input} type="file" accept=".csv,.json,.xlsx,.txt,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={pick} aria-label="Выгрузка пользователей WordPress" className="sr-only" />
          <Button variant="secondary" onClick={() => input.current?.click()}><i className="fas fa-folder-open" aria-hidden />{file ? file.name : 'Выбрать файл'}</Button>
        </div>
        <Button variant="secondary" loading={busy && !report} disabled={!file || busy} onClick={() => void check()}><i className="fas fa-magnifying-glass" aria-hidden />Проверить</Button>
        {error && <div role="alert" className="p-3 bg-danger-50 text-danger-700 border border-danger-200 rounded-lg text-sm">{error}</div>}
        <LongWaitHint />
      </Card>

      {!report && (
        <Card padding="md" className="space-y-2 text-sm">
          <h3 className="text-base font-semibold text-ink-900">Как переносятся люди</h3>
          <ul className="list-disc pl-5 space-y-1 text-ink-700">
            <li>Пароли: человек входит со старым логином или почтой и прежним паролем. При первом входе старый хеш заменяется новым, и больше не используется.</li>
            <li>Если пароля в файле нет или его формат неизвестен, вход возможен только через «Забыли пароль?». Общий или случайный пароль никому не выдаётся.</li>
            <li>Все приходят с ролью «Волонтёр». Администраторы и редакторы старого сайта только отмечаются в отчёте, права выдаются вручную.</li>
            <li>Токены входа, сессии и ключи активации (session_tokens и подобные) не читаются и не переносятся.</li>
            <li>Аккаунты этого сайта не перезаписываются сами: что делать с совпадением, решаете вы.</li>
          </ul>
        </Card>
      )}

      {report && <WpReport report={report} result={result} decisions={decisions} onDecide={(line, action) => setDecisions(d => ({ ...d, [line]: action }))} />}

      {report && !result && !report.fatal && (
        <Card padding="md" className="space-y-3">
          <h3 className="text-base font-semibold text-ink-900">Запись в базу</h3>
          <p className="text-sm">Будет создано аккаунтов: <b>{plannedCreate}</b>, сопоставлено с существующими: <b>{plannedLink}</b>. Всё пишется одной транзакцией: при сбое не изменится ничего. Перед записью сохраняется копия сопоставляемых аккаунтов.</p>
          {report.errors.length > 0 && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={acceptErrors} onChange={e => setAcceptErrors(e.target.checked)} className="mt-1" />
              <span>Строки с ошибками ({report.errors.length}) не переносить, остальные записать.</span>
            </label>
          )}
          {plannedCreate > 0 && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1" />
              <span>Люди из файла давали согласие на обработку персональных данных при регистрации на старом сайте.</span>
            </label>
          )}
          <Button loading={busy} disabled={!canWrite || busy} onClick={() => void write()}><i className="fas fa-database" aria-hidden />Перенести в базу</Button>
        </Card>
      )}

      {result && (
        <Card padding="md" className="space-y-3">
          <p role="status" className="font-semibold text-success-700"><i className="fas fa-circle-check mr-2" aria-hidden />Перенос выполнен: создано {result.created}, сопоставлено {result.linked}.</p>
          {protecting && (
            <p className="meta">
              {protecting.remaining > 0
                ? `Дополнительная защита старых паролей (bcrypt): готово ${protecting.done}, осталось ${protecting.remaining}. Не закрывайте страницу.`
                : `Старые пароли дополнительно защищены (${protecting.done}). Люди входят с прежним паролем как раньше.`}
            </p>
          )}
          {result.backup.users.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={() => downloadJson(`users-before-wordpress-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`, result.backup)}>
                <i className="fas fa-clock-rotate-left" aria-hidden />Скачать копию до переноса
              </Button>
              <span className="meta">{result.backup.note}</span>
            </div>
          )}
          {result.decided.review > 0 && <p className="meta">Отложено на ручную проверку: {result.decided.review}. Они не перенесены, список есть в отчёте выше.</p>}
          <Button variant="ghost" onClick={() => { reset(); setFile(null); if (input.current) input.current.value = ''; }}>Загрузить другой файл</Button>
        </Card>
      )}
    </div>
  );
}

function WpReport({ report, result, decisions, onDecide }: {
  report: WordPressReport; result: WordPressResult | null; decisions: Record<number, WpAction>; onDecide: (line: number, action: WpAction) => void;
}) {
  if (report.fatal) {
    return (
      <Card padding="md" className="space-y-2">
        <h3 className="text-base font-semibold text-danger-700">Файл не принят</h3>
        <p role="alert" className="text-sm">{report.fatal}</p>
        {report.notes.map(n => <p key={n} className="meta">{n}</p>)}
      </Card>
    );
  }
  const stats: [string, number][] = [
    ['Всего записей', report.total],
    ['Новых пользователей', report.toCreate],
    ['Совпадают с существующими', report.matched],
    ['С конфликтами', report.conflicts],
    ['С поддерживаемым паролем', report.hashSupported],
    ['С неподдерживаемым паролем', report.hashUnsupported],
    ['С ошибками', report.errors.length],
    ['Требуют ручного решения', report.needsDecision],
  ];
  return (
    <Card padding="md" className="space-y-4">
      <h3 className="text-base font-semibold text-ink-900">{result ? 'Отчёт о переносе' : 'Отчёт проверки (ничего не записано)'}</h3>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2" aria-label="Итоги проверки">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-control border border-line p-2">
            <dt className="meta">{label}</dt>
            <dd className="text-lg font-semibold text-ink-900">{value}</dd>
          </div>
        ))}
      </dl>

      <section className="space-y-1">
        <h4 className="font-semibold text-ink-900 text-sm">Пароли по формату</h4>
        <ul className="text-xs space-y-0.5 pl-4 list-disc text-ink-700">
          {report.hashKinds.map(h => <li key={h.kind}>{h.label}: {h.count} — {h.supported ? 'вход со старым паролем' : 'вход через «Забыли пароль?»'}</li>)}
        </ul>
      </section>

      {report.roles.length > 0 && (
        <section className="space-y-1">
          <h4 className="font-semibold text-ink-900 text-sm">Роли</h4>
          <ul className="text-xs space-y-0.5 pl-4 list-disc text-ink-700">
            {report.roles.map(r => <li key={r.role}>{r.label} ({r.role}): {r.count} → {r.becomes}{r.review ? ' · проверьте вручную' : ''}</li>)}
          </ul>
        </section>
      )}

      <section className="space-y-1">
        <h4 className="font-semibold text-ink-900 text-sm">Файл</h4>
        <ul className="text-xs space-y-0.5 pl-4 list-disc text-ink-700">
          <li>Формат {report.format.toUpperCase()}. Переносятся столбцы: {report.columns.used.join(', ')}.</li>
          {report.columns.unknown.length > 0 && <li>Не переносятся (на сайте нет такого поля): {report.columns.unknown.join(', ')}.</li>}
          {report.notes.map(n => <li key={n}>{n}</li>)}
          {report.fixSummary.map(f => <li key={f.kind}>{f.label}: {f.count} — строки {f.lines.join(', ')}{f.lines.length >= 50 ? '…' : ''}</li>)}
        </ul>
      </section>

      {report.errors.length > 0 && (
        <section className="space-y-1">
          <h4 className="font-semibold text-danger-700 text-sm">Ошибки — строки не переносятся ({report.errors.length})</h4>
          <ul className="max-h-48 overflow-y-auto scroll-soft text-xs space-y-0.5 pl-4 list-disc text-ink-700">
            {report.errors.map(e => <li key={`${e.line}-${e.reason}`}>строка {e.line}: {e.reason}</li>)}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h4 className="font-semibold text-ink-900 text-sm">Записи ({report.rowsTotal}){report.rows.length < report.rowsTotal ? `, показаны ${report.rows.length}` : ''}</h4>
        <div className="max-h-[32rem] overflow-y-auto scroll-soft">
          <table className="w-full text-xs">
            <thead className="text-left text-ink-500">
              <tr><th className="py-1 pr-2">Строка</th><th className="pr-2">ID WP</th><th className="pr-2">Почта / логин</th><th className="pr-2">Статус</th><th className="pr-2">Что сделать</th></tr>
            </thead>
            <tbody className="divide-y divide-line align-top">
              {report.rows.map(row => {
                const action = result ? row.chosen : decisions[row.line] ?? row.default;
                return (
                  <tr key={row.line}>
                    <td className="py-1.5 pr-2">{row.line}</td>
                    <td className="pr-2">{row.wpId}</td>
                    <td className="pr-2">
                      <div>{row.email}{row.login ? ` · ${row.login}` : ''}</div>
                      {row.name && <div className="text-ink-500">{row.name}</div>}
                      {row.reason && <div className="text-ink-700 mt-0.5">{row.reason}</div>}
                      {row.notes.map(n => <div key={n} className="text-warning-700 mt-0.5">{n}</div>)}
                    </td>
                    <td className="pr-2"><StatusBadge tone={STATUS[row.status].tone}>{STATUS[row.status].label}</StatusBadge></td>
                    <td className="pr-2">
                      {result || row.actions.length < 2 ? (
                        <span>{report.actionLabels[action]}</span>
                      ) : (
                        <select aria-label={`Действие для строки ${row.line}`} value={action} onChange={e => onDecide(row.line, e.target.value as WpAction)}
                          className="rounded-control border border-line bg-surface px-2 py-1">
                          {row.actions.map(a => <option key={a} value={a}>{report.actionLabels[a]}</option>)}
                        </select>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </Card>
  );
}
