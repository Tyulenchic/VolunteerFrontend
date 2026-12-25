import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { SiteContentProvider } from "../context/SiteContentContext";
import { ConfirmProvider } from "../components/ui/ConfirmDialog";
import { CONTENT_GROUPS } from "../content/registry";
import { FakeServer, type RouteHandler, type RouteResult } from "./fakeServer";
import { PhpWorld, php403, php500, phpError, phpNews, phpUser, type PhpUser } from "./phpBackend";
import { renderRoutes } from "./render";
import { resetEventCategories } from "../utils/eventCategories";
import { AdminContentPage } from "../pages/admin/AdminContentPage";
import { AdminOrganizationsPage } from "../pages/admin/AdminOrganizationsPage";
import { OrganizerOrganizationPage } from "../pages/organizer/OrganizerOrganizationPage";
import { OrganizerVideosPage } from "../pages/organizer/OrganizerVideosPage";
import { ProfilePage } from "../pages/profile/ProfilePage";
import { UserProfilePage } from "../pages/profile/UserProfilePage";
import { NewsDetailPage } from "../pages/news/NewsDetailPage";
import { News } from "../pages/home/sections/News";
import { Gallery } from "../pages/home/sections/Gallery";

/**
 * UX-аудит 22.12.2026: сбой загрузки показан как «пусто», «не найдено» или исходный текст.
 * Экраны, которых нет в FE-6 (их проверяет FE6.loadFailureNotEmpty.test.tsx в known-bugs).
 * Для каждого: 500, 403 и таймаут — на экране сообщение о сбое и нет ложного «пусто»; контроль — настоящий пустой ответ.
 * Известные баги: тесты красные до исправления приложения. UX-06, UX-07, UX-08 и UX-11 («Новости») уже исправлены
 * в main вместе с PR #6: их тесты зелёные и держат исправление.
 */

let server: FakeServer;
let world: PhpWorld;

const ORG_ID = "e2e00000-0000-4000-8000-0000000000a1";
const ME_ID = "0a000000-0000-4000-8000-000000000001";
const OTHER_ID = "0a000000-0000-4000-8000-000000000002";
const NEWS_ID = phpNews(1).id;
const LOAD_ERROR = /Не удалось|Сервер временно недоступен|слишком долго не отвечает|Недостаточно прав|нет прав|Ошибка загрузки/;

const FAULTS: [string, RouteResult][] = [["500", php500], ["403", php403], ["таймаут", "timeout"]];
const ok = (data: unknown): RouteResult => ({ status: 200, data });
const paged = (items: unknown[] = []) => ok({ items, totalCount: items.length, skip: 0, take: 100 });

/** Маршрут раньше всех маршрутов модели PHP (иначе общий шаблон вроде /:id перехватил бы запрос). */
function route(key: string, handler: RouteHandler | RouteResult) {
  const h: RouteHandler = typeof handler === "function" ? handler : () => handler;
  server.routes = new Map([[key, h], ...[...server.routes].filter(([k]) => k !== key)]);
}

async function settledAfter(url: string) {
  await waitFor(() => expect(server.requestLog.some(r => r.endsWith(url))).toBe(true), { timeout: 3000 });
  await act(async () => { await new Promise(r => setTimeout(r, 150)); });
}

function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : null;
}

/** Всплывающее сообщение исчезает через 3,5 с, поэтому оно не считается состоянием экрана: ошибка нужна на самой странице. */
const errorsOnPage = () => screen.queryAllByText(LOAD_ERROR).filter(el => !el.closest('[aria-live="polite"].fixed'));

