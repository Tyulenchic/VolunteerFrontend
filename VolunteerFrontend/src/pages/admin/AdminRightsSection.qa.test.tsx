import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AdminUsersPage } from "./AdminUsersPage";
import { AuthProvider } from "../../context/AuthContext";
import { NotificationProvider } from "../../context/NotificationContext";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpError, phpUser, type PhpUser } from "../../test/phpBackend";

/**
 * QA PR #26: раздел «Права» целиком, через страницу «Пользователи», настоящий AuthProvider и apiClient.
 * Сервер повторяет volunteer-pmr-api main (8d39ec8): AdminUserService::ensureMayGrantRights, ensureNotSelf,
 * AdminSection::normalize («Права» добавляют «Пользователей»), adminSections только главному и владельцу «Прав».
 * Проверяется то, что видит человек, и то, что осталось «в базе» (world.users).
 */
const SECTIONS = ["dashboard", "analytics", "events", "participations", "users", "organizations", "feedback", "news", "videos", "moderation", "content", "booklets", "rights"];
const ORG = { id: "0e000001-0000-4000-8000-000000000001", name: "Экодобро", city: "Тирасполь", isActive: true };

let server: FakeServer;
let world: PhpWorld;
let me: PhpUser;
let ivan: PhpUser;
let maria: PhpUser;
let writes: string[];
/** Сбой на запись прав и ролей; null — обычная обработка. */
let writeFault: (() => RouteResult | Promise<RouteResult>) | null;
let orgsFault: RouteResult | null;

const normalize = (names: string[]) => {
  const wanted = new Set(names);
  if (wanted.has("rights")) wanted.add("users");
  return SECTIONS.filter(s => wanted.has(s));
};
const isSystem = (u: PhpUser) => u.role === "Admin" && u.adminSections === null;
const hasRights = (u: PhpUser) => u.role === "Admin" && (u.adminSections === null || u.adminSections.includes("rights"));

/** AuthorizationListener + ensureNotSelf + ensureMayGrantRights; undefined — можно. */
function refuse(target: PhpUser, role: string, sections: string[] | null): RouteResult | undefined {
  if (!hasRights(me)) return php403;
  if (target.id === me.id) return phpError(400, "Нельзя изменить роль собственную учётную запись.", "Domain");
  if (isSystem(me)) return undefined;
  if (hasRights(target)) return phpError(403, "Права этого администратора может менять только главный администратор.", "UnauthorizedAccess");
  if (role === "Admin" && (sections === null || sections.includes("rights"))) return phpError(403, "Полный доступ и раздел «Права» выдаёт только главный администратор.", "UnauthorizedAccess");
  return undefined;
}

const row = (u: PhpUser) => ({
  id: u.id, avatarUrl: null, fullName: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim(), email: u.email, role: u.role,
  isActive: true, createdAt: "2026-01-01T10:00:00Z", participationsCount: 0, attendedEventsCount: 0, emailConfirmed: true, lastLoginAt: null,
  ...(u.role === "Admin" && hasRights(me) ? { adminSections: u.adminSections } : {}),
});

