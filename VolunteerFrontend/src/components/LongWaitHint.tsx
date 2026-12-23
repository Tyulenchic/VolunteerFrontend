/** Предупреждение у импорта и выгрузок: сервер готовит файл дольше обычного запроса. */
export function LongWaitHint({ className = 'meta' }: { className?: string }) {
  return <p className={className}>Это может занять до двух минут, не закрывайте страницу.</p>;
}
