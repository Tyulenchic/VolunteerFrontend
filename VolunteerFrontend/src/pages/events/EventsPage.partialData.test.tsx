import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { EventsPage } from "./EventsPage";
import { EventDetailPage } from "./EventDetailPage";
import { FakeServer } from "../../test/fakeServer";
import { installPhpPublicApi, phpEvent, type PhpEvent } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";

/**
 * TEST-3, сценарий 10 реестра (FE-19): неполные данные на публичных страницах мероприятий.
 * Только те null и пустые значения, которые PHP действительно отдаёт (EventPresenter): maxParticipants null
 * (без лимита мест), нет картинки и кадров, нет организации, нет тегов, не было правок (updatedAt null).
 * Поля, которые PHP не отдаёт как null (description — string, socialLinks — array), сюда не входят:
 * такой JSON не соответствует контракту.
 */

let server: FakeServer;
let db: { events: PhpEvent[] };
beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  db = { events: [] };
  installPhpPublicApi(server, db);
});

const bare = (n: number) => phpEvent(n, {
  title: `Без деталей №${n}`, maxParticipants: null, imageUrl: null, imageThumbnailUrl: null, imageCrop: null,
  imageTileCrop: null, organization: null, tags: [], updatedAt: null, scheduledPublishAt: null,
});

describe("Сценарий 10: мероприятия с пустыми необязательными полями (контроль)", () => {
  it("афиша показывает мероприятия без лимита мест, картинки, организации и тегов рядом с обычными", async () => {
    db.events = [bare(1), phpEvent(2, { title: "Обычное мероприятие" }), bare(3)];
    renderRoutes([{ path: "/events", element: <EventsPage /> }], ["/events"]);

    expect(await screen.findByRole("heading", { name: "Без деталей №1" }, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Без деталей №3" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Обычное мероприятие" })).toBeTruthy();
    expect(screen.queryByText(/Не удалось загрузить|Что-то пошло не так/)).toBeNull();
  });

  it("карточка мероприятия без лимита мест и картинки открывается и не пишет «null»", async () => {
    const ev = bare(1);
    db.events = [ev];
    const { container } = renderRoutes([{ path: "/events/:id", element: <EventDetailPage /> }], [`/events/${ev.id}`]);

    expect((await screen.findAllByText("Без деталей №1", {}, { timeout: 3000 })).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Мероприятие не найдено|Не удалось загрузить|Что-то пошло не так/)).toBeNull();
    expect(container.textContent).not.toMatch(/\bnull\b|\bundefined\b|NaN/);
  });
});
