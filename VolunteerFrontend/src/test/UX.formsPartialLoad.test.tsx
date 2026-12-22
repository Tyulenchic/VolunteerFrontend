import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { FAULTS, ME_ID, ok, RETRY, settle, uxWorld, type UxWorld } from "./uxHarness";
import { phpError, phpEvent, phpNews, type PhpEvent, type PhpNews } from "./phpBackend";
import { EventFormModal } from "../pages/admin/EventFormModal";
import { NewsFormModal } from "../pages/admin/NewsFormModal";

/**
 * UX-19 (UX-аудит 22.12.2026): окно правки открылось, а полные данные не загрузились. Поля теги, лимит и краткое описание
 * пустые, сохранить можно, и сервер записывает пустые значения поверх настоящих.
 * PUT повторяет PHP: Event::update (tags и maxParticipants заменяются целиком), News::update (summary заменяется).
 * Известный баг: тесты красные до исправления приложения. Контрольные тесты зелёные.
 */
let ux: UxWorld;
let event: PhpEvent;
let news: PhpNews;

beforeEach(() => {
  ux = uxWorld();
  event = phpEvent(1, { title: "Уборка парка", description: "Берём перчатки", tags: ["парк", "экология"], maxParticipants: 25, createdByUserId: ME_ID });
  news = phpNews(1, { title: "Итоги года", content: "Полный текст", summary: "Коротко о главном" });
  ux.world.events = [event];
  ux.route("PUT /api/events/:id", ({ body }) => {
    const b = body as Partial<PhpEvent>;
    if (!b.title || !b.description || !b.location || !b.category) return phpError(400, "Поле обязательно для заполнения.", "Domain");
    Object.assign(event, { title: b.title, description: b.description, location: b.location, startsAt: b.startsAt, endsAt: b.endsAt, category: b.category, maxParticipants: b.maxParticipants ?? null, tags: b.tags ?? event.tags });
    return ok(event);
  });
  ux.route("GET /api/news/:id", () => ok(news));
  ux.route("PUT /api/news/:id", ({ body }) => {
    const b = body as Partial<PhpNews>;
    Object.assign(news, { title: b.title, content: b.content, summary: b.summary ?? null });
    return ok(news);
  });
});

const field = (dialog: HTMLElement, name: string) => dialog.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
/** Заполняет поле, если форма это позволяет: после исправления поля и кнопка могут быть закрыты. */
const fill = (dialog: HTMLElement, name: string, value: string) => { const f = field(dialog, name); if (f && !f.disabled) fireEvent.change(f, { target: { value } }); };
const save = async (dialog: HTMLElement) => {
  const button = within(dialog).queryByRole<HTMLButtonElement>("button", { name: "Сохранить изменения" });
  if (button && !button.disabled) fireEvent.click(button);
  await settle(300);
};

describe("UX-19 / Правка мероприятия: полные данные не загрузились", () => {
  const open = async () => {
    ux.showAs("Admin", <EventFormModal isOpen onClose={() => {}} onSuccess={() => {}} event={row} />);
    const dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });
    await waitFor(() => expect(ux.calls(`GET /api/events/${event.id}`)).toBeGreaterThan(0));
    await settle();
    return dialog;
  };
  const row = { id: phpEvent(1).id, title: "Уборка парка", startsAt: phpEvent(1).startsAt, endsAt: phpEvent(1).endsAt, location: phpEvent(1).location, totalParticipations: 0, approvedParticipations: 0, createdAt: "2026-12-01T10:00:00Z", createdBy: "Анна", status: "Published" as const };

  it("контроль: при обычной загрузке правка названия сохраняет теги и лимит", async () => {
    const dialog = await open();
    fill(dialog, "title", "Уборка набережной");
    await save(dialog);

    expect(event).toMatchObject({ title: "Уборка набережной", tags: ["парк", "экология"], maxParticipants: 25 });
  });

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: есть «Повторить»`, async () => {
      ux.route("GET /api/events/:id", result);
      const dialog = await open();

      expect(within(dialog).queryByRole("button", { name: RETRY })).not.toBeNull();
    });
  }

  it("сбой 500: сохранение не стирает теги и лимит участников, которых администратор не видел", async () => {
    ux.route("GET /api/events/:id", FAULTS[0][1]);
    const dialog = await open();
    fill(dialog, "description", "Берём перчатки и мешки");
    fill(dialog, "endsAt", field(dialog, "startsAt").value.replace(/T\d\d/, "T23"));
    const picker = dialog.querySelector<HTMLButtonElement>("#event-category");
    if (picker && !picker.disabled) {
      fireEvent.click(picker);
      fireEvent.click(await screen.findByText("Экологическое"));
    }
    await save(dialog);

    expect(event.tags).toEqual(["парк", "экология"]);
    expect(event.maxParticipants).toBe(25);
  });
});

describe("UX-19 / Правка новости: полные данные не загрузились", () => {
  const row = { id: phpNews(1).id, title: "Итоги года", createdBy: "Анна", createdAt: "2026-12-01T10:00:00Z", status: "Published" as const };
  const open = async () => {
    ux.showAs("Admin", <NewsFormModal isOpen onClose={() => {}} onSuccess={() => {}} news={row} />);
    const dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });
    await waitFor(() => expect(ux.calls(`GET /api/news/${news.id}`)).toBeGreaterThan(0));
    await settle();
    return dialog;
  };

  it("контроль: при обычной загрузке правка заголовка сохраняет краткое описание", async () => {
    const dialog = await open();
    fill(dialog, "title", "Итоги 2026 года");
    await save(dialog);

    expect(news).toMatchObject({ title: "Итоги 2026 года", content: "Полный текст", summary: "Коротко о главном" });
  });

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: есть «Повторить»`, async () => {
      ux.route("GET /api/news/:id", result);
      const dialog = await open();

      expect(within(dialog).queryByRole("button", { name: RETRY })).not.toBeNull();
    });
  }

  it("сбой 500: сохранение не стирает краткое описание, которого администратор не видел", async () => {
    ux.route("GET /api/news/:id", FAULTS[0][1]);
    const dialog = await open();
    fill(dialog, "content", "Новый текст");
    await save(dialog);

    expect(news.summary).toBe("Коротко о главном");
  });
});