function signInAs(sections: string[] | null) {
  me.adminSections = sections;
  world.signIn(me);
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  me = phpUser(1, { role: "Admin", firstName: "Анна", lastName: "Смотрящая" });
  ivan = phpUser(2, { firstName: "Иван", lastName: "Петров" });
  maria = phpUser(3, { role: "Admin", adminSections: ["dashboard", "users", "feedback", "moderation"], firstName: "Мария", lastName: "Модер" });
  world.users.push(ivan, maria);
  writes = [];
  writeFault = null;
  orgsFault = null;
  signInAs(["users", "rights"]);

  server.routes.set("GET /api/admin/users", ({ params }) => {
    if (!isSystem(me) && !me.adminSections?.includes("users")) return php403;
    const skip = Number(params.skip ?? 0) || 0;
    const take = Math.min(Number(params.take ?? 20) || 20, 100);
    const search = String(params.search ?? "").toLowerCase();
    const found = world.users
      .filter(u => !params.role || u.role === params.role)
      .filter(u => !search || `${u.lastName} ${u.firstName} ${u.email}`.toLowerCase().includes(search));
    return { status: 200, data: { items: found.slice(skip, skip + take).map(row), total: found.length } };
  });
  server.routes.set("GET /api/admin/users/:userId", ({ path }) => {
    const u = world.users.find(x => x.id === path.userId);
    if (!u) return phpError(404, "Пользователь не найден.", "UserNotFound");
    return { status: 200, data: { ...row(u), firstName: u.firstName ?? "", lastName: u.lastName ?? "", isDeleted: false, updatedAt: null, bio: null, organizedEventsCount: 0, middleName: null, birthYear: null, city: null, bookNumber: null, phoneNumber: null, socialLinks: [] } };
  });
  server.routes.set("PUT /api/admin/users/:userId/admin-sections", async ({ path, body }) => {
    writes.push("sections");
    if (writeFault) return writeFault();
    const target = world.users.find(x => x.id === path.userId)!;
    const { sections } = body as { sections: string[] | null };
    const no = refuse(target, "Admin", sections);
    if (no) return no;
    target.adminSections = sections === null ? null : normalize(sections);
    return { status: 200, data: { adminSections: target.adminSections } };
  });
  server.routes.set("POST /api/admin/users/:userId/change-role", async ({ path, body }) => {
    writes.push("role");
    if (writeFault) return writeFault();
    const target = world.users.find(x => x.id === path.userId)!;
    const b = body as { newRole: PhpUser["role"]; adminSections?: string[] | null; organizationId?: string };
    const no = refuse(target, b.newRole, b.adminSections ?? null);
    if (no) return no;
    target.role = b.newRole;
    target.adminSections = b.newRole === "Admin" && b.adminSections ? normalize(b.adminSections) : null;
    return { status: 204 };
  });
  server.routes.set("GET /api/organizations", () => orgsFault ?? { status: 200, data: { items: [ORG], total: 1 } });
});

const renderPage = () => render(
  <NotificationProvider><AuthProvider><ConfirmProvider><MemoryRouter><AdminUsersPage /></MemoryRouter></ConfirmProvider></AuthProvider></NotificationProvider>,
);
async function openRights() {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "Права" }));
  return screen.findByRole("list", { name: "Администраторы" });
}
const adminRow = (name: RegExp) => within(screen.getByRole("list", { name: "Администраторы" })).getByText(name).closest("li") as HTMLElement;
async function pick(name: string) {
  fireEvent.change(screen.getByLabelText("Найти человека"), { target: { value: name } });
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(name) }, { timeout: 2000 }));
}
const box = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
async function confirmWith(label: string) {
  const dialogs = await screen.findAllByRole("dialog");
  fireEvent.click(within(dialogs[dialogs.length - 1]).getByRole("button", { name: label }));
}
async function openCard(name: RegExp) {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog");
}

