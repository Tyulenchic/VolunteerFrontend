import axios from 'axios';
import { apiClient } from './client';
import { onSessionCleared } from '../auth/session';
import { downloadFile, type DossierFormat } from '../utils/downloadFile';

const API_BASE = '/api/admin/database';
const ACCESS_HEADER = 'X-Db-Access';

export type DbColumnKind = 'Value' | 'Secret' | 'Binary';
export interface DbColumnInfo { name: string; dataType: string; kind: DbColumnKind }
/** rowCount — число записей; rowCountExact=false — таблица слишком большая, это оценка сервера. */
export interface DbTableInfo { name: string; columnCount: number; rowCount: number; rowCountExact: boolean }
export interface DbTablePage {
  table: string;
  columns: DbColumnInfo[];
  rows: (string | null)[][];
  total: number;
  skip: number;
  take: number;
}
export interface DbAccessChallenge { challengeId: string; maskedEmail: string; expiresAt: string }
export interface DbTableQuery { skip?: number; take?: number; search?: string; sort?: string; desc?: boolean }

export type ImportMode = 'update' | 'create' | 'both';
export type UserField = 'id' | 'email' | 'lastName' | 'firstName' | 'middleName' | 'birthYear' | 'city' | 'phone' | 'role' | 'status' | 'emailConfirmed' | 'registeredAt' | 'lastLoginAt';
export interface UsersExportQuery {
  format: 'csv' | 'xlsx' | 'json';
  status: 'all' | 'active' | 'blocked';
  roles: string[];
  emailConfirmed: 'any' | 'true' | 'false';
  fields: UserField[];
}
export interface ImportLine { line: number; reason: string }
export interface ImportChange { line: number; field: string; from: string; to: string }
export interface ImportFix extends ImportChange { kind: string }
export interface UsersImportReport {
  dryRun: boolean;
  mode: ImportMode;
  format: 'csv' | 'xlsx' | 'json';
  checkToken: string;
  /** Файл не разобран целиком: причина. */
  fatal: string | null;
  lines: number;
  toCreate: number;
  toUpdate: number;
  unchanged: number;
  skipped: ImportLine[];
  conflicts: ImportLine[];
  errors: ImportLine[];
  changes: ImportChange[];
  changesTotal: number;
  creates: { line: number; email: string; name: string }[];
  fixes: ImportFix[];
  fixesTotal: number;
  fixSummary: { kind: string; label: string; count: number; lines: number[] }[];
  notes: string[];
}
export interface UsersImportResult extends UsersImportReport {
  created: number;
  updated: number;
  /** Значения до импорта: загрузка этого JSON в режиме «Обновить» возвращает их. */
  backup: { format: string; version: number; note: string; users: Record<string, unknown>[] };
}
export type WpAction = 'create' | 'link' | 'skip' | 'review';
export type WpRowStatus = 'new' | 'matched' | 'conflict' | 'skipped';
export interface WpRow {
  line: number; wpId: number; email: string; login: string | null; name: string; hash: string; roles: string[];
  status: WpRowStatus; reason: string | null; match: { by: 'wpId' | 'email'; email: string; userNumber: number | null } | null;
  actions: WpAction[]; default: WpAction; chosen: WpAction; notes: string[];
}
export interface WordPressReport {
  dryRun: boolean; format: string; checkToken: string; fatal: string | null;
  total: number; toCreate: number; matched: number; conflicts: number; needsDecision: number;
  hashSupported: number; hashUnsupported: number; decided: Record<WpAction, number>;
  hashKinds: { kind: string; label: string; count: number; supported: boolean }[];
  roles: { role: string; label: string; count: number; becomes: string; review: boolean }[];
  columns: { used: string[]; secret: string[]; unknown: string[] };
  rows: WpRow[]; rowsTotal: number; errors: ImportLine[];
  fixSummary: { kind: string; label: string; count: number; lines: number[] }[]; fixesTotal: number;
  notes: string[]; actionLabels: Record<WpAction, string>;
}
export interface WordPressResult extends WordPressReport {
  created: number; linked: number; weakHashesLeft: number;
  backup: { format: string; version: number; note: string; users: Record<string, string | number | null>[] };
}

