import { SideArt } from '../../components/afisha/SideArt';
import logo from '../../assets/logo.webp';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { safeRedirect } from '../../utils/redirect';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useApiError } from '../../hooks/useApiError';
import { classifyApiError, isBlockedMessage } from '../../utils/apiError';
import { Spinner } from '../../components/Spinner';
import { ResendHint } from '../../components/ResendHint';

export function LoginPage() {
  const { login, sessionExpired } = useAuth();
  const { notify } = useNotification();
  const navigate = useNavigate();
  const { state } = useLocation();
  const { error, capture } = useApiError();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  // Сервер не ответил: дело в связи, подсказка про письмо подтверждения только запутает.
  const [noAnswer, setNoAnswer] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await login({ email: email.trim(), password });
      notify('Добро пожаловать! 🎉');
      navigate(safeRedirect((state as { from?: unknown } | null)?.from) ?? '/profile', { replace: true });
    } catch (err) { capture(err); setNoAnswer(['network', 'timeout'].includes(classifyApiError(err))); }
    finally { setLoading(false); }
  };

  return (
    <div className="vol-page relative overflow-x-clip min-h-dvh flex items-center justify-center p-4">
      <SideArt />
      <div className="relative z-10 bg-white rounded-2xl shadow-xl w-full max-w-md p-8">
        <div className="text-center mb-8">
          <img src={logo} alt="Волонтёры ПМР" className="mx-auto mb-4 h-32 w-32 rounded-full" />
          <h1 className="vol-compact">Вход в систему</h1>
          <p className="text-gray-600 mt-1">Добро пожаловать обратно!</p>
        </div>
        {!error && sessionExpired && <p role="status" className="mb-4 p-3 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg text-sm">Сессия закончилась. Войдите снова.</p>}
        {error && <div role="alert" className="mb-4 p-3 bg-red-50 text-red-600 border border-red-200 rounded-lg text-sm">{error}</div>}
        {error && !noAnswer && !isBlockedMessage(error) && <ResendHint email={email.includes('@') ? email : ''} />}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-name" className="block text-sm font-medium text-gray-700 mb-1">Email или логин</label>
            <input id="login-name" type="text" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="username"
              autoCapitalize="none" spellCheck={false} maxLength={256}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition"
              placeholder="your@email.com или логин" />
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <label className="block text-sm font-medium text-gray-700">Пароль</label>
              <Link to="/forgot-password" className="text-sm text-primary hover:underline">Забыли пароль?</Link>
            </div>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition"
              placeholder="••••••••" />
          </div>
          <button type="submit" disabled={loading}
            className="w-full py-3 bg-primary text-white font-semibold rounded-xl hover:bg-primary-dark transition shadow-lg disabled:opacity-60 flex items-center justify-center gap-2">
            {loading ? <><Spinner /> Вход...</> : 'Войти'}
          </button>
        </form>
        <p className="text-center text-sm text-gray-600 mt-6">
          Нет аккаунта? <Link to="/register" state={state} className="text-primary font-semibold hover:underline">Зарегистрироваться</Link>
        </p>
      </div>
    </div>
  );
}
