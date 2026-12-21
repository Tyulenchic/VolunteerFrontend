import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NotificationProvider } from "../../context/NotificationContext";
import { AuthProvider } from "../../context/AuthContext";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, phpEvent, phpUser, type PhpEvent } from "../../test/phpBackend";
import { resetEventCategories } from "../../utils/eventCategories";
import { EventFormModal } from "./EventFormModal";

/**
 * QA PR #6: «всё время на сайте — по Тирасполю, где бы ни был компьютер» (src/utils/siteTime.ts).
 * Форма мероприятия показывает начало и окончание по Тирасполю (toDatetimeLocal), значит и сохранять их надо как
 * время Тирасполя. Проверяется то, что ушло на сервер («в базу» PhpWorld), при часовом поясе машины, отличном от
 * Тирасполя: администратор в Москве зимой (UTC+3, а Тирасполь UTC+2) и в Нью-Йорке.
 *
 * Найдено: EventFormModal.tsx:281-282 переводит поле через new Date(formData.startsAt) — по поясу браузера.
 * Итог: время мероприятия сдвигается на разницу поясов, а при каждом «Сохранить» без правок — ещё раз.
 */

const MACHINE_ZONES = ["Europe/Moscow", "America/New_York"] as const;
const originalTz = process.env.TZ;

let server: FakeServer;
let world: PhpWorld;
let saved: { startsAt?: unknown; endsAt?: unknown }[];

beforeAll(() => { resetEventCategories([{ value: "Ecological", label: "Экологическое", builtIn: true }]); });
afterAll(() => { process.env.TZ = originalTz; });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.signIn(phpUser(1, { role: "Admin", adminSections: null }));
  saved = [];
  // EventController::update — PUT /api/events/{id}: тело как у создания; ответ — карточка (EventPresenter::event).
  server.routes.set("PUT /api/events/:id", ({ path, body }) => {
    const e = world.events.find(x => x.id === path.id);
    if (!e) return { status: 404, data: { error: "Мероприятие не найдено.", code: "EventNotFound", traceId: "t" } };
    const b = body as Record<string, string>;
    saved.push({ startsAt: b.startsAt, endsAt: b.endsAt });
    e.startsAt = new Date(b.startsAt).toISOString().replace(/\.\d{3}Z$/, "Z");
    e.endsAt = new Date(b.endsAt).toISOString().replace(/\.\d{3}Z$/, "Z");
    return { status: 200, data: e };
  });
});

const renderForm = (event?: PhpEvent) => render(
  <NotificationProvider>
    <AuthProvider>
      <EventFormModal isOpen onClose={() => {}} onSuccess={() => {}} event={event ? { ...event, approvedCount: 0 } as never : null} />
    </AuthProvider>
  </NotificationProvider>,
);
const field = (name: string) => document.querySelector(`input[name=${name}]`) as HTMLInputElement;

describe.each(MACHINE_ZONES)("EventFormModal: время мероприятия по Тирасполю (пояс машины %s)", (zone) => {
  beforeEach(() => { process.env.TZ = zone; });
  afterAll(() => { process.env.TZ = originalTz; });

  it("новое мероприятие: 15.01.2031 10:00–14:00 по Тирасполю сохраняется как 08:00–12:00 UTC", async () => {
    renderForm();
    fireEvent.change(field("title"), { target: { value: "Зимняя уборка" } });
    fireEvent.change(document.querySelector("textarea[name=description]")!, { target: { value: "Приходите" } });
    fireEvent.change(field("location"), { target: { value: "Тирасполь" } });
    fireEvent.change(field("startsAt"), { target: { value: "2031-01-15T10:00" } });
    fireEvent.change(field("endsAt"), { target: { value: "2031-01-15T14:00" } });
    fireEvent.click(screen.getByLabelText(/Категория/));
    fireEvent.click(await screen.findByRole("option", { name: "Экологическое" }));
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    await waitFor(() => expect(world.events.length).toBe(1));
    expect([world.events[0].startsAt, world.events[0].endsAt]).toEqual(["2031-01-15T08:00:00Z", "2031-01-15T12:00:00Z"]);
  });

  it("правка без изменений не сдвигает время мероприятия", async () => {
    const event = phpEvent(7, { startsAt: "2031-01-15T08:00:00Z", endsAt: "2031-01-15T12:00:00Z" });
    world.events.push(event);
    renderForm(event);

    await waitFor(() => expect(field("endsAt").value).toBe("2031-01-15T14:00"));
    expect(field("startsAt").value).toBe("2031-01-15T10:00"); // показ — по Тирасполю (это работает)
    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    await waitFor(() => expect(saved.length).toBe(1));
    expect(saved[0]).toEqual({ startsAt: "2031-01-15T08:00:00.000Z", endsAt: "2031-01-15T12:00:00.000Z" });
    expect([world.events[0].startsAt, world.events[0].endsAt]).toEqual(["2031-01-15T08:00:00Z", "2031-01-15T12:00:00Z"]);
  });
});

describe("EventFormModal: пустые и неверные даты не уходят на сервер", () => {
  beforeEach(() => { process.env.TZ = "Europe/Chisinau"; });

  it.each([
    ["пустое начало", "", "2031-01-15T14:00", "Укажите дату начала"],
    ["пустое окончание", "2031-01-15T10:00", "", "Укажите дату окончания"],
    ["окончание раньше начала", "2031-01-15T14:00", "2031-01-15T10:00", "Дата окончания должна быть позже даты начала"],
    ["окончание равно началу", "2031-01-15T10:00", "2031-01-15T10:00", "Дата окончания должна быть позже даты начала"],
  ])("%s — ошибка на экране, запроса нет", async (_case, starts, ends, message) => {
    renderForm();
    fireEvent.change(field("title"), { target: { value: "Уборка" } });
    fireEvent.change(document.querySelector("textarea[name=description]")!, { target: { value: "Приходите" } });
    fireEvent.change(field("location"), { target: { value: "Тирасполь" } });
    fireEvent.change(field("startsAt"), { target: { value: starts } });
    fireEvent.change(field("endsAt"), { target: { value: ends } });
    fireEvent.click(screen.getByLabelText(/Категория/));
    fireEvent.click(await screen.findByRole("option", { name: "Экологическое" }));
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    if (starts && ends) expect(await screen.findByText(message)).toBeTruthy();
    // Пустое поле останавливает сам браузер (required): форма не отправляется, поле помечено как незаполненное.
    else expect(field(starts ? "endsAt" : "startsAt").validity.valueMissing).toBe(true);
    await new Promise(r => setTimeout(r, 50));
    expect(server.requestLog.filter(r => r === "POST /api/events")).toEqual([]);
    expect(world.events).toEqual([]);
  });
});
