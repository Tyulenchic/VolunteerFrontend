import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdminRightsTab } from "./AdminRightsTab";
import { AuthProvider } from "../../context/AuthContext";
import { NotificationProvider } from "../../context/NotificationContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php500, php403, phpUser, type PhpUser } from "../../test/phpBackend";

/**
 * QA PR #6: вкладка «Пользователи → Права» против настоящего контракта PHP (API PR #1).
 * Ответ GET /api/admin/users — ровно AdminUserService::list(): id, avatarUrl, fullName, email, role, isActive,
 * createdAt, participationsCount, attendedEventsCount, emailConfirmed, lastLoginAt; Paging::normalize (take ≤ 100);
 * фильтр role; поиск по ФИО и почте. С API PR #19 у администраторов в строке есть adminSections (null — главный).
 * Если поля нет (сервер не отдаёт разделы тому, кто смотрит), вкладка пишет «Администратор», а не «Главный администратор».
 */

let server: FakeServer;
let world: PhpWorld;
let owner: PhpUser;
let usersFault: ((params: Record<string, unknown>) => RouteResult | undefined) | null;
let roleChanges: { userId: string; body: unknown }[];
let hideSections: boolean;

const listItem = (u: PhpUser) => ({
  id: u.id, avatarUrl: null, fullName: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim(), email: u.email, role: u.role,
  isActive: true, createdAt: "2026-01-01T10:00:00Z", participationsCount: 0, attendedEventsCount: 0, emailConfirmed: true, lastLoginAt: null,
  // AdminUserService::list() (API PR #19): разделы только у администраторов.
  ...(u.role === "Admin" && !hideSections ? { adminSections: u.adminSections ?? null } : {}),
});

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  owner = phpUser(1, { role: "Admin", adminSections: null, firstName: "Анна", lastName: "Главная" });
  world.signIn(owner);
  usersFault = null;
  roleChanges = [];
  hideSections = false;

  server.routes.set("GET /api/admin/users", ({ params, authorization }) => {
    if (authorization !== `Bearer ${server.validAccess}`) return { status: 401, data: {} };
    const forced = usersFault?.(params);
    if (forced) return forced;
    const skip = Math.max(0, Number(params.skip ?? 0) || 0);
    const takeRaw = Number(params.take ?? 20) || 0;
    const take = takeRaw <= 0 ? 20 : Math.min(takeRaw, 100);
    const search = typeof params.search === "string" ? params.search.toLowerCase() : "";
    const rows = world.users
      .filter(u => !params.role || u.role === params.role)
      .filter(u => !search || `${u.lastName} ${u.firstName} ${u.email}`.toLowerCase().includes(search))
      .sort((a, b) => `${a.lastName}`.localeCompare(`${b.lastName}`) || a.id.localeCompare(b.id));
    return { status: 200, data: { items: rows.slice(skip, skip + take).map(listItem), total: rows.length } };
  });
  server.routes.set("POST /api/admin/users/:userId/change-role", ({ path, body }) => {
    roleChanges.push({ userId: path.userId, body });
    const u = world.users.find(x => x.id === path.userId);
    if (!u) return { status: 404, data: { error: "Пользователь не найден.", code: "UserNotFound", traceId: "t" } };
    const b = body as { newRole: PhpUser["role"]; adminSections?: string[] | null };
    u.role = b.newRole;
    u.adminSections = b.newRole === "Admin" ? (b.adminSections ?? null) : null;
    return { status: 204 };
  });
});

const renderTab = () => render(
  <NotificationProvider><AuthProvider><ConfirmProvider><AdminRightsTab /></ConfirmProvider></AuthProvider></NotificationProvider>,
);
const adminsList = () => screen.findByRole("list", { name: "Администраторы" });

