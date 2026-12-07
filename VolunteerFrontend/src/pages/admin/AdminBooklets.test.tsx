import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { bookletAdminApi } from "../../api/booklet";
import { NotificationProvider } from "../../context/NotificationContext";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import type { BookletAccount, BookletDto, BookletImportReport, BookletRequestDto, DuplicateAccount } from "../../types/booklet";
import { todayIso } from "../../utils/todayIso";
import { AdminBookletsPage } from "./AdminBookletsPage";

// Картинки сканов не должны уходить настоящим запросом на запущенный рядом сервер (он отвечал 404 на выдуманный «s1»).
vi.mock("../../components/SecureImage", async importOriginal => ({
  ...await importOriginal<typeof import("../../components/SecureImage")>(),
  useAuthBlobUrl: (url: string | null) => (url ? `blob:${url}` : null),
}));

const auth = vi.hoisted(() => ({ system: true }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ isSystemAdmin: auth.system, canUse: () => true, user: { firstName: "Анна", lastName: "Админова", email: "admin@example.org" } }),
}));

const request = (over: Partial<BookletRequestDto> = {}): BookletRequestDto => ({
  id: "r1", status: "Pending", lastName: "Петрова", firstName: "Анна", middleName: "Ивановна", birthYear: 2004, phone: "+37377712345",
  comment: null, hasPhoto: false, photoUrl: null, createdAt: "2026-06-01T12:00:00Z", handledAt: null, adminNote: null, bookletLabel: null,
  userId: "u1", accountEmail: "anna@example.org", bookletId: null, ...over,
});
const booklet = (over: Partial<BookletDto> = {}): BookletDto => ({
  id: "b1", number: 414, label: "V-00414", lastName: "Петрова", firstName: "Анна", middleName: null, birthYear: 2004, issuedAt: "2026-11-20",
  hasPhoto: false, photoUrl: null, version: 1, createdAt: "2026-11-20T10:00:00Z", updatedAt: null, userId: "u1", accountEmail: "anna@example.org", accountName: "Анна Петрова", ...over,
});

const ACCOUNT_ID = "7b3c2f0e-1d2a-4c5b-9e8f-0a1b2c3d4e5f";
const bookletAccount = (over: Partial<BookletAccount> = {}): BookletAccount => ({
  id: ACCOUNT_ID, email: "anna@example.org", name: "Петрова Анна Ивановна", lastName: "Петрова", firstName: "Анна", middleName: "Ивановна",
  birthYear: 2004, phone: "+37377712345", role: "Volunteer", userNumber: 414, legacyWpId: 414, userLogin: "anna414", profileBookNumber: null,
  bookletLabel: null, suggestedLabel: "V-00414", suggestedFree: true, ...over,
});

beforeEach(() => {
  cleanup();
  auth.system = true;
  vi.spyOn(bookletAdminApi, "requests").mockResolvedValue({ items: [request()], total: 1, pending: 1 });
  vi.spyOn(bookletAdminApi, "search").mockResolvedValue({ items: [booklet()], total: 1 });
  vi.spyOn(bookletAdminApi, "checkNumber").mockImplementation(async (value: string) => ({ valid: true, number: Number(value.replace(/D/g, "")), label: value, free: true, holder: null, nextFreeLabel: "V-00415" }));
});
afterEach(() => { vi.restoreAllMocks(); });

const renderPage = () => render(<MemoryRouter><NotificationProvider><AdminBookletsPage /></NotificationProvider></MemoryRouter>);

