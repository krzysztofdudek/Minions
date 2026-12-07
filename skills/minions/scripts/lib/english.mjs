// SURE holds words that are hardly ever a word of another language; SHARED holds English words that are also words elsewhere ("no", "was", "to", "but") and prove nothing alone.
const SURE = new Set(`the and that this these those with you your our they them their what when where which who why how if from there here then than
  should would could does did been being were had yes please make makes made let's want wants need needs
  leave leaves leaving keep keeps keeping stay stays unchanged without change changes changed changing remove removes removed delete deleted
  use uses using look looks sounds good great better ahead soon first next now today tomorrow later again always never before earlier after about into through
  because only more less some every each other same both while until new slow slower faster wrong broken missing enough
  works working it's i'm give take get move send try think know like thanks thank right everything something nothing anything
  instead however though although except rather choose switch replace rename rewrite previous previously
  blue green white black yellow dark small large`.split(/\s+/));
const SHARED = new Set(`a an i to in on as do done no go so me we my by it its is are be of or for has have at all one two can let must not but just up out off over under
  will was see set put run any too open show fine old back still stop start add fix drop pick swap undo redo revert restore update edit correct original former
  option second longer touch red gold grey gray orange light`.split(/\s+/));

export function inEnglish(text, beside = false) {
  const words = (text.normalize('NFC').toLowerCase().replace(/’/g, '\'').match(/\p{L}[\p{L}\p{M}']*/gu) ?? []).filter((w) => w !== 'ok');
  const sure = words.filter((w) => SURE.has(w) || /^[a-z]+(?:n't|'re|'ll|'ve)$/.test(w)).length;
  const known = sure + words.filter((w) => SHARED.has(w)).length;
  if (known === words.length) return sure > 0 || beside;
  return sure > 0 && (known * 2 > words.length || (known >= 4 && known * 3 >= words.length));
}
