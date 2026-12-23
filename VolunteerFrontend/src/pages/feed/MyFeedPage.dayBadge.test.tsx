import { afterEach, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { MY_ID, ok, signedInPage } from "../../test/signedInPage";
import { phpEvent } from "../../test/phpBackend";
import { MyFeedPage } from "./MyFeedPage";

afterEach(() => { vi.useRealTimers(); });

// Сейчас 22 декабря, 12:00 по Тирасполю (UTC+2). День считается по Тирасполю, а не по поясу машины.
it.each([
  ["сегодня в 17:00", "2026-12-22T15:00:00Z", "Сегодня!"],
  ["сегодня в 23:30", "2026-12-22T21:30:00Z", "Сегодня!"],
  ["завтра в 00:30, по UTC ещё сегодня", "2026-12-22T22:30:00Z", "Завтра"],
  ["завтра в 18:00, больше чем через сутки", "2026-12-23T16:00:00Z", "Завтра"],
  ["послезавтра в 09:00", "2026-12-24T07:00:00Z", "2 дн."],
])("UX-05: мероприятие %s", async (_when, startsAt, badge) => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T10:00:00Z") });
  const app = signedInPage();
  const event = phpEvent(1, { title: "Раздача воды", startsAt, endsAt: new Date(Date.parse(startsAt) + 3_600_000).toISOString() });
  app.route("GET /api/feed", ok({
    profile: { id: MY_ID, email: "user1@example.test", firstName: "Анна", lastName: "Петрова", bio: null, role: "Volunteer", isActive: true, avatarUrl: null, createdAt: "2026-01-01T10:00:00Z", updatedAt: null },
    activities: [], upcomingEvents: [event], stats: { totalApplied: 0, approved: 0, attended: 0, pending: 0, rejected: 0 },
  }));
  app.show("Volunteer", <MyFeedPage />);
  await screen.findAllByText("Раздача воды", {}, { timeout: 3000 });

  expect(["Сегодня!", "Завтра", "2 дн."].filter(t => screen.queryByText(t))).toEqual([badge]);
});
