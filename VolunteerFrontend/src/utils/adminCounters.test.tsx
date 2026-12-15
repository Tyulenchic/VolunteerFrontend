import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { adminApi } from "../api/admin";
import { announceFeedbackRead, navBadges, useAdminNavCounters } from "./adminCounters";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("useAdminNavCounters", () => {
  it("asks the server once and again after a change, then shows the new numbers", async () => {
    const get = vi.spyOn(adminApi, "getNavCounters").mockResolvedValue({ feedback: { unread: 3 }, participations: { pending: 2 } });
    const { result } = renderHook(() => useAdminNavCounters(true));
    await waitFor(() => expect(result.current.feedback?.unread).toBe(3));

    get.mockResolvedValue({ feedback: { unread: 0 }, participations: { pending: 1 } });
    act(() => announceFeedbackRead());

    await waitFor(() => expect(result.current.participations?.pending).toBe(1));
    expect(result.current.feedback?.unread).toBe(0);
  });

  it("does not ask the server in the organizer's cabinet", () => {
    const get = vi.spyOn(adminApi, "getNavCounters").mockResolvedValue({ feedback: { unread: 5 } });
    const { result } = renderHook(() => useAdminNavCounters(false));

    expect(result.current).toEqual({});
    expect(get).not.toHaveBeenCalled();
  });

  it("keeps the previous numbers when the request fails", async () => {
    const get = vi.spyOn(adminApi, "getNavCounters").mockResolvedValue({ booklets: { pending: 4 } });
    const { result } = renderHook(() => useAdminNavCounters(true));
    await waitFor(() => expect(result.current.booklets?.pending).toBe(4));

    get.mockRejectedValue(new Error("offline"));
    act(() => announceFeedbackRead());
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));

    expect(result.current.booklets?.pending).toBe(4);
  });
});

describe("navBadges", () => {
  const counters = {
    events: { drafts: 3, completed: 2 },
    participations: { pending: 21 },
    news: { drafts: 0 },
    moderation: { avatars: 1, covers: 4, reports: 2 },
    feedback: { unread: 0 },
  };

  it("shows finished events to check and drafts as two numbers", () => {
    expect(navBadges("/admin/events", counters)).toEqual([
      { count: 2, tone: "warn", label: "2 мероприятия закончились: отметьте, кто пришёл, и отправьте в архив" },
      { count: 3, tone: "muted", label: "3 черновика ждут публикации" },
    ]);
  });

  it("agrees the words with the number and sums the moderation queues", () => {
    expect(navBadges("/admin/participations", counters)[0].label).toBe("21 заявка ждёт решения");
    expect(navBadges("/admin/moderation", counters)).toEqual([{ count: 7, tone: "action", label: "На модерации: аватаров 1, обложек 4, жалоб 2" }]);
    expect(navBadges("/admin/booklets", { booklets: { pending: 2, scans: 1 } }).map(b => b.label)).toEqual(["Заявки на книжку без решения: 2", "Сканы бумажных книжек ждут проверки: 1"]);
    // Старый сервер без очереди обложек: обложки считаются нулём, а не ломают сумму.
    expect(navBadges("/admin/moderation", { moderation: { avatars: 1, reports: 2 } })[0].count).toBe(3);
  });

  it("shows new help requests, task work to check and unread messages", () => {
    const c = { helpRequests: { new: 1 }, coordination: { reviews: 5 }, feedback: { unread: 3 } };
    expect(navBadges("/admin/help-requests", c)).toEqual([{ count: 1, tone: "action", label: "1 новая заявка на помощь ждёт решения" }]);
    expect(navBadges("/admin/coordination", c)).toEqual([{ count: 5, tone: "action", label: "5 задач сданы и ждут проверки" }]);
    expect(navBadges("/admin/feedback", c)).toEqual([{ count: 3, tone: "action", label: "Непрочитанных обращений: 3" }]);
    expect(navBadges("/admin/help-requests", counters)).toEqual([]);
  });

  it("hides zeros and sections the server did not send", () => {
    expect(navBadges("/admin/news", counters)).toEqual([]);
    expect(navBadges("/admin/feedback", counters)).toEqual([]);
    expect(navBadges("/admin/booklets", counters)).toEqual([]);
    expect(navBadges("/admin/users", counters)).toEqual([]);
  });
});
