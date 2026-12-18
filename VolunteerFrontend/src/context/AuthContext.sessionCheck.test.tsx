import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { FakeServer } from "../test/fakeServer";
import { PhpWorld, phpUser, type PhpUser } from "../test/phpBackend";
import { renderRoutes } from "../test/render";
import { AdminRoute, ProtectedRoute } from "../components/ProtectedRoute";
import { AdminLayout } from "../pages/admin/AdminLayout";

/**
 * Реестр FE-4: ежеминутная проверка сессии (AuthContext) вызывает GET /api/users/me, но ответ выбрасывает.
 * Как ведёт себя настоящий PHP (JwtAuthenticator): после смены роли или блокировки старый access-токен отклоняется 401
 * ("Role changed since the token was issued" / "User is blocked"). Клиент обновляет токен через /api/auth/refresh:
 * при смене роли refresh выдаёт новый токен и /users/me отвечает уже с новой ролью; заблокированному refresh отказывает.
 * Это и моделируется: только сетевой слой (FakeServer + PhpWorld), AuthContext и API-модули настоящие.
 * Проверка запускается при возвращении на вкладку (visibilitychange) — тот же код, что и раз в минуту.
 */

let server: FakeServer;
let world: PhpWorld;
let admin: PhpUser;

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  admin = phpUser(100, { role: "Admin", firstName: "Анна", lastName: "Админова", adminSections: null });
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: true, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});

const Where = () => <div data-testid="where">{useLocation().pathname}</div>;

async function openAdmin() {
  world.signIn(admin);
  renderRoutes([
    { path: "/login", element: <div>LOGIN</div> },
    { element: <ProtectedRoute />, children: [{ path: "/profile", element: <div>PROFILE</div> }] },
    { element: <AdminRoute />, children: [{ path: "/admin/*", element: <AdminLayout><Where /></AdminLayout> }] },
  ], ["/admin/users"]);
  await screen.findByLabelText("Навигация администратора", {}, { timeout: 3000 });
}

/** Сервер отклоняет выданный до изменения access-токен, как JwtAuthenticator. */
const serverRejectsOldToken = () => { server.validAccess = "issued-after-the-change"; };

async function userReturnsToTab() {
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
}

describe("FE-4: проверка сессии применяет ответ /users/me", () => {
  it("администратора разжаловали в волонтёры: после проверки сессии админка закрывается", async () => {
    await openAdmin();
    admin.role = "Volunteer";
    serverRejectsOldToken();

    await userReturnsToTab();

    await waitFor(() => expect(screen.getByText("PROFILE")).toBeTruthy(), { timeout: 3000 });
    expect(screen.queryByLabelText("Навигация администратора")).toBeNull();
  });

  it("у администратора забрали раздел «Пользователи»: после проверки сессии пункт меню исчезает", async () => {
    await openAdmin();
    expect(screen.getByRole("link", { name: /Пользователи/, hidden: true })).toBeTruthy();
    admin.adminSections = ["news"];
    serverRejectsOldToken();

    await userReturnsToTab();

    await waitFor(() => expect(screen.queryByRole("link", { name: /Пользователи/, hidden: true })).toBeNull(), { timeout: 3000 });
  });

  it("контроль: аккаунт заблокировали — refresh отклонён, человек выходит на страницу входа", async () => {
    await openAdmin();
    serverRejectsOldToken();
    server.refreshMode = "reject401";

    await userReturnsToTab();

    await waitFor(() => expect(screen.getByText("LOGIN")).toBeTruthy(), { timeout: 3000 });
  });

  it("контроль: временный сбой (500) при проверке не выкидывает администратора", async () => {
    await openAdmin();
    server.routes.set("GET /api/users/me", () => ({ status: 500, data: { error: "Внутренняя ошибка сервера.", code: "InternalServerError", traceId: "t" } }));

    await userReturnsToTab();
    await new Promise(r => setTimeout(r, 200));

    expect(screen.getByLabelText("Навигация администратора")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/admin/users");
  });
});
