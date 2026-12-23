import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./AuthContext";
import { FakeServer } from "../test/fakeServer";
import { getAccessToken, getRefreshToken, setTokens } from "../auth/session";

let server: FakeServer;
let auth: ReturnType<typeof useAuth>;

function Probe() {
  auth = useAuth();
  return <div data-testid="state">{auth.loading ? "loading" : auth.unavailable ? "unavailable" : auth.user ? "user:" + auth.user.email : "guest"}</div>;
}

const mount = () => render(<AuthProvider><Probe /></AuthProvider>);
const settled = async (expected: string) => waitFor(() => expect(screen.getByTestId("state").textContent).toBe(expected));

beforeEach(() => {
  cleanup();
  localStorage.clear();
  server = new FakeServer();
});

describe("session restoration on startup", () => {
  it("Case C: no tokens → guest, no network calls", async () => {
    mount();
    await settled("guest");
    expect(server.requestLog).toEqual([]);
  });

  it("Case A: valid access token → loads the user without refresh", async () => {
    setTokens("A1", "R1");
    mount();
    await settled("user:u@example.test");
    expect(server.refreshCalls.length).toBe(0);
  });

  it("Case A: expired access token + valid refresh token → one refresh, then the user is loaded", async () => {
    setTokens("A0-expired", "R1");
    mount();
    await settled("user:u@example.test");
    expect(server.refreshCalls).toEqual(["R1"]);
    expect(getAccessToken()).toBe("A2");
    expect(getRefreshToken()).toBe("R2");
  });

  it("Case B: refresh token but no access token → refresh first, then the user is loaded", async () => {
    localStorage.setItem("refreshToken", "R1");
    mount();
    await settled("user:u@example.test");
    expect(server.refreshCalls).toEqual(["R1"]);
    expect(server.requestLog).toEqual(["POST /api/auth/refresh", "GET /api/users/me"]);
    expect(getAccessToken()).toBe("A2");
  });

  it("Case D: invalid refresh token → session cleared, guest", async () => {
    localStorage.setItem("refreshToken", "R-revoked");
    mount();
    await settled("guest");
    expect(getRefreshToken()).toBeNull();
    expect(getAccessToken()).toBeNull();
  });

  it("Case D: expired access + rejected refresh → session cleared, guest", async () => {
    setTokens("A0-expired", "R1");
    server.refreshMode = "reject401";
    mount();
    await settled("guest");
    expect(getRefreshToken()).toBeNull();
  });

  it.each(["status429", "status503", "network"] as const)("temporary refresh failure (%s) keeps the session and reports 'unavailable'", async (mode) => {
    localStorage.setItem("refreshToken", "R1");
    server.refreshMode = mode;
    mount();
    await settled("unavailable");
    expect(getRefreshToken()).toBe("R1");
  });

  it.each([
    ["status503", /^На сервере сбой/],
    ["network", /^Не удалось связаться с сервером/],
    ["timeout", /^Сервер долго не отвечает/],
  ] as const)("refresh failure (%s) names the real cause", async (mode, reason) => {
    setTokens("A0-expired", "R1");
    server.refreshMode = mode;
    mount();
    await settled("unavailable");
    expect(auth.unavailableReason).toMatch(reason);
  });

  it("without a network the session check does not blame the server", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    localStorage.setItem("refreshToken", "R1");
    server.refreshMode = "network";
    mount();
    await settled("unavailable");
    expect(auth.unavailableReason).toMatch(/^Нет подключения к интернету/);
    vi.restoreAllMocks();
  });

  it("recovers via retrySession once the server is back", async () => {
    localStorage.setItem("refreshToken", "R1");
    server.refreshMode = "status503";
    mount();
    await settled("unavailable");

    server.refreshMode = "rotate";
    await act(async () => { await auth.retrySession(); });
    await settled("user:u@example.test");
  });
});

describe("FE-17: why the session ended", () => {
  it("a rejected session is reported as expired, a logout is not", async () => {
    setTokens("A0-expired", "R1");
    server.refreshMode = "reject401";
    mount();
    await settled("guest");
    expect(auth.sessionExpired).toBe(true);

    cleanup();
    server.refreshMode = "rotate";
    setTokens("A1", "R1");
    mount();
    await settled("user:u@example.test");
    await act(async () => { await auth.logout(); });
    await settled("guest");
    expect(auth.sessionExpired).toBe(false);
  });
});

describe("logout through the context", () => {
  it("makes the app unauthenticated even with an expired access token", async () => {
    setTokens("A1", "R1");
    mount();
    await settled("user:u@example.test");
    server.validAccess = "A-rotated-away"; // access стал недействителен

    await act(async () => { await auth.logout(); });

    await settled("guest");
    expect(server.logoutCalls).toEqual([{ refreshToken: "R1", authorization: undefined }]);
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });

  it("a rejected refresh during normal use drops the user to guest", async () => {
    setTokens("A1", "R1");
    mount();
    await settled("user:u@example.test");

    server.validAccess = "A-other";
    server.refreshMode = "reject401";
    await act(async () => { await auth.refreshUser(); });

    await settled("guest");
  });
});