describe("AdminBookletsPage", () => {
  it("lists the requests that wait for a decision and counts them on the tab", async () => {
    renderPage();

    expect(await screen.findByText("Петрова Анна Ивановна")).toBeTruthy();
    expect(bookletAdminApi.requests).toHaveBeenCalledWith("Pending", 0, 20);
    expect(screen.getByRole("button", { name: "Рассмотреть" })).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole("button", { name: /Заявки/ })).getByText("1")).toBeTruthy());
  });

  it("issues the booklet from the request, with the number typed by the administrator", async () => {
    vi.spyOn(bookletAdminApi, "request").mockResolvedValue({ ...request(), sameBooklets: [], sameAccounts: [], suggestedNumber: 415, suggestedLabel: "V-00415" });
    const issue = vi.spyOn(bookletAdminApi, "issue").mockResolvedValue(booklet());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));

    const number = await screen.findByLabelText(/Номер книжки/);
    expect((number as HTMLInputElement).value).toBe("415"); // подставлен сразу значением, не серым примером
    fireEvent.change(number, { target: { value: "V-00414" } });
    fireEvent.change(screen.getByLabelText(/Дата выдачи/), { target: { value: "2026-11-20" } });
    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));

    await waitFor(() => expect(issue).toHaveBeenCalledWith("r1", "V-00414", "2026-11-20"));
  });

  it("the number of the account is put into the field and goes with the issue", async () => {
    vi.spyOn(bookletAdminApi, "request").mockResolvedValue({ ...request(), sameBooklets: [], sameAccounts: [], suggestedNumber: 415, suggestedLabel: "V-00415" });
    const issue = vi.spyOn(bookletAdminApi, "issue").mockResolvedValue(booklet());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));
    await screen.findByLabelText(/Номер книжки/);

    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));

    await waitFor(() => expect(issue).toHaveBeenCalledWith("r1", "V-00415", todayIso()));
  });

  it("puts today's date into the date of issue of a booklet that has none, and offers to save it", async () => {
    vi.spyOn(bookletAdminApi, "get").mockResolvedValue({ ...booklet({ issuedAt: null }), sameBooklets: [], freeAccounts: [] });
    const update = vi.spyOn(bookletAdminApi, "update").mockResolvedValue(booklet());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Открыть" }));

    const date = (await screen.findByLabelText(/Дата выдачи/)) as HTMLInputElement;
    expect(date.value).toBe(todayIso());
    expect(screen.getByText(/Дата выдачи подставлена сегодняшняя/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Сохранить данные" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith("b1", expect.objectContaining({ issuedAt: todayIso() })));
  });

  it("warns about the same person's booklet and shows a refusal of the server", async () => {
    vi.spyOn(bookletAdminApi, "request").mockResolvedValue({ ...request(), sameBooklets: [booklet()], sameAccounts: [], suggestedNumber: 415, suggestedLabel: "V-00415" });
    vi.spyOn(bookletAdminApi, "issue").mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { error: "Номер V-00414 уже занят." } } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));

    expect((await screen.findAllByRole("alert"))[0].textContent).toContain("уже есть книжка: V-00414");
    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));
    await waitFor(() => expect(screen.getAllByRole("alert").length).toBeGreaterThan(1));
  });

  it("rejects a request with a reason that the volunteer will see", async () => {
    vi.spyOn(bookletAdminApi, "request").mockResolvedValue({ ...request(), sameBooklets: [], sameAccounts: [], suggestedNumber: 1, suggestedLabel: "V-001" });
    const reject = vi.spyOn(bookletAdminApi, "reject").mockResolvedValue();
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));

    fireEvent.click(await screen.findByRole("button", { name: "Отклонить…" }));
    fireEvent.change(screen.getByLabelText(/Причина/), { target: { value: "Неверный год" } });
    fireEvent.click(screen.getByRole("button", { name: "Отклонить заявку" }));

    await waitFor(() => expect(reject).toHaveBeenCalledWith("r1", "Неверный год"));
  });

  it("searches booklets by number or name (the api layer trims the text)", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    expect(await screen.findByText("V-00414")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Поиск по номеру или ФИО"), { target: { value: "  петр " } });

    await waitFor(() => expect(bookletAdminApi.search).toHaveBeenLastCalledWith("  петр ", null, 0, 20));
  });

  it("opens a booklet without print and PDF, and the number is editable for a system administrator only", async () => {
    const details = { ...booklet(), sameBooklets: [], freeAccounts: [] };
    vi.spyOn(bookletAdminApi, "get").mockResolvedValue(details);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Открыть" }));

    expect(await screen.findByRole("button", { name: "Изменить номер" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Печать|PDF/ })).toBeNull();

    cleanup();
    auth.system = false;
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Открыть" }));
    expect(await screen.findByText(/Менять номер может только системный администратор/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Изменить номер" })).toBeNull();
  });

  it("changes the number and shows the refusal for a taken one", async () => {
    vi.spyOn(bookletAdminApi, "get").mockResolvedValue({ ...booklet(), sameBooklets: [], freeAccounts: [] });
    const change = vi.spyOn(bookletAdminApi, "changeNumber").mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { error: "Номер V-00500 уже занят: Сидоров Борис." } } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Открыть" }));

    fireEvent.change(await screen.findByLabelText(/Номер книжки/), { target: { value: "V-00500" } });
    fireEvent.click(screen.getByRole("button", { name: "Изменить номер" }));

    await waitFor(() => expect(change).toHaveBeenCalledWith("b1", "V-00500"));
    expect((await screen.findByRole("alert")).textContent).toContain("Номер V-00500 уже занят");
  });
});

