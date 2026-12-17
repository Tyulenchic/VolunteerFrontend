import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { feedbackApi } from "../../api/feedback";
import { canUseSection } from "../../utils/adminSections";
import { NotificationProvider } from "../../context/NotificationContext";
import { AdminLayout } from "./AdminLayout";

const auth = vi.hoisted(() => ({ sections: null as string[] | null }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "me", role: "Admin", firstName: "Анна", lastName: "Админова", email: "a@x.test", adminSections: auth.sections },
    logout: vi.fn(),
    isSystemAdmin: auth.sections === null,
    canUse: (key: string) => auth.sections === null || auth.sections.includes(key),
  }),
}));
vi.mock("../../components/ui/NotificationBell", () => ({ NotificationBell: () => null }));

beforeEach(() => {
  cleanup();
  auth.sections = null;
  vi.spyOn(feedbackApi, "unreadCount").mockResolvedValue({ unreadCount: 0 });
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: true, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});
afterEach(() => { vi.restoreAllMocks(); });

const Where = () => <div data-testid="where">{useLocation().pathname}</div>;
const renderLayout = (path = "/admin") => render(
  <NotificationProvider>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/profile" element={<div>PROFILE</div>} />
        <Route path="/admin/*" element={<AdminLayout><Where /></AdminLayout>} />
      </Routes>
    </MemoryRouter>
  </NotificationProvider>,
);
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
  it("a system administrator sees every group including the system pages", () => {
    renderLayout();
    const labels = navLabels();
    expect(labels).toEqual(expect.arrayContaining(["Дашборд", "Новости", "Состояние системы", "Журнал действий", "База данных"]));
  });

  it("an administrator of content sees only the ticked sections and no system pages", () => {
    auth.sections = ["news", "events"];
    renderLayout("/admin/news");
    const labels = navLabels();
    expect(labels).toEqual(["Мероприятия", "Новости"]);
    expect(screen.queryByText("Состояние системы")).toBeNull();
    expect(screen.queryByText("Платформа")).toBeTruthy();
    expect(screen.queryByText("Обзор")).toBeNull();
    expect(screen.queryByText("Система")).toBeNull();
  });

  it("a closed page that is opened by a direct link leads to the first open section", () => {
    auth.sections = ["news"];
    renderLayout("/admin/database");
    expect(screen.getByTestId("where").textContent).toBe("/admin/news");
  });

  it("a page that is open stays open", () => {
    auth.sections = ["news"];
    renderLayout("/admin/news");
    expect(screen.getByTestId("where").textContent).toBe("/admin/news");
  });
});

// AdminAccessPanel: см. src/components/admin/AdminAccessPanel.test.tsx (через FakeServer и модель PHP, без spyOn adminApi).
