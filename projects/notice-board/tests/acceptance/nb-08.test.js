import assert from 'node:assert/strict';
import { cardTests } from './card.js';

const test = cardTests('NB-08', ['src/ui/noticeBoard.js']);

async function load() {
  const [board, emptyState, card] = await Promise.all([
    import('../../src/ui/noticeBoard.js'),
    import('../../src/ui/emptyState.js'),
    import('../../src/ui/noticeCard.js'),
  ]);
  return { ...board, ...emptyState, ...card };
}

/** Removes the whitespace around tags, which the card leaves up to the author. */
const tidy = (html) => html.replace(/\s*(<[^>]*>)\s*/g, '$1');
const notice = (id, createdAt, status = 'approved') => ({ id, author: 'Ada', content: `Notice ${id}`, status, createdAt });

test('shows the empty state when there are no notices', async () => {
  const { renderNoticeBoard, renderEmptyState } = await load();
  assert.equal(renderNoticeBoard([]), renderEmptyState());
});

test('shows a card for each notice, in the given order', async () => {
  const { renderNoticeBoard, renderNoticeCard } = await load();
  const notices = [
    notice('b', '2026-12-19T10:00:00.000Z'),
    notice('a', '2026-12-19T12:00:00.000Z'),
    { id: 'x', author: '<Eve>', content: '<script>alert(1)</script>', status: 'approved', createdAt: '2026-12-19T11:00:00.000Z' },
  ];
  const cards = notices.map((n) => renderNoticeCard(n)).join('');
  assert.equal(tidy(renderNoticeBoard(notices)), tidy(`<section class="notice-board">${cards}</section>`));
});

test('shows notices of any status and does not change them', async () => {
  const { renderNoticeBoard, renderNoticeCard } = await load();
  const notices = Object.freeze([
    Object.freeze(notice('p', '2026-12-19T10:00:00.000Z', 'pending')),
    Object.freeze(notice('r', '2026-12-19T12:00:00.000Z', 'rejected')),
  ]);
  const cards = notices.map((n) => renderNoticeCard(n)).join('');
  assert.equal(tidy(renderNoticeBoard(notices)), tidy(`<section class="notice-board">${cards}</section>`));
});
