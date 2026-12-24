import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, type AxiosResponse } from "axios";
import { NotificationProvider } from "../../context/NotificationContext";
import { adminApi } from "../../api/admin";
import { eventsApi } from "../../api/events";
import { organizationsApi } from "../../api/organizations";
import { resetEventCategories } from "../../utils/eventCategories";
import { EventFormModal } from "./EventFormModal";

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ isAdmin: true }) }));

// EventService::ensureTasksFit — отказ, когда срок задачи не подходит к новым датам мероприятия.
const REFUSAL = "Сроки задач выйдут за допустимые пределы новых дат мероприятия (не раньше чем за 30 дней до начала и не позже чем через 7 дней после окончания): «Отчёт». Сначала измените начало и окончание этих задач в разделе «Задачи и команды» или отмените их.";
const HINT = /Сроки задач мероприятия: не раньше чем за 30 дней до начала и не позже чем через 7 дней после окончания/;

const event = {
  id: "e1", title: "Уборка", description: "Приходите", location: "Парк", category: "Ecological", tags: [],
  startsAt: "2031-01-15T08:00:00Z", endsAt: "2031-01-15T12:00:00Z", status: "Published", approvedCount: 0,
};

const renderForm = (edited: typeof event | null) => {
  const onClose = vi.fn();
  render(<NotificationProvider><EventFormModal isOpen onClose={onClose} onSuccess={() => {}} event={edited as never} /></NotificationProvider>);
  return onClose;
};

const scrolled = vi.fn();
beforeEach(() => {
  cleanup();
  scrolled.mockClear();
  Element.prototype.scrollIntoView = function (this: Element) { scrolled(this); };
  resetEventCategories([{ value: "Ecological", label: "Экологическое", builtIn: true }]);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(organizationsApi, "list").mockResolvedValue({ items: [], totalCount: 0, skip: 0, take: 100 } as never);
  vi.spyOn(eventsApi, "getById").mockResolvedValue(event as never);
});
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

describe("EventFormModal: сервер отказал в сохранении", () => {
  it("причина стоит прямо перед кнопкой «Сохранить изменения» и прокручивается в видимую область при каждом отказе", async () => {
    const response = { status: 400, data: { error: REFUSAL } } as AxiosResponse;
    const update = vi.spyOn(adminApi, "updateEvent").mockRejectedValue(new AxiosError("400", "ERR_BAD_REQUEST", undefined, undefined, response));
    const onClose = renderForm(event);
    const endsAt = document.querySelector("input[name=endsAt]") as HTMLInputElement;
    await waitFor(() => expect(endsAt.value).toBe("2031-01-15T14:00"));
    const save = screen.getByRole("button", { name: "Сохранить изменения" });

    fireEvent.click(save);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(REFUSAL);
    expect(alert.nextElementSibling?.contains(save)).toBe(true);
    expect(scrolled).toHaveBeenLastCalledWith(alert);
    expect(onClose).not.toHaveBeenCalled();

    await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(2));
  });

  it.each([["1e3", 1000], ["25", 25]])("макс. участников «%s» уходит на сервер как %i", async (typed, sent) => {
    const update = vi.spyOn(adminApi, "updateEvent").mockResolvedValue({} as never);
    renderForm(event);
    await waitFor(() => expect((document.querySelector("input[name=endsAt]") as HTMLInputElement).value).not.toBe(""));
    fireEvent.change(document.querySelector("input[name=maxParticipants]")!, { target: { value: typed } });
    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][1]).toMatchObject({ maxParticipants: sent });
  });

  it("одиннадцатый тег не пропадает молча: остаётся в поле, сохранение объясняет причину", async () => {
    const tags = Array.from({ length: 10 }, (_, i) => `тег${i + 1}`);
    vi.spyOn(eventsApi, "getById").mockResolvedValue({ ...event, tags } as never);
    const update = vi.spyOn(adminApi, "updateEvent").mockResolvedValue({} as never);
    renderForm(event);
    await screen.findByText("тег10");
    const input = screen.getByLabelText("Новый тег") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "лишний" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("лишний");
    expect(screen.getByText(/Можно добавить не больше 10 тегов/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Тег «лишний» не добавлен");
    expect(update).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "ТЕГ1" } }); // повтор уже добавленного — не ошибка
    fireEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][1]).toMatchObject({ tags });
  });

  it("правила о датах объясняются при редактировании, но не при создании; про текущее время — только у опубликованного", async () => {
    renderForm(event);
    expect((await screen.findByText(HINT)).textContent).toContain("Окончание должно быть позже начала и позже текущего времени. Сроки");
    cleanup();
    renderForm({ ...event, status: "Draft" });
    expect((await screen.findByText(HINT)).textContent).toContain("Окончание должно быть позже начала. Сроки");
    cleanup();
    renderForm(null);
    expect(screen.queryByText(HINT)).toBeNull();
  });
});
