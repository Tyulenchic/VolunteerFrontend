import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { coordinationApi } from "../../api/coordination";
import { invitationsApi } from "../../api/invitations";
import { organizerApi } from "../../api/organizer";
import { ConfirmProvider } from "../../components/ui/ConfirmDialog";
import { NotificationProvider } from "../../context/NotificationContext";
import type { Board, CoordinationEvent, HelpRequest, ReportData } from "../../types/coordination";
import { CoordinationPage } from "./CoordinationPage";
import { HelpRequestsDeskPage } from "./HelpRequestsDeskPage";
import { ReportsPage } from "./ReportsPage";

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ isAdmin: false, isOrganizer: true, user: { id: "o1" } }) }));

const event: CoordinationEvent = {
  id: "e1", title: "Уборка берега", status: "Published", startsAt: "2026-06-02T10:00:00Z", endsAt: "2026-06-02T14:00:00Z",
  organizationId: "org1", organizationName: "Добрые руки", participants: 2, teams: 0, tasks: 1, pendingReviews: 1, openNeeds: 0,
};

const board: Board = {
  event: { id: "e1", title: "Уборка берега", status: "Published", startsAt: event.startsAt, endsAt: event.endsAt, location: "Набережная", organizationId: "org1", organizationName: "Добрые руки", editable: true },
  participants: [
    { userId: "u1", name: "Аннина Анна", status: "Approved", hours: 0 },
    { userId: "u2", name: "Борисов Борис", status: "Approved", hours: 0 },
  ],
  people: [{ id: "u1", name: "Аннина Анна" }],
  teams: [],
  tasks: [{
    id: "t1", title: "Собрать мусор", description: null, direction: "Экология", teamId: null, teamName: null, responsibleId: null, responsibleName: null,
    dueAt: null, status: "Assigned", overdue: false, city: "Тирасполь", district: "Слободзейский район",
    taskStatus: "Published", volunteersNeeded: null, freeSeats: null, overLimit: false,
    assignments: [{ id: "a1", userId: "u1", userName: "Аннина Анна", status: "Assigned", reportedHours: null, confirmedHours: null, report: null, reviewComment: null, submittedAt: null, reviewedAt: null }],
  }],
  needs: [{ id: "n1", name: "Мешки", unit: "шт", quantityNeeded: 100, quantityReceived: 40, status: "Partial", note: null, responsibleId: null, responsibleName: null }],
};

const wrap = (node: React.ReactNode) => render(<NotificationProvider><ConfirmProvider><MemoryRouter>{node}</MemoryRouter></ConfirmProvider></NotificationProvider>);

