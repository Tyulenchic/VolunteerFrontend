import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php500, phpError, phpPaging, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";
import type { BookletAccount, BookletDto, BookletImportReport, BookletRequestDto, DuplicateAccount } from "../../types/booklet";
import { AdminBookletsPage } from "./AdminBookletsPage";

/**
 * «Добровольческие книжки» в админке. Сервер — модель PHP AdminBookletController + BookletService:
 * id — UUID; номер «V-00414», «v 00414» или 414 → 414, иначе 400; занятый номер — 409 «Номер … уже занят: …»;
 * смена номера и склейка дублей — только системный администратор (403 администратору с разделами).
 * Роль приходит с сервера (GET /api/users/me); AuthContext и API-модули не подменяются.
 */

const uuid = (prefix: string, n: number) => `${prefix}${n.toString(16).padStart(6, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const R1 = uuid("1b", 1), B1 = uuid("2b", 1), B2 = uuid("2b", 2), U1 = uuid("0c", 1);
const ACCOUNT_ID = "7b3c2f0e-1d2a-4c5b-9e8f-0a1b2c3d4e5f";
const label = (n: number) => `V-00${n}`;

const request = (over: Partial<BookletRequestDto> = {}): BookletRequestDto => ({
  id: R1, status: "Pending", lastName: "Петрова", firstName: "Анна", middleName: "Ивановна", birthYear: 2004, phone: "+37377712345",
  comment: null, hasPhoto: false, photoUrl: null, createdAt: "2026-06-01T12:00:00Z", handledAt: null, adminNote: null, bookletLabel: null,
  userId: U1, accountEmail: "anna@example.org", bookletId: null, ...over,
});
const booklet = (over: Partial<BookletDto> = {}): BookletDto => ({
  id: B1, number: 414, label: "V-00414", lastName: "Петрова", firstName: "Анна", middleName: null, birthYear: 2004, issuedAt: "2026-11-20",
  hasPhoto: false, photoUrl: null, version: 1, createdAt: "2026-11-20T10:00:00Z", updatedAt: null, userId: U1, accountEmail: "anna@example.org", accountName: "Анна Петрова", ...over,
});
const bookletAccount = (over: Partial<BookletAccount> = {}): BookletAccount => ({
  id: ACCOUNT_ID, email: "anna@example.org", name: "Петрова Анна Ивановна", lastName: "Петрова", firstName: "Анна", middleName: "Ивановна",
  birthYear: 2004, phone: "+37377712345", role: "Volunteer", legacyWpId: 414, userLogin: "anna414", profileBookNumber: null,
  bookletLabel: null, suggestedLabel: "V-00414", ...over,
});

const admin = phpUser(100, { role: "Admin" });
let server: FakeServer;
let world: PhpWorld;
let db: {
  requests: BookletRequestDto[]; booklets: BookletDto[]; accounts: BookletAccount[]; duplicates: DuplicateAccount[][];
  imports: { dryRun: boolean; name: string }[]; merged: [string, string][]; pdfs: string[]; report: (dryRun: boolean) => BookletImportReport;
  orphans: (BookletDto & { candidates: { id: string; email: string; name: string }[] })[];
};
/** Пока задан — ответ сервера на передачу книжки и на выгрузку CSV ждёт release() (запрос «в пути»). */
let hold: { promise: Promise<void>; release: () => void } | null;
const holdServer = () => { let release = () => {}; const promise = new Promise<void>(r => { release = r; }); hold = { promise, release }; };
let fault: { route: string; result: RouteResult } | null;

const parseNumber = (raw: unknown): number | null | "bad" => {
  if (raw === null || raw === undefined || String(raw).trim() === "") return null;
  const t = String(raw).toUpperCase().replace(/\s+/g, "").replace(/^V-?00/, "");
  return /^\d{1,8}$/.test(t) && Number(t) >= 1 ? Number(t) : "bad";
};
const badNumber = phpError(400, "Номер указан неверно: нужен вид V-00 и число, например V-00414.", "ValidationFailed");
const taken = (n: number) => {
  const b = db.booklets.find(x => x.number === n);
  return b ? phpError(409, `Номер ${b.label} уже занят: ${b.lastName} ${b.firstName}, ${b.birthYear} г.р. Номера не используются повторно.`, "Conflict") : null;
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  admin.adminSections = null;
  fault = null;
  hold = null;
  db = {
    requests: [request()],
    booklets: [booklet(), booklet({ id: B2, number: 500, label: "V-00500", lastName: "Сидоров", firstName: "Борис", birthYear: 1999, userId: null, accountEmail: null, accountName: null })],
    accounts: [bookletAccount()], duplicates: [], imports: [], merged: [], pdfs: [], orphans: [],
    report: dryRun => ({ dryRun, lines: 0, created: 0, skipped: [], conflicts: [], fixes: [], errors: [], notes: [] }),
  };
  const A = "/api/admin/booklets";
  const isSystem = () => admin.adminSections === null;
  const guard = (route: string, authorization?: string, system = false): RouteResult | null => {
    if (fault && fault.route === route) return fault.result;
    if (authorization !== `Bearer ${server.validAccess}`) return phpError(401, "Требуется вход в систему.", "Unauthorized");
    if (system ? !isSystem() : !(isSystem() || admin.adminSections!.includes("booklets"))) return phpError(403, "Доступ запрещён.", "UnauthorizedAccess");
    return null;
  };
  const r = (method: string, path: string, h: (req: { params: Record<string, unknown>; path: Record<string, string>; body?: unknown }) => RouteResult | Promise<RouteResult>, system = false) =>
    server.routes.set(`${method} ${A}${path}`, req => guard(`${method} ${path}`, req.authorization, system) ?? h(req));

  r("GET", "/requests", ({ params }) => {
    const [skip, take] = phpPaging(params.skip, params.take, 20);
    const rows = db.requests.filter(x => !params.status || x.status === params.status);
    return { status: 200, data: { items: rows.slice(skip, skip + take), total: rows.length, pending: db.requests.filter(x => x.status === "Pending").length } };
  });
  r("GET", "/requests/:id", ({ path }) => {
    const req = db.requests.find(x => x.id === path.id);
    if (!req) return phpError(404, "Заявка не найдена.", "NotFound");
    const free = Math.max(0, ...db.booklets.map(b => b.number)) + 1;
    return { status: 200, data: { ...req, account: db.accounts.find(a => a.email === req.accountEmail) ?? null,
      sameBooklets: db.booklets.filter(b => b.lastName === req.lastName && b.firstName === req.firstName && b.birthYear === req.birthYear),
      sameAccounts: [], suggestedNumber: free, suggestedLabel: label(free) } };
  });
  r("POST", "/requests/:id/issue", ({ path, body }) => {
    const { number, issuedAt } = (body ?? {}) as { number?: string | null; issuedAt?: string | null };
    const n = parseNumber(number);
    if (n === "bad") return badNumber;
    const req = db.requests.find(x => x.id === path.id);
    if (!req) return phpError(404, "Заявка не найдена.", "NotFound");
    if (req.status !== "Pending") return phpError(409, "Заявка уже рассмотрена.", "Conflict");
    const chosen = n ?? Math.max(0, ...db.booklets.map(b => b.number)) + 1;
    const clash = taken(chosen);
    if (clash) return clash;
    const created = booklet({ id: uuid("2b", db.booklets.length + 1), number: chosen, label: label(chosen), lastName: req.lastName, firstName: req.firstName,
      middleName: req.middleName, birthYear: req.birthYear, issuedAt: issuedAt ?? "2026-12-17" });
    db.booklets.push(created);
    req.status = "Issued"; req.bookletLabel = created.label; req.bookletId = created.id;
    return { status: 201, data: created };
  });
  r("POST", "/requests/:id/reject", ({ path, body }) => {
    const req = db.requests.find(x => x.id === path.id);
    if (!req) return phpError(404, "Заявка не найдена.", "NotFound");
    req.status = "Rejected"; req.adminNote = ((body ?? {}) as { note?: string | null }).note ?? null;
    return { status: 204 };
  });
  r("GET", "", ({ params }) => {
    const [skip, take] = phpPaging(params.skip, params.take, 20);
    const q = typeof params.q === "string" ? params.q.toLowerCase() : "";
    const n = parseNumber(q);
    const rows = db.booklets.filter(b => !q || (typeof n === "number" && b.number === n) || `${b.lastName} ${b.firstName} ${b.middleName ?? ""}`.toLowerCase().includes(q));
    return { status: 200, data: { items: rows.slice(skip, skip + take), total: rows.length } };
  });
  r("GET", "/:id/pdf", ({ path }) => { db.pdfs.push(path.id); return { status: 200, data: "%PDF-1.7" }; });
  r("PUT", "/:id/number", ({ path, body }) => {
    const n = parseNumber(((body ?? {}) as { number?: string }).number);
    if (n === null) return phpError(400, "Укажите номер: V-00 и число, например V-00414.", "ValidationFailed");
    if (n === "bad") return badNumber;
    const b = db.booklets.find(x => x.id === path.id);
    if (!b) return phpError(404, "Книжка не найдена.", "NotFound");
    if (b.number !== n) { const clash = taken(n); if (clash) return clash; }
    b.number = n; b.label = label(n); b.version++;
    return { status: 200, data: b };
  }, true);
  r("GET", "/accounts", ({ params }) => {
    const q = String(params.q ?? "").toLowerCase();
    return { status: 200, data: { items: q ? db.accounts.filter(a => `${a.email} ${a.name} ${a.userLogin}`.toLowerCase().includes(q)) : [] } };
  });
  r("POST", "", ({ body }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    if (!b.lastName || !b.firstName || !b.birthYear) return { status: 400, data: { message: "Validation failed", errors: { LastName: ["Поле обязательно для заполнения."] } } };
    const n = parseNumber(b.number);
    if (n === "bad") return badNumber;
    const chosen = n ?? Math.max(0, ...db.booklets.map(x => x.number)) + 1;
    const clash = taken(chosen);
    if (clash) return clash;
    const account = db.accounts.find(a => a.id === b.userId);
    const created = booklet({ id: uuid("2b", db.booklets.length + 1), number: chosen, label: label(chosen), lastName: String(b.lastName), firstName: String(b.firstName),
      middleName: (b.middleName as string) ?? null, birthYear: Number(b.birthYear), userId: (b.userId as string) ?? null, accountEmail: account?.email ?? null });
    db.booklets.push(created);
    return { status: 201, data: created };
  });
  r("GET", "/duplicates", () => ({ status: 200, data: { orphans: db.orphans, accounts: db.duplicates } }));
  // BookletService::reassign: книжка переходит к аккаунту (повтор с тем же аккаунтом проходит ещё раз и пишет ещё один аудит).
  r("PUT", "/:id/account", async ({ path, body }) => {
    if (hold) await hold.promise;
    const b = db.booklets.find(x => x.id === path.id);
    if (!b) return phpError(404, "Книжка не найдена.", "NotFound");
    const account = db.accounts.find(a => a.id === (body as { userId?: string } | undefined)?.userId);
    Object.assign(b, { userId: account?.id ?? null, accountEmail: account?.email ?? null });
    db.orphans = db.orphans.filter(o => o.id !== b.id);
    return { status: 200, data: b };
  });
  r("GET", "/export", async () => {
    if (hold) await hold.promise;
    return { status: 200, data: new Blob(["number;lastName\n414;Петрова\n"], { type: "text/csv" }) };
  });
  r("POST", "/duplicates/merge", ({ body }) => {
    const { primaryId, duplicateId } = (body ?? {}) as { primaryId?: string; duplicateId?: string };
    if (!primaryId || !duplicateId) return phpError(400, "Укажите основной аккаунт и дубль.", "ValidationFailed");
    db.merged.push([primaryId, duplicateId]);
    const primary = db.duplicates.flat().find(a => a.id === primaryId)!;
    db.duplicates = db.duplicates.map(g => g.filter(a => a.id !== duplicateId)).filter(g => g.length > 1);
    return { status: 200, data: { primaryId, primaryEmail: primary.email, booklet: null, bookletRequest: false, participations: 2, memberships: 0, organizationApplications: 0, feedback: 1 } };
  }, true);
  // PHP: {id} — только UUID; поэтому /accounts и /duplicates сюда не попадают (маршрут объявлен последним).
  r("GET", "/:id", ({ path }) => {
    const b = db.booklets.find(x => x.id === path.id);
    return b ? { status: 200, data: { ...b, sameBooklets: [], freeAccounts: [] } } : phpError(404, "Книжка не найдена.", "NotFound");
  });
  r("POST", "/import", ({ body }) => {
    const form = body as FormData;
    const file = form.get("file") as File | null;
    if (!file || file.size === 0) return phpError(400, "Файл не передан.", "ValidationFailed");
    if (file.size > 2_000_000) return phpError(400, "Файл больше 2 МБ: разбейте его на части.", "ValidationFailed");
    const dryRun = String(form.get("dryRun") ?? "true") !== "false";
    db.imports.push({ dryRun, name: file.name });
    return { status: 200, data: db.report(dryRun) };
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const renderPage = async (sections: string[] | null = null) => {
  admin.adminSections = sections;
  world.signIn(admin);
  renderRoutes([{ path: "/admin/booklets", element: <ConfirmProvider><AdminBookletsPage /></ConfirmProvider> }], ["/admin/booklets"]);
  await waitFor(() => expect(server.requestLog.some(x => x.includes("/api/users/me"))).toBe(true));
};
const req = () => db.requests[0];

describe("AdminBookletsPage", () => {
  it("lists the requests that wait for a decision and counts them on the tab", async () => {
    db.requests.push(request({ id: uuid("1b", 2), status: "Issued", lastName: "Иванов", firstName: "Пётр", middleName: null }));
    await renderPage();

    expect(await screen.findByText("Петрова Анна Ивановна")).toBeTruthy();
    expect(screen.queryByText(/Иванов Пётр/)).toBeNull();
    expect(screen.getByRole("button", { name: "Рассмотреть" })).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole("button", { name: /Заявки/ })).getByText("1")).toBeTruthy());
  });

  it("issues the booklet from the request, with the number typed by the administrator", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));

    const number = await screen.findByLabelText(/Номер книжки/);
    expect((number as HTMLInputElement).placeholder).toBe("V-00501");
    fireEvent.change(number, { target: { value: "v 00415" } });
    fireEvent.change(screen.getByLabelText(/Дата выдачи/), { target: { value: "2026-11-20" } });
    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));

    await waitFor(() => expect(req().status).toBe("Issued"));
    expect(db.booklets.at(-1)).toMatchObject({ number: 415, label: "V-00415", issuedAt: "2026-11-20", lastName: "Петрова" });
  });

  it("without a typed number the server chooses one", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));
    await screen.findByLabelText(/Номер книжки/);

    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));

    await waitFor(() => expect(req().status).toBe("Issued"));
    expect(req().bookletLabel).toBe("V-00501");
  });

  it("warns about the same person's booklet and shows a refusal of the server for a taken number", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));

    expect((await screen.findAllByRole("alert"))[0].textContent).toContain("уже есть книжка: V-00414");
    fireEvent.change(await screen.findByLabelText(/Номер книжки/), { target: { value: "V-00500" } });
    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));

    expect(await screen.findByText(/Номер V-00500 уже занят/)).toBeTruthy();
    expect(req().status).toBe("Pending");
    expect(db.booklets).toHaveLength(2);
  });

  it("double click on issue gives one booklet", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));
    await screen.findByLabelText(/Номер книжки/);
    const issue = screen.getByRole("button", { name: "Выдать книжку" });
    fireEvent.click(issue);
    fireEvent.click(issue);

    await waitFor(() => expect(req().status).toBe("Issued"));
    await new Promise(r => setTimeout(r, 50));
    expect(db.booklets).toHaveLength(3);
  });

  it("rejects a request with a reason that the volunteer will see", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));

    fireEvent.click(await screen.findByRole("button", { name: "Отклонить…" }));
    fireEvent.change(screen.getByLabelText(/Причина/), { target: { value: "Неверный год" } });
    fireEvent.click(screen.getByRole("button", { name: "Отклонить заявку" }));

    await waitFor(() => expect(req().status).toBe("Rejected"));
    expect(req().adminNote).toBe("Неверный год");
  });

  it("searches booklets by name and by number", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    expect(await screen.findByText("V-00414")).toBeTruthy();
    expect(screen.getByText("V-00500")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Поиск по номеру или ФИО"), { target: { value: "  петр " } });
    await waitFor(() => expect(screen.queryByText("V-00500")).toBeNull());
    expect(screen.getByText("V-00414")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Поиск по номеру или ФИО"), { target: { value: "500" } });
    await waitFor(() => expect(screen.queryByText("V-00414")).toBeNull());
    expect(screen.getByText("V-00500")).toBeTruthy();
  });

  it("opens a booklet: print, and the number is editable for a system administrator only", async () => {
    const tab = { location: { href: "" }, close: vi.fn() };
    vi.stubGlobal("open", vi.fn(() => tab));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:pdf"), revokeObjectURL: vi.fn() }));
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Открыть" }))[0]);

    expect(await screen.findByRole("button", { name: "Изменить номер" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Печать/ }));
    await waitFor(() => expect(tab.location.href).toBe("blob:pdf"));
    expect(db.pdfs).toEqual([B1]);

    cleanup();
    await renderPage(["booklets"]);
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Открыть" }))[0]);
    expect(await screen.findByText(/Менять номер может только системный администратор/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Изменить номер" })).toBeNull();
  });

  it("changes the number and shows the refusal for a taken one", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Открыть" }))[0]);

    fireEvent.change(await screen.findByLabelText(/V-00 и число/), { target: { value: "V-00500" } });
    fireEvent.click(screen.getByRole("button", { name: "Изменить номер" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Номер V-00500 уже занят");
    expect(db.booklets[0].number).toBe(414);

    fireEvent.change(screen.getByLabelText(/V-00 и число/), { target: { value: "V-00777" } });
    fireEvent.click(screen.getByRole("button", { name: "Изменить номер" }));
    await waitFor(() => expect(db.booklets[0].label).toBe("V-00777"));
  });

  it("server failure (500) on the list of requests is shown as an error, not as «no requests»", async () => {
    fault = { route: "GET /requests", result: php500 };
    await renderPage();

    expect(await screen.findByText(/Не удалось|Сервер временно недоступен/)).toBeTruthy();
    expect(screen.queryByText(/Заявок нет|Нет заявок/)).toBeNull();
  });
});

describe("CSV import window", () => {
  const report = (over: Partial<BookletImportReport> = {}): BookletImportReport => ({
    dryRun: true, lines: 4, created: 2, skipped: [{ line: 5, reason: "Книжка V-00300 этого человека уже есть, строка пропущена." }],
    conflicts: [{ line: 4, reason: "Номер V-00300 уже занят другим человеком." }], fixes: [{ line: 2, field: "Номер", from: "v 00414", to: "V-00414" }],
    errors: [{ line: 6, reason: "Не указан номер книжки." }], notes: [], ...over,
  });

  it("checks the file first, shows what was fixed and what clashes, and loads only after the check", async () => {
    db.report = dryRun => report({ dryRun });
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Загрузить CSV/ }));

    const load = await screen.findByRole("button", { name: "Загрузить" });
    expect((load as HTMLButtonElement).disabled).toBe(true);
    const file = new File(["Номер;Фамилия\n"], "booklets.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Файл CSV"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить" }));

    expect(await screen.findByText(/ничего не записано/)).toBeTruthy();
    expect(screen.getByText(/«v 00414» → «V-00414»/)).toBeTruthy();
    expect(screen.getByText(/Номер V-00300 уже занят другим человеком/)).toBeTruthy();
    expect(db.imports).toEqual([{ dryRun: true, name: "booklets.csv" }]);

    fireEvent.click(screen.getByRole("button", { name: "Загрузить" }));
    expect(await screen.findByText(/Загрузка выполнена/)).toBeTruthy();
    expect(db.imports).toEqual([{ dryRun: true, name: "booklets.csv" }, { dryRun: false, name: "booklets.csv" }]);
  });

  it("does not take a file over two megabytes", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Загрузить CSV/ }));
    const big = new File(["x"], "big.csv", { type: "text/csv" });
    Object.defineProperty(big, "size", { value: 3_000_000 });

    fireEvent.change(await screen.findByLabelText("Файл CSV"), { target: { files: [big] } });

    expect((await screen.findByRole("alert")).textContent).toContain("2 МБ");
    expect((screen.getByRole("button", { name: "Проверить" }) as HTMLButtonElement).disabled).toBe(true);
    expect(db.imports).toEqual([]);
  });

  const account = (over: Partial<DuplicateAccount>): DuplicateAccount => ({
    id: uuid("0c", 50), email: "anna@example.org", name: "Петрова Анна", bookletLabel: null, role: "Volunteer", phone: "",
    reasons: ["name"], createdAt: "2026-01-10T10:00:00Z", lastLoginAt: null, ...over,
  });
  const openDuplicates = async (sections: string[] | null = null) => {
    await renderPage(sections);
    fireEvent.click(await screen.findByRole("button", { name: /Дубли/ }));
  };
  const OLD = uuid("0c", 51), MAIN = uuid("0c", 52);

  it("merges a duplicate into the main account after a confirmation; the account with the booklet is the main one by default", async () => {
    db.duplicates = [[
      account({ id: OLD, email: "old@example.org" }),
      account({ id: MAIN, email: "main@example.org", bookletLabel: "V-00414", reasons: ["name", "phone"], phone: "+37377712345" }),
    ]];
    await openDuplicates();

    expect(await screen.findByText("main@example.org")).toBeTruthy();
    expect(screen.getByText(/совпало: ФИО и год, телефон/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Склеить с основным/ }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Всё с аккаунта old@example.org перейдёт на основной main@example.org");
    fireEvent.click(within(dialog).getByRole("button", { name: "Склеить" }));

    expect(await screen.findByText(/Перенесено: заявок на мероприятия: 2, обращений: 1/)).toBeTruthy();
    expect(db.merged).toEqual([[MAIN, OLD]]);
  });

  it("the main account can be changed, and an administrator of content sees the groups without the merge button", async () => {
    const X = uuid("0c", 60), Y = uuid("0c", 61);
    db.duplicates = [[account({ id: X }), account({ id: Y, email: "y@example.org" })]];
    await openDuplicates();
    fireEvent.click((await screen.findAllByRole("radio"))[1]);
    fireEvent.click(screen.getByRole("button", { name: /Склеить с основным/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Склеить" }));
    await waitFor(() => expect(db.merged).toEqual([[Y, X]]));

    cleanup();
    db.duplicates = [[account({ id: X }), account({ id: Y, email: "y@example.org" })]];
    await openDuplicates(["booklets"]);
    expect(await screen.findByText("y@example.org")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Склеить с основным/ })).toBeNull();
    expect(screen.getByText(/Склеивать может только системный администратор/)).toBeTruthy();
  });

  it("shows the account the number goes to: its id, data from the profile and the old id", async () => {
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));

    const card = await screen.findByRole("region", { name: "Аккаунт, которому присваивается номер" });
    expect(within(card).getByText("ID пользователя")).toBeTruthy();
    expect(within(card).getByText(ACCOUNT_ID)).toBeTruthy();
    expect(within(card).getByText("414")).toBeTruthy();
    expect(within(card).getByText("+37377712345")).toBeTruthy();
    expect(screen.getByText(/по id 414 со старого сайта/)).toBeTruthy();
  });

  it("gives a booklet without a request to an account found by search, with the names taken from the profile", async () => {
    db.booklets = db.booklets.filter(b => b.number !== 414);
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Выдать без заявки/ }));

    fireEvent.change(screen.getByLabelText(/Аккаунт/), { target: { value: "anna" } });
    fireEvent.click(await screen.findByRole("button", { name: /Петрова Анна/ }));

    expect(screen.getByText(ACCOUNT_ID)).toBeTruthy();
    expect((screen.getByLabelText(/Фамилия/) as HTMLInputElement).value).toBe("Петрова");
    expect((screen.getByLabelText(/Год рождения/) as HTMLInputElement).value).toBe("2004");
    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));

    await waitFor(() => expect(db.booklets.find(b => b.userId === ACCOUNT_ID)).toMatchObject({ number: 414, label: "V-00414", lastName: "Петрова", birthYear: 2004 }));
  });
});

describe("FE-11: двойной клик по действиям без busy", () => {
  it("«Передать» дважды подряд, пока сервер отвечает: одна передача, кнопка заблокирована", async () => {
    db.orphans = [{ ...db.booklets[1], candidates: [{ id: ACCOUNT_ID, email: "petrova@example.org", name: "Петрова Анна" }] }];
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Дубли/ }));
    const give = await screen.findByRole("button", { name: /Передать petrova@example.org/ });
    holdServer();

    fireEvent.click(give);
    fireEvent.click(give);
    await waitFor(() => expect(server.requestLog.filter(x => x.startsWith("PUT ")).length).toBeGreaterThan(0));

    expect(server.requestLog.filter(x => x === `PUT /api/admin/booklets/${B2}/account`), "запросов на передачу").toHaveLength(1);
    expect((give as HTMLButtonElement).disabled, "кнопка заблокирована, пока идёт запрос").toBe(true);
    hold!.release();
  });

  it("«Выгрузить CSV» дважды подряд: один файл, кнопка заблокирована", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:csv"), revokeObjectURL: vi.fn() }));
    await renderPage();
    const exportButton = await screen.findByRole("button", { name: /Выгрузить CSV/ });
    holdServer();

    fireEvent.click(exportButton);
    fireEvent.click(exportButton);
    await waitFor(() => expect(server.requestLog).toContain("GET /api/admin/booklets/export"));

    expect(server.requestLog.filter(x => x === "GET /api/admin/booklets/export"), "запросов на выгрузку").toHaveLength(1);
    expect((exportButton as HTMLButtonElement).disabled, "кнопка заблокирована, пока идёт выгрузка").toBe(true);
    hold!.release();
  });

  it("контроль: одиночный клик по «Передать» передаёт книжку и убирает её из списка", async () => {
    db.orphans = [{ ...db.booklets[1], candidates: [{ id: ACCOUNT_ID, email: "petrova@example.org", name: "Петрова Анна" }] }];
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Дубли/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Передать petrova@example.org/ }));

    expect(await screen.findByText("Книжка передана аккаунту")).toBeTruthy();
    expect(db.booklets[1].userId).toBe(ACCOUNT_ID);
  });
});
