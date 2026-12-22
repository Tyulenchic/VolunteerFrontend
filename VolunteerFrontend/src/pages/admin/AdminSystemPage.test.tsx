import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { systemApi, type SystemStatusDto } from "../../api/system";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { NotificationProvider } from "../../context/NotificationContext";
import { AdminSystemPage } from "./AdminSystemPage";

const status: SystemStatusDto = {
  checkedAt: "2026-06-01T12:00:00Z", advice: [],
  tasks: { state: "ok", lastRunAt: "2026-06-01T11:59:00Z", minutesSinceLastRun: 1 },
  mail: { byStatus: {}, waiting: 0, failed: 0, oldestWaitingMinutes: null, recentFailures: [] },
  php: { version: "8.4", sapi: "fpm", opcache: true, memoryLimitMb: 256, uploadMaxFilesizeMb: 52, postMaxSizeMb: 53, maxExecutionTime: 60 },
  database: { version: "8.4.0", sizeMb: 12, maxAllowedPacketMb: 64, largestTables: [] },
  disk: { freeMb: 9000 }, load: { publicCacheSeconds: 30, floodLimitPerMinute: 0 },
  log: { errorsToday: 25, slowRequestsToday: 1, recentErrors: [] },
  site: { users: 7, volunteers: 4, organizers: 2, admins: 1, newUsersThisWeek: 3, blockedUsers: 0, organizations: 2, publishedEvents: 1, draftEvents: 1, completedEvents: 1, pendingApplications: 1, newHelpRequests: 2, helpRequestsInWork: 1, tasksToReview: 1, confirmedHours: 8.5 },
  developer: { environment: "prod", debug: false, symfony: "7.4", serverTime: "01.06.2026 12:00:00 UTC", missingExtensions: [], missingSchema: ["help_requests.contact_email"], requests24h: { total: 100, serverErrors: 2, clientErrors: 5, averageMs: 40, maxMs: 900 }, logFiles: [], emergencyUrl: "https://example.test/repair.php" },
};

const entry = (i: number) => ({ at: "2026-06-01T10:00:00Z", level: "ERROR", message: `Ошибка ${i}`, traceId: null });
const page = (from: number, count: number, total: number) => ({ items: Array.from({ length: count }, (_, i) => entry(from + i)), total });

const renderPage = () => render(<NotificationProvider><ConfirmProvider><AdminSystemPage /></ConfirmProvider></NotificationProvider>);

beforeEach(() => {
  cleanup();
  vi.spyOn(systemApi, "getStatus").mockResolvedValue(status);
  vi.spyOn(systemApi, "getLog").mockImplementation(async (kind, skip) => (kind === "slow" ? page(100, 1, 1) : page(skip, skip === 0 ? 20 : 5, 25)));
});
afterEach(() => { vi.restoreAllMocks(); });

describe("AdminSystemPage", () => {
  it("shows what is on the site and a part for the developer", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Для разработчика: логи API и ошибки" })).toBeTruthy();
    expect(screen.getByText("волонтёров 4, организаторов 2, админов 1")).toBeTruthy();
    expect(screen.getByText("не хватает: help_requests.contact_email")).toBeTruthy();
    expect(screen.getByRole("link", { name: "https://example.test/repair.php" })).toBeTruthy();
  });

  it("loads the next portion of the log when it is scrolled to the end", async () => {
    renderPage();
    const log = await screen.findByRole("log", { name: "Записи журнала" });
    expect(await within(log).findByText("Ошибка 19")).toBeTruthy();
    Object.defineProperties(log, { scrollHeight: { value: 1000, configurable: true }, clientHeight: { value: 400, configurable: true } });

    fireEvent.scroll(log, { target: { scrollTop: 100 } });
    expect(systemApi.getLog).toHaveBeenCalledTimes(1);
    fireEvent.scroll(log, { target: { scrollTop: 590 } });
    fireEvent.scroll(log, { target: { scrollTop: 600 } });

    expect(await within(log).findByText("Ошибка 24")).toBeTruthy();
    expect(systemApi.getLog).toHaveBeenCalledTimes(2);
    expect(systemApi.getLog).toHaveBeenLastCalledWith("errors", 20, 20);
    expect(screen.getByText("Показано 25 из 25")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Медленные запросы/ }));
    expect(await within(log).findByText("Ошибка 100")).toBeTruthy();
    expect(within(log).queryByText("Ошибка 24")).toBeNull();
  });

  it("repairs the site only after a confirmation and reports every step", async () => {
    const repair = vi.spyOn(systemApi, "repair").mockResolvedValue([
      { key: "database", title: "Связь с базой данных", ok: true, message: "База отвечает." },
      { key: "migrations", title: "Структура базы данных", ok: false, message: "База отстаёт." },
    ]);
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Починить сайт/ }));
    const dialog = await screen.findByRole("dialog");
    expect(repair).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Починить" }));

    const result = await screen.findByRole("list", { name: "Результат починки" });
    expect(result.textContent).toContain("База отвечает.");
    expect(result.textContent).toContain("Структура базы данных — не получилось.");
    await waitFor(() => expect(systemApi.getStatus).toHaveBeenCalledTimes(2));
  });

  it("tells what to do when even the status cannot be read", async () => {
    vi.spyOn(systemApi, "getStatus").mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderPage();
    expect(await screen.findByText("Если сайт не открывается совсем")).toBeTruthy();
    expect(screen.getByText("/repair.php")).toBeTruthy();
  });
});
