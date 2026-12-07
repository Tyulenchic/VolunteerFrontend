import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { databaseApi } from "../../api/databaseBrowser";
import { NotificationProvider } from "../../context/NotificationContext";
import { AdminDatabasePage } from "./AdminDatabasePage";

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me", role: "Admin" }, isSystemAdmin: true, canUse: () => true }),
}));

beforeEach(() => { cleanup(); });
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = () => render(<NotificationProvider><MemoryRouter><AdminDatabasePage /></MemoryRouter></NotificationProvider>);

describe("AdminDatabasePage: the check of the access", () => {
  it("asks for the password when the server keeps the check on", async () => {
    vi.spyOn(databaseApi, "status").mockResolvedValue({ checkDisabled: false });
    const tables = vi.spyOn(databaseApi, "getTables").mockResolvedValue([]);
    renderPage();

    expect(await screen.findByLabelText("Пароль администратора")).toBeTruthy();
    expect(screen.queryByText(/временно выключена/)).toBeNull();
    expect(tables).not.toHaveBeenCalled();
  });

  it("asks for the password when the status cannot be read", async () => {
    vi.spyOn(databaseApi, "status").mockRejectedValue(new Error("boom"));
    vi.spyOn(databaseApi, "getTables").mockResolvedValue([]);
    renderPage();

    expect(await screen.findByLabelText("Пароль администратора")).toBeTruthy();
  });

  it("opens the tables at once on a demo stand and says that the check is off", async () => {
    vi.spyOn(databaseApi, "status").mockResolvedValue({ checkDisabled: true });
    const tables = vi.spyOn(databaseApi, "getTables").mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText(/проверка пароля и кода временно выключена/)).toBeTruthy();
    await waitFor(() => expect(tables).toHaveBeenCalled());
    expect(screen.queryByLabelText("Пароль администратора")).toBeNull();
  });
});
