import { act } from "@testing-library/react";
import type { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { ConfirmProvider } from "../components/ui/ConfirmDialog";
import { FakeServer, type RouteHandler, type RouteResult } from "./fakeServer";
import { PhpWorld, phpUser, type PhpRole } from "./phpBackend";
import { renderRoutes } from "./render";

export const MY_ID = "0a000000-0000-4000-8000-000000000001";
export const ok = (data: unknown): RouteResult => ({ status: 200, data });
export const settle = () => act(async () => { await new Promise(r => setTimeout(r, 100)); });

function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return user ? <>{children}</> : null;
}

/** Поддельный сервер с ответами в формате PHP и страница под вошедшим пользователем. */
export function signedInPage() {
  localStorage.clear();
  const server = new FakeServer();
  const world = new PhpWorld(server);
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  Element.prototype.scrollIntoView = () => {}; // в jsdom метода нет
  return {
    server, world,
    /** Маршрут, который проверяется раньше остальных. */
    route(key: string, handler: RouteHandler | RouteResult) {
      const h: RouteHandler = typeof handler === "function" ? handler : () => handler;
      server.routes = new Map([[key, h], ...[...server.routes].filter(([k]) => k !== key)]);
    },
    show(role: PhpRole, node: ReactNode) {
      world.signIn(phpUser(1, { id: MY_ID, role, firstName: "Анна", lastName: "Петрова", adminSections: null }));
      return renderRoutes([{ path: "/", element: <SignedIn><ConfirmProvider>{node}</ConfirmProvider></SignedIn> }]);
    },
  };
}
