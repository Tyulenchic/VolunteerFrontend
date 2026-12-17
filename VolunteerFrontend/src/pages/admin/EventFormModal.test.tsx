import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../../context/AuthContext";
import { resetEventCategories } from "../../utils/eventCategories";
import { EventFormModal } from "./EventFormModal";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * Форма мероприятия против модели PHP POST /api/events и /api/events/categories (EventController, EventData, Event::create).
 * Без моков adminApi/apiClient: проверяется экран и созданная запись «в базе» (world.events).
 */

let server: FakeServer;
let world: PhpWorld;
const admin = phpUser(100, { role: "Admin" });

/** Форма открывается, когда профиль администратора уже загружен (как в админке после входа). */
function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : null;
}

const renderForm = async () => {
  renderRoutes([{ path: "/", element: <SignedIn><EventFormModal isOpen onClose={() => {}} onSuccess={() => {}} /></SignedIn> }]);
  await screen.findByRole("button", { name: "Создать мероприятие" });
};
const created = () => world.events.filter(e => e.status === "Draft");

const fillRequired = () => {
  fireEvent.change(document.querySelector("input[name=title]")!, { target: { value: "Уборка набережной" } });
  fireEvent.change(document.querySelector("textarea[name=description]")!, { target: { value: "Приходите помогать" } });
  fireEvent.change(document.querySelector("input[name=location]")!, { target: { value: "Набережная" } });
  fireEvent.change(document.querySelector("input[name=startsAt]")!, { target: { value: "2030-06-02T10:00" } });
  fireEvent.change(document.querySelector("input[name=endsAt]")!, { target: { value: "2030-06-02T14:00" } });
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  resetEventCategories(); // список придёт с сервера (GET /api/events/categories)
  server = new FakeServer();
  world = new PhpWorld(server);
  world.customCategories = [{ value: "custom-0123456789ab", label: "Помощь соседям", builtIn: false }];
  world.signIn(admin);
});

describe("EventFormModal: category", () => {
  it("marks the category as required and does not save without it", async () => {
    await renderForm();
    expect(screen.getByText("Категория").parentElement?.textContent).toContain("*");

    fillRequired();
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    expect(await screen.findByText(/Выберите категорию мероприятия — это обязательное поле/)).toBeTruthy();
    expect(screen.getByLabelText(/Категория/).getAttribute("aria-invalid")).toBe("true");
    expect(created()).toEqual([]);
  });

  it("offers the categories added by an administrator and saves the chosen one", async () => {
    await renderForm();
    expect(await screen.findByRole("option", { name: "Помощь соседям" })).toBeTruthy();

    fillRequired();
    fireEvent.change(screen.getByLabelText(/Категория/), { target: { value: "custom-0123456789ab" } });
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    expect(await screen.findByText("Мероприятие создано")).toBeTruthy();
    expect(created()).toHaveLength(1);
    expect(created()[0]).toMatchObject({ title: "Уборка набережной", category: "custom-0123456789ab", scheduledPublishAt: null });
  });

  it("adds a new category with the plus button, the server stores it and the form selects it", async () => {
    await renderForm();

    fireEvent.click(screen.getByRole("button", { name: "Добавить свою категорию" }));
    fireEvent.change(screen.getByLabelText("Название новой категории"), { target: { value: "  Субботники  " } });
    fireEvent.click(screen.getByRole("button", { name: "Добавить" }));

    expect(await screen.findByText("Категория «Субботники» добавлена")).toBeTruthy();
    const code = world.customCategories.find(c => c.label === "Субботники")!.value;
    await waitFor(() => expect((screen.getByLabelText(/Категория/) as HTMLSelectElement).value).toBe(code));
    expect(screen.queryByLabelText("Название новой категории")).toBeNull();
  });

  it("a category that already exists: the server's refusal is shown, nothing is added", async () => {
    await renderForm();

    fireEvent.click(screen.getByRole("button", { name: "Добавить свою категорию" }));
    fireEvent.change(screen.getByLabelText("Название новой категории"), { target: { value: "помощь  соседям" } });
    fireEvent.click(screen.getByRole("button", { name: "Добавить" }));

    expect(await screen.findByText(/уже есть в списке/)).toBeTruthy();
    expect(world.customCategories).toHaveLength(1);
  });

  it("rejects a too short name of a new category without reaching the server", async () => {
    await renderForm();
    fireEvent.click(screen.getByRole("button", { name: "Добавить свою категорию" }));
    fireEvent.change(screen.getByLabelText("Название новой категории"), { target: { value: "А" } });
    fireEvent.click(screen.getByRole("button", { name: "Добавить" }));

    expect(screen.getByText(/не короче 2 символов/)).toBeTruthy();
    expect(world.customCategories).toHaveLength(1);
  });
});

