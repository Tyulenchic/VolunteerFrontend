import { apiClient } from './client';
import { appendCrop } from './images';
import { downloadFile } from '../utils/downloadFile';
import type { ImageCropDto } from '../types/organization';
import type {
  AccountMergeResult, BookletAccount, BookletNumberCheck, BookletDetailsDto, BookletDto, BookletDuplicates, BookletImportReport, BookletPage, BookletPerson, BookletRequestDetailsDto,
  BookletRequestPage, BookletRequestStatus, BookletScan, BookletState,
} from '../types/booklet';

const ADMIN = '/api/admin/booklets';

export interface BookletRequestForm {
  lastName: string;
  firstName: string;
  middleName?: string;
  birthYear: number;
  phone: string;
  comment?: string;
  /** Фото лица для титульного листа (по нему узнают при выдаче): необязательно; кадр — вертикальный 3×4. */
  photo?: File | null;
  crop?: ImageCropDto | null;
}

/** Книжка со стороны волонтёра: что показать в профиле и форма для получения бумажной книжки. */
export const bookletApi = {
  state: async (): Promise<BookletState> => (await apiClient.get<BookletState>('/api/booklet')).data,

  submit: async (form: BookletRequestForm): Promise<BookletState['request']> => {
    const body = new FormData();
    body.append('lastName', form.lastName);
    body.append('firstName', form.firstName);
    if (form.middleName) body.append('middleName', form.middleName);
    body.append('birthYear', String(form.birthYear));
    body.append('phone', form.phone);
    if (form.comment) body.append('comment', form.comment);
    if (form.photo) {
      body.append('file', form.photo);
      appendCrop(body, form.crop);
    }
    const { data } = await apiClient.post<BookletState['request']>('/api/booklet/request', body, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120_000,
    });
    return data;
  },

  /** Добавить страницу скана бумажной книжки (JPG, PNG, WebP). Ответ — все страницы. */
  addScan: async (file: File): Promise<BookletScan[]> => {
    const body = new FormData();
    body.append('file', file);
    const { data } = await apiClient.post<{ scans: BookletScan[] }>('/api/booklet/scans', body, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120_000,
    });
    return data.scans;
  },

  removeScan: async (id: string): Promise<BookletScan[]> =>
    (await apiClient.delete<{ scans: BookletScan[] }>(`/api/booklet/scans/${id}`)).data.scans,
};

/** Книжки для администратора: заявки, выданные книжки, PDF, CSV и дубли. */
export const bookletAdminApi = {
  /** Люди, приславшие скан бумажной книжки, которым книжка на сайте ещё не оформлена. */
  scanQueue: async (skip: number, take: number): Promise<{ items: BookletAccount[]; total: number }> =>
    (await apiClient.get<{ items: BookletAccount[]; total: number }>(`${ADMIN}/scans`, { params: { skip, take } })).data,

  requests: async (status: BookletRequestStatus | '', skip: number, take: number): Promise<BookletRequestPage> =>
    (await apiClient.get<BookletRequestPage>(`${ADMIN}/requests`, { params: { skip, take, ...(status && { status }) } })).data,

  request: async (id: string): Promise<BookletRequestDetailsDto> =>
    (await apiClient.get<BookletRequestDetailsDto>(`${ADMIN}/requests/${id}`)).data,

  /** Номер необязателен: без него сервер берёт подходящий (V-00 и прежний id аккаунта, если свободен). */
  issue: async (id: string, number: string | null, issuedAt: string | null): Promise<BookletDto> =>
    (await apiClient.post<BookletDto>(`${ADMIN}/requests/${id}/issue`, { number: number || null, issuedAt: issuedAt || null })).data,

  reject: async (id: string, note: string): Promise<void> => { await apiClient.post(`${ADMIN}/requests/${id}/reject`, { note: note || null }); },

  search: async (q: string, withoutAccount: boolean | null, skip: number, take: number): Promise<BookletPage> =>
    (await apiClient.get<BookletPage>(ADMIN, { params: { skip, take, ...(q.trim() && { q: q.trim() }), ...(withoutAccount !== null && { withoutAccount }) } })).data,

  get: async (id: string): Promise<BookletDetailsDto> => (await apiClient.get<BookletDetailsDto>(`${ADMIN}/${id}`)).data,

  ofUser: async (userId: string): Promise<BookletDto | null> =>
    (await apiClient.get<{ booklet: BookletDto | null }>(`${ADMIN}/by-user/${userId}`)).data.booklet,

  /** Как запишется вписанный номер, свободен ли он и чья книжка его занимает; except — правимая книжка. */
  checkNumber: async (value: string, except?: string): Promise<BookletNumberCheck> =>
    (await apiClient.get<BookletNumberCheck>(`${ADMIN}/number-check`, { params: { value, except } })).data,

  /** Найти аккаунт, которому выдать книжку: по почте, логину, ФИО, идентификатору, старому id или номеру книжки. */
  accounts: async (q: string): Promise<BookletAccount[]> =>
    (await apiClient.get<{ items: BookletAccount[] }>(`${ADMIN}/accounts`, { params: { q } })).data.items,

  create: async (person: BookletPerson & { number?: string | null; userId?: string | null }): Promise<BookletDto> =>
    (await apiClient.post<BookletDto>(ADMIN, { ...person, number: person.number || null, userId: person.userId || null })).data,

  update: async (id: string, person: BookletPerson): Promise<BookletDto> => (await apiClient.put<BookletDto>(`${ADMIN}/${id}`, person)).data,

  /** Только системный администратор. */
  changeNumber: async (id: string, number: string): Promise<BookletDto> =>
    (await apiClient.put<BookletDto>(`${ADMIN}/${id}/number`, { number })).data,

  /** null — снять книжку с аккаунта. */
  reassign: async (id: string, userId: string | null): Promise<BookletDto> =>
    (await apiClient.put<BookletDto>(`${ADMIN}/${id}/account`, { userId })).data,

  duplicates: async (): Promise<BookletDuplicates> => (await apiClient.get<BookletDuplicates>(`${ADMIN}/duplicates`)).data,

  /** Склейка дублей (только системный администратор): всё с дубля переходит на основной, дубль закрывается. */
  mergeAccounts: async (primaryId: string, duplicateId: string): Promise<AccountMergeResult> =>
    (await apiClient.post<AccountMergeResult>(`${ADMIN}/duplicates/merge`, { primaryId, duplicateId })).data,

  /** Скачивает CSV со всеми книжками. */
  exportCsv: (): Promise<void> => downloadFile(`${ADMIN}/export`, {}, 'booklets.csv'),

  /** Проверка файла без записи (dryRun) или загрузка; в ответе — что исправлено и что не прошло. */
  importCsv: async (file: File, dryRun: boolean): Promise<BookletImportReport> => {
    const body = new FormData();
    body.append('file', file);
    body.append('dryRun', String(dryRun));
    const { data } = await apiClient.post<BookletImportReport>(`${ADMIN}/import`, body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 });
    return data;
  },

  /** Скачивает PDF титульного листа. */
  downloadPdf: (id: string, label: string): Promise<void> => downloadFile(`${ADMIN}/${id}/pdf`, {}, `booklet-${label}.pdf`),

  /** Открывает PDF в новой вкладке, чтобы сразу отправить на печать. */
  async openPdf(id: string): Promise<void> {
    const tab = window.open('', '_blank');
    try {
      const { data } = await apiClient.get<Blob>(`${ADMIN}/${id}/pdf`, { responseType: 'blob', timeout: 120_000 });
      const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (e) {
      tab?.close();
      throw e;
    }
  },
};
