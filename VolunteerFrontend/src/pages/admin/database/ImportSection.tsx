import { useRef, useState, type ChangeEvent } from 'react';
import { databaseApi, isDbAccessRequired, type ImportLine, type ImportMode, type UsersImportReport, type UsersImportResult } from '../../../api/databaseBrowser';
import { LongWaitHint } from '../../../components/LongWaitHint';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Segmented } from '../../../components/ui/Segmented';
import { StatusBadge } from '../../../components/ui/StatusBadge';
import { mapApiError } from '../../../utils/apiError';

const MAX_BYTES = 5_000_000;

const MODES: { value: ImportMode; label: string; hint: string }[] = [
  { value: 'update', label: 'Обновить существующих', hint: 'Меняются анкеты аккаунтов, которые уже есть. Строки с новыми адресами пропускаются.' },
  { value: 'create', label: 'Только новые', hint: 'Создаются аккаунты для адресов, которых на сайте нет. Совпадения с существующими пропускаются.' },
  { value: 'both', label: 'Новые и обновление', hint: 'И то и другое: новые создаются, существующие обновляются.' },
];

const CHECKS = [
  ['Автоматическая проверка', 'Включена'],
  ['Очистка технических символов', 'Включена'],
  ['Проверка дубликатов', 'Включена'],
  ['Предварительный просмотр', 'Включён'],
] as const;

function Lines({ title, items, tone }: { title: string; items: ImportLine[]; tone: string }) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-1">
      <h3 className={`font-semibold ${tone}`}>{title} ({items.length})</h3>
      <ul className="max-h-48 overflow-y-auto scroll-soft text-xs space-y-0.5 pl-4 list-disc text-ink-700">
        {items.map(i => <li key={`${i.line}-${i.reason}`}>строка {i.line}: {i.reason}</li>)}
      </ul>
    </section>
  );
}

export function downloadJson(name: string, data: unknown) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/**
 * Импорт пользователей в три шага: файл → проверка (ничего не записывается, показан отчёт) → запись.
 * Сайт исправляет только технические проблемы формата; ФИО, почту, телефон, ID, роли и статусы он не переписывает.
 * Записать можно только тот файл и в том режиме, что прошли проверку (это проверяет и сервер).
 */
