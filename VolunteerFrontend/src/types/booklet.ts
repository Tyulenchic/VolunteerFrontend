/** Добровольческая книжка: то, что приходит с сервера (BookletService). */

export type BookletRequestStatus = 'Pending' | 'Issued' | 'Rejected';

export interface BookletDto {
  id: string;
  number: number;
  /** Номер в стандартном виде: V-00414. */
  label: string;
  lastName: string;
  firstName: string;
  middleName: string | null;
  birthYear: number;
  /** Дата выдачи, ГГГГ-ММ-ДД. */
  issuedAt: string | null;
  hasPhoto: boolean;
  photoUrl: string | null;
  version: number;
  createdAt: string;
  updatedAt: string | null;
  /** Только администратору. */
  userId?: string | null;
  accountEmail?: string | null;
  accountName?: string | null;
  /** Аккаунт удалён: книжка хранит номер и данные и ждёт новый аккаунт этого человека. */
  accountDeleted?: boolean;
}

export interface BookletRequestDto {
  id: string;
  status: BookletRequestStatus;
  lastName: string;
  firstName: string;
  middleName: string | null;
  birthYear: number;
  phone: string;
  comment: string | null;
  hasPhoto: boolean;
  photoUrl: string | null;
  createdAt: string;
  handledAt: string | null;
  adminNote: string | null;
  bookletLabel: string | null;
  /** Только администратору. */
  userId?: string;
  accountEmail?: string;
  bookletId?: string | null;
}

export interface BookletState {
  booklet: BookletDto | null;
  request: BookletRequestDto | null;
  /** Форма открыта: книжки ещё нет, заявки нет (или прошлая заявка отклонена). */
  canRequest: boolean;
  /** Страницы бумажной книжки, которую человек уже получил раньше (скан или фото). */
  scans?: BookletScan[];
  /** Сколько страниц можно загрузить. */
  maxScans?: number;
}

/** Страница скана бумажной книжки. Адреса не публичные: открываются только с токеном (владелец и админы книжек). */
export interface BookletScan {
  id: string;
  url: string;
  thumbnailUrl: string;
  uploadedAt: string;
}

export interface BookletAccountRef { id: string; email: string; name: string }

/** Аккаунт, которому администратор присваивает номер книжки: всё, что нужно сверить перед выдачей. */
export interface BookletAccount {
  /** Идентификатор аккаунта на сайте. */
  id: string;
  email: string;
  name: string;
  lastName: string | null;
  firstName: string | null;
  middleName: string | null;
  birthYear: number | null;
  phone: string | null;
  role: string;
  /** id на старом сайте (WordPress): из него складывается номер V-00…; null — аккаунт создан на новом сайте. */
  legacyWpId: number | null;
  userLogin: string | null;
  /** Номер, который человек сам вписал в профиль. */
  profileBookNumber: string | null;
  /** Уже выданная книжка этого аккаунта. */
  bookletLabel: string | null;
  /** V-00 и старый id, если такой номер ещё свободен. */
  suggestedLabel: string | null;
  /** Сканы бумажной книжки, которые прислал человек: по ним сверяют номер и данные. */
  scans?: BookletScan[];
}

export interface BookletRequestDetailsDto extends BookletRequestDto {
  /** Аккаунт, подавший заявку (null — аккаунт удалён). */
  account?: BookletAccount | null;
  /** Сканы бумажной книжки этого человека, если он их прислал. */
  scans?: BookletScan[];
  sameBooklets: BookletDto[];
  sameAccounts: BookletAccountRef[];
  suggestedNumber: number;
  suggestedLabel: string;
}

export interface BookletDetailsDto extends BookletDto {
  sameBooklets: BookletDto[];
  freeAccounts: BookletAccountRef[];
  /** Сканы бумажной книжки, присланные владельцем аккаунта. */
  scans?: BookletScan[];
}

export interface BookletRequestPage { items: BookletRequestDto[]; total: number; pending: number }
export interface BookletPage { items: BookletDto[]; total: number }

/** Аккаунт в группе похожих. reasons — что совпало: 'name' (ФИО и год рождения) и/или 'phone'. */
export interface DuplicateAccount {
  id: string; email: string; name: string; bookletLabel: string | null;
  role: string; phone: string; reasons: ('name' | 'phone')[]; createdAt: string | null; lastLoginAt: string | null;
}

/** Что перенесено на основной аккаунт при склейке. */
export interface AccountMergeResult {
  primaryId: string; primaryEmail: string; booklet: string | null; bookletRequest: boolean; bookletScans?: number;
  participations: number; memberships: number; organizationApplications: number; feedback: number;
}

export interface BookletDuplicates {
  accounts: DuplicateAccount[][];
  orphans: (BookletDto & { candidates: BookletAccountRef[] })[];
}

export interface BookletImportLine { line: number; reason: string }
export interface BookletImportFix { line: number; field: string; from: string; to: string }

export interface BookletImportReport {
  dryRun: boolean;
  lines: number;
  created: number;
  skipped: BookletImportLine[];
  conflicts: BookletImportLine[];
  fixes: BookletImportFix[];
  errors: BookletImportLine[];
  notes: string[];
}

export interface BookletPerson {
  lastName: string;
  firstName: string;
  middleName?: string | null;
  birthYear: number;
  issuedAt?: string | null;
}
