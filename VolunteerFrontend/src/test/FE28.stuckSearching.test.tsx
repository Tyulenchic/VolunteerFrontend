import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { FakeServer, type RouteHandler, type RouteResult } from "./fakeServer";
import { PhpWorld, phpUser } from "./phpBackend";
import { renderRoutes } from "./render";
import { BookletAccountPicker } from "../components/admin/booklets/BookletAccountCard";
import { AdminOrganizationsPage } from "../pages/admin/AdminOrganizationsPage";

/**
 * Реестр FE-28 [P3]: зависший «Поиск…».
 * Человек начал поиск (запрос ушёл), потом стёр поле до того, как пришёл ответ.
 * Ожидание по DoD: индикатор поиска пропадает (флаг сбрасывается при очистке поля).
 * Сейчас: эффект при коротком запросе выходит раньше, а ответ старого запроса игнорируется (alive=false) —
 * setSearching(false)/setLoading(false) не вызывается никогда, «Поиск…»/«Ищем…» висит до закрытия окна.
 * Контроль: ответ пришёл до очистки — индикатор пропадает, результаты видны.
 * Только сетевой слой; тела ответов сняты с настоящего PHP API (e2e-база, 18.12.2026).
 */

let server: FakeServer;
let world: PhpWorld;

const ME_ID = "e2e00000-0000-4000-8000-000000000001";
const ORG_ID = "e2e00000-0000-4000-8000-0000000000a2";
const ok = (data: unknown): RouteResult => ({ status: 200, data });

/** Маршрут раньше всех маршрутов модели PHP. */
function route(key: string, handler: RouteHandler | RouteResult) {
  const h: RouteHandler = typeof handler === "function" ? handler : () => handler;
  server.routes = new Map([[key, h], ...[...server.routes].filter(([k]) => k !== key)]);
}

/** Ответ, который сервер отдаёт только по команде теста. */
function held(result: RouteResult) {
  let release!: () => void;
  const gate = new Promise<void>(r => { release = r; });
  const handler: RouteHandler = async () => { await gate; return result; };
  return { handler, release };
}

function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : null;
}

const pause = (ms: number) => act(async () => { await new Promise(r => setTimeout(r, ms)); });
const requested = (part: string) => waitFor(() => expect(server.requestLog.some(r => r.includes(part))).toBe(true), { timeout: 3000 });

// GET /api/organizations — OrganizationPresenter::listItem
const orgItem = {
  id: ORG_ID, name: "E2E Другая организация", shortName: null, level: "Other", categories: [], movementsCount: 0,
  shortDescription: "Чужая организация для проверки прав.", city: "Бендеры", logoUrl: null, logoThumbnailUrl: null, logoCrop: null,
  coverThumbnailUrl: null, coverCrop: null, volunteerCount: 1, publishedEventsCount: 0, isActive: true,
};
// GET /api/admin/users — AdminReadModel list item, ответ { items, total }
const foundUser = {
  id: "e2e00000-0000-4000-8000-000000000004", avatarUrl: null, fullName: "Волонтёр Вера", email: "e2e.volunteer@example.com", role: "Volunteer",
  isActive: true, createdAt: "2026-12-17T17:03:46Z", participationsCount: 0, attendedEventsCount: 0, emailConfirmed: true, lastLoginAt: null,
};
// GET /api/admin/booklets/accounts — ответ { items }
const account = {
  id: "e2e00000-0000-4000-8000-000000000004", email: "e2e.volunteer@example.com", name: "Волонтёр Вера", lastName: "Волонтёр", firstName: "Вера",
  middleName: null, birthYear: null, phone: null, role: "Volunteer", legacyWpId: null, userLogin: null, profileBookNumber: null,
  bookletLabel: null, suggestedLabel: null,
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  window.scrollTo = window.scrollTo ?? (() => {});
  world.signIn(phpUser(1, { id: ME_ID, role: "Admin", firstName: "Админ", lastName: "Тестовый", adminSections: null }));
});

async function openOrganizersModal() {
  route("GET /api/organizations", ok({ items: [orgItem], totalCount: 1, skip: 0, take: 20 }));
  route("GET /api/organizations/unassigned-organizers", ok({ items: [], totalCount: 0, skip: 0, take: 50 }));
  route("GET /api/organizations/:id/members", ok({ items: [], totalCount: 0, skip: 0, take: 100 }));
  renderRoutes([{ path: "/", element: <SignedIn><AdminOrganizationsPage /></SignedIn> }]);
  fireEvent.click(await screen.findByRole("button", { name: /Организаторы/ }, { timeout: 3000 }));
  return screen.findByPlaceholderText("Имя или email пользователя");
}

describe("FE-28 / AdminOrganizationsPage → окно «Организаторы»: поиск пользователя", () => {
  it("контроль: ответ пришёл — «Поиск…» пропал, найденный пользователь виден", async () => {
    const users = held(ok({ items: [foundUser], total: 1 }));
    route("GET /api/admin/users", users.handler);
    const input = await openOrganizersModal();

    fireEvent.change(input, { target: { value: "Вера" } });
    await requested("/api/admin/users");
    expect(screen.queryByText("Поиск…")).toBeTruthy();
    users.release();

    expect(await screen.findByText("Волонтёр Вера", {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByText("Поиск…")).toBeNull();
  });

  it("поле стёрли, пока шёл запрос: «Поиск…» не висит", async () => {
    const users = held(ok({ items: [foundUser], total: 1 }));
    route("GET /api/admin/users", users.handler);
    const input = await openOrganizersModal();

    fireEvent.change(input, { target: { value: "Вера" } });
    await requested("/api/admin/users");
    fireEvent.change(input, { target: { value: "" } });
    await pause(500);
    users.release();
    await pause(300);

    expect(screen.queryByText("Поиск…"), "индикатор поиска при пустом поле").toBeNull();
    expect(screen.queryByText("Волонтёр Вера"), "результат устаревшего запроса не показан").toBeNull();
  });
});

describe("FE-28 / BookletAccountPicker: поиск аккаунта для книжки", () => {
  async function open() {
    renderRoutes([{ path: "/", element: <SignedIn><BookletAccountPicker value={null} onChange={() => {}} /></SignedIn> }]);
    return screen.findByPlaceholderText(/Почта, ФИО, логин/, {}, { timeout: 3000 });
  }

  it("контроль: ответ пришёл — «Ищем…» пропал, аккаунт виден", async () => {
    const accounts = held(ok({ items: [account] }));
    route("GET /api/admin/booklets/accounts", accounts.handler);
    const input = await open();

    fireEvent.change(input, { target: { value: "Вера" } });
    await requested("/api/admin/booklets/accounts");
    expect(screen.queryByText("Ищем…")).toBeTruthy();
    accounts.release();

    expect(await screen.findByText(/Волонтёр Вера/, {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByText("Ищем…")).toBeNull();
  });

  it("поле стёрли, пока шёл запрос: «Ищем…» не висит", async () => {
    const accounts = held(ok({ items: [account] }));
    route("GET /api/admin/booklets/accounts", accounts.handler);
    const input = await open();

    fireEvent.change(input, { target: { value: "Вера" } });
    await requested("/api/admin/booklets/accounts");
    fireEvent.change(input, { target: { value: "" } });
    await pause(500);
    accounts.release();
    await pause(300);

    expect(screen.queryByText("Ищем…"), "индикатор поиска при пустом поле").toBeNull();
  });
});