describe("session ended from another device", () => {
  const sessionCheck = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); };

  afterEach(() => { vi.useRealTimers(); });

  it("signs the device out by itself within a minute, without any action of the user", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setTokens("A1", "R1");
    mount();
    await settled("user:u@example.test");

    server.validAccess = "A-ended";
    server.refreshMode = "reject401";
    await sessionCheck();

    await settled("guest");
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });

  it("keeps the user signed in while the check only meets a temporary failure", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setTokens("A1", "R1");
    mount();
    await settled("user:u@example.test");

    server.validAccess = "A-other";
    server.refreshMode = "status503";
    await sessionCheck();

    expect(screen.getByTestId("state").textContent).toBe("user:u@example.test");
    expect(getRefreshToken()).toBe("R1");
  });
});

describe("periodic session check applies the fresh profile (FE-4)", () => {
  const sessionCheck = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); };

  afterEach(() => { vi.useRealTimers(); });

  it("a role taken away by an administrator reaches the interface within a minute, without a reload", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setTokens("A1", "R1");
    server.me = { id: "u1", email: "u@example.test", role: "Organizer" };
    mount();
    await settled("user:u@example.test");
    expect(auth.isOrganizer).toBe(true);

    server.me = { id: "u1", email: "u@example.test", role: "Volunteer" };
    await sessionCheck();

    await waitFor(() => expect(auth.isOrganizer).toBe(false));
    expect(auth.user?.role).toBe("Volunteer");
  });

  it("narrowed admin sections are applied by the check", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setTokens("A1", "R1");
    server.me = { id: "u1", email: "u@example.test", role: "Admin", adminSections: null };
    mount();
    await settled("user:u@example.test");
    expect(auth.isSystemAdmin).toBe(true);

    server.me = { id: "u1", email: "u@example.test", role: "Admin", adminSections: ["news"] };
    await sessionCheck();

    await waitFor(() => expect(auth.isSystemAdmin).toBe(false));
  });

  it("a blocked account (the server answers 401 and refuses refresh) is signed out by the check", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setTokens("A1", "R1");
    mount();
    await settled("user:u@example.test");

    server.validAccess = "A-blocked";
    server.refreshMode = "reject401";
    await sessionCheck();

    await settled("guest");
    expect(getRefreshToken()).toBeNull();
  });

  it("a check answered after logout does not bring the user back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setTokens("A1", "R1");
    mount();
    await settled("user:u@example.test");

    server.holdProtectedUrl = "/api/users/me";
    await sessionCheck();
    await act(async () => { await auth.logout(); });
    await settled("guest");

    await act(async () => { server.releaseProtected(); await vi.advanceTimersByTimeAsync(0); });
    expect(screen.getByTestId("state").textContent).toBe("guest");
  });

  it("an unchanged answer does not reset an unsaved form draft (the profile form resets on every new user object)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setTokens("A1", "R1");
    server.me = { id: "u1", email: "u@example.test", role: "Volunteer", bio: "сохранённое" };
    // Как ProfilePage: форма заполняется из профиля в useEffect(..., [user]).
    function BioForm() {
      const { user } = useAuth();
      const [bio, setBio] = useState("");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- нарочно повторяем паттерн ProfilePage.tsx (resetForm по [user])
      useEffect(() => { if (user) setBio(String(user.bio ?? "")); }, [user]);
      return <input aria-label="bio" value={bio} onChange={e => setBio(e.target.value)} />;
    }
    render(<AuthProvider><Probe /><BioForm /></AuthProvider>);
    await settled("user:u@example.test");
    await waitFor(() => expect((screen.getByLabelText("bio") as HTMLInputElement).value).toBe("сохранённое"));
    const userBefore = auth.user;

    fireEvent.change(screen.getByLabelText("bio"), { target: { value: "черновик" } });
    await sessionCheck();
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(0); });

    expect(server.requestLog.filter(r => r === "GET /api/users/me").length).toBeGreaterThanOrEqual(3);
    expect(auth.user).toBe(userBefore);
    expect((screen.getByLabelText("bio") as HTMLInputElement).value).toBe("черновик");
  });

  it("a check answered after a fresh refreshUser does not roll the saved profile back (NEW-24)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setTokens("A1", "R1");
    let current: Record<string, unknown> = { id: "u1", email: "u@example.test", role: "Volunteer", bio: "старое" };
    let releaseStale: (() => void) | null = null;
    let meCalls = 0;
    server.routes.set("GET /api/users/me", () => {
      meCalls++;
      if (meCalls !== 2) return { status: 200, data: current };
      // Вторая — периодическая проверка: сервер прочитал профиль ДО сохранения, ответ задержался в сети.
      const snapshot = { ...current };
      return new Promise(resolve => { releaseStale = () => resolve({ status: 200, data: snapshot }); });
    });
    mount();
    await settled("user:u@example.test");

    await sessionCheck();                       // проверка ушла и висит
    expect(releaseStale).not.toBeNull();
    current = { ...current, bio: "новое" };     // пользователь сохранил профиль
    await act(async () => { await auth.refreshUser(); });
    expect(auth.user?.bio).toBe("новое");

    await act(async () => { releaseStale?.(); await vi.advanceTimersByTimeAsync(0); });
    expect(auth.user?.bio).toBe("новое");
  });
});
