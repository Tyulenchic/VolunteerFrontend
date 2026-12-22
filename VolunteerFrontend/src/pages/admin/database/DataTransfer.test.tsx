import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { databaseApi, dbAccess, type UsersImportReport } from "../../../api/databaseBrowser";
import { NotificationProvider } from "../../../context/NotificationContext";
import { AdminDatabasePage } from "../AdminDatabasePage";

vi.mock("../../../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me", role: "Admin" }, isSystemAdmin: true, canUse: () => true }),
}));

beforeEach(() => {
  cleanup();
  // Access already confirmed with the password and the code.
  vi.spyOn(dbAccess, "expiresAt").mockReturnValue(Date.now() + 60 * 60 * 1000);
  vi.spyOn(databaseApi, "getTables").mockResolvedValue([]);
});
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = () => render(<NotificationProvider><MemoryRouter><AdminDatabasePage /></MemoryRouter></NotificationProvider>);

const report = (over: Partial<UsersImportReport> = {}): UsersImportReport => ({
  dryRun: true, mode: "update", format: "csv", checkToken: "tok", fatal: null, lines: 3, toCreate: 0, toUpdate: 1, unchanged: 1,
  skipped: [], conflicts: [], errors: [{ line: 4, reason: "Почта «bad» записана неверно." }],
  changes: [{ line: 2, field: "Город", from: "Тирасполь", to: "Бендеры" }], changesTotal: 1, creates: [],
  fixes: [{ line: 2, field: "Фамилия", kind: "spaces", from: " Петрова ", to: "Петрова" }], fixesTotal: 1,
  fixSummary: [{ kind: "spaces", label: "Убраны пробелы по краям и двойные пробелы", count: 1, lines: [2] }],
  notes: ["Удалена метка UTF-8 (BOM) в начале файла."], ...over,
});

describe("Database section: import, export and integrity", () => {
  it("offers the four parts of the database management", async () => {
    renderPage();
    for (const name of ["Таблицы", "Импорт данных", "Экспорт данных", "Проверка целостности"]) {
      expect(await screen.findByRole("button", { name: new RegExp(name) })).toBeTruthy();
    }
  });

  it("checks the file first, shows the report and writes only after the errors are accepted", async () => {
    const check = vi.spyOn(databaseApi, "checkUsersImport").mockResolvedValue(report());
    const run = vi.spyOn(databaseApi, "runUsersImport").mockResolvedValue({ ...report(), dryRun: false, created: 0, updated: 1, backup: { format: "volunteer-users", version: 1, note: "Значения до импорта.", users: [{ id: 1 }] } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Импорт данных/ }));
    expect(screen.getByText("Шаг 1 из 3")).toBeTruthy();

    const file = new File(["Почта;Город\n"], "users.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Файл с пользователями"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /Проверить/ }));

    expect(await screen.findByText(/Отчёт проверки/)).toBeTruthy();
    expect(check).toHaveBeenCalledWith(file, "update");
    expect(screen.getByText(/Убраны пробелы по краям/)).toBeTruthy();
    expect(screen.getByText(/Почта «bad» записана неверно/)).toBeTruthy();
    const write = screen.getByRole("button", { name: /Записать в базу/ }) as HTMLButtonElement;
    expect(write.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText(/Строки с ошибками/));
    expect(write.disabled).toBe(false);
    fireEvent.click(write);

    expect(await screen.findByText(/Импорт выполнен: создано 0, обновлено 1/)).toBeTruthy();
    expect(run).toHaveBeenCalledWith(file, "update", "tok", true, false);
    expect(screen.getByRole("button", { name: /Скачать копию до импорта/ })).toBeTruthy();
  });

  it("shows why a file is refused and offers no writing", async () => {
    vi.spyOn(databaseApi, "checkUsersImport").mockResolvedValue(report({ fatal: "Это выгрузка пользователей старого сайта (WordPress)", errors: [] }));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Импорт данных/ }));
    fireEvent.change(screen.getByLabelText("Файл с пользователями"), { target: { files: [new File(["x"], "wp.csv")] } });
    fireEvent.click(screen.getByRole("button", { name: /Проверить/ }));

    expect(await screen.findByText("Файл не принят")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Записать в базу/ })).toBeNull();
  });

  it("exports with the chosen format, filters and fields, ID and e-mail always in", async () => {
    const exportUsers = vi.spyOn(databaseApi, "exportUsers").mockResolvedValue();
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Экспорт данных/ }));
    fireEvent.click(screen.getByRole("button", { name: /JSON/ }));
    fireEvent.click(screen.getByRole("button", { name: "Активные" }));
    fireEvent.click(screen.getByLabelText("Организаторы"));
    fireEvent.click(screen.getByLabelText("Телефон"));
    expect((screen.getByLabelText(/^ID/) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Выгрузить/ }));

    await waitFor(() => expect(exportUsers).toHaveBeenCalled());
    const query = exportUsers.mock.calls[0][0];
    expect(query.format).toBe("json");
    expect(query.status).toBe("active");
    expect(query.roles).toEqual(["Organizer"]);
    expect(query.fields).not.toContain("phone");
  });

  it("shows the integrity checks without repairing anything", async () => {
    vi.spyOn(databaseApi, "integrity").mockResolvedValue([
      { key: "duplicate_email", title: "Одна почта у нескольких аккаунтов", severity: "ok", count: 0, examples: [], hint: "" },
      { key: "phone_form", title: "Телефон не в едином виде", severity: "warning", count: 2, examples: ["ID 414 · anna@example.org · 0 533 12345"], hint: "Сайт цифры сам не дописывает." },
    ]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Проверка целостности/ }));

    expect(await screen.findByText("Найдено проблем: 1. Сайт ничего не исправляет сам — подсказки ниже.")).toBeTruthy();
    expect(screen.getByText(/anna@example.org · 0 533 12345/)).toBeTruthy();
    expect(screen.getByText("…и ещё 1")).toBeTruthy();
  });
});
