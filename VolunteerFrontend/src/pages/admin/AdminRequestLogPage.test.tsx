import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpPaging, phpUser } from "../../test/phpBackend";
import { countByClass, statusTone } from "../../utils/requestLog";
import { AdminRequestLogPage } from "./AdminRequestLogPage";

/**
 * Журнал запросов. Сервер — модель PHP AdminSystemController::requests + DbalRequestLogStore::search:
 * точный status важнее statusClass; path — подстрока; from/to — даты (to включительно); slowerThanMs — duration ≥;
 * сортировка time|status|duration|path; statuses — счётчики по тем же фильтрам, но без фильтра по номеру.
 * Проверяется то, что видит администратор: строки таблицы и счётчики.
 */

type Row = { id: number; createdAt: string; method: string; path: string; status: number; durationMs: number; userId: string | null; ip: string };
let server: FakeServer;
let log: Row[];
let fault: RouteResult | null;

const row = (id: number, status: number, path: string, over: Partial<Row> = {}): Row => ({
  id, createdAt: `2026-06-01T12:${String(id).padStart(2, "0")}:00Z`, method: "GET", path, status, durationMs: 12, userId: null, ip: "127.0.0.1", ...over,
});

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  new PhpWorld(server).signIn(phpUser(100, { role: "Admin" }));
  fault = null;
  log = [
    row(1, 200, "/api/news/actual"),
    row(2, 404, "/api/events/missing"),
    row(3, 500, "/api/boom"),
    row(4, 201, "/api/events", { method: "POST", durationMs: 1500, createdAt: "2026-05-30T08:00:00Z" }),
    row(5, 404, "/api/news/old", { createdAt: "2026-05-20T08:00:00Z" }),
  ];
  server.routes.set("GET /api/admin/system/requests", ({ params }) => {
    if (fault) return fault;
    const num = (v: unknown) => (v === undefined || v === null || v === "" ? null : Number(v));
    const status = num(params.status), cls = status === null ? num(params.statusClass) : null;
    const from = typeof params.from === "string" && params.from ? `${params.from}T00:00:00Z` : null;
    const to = typeof params.to === "string" && params.to ? new Date(Date.parse(`${params.to}T00:00:00Z`) + 86_400_000).toISOString() : null;
    const slower = num(params.slowerThanMs);
    const common = log.filter(r =>
      (!params.method || r.method === String(params.method).toUpperCase())
      && (!params.path || r.path.includes(String(params.path).trim()))
      && (!from || r.createdAt >= from) && (!to || r.createdAt < to)
      && (slower === null || r.durationMs >= slower));
    const rows = common.filter(r => (status === null || r.status === status) && (cls === null || (r.status >= cls * 100 && r.status < cls * 100 + 100)));
    const key = ({ time: "createdAt", status: "status", duration: "durationMs", path: "path" } as const)[String(params.sort || "time") as "time"] ?? "createdAt";
    const desc = String(params.order ?? "").toLowerCase() !== "asc";
    rows.sort((a, b) => { const c = a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : a.id - b.id; return desc ? -c : c; });
    const [skip, take] = phpPaging(params.skip, params.take, 50);
    const statuses: Record<string, number> = {};
    for (const r of common) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
    return { status: 200, data: { items: rows.slice(skip, skip + Math.min(take, 200)), total: rows.length, statuses } };
  });
});

const paths = () => within(screen.getByRole("table")).queryAllByText(/^\/api\//).map(e => e.textContent);
const loaded = () => screen.findByText("/api/boom");

describe("request log helpers", () => {
  it("groups numbers into classes and picks a colour", () => {
    expect(countByClass({ "200": 7, "201": 2, "404": 3, "500": 1, "302": 4 })).toEqual({ 2: 9, 3: 4, 4: 3, 5: 1 });
    expect([statusTone(200), statusTone(302), statusTone(404), statusTone(500)]).toEqual(["success", "neutral", "warning", "error"]);
  });
});

describe("AdminRequestLogPage", () => {
  it("shows the newest rows first with their numbers and counts of every class", async () => {
    render(<AdminRequestLogPage />);
    await loaded();

    expect(paths()).toEqual(["/api/boom", "/api/events/missing", "/api/news/actual", "/api/events", "/api/news/old"]);
    const table = screen.getByRole("table");
    expect(within(table).getByText("500")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Успешные 2xx \(2\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Ошибки запроса 4xx \(2\)/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Ошибки сервера 5xx \(1\)/ })).toBeTruthy();
  });

  it("filters by class, then by an exact number from the list", async () => {
    render(<AdminRequestLogPage />);
    await loaded();

    fireEvent.click(screen.getByRole("button", { name: /Ошибки запроса 4xx/ }));
    await waitFor(() => expect(paths()).toEqual(["/api/events/missing", "/api/news/old"]));

    fireEvent.change(screen.getByLabelText("Точный номер ответа"), { target: { value: "500" } });
    await waitFor(() => expect(paths()).toEqual(["/api/boom"]));
    expect(screen.getByRole("option", { name: /404 — Не найдено \(2\)/ })).toBeTruthy();
  });

  it("filters by method, part of the address, dates, slow only, and sorts by status", async () => {
    render(<AdminRequestLogPage />);
    await loaded();

    fireEvent.change(screen.getByLabelText("Часть адреса"), { target: { value: "/api/events" } });
    await waitFor(() => expect(paths()).toEqual(["/api/events/missing", "/api/events"]));
    fireEvent.change(screen.getByLabelText("Метод"), { target: { value: "POST" } });
    await waitFor(() => expect(paths()).toEqual(["/api/events"]));
    fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "2026-05-30" } });
    fireEvent.change(screen.getByLabelText("По дату"), { target: { value: "2026-05-30" } });
    fireEvent.click(screen.getByLabelText(/Только медленные/));
    await waitFor(() => expect(paths()).toEqual(["/api/events"]));

    fireEvent.change(screen.getByLabelText("Метод"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Часть адреса"), { target: { value: "" } });
    fireEvent.click(screen.getByLabelText(/Только медленные/));
    fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("По дату"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Порядок"), { target: { value: "status-desc" } });
    await waitFor(() => expect(paths()[0]).toBe("/api/boom"));
    expect(paths().at(-1)).toBe("/api/news/actual");
  });

  it("explains an empty answer for filters and resets them", async () => {
    render(<AdminRequestLogPage />);
    await loaded();
    log = log.map(r => ({ ...r, durationMs: 5 }));

    fireEvent.click(screen.getByLabelText(/Только медленные/));

    expect(await screen.findByText("Под эти условия записей нет")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /Показать все|Сбросить/ })[0]);
    expect(await screen.findByText("/api/boom")).toBeTruthy();
    expect(paths()).toHaveLength(5);
  });

  it("an empty log (0 rows) is not shown as an error", async () => {
    log = [];
    render(<AdminRequestLogPage />);

    await waitFor(() => expect(screen.queryByText(/Загрузка|Не удалось/)).toBeNull());
    expect(screen.queryByText("Не удалось загрузить журнал запросов")).toBeNull();
    expect(screen.queryByRole("table") === null || paths().length === 0).toBe(true);
  });

  it("shows an error with a retry when the log cannot be loaded (500, 403, timeout)", async () => {
    for (const f of [php500, php403, "timeout" as const]) {
      cleanup();
      fault = f;
      render(<AdminRequestLogPage />);
      expect(await screen.findByText("Не удалось загрузить журнал запросов")).toBeTruthy();
      expect(screen.queryByText("Под эти условия записей нет")).toBeNull();
    }
  });
});
