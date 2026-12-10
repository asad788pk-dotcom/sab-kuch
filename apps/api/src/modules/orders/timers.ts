import { env } from '../../config/env';

/**
 * Live countdowns. Every app and panel gets the same two timestamps (timer_started_at, timer_due_at)
 * plus a short Roman Urdu label, and draws its own "mm:ss" from them, so all screens agree.
 *
 *  placed           -> pharmacy accepts the order      (ORDER_ACCEPT_MIN)
 *  accepted         -> pharmacy packs it                (ORDER_PACK_MIN)
 *  ready_for_pickup -> a rider is found and reaches it  (ORDER_PICKUP_MIN)
 *  rider_assigned   -> rider reaches the pharmacy       (ORDER_PICKUP_MIN)
 *  picked_up        -> rider reaches the customer       (3 min per km + 3, at least 5)
 */
export function orderTimerSql(o = 'o') {
  const since = `(SELECT max(h.created_at) FROM order_status_history h WHERE h.order_id = ${o}.id AND h.to_status = ${o}.status)`;
  const started = `CASE ${o}.status
      WHEN 'placed' THEN COALESCE(${o}.change_requested_at, ${o}.placed_at) WHEN 'accepted' THEN ${o}.accepted_at WHEN 'picked_up' THEN ${o}.picked_up_at
      WHEN 'ready_for_pickup' THEN ${since} WHEN 'rider_assigned' THEN ${since} END`;
  const minutes = `CASE ${o}.status
      WHEN 'placed' THEN CASE WHEN ${o}.change_status = 'pending' THEN ${env.ORDER_CHANGE_APPROVE_MIN}
                              ELSE COALESCE(${o}.accept_minutes, ${env.ORDER_ACCEPT_MIN}) END WHEN 'accepted' THEN ${env.ORDER_PACK_MIN}
      WHEN 'ready_for_pickup' THEN ${env.ORDER_PICKUP_MIN} WHEN 'rider_assigned' THEN ${env.ORDER_PICKUP_MIN}
      WHEN 'picked_up' THEN GREATEST(5, ceil(COALESCE(${o}.delivery_distance_m, 3000) / 1000.0 * 3) + 3)::int END`;
  return `${started} AS timer_started_at,
    (${started}) + make_interval(mins => (${minutes})) AS timer_due_at,
    CASE ${o}.status
      WHEN 'placed' THEN CASE WHEN ${o}.change_status = 'pending' THEN 'Bill mein tabdeeli: manzoori ka intezar'
                              WHEN ${o}.handover_count > 0 THEN 'Order process mein hai' ELSE 'Pharmacy order qubool kare' END
      WHEN 'accepted' THEN 'Pharmacy dawai pack kar rahi hai'
      WHEN 'ready_for_pickup' THEN 'Rider dhoonda ja raha hai'
      WHEN 'rider_assigned' THEN 'Rider pharmacy pohanch raha hai'
      WHEN 'picked_up' THEN 'Rider aap ki taraf aa raha hai' END AS timer_label`;
}

/** SQL for one pharmacy's prescription deadlines (alias b = prescription_broadcasts). */
export const rxAcceptBy = (b = 'b') => `${b}.notified_at + make_interval(secs => ${env.RX_ACCEPT_SEC})`;
export const rxQuoteBy = (b = 'b') => `${b}.accepted_at + make_interval(mins => ${env.RX_QUOTE_MIN})`;
