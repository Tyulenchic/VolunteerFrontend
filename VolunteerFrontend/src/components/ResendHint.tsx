import { Link } from 'react-router-dom';

/**
 * Нейтральная подсказка под ошибкой входа. Backend намеренно не различает «неверный пароль», «email не
 * подтверждён» и «аккаунта нет», поэтому подсказка показывается при ЛЮБОЙ ошибке входа и ничего не утверждает.
 * Email передаётся через router state (не в URL), запрос не выполняется автоматически.
 */
export function ResendHint({ email, onNavigate, dark = false }: { email: string; onNavigate?: () => void; dark?: boolean }) {
  const link = `${dark ? 'text-blue-400' : 'text-primary'} font-semibold hover:underline`;
  return (
    <div className={`text-sm mb-4 space-y-1 ${dark ? 'text-gray-400' : 'text-gray-600'}`}>
      <p>
        Не пришло письмо подтверждения?{' '}
        <Link to="/resend-confirmation" state={{ email: email.trim() }} onClick={onNavigate} className={link}>Отправить ещё раз</Link>
      </p>
      {/* Одна подсказка для всех: по ней нельзя узнать, есть ли аккаунт и перенесён ли он со старого сайта. */}
      <p>
        Были зарегистрированы на старом сайте, а пароль не подходит?{' '}
        <Link to="/forgot-password" onClick={onNavigate} className={link}>Восстановить доступ</Link>
      </p>
    </div>
  );
}
