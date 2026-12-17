import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { EventsPage } from "./EventsPage";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, phpEvent, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * T4. Повторные действия на афише: двойной клик, таймаут после записи, занятые места.
 * Сервер — модель PHP ParticipationService::apply (уникальная заявка на (мероприятие, пользователь), EventFull, 409).
 * Проверяется «база» (world.participations) и то, что видит волонтёр: надпись на кнопке и сообщения.
 */

let server: FakeServer;
let world: PhpWorld;
const volunteer = phpUser(1);
const event = phpEvent(1, { title: "Уборка набережной", maxParticipants: 10 });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.events = [event];
  world.signIn(volunteer);
});

const openAfisha = async () => {
  renderRoutes([{ path: "/events", element: <EventsPage /> }, { path: "/login", element: <p>Страница входа</p> }], ["/events"]);
  return screen.findByRole("button", { name: /Подать заявку|Заявка подана/ }, { timeout: 3000 });
};
const ticketButton = () => screen.getByRole("button", { name: /Подать заявку|Заявка подана|Набор закрыт/ });

describe("T4. Повторная подача заявки", () => {
  it("двойной клик по «Подать заявку» создаёт одну заявку, а не две", async () => {
    const button = await openAfisha();

    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(ticketButton().textContent).toContain("Заявка подана"));
    expect(world.rowsOf(event.id, volunteer.id)).toHaveLength(1);
    expect(world.rowsOf(event.id, volunteer.id)[0].status).toBe("Pending");
    expect(screen.queryByText(/уже подали заявку/)).toBeNull(); // второй клик не дошёл до сервера и не дал 409
  });

  it("таймаут после того, как сервер сохранил заявку: повторный клик показывает «Заявка подана», а не ошибку", async () => {
    let first = true;
    world.intercept.apply = () => (first ? ((first = false), "timeout") : undefined); // заявка записана, ответ потерян
    const button = await openAfisha();

    fireEvent.click(button);
    await waitFor(() => expect(world.rowsOf(event.id, volunteer.id)).toHaveLength(1));
    await waitFor(() => expect((ticketButton() as HTMLButtonElement).disabled).toBe(false));

    fireEvent.click(ticketButton()); // волонтёр пробует ещё раз; сервер отвечает 409 AlreadyParticipating

    await waitFor(() => expect(screen.queryAllByText(/уже подали заявку|Заявка подана/).length).toBeGreaterThan(0));
    expect(world.rowsOf(event.id, volunteer.id), "в базе одна заявка").toHaveLength(1);
    expect(ticketButton().textContent, "заявка в базе есть, а кнопка предлагает подать её снова").toContain("Заявка подана");
  });

  it("мест нет (409 EventFull): понятное сообщение, кнопка не делает вид, что заявка принята, в базе пусто", async () => {
    event.maxParticipants = 3;
    event.approvedCount = 3;
    // список получен, когда одно место ещё было: на экране кнопка активна
    world.events = [{ ...event, approvedCount: 2 }];
    const button = await openAfisha();
    world.events = [event]; // к моменту клика место заняли

    fireEvent.click(button);

    expect(await screen.findByText("Мероприятие заполнено — все места заняты.")).toBeTruthy();
    expect(ticketButton().textContent).not.toContain("Заявка подана");
    expect(world.rowsOf(event.id)).toHaveLength(0);
  });
});
