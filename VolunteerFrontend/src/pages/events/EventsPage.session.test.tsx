import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { EventsPage } from "./EventsPage";
import { AdminParticipationsPage } from "../admin/AdminParticipationsPage";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, phpEvent, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";
import { getRefreshToken } from "../../auth/session";

/**
 * T6. Сессия истекла посреди работы. Access-токен перестаёт приниматься сервером уже после загрузки страницы.
 * Обновление токена — настоящий путь apiClient → /api/auth/refresh (FakeServer ротирует пару, старый refresh больше не действует).
 * Проверяется: действие выполнено ровно один раз (в «базе»), пользователь видит итог, а не молчаливый сбой.
 */

let server: FakeServer;
let world: PhpWorld;
const volunteer = phpUser(1);
const admin = phpUser(100, { role: "Admin", firstName: "Ольга", lastName: "Админ" });
const event = phpEvent(1, { title: "Уборка набережной", maxParticipants: 5 });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.events = [event];
  event.approvedCount = 0;
});

/** Сервер перестал принимать текущий access-токен (истёк срок), refresh-токен ещё действует. */
const expireAccessToken = () => { server.validAccess = "A-expired-on-server"; };

const openAfisha = async () => {
  world.signIn(volunteer);
  renderRoutes([{ path: "/events", element: <EventsPage /> }, { path: "/login", element: <p>Страница входа</p> }], ["/events"]);
  return screen.findByRole("button", { name: /Подать заявку/ }, { timeout: 3000 });
};
const ticketButton = () => screen.queryByRole("button", { name: /Подать заявку|Заявка подана/ });

describe("T6. Истёк access-токен", () => {
  it("подача заявки: тихий refresh, заявка создана один раз, кнопка «Заявка подана»", async () => {
    const button = await openAfisha();
    expireAccessToken();

    fireEvent.click(button);

    await waitFor(() => expect(ticketButton()?.textContent).toContain("Заявка подана"));
    expect(world.rowsOf(event.id, volunteer.id)).toHaveLength(1);
    expect(server.refreshCalls).toHaveLength(1);
    expect(screen.queryByText(/Сессия истекла|Войдите/i)).toBeNull();
  });

  it("одобрение в админке: тихий refresh, место занято один раз (approvedCount = 1)", async () => {
    const row = world.addParticipation(event.id, volunteer.id);
    world.users.push(volunteer);
    world.signIn(admin);
    renderRoutes([{ path: "/admin/participations", element: <ConfirmProvider><AdminParticipationsPage /></ConfirmProvider> }], ["/admin/participations"]);
    const name = `${volunteer.firstName} ${volunteer.lastName}`;
    const tr = (await screen.findAllByText(name, {}, { timeout: 3000 }))[0].closest("tr")!;
    expireAccessToken();

    fireEvent.click(within(tr).getByRole("button", { name: "Одобрить" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Одобрить" }));

    expect(await screen.findByText("Заявка одобрена")).toBeTruthy();
    expect(world.participations.find(p => p.id === row.id)!.status).toBe("Approved");
    expect(event.approvedCount).toBe(1);
  });
});

describe("T6. Сессия отозвана (refresh-токен недействителен)", () => {
  it("подача заявки: заявки нет в базе, пользователь видит, что нужно войти снова", async () => {
    const button = await openAfisha();
    expireAccessToken();
    server.refreshMode = "reject401";

    fireEvent.click(button);

    await waitFor(() => expect(getRefreshToken()).toBeNull()); // сессия очищена
    expect(world.rowsOf(event.id)).toHaveLength(0);
    expect(await screen.findByText(/войдите|Страница входа|Сессия истекла/i)).toBeTruthy();
    expect(ticketButton()?.textContent ?? "").not.toContain("Заявка подана");
  });
});
