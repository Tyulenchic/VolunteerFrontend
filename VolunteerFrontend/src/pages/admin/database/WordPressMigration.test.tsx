import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { databaseApi, dbAccess, type WordPressReport, type WpRow } from "../../../api/databaseBrowser";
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

const row = (over: Partial<WpRow>): WpRow => ({
  line: 2, wpId: 701, email: "ivan@example.org", login: "olduser1", name: "Петров Иван", hash: "phpass", roles: ["subscriber"],
  status: "new", reason: null, match: null, actions: ["create", "skip"], default: "create", chosen: "create", notes: [], ...over,
});

const report = (): WordPressReport => ({
  dryRun: true, format: "csv", checkToken: "tok", fatal: null, total: 3, toCreate: 1, matched: 1, conflicts: 0, needsDecision: 1,
  hashSupported: 2, hashUnsupported: 1, decided: { create: 1, link: 0, skip: 0, review: 1 },
  hashKinds: [{ kind: "phpass", label: "WordPress PHPass ($P$, $H$)", count: 2, supported: true }, { kind: "empty", label: "Пароля нет", count: 1, supported: false }],
  roles: [{ role: "administrator", label: "Администратор", count: 1, becomes: "Волонтёр", review: true }],
  columns: { used: ["ID", "user_login", "user_pass", "user_email"], secret: ["session_tokens"], unknown: [] },
  rows: [
    row({ line: 3, wpId: 705, email: "anna@example.org", login: "oldanna", status: "matched", reason: "На сайте уже есть аккаунт с почтой anna@example.org.",
      match: { by: "email", email: "anna@example.org", userNumber: 1001 }, actions: ["review", "link", "skip"], default: "review", chosen: "review" }),
    row({}),
  ],
  rowsTotal: 2, errors: [{ line: 4, reason: "user_email не заполнен или указан неверно." }], fixSummary: [], fixesTotal: 0,
  notes: ["Не читаются и не переносятся (токены входа, сессии, ключи): session_tokens."],
  actionLabels: { create: "Создать нового пользователя", link: "Сопоставить с существующим", skip: "Пропустить", review: "Отложить на ручную проверку" },
});

describe("Database section: WordPress migration", () => {
  it("checks the export, lets the admin decide a match and writes only with consent", async () => {
    const check = vi.spyOn(databaseApi, "checkWordPress").mockResolvedValue(report());
    const run = vi.spyOn(databaseApi, "runWordPress").mockResolvedValue({
      ...report(), dryRun: false, created: 1, linked: 1, weakHashesLeft: 1,
      backup: { format: "volunteer-users", version: 1, note: "Значения сопоставленных аккаунтов до переноса.", users: [{ email: "anna@example.org" }] },
    });
    const protect = vi.spyOn(databaseApi, "protectWordPressHashes").mockResolvedValue({ protected: 1, remaining: 0 });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Миграция WordPress/ }));

    const file = new File(["ID,user_login\n"], "users.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Выгрузка пользователей WordPress"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /Проверить/ }));

    expect(await screen.findByText(/Отчёт проверки/)).toBeTruthy();
    expect(check).toHaveBeenCalledWith(file);
    expect(screen.getByText(/вход через «Забыли пароль\?»/)).toBeTruthy();
    expect(screen.getByText(/Администратор \(administrator\): 1 → Волонтёр · проверьте вручную/)).toBeTruthy();
    expect(screen.getByText(/session_tokens\./)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Действие для строки 3"), { target: { value: "link" } });
    const write = screen.getByRole("button", { name: /Перенести в базу/ }) as HTMLButtonElement;
    expect(write.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Строки с ошибками/));
    expect(write.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/давали согласие/));
    expect(write.disabled).toBe(false);
    fireEvent.click(write);

    expect(await screen.findByText(/Перенос выполнен: создано 1, сопоставлено 1/)).toBeTruthy();
    expect(run).toHaveBeenCalledWith(file, "tok", { 3: "link" }, true, true);
    expect(await screen.findByText(/Старые пароли дополнительно защищены \(1\)/)).toBeTruthy();
    expect(protect).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Скачать копию до переноса/ })).toBeTruthy();
  });

  it("shows why a file is not accepted", async () => {
    vi.spyOn(databaseApi, "checkWordPress").mockResolvedValue({ ...report(), fatal: "Это не выгрузка пользователей WordPress: нет столбцов user_email." });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Миграция WordPress/ }));
    fireEvent.change(screen.getByLabelText("Выгрузка пользователей WordPress"), { target: { files: [new File(["x"], "x.csv")] } });
    fireEvent.click(screen.getByRole("button", { name: /Проверить/ }));

    expect(await screen.findByText("Файл не принят")).toBeTruthy();
    expect(screen.getByText(/нет столбцов user_email/)).toBeTruthy();
  });
});
