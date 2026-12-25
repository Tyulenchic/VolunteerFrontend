import { vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { ConfirmProvider } from "../components/ui/ConfirmDialog";
import { FakeServer, type RouteHandler, type RouteResult } from "./fakeServer";
import { PhpWorld, php403, php500, phpUser, type PhpRole } from "./phpBackend";
import { renderRoutes } from "./render";

/** Общая обвязка UX-аудита: поддельный сервер с ответами в формате PHP и вход под нужной ролью. */
export const ME_ID = "0a000000-0000-4000-8000-000000000001";
export const FAULTS: [string, RouteResult][] = [["500", php500], ["403", php403], ["таймаут", "timeout"]];
export const RETRY = /Повторить|Попробовать|Обновить/;

export const ok = (data: unknown): RouteResult => ({ status: 200, data });
export const paged = (items: unknown[] = []) => ok({ items, totalCount: items.length, skip: 0, take: 100 });
export const settle = (ms = 150) => act(async () => { await new Promise(r => setTimeout(r, ms)); });

function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : null;
}

export function uxWorld() {
  cleanup();
  localStorage.clear();
  const server = new FakeServer();
  const world = new PhpWorld(server);
  window.matchMedia = window.matchMedia ?? ((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as MediaQueryList);
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  Element.prototype.scrollIntoView = () => {}; // в jsdom метода нет

  return {
    server, world,
    /** Маршрут, который проверяется раньше остальных. */
    route(key: string, handler: RouteHandler | RouteResult) {
      const h: RouteHandler = typeof handler === "function" ? handler : () => handler;
      server.routes = new Map([[key, h], ...[...server.routes].filter(([k]) => k !== key)]);
    },
    calls: (line: string) => server.requestLog.filter(r => r === line).length,
    signIn: (role: PhpRole) => world.signIn(phpUser(1, { id: ME_ID, role, firstName: "Анна", lastName: "Петрова", adminSections: null })),
    /** Страница для гостя. */
    show: (node: ReactNode, path = "/", at = "/") => renderRoutes([{ path, element: <ConfirmProvider>{node}</ConfirmProvider> }], [at]),
    /** Страница для вошедшего пользователя. */
    showAs(role: PhpRole, node: ReactNode, path = "/", at = "/") {
      this.signIn(role);
      return renderRoutes([{ path, element: <SignedIn><ConfirmProvider>{node}</ConfirmProvider></SignedIn> }], [at]);
    },
  };
}
export type UxWorld = ReturnType<typeof uxWorld>;
