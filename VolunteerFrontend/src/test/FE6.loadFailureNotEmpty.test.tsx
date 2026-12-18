import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { FakeServer, type RouteHandler, type RouteResult } from "./fakeServer";
import { PhpWorld, php403, php500, phpUser, type PhpUser } from "./phpBackend";
import { renderRoutes } from "./render";
import { resetEventCategories } from "../utils/eventCategories";
import { EventFormModal } from "../pages/admin/EventFormModal";
import { OrganizationDetailPage } from "../pages/organizations/OrganizationDetailPage";
import { BookletCard } from "../components/profile/BookletCard";
import { EmailSupportPanel } from "../components/admin/EmailSupportPanel";
import { BookletAccountPicker } from "../components/admin/booklets/BookletAccountCard";
import { AdminOrganizationsPage } from "../pages/admin/AdminOrganizationsPage";
import { OrganizerPostsPage } from "../pages/organizer/OrganizerPostsPage";

/**
 * Реестр FE-6: catch → setItems([]) / setState(null) прячет сбой под «пусто».
 * Правило из DoD: пустой список без флага ошибки запрещён; при сбое — сообщение об ошибке загрузки (и «Повторить»).
 * Для каждого экрана: 500, 403 и таймаут на его запрос — экран НЕ показывает «пусто», а показывает ошибку загрузки.
 * Контроль: тот же запрос отвечает настоящим пустым результатом — экран честно пишет «пусто» и ошибок не показывает.
 * Только сетевой слой (FakeServer + PhpWorld); тела ответов сняты с настоящего PHP API (e2e-база, 18.12.2026).
 * RoleAssignPanel, AdminRightsTab и InvitationPage из реестра в GitHub main нет (только в локальной копии, PROC-6).
 */

let server: FakeServer;
let world: PhpWorld;

const ORG_ID = "e2e00000-0000-4000-8000-0000000000a1";
const ME_ID = "0a000000-0000-4000-8000-000000000001";
const LOAD_ERROR = /Не удалось загрузить|Не удалось проверить|Сервер временно недоступен|Не удалось подключиться|слишком долго не отвечает|нет прав|Недостаточно прав|Повторить/i;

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

const user = (role: PhpUser["role"]) => phpUser(1, { id: ME_ID, role, firstName: "Анна", lastName: "Петрова", adminSections: null });

const orgSummary = { id: ORG_ID, name: "E2E Организация", logoUrl: null, logoThumbnailUrl: null, logoCrop: null };
const orgDetails = {
  id: ORG_ID, name: "E2E Организация", shortName: null, level: "Other", categories: [], customCategories: [], contactPhone: null, movements: [],
  description: "Организация для автотестов.", city: "Тирасполь", contactEmail: null, website: null, address: null, facebookUrl: null,
  telegramUrl: null, instagramUrl: null, vkUrl: null, joinFormUrl: null, logoUrl: null, logoThumbnailUrl: null, logoCrop: null, coverUrl: null,
  coverCrop: null, volunteerCount: 2, organizerCount: 1, publishedEventsCount: 0, isActive: true, createdAt: "2026-12-17T17:03:46Z",
  myRole: null, hasPendingApplication: true, canManage: false, canApply: false, cannotApplyReason: "Заявка уже подана.",
};
const myPendingApplication = {
  id: "0b000000-0000-4000-8000-000000000001", organizationId: ORG_ID, organizationName: "E2E Организация", userId: ME_ID, applicantName: "Анна Петрова",
  applicantCity: null, applicantAvatarThumbnailUrl: null, message: null, status: "Pending", createdAt: "2026-12-17T17:03:46Z", decidedAt: null, decisionNote: null,
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  resetEventCategories();
  server = new FakeServer();
  world = new PhpWorld(server);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  window.scrollTo = window.scrollTo ?? (() => {});
});

type Screen = {
  name: string;
  url: string;
  empty: unknown;
  emptyShown: () => boolean;
  open: () => Promise<void>;
};