export interface IntegrityCheck { key: string; title: string; severity: 'error' | 'warning' | 'ok'; count: number; examples: string[]; hint: string }

/**
 * Ключ доступа к базе хранится только в памяти вкладки: не в localStorage/sessionStorage и не в cookie,
 * поэтому не переживает перезагрузку страницы и не виден другим вкладкам. Проверяет его только сервер —
 * подмена значения здесь ничего не открывает (см. API/DatabaseBrowser на бэкенде).
 */
let grant: { token: string; expiresAt: number; userId: string } | null = null;

// Выход из аккаунта (здесь или в другой вкладке) сразу забывает ключ.
onSessionCleared(() => { grant = null; });

export const dbAccess = {
  /** Время окончания действующего доступа (мс) для этого пользователя или null. */
  expiresAt(userId: string | undefined): number | null {
    if (!grant || grant.userId !== userId || grant.expiresAt <= Date.now()) return null;
    return grant.expiresAt;
  },
  clear() { grant = null; },
};

const accessHeaders = (): Record<string, string> => (grant ? { [ACCESS_HEADER]: grant.token } : {});

/** Сервер отказал из-за истёкшего или отсутствующего доступа: нужно снова ввести пароль и код. */
export function isDbAccessRequired(err: unknown): boolean {
  if (!axios.isAxiosError(err) || err.response?.status !== 403) return false;
  let data = err.response.data as unknown;
  // запрос таблицы получает ответ текстом (см. getTable) — тело ошибки тоже строка
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { return false; } }
  return (data as { code?: string } | undefined)?.code === 'DbAccessRequired';
}