export function ImportSection({ onAccessLost }: { onAccessLost: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<ImportMode>('update');
  const [report, setReport] = useState<UsersImportReport | null>(null);
  const [result, setResult] = useState<UsersImportResult | null>(null);
  const [acceptErrors, setAcceptErrors] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const step = result ? 3 : report ? 2 : 1;

  const reset = () => { setReport(null); setResult(null); setAcceptErrors(false); setConsent(false); setError(null); };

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
    try { setReport(await databaseApi.checkUsersImport(file, mode)); } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const write = async () => {
    if (!file || !report) return;
    setBusy(true);
    setError(null);
    try { setResult(await databaseApi.runUsersImport(file, mode, report.checkToken, acceptErrors, consent)); } catch (err) { fail(err); } finally { setBusy(false); }
  };

  const toWrite = report ? report.toCreate + report.toUpdate : 0;
  const canWrite = !!report && !report.fatal && toWrite > 0 && (report.errors.length === 0 || acceptErrors) && (report.toCreate === 0 || consent);

  return (
    <div className="space-y-5">
      <Card padding="md" className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-ink-900">Импорт данных</h2>
          <StatusBadge tone="brand">Шаг {step} из 3</StatusBadge>
        </div>
        <div className="rounded-control border border-dashed border-line p-6 text-center space-y-3">
          <i className="fas fa-file-arrow-up text-3xl text-ink-500" aria-hidden />
          <p className="font-semibold text-ink-900">Загрузите файл с данными пользователей</p>
          <p className="meta">CSV, JSON, XLSX — поддерживаемые форматы. Кодировка UTF-8 (с BOM или без), UTF-16 и Windows-1251 определяется сама. До 5 МБ.</p>
          <input ref={input} type="file" accept=".csv,.json,.xlsx,.txt,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={pick} aria-label="Файл с пользователями" className="sr-only" />
          <Button variant="secondary" onClick={() => input.current?.click()}><i className="fas fa-folder-open" aria-hidden />{file ? file.name : 'Выбрать файл'}</Button>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium text-ink-900">Режим импорта</p>
          <Segmented label="Режим импорта" value={mode} onChange={v => { setMode(v); reset(); }} options={MODES.map(m => ({ value: m.value, label: m.label }))} />
          <p className="meta">{MODES.find(m => m.value === mode)?.hint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy && !report} disabled={!file || busy} onClick={() => void check()}><i className="fas fa-magnifying-glass" aria-hidden />Проверить</Button>
        </div>
        {error && <div role="alert" className="p-3 bg-danger-50 text-danger-700 border border-danger-200 rounded-lg text-sm">{error}</div>}
        <LongWaitHint />
      </Card>

      {!report && (
        <Card padding="md">
          <h3 className="text-base font-semibold text-ink-900 mb-3">Параметры проверки</h3>
          <ul className="divide-y divide-line text-sm">
            {CHECKS.map(([label, state]) => (
              <li key={label} className="flex items-center justify-between py-2"><span>{label}</span><StatusBadge tone="success">{state}</StatusBadge></li>
            ))}
          </ul>
          <p className="meta mt-3">
            Исправляется только техника: метка BOM, кодировка, переносы строк, управляющие и невидимые символы, неразрывные и лишние пробелы,
            лишние кавычки и разделители, апостроф защиты от формул, скобки и дефисы в телефоне, год из полной даты рождения.
            ФИО, почта, цифры телефона, ID, роль и статус не меняются никогда: ошибка в них показывается, но не исправляется.
          </p>
        </Card>
      )}

      {report && <Report report={report} result={result} />}

      {report && !result && !report.fatal && (
        <Card padding="md" className="space-y-3">
          <h3 className="text-base font-semibold text-ink-900">Запись в базу</h3>
          {toWrite === 0 ? (
            <p className="meta">Записывать нечего: все строки без изменений, пропущены или с ошибками.</p>
          ) : (
            <>
              <p className="text-sm">Будет создано аккаунтов: <b>{report.toCreate}</b>, обновлено: <b>{report.toUpdate}</b>. Всё пишется одной транзакцией: при сбое не изменится ничего. Перед записью сохраняется копия прежних значений.</p>
              {report.errors.length > 0 && (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={acceptErrors} onChange={e => setAcceptErrors(e.target.checked)} className="mt-1" />
                  <span>Строки с ошибками ({report.errors.length}) не загружать, остальные записать.</span>
                </label>
              )}
              {report.toCreate > 0 && (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1" />
                  <span>Люди из файла дали согласие на обработку персональных данных. Новые аккаунты получат случайный пароль: человек задаст свой через «Забыли пароль?».</span>
                </label>
              )}
              <Button loading={busy} disabled={!canWrite || busy} onClick={() => void write()}><i className="fas fa-database" aria-hidden />Записать в базу</Button>
            </>
          )}
        </Card>
      )}

      {result && (
        <Card padding="md" className="space-y-3">
          <p role="status" className="font-semibold text-success-700"><i className="fas fa-circle-check mr-2" aria-hidden />Импорт выполнен: создано {result.created}, обновлено {result.updated}.</p>
          {result.backup.users.length > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="secondary" onClick={() => downloadJson(`users-before-import-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`, result.backup)}>
                <i className="fas fa-clock-rotate-left" aria-hidden />Скачать копию до импорта
              </Button>
              <span className="meta">{result.backup.note}</span>
            </div>
          )}
          <Button variant="ghost" onClick={() => { reset(); setFile(null); if (input.current) input.current.value = ''; }}>Загрузить другой файл</Button>
        </Card>
      )}
    </div>
  );
}

