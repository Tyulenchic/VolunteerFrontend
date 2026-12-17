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

  constructor(private server: FakeServer) {
    installPhpPublicApi(server, this);
    this.installAuthorized();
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
