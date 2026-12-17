import type { FakeServer, RouteResult } from "./fakeServer";
import { setTokens } from "../auth/session";

/**
 * Ответы в точности как у PHP-бэкенда (volunteer-pmr-api), чтобы тесты фронтенда шли по настоящему контракту.
 * Источники формы (сверено с main 61ad57e):
 * - мероприятие: src/Infrastructure/Persistence/DbalEventReadModel.php::present() и EventPresenter::event();
 * - новость: src/Infrastructure/Persistence/DbalNewsReadModel.php::present();
 * - страница списка: EventService::page() / NewsService::list(); skip/take через Application/Paging::normalize();
 * - ошибка: src/Http/ErrorBody.php ({ error, code, traceId }) и ExceptionListener::map();
 * - категории: EventCategoryService::list().
 * Типы здесь описывают ответ PHP, а не типы фронтенда: расхождение между ними — находка, а не повод подгонять JSON.
 */

export type PhpCrop = { x: number; y: number; width: number; height: number } | null;

export interface PhpEvent {
  id: string; title: string; description: string; location: string;
  startsAt: string; endsAt: string; maxParticipants: number | null;
  imageUrl: string | null; category: string; approvedCount: number;
  status: "Draft" | "Published" | "Cancelled" | "Completed" | "Archived";
  createdByUserId: string; createdAt: string; updatedAt: string | null;
  imageThumbnailUrl: string | null; imageCrop: PhpCrop; imageTileCrop: PhpCrop;
  organization: null; tags: string[]; scheduledPublishAt: string | null;
}

export interface PhpNews {
  id: string; title: string; content: string; summary: string | null; imageUrl: string | null;
  status: "Draft" | "Published" | "Archived"; authorId: string; authorFullName: string | null;
  createdAt: string; updatedAt: string | null; publishedAt: string | null;
  imageThumbnailUrl: string | null; imageCrop: PhpCrop; imageTileCrop: PhpCrop;
}

/** Paging::DEFAULT_TAKE / Paging::MAX_TAKE. */
export const PHP_DEFAULT_TAKE = 20;
export const PHP_MAX_TAKE = 100;

/** Paging::normalize(): skip не меньше 0, take <= 0 → 20, больше 100 → 100. */
export function phpPaging(skipRaw: unknown, takeRaw: unknown, defaultTake: number): [number, number] {
  const skip = toInt(skipRaw, 0);
  const take = toInt(takeRaw, defaultTake);
  return [Math.max(0, skip), take <= 0 ? PHP_DEFAULT_TAKE : Math.min(take, PHP_MAX_TAKE)];
}

/** Symfony InputBag::getInt(): нечисловое значение → 0, отсутствующее → значение по умолчанию. */
function toInt(v: unknown, fallback: number): number {
  if (v === undefined || v === null) return fallback;
  const n = Number.parseInt(String(v), 10);
  return Number.isNaN(n) ? 0 : n;
}

