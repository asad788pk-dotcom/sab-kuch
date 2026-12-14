'use client';
import { useEffect } from 'react';

/**
 * On a phone a wide table is hard to read, so every <table class="rtable"> turns into one card per row
 * (globals.css, under 640px). This gives each cell its column name (data-label) for the card to show.
 * Rows with a wide cell (colSpan) are shown as one full block.
 */
function label(root: ParentNode) {
  root.querySelectorAll<HTMLTableElement>('table.rtable').forEach((t) => {
    const heads = Array.from(t.querySelectorAll('thead th')).map((th) => (th.textContent ?? '').trim());
    t.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((tr) => {
      const cells = Array.from(tr.cells);
      const full = cells.some((c) => c.colSpan > 1);
      if (full !== tr.classList.contains('rt-full')) tr.classList.toggle('rt-full', full);
      if (full) return;
      cells.forEach((c, i) => { const l = heads[i] ?? ''; if (c.getAttribute('data-label') !== l) c.setAttribute('data-label', l); });
    });
  });
}

export function PhoneTables() {
  useEffect(() => {
    label(document);
    let queued = false;
    // Watches only added/removed rows and text, not attributes, so setting data-label doesn't loop.
    const obs = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; label(document); });
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => obs.disconnect();
  }, []);
  return null;
}
