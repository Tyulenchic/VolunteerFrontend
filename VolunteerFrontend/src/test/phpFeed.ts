import type { FakeServer, RouteResult } from "./fakeServer";
import type { PhpUser, PhpWorld } from "./phpBackend";

/**
 * GET /api/feed в модели PHP (FeedController → FeedService): профиль владельца, его заявки, ближайшие опубликованные
 * мероприятия без тех, на которые есть активная заявка, и статистика. Форма ответа снята с настоящего API (e2e-база, 18.12.2026).
 * fault(n) — подмена n-го по счёту ответа (1 — первая загрузка страницы), например сбой перечитывания после подачи заявки.
 */
export function installPhpFeed(server: FakeServer, world: PhpWorld, me: PhpUser, fault: (call: number) => RouteResult | undefined = () => undefined) {
  let calls = 0;
  server.routes.set("GET /api/feed", () => {
    calls++;
    const forced = fault(calls);
    if (forced) return forced;
    const mine = world.participations.filter(p => p.userId === me.id);
    const active = new Set(mine.filter(p => p.status !== "Withdrawn").map(p => p.eventId));
    const activities = mine.map(p => ({
      id: p.id, eventId: p.eventId, eventTitle: world.events.find(e => e.id === p.eventId)?.title ?? "", userId: me.id,
      userFullName: `${me.firstName ?? ""} ${me.lastName ?? ""}`.trim(), status: p.status, adminComment: p.adminComment,
      createdAt: p.createdAt, updatedAt: p.updatedAt, withdrawalReason: p.withdrawalReason,
    }));
    const count = (s: string) => mine.filter(p => p.status === s).length;
    return {
      status: 200,
      data: {
        profile: {
          id: me.id, email: me.email, emailConfirmed: true, firstName: me.firstName, lastName: me.lastName, bio: null, role: me.role,
          isActive: true, avatarUrl: null, createdAt: "2026-12-17T17:03:46Z", updatedAt: null, middleName: null, birthYear: null,
          city: "Тирасполь", bookNumber: null, socialLinks: [], publicFields: ["FullName", "City"], phoneNumber: null,
          avatarThumbnailUrl: null, avatarCrop: null, avatarStatus: null, avatarPreviewUrl: null, isProfileClosed: false, userLogin: null,
          displayName: null, organizations: [], coverUrl: null, coverStatus: null, coverPreviewUrl: null,
        },
        activities,
        upcomingEvents: world.events.filter(e => e.status === "Published" && !active.has(e.id)),
        stats: {
          totalApplied: mine.filter(p => p.status !== "Withdrawn").length, approved: count("Approved"),
          attended: count("AttendanceConfirmed"), pending: count("Pending"), rejected: count("Rejected"),
        },
      },
    };
  });
  return { calls: () => calls };
}
