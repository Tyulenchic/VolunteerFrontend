import logoMark from '../../assets/logo-mark.webp';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { AdminScopeContext } from '../../components/ui/AdminScope';
import { Avatar } from '../../components/ui/Avatar';
import { ConfirmProvider } from '../../components/ui/ConfirmDialog';
import { NotificationBell } from '../../components/ui/NotificationBell';
import { navBadges, useAdminNavCounters, type NavBadge } from '../../utils/adminCounters';
import type { AdminSectionKey } from '../../utils/adminSections';

/** `section` — раздел, который нужно открыть администратору контента; 'system' — только системному администратору. */
interface NavItem {
  to: string; icon: string; label: string; section?: AdminSectionKey | 'system';
  /** Страница открыта, но в меню системного администратора её нет: у него она — кнопка на странице «Пользователи». */
  hiddenForSystemAdmin?: boolean;
}
interface NavGroup { title: string; items: NavItem[]; }

const NAV: NavGroup[] = [
  { title: 'Обзор', items: [
    { to: '/admin',           icon: 'fa-gauge-high', label: 'Дашборд', section: 'dashboard' },
    { to: '/admin/analytics', icon: 'fa-chart-line', label: 'Аналитика', section: 'analytics' },
  ]},
  { title: 'Платформа', items: [
    { to: '/admin/events',         icon: 'fa-calendar-days',  label: 'Мероприятия', section: 'events' },
    { to: '/admin/participations', icon: 'fa-clipboard-list', label: 'Заявки', section: 'participations' },
    { to: '/admin/users',          icon: 'fa-users',          label: 'Пользователи', section: 'users' },
    { to: '/admin/organizations',  icon: 'fa-building-columns', label: 'Организации', section: 'organizations' },
    { to: '/admin/feedback',       icon: 'fa-envelope',       label: 'Обращения', section: 'feedback' },
  ]},
  { title: 'Координация', items: [
    { to: '/admin/coordination',  icon: 'fa-list-check',         label: 'Задачи и команды', section: 'events' },
    { to: '/admin/help-requests', icon: 'fa-hand-holding-heart', label: 'Заявки на помощь', section: 'events' },
    { to: '/admin/volunteers',    icon: 'fa-address-book',       label: 'База волонтёров', section: 'users', hiddenForSystemAdmin: true },
    { to: '/admin/reports',       icon: 'fa-chart-column',       label: 'Отчёты', section: 'events' },
  ]},
  { title: 'Контент', items: [
    { to: '/admin/news',   icon: 'fa-newspaper', label: 'Новости', section: 'news' },
    { to: '/admin/videos', icon: 'fa-video',     label: 'Видеоотчёты', section: 'videos' },
    { to: '/admin/moderation', icon: 'fa-user-check', label: 'Модерация', section: 'moderation' },
    { to: '/admin/content', icon: 'fa-pen-to-square', label: 'Тексты сайта', section: 'content' },
    { to: '/admin/booklets', icon: 'fa-id-card', label: 'Книжки', section: 'booklets' },
  ]},
  { title: 'Система', items: [
    { to: '/admin/system',    icon: 'fa-heart-pulse',       label: 'Состояние системы', section: 'system' },
    { to: '/admin/audit-log', icon: 'fa-clock-rotate-left', label: 'Журнал действий', section: 'system' },
    { to: '/admin/requests',  icon: 'fa-list-check',        label: 'Журнал запросов', section: 'system' },
    { to: '/admin/database',  icon: 'fa-database',          label: 'База данных', section: 'system' },
  ]},
];

// Кабинет организатора использует ту же оболочку, что и панель администратора, но со своей навигацией.
const ORGANIZER_NAV: NavGroup[] = [
  { title: 'Обзор', items: [
    { to: '/organizer', icon: 'fa-gauge-high', label: 'Обзор' },
  ]},
  { title: 'Волонтёры', items: [
    { to: '/organizer/applications',   icon: 'fa-user-plus',      label: 'Заявки в организацию' },
    { to: '/organizer/participations', icon: 'fa-clipboard-list', label: 'Заявки на мероприятия' },
    { to: '/organizer/volunteers',     icon: 'fa-address-book',   label: 'База волонтёров' },
  ]},
  { title: 'Координация', items: [
    { to: '/organizer/coordination',  icon: 'fa-list-check',         label: 'Задачи и команды' },
    { to: '/organizer/help-requests', icon: 'fa-hand-holding-heart', label: 'Заявки на помощь' },
    { to: '/organizer/reports',       icon: 'fa-chart-column',       label: 'Отчёты' },
  ]},
  { title: 'Организация', items: [
    { to: '/organizer/events',        icon: 'fa-calendar-days',   label: 'Мероприятия' },
    { to: '/organizer/posts',         icon: 'fa-images',          label: 'Публикации' },
    { to: '/organizer/videos',        icon: 'fa-film',            label: 'Видео' },
    { to: '/organizer/organizations', icon: 'fa-building-columns', label: 'Моя организация' },
  ]},
];