const user = (role: PhpUser["role"]) => phpUser(1, { id: ME_ID, role, firstName: "Анна", lastName: "Петрова", adminSections: null });
const orgSummary = { id: ORG_ID, name: "Организация", logoUrl: null, logoThumbnailUrl: null, logoCrop: null };
const orgListItem = {
  ...orgSummary, shortName: null, level: "Other", categories: [], movementsCount: 0, shortDescription: "", city: null,
  coverThumbnailUrl: null, coverCrop: null, volunteerCount: 0, publishedEventsCount: 0, isActive: true,
};
const orgDetails = {
  ...orgSummary, shortName: null, level: "Other", categories: [], customCategories: [], contactPhone: null, movements: [],
  description: "Организация для автотестов.", city: "Тирасполь", contactEmail: null, website: null, address: null, facebookUrl: null,
  telegramUrl: null, instagramUrl: null, vkUrl: null, joinFormUrl: null, coverUrl: null, coverCrop: null, volunteerCount: 2,
  organizerCount: 1, publishedEventsCount: 0, isActive: true, createdAt: "2026-12-17T17:03:46Z", myRole: "Organizer",
  hasPendingApplication: false, canManage: true, canApply: false, cannotApplyReason: null,
};
const summary = (organizations: unknown[]) => ({ organizations, pendingMembershipApplications: 0, pendingParticipations: 0, unreadNotifications: 0 });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  resetEventCategories();
  server = new FakeServer();
  world = new PhpWorld(server);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  Element.prototype.scrollIntoView = () => {}; // в jsdom метода нет
  route("GET /api/users/cities", ok([]));
  route("GET /api/booklet", ok({ booklet: null, request: null, canRequest: true }));
  route("GET /api/organizations/mine/memberships", ok([]));
  route("GET /api/organizations/mine/applications", ok([]));
});

type Screen = { id: string; name: string; key: string; url: string; empty: RouteResult; falseText: RegExp; open: () => void | Promise<void> };

const SCREENS: Screen[] = [
  {
    id: "UX-02", name: "Профиль → «Мои заявки»",
    key: "GET /api/users/me/participations", url: "/api/users/me/participations", empty: ok([]),
    falseText: /Вы ещё не подавали заявок/,
    open: async () => {
      world.signIn(user("Volunteer"));
      renderRoutes([{ path: "/", element: <SignedIn><ConfirmProvider><ProfilePage /></ConfirmProvider></SignedIn> }]);
      fireEvent.click(await screen.findByRole("tab", { name: /Мои заявки/ }, { timeout: 3000 }));
    },
  },
  {
    id: "UX-06", name: "Страница новости",
    key: "GET /api/news/:id", url: `/api/news/${NEWS_ID}`, empty: phpError(404, "Новость не найдена.", "NotFound"),
    falseText: /Новость не найдена/,
    open: () => { renderRoutes([{ path: "/news/:id", element: <NewsDetailPage /> }], [`/news/${NEWS_ID}`]); },
  },
  {
    id: "UX-07", name: "Чужой профиль",
    key: "GET /api/users/:id", url: `/api/users/${OTHER_ID}`, empty: phpError(404, "Пользователь не найден.", "UserNotFound"),
    falseText: /Пользователь не найден/,
    open: () => { renderRoutes([{ path: "/users/:id", element: <UserProfilePage /> }], [`/users/${OTHER_ID}`]); },
  },
  {
    id: "UX-08", name: "Кабинет организатора → «Видео»",
    key: "GET /api/organizer/summary", url: "/api/organizer/summary", empty: ok(summary([])),
    falseText: /Нет организации для видео/,
    open: () => {
      world.signIn(user("Organizer"));
      renderRoutes([{ path: "/", element: <SignedIn><OrganizerVideosPage /></SignedIn> }]);
    },
  },
  {
    id: "UX-09", name: "Кабинет организатора → участники организации",
    key: "GET /api/organizations/:id/members", url: `/api/organizations/${ORG_ID}/members`, empty: paged(),
    falseText: /Пока никого/,
    open: async () => {
      world.signIn(user("Organizer"));
      route("GET /api/organizations/:id", ok(orgDetails));
      route("GET /api/organizations/categories", ok([]));
      renderRoutes([{ path: "/", element: <SignedIn><ConfirmProvider><OrganizerOrganizationPage organizationId={ORG_ID} /></ConfirmProvider></SignedIn> }]);
      await screen.findByText("Карточка организации", {}, { timeout: 3000 });
    },
  },
  {
    id: "UX-10", name: "Админка → окно «Организаторы» организации",
    key: "GET /api/organizations/:id/members", url: `/api/organizations/${ORG_ID}/members`, empty: paged(),
    falseText: /Пока никого/,
    open: async () => {
      world.signIn(user("Admin"));
      route("GET /api/organizations", paged([orgListItem]));
      route("GET /api/organizations/unassigned-organizers", paged());
      renderRoutes([{ path: "/", element: <SignedIn><ConfirmProvider><AdminOrganizationsPage /></ConfirmProvider></SignedIn> }]);
      fireEvent.click(await screen.findByRole("button", { name: /Организаторы/ }, { timeout: 3000 }));
    },
  },
  {
    id: "UX-11", name: "Главная → «Новости»",
    key: "GET /api/news/actual", url: "/api/news/actual", empty: ok({ items: [], totalCount: 0, skip: 0, take: 3 }),
    falseText: /Новостей пока нет/,
    open: () => { renderRoutes([{ path: "/", element: <News /> }]); },
  },
  {
    id: "UX-11", name: "Главная → галерея видео",
    key: "GET /api/video-links", url: "/api/video-links", empty: ok({ items: [], totalCount: 0, skip: 0, take: 50 }),
    falseText: /Материалы пока не добавлены/,
    open: () => { renderRoutes([{ path: "/", element: <Gallery /> }]); },
  },
];

