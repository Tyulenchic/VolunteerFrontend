import { useTheme, type ThemeScope } from '../../utils/theme';

/**
 * Кнопка смены темы: солнце в тёмной теме (перейти на светлую), луна в светлой.
 * scope='site' — тема всего сайта, scope='admin' — только админки и кабинета организатора.
 */
export function ThemeToggle({ scope, className = '' }: { scope: ThemeScope; className?: string }) {
  const { theme, toggle } = useTheme(scope);
  const dark = theme === 'dark';
  const where = scope === 'admin' ? ' панели управления' : '';
  const label = dark ? `Светлая тема${where}` : `Тёмная тема${where}`;
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label}
      data-theme-toggle={scope} className={`theme-toggle ${className}`}>
      <i className={`fas ${dark ? 'fa-sun' : 'fa-moon'}`} aria-hidden />
    </button>
  );
}
