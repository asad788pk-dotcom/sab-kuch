import { Logger } from '@nestjs/common';

/**
 * One place for "someone may be attacking us" events. Each line starts with [SECURITY] so the host's
 * log search (and Sentry, once its SDK is added) can alert on it. Repeats of the same event from the
 * same source are folded: the first is logged at once, then one summary line per minute.
 * Never put codes, tokens or passwords in `detail`.
 */
const log = new Logger('Security');
const seen = new Map<string, { n: number; first: number }>();

export function securityEvent(event: string, source: string | undefined, detail = '') {
  const key = `${event}|${source ?? '-'}`;
  const now = Date.now();
  const s = seen.get(key);
  if (!s || now - s.first > 60_000) {
    if (s && s.n > 1) log.warn(`[SECURITY] ${event} from ${source ?? '-'}: ${s.n} times in the last minute`);
    seen.set(key, { n: 1, first: now });
    log.warn(`[SECURITY] ${event} from ${source ?? '-'}${detail ? ` (${detail})` : ''}`);
    if (seen.size > 10_000) seen.clear(); // bounded memory under a flood
    return;
  }
  s.n++;
}
