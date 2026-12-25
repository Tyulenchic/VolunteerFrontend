import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { FAULTS, ok, paged, RETRY, settle, uxWorld, type UxWorld } from "./uxHarness";
import { phpEvent } from "./phpBackend";
import { CoordinationPage } from "../pages/coordination/CoordinationPage";
import { EventDetailPage } from "../pages/events/EventDetailPage";

/**
 * UX-34…UX-37 (UX-аудит 22.12.2026): «Задачи и команды», только состояния экрана, без логики фичи.
 * Известные баги: тесты красные до исправления приложения. Контрольные тесты («контроль: …») зелёные.
 */
let ux: UxWorld;
const EVENT_ID = "0e000000-0000-4000-8000-000000000001";
const TEAM_ID = "0f000000-0000-4000-8000-000000000001";
const HELPER = { userId: "0a000000-0000-4000-8000-000000000002", name: "Борисов Борис" };
const event = { id: EVENT_ID, title: "Уборка берега", status: "Published", startsAt: "2030-12-28T10:00:00Z", endsAt: "2030-12-28T14:00:00Z", organizationId: "org1", organizationName: "Добрые руки" };
let members: (typeof HELPER)[];

beforeEach(() => {
  ux = uxWorld();
  members = [HELPER];
  ux.route("GET /api/coordination/events", paged([{ ...event, participants: 1, teams: 1, tasks: 0, pendingReviews: 0, openNeeds: 0 }]));
  ux.route("GET /api/coordination/events/:id", () => ok({
    event: { ...event, location: "Набережная", editable: true }, participants: [{ ...HELPER, status: "Approved", hours: 0 }], people: [],
    teams: [{ id: TEAM_ID, name: "Берег", direction: null, description: null, leaderId: null, leaderName: null, members }], tasks: [], needs: [], bringItems: [],
  }));
  ux.route("DELETE /api/coordination/teams/:id/members/:userId", ({ path }) => { members = members.filter(m => m.userId !== path.userId); return { status: 204 }; });
});

const board = async () => {
  ux.showAs("Organizer", <CoordinationPage />);
  await screen.findByRole("button", { name: /Новая задача/ }, { timeout: 3000 });
};
const tab = (name: RegExp) => fireEvent.click(within(screen.getByRole("group", { name: "Раздел" })).getByRole("button", { name }));

describe("UX-34 / «Что взять с собой»: переход на другую вкладку", () => {
  it("несохранённая строка не пропадает без предупреждения", async () => {
    await board();
    tab(/Взять с собой/);
    fireEvent.click(await screen.findByRole("button", { name: /Добавить строку/ }));
    fireEvent.change(screen.getByLabelText("Что взять, строка 1"), { target: { value: "Перчатки" } });
    tab(/Задачи/);
    await settle();
    // Либо сайт спросил, либо после возврата строка на месте.
    if (!screen.queryByRole("dialog")) { tab(/Взять с собой/); await settle(); }

    expect(screen.queryByRole("dialog") ?? screen.queryByDisplayValue("Перчатки")).not.toBeNull();
  });
});

describe("UX-35 / Команда: участника убирают одним нажатием", () => {
  it("до удаления спрашивает подтверждение с именем", async () => {
    await board();
    tab(/Команды/);
    fireEvent.click(await screen.findByRole("button", { name: `Убрать из команды: ${HELPER.name}` }));
    await settle();

    expect(members, "без подтверждения состав не изменился").toHaveLength(1);
    expect(screen.queryByRole("dialog")?.textContent ?? "").toContain(HELPER.name);
  });
});

describe("UX-36 / Окно «Пригласить»", () => {
  const people = Array.from({ length: 240 }, (_, i) => ({ id: `0a0a${(i + 1).toString(16).padStart(4, "0")}-0000-4000-8000-000000000000`, name: `Человек ${i + 1}`, email: `p${i + 1}@example.test`, state: null }));
  const open = async () => {
    await board();
    tab(/Участники/);
    fireEvent.click(await screen.findByRole("button", { name: /Пригласить/ }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(ux.calls(`GET /api/coordination/events/${EVENT_ID}/invite-candidates`)).toBeGreaterThan(0), { timeout: 3000 });
    await settle();
    return dialog;
  };

  for (const [fault, result] of FAULTS) {
    it(`список людей не загрузился (${fault}): есть «Повторить»`, async () => {
      ux.route("GET /api/coordination/events/:id/invite-candidates", result);
      const dialog = await open();
      expect(within(dialog).getByRole("alert")).toBeTruthy();

      expect(within(dialog).queryByRole("button", { name: RETRY })).not.toBeNull();
    });
  }

  it("201-го человека выбрать нельзя, и написано почему: предел 200", async () => {
    ux.route("GET /api/coordination/events/:id/invite-candidates", ({ params }) => {
      const skip = Number(params.skip ?? 0), take = Math.min(50, Number(params.take ?? 30));
      return ok({ items: people.slice(skip, skip + take), totalCount: people.length, skip, take });
    });
    const dialog = await open();
    for (let n = 60; n <= 240; n += 30) {
      fireEvent.click(within(dialog).getByRole("button", { name: "Показать ещё" }));
      await waitFor(() => expect(within(dialog).queryByText(`Человек ${n}`)).not.toBeNull(), { timeout: 3000 });
    }
    fireEvent.click(within(dialog).getByLabelText("Выбрать всех показанных"));
    const extra = within(dialog).getByText("Человек 240").closest("label")!.querySelector("input")!;
    fireEvent.click(extra);
    await settle();
    expect(extra.checked).toBe(false);
    expect(within(dialog).queryByText(/выбрано: 200/)).not.toBeNull();

    expect(document.body.textContent).toMatch(/(не (больше|более)|максимум|предел|лимит|до)\D{0,30}200/i);
  }, 20_000);
});

describe("UX-37 / Страница мероприятия: задачи не загрузились", () => {
  const e = phpEvent(1, { title: "Уборка парка" });
  const open = async () => {
    ux.world.events = [e];
    ux.show(<EventDetailPage />, "/events/:id", `/events/${e.id}`);
    await screen.findByRole("heading", { level: 1, name: "Уборка парка" }, { timeout: 3000 });
    await settle();
  };

  it("контроль: задач нет — раздела нет, ошибки нет", async () => {
    ux.route("GET /api/events/:id/tasks", ok({ tasks: [], bring: [] }));
    await open();
    expect(screen.queryByText(/Не удалось/)).toBeNull();
  });

  for (const [fault, result] of FAULTS) {
    it(`сбой ${fault}: короткое сообщение и «Повторить»`, async () => {
      ux.route("GET /api/events/:id/tasks", result);
      await open();

      expect(screen.queryAllByText(/Не удалось/).length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: RETRY })).not.toBeNull();
    });
  }
});
