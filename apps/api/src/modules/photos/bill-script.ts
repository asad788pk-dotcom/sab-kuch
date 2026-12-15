import { createHash } from 'crypto';

/** The one script on a bill page: the Print button. Allowed by its hash (http-guards.ts), nothing else runs. */
export const BILL_SCRIPT = `document.getElementById('p').addEventListener('click',function(){window.print()});`;
export const BILL_SCRIPT_HASH = `'sha256-${createHash('sha256').update(BILL_SCRIPT).digest('base64')}'`;
