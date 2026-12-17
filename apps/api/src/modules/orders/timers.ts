import { env } from '../../config/env';
import { tSql } from '../../common/i18n';

/**
 * Live countdowns. Every app and panel gets the same two timestamps (timer_started_at, timer_due_at)
 * plus a short Roman Urdu label, and draws its own "mm:ss" from them, so all screens agree.
 *
 *  placed           -> pharmacy accepts the order      (ORDER_ACCEPT_MIN; a medicine bill the customer took as is skips this)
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
      WHEN 'placed' THEN CASE WHEN ${o}.change_status = 'pending' THEN ${tSql('Bill changed: waiting for approval', 'بل میں تبدیلی: منظوری کا انتظار')}
                              WHEN ${o}.handover_count > 0 THEN ${tSql('Order is in process', 'آرڈر پروسیس میں ہے')} ELSE ${tSql('Pharmacy to accept the order', 'فارمیسی آرڈر قبول کرے')} END
      WHEN 'accepted' THEN ${tSql('Pharmacy is packing the medicine', 'فارمیسی دوا پیک کر رہی ہے')}
      WHEN 'ready_for_pickup' THEN ${tSql('Finding a rider', 'رائیڈر ڈھونڈا جا رہا ہے')}
      WHEN 'rider_assigned' THEN ${tSql('Rider is going to the pharmacy', 'رائیڈر فارمیسی پہنچ رہا ہے')}
      WHEN 'picked_up' THEN ${tSql('Rider is on the way to you', 'رائیڈر آپ کی طرف آ رہا ہے')} END AS timer_label`;
}

/** SQL for one pharmacy's prescription deadlines (alias b = prescription_broadcasts). */
export const rxAcceptBy = (b = 'b') => `${b}.notified_at + make_interval(secs => ${env.RX_ACCEPT_SEC})`;
export const rxQuoteBy = (b = 'b') => `${b}.accepted_at + make_interval(mins => ${env.RX_QUOTE_MIN})`;

/**
 * SQL: this pharmacy (alias b = prescription_broadcasts) still holds the prescription. Only one pharmacy
 * holds it at a time: while it may still accept, may still send its prices, or has a bill waiting for the
 * customer's answer. When none holds it, the next pharmacy is offered it.
 */
export const rxHolding = (b = 'b') => `(${b}.declined_at IS NULL AND (
    (${b}.accepted_at IS NULL AND ${rxAcceptBy(b)} > NOW())
    OR EXISTS (SELECT 1 FROM quotations hq WHERE hq.request_id = ${b}.request_id AND hq.store_id = ${b}.store_id
               AND hq.status IN ('sent', 'accepted') AND hq.valid_until > NOW())
    OR (${b}.accepted_at IS NOT NULL AND ${rxQuoteBy(b)} > NOW()
        AND NOT EXISTS (SELECT 1 FROM quotations hq WHERE hq.request_id = ${b}.request_id AND hq.store_id = ${b}.store_id))))`;
