import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AdminParticipationsPage } from "./AdminParticipationsPage";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php403, php500, phpEvent, phpUser, type PhpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * Реестр TEST-3, сценарий 9: массовые действия над 200+ заявками (/admin/participations).
 * Сервер — модель PHP AdminController::bulkApprove/bulkReject + AdminParticipationService::bulk
 * (не более 200 id за раз, пропуск уже решённых, ответ {approvedCount}/{rejectedCount}).
 * Проверяется «база» (world.participations) и то, что видит администратор.
 */

const PENDING = 210; // > 200 (предел PHP на один bulk-запрос) и не кратно странице (TAKE = 20)

let server: FakeServer;
let world: PhpWorld;
const admin = phpUser(9000, { role: "Admin", firstName: "Ольга", lastName: "Админ" });
const event = phpEvent(1, { title: "Уборка набережной", maxParticipants: null });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.events = [event];
  event.approvedCount = 0;
  admin.adminSections = null;
  world.users = Array.from({ length: PENDING }, (_, i) => phpUser(i + 1, { firstName: "Волонтёр", lastName: `№${String(i + 1).padStart(3, "0")}` }));
  for (const u of world.users) world.addParticipation(event.id, u.id);

  // PHP bulkInput + bulk(..., approve: false): пусто/больше 200 → 400; уже отклонённые пропускаются.
  server.routes.set("POST /api/admin/participations/bulk-reject", ({ authorization, body }) => {
    if (!authorization) return { status: 401, data: { message: "Требуется вход в систему." } };
    const ids = (body as { participationIds?: string[] })?.participationIds ?? [];
    if (ids.length === 0 || ids.length > 200) return { status: 400, data: { message: "Не более 200 заявок за раз.", errors: { ParticipationIds: ["Не более 200 заявок за раз."] } } };
    let rejected = 0;
    for (const id of new Set(ids)) {
      const row = world.participations.find(p => p.id === id);
      if (!row || row.status === "Rejected") continue;
      if (row.status === "Approved") event.approvedCount--;
      row.status = "Rejected";
      rejected++;
    }
    return { status: 200, data: { rejectedCount: rejected } };
  });
});

const count = (status: string) => world.participations.filter(p => p.status === status).length;
const open = (user: PhpUser, url = "/admin/participations?status=Pending") => {
  world.signIn(user);
  renderRoutes([{ path: "/admin/participations", element: <ConfirmProvider><AdminParticipationsPage /></ConfirmProvider> }], [url]);
};
const settled = () => screen.findAllByText(/Не удалось загрузить заявки|Нет заявок|Заявки не найдены|Волонтёр №/, {}, { timeout: 3000 });
const selectPage = () => fireEvent.click(screen.getByLabelText("Выбрать все ожидающие заявки"));
const bulk = async (label: "Одобрить" | "Отклонить") => {
  const bar = screen.getByText(/Выбрано: \d+/).parentElement!;
  fireEvent.click(within(bar).getByRole("button", { name: new RegExp(label) }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: label }));
};

describe("TEST-3 / сценарий 9. Массовые действия при 210 ожидающих заявках", () => {
  it("одобрение страницы: одобрено ровно 20, в списке следующие 20, счётчик 190", async () => {
    open(admin);
    await settled();
    expect(screen.getByText("1–20 из 210")).toBeTruthy();

    selectPage();
    expect(screen.getByText("Выбрано: 20")).toBeTruthy();
    await bulk("Одобрить");

    expect(await screen.findByText("20 заявок одобрено")).toBeTruthy();
    expect(count("Approved")).toBe(20);
    expect(count("Pending")).toBe(190);
    expect(event.approvedCount).toBe(20);
    expect(await screen.findByText("1–20 из 190")).toBeTruthy();
    expect(screen.queryByText(/Выбрано:/)).toBeNull();
  });

  it("отклонение страницы: отклонено ровно 20, остальные 190 ждут", async () => {
    open(admin);
    await settled();
    selectPage();
    await bulk("Отклонить");

    expect(await screen.findByText("20 заявок отклонено")).toBeTruthy();
    expect(count("Rejected")).toBe(20);
    expect(count("Pending")).toBe(190);
    expect(await screen.findByText("1–20 из 190")).toBeTruthy();
  });

  it("одобрение последней (неполной) страницы: администратор не видит «нет заявок», пока 200 ещё ждут", async () => {
    open(admin);
    await settled();
    for (let page = 2; page <= 11; page++) {
      fireEvent.click(screen.getByRole("button", { name: /Далее/ }));
      await screen.findByText(`${page} / 11`);
    }
    await screen.findByText("201–210 из 210");
    selectPage();
    expect(screen.getByText("Выбрано: 10")).toBeTruthy();
    await bulk("Одобрить");

    expect(await screen.findByText("10 заявок одобрено")).toBeTruthy();
    await waitFor(() => expect(count("Approved")).toBe(10));
    expect(count("Pending")).toBe(200);
    // после перезагрузки skip=200 при total=200: страница пуста, пагинация не рисуется
    await new Promise(r => setTimeout(r, 300));
    expect(
      screen.queryByText("Нет заявок, ожидающих решения"),
      "200 заявок ждут решения, а экран говорит, что ожидающих нет, и не даёт перейти назад",
    ).toBeNull();
    expect(screen.getAllByText(/Волонтёр №/).length).toBeGreaterThan(0);
  });

  it("сервер упал (500) при массовом одобрении: видна ошибка, в базе ничего не изменилось, выбор сохранён", async () => {
    server.routes.set("POST /api/admin/participations/bulk-approve", () => php500);
    open(admin);
    await settled();
    selectPage();
    await bulk("Одобрить");

    expect(await screen.findByText(/Сервер временно недоступен/)).toBeTruthy();
    expect(screen.queryByText(/заявок одобрено/)).toBeNull();
    expect(count("Pending")).toBe(PENDING);
    expect(screen.getByText("Выбрано: 20")).toBeTruthy();
  });

  it("нет прав (403) при массовом отклонении: видна причина, в базе ничего не изменилось", async () => {
    server.routes.set("POST /api/admin/participations/bulk-reject", () => php403);
    open(admin);
    await settled();
    selectPage();
    await bulk("Отклонить");

    expect(await screen.findByText(/нет прав на это действие/)).toBeTruthy();
    expect(screen.queryByText(/заявок отклонено/)).toBeNull();
    expect(count("Pending")).toBe(PENDING);
  });

  it("0 ожидающих: нет чекбокса «выбрать все», понятное пустое состояние", async () => {
    world.participations.forEach(p => { p.status = "Approved"; });
    open(admin);
    await settled();
    expect(screen.getByText("Нет заявок, ожидающих решения")).toBeTruthy();
    expect(screen.queryByLabelText("Выбрать все ожидающие заявки")).toBeNull();
  });
});
