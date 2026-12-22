import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NotificationProvider } from "../../context/NotificationContext";
import { adminApi } from "../../api/admin";
import { organizationsApi } from "../../api/organizations";
import { eventsApi } from "../../api/events";
import { apiClient } from "../../api/client";
import { resetEventCategories } from "../../utils/eventCategories";
import { fromSiteWallTime } from "../../utils/siteTime";
import { EventFormModal } from "./EventFormModal";

vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ isAdmin: true }) }));

const renderForm = () => {
  const onSuccess = vi.fn();
  const onClose = vi.fn();
  render(<NotificationProvider><EventFormModal isOpen onClose={onClose} onSuccess={onSuccess} /></NotificationProvider>);
  return { onSuccess, onClose };
};

const fillRequired = () => {
  fireEvent.change(document.querySelector("input[name=title]")!, { target: { value: "Уборка набережной" } });
  fireEvent.change(document.querySelector("textarea[name=description]")!, { target: { value: "Приходите помогать" } });
  fireEvent.change(document.querySelector("input[name=location]")!, { target: { value: "Набережная" } });
  fireEvent.change(document.querySelector("input[name=startsAt]")!, { target: { value: "2030-06-02T10:00" } });
  fireEvent.change(document.querySelector("input[name=endsAt]")!, { target: { value: "2030-06-02T14:00" } });
};

/** Открывает список категорий и выбирает пункт по названию. */
const pickCategory = (label: string) => {
  fireEvent.click(screen.getByLabelText(/Категория/));
  fireEvent.click(screen.getByRole("option", { name: label }));
};

