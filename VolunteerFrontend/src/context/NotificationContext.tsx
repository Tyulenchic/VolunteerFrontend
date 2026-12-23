import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type NType = "success" | "error" | "info";
interface Notif { id: number; msg: string; type: NType; }
/** Ошибку нужно успеть прочитать, поэтому она висит дольше; любое сообщение можно закрыть. */
const SHOW_MS: Record<NType, number> = { success: 3500, info: 3500, error: 10_000 };
interface NCtx { notify: (msg: string, type?: NType) => void; }
const Ctx = createContext<NCtx | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Notif[]>([]);
  const counter = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  // Провайдер размонтирован — таймеры не нужны: иначе они срабатывают уже без страницы (в тестах «window is not defined», PROC-8).
  useEffect(() => {
    const pending = timers.current;
    return () => { pending.forEach(clearTimeout); pending.clear(); };
  }, []);
  const notify = useCallback((msg: string, type: NType = "success") => {
    const id = ++counter.current;
    setItems(p => [...p, { id, msg, type }]);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setItems(p => p.filter(n => n.id !== id));
    }, SHOW_MS[type]);
    timers.current.add(timer);
  }, []);
  const icon = (t: NType) => t === "success" ? "fa-check-circle" : t === "error" ? "fa-exclamation-circle" : "fa-info-circle";
  const bg = (t: NType) => t === "success" ? "bg-green-500" : t === "error" ? "bg-red-500" : "bg-blue-500";
  return (
    <Ctx.Provider value={{ notify }}>
      {children}
      <div className="fixed top-20 right-4 z-[70] flex flex-col gap-2 pointer-events-none" aria-live="polite">
        {items.map(n => (
          <div key={n.id} role={n.type === "error" ? "alert" : undefined}
            className={"pointer-events-auto max-w-[min(26rem,calc(100vw-2rem))] py-2 pl-5 pr-2 rounded-xl shadow-lg text-white text-sm font-medium flex items-center gap-2 anim-slide " + bg(n.type)}>
            <i className={"fas " + icon(n.type)} />
            <span className="min-w-0 flex-1 break-words">{n.msg}</span>
            <button type="button" aria-label="Скрыть сообщение" onClick={() => setItems(p => p.filter(i => i.id !== n.id))}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-white/20"><i className="fas fa-xmark" aria-hidden /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
export function useNotification() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useNotification outside provider");
  return ctx;
}