describe("EventFormModal: scheduled publication", () => {
  it("saves the chosen time with a new event: a draft that waits for publication", async () => {
    await renderForm();

    fillRequired();
    fireEvent.change(screen.getByLabelText(/Категория/), { target: { value: "Ecological" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Запланировать публикацию" }));
    fireEvent.change(screen.getByLabelText("Время публикации"), { target: { value: "2030-06-01T09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    expect(await screen.findByText("Мероприятие создано и будет опубликовано в назначенное время")).toBeTruthy();
    expect(created()[0].scheduledPublishAt).toBe(new Date("2030-06-01T09:00").toISOString().replace(/\.\d{3}Z$/, "Z"));
    expect(created()[0].status).toBe("Draft");
  });

  it("refuses a publication time after the end of the event", async () => {
    await renderForm();

    fillRequired();
    fireEvent.change(screen.getByLabelText(/Категория/), { target: { value: "Ecological" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Запланировать публикацию" }));
    fireEvent.change(screen.getByLabelText("Время публикации"), { target: { value: "2030-06-03T09:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    expect(await screen.findByText(/раньше окончания мероприятия/)).toBeTruthy();
    expect(created()).toEqual([]);
  });
});

describe("EventFormModal: tags", () => {
  const tagInput = () => screen.getByLabelText("Новый тег");

  it("adds a tag with Enter alone and does not save the form", async () => {
    await renderForm();

    fireEvent.change(tagInput(), { target: { value: "#эко" } });
    fireEvent.keyDown(tagInput(), { key: "Enter" });

    expect(screen.getByText("эко")).toBeTruthy();
    expect((tagInput() as HTMLInputElement).value).toBe("");
    expect(created()).toEqual([]);
  });

  it("adds a tag with a comma, skips repeats of any letter case and ignores empty input", async () => {
    await renderForm();

    for (const typed of ["Субботник", "субботник", "  ", "Парк"]) {
      fireEvent.change(tagInput(), { target: { value: typed } });
      fireEvent.keyDown(tagInput(), { key: "," });
    }

    expect(screen.getAllByText(/^(Субботник|Парк)$/).map(e => e.textContent)).toEqual(["Субботник", "Парк"]);
  });

  it("keeps a tag that was typed but not confirmed when the event is saved", async () => {
    await renderForm();
    fillRequired();
    fireEvent.change(screen.getByLabelText(/Категория/), { target: { value: "Ecological" } });
    fireEvent.change(tagInput(), { target: { value: "волонтёры" } });

    fireEvent.click(screen.getByRole("button", { name: "Создать мероприятие" }));

    expect(await screen.findByText("Мероприятие создано")).toBeTruthy();
    expect(created()[0].tags).toEqual(["волонтёры"]);
  });

  it("double click on «Создать мероприятие» creates one event", async () => {
    await renderForm();
    fillRequired();
    fireEvent.change(screen.getByLabelText(/Категория/), { target: { value: "Ecological" } });

    const save = screen.getByRole("button", { name: "Создать мероприятие" });
    fireEvent.click(save);
    fireEvent.click(save);

    expect(await screen.findByText("Мероприятие создано")).toBeTruthy();
    expect(created()).toHaveLength(1);
  });
});
