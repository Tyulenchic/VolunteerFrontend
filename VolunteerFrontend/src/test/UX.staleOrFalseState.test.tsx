import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { ConfirmProvider } from "../components/ui/ConfirmDialog";
import { FakeServer, type RouteHandler, type RouteResult } from "./fakeServer";
import { PhpWorld, php403, php500, phpUser, type PhpUser } from "./phpBackend";
import { renderRoutes } from "./render";
import { DossierModal } from "../components/admin/DossierModal";
import { AdminVideoLinksPage } from "../pages/admin/AdminVideoLinksPage";
import { CoordinationPage } from "../pages/coordination/CoordinationPage";
import { HelpRequestsDeskPage } from "../pages/coordination/HelpRequestsDeskPage";

/**
 * UX-аудит 22.12.2026: пока данные грузятся или не загрузились, экран утверждает то, чего не знает,
 * либо убирает набранное. UX-32 и UX-33 — «Задачи и команды», только состояния экрана, без логики фичи.
 * Известные баги: тесты красные до исправления приложения. Контрольные тесты («контроль: …») зелёные.
 */

let server: FakeServer;
let world: PhpWorld;

const ME_ID = "0a000000-0000-4000-8000-000000000001";
const OTHER_ID = "0a000000-0000-4000-8000-000000000002";
const EVENT_ID = "0e000000-0000-4000-8000-000000000001";
const FAULTS: [string, RouteResult][] = [["500", php500], ["403", php403], ["таймаут", "timeout"]];
const ok = (data: unknown): RouteResult => ({ status: 200, data });
const paged = (items: unknown[] = []) => ok({ items, totalCount: items.length, skip: 0, take: 100 });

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
const show = (role: PhpUser["role"], node: ReactNode) => {
  world.signIn(phpUser(1, { id: ME_ID, role, firstName: "Анна", lastName: "Петрова", adminSections: null }));
  renderRoutes([{ path: "/", element: <SignedIn><ConfirmProvider>{node}</ConfirmProvider></SignedIn> }]);
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  Element.prototype.scrollIntoView = () => {}; // в jsdom метода нет
});

describe("UX-20 / Досье пользователя: раздел «Добровольческая книжка»", () => {
  const NOT_ISSUED = "Книжка не оформлена.";
  const dossier = {
    account: { id: OTHER_ID, email: "volunteer2@example.test", emailConfirmed: true, role: "Volunteer", isActive: true, isDeleted: false, deletionReason: null, deletedAt: null, consentGiven: true, createdAt: "2026-01-10T09:00:00Z", updatedAt: null, lastLoginAt: null },
    profile: { firstName: "Борис", lastName: "Борисов", middleName: null, bio: null, birthYear: null, city: null, bookNumber: null, phoneNumber: null, socialLinks: [], publicFields: [] },
    avatar: null, sessions: [], participations: [], events: [], organizedEventIds: [], moderation: null,
    summary: { totalParticipations: 0, pending: 0, approved: 0, rejected: 0, attendanceConfirmed: 0, organizedEvents: 0 },
  };
  beforeEach(() => route("GET /api/admin/users/:id/dossier", ok(dossier)));

  it("контроль: книжки действительно нет — так и написано", async () => {
    route("GET /api/admin/booklets/by-user/:id", ok({ booklet: null }));
    show("Admin", <DossierModal userId={OTHER_ID} onClose={() => {}} />);
    expect(await screen.findByText(NOT_ISSUED, {}, { timeout: 3000 })).toBeTruthy();
  });

  it("пока ответ о книжке не пришёл, досье не утверждает, что книжки нет", async () => {
    let release = () => {};
    route("GET /api/admin/booklets/by-user/:id", () => new Promise<RouteResult>(resolve => { release = () => resolve(ok({ booklet: null })); }));
    show("Admin", <DossierModal userId={OTHER_ID} onClose={() => {}} />);
    await screen.findByText("Добровольческая книжка", {}, { timeout: 3000 });
    await waitFor(() => expect(calls(`GET /api/admin/booklets/by-user/${OTHER_ID}`)).toBe(1));
    const claimedWhileLoading = screen.queryByText(NOT_ISSUED);
    release();
    await settle();

    expect(claimedWhileLoading).toBeNull();
  });
});

