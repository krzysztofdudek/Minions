import { overSince } from './about.mjs';

// a question to the lead about cards that are all finished asks about nothing any more
export function withdrawalFor(b, q) {
  const over = q.to === 'lead' ? overSince(b, q, { landed: true }) : null;
  return over ? { why: `every card it holds (${over.map((c) => c.no).join(' ')}) is done, dropped or landed` } : null;
}
