import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import axios from "axios";
import { usersApi } from "../api/users";
import { authApi } from "../api/auth";
import { clearSession, getAccessToken, hasSession, isRefreshUnavailable, lastRefreshError, onSessionCleared, refreshSession } from "../auth/session";
import { mapApiError } from "../utils/apiError";
import type { UserResponseDto } from "../types/user";
import type { LoginDto, RegisterDto } from "../types/auth";
import { canUseSection, type AdminSectionKey } from "../utils/adminSections";

interface AuthCtx {
  user: UserResponseDto | null;
  /** Идёт первичное восстановление сессии. */
  loading: boolean;
  /** Сессия есть, но проверить её сейчас нельзя (сеть/5xx/429). Токены сохранены, пользователь не разлогинен. */
  unavailable: boolean;
  /** Сессия закончилась сама, а не по кнопке «Выйти»: страница входа объясняет это. */
  sessionExpired: boolean;
  /** Почему сессию не удалось проверить: нет связи или сбой на сервере. */
  unavailableReason: string;
  isAdmin: boolean;
  /** Администратор без ограничений (видит и системные страницы). */
  isSystemAdmin: boolean;
  /** Открыт ли администратору раздел панели; для не-администратора всегда false. */
  canUse: (section: AdminSectionKey) => boolean;
  /** Организатор (глобальная роль). Кабинет организатора доступен также администратору. */
  isOrganizer: boolean;
  login: (dto: LoginDto) => Promise<void>;
  register: (dto: RegisterDto) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  /** Повторная попытка восстановить сессию после временного сбоя. */
  retrySession: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

const SESSION_CHECK_INTERVAL_MS = 60_000;

/** 401, который остался после попытки refresh и НЕ связан с временной недоступностью refresh. */
const isDefinitiveUnauthorized = (err: unknown) =>
  axios.isAxiosError(err) && err.response?.status === 401 && !isRefreshUnavailable(err);

/** Сервер отверг сессию. Если её уже нет (очистил refresh или человек вышел сам), причина выхода не меняется. */
const endExpiredSession = () => { if (hasSession()) clearSession(true); };

/** Тот же профиль, что уже показан: новый объект не нужен (иначе эффекты с зависимостью [user] сбрасывали бы формы). */
const sameProfile = (a: UserResponseDto | null, b: UserResponseDto) => a !== null && JSON.stringify(a) === JSON.stringify(b);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserResponseDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [unavailableReason, setUnavailableReason] = useState("");
  /** Растёт при каждом применении профиля из restore/login/refreshUser: ответ проверки, ушедшей раньше, уже устарел. */
  const profileWrites = useRef(0);

  /**
   * Восстановление сессии (при старте и по «Повторить»):
   *  - нет токенов → гость;
   *  - есть access → /api/users/me; при 401 перехватчик сам делает один refresh и повторяет запрос;
   *  - нет access, но есть refresh → сначала refresh, затем /me;
   *  - refresh недействителен → сессия очищена, гость;
   *  - временный сбой → токены остаются, unavailable=true.
   */
  const restoreSession = useCallback(async () => {
    setUnavailable(false);
    if (!hasSession()) { setUser(null); return; }
    try {
      if (!getAccessToken()) {
        const result = await refreshSession();
        if (result === "invalid") { setUser(null); return; }
        if (result === "unavailable") { setUnavailableReason(mapApiError(lastRefreshError())); setUnavailable(true); return; }
      }
      const me = await usersApi.getMe();
      profileWrites.current++;
      setUser(me);
    } catch (err) {
      if (isDefinitiveUnauthorized(err)) { endExpiredSession(); setUser(null); }
      else {
        // 401 с пометкой «refresh не удался»: причина в ответе на refresh, а не в самом 401.
        setUnavailableReason(mapApiError(isRefreshUnavailable(err) ? lastRefreshError() : err));
        setUnavailable(true);
      }
    }
  }, []);

  useEffect(() => {
    void restoreSession().finally(() => setLoading(false));
  }, [restoreSession]);

  // Одна точка выхода из состояния «аутентифицирован»: refresh отклонён, logout, выход в другой вкладке.
  useEffect(() => onSessionCleared(expired => { setUser(null); setUnavailable(false); setSessionExpired(expired); }), []);

  // Сеанс могли завершить с другого устройства: проверяем раз в минуту и при возвращении на вкладку.
  // 401 после неудачного refresh очищает сессию — устройство выходит из аккаунта само. Временный сбой игнорируется.
  // Свежий профиль применяется: снятая роль или суженные разделы админки видны без перезагрузки.
  const signedIn = user !== null;
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    const verify = async () => {
      if (document.visibilityState === "hidden" || !hasSession()) return;
      const writesAtStart = profileWrites.current;
      try {
        const me = await usersApi.getMe();
        // Ответ, пришедший после выхода или размонтирования, не должен вернуть пользователя;
        // ответ, обогнанный свежим refreshUser (сохранили профиль, пока шла проверка), не должен его откатить.
        if (!active || !hasSession() || profileWrites.current !== writesAtStart) return;
        setUser(prev => (sameProfile(prev, me) ? prev : me));
      }
      catch (err) { if (isDefinitiveUnauthorized(err)) { endExpiredSession(); setUser(null); } }
    };
    const timer = window.setInterval(() => { void verify(); }, SESSION_CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", verify);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", verify); };
  }, [signedIn]);

  /** Перечитать профиль (после правок). Временный сбой не разлогинивает: прежний user сохраняется. */
  const refreshUser = useCallback(async () => {
    try {
      const me = await usersApi.getMe();
      profileWrites.current++;
      setUser(me);
    } catch (err) {
      if (isDefinitiveUnauthorized(err)) { endExpiredSession(); setUser(null); }
    }
  }, []);

  const login = async (dto: LoginDto) => {
    await authApi.login(dto);
    try {
      const me = await usersApi.getMe();
      profileWrites.current++;
      setUser(me);
    } catch (err) {
      clearSession(); // не оставляем «полусессию»: токены есть, а профиль загрузить не удалось
      throw err;
    }
  };
  // Регистрация не аутентифицирует: сервер отвечает 202 без токенов, вход — после подтверждения email.
  const register = async (dto: RegisterDto) => { await authApi.register(dto); };
  const logout = async () => { await authApi.logout(); setUser(null); setUnavailable(false); };

  return (
    <Ctx.Provider value={{ user, loading, unavailable, sessionExpired, unavailableReason, isAdmin: user?.role === "Admin", isSystemAdmin: user?.role === "Admin" && user.adminSections == null, canUse: (section) => user?.role === "Admin" && canUseSection(user.adminSections, section), isOrganizer: user?.role === "Organizer", login, register, logout, refreshUser, retrySession: restoreSession }}>
      {children}
    </Ctx.Provider>
  );
}
export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth outside provider");
  return ctx;
}