const uuid = (n: number, prefix = "e") =>
  `${(prefix === "e" ? "0e" : "0a")}${n.toString(16).padStart(6, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z"); // Format::date: Y-m-d\TH:i:s\Z

/** Опубликованное предстоящее мероприятие номер n (1…). createdAt растёт с номером: чем больше n, тем новее. */
export function phpEvent(n: number, over: Partial<PhpEvent> = {}): PhpEvent {
  const starts = new Date(Date.UTC(2030, 0, 1, 10, 0, 0) + n * 86_400_000);
  const ends = new Date(starts.getTime() + 4 * 3_600_000);
  return {
    id: uuid(n), title: `Мероприятие №${String(n).padStart(3, "0")}`, description: "Приходите помогать",
    location: "Тирасполь, набережная", startsAt: iso(starts), endsAt: iso(ends), maxParticipants: 10,
    imageUrl: null, category: "Ecological", approvedCount: 0, status: "Published",
    createdByUserId: "0c000000-0000-4000-8000-000000000001", createdAt: iso(new Date(Date.UTC(2029, 0, 1) + n * 60_000)),
    updatedAt: null, imageThumbnailUrl: null, imageCrop: null, imageTileCrop: null, organization: null, tags: [],
    scheduledPublishAt: null, ...over,
  };
}

export function phpNews(n: number, over: Partial<PhpNews> = {}): PhpNews {
  const created = iso(new Date(Date.UTC(2026, 0, 1) + n * 3_600_000));
  return {
    id: uuid(n, "n"), title: `Новость №${String(n).padStart(3, "0")}`, content: "Текст новости", summary: null,
    imageUrl: null, status: "Published", authorId: "0c000000-0000-4000-8000-000000000001", authorFullName: null,
    createdAt: created, updatedAt: null, publishedAt: created, imageThumbnailUrl: null, imageCrop: null, imageTileCrop: null,
    ...over,
  };
}

/** Тело ошибки PHP: ErrorBody::create(). */
export function phpError(status: number, error: string, code: string): RouteResult {
  return { status, data: { error, code, traceId: "0123456789abcdef" } };
}
/** Необработанное исключение (ExceptionListener::map, ветка default) — 500. */
export const php500 = phpError(500, "Внутренняя ошибка сервера.", "InternalServerError");
/** Недоступна БД (ConnectionException) — 503. */
export const php503 = phpError(503, "База данных временно недоступна. Повторите попытку через минуту.", "DbException");

const BUILT_IN_CATEGORIES: [string, string][] = [
  ["Veterans", "Ветераны"], ["Medical", "Медицина"], ["Donation", "Донорство"], ["Animals", "Животные"],
  ["HealthyLife", "ЗОЖ"], ["Culture", "Культура"], ["Education", "Образование"], ["Media", "Медиа"],
  ["Social", "Социальное"], ["Events", "События"], ["Patriotic", "Патриотическое"], ["Urban", "Городская среда"],
  ["Ecological", "Экологическое"],
];

/**
 * Подключает к FakeServer публичные маршруты PHP-бэкенда поверх «базы» из массивов.
 * Списки отдаются так же, как на сервере: фильтр по статусу, сортировка, Paging::normalize, totalCount по всей выборке.
 */
export function installPhpPublicApi(server: FakeServer, db: { events?: PhpEvent[]; news?: PhpNews[] }) {
  const events = () => db.events ?? [];
  const news = () => db.news ?? [];

  server.routes.set("GET /api/events/categories", () => ({
    status: 200, data: BUILT_IN_CATEGORIES.map(([value, label]) => ({ value, label, builtIn: true })),
  }));

  // EventController::actual → EventService::listing(Published) → DbalEventReadModel::all(): ORDER BY e.created_at DESC, e.id
  server.routes.set("GET /api/events/actual", ({ params }) => {
    const [skip, take] = phpPaging(params.skip, params.take, 20);
    const ctg = typeof params.ctg === "string" && params.ctg !== "" ? params.ctg : null;
    const rows = events()
      .filter(e => e.status === "Published" && (ctg === null || e.category === ctg))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    return { status: 200, data: { items: rows.slice(skip, skip + take), totalCount: rows.length, skip, take, status: "Published", category: ctg } };
  });

  // EventController::details: чужие черновики и архив — та же 404, что и несуществующее мероприятие.
  server.routes.set("GET /api/events/:id", ({ path }) => {
    const e = events().find(x => x.id === path.id && x.status !== "Draft" && x.status !== "Archived");
    return e ? { status: 200, data: e } : phpError(404, `Мероприятие с ID '${path.id}' не найдено.`, "EventNotFound");
  });

  // NewsController::actual → NewsService::list(Published): ORDER BY n.created_at DESC, n.id
  server.routes.set("GET /api/news/actual", ({ params }) => {
    const [skip, take] = phpPaging(params.skip, params.take, 10);
    const rows = news().filter(n => n.status === "Published")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    return { status: 200, data: { items: rows.slice(skip, skip + take), totalCount: rows.length, skip, take } };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Авторизованная часть: пользователь, заявки, админка заявок.
// ─────────────────────────────────────────────────────────────────────────────

/** ErrorBody::forStatus() для 401 и 403 (AuthorizationListener). */
export const php401 = phpError(401, "Требуется вход в систему. Войдите и повторите действие.", "Unauthorized");
export const php403 = phpError(403, "Недостаточно прав для этого действия.", "Forbidden");
/** ExceptionListener::map: OptimisticLockException (две правки одной записи одновременно). */
export const php409Concurrency = phpError(409, "Данные изменились, повторите запрос.", "DbUpdateConcurrency");

export type PhpRole = "Volunteer" | "Organizer" | "Admin";
export type PhpParticipationStatus = "Pending" | "Approved" | "Rejected" | "Withdrawn" | "AttendanceConfirmed" | "Cancelled";

export interface PhpUser {
  id: string; email: string; firstName: string | null; lastName: string | null; role: PhpRole;
  /** Только у Admin: null — системный администратор, список — администратор контента с этими разделами. */
  adminSections: string[] | null;
}

/** Строка таблицы participations (то, что тест проверяет «в БД»). */
export interface PhpParticipationRow {
  id: string; eventId: string; userId: string; status: PhpParticipationStatus;
  adminComment: string | null; withdrawalReason: string | null; createdAt: string; updatedAt: string | null;
}

export interface PhpFeedbackRow {
  id: string; name: string; email: string; message: string; userId: string | null; createdAt: string;
  /** Кем из администраторов прочитано (FeedbackService::readBy). */
  readBy: Set<string>;
  replies: { id: string; message: string; adminId: string; adminName: string; createdAt: string }[];
}

export interface PhpReportRow {
  id: string; reporterUserId: string; targetUserId: string; reason: string; comment: string | null;
  status: "Open" | "Resolved" | "Dismissed"; resolution: string | null; resolutionNote: string | null; createdAt: string; resolvedAt: string | null;
}

export const phpUser = (n: number, over: Partial<PhpUser> = {}): PhpUser => ({
  id: `0c${n.toString(16).padStart(6, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`,
  email: `user${n}@example.test`, firstName: "Анна", lastName: `Петрова${n}`, role: "Volunteer", adminSections: null, ...over,
});

/** UserPresenter::owner() — ответ GET /api/users/me. */
export function phpOwnProfile(u: PhpUser) {
  return {
    id: u.id, email: u.email, emailConfirmed: true, firstName: u.firstName, lastName: u.lastName, bio: null, role: u.role,
    ...(u.role === "Admin" ? { adminSections: u.adminSections } : {}),
    isActive: true, avatarUrl: null, createdAt: "2026-01-01T10:00:00Z", updatedAt: null, middleName: null, birthYear: null,
    city: null, bookNumber: null, socialLinks: [], publicFields: [], phoneNumber: null, avatarThumbnailUrl: null,
    avatarCrop: null, avatarStatus: null, avatarPreviewUrl: null, isProfileClosed: false, userLogin: null,
    displayName: null, organizations: [], coverUrl: null, coverStatus: null, coverPreviewUrl: null,
  };
}

/**
 * «Сервер с базой»: состояние лежит в массивах, маршруты повторяют проверки PHP (вход, права, статусы, места).
 * Вошедший пользователь — тот, чей access-токен совпадает с FakeServer.validAccess (refresh ротирует его как настоящий).
 */
export class PhpWorld {
  events: PhpEvent[] = [];
  news: PhpNews[] = [];
  users: PhpUser[] = [];
  participations: PhpParticipationRow[] = [];
  /** Кто вошёл (id из users); null — гость. */
  sessionUserId: string | null = null;
  private seq = 0;
  private clock = Date.UTC(2026, 11, 17, 9, 0, 0);

  private server: FakeServer;

  constructor(server: FakeServer) {
    this.server = server;
    installPhpPublicApi(server, this);
    this.installAuthorized();
    this.installAdminContent();
    this.installAdminSections();
  }

  // ── T7: обращения, жалобы, блокировка ──
  feedback: PhpFeedbackRow[] = [];
  reports: PhpReportRow[] = [];
  /** Пользователи вне сессии (цели жалоб, блокировки): isActive и причина блокировки, как в таблице users. */
  accounts = new Map<string, { isActive: boolean; blockReason: string | null }>();
  /** Когда администратор последний раз открывал страницу обращений (FeedbackService::markSeen). */
  feedbackSeenAt = new Map<string, string>();
  /** Писем, отправленных через SMTP-шлюз (тестовый двойник, реальная почта не уходит). */
  sentMail: { to: string; body: string }[] = [];
  /** true — SMTP-шлюз отказывает (EmailDeliveryFailedException → 503). */
  mailDown = false;

  feedbackItem(n: number, over: Partial<PhpFeedbackRow> = {}): PhpFeedbackRow {
    const row: PhpFeedbackRow = {
      id: `0f${n.toString(16).padStart(6, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`,
      name: "Ольга", email: "olga@example.org", message: "Хочу в волонтёры", userId: null,
      createdAt: this.now(), readBy: new Set(), replies: [], ...over,
    };
    this.feedback.push(row);
    return row;
  }

  report(n: number, target: PhpUser, over: Partial<PhpReportRow> = {}): PhpReportRow {
    if (!this.users.includes(target)) this.users.push(target);
    const row: PhpReportRow = {
      id: `0b${n.toString(16).padStart(6, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`,
      reporterUserId: "0c000000-0000-4000-8000-0000000000ff", targetUserId: target.id, reason: "InappropriateName",
      comment: null, status: "Open", resolution: null, resolutionNote: null, createdAt: this.now(), resolvedAt: null, ...over,
    };
    this.reports.push(row);
    return row;
  }

  account(id: string) {
    if (!this.accounts.has(id)) this.accounts.set(id, { isActive: true, blockReason: null });
    return this.accounts.get(id)!;
  }

  private presentFeedback(f: PhpFeedbackRow, adminId: string) {
    return { id: f.id, name: f.name, email: f.email, message: f.message, userId: f.userId, isRead: f.readBy.has(adminId), createdAt: f.createdAt, replies: f.replies };
  }

  /** Категории, добавленные администратором (CustomEventCategory): code = custom- + 12 hex. */
  customCategories: { value: string; label: string; builtIn: false }[] = [];

  private installAdminContent() {
    const s = this.server;
    const admin = (auth: string | undefined, section: string) => this.who(auth, section);
    const isUser = (u: PhpUser | RouteResult): u is PhpUser => typeof u === "object" && "id" in u;

    // FeedbackController::list → FeedbackService::list: isRead — прочитано ЭТИМ администратором; новые сверху.
    s.routes.set("GET /api/feedback", ({ authorization, params }) => {
      const u = admin(authorization, "feedback");
      if (!isUser(u)) return u;
      const [skip, take] = phpPaging(params.skip, params.take, 20);
      const isRead = params.isRead === undefined ? null : String(params.isRead) === "true" || String(params.isRead) === "1";
      const rows = this.feedback.filter(f => isRead === null || f.readBy.has(u.id) === isRead)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { status: 200, data: { items: rows.slice(skip, skip + take).map(f => this.presentFeedback(f, u.id)), totalCount: rows.length, skip, take } };
    });
    // FeedbackService::counters: unreadCount — непрочитанные, пришедшие после последнего открытия страницы.
    s.routes.set("GET /api/feedback/unread-count", ({ authorization }) => {
      const u = admin(authorization, "feedback");
      if (!isUser(u)) return u;
      const since = this.feedbackSeenAt.get(u.id) ?? "";
      const unread = this.feedback.filter(f => !f.readBy.has(u.id));
      return { status: 200, data: { unreadCount: unread.filter(f => f.createdAt > since).length, totalUnread: unread.length } };
    });
    s.routes.set("POST /api/feedback/seen", ({ authorization }) => {
      const u = admin(authorization, "feedback");
      if (!isUser(u)) return u;
      this.feedbackSeenAt.set(u.id, this.now());
      return { status: 204 };
    });
    s.routes.set("POST /api/feedback/:id/read", ({ authorization, path }) => {
      const u = admin(authorization, "feedback");
      if (!isUser(u)) return u;
      const f = this.feedback.find(x => x.id === path.id);
      if (!f) return phpError(404, "Обращение не найдено.", "NotFound");
      f.readBy.add(u.id);
      return { status: 204 };
    });
    // FeedbackController::reply: длина 2…MAX; письмо уходит через SMTP; при отказе почты — 503 и ответ не сохраняется.
    s.routes.set("POST /api/feedback/:id/replies", ({ authorization, path, body }) => {
      const u = admin(authorization, "feedback");
      if (!isUser(u)) return u;
      const f = this.feedback.find(x => x.id === path.id);
      if (!f) return phpError(404, "Обращение не найдено.", "NotFound");
      const message = (body as { message?: unknown } | undefined)?.message;
      if (typeof message !== "string") return { status: 400, data: { message: "Validation failed", errors: { message: ["Поле должно быть строкой."] } } };
      if (message.length < 2) return { status: 400, data: { message: "Validation failed", errors: { Message: ["Длина должна быть от 2 до 5000 символов."] } } };
      if (this.mailDown) return phpError(503, "Не удалось отправить ответ на почту. Повторите попытку позже.", "EmailDeliveryFailed");
      const reply = { id: `0e${(++this.seq).toString(16).padStart(6, "0")}-0000-4000-8000-000000000000`, message, adminId: u.id, adminName: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim(), createdAt: this.now() };
      f.replies.push(reply);
      f.readBy.add(u.id);
      this.sentMail.push({ to: f.email, body: message });
      return { status: 201, data: reply };
    });

    // AdminModerationController::reports → DbalAdminReadModel::reports; status — фильтр, неверное значение → 400.
    s.routes.set("GET /api/admin/moderation/reports", ({ authorization, params }) => {
      const u = admin(authorization, "moderation");
      if (!isUser(u)) return u;
      const [skip, take] = phpPaging(params.skip, params.take, 20);
      const status = typeof params.status === "string" && params.status !== "" ? params.status : null;
      const rows = this.reports.filter(r => status === null || r.status === status).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        status: 200,
        data: {
          items: rows.slice(skip, skip + take).map(r => {
            const t = this.users.find(x => x.id === r.targetUserId)!;
            return { id: r.id, reporterUserId: r.reporterUserId, targetUserId: r.targetUserId, targetDisplayName: `${t.firstName ?? ""} ${t.lastName ?? ""}`.trim(), reason: r.reason, comment: r.comment, status: r.status, resolution: r.resolution, resolutionNote: r.resolutionNote, createdAt: r.createdAt, resolvedAt: r.resolvedAt };
          }),
          totalCount: rows.length, skip, take,
        },
      };
    });
    // ModerationService::resolveReport + ContentReport::close: повторно нельзя; пустая заметка → null; BlockUser блокирует.
    s.routes.set("POST /api/admin/moderation/reports/:id/resolve", ({ authorization, path, body }) => {
      const u = admin(authorization, "moderation");
      if (!isUser(u)) return u;
      const r = this.reports.find(x => x.id === path.id);
      if (!r) return phpError(404, `Жалоба ${path.id} не найдена.`, "NotFound");
      const { resolution, note } = (body ?? {}) as { resolution?: string; note?: string | null };
      if (!resolution || !["Dismiss", "ResetProfileText", "RemoveAvatar", "BlockUser"].includes(resolution)) {
        return { status: 400, data: { message: "Validation failed", errors: { Resolution: ["Поле обязательно для заполнения."] } } };
      }
      if (r.status !== "Open") return phpError(400, "Жалоба уже рассмотрена.", "Domain");
      if (resolution === "RemoveAvatar") return phpError(400, "У пользователя нет аватара.", "Domain");
      if (resolution === "BlockUser") this.account(r.targetUserId).isActive = false;
      const text = note === null || note === undefined || note.trim() === "" ? null : note.trim();
      r.resolution = resolution; r.resolutionNote = text; r.resolvedAt = this.now();
      r.status = resolution === "Dismiss" ? "Dismissed" : "Resolved";
      return { status: 204 };
    });

    // EventCategoryService::list / create
    s.routes.set("GET /api/events/categories", () => ({
      status: 200, data: [...BUILT_IN_CATEGORIES.map(([value, label]) => ({ value, label, builtIn: true })), ...this.customCategories],
    }));
    s.routes.set("POST /api/events/categories", ({ authorization, body }) => {
      const u = admin(authorization, "events");
      if (!isUser(u)) return u;
      const raw = (body as { name?: unknown } | undefined)?.name;
      if (typeof raw !== "string" || raw.trim() === "") return { status: 400, data: { message: "Validation failed", errors: { name: ["Укажите название категории."] } } };
      const name = raw.trim().split(/\s+/u).join(" ");
      const builtIn = BUILT_IN_CATEGORIES.find(([, label]) => label.toLowerCase() === name.toLowerCase());
      if (builtIn) return phpError(409, `Категория «${builtIn[1]}» уже есть в списке.`, "Conflict");
      if (this.customCategories.some(c => c.label.toLowerCase() === name.toLowerCase())) return phpError(409, `Категория «${name}» уже есть в списке.`, "Conflict");
      const created = { value: `custom-${(++this.seq).toString(16).padStart(12, "a")}`, label: name, builtIn: false as const };
      this.customCategories.push(created);
      return { status: 201, data: created };
    });

    // OrganizationsController::list → { items, totalCount, skip, take }
    s.routes.set("GET /api/organizations", ({ params }) => {
      const [skip, take] = phpPaging(params.skip, params.take, 20);
      return { status: 200, data: { items: [], totalCount: 0, skip, take } };
    });

    // EventController::create → EventData::validated + Event::create (Draft) + schedulePublication; ответ EventPresenter, 201.
    s.routes.set("POST /api/events", ({ authorization, body }) => {
      const u = admin(authorization, "events");
      if (!isUser(u)) return u;
      const b = (body ?? {}) as Record<string, unknown>;
      const errors: Record<string, string[]> = {};
      const str = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : null);
      const category = str("category");
      const known = category !== null && (BUILT_IN_CATEGORIES.some(([v]) => v === category) || this.customCategories.some(c => c.value === category));
      if (category !== null && category.trim() !== "" && !known) return { status: 400, data: { message: "Validation failed", errors: { Category: ["Такой категории нет. Выберите категорию из списка."] } } };
      for (const [k, f] of [["title", "Title"], ["description", "Description"], ["location", "Location"], ["startsAt", "StartsAt"], ["endsAt", "EndsAt"], ["category", "Category"]] as const) {
        if (!str(k) || str(k)!.trim() === "") errors[f] = ["Поле обязательно для заполнения."];
      }
      const max = b.maxParticipants;
      if (max !== undefined && max !== null && (typeof max !== "number" || max < 1)) errors.MaxParticipants = ["Лимит участников должен быть не менее 1."];
      if (Object.keys(errors).length) return { status: 400, data: { message: "Validation failed", errors } };
      const startsAt = new Date(str("startsAt")!), endsAt = new Date(str("endsAt")!);
      const seen = new Set<string>();
      const tags = (Array.isArray(b.tags) ? b.tags : []).map(t => String(t).trim().replace(/^#+/, "").split(/\s+/u).filter(Boolean).join(" "))
        .filter(t => t !== "" && !seen.has(t.toLowerCase()) && (seen.add(t.toLowerCase()), true));
      if (tags.length > 10) return phpError(400, "У мероприятия может быть не более 10 тегов.", "Domain");
      const publishAt = str("publishAt");
      if (publishAt !== null) {
        if (new Date(publishAt) >= endsAt) return phpError(400, "Время публикации должно быть раньше окончания мероприятия.", "Domain");
      }
      const event = phpEvent(1000 + ++this.seq, {
        title: str("title")!, description: str("description")!, location: str("location")!,
        startsAt: iso(startsAt), endsAt: iso(endsAt), maxParticipants: (max as number | null | undefined) ?? null,
        category: category!, status: "Draft", tags, createdByUserId: u.id, createdAt: this.now(),
        scheduledPublishAt: publishAt === null ? null : iso(new Date(publishAt)),
      });
      this.events.push(event);
      return { status: 201, data: event };
    });

    // AdminController::block → AdminUserService::block → User::block: причина обрезается, пустая → null, ≤ 1000 символов.
    s.routes.set("POST /api/admin/users/:userId/block", ({ authorization, path, body }) => {
      const u = admin(authorization, "users");
      if (!isUser(u)) return u;
      const reason = (body as { reason?: unknown } | undefined)?.reason ?? null;
      if (reason !== null && typeof reason !== "string") return { status: 400, data: { message: "Validation failed", errors: { reason: ["Поле должно быть строкой."] } } };
      if (typeof reason === "string" && reason.length > 1000) return { status: 400, data: { message: "Validation failed", errors: { Reason: ["Длина не должна превышать 1000 символов."] } } };
      if (path.userId === u.id) return phpError(400, "Нельзя заблокировать самого себя.", "Domain");
      if (!this.users.some(x => x.id === path.userId)) return phpError(404, `Пользователь с ID '${path.userId}' не найден.`, "UserNotFound");
      const acc = this.account(path.userId);
      if (acc.isActive) {
        const text = typeof reason === "string" ? reason.trim() : null;
        acc.isActive = false;
        acc.blockReason = text === null || text === "" ? null : text;
      }
      return { status: 204 };
    });
  }

  /** Пишется в журнал аудита при смене прав (AuditActionType::AdminSectionsChanged). */
  audit: string[] = [];

  /**
   * AdminController::setAdminSections → AdminUserService::setAdminSections → User::restrictAdminTo.
   * Только системный администратор; sections: null — полный доступ, список — нормализуется AdminSection::normalize
   * (лишнее отбрасывается, порядок меню, без повторов). Себе нельзя (400 Domain), не администратору нельзя (400 Domain).
   */
  private installAdminSections() {
    const GRANTABLE = ["dashboard", "analytics", "events", "participations", "users", "organizations", "feedback", "news", "videos", "moderation", "content", "booklets"];
    this.server.routes.set("PUT /api/admin/users/:userId/admin-sections", ({ authorization, path, body }) => {
      const u = this.who(authorization, "users");
      if (!(typeof u === "object" && "id" in u)) return u;
      if (u.adminSections !== null) return php403;
      const b = (body ?? {}) as Record<string, unknown>;
      const raw = b.sections;
      if (raw !== null && raw !== undefined && (!Array.isArray(raw) || raw.some(x => typeof x !== "string")))
        return { status: 400, data: { message: "Validation failed", errors: { sections: ["Ожидается список строк."] } } };
      if (raw === undefined) return { status: 400, data: { message: "Validation failed", errors: { Sections: ["Укажите список разделов или null для системного администратора."] } } };
      if (path.userId === u.id) return phpError(400, "Нельзя изменить права разделов собственную учётную запись.", "Domain");
      const target = this.users.find(x => x.id === path.userId);
      if (!target) return phpError(404, `Пользователь с ID '${path.userId}' не найден.`, "UserNotFound");
      if (target.role !== "Admin") return phpError(400, "Права разделов можно настроить только администратору.", "Domain");
      const wanted = new Set(raw as string[] | null ?? []);
      target.adminSections = raw === null ? null : GRANTABLE.filter(k => wanted.has(k));
      this.audit.push(target.adminSections === null ? "все разделы" : `разделы: ${target.adminSections.join(", ") || "нет"}`);
      return { status: 200, data: { adminSections: target.adminSections } };
    });
  }

  /** Войти пользователем: токены в localStorage такие, какие FakeServer считает действующими. */
  signIn(user: PhpUser) {
    if (!this.users.includes(user)) this.users.push(user);
    this.sessionUserId = user.id;
    setTokens(this.server.validAccess, this.server.validRefresh);
  }

  rowsOf(eventId: string, userId?: string) {
    return this.participations.filter(p => p.eventId === eventId && (userId === undefined || p.userId === userId));
  }

  addParticipation(eventId: string, userId: string, status: PhpParticipationStatus = "Pending"): PhpParticipationRow {
    const row: PhpParticipationRow = {
      id: `0d${(++this.seq).toString(16).padStart(6, "0")}-0000-4000-8000-${this.seq.toString(16).padStart(12, "0")}`,
      eventId, userId, status, adminComment: null, withdrawalReason: null, createdAt: this.now(), updatedAt: null,
    };
    this.participations.push(row);
    return row;
  }

  private now() { this.clock += 60_000; return iso(new Date(this.clock)); }

  /** AuthorizationListener: нет/просрочен токен → 401; не та роль или нет раздела → 403. */
  private who(authorization: string | undefined, admin?: string): PhpUser | RouteResult {
    if (!this.sessionUserId || authorization !== `Bearer ${this.server.validAccess}`) return php401;
    const user = this.users.find(u => u.id === this.sessionUserId);
    if (!user) return php401;
    if (admin && (user.role !== "Admin" || (user.adminSections !== null && !user.adminSections.includes(admin)))) return php403;
    return user;
  }

  /** DbalParticipationReadModel::ofUser / ParticipationPresenter::participation. */
  private present(p: PhpParticipationRow) {
    const event = this.events.find(e => e.id === p.eventId)!;
    const user = this.users.find(u => u.id === p.userId)!;
    return {
      id: p.id, eventId: p.eventId, eventTitle: event.title, userId: p.userId,
      userFullName: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim(), status: p.status, adminComment: p.adminComment,
      createdAt: p.createdAt, updatedAt: p.updatedAt, withdrawalReason: p.withdrawalReason,
    };
  }

  /** Хук для теста: что вернуть вместо обычного ответа (сбой, гонка). Возвращает undefined — обычная обработка. */
  intercept: Partial<Record<"apply" | "approve" | "mine" | "adminList", (row?: PhpParticipationRow) => RouteResult | undefined>> = {};

  private installAuthorized() {
    const s = this.server;

    s.routes.set("GET /api/users/me", ({ authorization }) => {
      const u = this.who(authorization);
      return "id" in (u as PhpUser) ? { status: 200, data: phpOwnProfile(u as PhpUser) } : u as RouteResult;
    });

    s.routes.set("GET /api/users/me/participations", ({ authorization }) => {
      const u = this.who(authorization);
      if (!("id" in (u as PhpUser))) return u as RouteResult;
      const forced = this.intercept.mine?.();
      if (forced) return forced;
      return { status: 200, data: this.participations.filter(p => p.userId === (u as PhpUser).id).map(p => this.present(p)) };
    });

    // ParticipationService::apply: опубликовано, не закончилось, нет активной заявки, есть места; отозванная — переподаётся.
    s.routes.set("POST /api/events/:eventId/apply", ({ authorization, path }) => {
      const u = this.who(authorization);
      if (!("id" in (u as PhpUser))) return u as RouteResult;
      const user = u as PhpUser;
      const event = this.events.find(e => e.id === path.eventId);
      if (!event) return phpError(404, `Мероприятие с ID '${path.eventId}' не найдено.`, "EventNotFound");
      if (event.status !== "Published") return phpError(400, "Мероприятие не опубликовано.", "EventNotPublished");
      const existing = this.rowsOf(event.id, user.id)[0];
      if (existing && existing.status !== "Withdrawn") return phpError(409, "Вы уже подали заявку на это мероприятие.", "AlreadyParticipating");
      if (event.maxParticipants !== null && event.approvedCount >= event.maxParticipants) return phpError(409, "Мероприятие заполнено — все места заняты.", "EventFull");
      let row = existing;
      if (row) { row.status = "Pending"; row.updatedAt = this.now(); } else row = this.addParticipation(event.id, user.id);
      const forced = this.intercept.apply?.(row); // ответ после записи в БД: например, таймаут, когда заявка уже сохранена
      return forced ?? { status: 201, data: this.present(row) };
    });

    // AdminController::participationList → DbalAdminReadModel::participations: { items, total }
    s.routes.set("GET /api/admin/participations", ({ authorization, params }) => {
      const u = this.who(authorization, "participations");
      if (!("id" in (u as PhpUser))) return u as RouteResult;
      const forced = this.intercept.adminList?.();
      if (forced) return forced;
      const [skip, take] = phpPaging(params.skip, params.take, 20);
      const rows = this.participations
        .filter(p => typeof params.status !== "string" || params.status === "" || p.status === params.status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
      return {
        status: 200,
        data: {
          items: rows.slice(skip, skip + take).map(p => {
            const user = this.users.find(x => x.id === p.userId)!;
            return {
              id: p.id, userId: p.userId, userName: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim(), userEmail: user.email,
              eventTitle: this.events.find(e => e.id === p.eventId)!.title, createdAt: p.createdAt, status: p.status,
              adminComment: p.adminComment, withdrawalReason: p.withdrawalReason, userAvatarThumbnailUrl: null,
            };
          }),
          total: rows.length,
        },
      };
    });

    // ParticipationDecisionService::approve: повторное одобрение — no-op; только опубликованное; нужны места. 204.
    s.routes.set("POST /api/admin/participations/:id/approve", ({ authorization, path }) => {
      const u = this.who(authorization, "participations");
      if (!("id" in (u as PhpUser))) return u as RouteResult;
      const row = this.participations.find(p => p.id === path.id);
      if (!row) return phpError(404, "Заявка не найдена.", "ParticipationNotFound");
      const forced = this.intercept.approve?.(row);
      if (forced) return forced;
      if (row.status === "Approved") return { status: 204 };
      const event = this.events.find(e => e.id === row.eventId)!;
      if (event.maxParticipants !== null && event.approvedCount >= event.maxParticipants) return phpError(409, "Мероприятие заполнено — все места заняты.", "EventFull");
      row.status = "Approved"; row.updatedAt = this.now(); event.approvedCount++;
      return { status: 204 };
    });

    // AdminParticipationService::bulkApprove: те, что нельзя одобрить (нет мест), пропускаются; ответ { approvedCount }.
    s.routes.set("POST /api/admin/participations/bulk-approve", ({ authorization, body }) => {
      const u = this.who(authorization, "participations");
      if (!("id" in (u as PhpUser))) return u as RouteResult;
      const ids = ((body as { participationIds?: string[] })?.participationIds) ?? [];
      let approved = 0;
      for (const id of ids) {
        const row = this.participations.find(p => p.id === id);
        if (!row || row.status === "Approved") continue;
        const event = this.events.find(e => e.id === row.eventId)!;
        if (event.status !== "Published" || (event.maxParticipants !== null && event.approvedCount >= event.maxParticipants)) continue;
        row.status = "Approved"; row.updatedAt = this.now(); event.approvedCount++; approved++;
      }
      return { status: 200, data: { approvedCount: approved } };
    });
  }
}