export const databaseApi = {
  /** Проверка пароль+код выключена сервером (только демо-стенд; на рабочем сайте всегда false). */
  async status(): Promise<{ checkDisabled: boolean }> {
    const res = await apiClient.get<{ checkDisabled: boolean }>(`${API_BASE}/status`);
    return res.data;
  },

  async challenge(password: string): Promise<DbAccessChallenge> {
    const res = await apiClient.post<DbAccessChallenge>(`${API_BASE}/challenge`, { password });
    return res.data;
  },

  async verify(userId: string, challengeId: string, code: string): Promise<void> {
    const res = await apiClient.post<{ accessToken: string; expiresAt: string }>(`${API_BASE}/verify`, { challengeId, code });
    grant = { token: res.data.accessToken, expiresAt: new Date(res.data.expiresAt).getTime(), userId };
  },

  async endSession(): Promise<void> {
    const headers = accessHeaders();
    grant = null;
    await apiClient.delete(`${API_BASE}/session`, { headers }).catch(() => { /* ключ всё равно истечёт сам */ });
  },

  async getTables(): Promise<DbTableInfo[]> {
    const res = await apiClient.get<DbTableInfo[]>(`${API_BASE}/tables`, { headers: accessHeaders() });
    return res.data;
  },

  async getTable(table: string, q: DbTableQuery): Promise<DbTablePage> {
    // Ответ разбирается вручную: общий перехватчик дописывает адрес API к строкам вида /api/images/…,
    // а здесь значения ячеек должны остаться такими, как в базе.
    const res = await apiClient.get<string>(`${API_BASE}/tables/${encodeURIComponent(table)}`, {
      params: { skip: q.skip, take: q.take, search: q.search || undefined, sort: q.sort || undefined, desc: q.desc || undefined },
      headers: accessHeaders(),
      responseType: 'text',
      transformResponse: [d => d],
    });
    return JSON.parse(res.data) as DbTablePage;
  },

  /** Все таблицы базы: у каждой свой CSV, всё в одном ZIP. */
  exportAllTables(): Promise<void> {
    return downloadFile(`${API_BASE}/export-all`, {}, 'database.zip', accessHeaders());
  },

  /** Выгрузка пользователей для хранения и повторного импорта: без паролей, хешей и токенов; ID и почта всегда в файле. */
  exportUsers(q: UsersExportQuery): Promise<void> {
    const params: Record<string, string> = { format: q.format, status: q.status };
    if (q.roles.length) params.roles = q.roles.join(',');
    if (q.emailConfirmed !== 'any') params.emailConfirmed = q.emailConfirmed;
    if (q.fields.length) params.fields = q.fields.join(',');
    return downloadFile(`${API_BASE}/users/export`, params, `users.${q.format}`, accessHeaders());
  },

  /** Проверка файла без записи: отчёт и ключ проверки (checkToken) для записи этого же файла. */
  async checkUsersImport(file: File, mode: ImportMode): Promise<UsersImportReport> {
    const body = new FormData();
    body.append('file', file);
    body.append('mode', mode);
    const res = await apiClient.post<UsersImportReport>(`${API_BASE}/users/import/check`, body, { headers: { ...accessHeaders(), 'Content-Type': 'multipart/form-data' }, timeout: 180_000 });
    return res.data;
  },

  /** Запись проверенного файла одной транзакцией. */
  async runUsersImport(file: File, mode: ImportMode, checkToken: string, acceptErrors: boolean, consentConfirmed: boolean): Promise<UsersImportResult> {
    const body = new FormData();
    body.append('file', file);
    body.append('mode', mode);
    body.append('checkToken', checkToken);
    body.append('acceptErrors', String(acceptErrors));
    body.append('consentConfirmed', String(consentConfirmed));
    const res = await apiClient.post<UsersImportResult>(`${API_BASE}/users/import`, body, { headers: { ...accessHeaders(), 'Content-Type': 'multipart/form-data' }, timeout: 180_000 });
    return res.data;
  },

  /** Миграция WordPress: проверка выгрузки старого сайта без записи. */
  async checkWordPress(file: File): Promise<WordPressReport> {
    const body = new FormData();
    body.append('file', file);
    const res = await apiClient.post<WordPressReport>(`${API_BASE}/wordpress/check`, body, { headers: { ...accessHeaders(), 'Content-Type': 'multipart/form-data' }, timeout: 180_000 });
    return res.data;
  },

  /** Миграция WordPress: запись проверенного файла одной транзакцией, с решениями по строкам. */
  async runWordPress(file: File, checkToken: string, decisions: Record<number, WpAction>, acceptErrors: boolean, consentConfirmed: boolean): Promise<WordPressResult> {
    const body = new FormData();
    body.append('file', file);
    body.append('checkToken', checkToken);
    body.append('decisions', JSON.stringify(decisions));
    body.append('acceptErrors', String(acceptErrors));
    body.append('consentConfirmed', String(consentConfirmed));
    const res = await apiClient.post<WordPressResult>(`${API_BASE}/wordpress/import`, body, { headers: { ...accessHeaders(), 'Content-Type': 'multipart/form-data' }, timeout: 180_000 });
    return res.data;
  },

  /** Оборачивает следующую порцию старых хешей в bcrypt; вызывается, пока remaining не станет 0. */
  async protectWordPressHashes(): Promise<{ protected: number; remaining: number }> {
    const res = await apiClient.post<{ protected: number; remaining: number }>(`${API_BASE}/wordpress/protect-hashes`, null, { headers: accessHeaders(), timeout: 60_000 });
    return res.data;
  },

  async integrity(): Promise<IntegrityCheck[]> {
    const res = await apiClient.get<{ checks: IntegrityCheck[] }>(`${API_BASE}/integrity`, { headers: accessHeaders() });
    return res.data.checks;
  },

  /** csv — вся таблица целиком (до 100 000 строк), остальные форматы — до 5000 строк. */
  exportTable(table: string, format: DossierFormat | 'csv', q: Pick<DbTableQuery, 'search' | 'sort' | 'desc'>): Promise<void> {
    const params: Record<string, string> = { format };
    if (q.search) params.search = q.search;
    if (q.sort) params.sort = q.sort;
    if (q.desc) params.desc = 'true';
    return downloadFile(`${API_BASE}/tables/${encodeURIComponent(table)}/export`, params, `${table}.${format}`, accessHeaders());
  },
};
