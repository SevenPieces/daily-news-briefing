// Market-row change validation shared by collect-markets.mjs and
// check-collectors.mjs (F32, 2026-12-17 finding 1).
//
// A source can return a bad previous-close field: on 2026-12-17 the 10Y US
// Treasury row rendered as 4.895 with a -483.9 bp change, implying a previous
// close of 9.734% - roughly double the real level. The collector never passed a
// bad tick through again; the check script re-runs this rule over the saved
// artifact so a regression is caught before the briefing is written.

/** |changePct| above this is treated as a bad tick (percent). */
export const MAX_CHANGE_PCT = 20;

/** Implied previous close further than this share from the level is rejected. */
export const MAX_IMPLIED_DISTANCE = 0.25;

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Sanitize one market row's change fields.
 *
 * Rejects (nulls both change fields and sets changeRejected) a move whose
 * |changePct| exceeds MAX_CHANGE_PCT, or - for a yield row - whose implied
 * previous close (from changePct, or from changeBp when changePct is absent) is
 * non-positive or more than MAX_IMPLIED_DISTANCE of the level away.
 *
 * @param {{kind?: string, value?: number, changePct?: number|null, changeBp?: number|null}} row
 * @returns {{changePct: number|null, changeBp: number|null, changeRejected: boolean, changeRejectedReason?: string}}
 */
export function sanitizeMarketChange({ kind, value, changePct, changeBp } = {}) {
  const pct = num(changePct);
  const bp = num(changeBp);
  const reject = (reason) => ({
    changePct: null, changeBp: null, changeRejected: true, changeRejectedReason: reason,
  });
  if (pct !== null && Math.abs(pct) > MAX_CHANGE_PCT) {
    return reject('changePct ' + pct + ' exceeds ' + MAX_CHANGE_PCT + '%');
  }
  const level = num(value);
  if (kind === 'yield' && level !== null && level !== 0) {
    // Validate BOTH fields when both are present: a sane changePct cannot mask
    // an absurd changeBp (or the reverse).
    const previousFrom = [];
    if (pct !== null && pct !== -100) previousFrom.push(level / (1 + pct / 100));
    if (bp !== null) previousFrom.push(level - bp / 100);
    for (const previous of previousFrom) {
      const distance = Math.abs(level - previous) / Math.abs(level);
      if (!Number.isFinite(previous) || previous <= 0 || distance > MAX_IMPLIED_DISTANCE) {
        const shown = Number.isFinite(previous) ? previous.toFixed(3) : String(previous);
        return reject('yield change implies previous close ' + shown + ' ('
          + Math.round(distance * 100) + '% from the level ' + level + ')');
      }
    }
  }
  return { changePct: pct, changeBp: bp, changeRejected: false };
}
