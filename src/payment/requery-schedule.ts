/** Minutes after a payment became Unknown (FR-13). */
export const REQUERY_SCHEDULE_MINUTES = (
  process.env.REQUERY_SCHEDULE_MINUTES ?? '1,5,15'
)
  .split(',')
  .map(Number);
