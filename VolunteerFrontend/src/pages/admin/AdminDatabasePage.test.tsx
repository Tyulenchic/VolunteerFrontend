import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { databaseApi } from "../../api/databaseBrowser";
import { NotificationProvider } from "../../context/NotificationContext";
import { AdminDatabasePage } from "./AdminDatabasePage";

vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me", role: "Admin" }, isSystemAdmin: true, canUse: () => true }),
}));

beforeEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = () => render(<NotificationProvider><MemoryRouter><AdminDatabasePage /></MemoryRouter></NotificationProvider>);

describe("AdminDatabasePage: the check of the access", () => {
  it("always asks for the password and the code before showing any data", async () => {
    const tables = vi.spyOn(databaseApi, "getTables").mockResolvedValue([]);
    renderPage();

    expect(await screen.findByLabelText("Пароль администратора")).toBeTruthy();
    expect(screen.queryByText(/временно выключена/)).toBeNull();
    expect(tables).not.toHaveBeenCalled();
  });
});
