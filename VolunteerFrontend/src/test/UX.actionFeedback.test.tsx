import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { FeedbackProvider, useFeedback } from "../context/FeedbackContext";
import { ConfirmProvider } from "../components/ui/ConfirmDialog";
import { FakeServer, type RouteHandler, type RouteResult } from "./fakeServer";
import { PhpWorld, php403, php500, phpError, phpEvent, phpUser, type PhpUser } from "./phpBackend";
import { renderRoutes } from "./render";
import { ProfilePage } from "../pages/profile/ProfilePage";
import { VideosPage } from "../pages/videos/VideosPage";
import { NotificationsPage } from "../pages/notifications/NotificationsPage";
import { OrganizationsPage } from "../pages/organizations/OrganizationsPage";
import { AdminBookletsPage } from "../pages/admin/AdminBookletsPage";
import { MyFeedPage } from "../pages/feed/MyFeedPage";

/**
 * UX-аудит 22.12.2026: действие завершилось ошибкой или повторено, а экран говорит не то или молчит.
 * Известные баги: тесты красные до исправления приложения. Контрольные тесты («контроль: …») зелёные.
 */

let server: FakeServer;
let world: PhpWorld;

const ME_ID = "0a000000-0000-4000-8000-000000000001";
const ACTION_ERROR = /Не удалось|Сервер временно недоступен|слишком долго не отвечает|Недостаточно прав|Ошибка/;
const FAULTS: [string, RouteResult][] = [["500", php500], ["403", php403], ["таймаут", "timeout"]];
const ok = (data: unknown): RouteResult => ({ status: 200, data });

function route(key: string, handler: RouteHandler | RouteResult) {
  const h: RouteHandler = typeof handler === "function" ? handler : () => handler;
  server.routes = new Map([[key, h], ...[...server.routes].filter(([k]) => k !== key)]);
}
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 150)); });
const calls = (line: string) => server.requestLog.filter(r => r === line).length;

function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : null;
}
const user = (role: PhpUser["role"]) => phpUser(1, { id: ME_ID, role, firstName: "Анна", lastName: "Петрова", adminSections: null });

beforeEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  Element.prototype.scrollIntoView = () => {}; // в jsdom метода нет
  route("GET /api/users/cities", ok([]));
  route("GET /api/booklet", ok({ booklet: null, request: null, canRequest: true }));
  route("GET /api/organizations/mine/memberships", ok([]));
  route("GET /api/organizations/mine/applications", ok([]));
  route("GET /api/auth/sessions", ok([]));
});

const openProfile = async () => {
  world.signIn(user("Volunteer"));
  renderRoutes([{ path: "/", element: <SignedIn><ConfirmProvider><ProfilePage /></ConfirmProvider></SignedIn> }]);
  await screen.findByRole("tab", { name: /Мои заявки/ }, { timeout: 3000 });
};

