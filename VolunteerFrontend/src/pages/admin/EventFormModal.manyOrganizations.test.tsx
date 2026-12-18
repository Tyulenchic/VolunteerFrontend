import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../../context/AuthContext";
import { resetEventCategories } from "../../utils/eventCategories";
import { FakeServer } from "../../test/fakeServer";
import { PhpWorld, phpPaging, phpUser } from "../../test/phpBackend";
import { renderRoutes } from "../../test/render";
import { EventFormModal } from "./EventFormModal";

/**
 * Реестр FE-20 / FE-21: списки, которые берут одну страницу (take=100) и молча теряют остальное.
 * Форма мероприятия администратора: «Организация» строится из GET /api/organizations?take=100.
 * При 150 организациях 50 из них выбрать нельзя, и форма об этом не говорит.
 * DoD: догрузка (или поиск) — или явное сообщение об ограничении. Тест принимает любое из двух.
 * Сервер — модель PHP OrganizationsController::list (Paging: take ≤ 100, ответ {items, totalCount, skip, take}).
 */

let server: FakeServer;
let world: PhpWorld;

const org = (n: number) => ({
  id: `0e000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`, name: `Организация ${String(n).padStart(3, "0")}`, shortName: null, level: "Other",
  categories: [], movementsCount: 0, shortDescription: "Описание", city: "Тирасполь", logoUrl: null, logoThumbnailUrl: null, logoCrop: null,
  coverThumbnailUrl: null, coverCrop: null, volunteerCount: 0, publishedEventsCount: 0, isActive: true,
});

function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : null;
}

function serveOrganizations(count: number) {
  const all = Array.from({ length: count }, (_, i) => org(i + 1));
  server.routes.set("GET /api/organizations", ({ params }) => {
    const [skip, take] = phpPaging(params.skip, params.take, 20);
    return { status: 200, data: { items: all.slice(skip, skip + take), totalCount: all.length, skip, take } };
  });
}

beforeEach(() => {
  cleanup();
  localStorage.clear();
  resetEventCategories();
  server = new FakeServer();
  world = new PhpWorld(server);
  world.signIn(phpUser(100, { role: "Admin", adminSections: null }));
});

async function openForm() {
  renderRoutes([{ path: "/", element: <SignedIn><EventFormModal isOpen onClose={() => {}} onSuccess={() => {}} /></SignedIn> }]);
  await screen.findByRole("button", { name: "Создать мероприятие" }, { timeout: 3000 });
  await waitFor(() => expect(server.requestLog).toContain("GET /api/organizations"));
}

const optionNames = () => [...document.querySelectorAll("option")].map(o => o.textContent ?? "");
const LIMIT_NOTICE = /показаны (первые|не все)|уточните|найдите организацию|ещё \d+|из \d+ организаций/i;

describe("FE-20: выбор организации в форме мероприятия при >100 организациях", () => {
  it("контроль: 100 организаций — все в списке", async () => {
    serveOrganizations(100);
    await openForm();
    await waitFor(() => expect(optionNames()).toContain("Организация 100"));
  });

  it("150 организаций: 150-я доступна для выбора, или форма прямо говорит об ограничении", async () => {
    serveOrganizations(150);
    await openForm();
    await waitFor(() => expect(optionNames()).toContain("Организация 100"));

    const reachable = optionNames().includes("Организация 150");
    const told = screen.queryAllByText(LIMIT_NOTICE).length > 0;
    expect(reachable || told, "организации 101–150 молча пропали из списка").toBe(true);
  });
});