describe("PR #26: владелец «Прав» — что получается и что запрещено", () => {
  it("меняет права модератора: в базе новый список, в строке новая подпись", async () => {
    await openRights();
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Изменить права" }));
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Аналитик" }));
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Сохранить права" }));

    await waitFor(() => expect(adminRow(/Мария Модер/).textContent).toContain("Дашборд, Аналитика"));
    expect(maria.adminSections).toEqual(["dashboard", "analytics"]);
  });

  it("пустой список разделов [] — обычный администратор: «нет разделов», права можно изменить", async () => {
    maria.adminSections = [];
    await openRights();
    expect(adminRow(/Мария Модер/).textContent).toContain("нет разделов");
    expect(adminRow(/Мария Модер/).textContent).not.toContain("Главный");
    expect(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Изменить права" })).toBeTruthy();
  });

  it("200 администраторов вперемешку: кнопки есть ровно у тех, кого сервер разрешает менять", async () => {
    for (let i = 10; i < 208; i++) world.users.push(phpUser(i, { role: "Admin", adminSections: i % 3 === 0 ? null : i % 3 === 1 ? ["users", "rights"] : ["news"], firstName: "Админ", lastName: `№${i}` }));
    const list = await openRights();
    expect(within(list).getAllByRole("listitem").length).toBe(200);
    const allowed = world.users.filter(u => u.role === "Admin" && u.id !== me.id && !hasRights(u)).length;
    expect(within(list).getAllByRole("button", { name: "Изменить права" }).length).toBe(allowed);
    expect(within(list).getAllByRole("button", { name: "Снять права" }).length).toBe(allowed);
  }, 20000);

  it("свои права не меняет: в своей строке кнопок нет", async () => {
    await openRights();
    expect(within(adminRow(/Анна Смотрящая/)).queryAllByRole("button")).toEqual([]);
  });

  it("назначает организатора из карточки: роль в базе сменилась", async () => {
    const card = await openCard(/^Иван Петров$/);
    fireEvent.click(within(card).getByLabelText(/^Организатор/));
    await within(card).findByRole("option", { name: /Экодобро/ });
    fireEvent.change(within(card).getByLabelText("Организация"), { target: { value: ORG.id } });
    fireEvent.click(within(card).getByRole("button", { name: "Сохранить роль" }));
    await confirmWith("Сделать организатором");
    await waitFor(() => expect(ivan.role).toBe("Organizer"));
  });

  it("снимает организатора из карточки", async () => {
    ivan.role = "Organizer";
    const card = await openCard(/^Иван Петров$/);
    fireEvent.click(within(card).getByRole("button", { name: "Снять роль организатора" }));
    await confirmWith("Снять роль");
    await waitFor(() => expect(ivan.role).toBe("Volunteer"));
  });

  it("карточка главного и другого владельца «Прав»: ни прав, ни роли, ни удаления, ни почты", async () => {
    for (const sections of [null, ["users", "rights"]]) {
      cleanup();
      maria.adminSections = sections;
      const card = await openCard(/^Мария Модер$/);
      for (const gone of [/Права в админ-панели/, /Перевести в организаторы/, /Удалить пользователя/, /Снять права администратора/, /сброса пароля/i])
        expect(within(card).queryByText(gone), String(gone)).toBeNull();
    }
  });

  it("без раздела «Права» вкладки нет, в карточке администратора прав нет", async () => {
    signInAs(["users"]);
    const card = await openCard(/^Мария Модер$/);
    expect(screen.queryByRole("button", { name: "Права" })).toBeNull();
    expect(within(card).queryByText(/Права в админ-панели/)).toBeNull();
    expect(within(card).queryByText(/Главный администратор/)).toBeNull();
  });

  it("раздел отобрали, пока вкладка открыта: выдача прав отклонена и человек остался волонтёром", async () => {
    await openRights();
    await pick("Петров");
    me.adminSections = ["users"];
    fireEvent.click(screen.getByRole("button", { name: "Выдать права" }));
    await confirmWith("Выдать права");
    expect((await screen.findByRole("alert")).textContent).toContain("нет прав");
    expect(ivan.role).toBe("Volunteer");
  });

  it("цель стала владельцем «Прав», пока открыта форма: 403 показан, права в базе целы", async () => {
    await openRights();
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Изменить права" }));
    maria.adminSections = ["users", "rights"];
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Аналитик" }));
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Сохранить права" }));
    expect((await screen.findByRole("alert")).textContent).toContain("нет прав");
    expect(maria.adminSections).toEqual(["users", "rights"]);
  });
});

describe("PR #26: сбои и повторы", () => {
  it("сохранение прав упало (500, сеть, таймаут): ошибка на экране, галочки не сброшены, повтор проходит", async () => {
    for (const fault of [php500, "network" as const, "timeout" as const]) {
      cleanup();
      maria.adminSections = ["dashboard"];
      writeFault = () => fault;
      await openRights();
      const li = () => adminRow(/Мария Модер/);
      fireEvent.click(within(li()).getByRole("button", { name: "Изменить права" }));
      fireEvent.click(within(li()).getByLabelText(/^Новости/));
      fireEvent.click(within(li()).getByRole("button", { name: "Сохранить права" }));
      expect((await within(li()).findByRole("alert")).textContent).toBeTruthy();
      expect((within(li()).getByLabelText(/^Новости/) as HTMLInputElement).checked).toBe(true);
      expect(maria.adminSections).toEqual(["dashboard"]);
      writeFault = null;
      fireEvent.click(within(li()).getByRole("button", { name: "Сохранить права" }));
      await waitFor(() => expect(maria.adminSections).toEqual(["dashboard", "news"]));
    }
  });

  it("двойной клик «Сохранить права» — один запрос", async () => {
    await openRights();
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Изменить права" }));
    fireEvent.click(within(adminRow(/Мария Модер/)).getByLabelText(/^Новости/));
    const save = within(adminRow(/Мария Модер/)).getByRole("button", { name: "Сохранить права" });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(maria.adminSections).toContain("news"));
    expect(writes).toEqual(["sections"]);
  });

  it("пока «Снять права» выполняется, второй раз снять нельзя (один запрос)", async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    writeFault = async () => { await gate; maria.role = "Volunteer"; maria.adminSections = null; return { status: 204 }; };
    await openRights();
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Снять права" }));
    await confirmWith("Снять права");
    await waitFor(() => expect(writes.length).toBe(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const again = within(adminRow(/Мария Модер/)).getByRole("button", { name: "Снять права" }) as HTMLButtonElement;
    if (!again.disabled) {
      fireEvent.click(again);
      const dialog = screen.queryByRole("dialog");
      if (dialog) fireEvent.click(within(dialog).getByRole("button", { name: "Снять права" }));
      await new Promise(r => setTimeout(r, 50));
    }
    release();
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Администраторы" })).queryByText(/Мария Модер/)).toBeNull());
    expect(writes).toEqual(["role"]);
  });

  it("список организаций не загрузился (500): это не «Активных организаций не найдено»", async () => {
    orgsFault = php500;
    const card = await openCard(/^Иван Петров$/);
    fireEvent.click(within(card).getByLabelText(/^Организатор/));
    await waitFor(() => expect(within(card).queryByText("Загрузка организаций…")).toBeNull());
    expect(within(card).queryByText("Активных организаций не найдено.")).toBeNull();
    expect(within(card).getByText(/Не удалось/)).toBeTruthy();
  });
});

describe("PR #26: главный администратор выдаёт «Права»", () => {
  beforeEach(() => signInAs(null));

  it("«Права» сняли — «Пользователей» снова можно снять, в базу уходит то, что на экране", async () => {
    maria.adminSections = ["users", "rights"];
    await openRights();
    fireEvent.click(within(adminRow(/Мария Модер/)).getByRole("button", { name: "Изменить права" }));
    expect(box(/^Пользователи/).disabled).toBe(true);
    fireEvent.click(box(/^Права/));
    expect(box(/^Пользователи/).disabled).toBe(false);
    fireEvent.click(box(/^Пользователи/));
    fireEvent.click(box(/^Новости/));
    fireEvent.click(screen.getByRole("button", { name: "Сохранить права" }));
    await waitFor(() => expect(maria.adminSections).toEqual(["news"]));
  });

  it("выбран другой человек: отметка «Права» от прошлого не переносится", async () => {
    world.users.push(phpUser(4, { firstName: "Пётр", lastName: "Сидоров" }));
    await openRights();
    await pick("Петров");
    fireEvent.click(box(/^Права/));
    fireEvent.click(screen.getByRole("button", { name: "Выбрать другого" }));
    await pick("Сидоров");
    expect(box(/^Права/).checked).toBe(false);
  });

  it("выдали «Права» одному, следующему нажали «Аналитик» — он получает только дашборд и аналитику", async () => {
    const petr = phpUser(4, { firstName: "Пётр", lastName: "Сидоров" });
    world.users.push(petr);
    await openRights();
    await pick("Петров");
    fireEvent.click(box(/^Права/));
    fireEvent.click(screen.getByRole("button", { name: "Выдать права" }));
    await confirmWith("Выдать права");
    await waitFor(() => expect(ivan.adminSections).toContain("rights"));
    await screen.findByLabelText("Найти человека");

    await pick("Сидоров");
    fireEvent.click(screen.getByRole("button", { name: "Аналитик" }));
    fireEvent.click(screen.getByRole("button", { name: "Выдать права" }));
    await confirmWith("Выдать права");
    await waitFor(() => expect(petr.role).toBe("Admin"));
    expect(petr.adminSections).toEqual(["dashboard", "analytics"]);
  });

  it("выдали полный доступ одному — следующему по умолчанию предлагаются ограниченные права", async () => {
    world.users.push(phpUser(4, { firstName: "Пётр", lastName: "Сидоров" }));
    await openRights();
    await pick("Петров");
    fireEvent.click(box(/^Главный администратор/));
    fireEvent.click(screen.getByRole("button", { name: "Выдать права" }));
    await confirmWith("Выдать права");
    await waitFor(() => expect(ivan.role).toBe("Admin"));
    await screen.findByLabelText("Найти человека");
    await pick("Сидоров");
    expect(box(/^Ограниченные права/).checked).toBe(true);
  });
});
