import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { InvitationPage } from "./InvitationPage";
import { FakeServer, type RouteResult } from "../../test/fakeServer";
import { PhpWorld, php401, php500, phpError, phpEvent, phpUser, type PhpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * QA PR #6: страница приглашения /invitations/:id на «грязных» данных и сбоях.
 * Сервер — модель PHP (API PR #1): InvitationController (GET, /accept, /decline) и EventTasksController
 * (GET /api/events/{id}/tasks → DbalCoordinationReadModel::publicTasks). Проверяется то, что видит человек,
 * и что записано «в базе» модели: статус приглашения, участие, кто на какой задаче.
 */

type Task = {
  id: string; title: string; description: string | null; direction: string | null; city: string | null; district: string | null;
  startsAt: string | null; dueAt: string | null; status: "Published" | "InProgress" | "Completed"; teamName: string | null;
  volunteersNeeded: number | null; assigned: number; freeSeats: number | null;
};
const task = (n: number, over: Partial<Task> = {}): Task => ({
  id: `0f${n.toString(16).padStart(6, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`, title: `Задача ${n}`,
  description: null, direction: null, city: null, district: null, startsAt: null, dueAt: null, status: "Published",
  teamName: null, volunteersNeeded: null, assigned: 0, freeSeats: null, ...over,
});

const INVITATION_ID = "0e100000-0000-4000-8000-000000000001";
let server: FakeServer;
let world: PhpWorld;
let me: PhpUser;
let state: { status: "Pending" | "Accepted" | "Declined"; wishedTaskIds: string[] | null; participant: boolean; assigned: string[] };
let tasks: Task[];
let tasksFault: RouteResult | null;
let acceptFault: RouteResult | null;
let acceptCalls: number;
const event = phpEvent(1, { title: "Уборка берега" });

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  world = new PhpWorld(server);
  me = phpUser(5);
  world.events = [event];
  world.signIn(me);
  state = { status: "Pending", wishedTaskIds: [], participant: false, assigned: [] };
  tasks = [task(1), task(2, { volunteersNeeded: 1, assigned: 1, freeSeats: 0 })];
  tasksFault = null;
  acceptFault = null;
  acceptCalls = 0;

  const authed = (auth?: string) => auth === `Bearer ${server.validAccess}`;
  server.routes.set("GET /api/invitations/:id", ({ path, authorization }) => {
    if (!authed(authorization)) return php401;
    if (path.id !== INVITATION_ID) return phpError(404, "Приглашение не найдено.", "NotFound");
    return { status: 200, data: { id: INVITATION_ID, status: state.status, eventId: event.id, eventTitle: event.title, invitedByName: "Организаторова Ольга", createdAt: "2026-12-20T10:00:00+00:00", wishedTaskIds: state.wishedTaskIds } };
  });
  server.routes.set("GET /api/events/:id/tasks", () => tasksFault ?? { status: 200, data: { tasks, bring: [] } });
  server.routes.set("POST /api/invitations/:id/accept", async ({ authorization, body }) => {
    acceptCalls++;
    if (!authed(authorization)) return php401;
    await new Promise(r => setTimeout(r, 30)); // сеть: второй клик успевает прийти, пока первый в пути
    if (acceptFault) return acceptFault;
    if (state.status === "Accepted") return phpError(400, "Приглашение уже принято.", "Domain");
    const ids = ((body as { taskIds?: string[] })?.taskIds ?? []);
    state.status = "Accepted"; state.participant = true; state.wishedTaskIds = ids;
    state.assigned = ids.filter(id => tasks.some(t => t.id === id && t.freeSeats !== 0));
    return { status: 200, data: { assignedTaskIds: state.assigned } };
  });
  server.routes.set("POST /api/invitations/:id/decline", () => {
    if (state.status !== "Pending") return phpError(400, "Ответить отказом можно только на новое приглашение.", "Domain");
    state.status = "Declined";
    return { status: 204 };
  });
});

const open = (id = INVITATION_ID) => renderRoutes([
  { path: "/invitations/:id", element: <InvitationPage /> },
  { path: "/events/:id", element: <p>Страница мероприятия</p> },
], [`/invitations/${id}`]);

