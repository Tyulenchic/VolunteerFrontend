import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ok, signedInPage } from "../../test/signedInPage";
import { phpNews } from "../../test/phpBackend";
import { NewsFormModal } from "./NewsFormModal";

const noop = () => {};
const base = phpNews(1, { title: "Итоги года", content: "Полный текст", summary: "Коротко" });
const listed = { id: base.id, title: base.title, createdBy: "Анна", createdAt: "2026-12-01T10:00:00Z", status: "Published" as const };

const input = (dialog: HTMLElement) => dialog.querySelector<HTMLInputElement>('input[name="category"]')!;

/** Открывает форму правки; stored — новость на «сервере», saved — тела запросов сохранения. */
async function openEdit(stored: object) {
  const app = signedInPage();
  const saved: Record<string, unknown>[] = [];
  app.route("GET /api/news/:id", ok(stored));
  app.route("PUT /api/news/:id", ({ body }) => { saved.push(body as Record<string, unknown>); return ok(stored); });
  app.show("Admin", <NewsFormModal isOpen onClose={noop} onSuccess={noop} news={listed} />);
  const dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });
  // Ждём текст с сервера: кнопка доступна и в самый первый миг, пока форма ещё не начала загрузку.
  await waitFor(() => expect(dialog.querySelector<HTMLTextAreaElement>('[name="content"]')!.value).toBe(base.content));
  await waitFor(() => expect(within(dialog).getByText<HTMLButtonElement>("Сохранить изменения").disabled).toBe(false));
  const save = async () => {
    fireEvent.submit(dialog.querySelector("form")!);
    await waitFor(() => expect(saved).toHaveLength(1));
    return saved[0];
  };
  return { dialog, save };
}

describe("Форма новости: категория", () => {
  it("сохранённая категория видна при открытии и уходит обратно без изменений", async () => {
    const { dialog, save } = await openEdit({ ...base, category: "Экология" });
    expect(input(dialog).value).toBe("Экология");
    expect(await save()).toMatchObject({ category: "Экология" });
  });

  it.each(["", "   "])("очищенная категория (%j) уходит как null", async value => {
    const { dialog, save } = await openEdit({ ...base, category: "Экология" });
    fireEvent.change(input(dialog), { target: { value } });
    expect(await save()).toHaveProperty("category", null);
  });

  it("новая категория уходит без пробелов по краям", async () => {
    const { dialog, save } = await openEdit({ ...base, category: null });
    fireEvent.change(input(dialog), { target: { value: " Обновления " } });
    expect(await save()).toMatchObject({ category: "Обновления" });
  });

  it("старый API без поля category: форма открывается с пустой категорией и сохраняется", async () => {
    const { dialog, save } = await openEdit(base);
    expect(input(dialog).value).toBe("");
    expect(await save()).toMatchObject({ title: "Итоги года", summary: "Коротко" });
  });

  it("категория уходит и при создании новости", async () => {
    const app = signedInPage();
    const saved: unknown[] = [];
    app.route("POST /api/news", ({ body }) => { saved.push(body); return ok(base); });
    app.show("Admin", <NewsFormModal isOpen onClose={noop} onSuccess={noop} />);
    const dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });
    const fill = (name: string, value: string) => fireEvent.change(dialog.querySelector(`[name="${name}"]`)!, { target: { value } });
    fill("title", "Новость"); fill("content", "Текст"); fill("category", "Экология");
    fireEvent.submit(dialog.querySelector("form")!);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ category: "Экология" });
  });
});