describe("UX-03 / Профиль: отзыв заявки не прошёл", () => {
  const event = phpEvent(1, { title: "Уборка парка" });
  const cancel = async () => {
    world.events = [event];
    world.addParticipation(event.id, ME_ID);
    await openProfile();
    fireEvent.click(screen.getByRole("tab", { name: /Мои заявки/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Отозвать" }, { timeout: 3000 }));
    const dialog = await screen.findByRole("dialog");
    // первая кнопка окна — «Не отказываться», вторая подтверждает отзыв
    const confirm = within(dialog).getAllByRole("button").find(b => /отозвать|отказ/i.test(b.textContent ?? "") && !/^не /i.test(b.textContent ?? ""))!;
    fireEvent.click(confirm);
    await waitFor(() => expect(server.requestLog.some(r => r.startsWith("POST /api/participations/"))).toBe(true), { timeout: 3000 });
    await settle();
  };

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: волонтёр видит, что заявка не отозвана`, async () => {
      route("POST /api/participations/:id/cancel", result);
      await cancel();

      expect(screen.queryAllByText(ACTION_ERROR).length).toBeGreaterThan(0);
    });
  }
});

describe("UX-12 / Профиль → «Как видят другие»: сбой загрузки", () => {
  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: есть ошибка и повтор на странице, а не вечная загрузка`, async () => {
      const me = server.routes.get("GET /api/users/me")!;
      route("GET /api/users/:id", result);
      route("GET /api/users/me", me);
      await openProfile();
      fireEvent.click(screen.getByRole("button", { name: "Настройки профиля" }));
      fireEvent.click(await screen.findByText("Как видят другие"));
      await screen.findByRole("button", { name: /Вернуться в профиль/ });
      await waitFor(() => expect(calls(`GET /api/users/${ME_ID}`)).toBeGreaterThan(0));
      await settle();

      expect(screen.queryByRole("button", { name: /Повторить|Попробовать|Обновить/ })).not.toBeNull();
    });
  }
});

describe("UX-13 / Профиль → смена пароля: старая ошибка сервера", () => {
  const openSecurity = async () => {
    await openProfile();
    fireEvent.click(screen.getByRole("button", { name: /Редактировать профиль/ }));
    fireEvent.click(await screen.findByRole("tab", { name: /Безопасность/ }));
  };
  const submit = (current: string, next: string, repeat = next) => {
    fireEvent.change(screen.getByLabelText("Текущий пароль"), { target: { value: current } });
    fireEvent.change(screen.getByLabelText(/^Новый пароль/), { target: { value: next } });
    fireEvent.change(screen.getByLabelText("Повторите новый пароль"), { target: { value: repeat } });
    fireEvent.submit(screen.getByLabelText("Текущий пароль").closest("form")!);
  };
  const WRONG = "Неверный текущий пароль.";
  beforeEach(() => {
    route("PUT /api/users/me/password", ({ body }) =>
      (body as { currentPassword: string }).currentPassword === "right-pass" ? { status: 204 } : phpError(400, WRONG, "Domain"));
  });

  it("исчезает после успешной смены", async () => {
    await openSecurity();
    submit("wrong-pass", "new-password-1");
    await screen.findByText(WRONG);
    submit("right-pass", "new-password-1");
    await screen.findByText("Пароль изменён!");

    expect(screen.queryByText(WRONG)).toBeNull();
  });

  it("не закрывает собой новую ошибку «Пароли не совпадают»", async () => {
    await openSecurity();
    submit("wrong-pass", "new-password-1");
    await screen.findByText(WRONG);
    submit("right-pass", "new-password-1", "new-password-2");
    await settle();

    expect(screen.queryByText("Пароли не совпадают")).not.toBeNull();
  });
});

describe("UX-04 / «Написать нам»: сообщение не отправлено", () => {
  const Open = () => { const { openFeedback } = useFeedback(); return <button onClick={openFeedback}>Открыть форму</button>; };
  const send = async () => {
    renderRoutes([{ path: "/", element: <FeedbackProvider><Open /></FeedbackProvider> }]);
    fireEvent.click(screen.getByRole("button", { name: "Открыть форму" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByPlaceholderText("Ваше имя"), { target: { value: "Ольга" } });
    fireEvent.change(within(dialog).getByPlaceholderText("you@example.com"), { target: { value: "olga@example.test" } });
    fireEvent.change(within(dialog).getByPlaceholderText(/Опишите ваш вопрос/), { target: { value: "Хочу помочь" } });
    fireEvent.submit(dialog.querySelector("form")!);
    await waitFor(() => expect(calls("POST /api/feedback")).toBe(1));
    await settle();
    return dialog;
  };
  /** Значок «готово» есть только у сообщения об успехе. */
  const successMarks = () => document.querySelectorAll(".fa-check-circle").length;

  it("контроль: успех показан сообщением об успехе, окно закрыто", async () => {
    route("POST /api/feedback", { status: 201, data: { id: "0f000001-0000-4000-8000-000000000001" } });
    await send();

    expect(screen.getByText(/Сообщение отправлено/)).toBeTruthy();
    expect(successMarks()).toBe(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  const cases: [string, RouteResult][] = [
    ["500", php500],
    ["429", phpError(429, "Слишком много запросов. Повторите позже.", "TooManyRequests")],
    ["таймаут", "timeout"],
    ["нет сети", "network"],
  ];
  for (const [fault, result] of cases) {
    it(`сбой ${fault}: ошибка не оформлена как успех, текст в форме сохранён`, async () => {
      route("POST /api/feedback", result);
      const dialog = await send();

      expect((within(dialog).getByPlaceholderText(/Опишите ваш вопрос/) as HTMLTextAreaElement).value).toBe("Хочу помочь");
      expect(successMarks(), "у ошибки нет зелёного значка «готово»").toBe(0);
    });
  }

  it("400 с перечнем полей: показано, что исправить", async () => {
    // ExceptionListener: ValidationFailedException → { message, errors, code, traceId } без поля error
    route("POST /api/feedback", { status: 400, data: { message: "Validation failed", errors: { message: ["Сообщение: не короче 20 символов."] }, code: "ValidationFailed", traceId: "0123456789abcdef" } });
    await send();

    expect(screen.queryByText(/не короче 20 символов/)).not.toBeNull();
  });
});

describe("UX-05 / Лента: подпись «Сегодня» и «Завтра»", () => {
  const openFeed = async (startsAt: Date) => {
    const e = phpEvent(1, { title: "Раздача воды", startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString() });
    world.signIn(user("Volunteer"));
    route("GET /api/feed", ok({
      profile: { id: ME_ID, email: "user1@example.test", firstName: "Анна", lastName: "Петрова", bio: null, role: "Volunteer", isActive: true, avatarUrl: null, createdAt: "2026-01-01T10:00:00Z", updatedAt: null },
      activities: [], upcomingEvents: [e], stats: { totalApplied: 0, approved: 0, attended: 0, pending: 0, rejected: 0 },
    }));
    renderRoutes([{ path: "/", element: <SignedIn><MyFeedPage /></SignedIn> }]);
    await screen.findAllByText("Раздача воды", {}, { timeout: 3000 });
  };
  /** Часы стоят на полудне: «сегодня» и «завтра» не зависят от времени запуска. */
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 22, 12, 0, 0) }); });

  it("мероприятие сегодня через 5 часов подписано «Сегодня», а не «Завтра»", async () => {
    await openFeed(new Date(2026, 11, 22, 17, 0, 0));

    expect(screen.queryByText("Завтра")).toBeNull();
    expect(screen.queryByText("Сегодня!")).not.toBeNull();
  });

  it("мероприятие завтра вечером подписано «Завтра»", async () => {
    await openFeed(new Date(2026, 11, 23, 18, 0, 0));

    expect(screen.queryByText("Завтра")).not.toBeNull();
  });
});

describe("UX-14 / Видео: «Показать ещё»", () => {
  const video = (n: number) => ({
    id: `0d${n.toString(16).padStart(6, "0")}-0000-4000-8000-000000000000`, title: `Видео №${n}`, description: null, url: `https://vk.com/video${n}`,
    thumbnailUrl: null, hasCustomCover: false, coverCrop: null, organizationId: null, organizationName: null, sortOrder: n,
    createdByUserId: ME_ID, createdByUserFullName: null, createdAt: "2026-12-01T10:00:00Z", updatedAt: null,
  });
  const all = Array.from({ length: 150 }, (_, i) => video(i + 1));
  const open = async (second?: RouteResult) => {
    route("GET /api/video-links", async ({ params }) => {
      const skip = Number(params.skip ?? 0);
      if (skip > 0) { await new Promise(r => setTimeout(r, 50)); if (second) return second; }
      return ok({ items: all.slice(skip, skip + 100), totalCount: all.length, skip, take: 100 });
    });
    renderRoutes([{ path: "/", element: <VideosPage /> }]);
    return screen.findByRole("button", { name: "Показать ещё" }, { timeout: 5000 });
  };
  const cards = () => screen.queryAllByRole("button", { name: /^Смотреть видео/ }).length;

  it("двойной клик не создаёт повторов: 150 видео, а не 200", async () => {
    const more = await open();
    fireEvent.click(more);
    fireEvent.click(more);
    await waitFor(() => expect(cards()).toBeGreaterThan(100));
    await settle();

    expect(cards()).toBe(150);
  });

  it("сбой догрузки не убирает уже показанные 100 видео", async () => {
    fireEvent.click(await open(php500));
    await waitFor(() => expect(calls("GET /api/video-links")).toBe(2));
    await settle();

    expect(cards()).toBe(100);
    expect(screen.queryAllByText(ACTION_ERROR).length).toBeGreaterThan(0);
  });
});

describe("UX-15 / Организации: сбой «Показать ещё»", () => {
  const org = (n: number) => ({
    id: `0e${n.toString(16).padStart(6, "0")}-0000-4000-8000-000000000000`, name: `Организация №${n}`, shortName: null, level: "Other", categories: [], movementsCount: 0,
    shortDescription: "Описание", city: null, logoUrl: null, logoThumbnailUrl: null, logoCrop: null, coverThumbnailUrl: null, coverCrop: null,
    volunteerCount: 0, publishedEventsCount: 0, isActive: true,
  });
  it("уже показанные организации остаются на экране", async () => {
    let first = 0;
    route("GET /api/organizations", ({ params }) => {
      const skip = Number(params.skip ?? 0), take = Number(params.take ?? 20);
      if (skip > 0) return php500;
      first = take;
      return ok({ items: Array.from({ length: take }, (_, i) => org(i + 1)), totalCount: 200, skip, take });
    });
    renderRoutes([{ path: "/", element: <OrganizationsPage /> }]);
    fireEvent.click(await screen.findByRole("button", { name: /Показать ещё/ }, { timeout: 3000 }));
    await waitFor(() => expect(calls("GET /api/organizations")).toBe(2));
    await settle();

    expect(first).toBeGreaterThan(0);
    expect(screen.queryAllByText(/^Организация №/).length).toBe(first);
  });
});

describe("UX-16 / Уведомления: «Прочитать все» не сработало", () => {
  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: пользователь видит ошибку`, async () => {
      world.signIn(user("Volunteer"));
      route("GET /api/notifications", ok({
        items: [{ id: "0b000001-0000-4000-8000-000000000001", type: "ParticipationApproved", title: "Заявка одобрена", message: "Ждём вас", isRead: false, createdAt: "2026-12-21T10:00:00Z", relatedEntityId: null, relatedEntityType: null }],
        totalCount: 1, skip: 0, take: 20,
      }));
      route("POST /api/notifications/read-all", result);
      renderRoutes([{ path: "/", element: <SignedIn><NotificationsPage /></SignedIn> }]);
      await screen.findByText("Заявка одобрена", {}, { timeout: 3000 });
      fireEvent.click(screen.getByRole("button", { name: "Прочитать все" }));
      await waitFor(() => expect(calls("POST /api/notifications/read-all")).toBe(1));
      await settle();

      expect(screen.queryAllByText(ACTION_ERROR).length).toBeGreaterThan(0);
    });
  }
});

describe("UX-17 / Книжки → «Дубли»: передача книжки другому аккаунту", () => {
  const BOOKLET_ID = "0a0b0000-0000-4000-8000-000000000001";
  const db = { userId: null as string | null, puts: 0 };
  beforeEach(async () => {
    db.userId = null; db.puts = 0;
    world.signIn(user("Admin"));
    route("GET /api/admin/booklets/requests", ok({ items: [], total: 0, pending: 0, skip: 0, take: 20 }));
    route("GET /api/admin/booklets/duplicates", () => ok({
      accounts: [],
      orphans: db.userId ? [] : [{
        id: BOOKLET_ID, label: "V-00414", number: 414, lastName: "Иванов", firstName: "Пётр", middleName: null, birthYear: 1990, issuedAt: null, userId: null,
        accountEmail: null, accountDeleted: true, version: 1, candidates: [{ id: ME_ID, email: "ivanov.new@example.test", name: "Пётр Иванов" }],
      }],
    }));
    route("PUT /api/admin/booklets/:id/account", async ({ body }) => {
      await new Promise(r => setTimeout(r, 50));
      db.puts++; db.userId = (body as { userId: string }).userId;
      return ok({ id: BOOKLET_ID });
    });
    renderRoutes([{ path: "/", element: <SignedIn><ConfirmProvider><AdminBookletsPage /></ConfirmProvider></SignedIn> }]);
    fireEvent.click(await screen.findByRole("button", { name: /Дубли/ }, { timeout: 3000 }));
  });

  it("до записи спрашивает подтверждение: чью книжку и кому", async () => {
    fireEvent.click(await screen.findByRole("button", { name: /Передать ivanov\.new/ }));
    await settle();

    expect(screen.queryByRole("dialog")?.textContent ?? "").toMatch(/V-00414/);
    expect(db.userId, "без подтверждения ничего не записано").toBeNull();
  });

  it("двойной клик отправляет один запрос", async () => {
    const give = await screen.findByRole("button", { name: /Передать ivanov\.new/ });
    fireEvent.click(give);
    fireEvent.click(give);
    await settle();

    expect(db.puts).toBeLessThanOrEqual(1);
  });
});
