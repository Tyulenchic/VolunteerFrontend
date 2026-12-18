import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { FakeServer } from "../../test/fakeServer";
import { renderRoutes } from "../../test/render";
import { UserProfilePage } from "./UserProfilePage";

/**
 * Реестр FE-16 / CONTRACT-7: ссылки из данных (socialLinks профиля) выводятся в href без проверки схемы.
 * Новые данные PHP проверяет (ProfileData::isSafeHttpsUrl, см. API-тест UnsafeLinkRejectionTest), но в базе могут быть
 * записи старше этой проверки (импорт из WordPress). React 19 подменяет javascript: на «заблокированную» ссылку, но
 * ссылка всё равно рисуется и ведёт на javascript:. Ожидание по DoD (safeHref): на экран попадают только http(s)/mailto/tel.
 * Ответ GET /api/users/{id} — форма снята с настоящего PHP API (UserPresenter::public), сеть — FakeServer.
 */

const ID = "e2e00000-0000-4000-8000-000000000004";
let server: FakeServer;

const profile = (socialLinks: string[]) => ({
  id: ID, role: "Volunteer", createdAt: "2026-12-17T17:03:46Z", firstName: "Вера", lastName: "Волонтёр", middleName: null, birthYear: null,
  city: "Тирасполь", bookNumber: null, bio: "Люблю помогать", socialLinks, avatarUrl: null, events: [], phoneNumber: null, avatarThumbnailUrl: null,
  avatarCrop: null, organizations: [], isClosed: false, coverUrl: null,
});

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
  // jsdom: нет scrollIntoView (API браузера, не приложения)
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
});

async function openProfile(links: string[]) {
  server.routes.set("GET /api/users/:id", () => ({ status: 200, data: profile(links) }));
  renderRoutes([{ path: "/users/:id", element: <UserProfilePage /> }], [`/users/${ID}`]);
  fireEvent.click(await screen.findByRole("tab", { name: /Информация/ }, { timeout: 3000 }));
  await screen.findAllByText("Люблю помогать");
}

const hrefs = () => [...document.querySelectorAll("a[href]")].map(a => a.getAttribute("href") ?? "");

describe("FE-16: небезопасные ссылки из профиля", () => {
  it("контроль: обычная https-ссылка показана", async () => {
    await openProfile(["https://vk.com/vera"]);
    expect(hrefs()).toContain("https://vk.com/vera");
  });

  for (const bad of ["javascript:alert(document.cookie)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:msgbox(1)"]) {
    it(`ссылка «${bad.trim().slice(0, 24)}…» не попадает в href, соседняя https-ссылка остаётся`, async () => {
      await openProfile([bad, "https://t.me/vera"]);

      const unsafe = hrefs().filter(h => !/^(https?:|mailto:|tel:|\/|#)/i.test(h.trim()));
      expect(unsafe, "ссылки с опасной схемой на экране").toEqual([]);
      expect(hrefs()).toContain("https://t.me/vera");
    });
  }
});