describe("CSV import window", () => {
  const report = (over: Partial<BookletImportReport> = {}): BookletImportReport => ({
    dryRun: true, lines: 4, created: 2, skipped: [{ line: 5, reason: "Книжка V-00300 этого человека уже есть, строка пропущена." }],
    conflicts: [{ line: 4, reason: "Номер V-00300 уже занят другим человеком." }], fixes: [{ line: 2, field: "Номер", from: "v 00414", to: "V-00414" }],
    errors: [{ line: 6, reason: "Не указан номер книжки." }], notes: [], ...over,
  });

  it("checks the file first, shows what was fixed and what clashes, and loads only after the check", async () => {
    const importCsv = vi.spyOn(bookletAdminApi, "importCsv").mockResolvedValueOnce(report()).mockResolvedValueOnce(report({ dryRun: false }));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Загрузить CSV/ }));

    const load = await screen.findByRole("button", { name: "Загрузить" });
    expect((load as HTMLButtonElement).disabled).toBe(true);
    const file = new File(["Номер;Фамилия\n"], "booklets.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText("Файл CSV"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Проверить" }));

    expect(await screen.findByText(/ничего не записано/)).toBeTruthy();
    expect(screen.getByText(/«v 00414» → «V-00414»/)).toBeTruthy();
    expect(screen.getByText(/Номер V-00300 уже занят другим человеком/)).toBeTruthy();
    expect(importCsv).toHaveBeenLastCalledWith(file, true);

    fireEvent.click(screen.getByRole("button", { name: "Загрузить" }));
    await waitFor(() => expect(importCsv).toHaveBeenLastCalledWith(file, false));
    expect(await screen.findByText(/Загрузка выполнена/)).toBeTruthy();
  });

  it("does not take a file over two megabytes", async () => {
    const importCsv = vi.spyOn(bookletAdminApi, "importCsv");
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Загрузить CSV/ }));
    const big = new File(["x"], "big.csv", { type: "text/csv" });
    Object.defineProperty(big, "size", { value: 3_000_000 });

    fireEvent.change(await screen.findByLabelText("Файл CSV"), { target: { files: [big] } });

    expect((await screen.findByRole("alert")).textContent).toContain("2 МБ");
    expect((screen.getByRole("button", { name: "Проверить" }) as HTMLButtonElement).disabled).toBe(true);
    expect(importCsv).not.toHaveBeenCalled();
  });

  const account = (over: Partial<DuplicateAccount>): DuplicateAccount => ({
    id: "a1", email: "anna@example.org", name: "Петрова Анна", bookletLabel: null, role: "Volunteer", phone: "",
    reasons: ["name"], createdAt: "2026-01-10T10:00:00Z", lastLoginAt: null, ...over,
  });
  const openDuplicates = async () => {
    render(<MemoryRouter><NotificationProvider><ConfirmProvider><AdminBookletsPage /></ConfirmProvider></NotificationProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Дубли/ }));
  };

  it("merges a duplicate into the main account after a confirmation; the account with the booklet is the main one by default", async () => {
    vi.spyOn(bookletAdminApi, "duplicates").mockResolvedValue({ orphans: [], accounts: [[
      account({ id: "old", email: "old@example.org" }),
      account({ id: "main", email: "main@example.org", bookletLabel: "V-00414", reasons: ["name", "phone"], phone: "+37377712345" }),
    ]] });
    const merge = vi.spyOn(bookletAdminApi, "mergeAccounts").mockResolvedValue({
      primaryId: "main", primaryEmail: "main@example.org", booklet: null, bookletRequest: false, participations: 2, memberships: 0, organizationApplications: 0, feedback: 1,
    });
    await openDuplicates();

    expect(await screen.findByText("main@example.org")).toBeTruthy();
    expect(screen.getByText(/совпало: ФИО и год, телефон/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Склеить с основным/ }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Всё с аккаунта old@example.org перейдёт на основной main@example.org");
    fireEvent.click(within(dialog).getByRole("button", { name: "Склеить" }));

    await waitFor(() => expect(merge).toHaveBeenCalledWith("main", "old"));
    expect(await screen.findByText(/Перенесено: заявок на мероприятия: 2, обращений: 1/)).toBeTruthy();
  });

  it("the main account can be changed, and an administrator of content sees the groups without the merge button", async () => {
    vi.spyOn(bookletAdminApi, "duplicates").mockResolvedValue({ orphans: [], accounts: [[account({ id: "x" }), account({ id: "y", email: "y@example.org" })]] });
    const merge = vi.spyOn(bookletAdminApi, "mergeAccounts").mockResolvedValue({
      primaryId: "y", primaryEmail: "y@example.org", booklet: null, bookletRequest: false, participations: 0, memberships: 0, organizationApplications: 0, feedback: 0,
    });
    await openDuplicates();
    fireEvent.click((await screen.findAllByRole("radio"))[1]);
    fireEvent.click(screen.getByRole("button", { name: /Склеить с основным/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Склеить" }));
    await waitFor(() => expect(merge).toHaveBeenCalledWith("y", "x"));

    cleanup();
    auth.system = false;
    await openDuplicates();
    expect(await screen.findByText("y@example.org")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Склеить с основным/ })).toBeNull();
    expect(screen.getByText(/Склеивать может только системный администратор/)).toBeTruthy();
  });

  it("shows the account the number goes to: its id, data from the profile and the old id", async () => {
    vi.spyOn(bookletAdminApi, "request").mockResolvedValue({ ...request(), account: bookletAccount(), sameBooklets: [], sameAccounts: [], suggestedNumber: 414, suggestedLabel: "V-00414" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));

    const card = await screen.findByRole("region", { name: "Аккаунт, которому присваивается номер" });
    expect(within(card).getByText("ID пользователя")).toBeTruthy();
    expect(within(card).getByText(ACCOUNT_ID)).toBeTruthy();
    expect(within(card).getByText(/→ номер книжки V-00414/)).toBeTruthy();
    expect(within(card).getAllByText("414").length).toBeGreaterThan(0);
    expect(within(card).getByText("+37377712345")).toBeTruthy();
    expect(screen.getByText(/Подставлен номер по ID 414/)).toBeTruthy();
  });

  it("gives a booklet without a request to an account found by search, with the names taken from the profile", async () => {
    const accounts = vi.spyOn(bookletAdminApi, "accounts").mockResolvedValue([bookletAccount()]);
    const create = vi.spyOn(bookletAdminApi, "create").mockResolvedValue(booklet());
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Выдать без заявки/ }));

    fireEvent.change(screen.getByLabelText(/Аккаунт/), { target: { value: "anna" } });
    await waitFor(() => expect(accounts).toHaveBeenCalledWith("anna"));
    fireEvent.click(await screen.findByRole("button", { name: /Петрова Анна/ }));

    expect(screen.getByText(ACCOUNT_ID)).toBeTruthy();
    expect((screen.getByLabelText(/Фамилия/) as HTMLInputElement).value).toBe("Петрова");
    expect((screen.getByLabelText(/Год рождения/) as HTMLInputElement).value).toBe("2004");
    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));

    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ userId: ACCOUNT_ID, number: "V-00414", lastName: "Петрова", birthYear: 2004 })));
  });

  it("lists the people who sent a scan of their paper booklet and enters the booklet for them", async () => {
    vi.spyOn(bookletAdminApi, "scanQueue").mockResolvedValue({ total: 1, items: [bookletAccount({ suggestedLabel: null, legacyWpId: null, scans: [
      { id: "s1", url: "/api/images/s1/preview", thumbnailUrl: "/api/images/s1/preview?thumbnail=true", uploadedAt: "2026-11-23T08:00:00Z" },
    ] })] });
    const create = vi.spyOn(bookletAdminApi, "create").mockResolvedValue(booklet({ label: "V-00777" }));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Сканы/ }));

    expect(await screen.findByText("Скан бумажной книжки (1 стр.)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Открыть страницу 1" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Внести книжку/ }));

    const dialog = await screen.findByRole("dialog", { name: /Выдать книжку без заявки/ });
    expect((within(dialog).getByLabelText(/Фамилия/) as HTMLInputElement).value).toBe("Петрова");
    fireEvent.change(within(dialog).getByLabelText(/Номер книжки/), { target: { value: "V-00777" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Выдать книжку" }));

    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ userId: ACCOUNT_ID, number: "V-00777", firstName: "Анна" })));
  });

  it("takes only digits into the number, warns about a taken number and does not let it be issued", async () => {
    vi.spyOn(bookletAdminApi, "request").mockResolvedValue({ ...request(), sameBooklets: [], sameAccounts: [], suggestedNumber: 415, suggestedLabel: "V-00415" });
    const issue = vi.spyOn(bookletAdminApi, "issue").mockResolvedValue(booklet());
    vi.mocked(bookletAdminApi.checkNumber).mockImplementation(async (value: string) => value === "V-00414"
      ? { valid: true, number: 414, label: "V-00414", free: false, holder: { id: "b9", label: "V-00414", name: "Иванов Иван", issuedAt: null }, nextFreeLabel: "V-00415" }
      : { valid: true, number: Number(value.replace(/\D/g, "")), label: value, free: true, holder: null, nextFreeLabel: "V-00415" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Рассмотреть" }));
    const field = (await screen.findByLabelText(/Номер книжки/)) as HTMLInputElement;

    fireEvent.change(field, { target: { value: "V-аб4-1 4" } });
    expect(field.value).toBe("414");
    expect(await screen.findByText(/Номер V-00414 уже занят: книжка Иванов Иван/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Выдать книжку" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /возьмите V-00415/ }));
    expect(field.value).toBe("00415");
    await waitFor(() => expect(screen.getByText(/Номер V-00415 свободен/)).toBeTruthy());
    await waitFor(() => expect((screen.getByRole("button", { name: "Выдать книжку" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Выдать книжку" }));
    await waitFor(() => expect(issue).toHaveBeenCalledWith("r1", "V-00415", todayIso()));
  });

  it("puts the number of the chosen account into the field and says which administrator issues the booklet", async () => {
    vi.spyOn(bookletAdminApi, "accounts").mockResolvedValue([bookletAccount({ userNumber: 1234, suggestedLabel: "V-01234", legacyWpId: null })]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Выдать без заявки/ }));

    expect(screen.getByText(/Админова Анна/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Аккаунт/), { target: { value: "anna" } });
    fireEvent.click(await screen.findByRole("button", { name: /Петрова Анна/ }));

    expect((screen.getByLabelText(/Номер книжки/) as HTMLInputElement).value).toBe("1234");
    expect(screen.getByText(/Подставлен номер по ID 1234/)).toBeTruthy();
  });

  it("shows which administrator issued a booklet", async () => {
    vi.spyOn(bookletAdminApi, "get").mockResolvedValue({ ...booklet({ issuedBy: { id: "a1", name: "Админова Анна", email: "admin@example.org" } }), sameBooklets: [], freeAccounts: [] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Книжки/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Открыть" }));

    expect(await screen.findByText("Админова Анна")).toBeTruthy();
    expect(screen.getByText(/Заполнил и выдал/)).toBeTruthy();
  });
});