describe("InvitationPage: сбои загрузки", () => {
  it("список задач не загрузился (500) — человек видит, что задачи не загрузились, а не страницу без задач", async () => {
    tasksFault = php500;
    open();

    expect(await screen.findByRole("heading", { name: "Уборка берега" })).toBeTruthy();
    // Сейчас: .catch(() => ({ tasks: [] })) — блок задач молча пропадает, человек принимает приглашение без задач,
    // не зная, что они есть (FE-6: «ошибка под пустоту»).
    expect(screen.getByText(/задачи не загрузились|не удалось загрузить задачи/i)).toBeTruthy();
  });

  it("сам ответ на приглашение 500 — сообщение о сбое с «Повторить», а не «приглашение не найдено»", async () => {
    server.routes.set("GET /api/invitations/:id", () => php500);
    open();

    expect(await screen.findByRole("button", { name: /Повторить/ })).toBeTruthy();
    expect(screen.queryByText(/не найдено/i)).toBeNull();
  });

  it("чужое или несуществующее приглашение (404) — «не найдено», кнопок ответа нет", async () => {
    open("0e100000-0000-4000-8000-0000000000ff");

    expect(await screen.findByText(/Приглашение не найдено/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Принять приглашение" })).toBeNull();
  });

  it("таймаут при загрузке — сообщение о сбое, не вечная загрузка", async () => {
    server.routes.set("GET /api/invitations/:id", () => "timeout");
    open();

    expect(await screen.findByRole("button", { name: /Повторить/ })).toBeTruthy();
  });
});

describe("InvitationPage: грязные данные", () => {
  it("wishedTaskIds: null от сервера — страница работает, принять можно", async () => {
    state.wishedTaskIds = null;
    open();

    fireEvent.click(await screen.findByRole("button", { name: "Принять приглашение" }));
    await waitFor(() => expect(state.status).toBe("Accepted"));
    expect(await screen.findByText("Страница мероприятия")).toBeTruthy();
  });

  it("у задачи все необязательные поля null — показывается название, без «null»", async () => {
    tasks = [task(1, { title: "Раздать воду" })];
    open();

    expect(await screen.findByText("Раздать воду")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/null|undefined|NaN/);
  });

  it("0 задач — блока выбора нет, принять можно без задач", async () => {
    tasks = [];
    open();

    fireEvent.click(await screen.findByRole("button", { name: "Принять приглашение" }));
    await waitFor(() => expect(state.status).toBe("Accepted"));
    expect(screen.queryByText(/Какие задачи вы готовы выполнять/)).toBeNull();
    expect(state.assigned).toEqual([]);
  });

  it("200 задач — все показаны; заполненная недоступна для выбора", async () => {
    tasks = Array.from({ length: 200 }, (_, i) => task(i + 1, i === 199 ? { volunteersNeeded: 1, assigned: 1, freeSeats: 0 } : {}));
    open();

    await screen.findByText("Задача 1");
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.length).toBe(200);
    expect(boxes[199].disabled).toBe(true);
  });
});

describe("InvitationPage: ответы", () => {
  it("двойной клик «Принять» — один запрос, одно участие, человек попадает на выбранную задачу", async () => {
    open();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Задача 1/ }));
    const button = screen.getByRole("button", { name: "Принять приглашение" });
    fireEvent.click(button);
    fireEvent.click(button);

    await screen.findByText("Страница мероприятия");
    expect(acceptCalls).toBe(1);
    expect(state.assigned).toEqual([tasks[0].id]);
  });

  it("мероприятие заполнено (409) — понятная ошибка, человек остаётся на странице и может повторить", async () => {
    acceptFault = phpError(409, "Все места на мероприятие заняты.", "EventFull");
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Принять приглашение" }));

    expect(await screen.findByText("Все места на мероприятие заняты.")).toBeTruthy();
    expect(state.status).toBe("Pending");
    expect((screen.getByRole("button", { name: "Принять приглашение" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("таймаут при «Принять» — не сообщение об успехе и не переход на мероприятие", async () => {
    acceptFault = "timeout";
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Принять приглашение" }));

    await waitFor(() => expect(acceptCalls).toBe(1));
    await new Promise(r => setTimeout(r, 80));
    expect(screen.queryByText("Страница мероприятия")).toBeNull();
    expect(screen.queryByText("Вы участник мероприятия")).toBeNull();
  });

  it("сессия истекла (401 при ответе, refresh отклонён) — ничего не принято", async () => {
    server.refreshMode = "reject401";
    open();
    await screen.findByRole("button", { name: "Принять приглашение" });
    server.validAccess = "expired";
    fireEvent.click(screen.getByRole("button", { name: "Принять приглашение" }));

    await waitFor(() => expect(acceptCalls).toBeGreaterThan(0));
    await new Promise(r => setTimeout(r, 80));
    expect(state.status).toBe("Pending");
    expect(screen.queryByText("Страница мероприятия")).toBeNull();
  });

  it("отклонить → статус «Отклонено» на экране и в базе; «Отклонить» больше не предлагается, «Принять» — да", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Отклонить" }));

    expect(await screen.findByText(/Вы отклонили приглашение/)).toBeTruthy();
    expect(state.status).toBe("Declined");
    expect(screen.queryByRole("button", { name: "Отклонить" })).toBeNull();
    expect(screen.getByRole("button", { name: "Принять приглашение" })).toBeTruthy();
  });
});
