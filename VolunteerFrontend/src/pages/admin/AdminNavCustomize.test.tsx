import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { feedbackApi } from "../../api/feedback";
import { NotificationProvider } from "../../context/NotificationContext";
import { resetAdminPrefsCache } from "../../utils/adminPrefs";
import { AdminLayout } from "./AdminLayout";

const auth = vi.hoisted(() => ({ id: "admin-1", sections: null as string[] | null }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({
    user: { id: auth.id, role: "Admin", firstName: "Анна", lastName: "Админова", email: "a@x.test", adminSections: auth.sections },
    logout: vi.fn(),
    isSystemAdmin: auth.sections === null,
    canUse: (key: string) => auth.sections === null || auth.sections.includes(key),
  }),
}));
vi.mock("../../components/ui/NotificationBell", () => ({ NotificationBell: () => null }));

let wide = true;
beforeEach(() => {
  cleanup();
  localStorage.clear();
  resetAdminPrefsCache();
  auth.id = "admin-1";
  auth.sections = null;
  wide = true;
  vi.spyOn(feedbackApi, "unreadCount").mockResolvedValue({ unreadCount: 0 });
  window.matchMedia = ((q: string) => ({ matches: wide, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});
afterEach(() => { vi.restoreAllMocks(); });

const Where = () => <div data-testid="where">{useLocation().pathname}</div>;
const renderLayout = (path = "/admin") => render(
  <NotificationProvider>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/*" element={<AdminLayout><Where /></AdminLayout>} />
      </Routes>
    </MemoryRouter>
  </NotificationProvider>,
);
const aside = () => screen.getByLabelText("Навигация администратора");
const menu = () => aside().querySelector("nav") as HTMLElement;
const menuLabels = () => within(menu()).queryAllByRole("link", { hidden: true }).filter(a => !a.closest("[data-hidden-block]")).map(a => a.textContent?.trim());
const hiddenBlockLabels = () => Array.from(menu().querySelectorAll("[data-hidden-block] a")).map(a => a.textContent?.trim());
const hide = (label: string) => fireEvent.click(within(aside()).getByRole("button", { name: `Скрыть из меню: ${label}` }));

describe("Hiding menu sections", () => {
  it("a hidden section leaves the menu and goes to «Скрытые разделы», its page stays reachable", () => {
    renderLayout("/admin/news");
    hide("Новости");
    expect(menuLabels()).not.toContain("Новости");
    expect(hiddenBlockLabels()).toEqual(["Новости"]);
    expect(screen.getByTestId("where").textContent).toBe("/admin/news");
    // the breadcrumb of the open page still knows the section
    expect(within(screen.getByRole("navigation", { name: "Хлебные крошки" })).getByText("Новости")).toBeTruthy();

    fireEvent.click(within(aside()).getByRole("button", { name: "Найти и вернуть скрытые разделы" }));
    const panel = screen.getByRole("dialog", { name: "Скрытые разделы" });
    expect(within(panel).getByText("Новости")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("link", { name: /Новости/ }));
    expect(screen.getByTestId("where").textContent).toBe("/admin/news");
  });

  it("restores one section, then all; the panel searches by name", () => {
    renderLayout();
    hide("Новости");
    hide("Аналитика");
    hide("Книжки");
    fireEvent.click(within(aside()).getByRole("button", { name: "Найти и вернуть скрытые разделы" }));
    const panel = screen.getByRole("dialog", { name: "Скрытые разделы" });

    fireEvent.change(within(panel).getByLabelText("Поиск по скрытым разделам"), { target: { value: "книж" } });
    expect(within(panel).queryByText("Новости")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Вернуть в меню: Книжки" }));
    expect(menuLabels()).toContain("Книжки");

    fireEvent.change(within(panel).getByLabelText("Поиск по скрытым разделам"), { target: { value: "" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Вернуть все" }));
    expect(menuLabels()).toEqual(expect.arrayContaining(["Новости", "Аналитика", "Книжки"]));
    expect(within(aside()).queryByRole("button", { name: "Найти и вернуть скрытые разделы" })).toBeNull();
  });

  it("the hidden sections survive a reload and are kept for each administrator separately", () => {
    renderLayout();
    hide("Новости");
    cleanup();
    resetAdminPrefsCache();
    renderLayout();
    expect(menuLabels()).not.toContain("Новости");

    cleanup();
    auth.id = "admin-2";
    renderLayout();
    expect(menuLabels()).toContain("Новости");
  });

  it("hiding does not open anything: an administrator of content still does not get closed sections", () => {
    auth.sections = ["news"];
    renderLayout();
    hide("Новости");
    fireEvent.click(within(aside()).getByRole("button", { name: "Найти и вернуть скрытые разделы" }));
    const panel = screen.getByRole("dialog", { name: "Скрытые разделы" });
    expect(within(panel).getAllByRole("link").map(l => l.textContent)).toEqual([expect.stringContaining("Новости")]);
  });
});

describe("Search in the menu", () => {
  it("finds sections as you type, hidden ones too, and opens the first with Enter", () => {
    renderLayout();
    hide("Журнал действий");
    const input = within(aside()).getByLabelText("Поиск по разделам");
    fireEvent.change(input, { target: { value: "журн" } });
    const found = menuLabels();
    expect(found.some(l => l?.includes("Журнал действий"))).toBe(true);
    expect(found.some(l => l?.includes("Журнал запросов"))).toBe(true);
    expect(within(menu()).getByText(/скрыт/)).toBeTruthy();

    fireEvent.change(input, { target: { value: "ЖУРНАЛ Д" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("where").textContent).toBe("/admin/audit-log");
  });

  it("says when nothing matches and Esc clears the query", () => {
    renderLayout();
    const input = within(aside()).getByLabelText("Поиск по разделам");
    fireEvent.change(input, { target: { value: "абвгд" } });
    expect(within(menu()).getByText("Раздел не найден")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    expect((input as HTMLInputElement).value).toBe("");
    expect(menuLabels()).toContain("Дашборд");
  });

  it("works from the collapsed menu: the search icon opens the menu with the search box", () => {
    localStorage.setItem("admin.sidebar.collapsed", "1");
    renderLayout();
    fireEvent.click(within(aside()).getByRole("button", { name: /Поиск по разделам/ }));
    const input = within(aside()).getByLabelText("Поиск по разделам");
    fireEvent.change(input, { target: { value: "орган" } });
    expect(menuLabels().some(l => l?.includes("Организации"))).toBe(true);
  });

  it("Ctrl+K moves to the search box", () => {
    renderLayout();
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    return new Promise<void>(resolve => requestAnimationFrame(() => {
      expect(document.activeElement).toBe(within(aside()).getByLabelText("Поиск по разделам"));
      resolve();
    }));
  });
});
