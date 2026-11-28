import type { Sql } from 'postgres';

export async function checkDatabaseHealth(sql: Sql): Promise<{ ok: boolean; detail?: string }> {
  try {
    await sql`select 1`;
    return { ok: true };
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown database error';
    return { ok: false, detail };
  }
}
