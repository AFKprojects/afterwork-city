import assert from 'node:assert/strict';
import { cardTests } from './card.js';

const test = cardTests('NB-06', ['src/ui/emptyState.js']);
const load = () => import('../../src/ui/emptyState.js');

/** Returns the index just after the tag that closes the first element named `tag`, or -1. */
function closingIndex(html, tag) {
  let depth = 0;
  for (const match of html.matchAll(new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi'))) {
    depth += match[1] ? -1 : 1;
    if (depth === 0) return match.index + match[0].length;
  }
  return -1;
}

test('wraps everything in one element with class="empty-state"', async () => {
  const { renderEmptyState } = await load();
  const raw = renderEmptyState();
  assert.equal(typeof raw, 'string');
  const html = raw.trim();
  const open = html.match(/^<([a-z][a-z0-9-]*)\b[^>]*>/i);
  assert.ok(open, 'the HTML starts with an element');
  assert.match(open[0], /\sclass="empty-state"/, 'the first element has class="empty-state"');
  assert.equal(html.split('class="empty-state"').length - 1, 1, 'exactly one element has class="empty-state"');
  assert.equal(closingIndex(html, open[1]), html.length, 'the element wraps everything else');
});

test('says that the board is empty and how notices get there', async () => {
  const { renderEmptyState } = await load();
  const html = renderEmptyState();
  assert.ok(html.includes('No notices yet.'), 'contains "No notices yet."');
  assert.match(html, /approve/i, 'mentions approval');
});

test('is static HTML that loads and runs nothing', async () => {
  const { renderEmptyState } = await load();
  const html = renderEmptyState();
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'no inline event handlers');
  assert.doesNotMatch(html, /\s(src|href|srcset|action|formaction)\s*=/i, 'no links to other resources');
  assert.doesNotMatch(html, /url\s*\(/i, 'no url(...)');
});

test('returns the same HTML every time', async () => {
  const { renderEmptyState } = await load();
  assert.equal(renderEmptyState(), renderEmptyState());
});