for (const s of SCREENS) {
  describe(`${s.id} / ${s.name}`, () => {
    it("контроль: настоящий пустой ответ (или 404) показан честно", async () => {
      route(s.key, s.empty);
      await s.open();
      await settledAfter(s.url);

      expect(screen.queryAllByText(s.falseText).length).toBeGreaterThan(0);
      expect(errorsOnPage()).toEqual([]);
    });

    for (const [fault, result] of FAULTS) {
      it(`сбой ${fault}: на странице сообщение о сбое, а не «пусто»`, async () => {
        route(s.key, result);
        await s.open();
        await settledAfter(s.url);

        expect(errorsOnPage().length, "пользователь видит, что данные не загрузились").toBeGreaterThan(0);
        expect(screen.queryByRole("button", { name: /Повторить|Попробовать|Обновить/ }), "есть кнопка повтора").not.toBeNull();
      });
    }
  });
}

describe("UX-01 / Админка → «Тексты сайта»: сохранённые тексты не загрузились", () => {
  const entry = CONTENT_GROUPS[0].entries.find(e => typeof e.default === "string")!;
  const STORED = "Текст, который администратор сохранил вчера";
  const open = () => {
    world.signIn(user("Admin"));
    renderRoutes([{ path: "/", element: <SiteContentProvider><SignedIn><ConfirmProvider><AdminContentPage /></ConfirmProvider></SignedIn></SiteContentProvider> }]);
  };
  const card = async () => (await screen.findByRole("heading", { name: entry.label }, { timeout: 3000 })).parentElement!.parentElement!;

  it("контроль: сохранённый текст показан и помечен «Изменён»", async () => {
    route("GET /api/site-content", ok([{ key: entry.key, value: STORED, updatedAt: "2026-12-21T10:00:00Z" }]));
    open();
    await settledAfter("/api/site-content");

    const c = await card();
    expect(within(c).getByDisplayValue(STORED)).toBeTruthy();
    expect(within(c).getByText("Изменён")).toBeTruthy();
  });

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: показана ошибка, исходный текст не выдаётся за действующий`, async () => {
      route("GET /api/site-content", result);
      open();
      await settledAfter("/api/site-content");
      await screen.findByRole("heading", { name: "Тексты сайта" }, { timeout: 3000 });

      expect(errorsOnPage().length, "администратор видит, что тексты не загрузились").toBeGreaterThan(0);
      expect(screen.queryAllByText("Исходный"), "нет ложной отметки «Исходный»").toEqual([]);
    });
  }

  it("после сбоя загрузки правка не затирает сохранённый текст без предупреждения", async () => {
    const db = { [entry.key]: STORED };
    route("GET /api/site-content", php500);
    route("PUT /api/admin/site-content/:key", ({ path, body }) => {
      db[path.key] = (body as { value: string }).value;
      return ok({ key: path.key, value: db[path.key], updatedAt: "2026-12-22T10:00:00Z" });
    });
    open();
    await settledAfter("/api/site-content");
    const heading = screen.queryByRole("heading", { name: entry.label });
    const field = heading?.parentElement!.parentElement!.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea");
    if (heading && field) {
      fireEvent.change(field, { target: { value: `${field.value}!` } });
      const save = within(heading.parentElement!.parentElement!).queryByRole("button", { name: "Сохранить" }) as HTMLButtonElement | null;
      if (save && !save.disabled) fireEvent.click(save);
      await act(async () => { await new Promise(r => setTimeout(r, 150)); });
    }

    expect(db[entry.key]).toBe(STORED);
  });
});