const titlesOf = (nav: NavGroup[]): Record<string, { title: string; group: string }> =>
  Object.fromEntries(nav.flatMap(g => g.items.map(i => [i.to, { title: i.label, group: g.title }])));

const COLLAPSE_KEY = 'admin.sidebar.collapsed';
const readCollapsed = () => { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; } };

export function AdminLayout({ children, variant = 'admin' }: { children: ReactNode; variant?: 'admin' | 'organizer' }) {
  const organizer = variant === 'organizer';
  const { user, logout, isSystemAdmin, canUse } = useAuth();
  // Администратору контента остаются только открытые ему разделы; пустые группы не показываем.
  const visible = (item: NavItem) => organizer || item.section === undefined || (item.section === 'system' ? isSystemAdmin : canUse(item.section));
  const available = organizer ? ORGANIZER_NAV : NAV.map(g => ({ ...g, items: g.items.filter(visible) })).filter(g => g.items.length > 0);
  const nav = organizer ? available : available.map(g => ({ ...g, items: g.items.filter(i => !(i.hiddenForSystemAdmin && isSystemAdmin)) })).filter(g => g.items.length > 0);
  const home = organizer ? '/organizer' : '/admin';
  const { notify } = useNotification();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const counters = useAdminNavCounters(!organizer);
  const [sideOpen, setSideOpen] = useState(false);       // mobile drawer
  const [collapsed, setCollapsed] = useState(readCollapsed); // desktop rail

  useEffect(() => { setSideOpen(false); }, [pathname]);

  // На телефоне закрытая панель только сдвинута за экран: без inert клавиатура попадала бы в невидимые ссылки.
  const [desktop, setDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setDesktop(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const asideRef = useRef<HTMLElement>(null);
  useEffect(() => { if (sideOpen) asideRef.current?.querySelector<HTMLElement>('a, button')?.focus(); }, [sideOpen]);
  useEffect(() => {
    if (!sideOpen) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setSideOpen(false); };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [sideOpen]);

  const toggleCollapsed = () => setCollapsed(c => {
    try { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); } catch { /* storage unavailable: state just isn't remembered */ }
    return !c;
  });

  const handleLogout = async () => {
    await logout();
    notify('Вы вышли из системы', 'info');
    navigate('/');
  };

  const displayName = user?.firstName
    ? `${user.firstName}${user.lastName ? ' ' + user.lastName : ''}`
    : user?.email?.split('@')[0] ?? '';

  // Заголовок берём из всех открытых страниц, в том числе из тех, что скрыты в меню.
  const titles = titlesOf(available);
  // вложенные страницы (/organizer/organizations/:id) наследуют заголовок ближайшего раздела
  const section = Object.keys(titles).filter(p => pathname === p || pathname.startsWith(p + '/')).sort((a, b) => b.length - a.length)[0];
  const current = titles[section ?? home] ?? titles[home];
  // Закрытый раздел по прямой ссылке: уводим на первый открытый (или в профиль, если открытого нет).
  // Страница решается по самому точному пункту меню: «/admin» (Дашборд) — начало любого адреса админки,
  // поэтому открытый Дашборд не должен открывать, например, /admin/database.
  const page = NAV.flatMap(g => g.items)
    .filter(i => pathname === i.to || pathname.startsWith(i.to + '/'))
    .sort((a, b) => b.to.length - a.to.length)[0];
  const closed = !organizer && !!user && page !== undefined && !visible(page);
  if (closed) return <Navigate to={nav[0]?.items[0]?.to ?? '/profile'} replace />;
  // On desktop the rail can be collapsed; in the mobile drawer it is always expanded.
  const rail = collapsed ? 'lg:w-[68px]' : 'lg:w-[248px]';
  const labelCls = collapsed ? 'lg:hidden' : '';

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `relative group flex items-center gap-3 h-9 px-3 rounded-control text-[13.5px] font-medium transition-colors duration-150 no-underline ${collapsed ? 'lg:justify-center lg:px-0' : ''} ${
      isActive
        ? 'bg-brand-50 text-brand-700 before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-full before:bg-brand-500'
        : 'text-ink-500 hover:bg-white/5 hover:text-ink-900'
    }`;

  return (
    <AdminScopeContext.Provider value={true}>
      <ConfirmProvider>
        <div className="admin-shell flex h-dvh bg-canvas overflow-hidden">
          <a href="#admin-main" onClick={(e) => { e.preventDefault(); document.getElementById('admin-main')?.focus(); }} className="sr-only focus:not-sr-only focus:absolute focus:z-[60] focus:top-2 focus:left-2 focus:px-3 focus:py-2 focus:rounded-control focus:bg-brand-600 focus:text-white">
            К содержимому
          </a>

          {sideOpen && <div className="fixed inset-0 bg-black/60 backdrop-blur-[2px] z-40 lg:hidden anim-backdrop" onClick={() => setSideOpen(false)} />}

          {/* ── Sidebar ─────────────────────────────────────────── */}
          <aside ref={asideRef} inert={!desktop && !sideOpen}
            aria-label={organizer ? 'Навигация организатора' : 'Навигация администратора'}
            className={`glass fixed lg:static inset-y-0 left-0 z-50 w-[248px] max-w-[85vw] ${rail} border-r border-line flex flex-col shrink-0
              transition-[transform,width] duration-200 ease-out ${sideOpen ? 'translate-x-0 shadow-pop' : '-translate-x-full lg:translate-x-0'}`}
          >
            <div className={`flex items-center gap-3 h-14 px-4 shrink-0 border-b border-line ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
              <Link to={home} className="flex items-center gap-3 min-w-0 text-ink-900 no-underline" aria-label={organizer ? 'Волонтеры Приднестровья — кабинет организатора' : 'Волонтеры Приднестровья — панель управления'}>
                <img src={logoMark} alt="" aria-hidden="true" className="h-9 w-9 shrink-0 rounded-full object-contain" />
                <span className={`min-w-0 leading-tight ${labelCls}`}>
                  <span className="block font-heading font-bold text-[13.5px] truncate">Волонтеры ПМР</span>
                  <span className="block text-[11px] text-ink-400">{organizer ? 'Кабинет организатора' : 'Администрирование'}</span>
                </span>
              </Link>
              <button type="button" className="lg:hidden ml-auto icon-btn" onClick={() => setSideOpen(false)} aria-label="Закрыть меню"><i className="fas fa-xmark" /></button>
            </div>

            <nav className="flex-1 px-2.5 py-4 overflow-y-auto scroll-soft">
              {nav.map((group, gi) => (
                <div key={group.title} className={gi === 0 ? '' : 'mt-5'}>
                  <p className={`px-3 mb-1.5 eyebrow ${labelCls}`}>{group.title}</p>
                  {gi > 0 && collapsed && <div className="hidden lg:block mx-3 mb-2 border-t border-line" />}
                  <div className="space-y-0.5">
                    {group.items.map(item => (
                      <NavLink key={item.to} to={item.to} end={item.to === home} className={linkCls} title={collapsed ? item.label : undefined}>
                        <i className={`fas ${item.icon} w-4 text-center text-[13px]`} />
                        <span className={labelCls}>{item.label}</span>
                        <NavBadges badges={navBadges(item.to, counters)} collapsed={collapsed} />
                      </NavLink>
                    ))}
                  </div>
                </div>
              ))}
            </nav>

            <div className="p-2.5 border-t border-line space-y-1">
              <Link to="/" title="Открыть сайт" className={`flex items-center gap-3 h-9 px-3 rounded-control text-[13px] text-ink-500 hover:bg-white/5 hover:text-ink-900 no-underline ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
                <i className="fas fa-arrow-up-right-from-square w-4 text-center text-[12px]" /><span className={labelCls}>Открыть сайт</span>
              </Link>
              <button type="button" onClick={toggleCollapsed} aria-pressed={collapsed} title={collapsed ? 'Развернуть меню' : 'Свернуть меню'}
                className="hidden lg:flex w-full items-center gap-3 h-9 px-3 rounded-control text-[13px] text-ink-500 hover:bg-white/5 hover:text-ink-900 justify-start data-[c=true]:justify-center data-[c=true]:px-0" data-c={collapsed}>
                <i className={`fas ${collapsed ? 'fa-angles-right' : 'fa-angles-left'} w-4 text-center text-[12px]`} />{!collapsed && <span>Свернуть</span>}
              </button>
              <div className={`flex items-center gap-3 pt-2 mt-1 border-t border-line px-1 ${collapsed ? 'lg:flex-col lg:gap-2' : ''}`}>
                {/* Аватар и имя ведут в свой профиль на сайте */}
                <Link to="/profile" title="Мой профиль" aria-label={`Мой профиль: ${displayName}`}
                  className={`group flex min-w-0 flex-1 items-center gap-3 rounded-control -m-1 p-1 no-underline hover:bg-white/5 ${collapsed ? 'lg:flex-none lg:justify-center' : ''}`}>
                  <span className="shrink-0 rounded-full ring-2 ring-transparent group-hover:ring-brand-500 transition"><Avatar name={displayName} src={user?.avatarUrl} size="md" /></span>
                  <span className={`min-w-0 flex-1 ${labelCls}`}>
                    <span className="block text-ink-900 text-[13px] font-semibold truncate">{displayName}</span>
                    <span className="block meta">{user?.role === 'Admin' ? 'Администратор' : 'Организатор'} · профиль</span>
                  </span>
                </Link>
                <button onClick={handleLogout} title="Выйти" aria-label="Выйти" className="icon-btn is-danger"><i className="fas fa-right-from-bracket" /></button>
              </div>
            </div>
          </aside>

          {/* ── Main ────────────────────────────────────────────── */}
          <div className="flex-1 flex flex-col min-w-0">
            <header className="glass flex items-center gap-2 h-14 px-3 sm:px-5 border-b border-line shrink-0 z-30">
              <button className="lg:hidden icon-btn" onClick={() => setSideOpen(true)} aria-label="Открыть меню" aria-expanded={sideOpen}><i className="fas fa-bars" /></button>
              <nav aria-label="Хлебные крошки" className="flex items-center gap-2 text-[13px] min-w-0">
                <span className="text-ink-400 hidden sm:inline">{current.group}</span>
                <i className="fas fa-chevron-right text-[9px] text-ink-300 hidden sm:inline" />
                <span className="font-semibold text-ink-900 truncate">{current.title}</span>
              </nav>
              <div className="ml-auto flex items-center gap-1">
                <NotificationBell source={organizer ? 'organizer' : 'admin'} />
              </div>
            </header>

            <main id="admin-main" tabIndex={-1} className="flex-1 overflow-y-auto overflow-x-hidden scroll-soft outline-none">
              <div key={pathname} className="max-w-[100rem] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 anim-page">
                {children}
              </div>
            </main>
          </div>
        </div>
      </ConfirmProvider>
    </AdminScopeContext.Provider>
  );
}

const BADGE_TONE: Record<NavBadge['tone'], string> = {
  action: 'bg-brand-500 text-white',
  warn: 'bg-warning-600 text-[#1a1306]',
  muted: 'bg-white/10 text-ink-500',
};

/**
 * Числа у пункта меню. В развёрнутом меню каждое число отдельным кружком с подсказкой; в свёрнутом — один кружок с
 * суммой того, что ждёт решения (черновики там не считаются, чтобы не отвлекать).
 */
function NavBadges({ badges, collapsed }: { badges: NavBadge[]; collapsed: boolean }) {
  if (badges.length === 0) return null;
  const fmt = (n: number) => (n > 99 ? '99+' : String(n));
  const label = badges.map(b => b.label).join('. ');
  const urgent = badges.filter(b => b.tone !== 'muted');
  const total = urgent.reduce((s, b) => s + b.count, 0);
  return (
    <>
      <span className={`ml-auto flex items-center gap-1 ${collapsed ? 'lg:hidden' : ''}`} title={label}>
        <span className="sr-only">{label}</span>
        {badges.map(b => (
          <span key={b.tone + b.label} aria-hidden
            className={`min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold leading-5 text-center ${BADGE_TONE[b.tone]}`}>
            {fmt(b.count)}
          </span>
        ))}
      </span>
      {collapsed && total > 0 && (
        <span aria-hidden title={label}
          className={`hidden lg:block absolute top-0.5 right-1 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-semibold leading-4 text-center ${BADGE_TONE[urgent[0].tone]}`}>
          {fmt(total)}
        </span>
      )}
    </>
  );
}
