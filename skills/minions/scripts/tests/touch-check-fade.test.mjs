import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

function findFaultsOf() {
  const lines = fs.readFileSync(fileURLToPath(new URL('../../../../scripts/touch-check.cjs', import.meta.url)), 'utf8').split('\n');
  const at = lines.findIndex((l) => l.startsWith('function findFaults('));
  assert.ok(at >= 0, 'the touch check has no findFaults');
  return lines.slice(at, lines.findIndex((l, i) => i > at && l === '}') + 1).join('\n');
}

const fade = { effect: { getKeyframes: () => [{ offset: 0, opacity: '0' }, { offset: 1 }] } };
const slide = { effect: { getKeyframes: () => [{ offset: 0, transform: 'translateX(14px)' }, { offset: 1 }] } };

function control(tag, text, style, anims, parent) {
  return {
    tagName: tag.toUpperCase(), className: '', textContent: text, value: '', parentElement: parent || null, style: style || {},
    getAttribute: () => null, closest: () => null, matches: () => false, getAnimations: () => anims || [],
    getBoundingClientRect: () => ({ width: 300, height: 48, left: 0, right: 300, top: 0, bottom: 48 }),
  };
}

function hiddenOf(controls) {
  const document = { querySelectorAll: (sel) => (sel.startsWith('button') ? controls : []), scrollingElement: { scrollWidth: 390 } };
  const getComputedStyle = (e) => ({ visibility: 'visible', opacity: '1', pointerEvents: 'auto', display: 'block', overflowX: 'visible', overflowY: 'visible', ...e.style });
  return new Function('document', 'getComputedStyle', 'innerWidth', `${findFaultsOf()}\nreturn findFaults(44);`)(document, getComputedStyle, 390).hidden;
}

test('the touch check does not take a row of Live output that fades in for a control only a hover shows', () => {
  const arriving = control('details', '', { opacity: '0' }, [fade]);
  assert.deepEqual(hiddenOf([control('summary', 'doesBash minions run fast', {}, [], arriving)]), []);
  assert.deepEqual(hiddenOf([control('button', 'Open', { opacity: '0' }, [fade])]), []);
});

test('the touch check still finds a control that only a hover shows, also one that moves in other ways meanwhile', () => {
  const row = control('details', '', { opacity: '0' });
  assert.deepEqual(hiddenOf([
    control('summary', 'a row a hover shows', {}, [], row),
    control('button', 'Edit', { opacity: '0' }),
    control('button', 'Close', { opacity: '0' }, [slide]),
    control('button', 'Pause', { pointerEvents: 'none' }),
  ]), ['summary "a row a hover shows"', 'button "Edit"', 'button "Close"', 'button "Pause"']);
});