describe("«Права»: кто с какими правами (контракт PHP)", () => {
  it("модератор показывается модератором, а не «Главным администратором»", async () => {
    world.users.push(phpUser(2, { role: "Admin", adminSections: ["dashboard", "users", "feedback", "moderation"], firstName: "Мария", lastName: "Модер" }));
    renderTab();

    const row = within(await adminsList()).getByText(/Мария Модер/).closest("li")!;
    expect(row.textContent).toContain("Модератор");
    expect(row.textContent).not.toContain("все разделы");
  });

  it("сервер не прислал adminSections — «Администратор», не «Главный администратор», без кнопки изменения прав", async () => {
    world.users.push(phpUser(2, { role: "Admin", adminSections: ["dashboard", "moderation"], firstName: "Мария", lastName: "Модер" }));
    hideSections = true;
    renderTab();

    const row = within(await adminsList()).getByText(/Мария Модер/).closest("li")!;
    expect(row.textContent).toContain("Администратор");
    expect(row.textContent).not.toContain("Главный");
    expect(within(row as HTMLElement).queryByRole("button", { name: "Изменить права" })).toBeNull();
  });

  it("101 администратор — видны все (или явное сообщение, что показаны не все)", async () => {
    for (let i = 2; i <= 102; i++) world.users.push(phpUser(i, { role: "Admin", adminSections: ["dashboard"], lastName: `Админ${String(i).padStart(3, "0")}` }));
    renderTab();

    const items = within(await adminsList()).getAllByRole("listitem");
    const allShown = items.length === 102;
    expect(allShown || !!screen.queryByText(/показаны не все|показаны первые/i)).toBe(true);
  });

  it("список не загрузился (500 / 403 / таймаут) — ошибка с «Повторить», после повтора список есть", async () => {
    for (const fault of [php500, php403, "timeout" as const]) {
      cleanup();
      usersFault = (p) => (p.role === "Admin" ? fault : undefined);
      renderTab();
      expect(await screen.findByText(/Не удалось загрузить список/)).toBeTruthy();
      expect(screen.queryByText("Администраторов нет.")).toBeNull();
      usersFault = null;
      fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
      expect(await adminsList()).toBeTruthy();
    }
  });
});

describe("«Права»: выдать права — поиск человека", () => {
  it("поиск упал (500) — это не «Никого не нашлось» (FE-6, AdminRightsTab.tsx:120)", async () => {
    world.users.push(phpUser(3, { firstName: "Иван", lastName: "Петров" }));
    usersFault = (p) => (p.search ? php500 : undefined);
    renderTab();
    await adminsList();

    fireEvent.change(screen.getByLabelText("Найти человека"), { target: { value: "Пет" } });
    await waitFor(() => expect(server.requestLog.filter(r => r === "GET /api/admin/users").length).toBe(2), { timeout: 2000 });
    await new Promise(r => setTimeout(r, 50));
    expect(screen.queryByText(/Никого не нашлось/)).toBeNull();
    expect(screen.getByText(/Не удалось|ошибк/i)).toBeTruthy();
  });

  it("первые 20 совпадений — администраторы: волонтёр с тем же именем всё равно находится", async () => {
    for (let i = 10; i < 30; i++) world.users.push(phpUser(i, { role: "Admin", adminSections: ["dashboard"], firstName: "Иван", lastName: `Админов${i}` }));
    world.users.push(phpUser(99, { firstName: "Иван", lastName: "Яковлев" }));
    renderTab();
    await adminsList();

    fireEvent.change(screen.getByLabelText("Найти человека"), { target: { value: "Иван" } });
    // Сейчас: запрос take=20 без фильтра по роли, администраторы отбрасываются уже на клиенте → пусто.
    expect(await screen.findByText(/Иван Яковлев/, {}, { timeout: 2000 })).toBeTruthy();
  });

  it("одна буква и пробелы — запроса нет, сообщения «Никого не нашлось» нет", async () => {
    renderTab();
    await adminsList();
    for (const value of ["И", "   ", " И "]) fireEvent.change(screen.getByLabelText("Найти человека"), { target: { value } });
    await new Promise(r => setTimeout(r, 400));

    expect(server.requestLog.filter(r => r === "GET /api/admin/users").length).toBe(1);
    expect(screen.queryByText(/Никого не нашлось/)).toBeNull();
  });

  it("выдать роль «Аналитик» — в базе Admin с разделами аналитика; двойной клик — один запрос", async () => {
    const ivan = phpUser(3, { firstName: "Иван", lastName: "Петров" });
    world.users.push(ivan);
    renderTab();
    await adminsList();
    fireEvent.change(screen.getByLabelText("Найти человека"), { target: { value: "Петров" } });
    fireEvent.click(await screen.findByRole("button", { name: /Петров/ }, { timeout: 2000 }));
    fireEvent.click(screen.getByRole("button", { name: "Аналитик" }));
    const grant = screen.getByRole("button", { name: "Выдать права" });
    fireEvent.click(grant);
    fireEvent.click(grant);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Выдать права" }));

    await waitFor(() => expect(roleChanges.length).toBe(1));
    expect(ivan.role).toBe("Admin");
    expect(ivan.adminSections).toEqual(["dashboard", "analytics"]);
  });
});

