import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { adminApi } from "../../api/admin";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { NotificationProvider } from "../../context/NotificationContext";
import { AdminUsersPage } from "./AdminUsersPage";

const auth = vi.hoisted(() => ({ system: true }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me", role: "Admin" }, isSystemAdmin: auth.system, canUse: () => true }),
}));

beforeEach(() => {
  cleanup();
  auth.system = true;
  vi.spyOn(adminApi, "getUsers").mockResolvedValue({ Items: [], Total: 0 } as never);
});
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = () => render(
  <NotificationProvider><ConfirmProvider><MemoryRouter><AdminUsersPage /></MemoryRouter></ConfirmProvider></NotificationProvider>,
);

describe("AdminUsersPage: volunteer base", () => {
  it("a system administrator gets the button next to the role filter", async () => {
    renderPage();

    const button = await screen.findByRole("link", { name: /База волонтёров/ });
    expect(button.getAttribute("href")).toBe("/admin/volunteers");
    const filters = screen.getByRole("group", { name: "Роль" }) ?? screen.getByLabelText("Роль");
    expect(filters.parentElement).toBe(button.parentElement);
  });

  it("an administrator of content has the volunteer base in the menu instead, so no button here", async () => {
    auth.system = false;
    renderPage();

    await screen.findByLabelText("Поиск пользователя");
    expect(screen.queryByRole("link", { name: /База волонтёров/ })).toBeNull();
  });
});
