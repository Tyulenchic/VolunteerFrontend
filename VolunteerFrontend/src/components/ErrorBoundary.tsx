import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

interface Props {
  children: ReactNode;
  /** Смена значения сбрасывает показанную ошибку: так граница маршрута «оживает» при переходе на другую страницу. */
  resetKey?: unknown;
  /** page — последний рубеж на весь экран; section — заглушка внутри раздела, шапка и меню остаются рабочими. */
  variant?: 'page' | 'section';
}

interface State { error: Error | null; }

/**
 * Не загрузился файл страницы (после выкладки новой версии или при обрыве сети). React.lazy запоминает
 * неудачный импорт, поэтому «Попробовать снова» ничего не даст — поможет только перезагрузка (NEW-25).
 */
export function isChunkLoadError(error: Error): boolean {
  return error.name === 'ChunkLoadError'
    || /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(error.message);
}

/**
 * Граница ошибок отрисовки: вместо белого экрана пользователь видит понятное сообщение и кнопки восстановления.
 * Причина пишется в консоль.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ui] Необработанная ошибка отрисовки:', error, '\nКомпоненты:', info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && !Object.is(prev.resetKey, this.props.resetKey)) this.setState({ error: null });
  }

  private retry = () => this.setState({ error: null });

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.variant === 'section') {
      const chunk = isChunkLoadError(this.state.error);
      return (
        <div role="alert" className="max-w-md mx-auto my-12 px-4 text-center">
          <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-red-50 text-red-600 flex items-center justify-center text-2xl">!</div>
          <h2 className="vol-h3 mb-2">Этот раздел не смог отобразиться</h2>
          <p className="text-gray-600 mb-6">
            {chunk
              ? 'Похоже, вышла новая версия сайта или прервалась связь. Обновите страницу — раздел загрузится заново.'
              : 'Остальной сайт работает: можно перейти в другой раздел через меню или попробовать ещё раз. Если ошибка повторится, сообщите нам, что вы делали перед этим.'}
          </p>
          <div className="flex flex-wrap gap-3 justify-center">
            {!chunk && <button type="button" onClick={this.retry} className="px-5 py-2.5 bg-primary text-white font-semibold rounded-xl hover:bg-primary-dark transition">Попробовать снова</button>}
            <button type="button" onClick={() => window.location.reload()} className={chunk
              ? 'px-5 py-2.5 bg-primary text-white font-semibold rounded-xl hover:bg-primary-dark transition'
              : 'px-5 py-2.5 bg-gray-100 text-gray-700 font-semibold rounded-xl hover:bg-gray-200 transition'}>Обновить страницу</button>
          </div>
        </div>
      );
    }
    return (
      <div role="alert" className="min-h-dvh flex items-center justify-center bg-gray-50 px-4">
        <div className="max-w-md text-center bg-white rounded-2xl shadow-lg border border-gray-100 p-8">
          <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-red-50 text-red-600 flex items-center justify-center text-2xl">!</div>
          <h1 className="vol-h3 mb-2">Что-то пошло не так</h1>
          <p className="text-gray-600 mb-6">Страница не смогла отобразиться. Попробуйте обновить её — если ошибка повторится, сообщите нам, что вы делали перед этим.</p>
          <div className="flex gap-3 justify-center">
            <button onClick={() => window.location.reload()} className="px-5 py-2.5 bg-primary text-white font-semibold rounded-xl hover:bg-primary-dark transition">Обновить</button>
            <a href="/" className="px-5 py-2.5 bg-gray-100 text-gray-700 font-semibold rounded-xl hover:bg-gray-200 transition no-underline">На главную</a>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * Граница на уровне маршрута, сбрасывается при переходе на другой адрес.
 * section — внутри каркаса (Layout, AdminLayout): шапка и меню остаются.
 * page — над каркасом (App.tsx): вход/регистрация без меню и падение самой шапки; есть «На главную».
 */
export function RouteErrorBoundary({ children, variant = 'section' }: { children: ReactNode; variant?: 'page' | 'section' }) {
  const { pathname } = useLocation();
  return <ErrorBoundary variant={variant} resetKey={pathname}>{children}</ErrorBoundary>;
}
