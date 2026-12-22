const FINISHED = ['done', 'delivered', 'dropped'];

// a question to the lead about cards that are all finished asks about nothing any more
function leadQuestionDone(b, q) {
  const cards = b.heldAll(q);
  return cards.length > 0 && cards.every((c) => FINISHED.includes(b.column(c)) || !!c.landed);
}

export function withdrawalFor(b, q) {
  return q.to === 'lead' && q.waits !== 'option' && leadQuestionDone(b, q) ? { why: `every card it holds (${b.heldAll(q).map((c) => c.no).join(' ')}) is done, dropped or landed` } : null;
}
