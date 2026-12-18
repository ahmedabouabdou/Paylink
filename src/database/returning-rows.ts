/**
 * TypeORM's Postgres driver answers UPDATE and DELETE queries with
 * [rows, affectedCount] and every other query with rows. Always read
 * UPDATE ... RETURNING through this helper: `.length` on the raw result is
 * 2 even when no row matched.
 */
export function returningRows<T>(result: unknown): T[] {
  if (
    Array.isArray(result) &&
    result.length === 2 &&
    Array.isArray(result[0]) &&
    typeof result[1] === 'number'
  ) {
    return result[0] as T[];
  }

  return (result ?? []) as T[];
}
