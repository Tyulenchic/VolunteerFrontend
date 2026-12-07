import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { myCoordinationApi } from "../../api/coordination";
import { NotificationProvider } from "../../context/NotificationContext";
import type { MyWork } from "../../types/coordination";
import { notificationTarget } from "../../utils/notifications";
import { parseHours } from "../../utils/coordination";
import { MyTasksPage } from "../my/MyTasksPage";
import { HelpPage } from "./HelpPage";

let signedIn = true;
vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: signedIn ? { id: "u1" } : null, loading: false }) }));

const wrap = (node: React.ReactNode) => render(<NotificationProvider><MemoryRouter>{node}</MemoryRouter></NotificationProvider>);

beforeEach(() => { cleanup(); signedIn = true; });
afterEach(() => { vi.restoreAllMocks(); });

describe("HelpPage", () => {
  const fill = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("lets a guest ask for help without registering and says what happens next", async () => {
    signedIn = false;
    const list = vi.spyOn(myCoordinationApi, "helpRequests");
    const create = vi.spyOn(myCoordinationApi, "createHelpRequest").mockResolvedValue({} as never);
    wrap(<HelpPage />);
    expect(screen.getByRole("link", { name: "Войти" })).toBeTruthy();

    fill("Какая нужна помощь", "Привезти продукты");
    fill("Подробности", "Не могу выйти из дома");
    fill("Город или село", "Тирасполь");
    fill("Контактное лицо", "Мария");
    fill("Телефон", "+373 777 12345");
    fill(/E-mail/, "не адрес");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Отправить заявку" }));
    expect(screen.getByText("Проверьте адрес электронной почты.")).toBeTruthy();
    fill(/E-mail/, " guest@example.test ");
    fireEvent.click(screen.getByRole("button", { name: "Отправить заявку" }));

    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ contactEmail: "guest@example.test", consent: true })));
    expect(await screen.findByText(/напишем на вашу почту/)).toBeTruthy();
    expect(list, "a guest has no list of own requests").not.toHaveBeenCalled();
  });

  it("checks the form before sending it", async () => {
    vi.spyOn(myCoordinationApi, "helpRequests").mockResolvedValue({ items: [], totalCount: 0, skip: 0, take: 100 });
    const create = vi.spyOn(myCoordinationApi, "createHelpRequest");
    wrap(<HelpPage />);
    await screen.findByText("Заявок пока нет");

    fireEvent.click(screen.getByRole("button", { name: "Отправить заявку" }));

    expect(screen.getByText("Укажите город или село.")).toBeTruthy();
    expect(screen.getByText(/Без согласия/)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("sends a filled request with empty optional fields as null", async () => {
    vi.spyOn(myCoordinationApi, "helpRequests").mockResolvedValue({ items: [], totalCount: 0, skip: 0, take: 100 });
    const create = vi.spyOn(myCoordinationApi, "createHelpRequest").mockResolvedValue({} as never);
    wrap(<HelpPage />);
    await screen.findByText("Заявок пока нет");

    fill("Какая нужна помощь", "Привезти продукты");
    fill("Подробности", "Не могу выйти из дома");
    fill("Город или село", "Тирасполь");
    fill("Контактное лицо", "Мария");
    fill("Телефон", "+373 777 12345");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Отправить заявку" }));

    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ title: "Привезти продукты", address: null, neededBy: null, consent: true, category: "Household" })));
  });
});

const work: MyWork = {
  confirmedHours: 4, pendingHours: 0, teams: [{ id: "tm", name: "Склад", direction: null, eventId: "e1", eventTitle: "Сбор вещей", isLeader: true, leaderName: "Аннина Анна", members: ["Аннина Анна"] }],
  tasks: [{
    id: "a1", taskId: "t1", title: "Разобрать вещи", description: null, direction: null, dueAt: null, overdue: false, teamName: null, responsibleName: null,
    eventId: "e1", eventTitle: "Сбор вещей", eventStartsAt: "2026-06-02T10:00:00Z", open: true, status: "Assigned", reportedHours: null, confirmedHours: null,
    report: null, reviewComment: null, submittedAt: null, reviewedAt: null,
  }],
};

describe("MyTasksPage", () => {
  it("shows hours and teams, and sends a report with the time spent", async () => {
    vi.spyOn(myCoordinationApi, "work").mockResolvedValue(work);
    const submit = vi.spyOn(myCoordinationApi, "submit").mockResolvedValue();
    wrap(<MyTasksPage />);

    expect(await screen.findByText("4 ч")).toBeTruthy();
    expect(screen.getByText("Вы — ответственный за команду.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Отчитаться" }));
    const dialog = await screen.findByRole("dialog");
    const send = within(dialog).getByRole("button", { name: "Отправить" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Отработано часов"), { target: { value: "2,5" } });
    fireEvent.click(send);

    await waitFor(() => expect(submit).toHaveBeenCalledWith("a1", 2.5, ""));
  });
});

describe("coordination helpers", () => {
  it("reads hours with a comma or a dot and refuses the rest", () => {
    expect(parseHours("2,5")).toBe(2.5);
    expect(parseHours(" 3 ")).toBe(3);
    for (const bad of ["", "0", "-1", "201", "два", "1,2,3"]) expect(parseHours(bad), bad).toBeNull();
  });

  it("leads a notification to the page of the person's role", () => {
    const n = (type: string, data: object) => ({ type, data: JSON.stringify(data) });
    const volunteer = { isAdmin: false, isOrganizer: false };
    const organizer = { isAdmin: false, isOrganizer: true };
    expect(notificationTarget(n("TaskAssigned", { eventId: "e1", taskId: "t1" }), volunteer)).toBe("/my-tasks");
    expect(notificationTarget(n("TaskSubmitted", { eventId: "e1" }), organizer)).toBe("/organizer/coordination?eventId=e1");
    expect(notificationTarget(n("HelpRequestCreated", { helpRequestId: "h1" }), { isAdmin: true, isOrganizer: false })).toBe("/admin/help-requests");
    expect(notificationTarget(n("HelpRequestUpdated", { helpRequestId: "h1" }), volunteer)).toBe("/help");
    expect(notificationTarget(n("EventReminder", { eventId: "e1" }), volunteer)).toBe("/events/e1");
  });
});