describe("UX-21 / Админка → «Видео»: список не загрузился", () => {
  it("контроль: видео действительно нет — предложено добавить первое", async () => {
    route("GET /api/video-links", paged());
    show("Admin", <AdminVideoLinksPage />);
    expect(await screen.findByText("Нет видеоматериалов", {}, { timeout: 3000 })).toBeTruthy();
  });

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: рядом с ошибкой не написано «Нет видеоматериалов», есть «Повторить»`, async () => {
      route("GET /api/video-links", result);
      show("Admin", <AdminVideoLinksPage />);
      await waitFor(() => expect(calls("GET /api/video-links")).toBeGreaterThan(0), { timeout: 3000 });
      await settle();

      expect(screen.queryByText("Нет видеоматериалов")).toBeNull();
      expect(screen.queryByRole("button", { name: /Повторить|Попробовать|Обновить/ })).not.toBeNull();
    });
  }
});

describe("UX-32 / Задачи и команды: действие не прошло, и доска не перечиталась", () => {
  const event = { id: EVENT_ID, title: "Уборка берега", status: "Published", startsAt: "2026-12-28T10:00:00Z", endsAt: "2026-12-28T14:00:00Z", organizationId: "org1", organizationName: "Добрые руки" };
  const board = {
    event: { ...event, location: "Набережная", editable: true },
    participants: [{ userId: OTHER_ID, name: "Борисов Борис", status: "Approved", hours: 0 }],
    people: [], teams: [], tasks: [], needs: [], bringItems: [],
  };

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: окно с набранной задачей остаётся открытым`, async () => {
      route("GET /api/coordination/events", paged([{ ...event, participants: 1, teams: 0, tasks: 0, pendingReviews: 0, openNeeds: 0 }]));
      let down = false;
      route("GET /api/coordination/events/:id", () => (down ? result : ok(board)));
      route("POST /api/coordination/events/:id/tasks", () => { down = true; return result; });
      show("Organizer", <CoordinationPage />);
      fireEvent.click(await screen.findByRole("button", { name: /Новая задача/ }, { timeout: 3000 }));
      const dialog = await screen.findByRole("dialog");
      fireEvent.change(within(dialog).getByLabelText("Название задачи"), { target: { value: "Раздать воду" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));
      await waitFor(() => expect(calls(`POST /api/coordination/events/${EVENT_ID}/tasks`)).toBe(1), { timeout: 3000 });
      await settle();

      expect(screen.queryByDisplayValue("Раздать воду")).not.toBeNull();
    });
  }
});

describe("UX-33 / Заявки на помощь → «Взять заявку»: организации не загрузились", () => {
  const FALSE_EMPTY = "Нет организации, от имени которой можно взять заявку.";
  const request = {
    id: "0f000000-0000-4000-8000-000000000001", title: "Привезти продукты", description: "Не могу выйти.", category: "Food", city: "Тирасполь", address: null, contactName: null, contactPhone: null,
    contactEmail: null, fromGuest: false, canEmail: true, contactsHidden: true, neededBy: null, status: "New", organizationId: null, organizationName: null, responsibleId: null, responsibleName: null,
    eventId: null, eventTitle: null, resolutionComment: null, createdAt: "2026-12-20T12:00:00Z", closedAt: null,
  };
  const open = async (summary: RouteResult) => {
    route("GET /api/organizer/summary", summary);
    route("GET /api/coordination/help-requests", paged([request]));
    show("Organizer", <HelpRequestsDeskPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Взять заявку" }, { timeout: 3000 }));
    await screen.findByRole("dialog");
    await settle();
  };

  it("контроль: организатор без организации видит, почему нельзя взять заявку", async () => {
    await open(ok({ organizations: [], pendingMembershipApplications: 0, pendingParticipations: 0, unreadNotifications: 0 }));
    expect(screen.queryByText(FALSE_EMPTY)).not.toBeNull();
  });

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: окно не утверждает, что организации нет`, async () => {
      await open(result);
      expect(screen.queryByText(FALSE_EMPTY)).toBeNull();
    });
  }
});
