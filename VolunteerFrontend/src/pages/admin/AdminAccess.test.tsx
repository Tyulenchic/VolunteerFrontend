import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { canUseSection } from "../../utils/adminSections";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";
import { AdminRoute } from "../../components/ProtectedRoute";
import { AdminLayout } from "./AdminLayout";

/**
 * Меню админки по разделам. Профиль (adminSections) приходит с сервера: GET /api/users/me в модели PHP
 * (UserPresenter::owner); AuthContext и API-модули не подменяются, только сетевой слой (FakeServer + PhpWorld).
 */

let world: PhpWorld;
const admin = phpUser(100, { role: "Admin", firstName: "Анна", lastName: "Админова" });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  world = new PhpWorld(new FakeServer());
  admin.adminSections = null;
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: true, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});

const Where = () => <div data-testid="where">{useLocation().pathname}</div>;
const renderLayout = async (path = "/admin", sections: string[] | null = null) => {
  admin.adminSections = sections;
  world.signIn(admin);
  renderRoutes([
    { path: "/profile", element: <div>PROFILE</div> },
    // как в App.tsx: раздел админки за AdminRoute, который ждёт загрузки профиля
    { element: <AdminRoute />, children: [{ path: "/admin/*", element: <AdminLayout><Where /></AdminLayout> }] },
  ], [path]);
  await screen.findByLabelText("Навигация администратора", {}, { timeout: 3000 });
  await waitFor(() => expect(navLabels().length).toBeGreaterThan(0));
};
const navLabels = () => within(screen.getByLabelText("Навигация администратора").querySelector("nav") as HTMLElement).queryAllByRole("link", { hidden: true }).map(a => a.textContent?.trim());

describe("canUseSection", () => {
  it("everything for a system administrator, only the ticked sections for an administrator of content", () => {
    expect(canUseSection(null, "news")).toBe(true);
    expect(canUseSection(undefined, "news")).toBe(true);
    expect(canUseSection(["news"], "news")).toBe(true);
    expect(canUseSection(["news"], "users")).toBe(false);
    expect(canUseSection([], "news")).toBe(false);
  });
});

describe("AdminLayout menu", () => {
  it("a system administrator sees every group including the system pages", async () => {
    await renderLayout();
    const labels = navLabels();
    expect(labels).toEqual(expect.arrayContaining(["Дашборд", "Новости", "Состояние системы", "Журнал действий", "База данных"]));
  });

  const EVENTS_AND_NEWS = ["Мероприятия", "Задачи и команды", "Заявки на помощь", "Отчёты", "Новости"];
  it("an administrator of content sees only the ticked sections and no system pages", async () => {
    await renderLayout("/admin/news", ["news", "events"]);
    // раздел «events» открывает и координацию мероприятий; база волонтёров — только с разделом «users»
    await waitFor(() => expect(navLabels()).toEqual(EVENTS_AND_NEWS));
    const labels = navLabels();
    expect(labels).toEqual(EVENTS_AND_NEWS);
    expect(screen.queryByText("Состояние системы")).toBeNull();
    expect(screen.queryByText("Платформа")).toBeTruthy();
    expect(screen.queryByText("Обзор")).toBeNull();
    expect(screen.queryByText("Система")).toBeNull();
  });

  it("a closed page that is opened by a direct link leads to the first open section", async () => {
    await renderLayout("/admin/database", ["news"]);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/admin/news"));
  });

  it("a page that is open stays open", async () => {
    await renderLayout("/admin/news", ["news"]);
    expect(screen.getByTestId("where").textContent).toBe("/admin/news");
  });
});

// AdminAccessPanel: см. src/components/admin/AdminAccessPanel.test.tsx (через FakeServer и модель PHP, без spyOn adminApi).

describe("AdminLayout menu: dirty profile data", () => {
  it("an administrator with an empty list of sections ([]) sees no section of the platform", async () => {
    admin.adminSections = [];
    world.signIn(admin);
    renderRoutes([
      { path: "/profile", element: <div>PROFILE</div> },
      { element: <AdminRoute />, children: [{ path: "/admin/*", element: <AdminLayout><Where /></AdminLayout> }] },
    ], ["/admin/news"]);

    await waitFor(() => expect(screen.queryByTestId("where")?.textContent ?? "").not.toBe("/admin/news"), { timeout: 3000 });
    expect(screen.queryByText("Состояние системы")).toBeNull();
    expect(screen.queryByRole("link", { name: "Новости" })).toBeNull();
  });
});
