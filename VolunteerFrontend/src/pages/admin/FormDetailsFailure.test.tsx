import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ok, settle, signedInPage } from "../../test/signedInPage";
import { php500, phpEvent, phpNews } from "../../test/phpBackend";
import { EventFormModal } from "./EventFormModal";
import { NewsFormModal } from "./NewsFormModal";

const noop = () => {};
const eventFull = phpEvent(1, { title: "Уборка парка", description: "Берём перчатки", tags: ["парк"], maxParticipants: 25 });
const newsFull = phpNews(1, { title: "Итоги года", content: "Полный текст", summary: "Коротко о главном" });

const FORMS = [
  {
    name: "мероприятие", get: "GET /api/events/:id", put: "PUT /api/events/:id", full: eventFull, kept: { tags: ["парк"], maxParticipants: 25 },
    node: <EventFormModal isOpen onClose={noop} onSuccess={noop} event={{
      id: eventFull.id, title: eventFull.title, startsAt: eventFull.startsAt, endsAt: eventFull.endsAt, location: eventFull.location,
      totalParticipations: 0, approvedParticipations: 0, createdAt: "2026-12-01T10:00:00Z", createdBy: "Анна", status: "Published",
    }} />,
  },
  {
    name: "новость", get: "GET /api/news/:id", put: "PUT /api/news/:id", full: newsFull, kept: { summary: "Коротко о главном" },
    node: <NewsFormModal isOpen onClose={noop} onSuccess={noop} news={{ id: newsFull.id, title: newsFull.title, createdBy: "Анна", createdAt: "2026-12-01T10:00:00Z", status: "Published" }} />,
  },
];

describe.each(FORMS)("UX-19: $name", ({ get, put, full, kept, node }) => {
  it("без полных данных сохранить нельзя; после «Повторить» скрытые поля уходят целыми", async () => {
    const app = signedInPage();
    const saved: unknown[] = [];
    app.route(put, ({ body }) => { saved.push(body); return ok(full); });
    app.route(get, php500);
    app.show("Admin", node);
    const dialog = await screen.findByRole("dialog", {}, { timeout: 3000 });

    const retry = await within(dialog).findByRole("button", { name: "Повторить" });
    fireEvent.submit(dialog.querySelector("form")!);
    await settle();
    expect(saved).toEqual([]);
    expect(within(dialog).getByText<HTMLButtonElement>("Сохранить изменения").disabled).toBe(true);

    app.route(get, ok(full));
    fireEvent.click(retry);
    await waitFor(() => expect(within(dialog).getByText<HTMLButtonElement>("Сохранить изменения").disabled).toBe(false));
    expect(within(dialog).queryByRole("button", { name: "Повторить" })).toBeNull();
    fireEvent.submit(dialog.querySelector("form")!);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject(kept);
  });
});
