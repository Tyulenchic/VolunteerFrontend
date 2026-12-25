import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { ok, settle, uxWorld, type UxWorld } from "./uxHarness";
import { phpError } from "./phpBackend";
import { renderRoutes } from "./render";
import { AdminRoute, OrganizerRoute } from "../components/ProtectedRoute";
import { LoginPage } from "../pages/auth/LoginPage";
import { ProfilePage } from "../pages/profile/ProfilePage";

/**
 * UX-22 и UX-24 (UX-аудит 22.12.2026): отказ без объяснения. Слишком много попыток — не сказано, сколько ждать;
 * нет прав на раздел — молча открывается профиль.
 * Известные баги: тесты красные до исправления приложения. Контрольные тесты зелёные.
 */
let ux: UxWorld;
beforeEach(() => {
  ux = uxWorld();
  ux.route("GET /api/users/cities", ok([]));
  ux.route("GET /api/booklet", ok({ booklet: null, request: null, canRequest: true }));
  ux.route("GET /api/organizations/mine/memberships", ok([]));
  ux.route("GET /api/organizations/mine/applications", ok([]));
});

describe("UX-22 / Вход: слишком много попыток (429)", () => {
  const login = async (seconds: string) => {
    // RateLimitListener: 429 + Retry-After в секундах
    ux.route("POST /api/auth/login", { ...(phpError(429, "Слишком много запросов. Повторите позже.", "TooManyRequests") as { status: number; data: unknown }), headers: { "retry-after": seconds } });
    const { container } = ux.show(<LoginPage />);
    fireEvent.change(await screen.findByLabelText("Email или логин"), { target: { value: "olga@example.test" } });
    fireEvent.change(container.querySelector("input[type=password]")!, { target: { value: "secret-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "Войти" }));
    return screen.findByRole("alert", {}, { timeout: 3000 });
  };

  it("контроль: отказ виден, введённая почта осталась в поле", async () => {
    expect((await login("120")).textContent).toMatch(/Слишком много/);
    expect((screen.getByLabelText("Email или логин") as HTMLInputElement).value).toBe("olga@example.test");
  });

  for (const [seconds, wait] of [["120", /2\s*мин|120\s*с/], ["30", /30\s*с|минут|1\s*мин/]] as const) {
    it(`Retry-After: ${seconds} — написано, сколько ждать`, async () => {
      expect((await login(seconds)).textContent).toMatch(wait);
    });
  }
});

describe("UX-24 / Вход в раздел без прав", () => {
  const EXPLAINED = /нет доступа|доступ (закрыт|ограничен)|недостаточно прав|только (для )?(администратор|организатор)/i;
  const visit = async (role: "Volunteer" | "Organizer" | "Admin", at: string) => {
    ux.signIn(role);
    renderRoutes([
      { element: <AdminRoute />, children: [{ path: "/admin", element: <p>Панель администратора</p> }] },
      { element: <OrganizerRoute />, children: [{ path: "/organizer", element: <p>Кабинет организатора</p> }] },
      { path: "/profile", element: <ProfilePage /> },
    ], [at]);
    await waitFor(() => expect(ux.calls("GET /api/users/me")).toBeGreaterThan(0), { timeout: 3000 });
    await settle(300);
  };

  it("контроль: администратор попадает в раздел", async () => {
    await visit("Admin", "/admin");
    expect(screen.queryByText("Панель администратора")).not.toBeNull();
  });

  for (const [role, who, at] of [["Volunteer", "волонтёр", "/admin"], ["Organizer", "организатор", "/admin"], ["Volunteer", "волонтёр", "/organizer"]] as const) {
    it(`${who} открывает ${at}: раздел закрыт, и написано почему`, async () => {
      await visit(role, at);

      expect(screen.queryByText(/Панель администратора|Кабинет организатора/)).toBeNull();
      expect(document.body.textContent).toMatch(EXPLAINED);
    });
  }
});
