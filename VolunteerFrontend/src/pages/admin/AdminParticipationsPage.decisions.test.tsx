import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AdminParticipationsPage } from "./AdminParticipationsPage";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, php409Concurrency, phpEvent, phpUser, type PhpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * T4 (гонки в админке) и T5 (доступ без прав) на странице «Заявки» (/admin/participations).
 * Сервер — модель PHP AdminController + ParticipationDecisionService: 403 без раздела, 409 при гонке, места на мероприятии.
 * Проверяется «база» (world.participations, approvedCount) и то, что видит администратор.
 */

let server: FakeServer;
let world: PhpWorld;
const admin = phpUser(100, { role: "Admin", firstName: "Ольга", lastName: "Админ" });
const event = phpEvent(1, { title: "Уборка набережной", maxParticipants: 1 });
const ira = phpUser(1, { firstName: "Ирина", lastName: "Иванова" });
const petr = phpUser(2, { firstName: "Пётр", lastName: "Сидоров" });
const oleg = phpUser(3, { firstName: "Олег", lastName: "Кузнецов" });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.events = [event];
  world.users = [ira, petr, oleg];
  event.approvedCount = 0;
  admin.adminSections = null;
});

const open = (user: PhpUser) => {
  world.signIn(user);
  renderRoutes([{ path: "/admin/participations", element: <ConfirmProvider><AdminParticipationsPage /></ConfirmProvider> }], ["/admin/participations"]);
};
const settled = () => screen.findAllByText(/Не удалось загрузить заявки|Нет заявок|Заявки не найдены|Ирина Иванова/, {}, { timeout: 3000 });
const rowOf = (name: string) => screen.getAllByRole("row").find(r => within(r).queryAllByText(name).length > 0)!;
const approveInModal = () => {
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Одобрить" }));
};

describe("T4. Гонка за последнее место", () => {
  it("другой администратор успел раньше (409 DbUpdateConcurrency): сообщение, место не продано дважды", async () => {
    const mine = world.addParticipation(event.id, ira.id);
    world.intercept.approve = (row) => {
      if (row?.id !== mine.id) return undefined;
      // за мгновение до этого запроса последнее место ушло другой заявке
      world.addParticipation(event.id, petr.id, "Approved");
      event.approvedCount = 1;
      return php409Concurrency;
    };
    open(admin);
    await settled();

    fireEvent.click(within(rowOf("Ирина Иванова")).getByRole("button", { name: "Одобрить" }));
    approveInModal();

    expect(await screen.findByText(/Данные изменились|Обновите|повторите/i)).toBeTruthy();
    expect(screen.queryByText("Заявка одобрена")).toBeNull();
    expect(world.participations.find(p => p.id === mine.id)!.status).toBe("Pending");
    expect(event.approvedCount).toBeLessThanOrEqual(event.maxParticipants!);
    await waitFor(() => expect(within(rowOf("Ирина Иванова")).getByText("Ожидает")).toBeTruthy());
  });

  it("массовое одобрение трёх заявок при одном свободном месте: администратор узнаёт, что две не одобрены", async () => {
    world.addParticipation(event.id, ira.id);
    world.addParticipation(event.id, petr.id);
    world.addParticipation(event.id, oleg.id);
    open(admin);
    await settled();

    fireEvent.click(screen.getByLabelText("Выбрать все ожидающие заявки"));
    fireEvent.click(screen.getAllByRole("button", { name: /Одобрить/ })[0]);
    const confirm = await screen.findByRole("dialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Одобрить" }));

    await waitFor(() => expect(world.participations.filter(p => p.status === "Approved")).toHaveLength(1));
    expect(event.approvedCount).toBe(1);
    expect(await screen.findByText(/1 заяв\S* одобрен/)).toBeTruthy();
    expect(
      screen.queryByText(/2 .*(не одобрен|пропущен)|не одобрен\S*:? 2|мест/i),
      "две заявки остались без решения, а сообщение говорит только об одобренной",
    ).toBeTruthy();
  });
});

describe("T5. Доступ без прав", () => {
  it("администратор контента без раздела «Заявки»: 403 показан как ошибка, а не как пустой список", async () => {
    world.addParticipation(event.id, ira.id);
    open(phpUser(101, { role: "Admin", adminSections: ["news"] }));

    await settled();
    expect(screen.getByText("Не удалось загрузить заявки")).toBeTruthy();
    expect(screen.queryByText(/Нет заявок|Заявки не найдены/)).toBeNull();
  });

  it("волонтёр открыл /admin/participations по прямой ссылке: 403, заявки не раскрыты", async () => {
    world.addParticipation(event.id, ira.id);
    open(petr);

    await settled();
    expect(screen.queryByText("Ирина Иванова")).toBeNull();
    expect(screen.queryByText(ira.email)).toBeNull();
    expect(screen.queryByText(/Нет заявок|Заявки не найдены/)).toBeNull();
  });

  it("права сняли, пока страница открыта: одобрение получает 403, администратор видит отказ, в базе без изменений", async () => {
    const row = world.addParticipation(event.id, ira.id);
    open(admin);
    await settled();
    admin.adminSections = ["news"]; // системный администратор сделал его администратором контента

    fireEvent.click(within(rowOf("Ирина Иванова")).getByRole("button", { name: "Одобрить" }));
    approveInModal();

    expect(await screen.findByText("У вас нет прав на это действие.")).toBeTruthy();
    expect(screen.queryByText("Заявка одобрена")).toBeNull();
    expect(world.participations.find(p => p.id === row.id)!.status).toBe("Pending");
    expect(event.approvedCount).toBe(0);
  });
});