beforeEach(() => {
  cleanup();
  vi.spyOn(organizerApi, "summary").mockResolvedValue({ organizations: [{ id: "org1", name: "Добрые руки" }], pendingMembershipApplications: 0, pendingParticipations: 0, unreadNotifications: 0 } as never);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("CoordinationPage", () => {
  beforeEach(() => {
    vi.spyOn(coordinationApi, "events").mockResolvedValue({ items: [event], totalCount: 1, skip: 0, take: 100 });
    vi.spyOn(coordinationApi, "board").mockResolvedValue(board);
  });

  it("shows the task with its status, place and assignees, without hours", async () => {
    wrap(<CoordinationPage />);
    expect(await screen.findByRole("heading", { name: "Собрать мусор" })).toBeTruthy();
    expect(screen.getByText("Опубликована")).toBeTruthy();
    expect(screen.getByText(/Тирасполь, Слободзейский район/)).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Исполнители задачи Собрать мусор" })).getByText("Аннина Анна")).toBeTruthy();
    expect(screen.queryByText(/часов|часы|засчитан|Принять часы/)).toBeNull();
    expect(coordinationApi.board).toHaveBeenCalledWith("e1");
  });

  it("moves the task by its status buttons", async () => {
    const move = vi.spyOn(coordinationApi, "taskStatus").mockResolvedValue();
    wrap(<CoordinationPage />);
    const group = await screen.findByRole("group", { name: "Статус задачи: Собрать мусор" });
    expect(within(group).getAllByRole("button").map(b => b.textContent)).toEqual(["Начать", "Выполнена", "В черновик", "Отменить"]);
    fireEvent.click(within(group).getByRole("button", { name: "Выполнена" }));
    await waitFor(() => expect(move).toHaveBeenCalledWith("t1", "Completed"));
  });

  it("creates a task with the chosen assignees", async () => {
    const create = vi.spyOn(coordinationApi, "createTask").mockResolvedValue();
    wrap(<CoordinationPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Новая задача/ }));

    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Название задачи"), { target: { value: "  Раздать воду  " } });
    fireEvent.click(within(dialog).getByLabelText("Борисов Борис"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => expect(create).toHaveBeenCalledWith("e1", expect.objectContaining({ title: "Раздать воду", assigneeIds: ["u2"], dueAt: null, teamId: null, status: "Draft" })));
  });

  it("invites the chosen people and shows what participants would like to do", async () => {
    vi.spyOn(coordinationApi, "board").mockResolvedValue({
      ...board,
      event: { ...board.event, endsAt: "2099-01-01T10:00:00Z" },
      participants: [{ ...board.participants[0], wishedTaskIds: ["t1", "gone"] }, board.participants[1]],
    });
    const candidates = vi.spyOn(invitationsApi, "candidates").mockResolvedValue({
      items: [
        { id: "u3", name: "Галина Галя", email: "g@example.test", state: null },
        { id: "u1", name: "Аннина Анна", email: "a@example.test", state: "participant" },
      ],
      totalCount: 2, skip: 0, take: 30,
    });
    const invite = vi.spyOn(invitationsApi, "invite").mockResolvedValue(1);
    wrap(<CoordinationPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Участники (2)" }));
    expect(screen.getByText("Хочет выполнять: Собрать мусор")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Пригласить/ }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(candidates).toHaveBeenCalledWith("e1", expect.objectContaining({ skip: 0, take: 30 })));
    expect((within(dialog).getByRole("checkbox", { name: /Аннина Анна/ }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(await within(dialog).findByRole("checkbox", { name: /Галина Галя/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Пригласить (1)" }));
    await waitFor(() => expect(invite).toHaveBeenCalledWith("e1", ["u3"]));
  });

  it("does not save a task whose dates fall too far from the event", async () => {
    const create = vi.spyOn(coordinationApi, "createTask").mockResolvedValue();
    wrap(<CoordinationPage />);
    fireEvent.click(await screen.findByRole("button", { name: /Новая задача/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Название задачи"), { target: { value: "Убрать после" } });
    // The event runs 2 June 13:00–17:00 Tiraspol time: a task may end up to 9 June 17:00.
    fireEvent.change(within(dialog).getByLabelText("Окончание (срок)"), { target: { value: "2026-06-09T18:00" } });
    expect(within(dialog).getByRole("alert").textContent).toMatch(/Окончание задачи должно быть не раньше чем за 30 дней/);
    expect((within(dialog).getByRole("button", { name: "Сохранить" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText("Начало"), { target: { value: "2026-06-02T13:30" } });
    fireEvent.change(within(dialog).getByLabelText("Окончание (срок)"), { target: { value: "2026-06-02T16:00" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => expect(create).toHaveBeenCalledWith("e1", expect.objectContaining({ startsAt: "2026-06-02T10:30:00.000Z", dueAt: "2026-06-02T13:00:00.000Z" })));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("shows how much of a resource has been received", async () => {
    wrap(<CoordinationPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Ресурсы (1)" }));
    expect(screen.getByText(/Получено 40 из 100 шт/)).toBeTruthy();
    expect(screen.getByText("Частично")).toBeTruthy();
  });

  it("offers no changes for a cancelled event", async () => {
    vi.spyOn(coordinationApi, "board").mockResolvedValue({ ...board, event: { ...board.event, status: "Cancelled", editable: false } });
    wrap(<CoordinationPage />);
    expect(await screen.findByText(/изменения недоступны/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Новая задача/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Принять часы" })).toBeNull();
  });
});

const request: HelpRequest = {
  id: "h1", title: "Привезти продукты", description: "Не могу выйти.", category: "Food", city: "Тирасполь", address: null, contactName: null, contactPhone: null,
  contactEmail: null, fromGuest: false, canEmail: true, contactsHidden: true, neededBy: null, status: "New", organizationId: null, organizationName: null, responsibleId: null, responsibleName: null,
  eventId: null, eventTitle: null, resolutionComment: null, createdAt: "2026-06-01T12:00:00Z", closedAt: null,
};

describe("HelpRequestsDeskPage", () => {
  it("keeps contacts of a new request hidden and takes it for the organizer's organization", async () => {
    vi.spyOn(coordinationApi, "helpRequests").mockResolvedValue({ items: [request], totalCount: 1, skip: 0, take: 20 });
    const accept = vi.spyOn(coordinationApi, "acceptHelpRequest").mockResolvedValue();
    wrap(<HelpRequestsDeskPage />);

    expect(await screen.findByText(/Контакты скрыты/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Отклонить" }), "an organizer cannot refuse a request nobody took").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Взять заявку" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: "Добрые руки" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Взять" }));

    await waitFor(() => expect(accept).toHaveBeenCalledWith("h1", "org1"));
  });

  it("demands a reason before refusing a request in work", async () => {
    vi.spyOn(coordinationApi, "helpRequests").mockResolvedValue({ items: [{ ...request, status: "InProgress", contactsHidden: false, contactName: "Мария", contactPhone: "12345" }], totalCount: 1, skip: 0, take: 20 });
    const change = vi.spyOn(coordinationApi, "helpRequestStatus").mockResolvedValue();
    wrap(<HelpRequestsDeskPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Отклонить" }));
    const dialog = await screen.findByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "Отклонить" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Причина отказа/), { target: { value: "Нет машины" } });
    fireEvent.click(submit);

    await waitFor(() => expect(change).toHaveBeenCalledWith("h1", "Rejected", "Нет машины"));
  });
});

describe("HelpRequestsDeskPage: counters on the status tabs", () => {
  it("shows how many requests each status has and refreshes them after a change", async () => {
    const inWork: HelpRequest = { ...request, status: "InProgress", contactsHidden: false, contactName: "Мария", contactPhone: "12345" };
    const list = vi.spyOn(coordinationApi, "helpRequests")
      .mockResolvedValueOnce({ items: [inWork], totalCount: 1, skip: 0, take: 20, statusCounts: { All: 5, New: 3, InProgress: 2, Completed: 0 } })
      .mockResolvedValue({ items: [], totalCount: 0, skip: 0, take: 20, statusCounts: { All: 5, New: 3, InProgress: 1, Completed: 1 } });
    vi.spyOn(coordinationApi, "helpRequestStatus").mockResolvedValue();
    wrap(<HelpRequestsDeskPage />);

    const tabs = await screen.findByRole("group", { name: "Статус заявки" });
    expect(await within(tabs).findByTitle("Заявок «Новая»: 3")).toBeTruthy();
    expect(within(tabs).getByTitle("Всего заявок: 5")).toBeTruthy();
    expect(within(tabs).getByTitle("Заявок «Выполняется»: 2")).toBeTruthy();
    expect(within(tabs).queryByTitle(/Заявок «Выполнена»/), "zero is not shown").toBeNull();

    fireEvent.click(within(screen.getByRole("list")).getByRole("button", { name: "Выполнена" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Отметить выполненной" }));

    expect(await within(tabs).findByTitle("Заявок «Выполнена»: 1")).toBeTruthy();
    expect(within(tabs).getByTitle("Заявок «Выполняется»: 1")).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });
});

describe("HelpRequestsDeskPage: refusing and ignoring", () => {
  const inWork: HelpRequest = { ...request, status: "InProgress", contactsHidden: false, contactName: "Мария", contactPhone: "12345" };

  it("shows the letter a guest will get, or the words to say by phone", async () => {
    vi.spyOn(coordinationApi, "helpRequests").mockResolvedValue({ items: [{ ...inWork, fromGuest: true, canEmail: false }], totalCount: 1, skip: 0, take: 20 });
    wrap(<HelpRequestsDeskPage />);
    expect(await screen.findByText("Без регистрации")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Отклонить" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Причина отказа/), { target: { value: "Нет машины" } });
    const letter = within(dialog).getByRole("region", { name: "Ответ автору" });
    expect(letter.textContent).toContain("Письмо отправить некуда");
    expect(letter.textContent).toContain("ваша заявка на помощь от");
    expect(letter.textContent).toContain("Причина: Нет машины");
    expect(letter.textContent).toContain("12345");
  });

  it("ignores a request only after a confirmation", async () => {
    vi.spyOn(coordinationApi, "helpRequests").mockResolvedValue({ items: [inWork], totalCount: 1, skip: 0, take: 20 });
    const change = vi.spyOn(coordinationApi, "helpRequestStatus").mockResolvedValue();
    wrap(<HelpRequestsDeskPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Игнорировать" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("ничего не отправится");
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Игнорировать" }));

    await waitFor(() => expect(change).toHaveBeenCalledWith("h1", "Ignored", ""));
  });
});

const report: ReportData = {
  events: { total: 3, published: 1, completed: 2, cancelled: 0 }, applications: { total: 9, accepted: 7, attended: 5 }, volunteers: 6,
  tasks: { total: 4, done: 3, overdue: 1 }, hours: { confirmed: 12.5, pending: 2 }, resources: { total: 2, fulfilled: 1 },
  helpRequests: { total: 2, new: 1, accepted: 0, inProgress: 0, completed: 1, rejected: 0, cancelled: 0, ignored: 0 },
  byEvent: [], byVolunteer: [{ userId: "u1", name: "Аннина Анна", events: 2, attended: 1, tasksDone: 3, hours: 12.5 }], byDirection: [],
};

describe("ReportsPage", () => {
  it("shows totals, filters by period and exports with the same filter", async () => {
    const load = vi.spyOn(coordinationApi, "report").mockResolvedValue(report);
    const exported = vi.spyOn(coordinationApi, "exportReport").mockResolvedValue();
    wrap(<ReportsPage />);

    expect(await screen.findByText("3 из 4")).toBeTruthy();
    expect(within(screen.getByRole("table", { name: "По волонтёрам" })).getByText("Аннина Анна")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "2026-06-01" } });
    await waitFor(() => expect(load).toHaveBeenLastCalledWith({ from: "2026-06-01" }));
    fireEvent.click(screen.getByRole("button", { name: /Excel/ }));
    await waitFor(() => expect(exported).toHaveBeenCalledWith("xlsx", { from: "2026-06-01" }));
  });

  it("refuses a period that ends before it starts", async () => {
    const load = vi.spyOn(coordinationApi, "report").mockResolvedValue(report);
    wrap(<ReportsPage />);
    await screen.findByText("3 из 4");
    fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "2026-06-10" } });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    fireEvent.change(screen.getByLabelText("По дату"), { target: { value: "2026-06-01" } });
    expect(screen.getByRole("alert").textContent).toMatch(/раньше его конца/);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