const SCREENS: Screen[] = [
  {
    name: "EventFormModal: организации организатора",
    url: "/api/organizer/summary",
    empty: { organizations: [], pendingMembershipApplications: 0, pendingParticipations: 0, unreadNotifications: 0 },
    emptyShown: () => screen.queryByText(/Вы не состоите ни в одной организации/) !== null,
    open: async () => {
      world.signIn(user("Organizer"));
      renderRoutes([{ path: "/", element: <SignedIn><EventFormModal isOpen onClose={() => {}} onSuccess={() => {}} /></SignedIn> }]);
      await screen.findByRole("button", { name: "Создать мероприятие" }, { timeout: 3000 });
    },
  },
  {
    name: "OrganizationDetailPage: моя заявка в организацию (кнопка «Отозвать»)",
    url: "/api/organizations/mine/applications",
    empty: [],
    // при пустом списке кнопки «Отозвать» нет; при сбое её тоже нет — отличить можно только по сообщению об ошибке
    emptyShown: () => screen.queryByRole("button", { name: "Отозвать" }) === null,
    open: async () => {
      world.signIn(user("Volunteer"));
      route("GET /api/organizations/:id", ok(orgDetails));
      for (const sub of ["events", "posts", "members", "organizers", "videos", "gallery"]) route(`GET /api/organizations/:id/${sub}`, paged());
      renderRoutes([{ path: "/organizations/:id", element: <OrganizationDetailPage /> }], [`/organizations/${ORG_ID}`]);
      await screen.findByText("Заявка на рассмотрении", {}, { timeout: 3000 });
    },
  },
  {
    name: "BookletCard: окно книжки в профиле",
    url: "/api/booklet",
    empty: { booklet: null, request: null, canRequest: true },
    // у книжки нет «пустого» вида: при ответе сервера окно показывается; при сбое сейчас исчезает целиком (TEST-5)
    emptyShown: () => (document.querySelector("[data-fe6-root]")?.textContent ?? "") !== "",
    open: async () => {
      world.signIn(user("Volunteer"));
      renderRoutes([{ path: "/", element: <SignedIn><div data-fe6-root><BookletCard /></div></SignedIn> }]);
    },
  },
  {
    name: "EmailSupportPanel: письма пользователю",
    url: `/api/admin/users/${ME_ID}/emails`,
    empty: [],
    emptyShown: () => screen.queryByText("Писем не было.") !== null,
    open: async () => {
      world.signIn(user("Admin"));
      renderRoutes([{ path: "/", element: <SignedIn><EmailSupportPanel userId={ME_ID} emailConfirmed={false} onDone={() => {}} /></SignedIn> }]);
    },
  },
  {
    name: "BookletAccountPicker: поиск аккаунта для книжки",
    url: "/api/admin/booklets/accounts",
    empty: { items: [] },
    emptyShown: () => screen.queryByText("Ничего не найдено") !== null,
    open: async () => {
      world.signIn(user("Admin"));
      renderRoutes([{ path: "/", element: <SignedIn><BookletAccountPicker value={null} onChange={() => {}} /></SignedIn> }]);
      const input = await screen.findByPlaceholderText(/Почта, ФИО, логин/, {}, { timeout: 3000 });
      fireEvent.change(input, { target: { value: "Петрова" } });
    },
  },
  {
    name: "AdminOrganizationsPage: организаторы без организации",
    url: "/api/organizations/unassigned-organizers",
    empty: { items: [], totalCount: 0, skip: 0, take: 50 },
    // при пустом списке блок не показывается; при сбое тоже — отличить можно только по сообщению об ошибке
    emptyShown: () => screen.queryByText(/Организаторы без организации/) === null,
    open: async () => {
      world.signIn(user("Admin"));
      renderRoutes([{ path: "/", element: <SignedIn><AdminOrganizationsPage /></SignedIn> }]);
    },
  },
  {
    name: "OrganizerPostsPage: организации организатора",
    url: "/api/organizer/summary",
    empty: { organizations: [], pendingMembershipApplications: 0, pendingParticipations: 0, unreadNotifications: 0 },
    emptyShown: () => screen.queryByText("Нет организации для публикаций") !== null,
    open: async () => {
      world.signIn(user("Organizer"));
      route("GET /api/organizations/:id/posts", paged());
      route("GET /api/organizations/:id/events", paged());
      renderRoutes([{ path: "/", element: <SignedIn><OrganizerPostsPage /></SignedIn> }]);
    },
  },
  {
    name: "OrganizerPostsPage: мероприятия для привязки публикации",
    url: `/api/organizations/${ORG_ID}/events`,
    empty: { items: [], totalCount: 0, skip: 0, take: 100 },
    emptyShown: () => {
      const select = screen.queryByText("Без мероприятия")?.closest("select");
      return select !== null && select !== undefined && select.options.length === 1;
    },
    open: async () => {
      world.signIn(user("Organizer"));
      route("GET /api/organizer/summary", ok({ organizations: [orgSummary], pendingMembershipApplications: 0, pendingParticipations: 0, unreadNotifications: 0 }));
      route("GET /api/organizations/:id/posts", paged());
      renderRoutes([{ path: "/", element: <SignedIn><OrganizerPostsPage /></SignedIn> }]);
      await screen.findByText("Без мероприятия", {}, { timeout: 3000 });
    },
  },
];

const keyOf = (url: string) => `GET ${url.replace(ORG_ID, ":id")}`;

for (const s of SCREENS) {
  describe(`FE-6 / ${s.name}`, () => {
    it("контроль: настоящий пустой ответ показан как «пусто», без ошибки", async () => {
      route(keyOf(s.url), ok(s.empty));
      await s.open();
      await settledAfter(s.url);

      expect(s.emptyShown()).toBe(true);
      expect(screen.queryAllByText(LOAD_ERROR)).toEqual([]);
    });

    for (const [fault, result] of FAULTS) {
      it(`сбой ${fault}: показана ошибка загрузки, а не «пусто»`, async () => {
        route(keyOf(s.url), result);
        await s.open();
        await settledAfter(s.url);

        expect(screen.queryAllByText(LOAD_ERROR).length, "пользователь видит, что данные не загрузились").toBeGreaterThan(0);
      });
    }
  });
}

describe("FE-6 / OrganizationDetailPage: контроль кнопки «Отозвать»", () => {
  it("когда «мои заявки» загрузились и заявка есть, кнопка «Отозвать» видна", async () => {
    route("GET /api/organizations/mine/applications", ok([myPendingApplication]));
    await SCREENS[1].open();

    expect(await screen.findByRole("button", { name: "Отозвать" }, { timeout: 3000 })).toBeTruthy();
  });
});
