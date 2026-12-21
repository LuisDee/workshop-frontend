/**
 * @typedef {object} Row
 * @property {string} id
 * @property {boolean} pass
 * @property {string} saw
 * @property {string[]} evidence
 */

/**
 * @param {string} id
 * @param {boolean} pass
 * @param {string} saw
 * @param {string[]} [evidence]
 * @returns {Row}
 */
export function row(id, pass, saw, evidence = []) {
  return { id, pass, saw, evidence };
}

/** @param {readonly Row[]} rows */
export function exitCodeFor(rows) {
  return rows.length > 0 && rows.every((r) => r.pass) ? 0 : 1;
}

/**
 * @param {readonly Row[]} rows
 * @param {{ site: string; startedAt: string; finishedAt: string }} meta
 */
export function buildResults(rows, meta) {
  return {
    site: meta.site,
    startedAt: meta.startedAt,
    finishedAt: meta.finishedAt,
    pass: exitCodeFor(rows) === 0,
    rows: rows.map((r) => ({
      id: r.id,
      pass: r.pass,
      saw: r.saw,
      evidence: [...r.evidence],
    })),
  };
}

/** @param {string} text */
const cell = (text) => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

/**
 * @param {readonly Row[]} rows
 * @param {readonly { id: string; title: string }[]} titles
 * @param {{ site: string; startedAt: string }} meta
 */
export function buildSummary(rows, titles, meta) {
  const failed = rows.filter((r) => !r.pass).length;
  const head = [
    '# Sandbox run',
    '',
    `Site: ${meta.site}`,
    `Started: ${meta.startedAt}`,
    `Result: ${failed === 0 && rows.length > 0 ? 'PASS' : 'FAIL'} (${String(rows.length - failed)} of ${String(rows.length)} rows passed)`,
    '',
    '| # | Step | Result | What the run saw | Evidence |',
    '| --- | --- | --- | --- | --- |',
  ];
  const body = rows.map((r, at) => {
    const title = titles.find((t) => t.id === r.id)?.title ?? r.id;
    return `| ${String(at + 1)} | ${cell(title)} | ${r.pass ? 'PASS' : 'FAIL'} | ${cell(r.saw)} | ${cell(r.evidence.join(', '))} |`;
  });
  return `${[...head, ...body].join('\n')}\n`;
}