describe("«Права»: раздел rights (API PR #21)", () => {
  const signInAs = (sections: string[] | null) => {
    owner.adminSections = sections;
    world.signIn(owner);
  };

  it("главный администратор выдаёт раздел «Права»: вместе с ним отмечаются «Пользователи», в базе оба", async () => {
    const ivan = phpUser(3, { firstName: "Иван", lastName: "Петров" });
    world.users.push(ivan);
    renderTab();
    await adminsList();
    fireEvent.change(screen.getByLabelText("Найти человека"), { target: { value: "Петров" } });
    fireEvent.click(await screen.findByRole("button", { name: /Петров/ }, { timeout: 2000 }));
    fireEvent.click(screen.getByRole("button", { name: "Аналитик" }));
    fireEvent.click(screen.getByLabelText(/^Права/));
    expect((screen.getByLabelText(/^Пользователи/) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/^Пользователи/) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Выдать права" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Выдать права" }));

    await waitFor(() => expect(roleChanges.length).toBe(1));
    expect(ivan.adminSections).toEqual(["dashboard", "analytics", "users", "rights"]);
  });

  it("владелец «Прав»: нет полного доступа и галочки «Права»; главного и другого владельца «Прав» не трогает", async () => {
    signInAs(["users", "rights"]);
    world.users.push(
      phpUser(2, { role: "Admin", adminSections: null, firstName: "Галина", lastName: "Главная2" }),
      phpUser(4, { role: "Admin", adminSections: ["users", "rights"], firstName: "Роман", lastName: "Правов" }),
      phpUser(5, { role: "Admin", adminSections: ["dashboard", "users", "feedback", "moderation"], firstName: "Мария", lastName: "Модер" }),
      phpUser(6, { firstName: "Иван", lastName: "Петров" }),
    );
    renderTab();
    const list = await adminsList();

    const row = (name: RegExp) => within(list).getByText(name).closest("li") as HTMLElement;
    expect(within(row(/Галина Главная2/)).queryByRole("button", { name: "Изменить права" })).toBeNull();
    expect(within(row(/Галина Главная2/)).queryByRole("button", { name: "Снять права" })).toBeNull();
    expect(within(row(/Роман Правов/)).queryByRole("button", { name: "Изменить права" })).toBeNull();
    fireEvent.click(within(row(/Мария Модер/)).getByRole("button", { name: "Изменить права" }));
    expect(within(row(/Мария Модер/)).queryByLabelText(/Главный \(системный\) администратор/)).toBeNull();
    expect(within(row(/Мария Модер/)).queryByLabelText(/^Права/)).toBeNull();

    fireEvent.change(screen.getByLabelText("Найти человека"), { target: { value: "Петров" } });
    fireEvent.click(await screen.findByRole("button", { name: /Петров/ }, { timeout: 2000 }));
    expect(screen.queryByLabelText(/Главный администратор/)).toBeNull();
    expect(screen.queryByLabelText(/^Права/)).toBeNull();
  });
});