beforeEach(() => {
  cleanup();
  resetEventCategories([
    { value: "Ecological", label: "Экологическое", builtIn: true },
    { value: "Social", label: "Социальное", builtIn: true },
    { value: "custom-0123456789ab", label: "Помощь соседям", builtIn: false },
  ]);
  vi.spyOn(organizationsApi, "list").mockResolvedValue({ items: [], totalCount: 0, skip: 0, take: 100 } as never);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("EventFormModal: category", () => {
  it("marks the category as required and does not save without it", async () => {
    const create = vi.spyOn(adminApi, "createEvent").mockResolvedValue({} as never);
    renderForm();
    expect(screen.getByText("Категория").parentElement?.textContent).toContain("*");

    fillRequired();
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    expect(await screen.findByText(/Выберите категорию мероприятия — это обязательное поле/)).toBeTruthy();
    expect(screen.getByLabelText(/Категория/).getAttribute("aria-invalid")).toBe("true");
    expect(create).not.toHaveBeenCalled();
  });

  it("offers the categories added by an administrator and sends the chosen one", async () => {
    const create = vi.spyOn(adminApi, "createEvent").mockResolvedValue({} as never);
    const { onSuccess } = renderForm();
    fireEvent.click(screen.getByLabelText(/Категория/));
    expect(screen.getByRole("option", { name: /Помощь соседям/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: /Помощь соседям/ }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByLabelText(/Категория/).textContent).toContain("Помощь соседям");

    fillRequired();
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(create.mock.calls[0][0]).toMatchObject({ category: "custom-0123456789ab" });
    expect(create.mock.calls[0][0]).not.toHaveProperty("publishAt");
  });

  it("adds a new category from the search field and selects it", async () => {
    const post = vi.spyOn(apiClient, "post").mockResolvedValue({ data: { value: "custom-aaaaaaaaaaaa", label: "Субботники", builtIn: false } });
    vi.spyOn(apiClient, "get").mockResolvedValue({
      data: [
        { value: "Ecological", label: "Экологическое", builtIn: true },
        { value: "custom-aaaaaaaaaaaa", label: "Субботники", builtIn: false },
      ],
    });
    renderForm();

    fireEvent.click(screen.getByLabelText(/Категория/));
    fireEvent.change(screen.getByLabelText("Поиск категории"), { target: { value: "  Субботники " } });
    fireEvent.click(screen.getByRole("option", { name: /Добавить «Субботники»/ }));

    await waitFor(() => expect(screen.getByLabelText(/Категория/).textContent).toContain("Субботники"));
    expect(post).toHaveBeenCalledWith("/api/events/categories", { name: "Субботники" });
    expect(screen.queryByLabelText("Поиск категории")).toBeNull();
  });

  it("filters the list by the search text and does not offer to add an existing name", () => {
    renderForm();
    fireEvent.click(screen.getByLabelText(/Категория/));
    fireEvent.change(screen.getByLabelText("Поиск категории"), { target: { value: "соц" } });
    expect(within(screen.getByRole("listbox")).getAllByRole("option").map(o => o.textContent)).toEqual(["Социальное", "Добавить «соц»Enter"]);

    fireEvent.change(screen.getByLabelText("Поиск категории"), { target: { value: "социальное" } });
    expect(within(screen.getByRole("listbox")).getAllByRole("option").map(o => o.textContent)).toEqual(["Социальное"]);
  });

  it("selects with the keyboard and closes on Escape without closing the form", () => {
    const { onClose } = renderForm();
    fireEvent.click(screen.getByLabelText(/Категория/));
    const search = screen.getByLabelText("Поиск категории");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.getByLabelText(/Категория/).textContent).toContain("Социальное");

    fireEvent.click(screen.getByLabelText(/Категория/));
    fireEvent.keyDown(screen.getByLabelText("Поиск категории"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("deletes an added category after confirmation; built-in ones have no delete button", async () => {
    const del = vi.spyOn(apiClient, "delete").mockResolvedValue({ data: null });
    vi.spyOn(apiClient, "get").mockResolvedValue({ data: [{ value: "Ecological", label: "Экологическое", builtIn: true }] });
    renderForm();
    pickCategory("Помощь соседям");
    fireEvent.click(screen.getByLabelText(/Категория/));

    expect(screen.queryByRole("button", { name: /Удалить категорию «Экологическое»/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Удалить категорию «Помощь соседям»" }));
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));

    await waitFor(() => expect(del).toHaveBeenCalledWith("/api/events/categories/custom-0123456789ab"));
    await waitFor(() => expect(screen.queryByRole("option", { name: /Помощь соседям/ })).toBeNull());
    expect(screen.getByLabelText(/Категория/).textContent).toContain("Выберите категорию");
  });

  it("explains why a category used by events cannot be deleted", async () => {
    vi.spyOn(apiClient, "delete").mockRejectedValue(Object.assign(new Error("conflict"), {
      isAxiosError: true,
      response: { status: 409, data: { message: "Категорию нельзя удалить: она указана у мероприятий. Сначала смените им категорию." } },
    }));
    renderForm();
    fireEvent.click(screen.getByLabelText(/Категория/));
    fireEvent.click(screen.getByRole("button", { name: "Удалить категорию «Помощь соседям»" }));
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("option", { name: /Помощь соседям/ })).toBeTruthy();
  });

  it("rejects a too short name of a new category without calling the server", () => {
    const post = vi.spyOn(apiClient, "post");
    renderForm();
    fireEvent.click(screen.getByLabelText(/Категория/));
    fireEvent.change(screen.getByLabelText("Поиск категории"), { target: { value: "Ю" } });

    expect(screen.queryByRole("option", { name: /Добавить/ })).toBeNull();
    expect(screen.getByText(/не короче 2 символов/)).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });
});

describe("EventFormModal: scheduled publication", () => {
  it("sends the chosen time with a new event", async () => {
    const create = vi.spyOn(adminApi, "createEvent").mockResolvedValue({} as never);
    const { onSuccess } = renderForm();

    fillRequired();
    pickCategory("Экологическое");
    fireEvent.click(screen.getByRole("checkbox", { name: "Запланировать публикацию" }));
    fireEvent.change(screen.getByLabelText("Время публикации"), { target: { value: "2030-06-01T09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    // Поле — время по Тирасполю (9:00 летом = 6:00 UTC), а не по поясу машины.
    expect(create.mock.calls[0][0].publishAt).toBe(fromSiteWallTime(2030, 6, 1, 9, 0).toISOString());
  });

  it("refuses a publication time after the end of the event", async () => {
    const create = vi.spyOn(adminApi, "createEvent").mockResolvedValue({} as never);
    renderForm();

    fillRequired();
    pickCategory("Экологическое");
    fireEvent.click(screen.getByRole("checkbox", { name: "Запланировать публикацию" }));
    fireEvent.change(screen.getByLabelText("Время публикации"), { target: { value: "2030-06-03T09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    expect(await screen.findByText(/раньше окончания мероприятия/)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });
});

describe("EventFormModal: tags", () => {
  const tagInput = () => screen.getByLabelText("Новый тег");

  it("adds a tag with Enter alone and does not save the form", () => {
    const create = vi.spyOn(adminApi, "createEvent").mockResolvedValue({} as never);
    renderForm();

    fireEvent.change(tagInput(), { target: { value: "#эко" } });
    fireEvent.keyDown(tagInput(), { key: "Enter" });

    expect(screen.getByText("эко")).toBeTruthy();
    expect((tagInput() as HTMLInputElement).value).toBe("");
    expect(create).not.toHaveBeenCalled();
  });

  it("adds a tag with a comma, skips repeats of any letter case and ignores empty input", () => {
    renderForm();

    for (const typed of ["Субботник", "субботник", "  ", "Парк"]) {
      fireEvent.change(tagInput(), { target: { value: typed } });
      fireEvent.keyDown(tagInput(), { key: "," });
    }

    expect(screen.getAllByText(/^(Субботник|Парк)$/).map(e => e.textContent)).toEqual(["Субботник", "Парк"]);
  });

  it("keeps a tag that was typed but not confirmed when the event is saved", async () => {
    const create = vi.spyOn(adminApi, "createEvent").mockResolvedValue({} as never);
    const { onSuccess } = renderForm();
    fillRequired();
    pickCategory("Экологическое");
    fireEvent.change(tagInput(), { target: { value: "волонтёры" } });

    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(create.mock.calls[0][0]).toMatchObject({ tags: ["волонтёры"] });
  });
});

describe("EventFormModal: правка другим человеком", () => {
  it("отправляет отпечаток записи, с которой начали редактировать", async () => {
    vi.spyOn(eventsApi, "getById").mockResolvedValue({
      id: "e1", revision: "abc123", title: "Уборка", description: "Описание", location: "Парк",
      startsAt: "2030-06-02T10:00:00Z", endsAt: "2030-06-02T14:00:00Z", category: "Ecological", tags: [],
    } as never);
    const update = vi.spyOn(adminApi, "updateEvent").mockResolvedValue({ revision: "def456" } as never);
    const event = { id: "e1", title: "Уборка", location: "Парк", startsAt: "2030-06-02T10:00:00Z", status: "Draft" } as never;
    render(<NotificationProvider><EventFormModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} event={event} /></NotificationProvider>);

    await waitFor(() => expect((document.querySelector("input[name=location]") as HTMLInputElement).value).toBe("Парк"));
    await waitFor(() => expect((document.querySelector("textarea[name=description]") as HTMLTextAreaElement).value).toBe("Описание"));
    fireEvent.submit(document.querySelector("form")!);

    await waitFor(() => expect(update).toHaveBeenCalledWith("e1", expect.objectContaining({ revision: "abc123" })));
  });
});