function Report({ report, result }: { report: UsersImportReport; result: UsersImportResult | null }) {
  if (report.fatal) {
    return (
      <Card padding="md" className="space-y-2">
        <h3 className="text-base font-semibold text-danger-700">Файл не принят</h3>
        <p role="alert" className="text-sm">{report.fatal}</p>
        {report.notes.map(n => <p key={n} className="meta">{n}</p>)}
      </Card>
    );
  }
  return (
    <Card padding="md" className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-ink-900">{result ? 'Отчёт об импорте' : 'Отчёт проверки (ничего не записано)'}</h3>
        <p className="meta mt-1">
          Формат {report.format.toUpperCase()}, строк {report.lines}: создать {report.toCreate}, обновить {report.toUpdate}, без изменений {report.unchanged},
          пропущено {report.skipped.length}, конфликтов {report.conflicts.length}, с ошибками {report.errors.length}.
        </p>
      </div>
      {report.notes.length > 0 && (
        <section className="space-y-1">
          <h4 className="font-semibold text-ink-900 text-sm">Файл</h4>
          <ul className="text-xs space-y-0.5 pl-4 list-disc text-ink-700">{report.notes.map(n => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
      {report.fixSummary.length > 0 && (
        <section className="space-y-1">
          <h4 className="font-semibold text-ink-900 text-sm">Исправлено автоматически ({report.fixesTotal})</h4>
          <ul className="text-xs space-y-0.5 pl-4 list-disc text-ink-700">
            {report.fixSummary.map(f => <li key={f.kind}>{f.label}: {f.count} — строки {f.lines.join(', ')}{f.lines.length >= 50 ? '…' : ''}</li>)}
          </ul>
          <details className="text-xs">
            <summary className="cursor-pointer text-ink-500">Подробно: было → стало</summary>
            <ul className="max-h-48 overflow-y-auto scroll-soft mt-1 space-y-0.5 pl-4 list-disc text-ink-700 mono">
              {report.fixes.map((f, i) => <li key={i}>строка {f.line}, {f.field}: «{visible(f.from)}» → «{f.to}»</li>)}
            </ul>
          </details>
        </section>
      )}
      <Lines title="Ошибки — нужна правка в файле, строки не загружаются" items={report.errors} tone="text-danger-700" />
      <Lines title="Конфликты — строки не загружаются" items={report.conflicts} tone="text-warning-700" />
      <Lines title="Пропущено" items={report.skipped} tone="text-ink-500" />
      {report.changes.length > 0 && (
        <section className="space-y-1">
          <h4 className="font-semibold text-ink-900 text-sm">{result ? 'Изменено' : 'Будет изменено'} ({report.changesTotal})</h4>
          <ul className="max-h-48 overflow-y-auto scroll-soft text-xs space-y-0.5 pl-4 list-disc text-ink-700">
            {report.changes.map((c, i) => <li key={i}>строка {c.line}, {c.field}: «{c.from || '—'}» → «{c.to}»</li>)}
          </ul>
          {report.changesTotal > report.changes.length && <p className="meta">Показаны первые {report.changes.length}.</p>}
        </section>
      )}
      {report.creates.length > 0 && (
        <section className="space-y-1">
          <h4 className="font-semibold text-ink-900 text-sm">{result ? 'Создано' : 'Будет создано'} ({report.toCreate})</h4>
          <ul className="max-h-48 overflow-y-auto scroll-soft text-xs space-y-0.5 pl-4 list-disc text-ink-700">
            {report.creates.map(c => <li key={c.line}>строка {c.line}: {c.email}{c.name ? ` — ${c.name}` : ''}</li>)}
          </ul>
        </section>
      )}
    </Card>
  );
}

/** Невидимые символы в «было» показываем значками, иначе исправление выглядит как «то же самое». */
function visible(text: string): string {
  return text
    .replace(/\t/g, '⇥').replace(/\r?\n|\r/g, '↵').replace(/ /g, '⍽')
    .replace(/[​-‍⁠﻿­]/g, '¤')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '¤')
    .replace(/ {2,}/g, m => '·'.repeat(m.length));
}
