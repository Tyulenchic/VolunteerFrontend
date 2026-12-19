import { createHash, randomBytes } from 'node:crypto';
import mysql from 'mysql2/promise';
import { DB_URL } from './env';

let pool: mysql.Pool | undefined;

function db(): mysql.Pool {
  pool ??= mysql.createPool({ uri: DB_URL, multipleStatements: true, connectionLimit: 2, timezone: 'Z' });
  return pool;
}

export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await db().query(sql, params);
  return rows as T[];
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = undefined;
}

/**
 * Сырой токен для ссылки из письма (confirm-email, reset-password).
 * API хранит только хэш токена, а тело письма с токеном стирает сразу после отправки. Поэтому тест «перевыпускает»
 * токен: создаёт свой случайный токен и записывает его хэш (base64(sha256), как JwtTokenService::hashToken)
 * в последнюю строку токенов пользователя. Срок и признак использования остаются серверными.
 */
export async function issueEmailToken(email: string, kind: 'confirm-email' | 'reset-password', timeoutMs = 10_000): Promise<string> {
  const table = kind === 'confirm-email' ? 'email_confirmation_tokens' : 'password_reset_tokens';
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const rows = await query<{ id: Buffer }>(
      `SELECT t.id FROM ${table} t JOIN users u ON u.id = t.user_id
        WHERE u.email = ? AND t.used_at IS NULL ORDER BY t.created_at DESC LIMIT 1`, [email]);
    if (rows.length) {
      const token = randomBytes(48).toString('base64url');
      const hash = createHash('sha256').update(token).digest('base64');
      await query(`UPDATE ${table} SET token_hash = ? WHERE id = ?`, [hash, rows[0].id]);
      return token;
    }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`Для ${email} нет неиспользованного токена в ${table}`);
}

export async function emailsTo(recipient: string): Promise<{ subject: string; type: string }[]> {
  return query('SELECT subject, type FROM email_queue WHERE recipient = ? ORDER BY created_at', [recipient]);
}
