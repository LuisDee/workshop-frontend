import { yourTime } from '../lib/your-time';

const row = document.querySelector<HTMLElement>('[data-your-time-row]');
const cell = row?.querySelector<HTMLElement>('[data-your-time]');
if (row && cell) {
  const text = yourTime({
    startEpoch: Number(row.dataset.start),
    endEpoch: Number(row.dataset.end),
    venueZone: row.dataset.zone ?? '',
    viewerZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  if (text !== undefined) {
    cell.textContent = text;
    row.hidden = false;
  }
}
