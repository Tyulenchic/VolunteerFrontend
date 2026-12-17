import type { FakeServer, RouteResult } from "./fakeServer";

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
