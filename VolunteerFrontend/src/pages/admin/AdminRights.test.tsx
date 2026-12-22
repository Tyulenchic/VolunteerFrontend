import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { adminApi } from "../../api/admin";
import { NotificationProvider } from "../../context/NotificationContext";
import type { AdminUserListItemDto } from "../../types/admin";
import { AdminUsersPage } from "./AdminUsersPage";

const auth = vi.hoisted(() => ({ system: true, rights: false }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me", role: "Admin" }, isSystemAdmin: auth.system, canUse: (key: string) => auth.system || key !== "rights" || auth.rights }),
}));
vi.mock("../../components/ui/ConfirmDialog", async (original) => ({ ...(await original<typeof import("../../components/ui/ConfirmDialog")>()), useConfirm: () => async () => true }));

const person = (over: Partial<AdminUserListItemDto>): AdminUserListItemDto => ({
  id: "x", fullName: "Иван Петров", email: "ivan@x.test", role: "Volunteer", isActive: true, createdAt: "2026-01-01T00:00:00Z",
  participationsCount: 0, attendedEventsCount: 0, ...over,
});
const admins = [
  person({ id: "me", fullName: "Анна Админова", email: "a@x.test", role: "Admin", adminSections: null }),
  person({ id: "m1", fullName: "Мария Модер", email: "m@x.test", role: "Admin", adminSections: ["dashboard", "users", "feedback", "moderation"] }),
];

beforeEach(() => { cleanup(); auth.system = true; auth.rights = false; });
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = () => render(<NotificationProvider><MemoryRouter><AdminUsersPage /></MemoryRouter></NotificationProvider>);

describe("Users: the «Права» tab", () => {
  it("shows who has rights and gives a person a ready role", async () => {
    const getUsers = vi.spyOn(adminApi, "getUsers").mockImplementation(async (_s, _t, search, role) => {
      if (role === "Admin") return { Items: admins, Total: 2 };
      if (search) return { Items: [person({ id: "v1" }), admins[1]], Total: 2 };
      return { Items: [], Total: 0 };
    });
    const change = vi.spyOn(adminApi, "changeUserRole").mockResolvedValue(undefined as never);
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Права" }));
    const list = await screen.findByRole("list", { name: "Администраторы" });
    expect(within(list).getByText("Главный администратор")).toBeTruthy();
    expect(within(list).getByText("Модератор")).toBeTruthy();
    // No buttons on your own row: you cannot take away your own access.
    expect(within(list).getAllByRole("button", { name: "Снять права" })).toHaveLength(1);

    fireEvent.change(screen.getByLabelText("Найти человека"), { target: { value: "Иван" } });
    const found = await screen.findByRole("list", { name: "Найденные люди" });
    expect(within(found).queryByText("Мария Модер")).toBeNull(); // administrators are not offered again
    fireEvent.click(within(found).getByText("Иван Петров"));
    fireEvent.click(screen.getByRole("button", { name: "Аналитик" }));
    fireEvent.click(screen.getByRole("button", { name: "Выдать права" }));

    await waitFor(() => expect(change).toHaveBeenCalledWith("v1", "Admin", { adminSections: ["dashboard", "analytics"] }));
    await waitFor(() => expect(getUsers.mock.calls.filter(c => c[3] === "Admin").length).toBeGreaterThan(1));
  });

  it("takes the rights away", async () => {
    vi.spyOn(adminApi, "getUsers").mockResolvedValue({ Items: admins, Total: 2 });
    const change = vi.spyOn(adminApi, "changeUserRole").mockResolvedValue(undefined as never);
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Права" }));
    fireEvent.click(await screen.findByRole("button", { name: "Снять права" }));
    await waitFor(() => expect(change).toHaveBeenCalledWith("m1", "Volunteer"));
  });

  it("is there for an administrator who was given the «Права» section", () => {
    auth.system = false; auth.rights = true;
    vi.spyOn(adminApi, "getUsers").mockResolvedValue({ Items: [], Total: 0 });
    renderPage();
    expect(screen.getByRole("button", { name: "Права" })).toBeTruthy();
  });

  it("is not there for an administrator with limited rights", () => {
    auth.system = false; auth.rights = false;
    vi.spyOn(adminApi, "getUsers").mockResolvedValue({ Items: [], Total: 0 });
    renderPage();
    expect(screen.queryByRole("button", { name: "Права" })).toBeNull();
  });
});
