import assert from 'node:assert/strict';
import { cardTests } from './card.js';

const test = cardTests('NB-07', ['src/ui/noticeCard.js']);
const load = () => import('../../src/ui/noticeCard.js');

/** Removes the whitespace around tags, which the card leaves up to the author. */
const tidy = (html) => html.replace(/\s*(<[^>]*>)\s*/g, '$1');

test('escapeHtml escapes the five special characters', async () => {
  const { escapeHtml } = await load();
  assert.equal(
    escapeHtml(`<a href="x" title='y'>Tom & Jerry</a>`),
    '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;Tom &amp; Jerry&lt;/a&gt;',
  );
  assert.equal(escapeHtml('<<>>""\'\'&&'), '&lt;&lt;&gt;&gt;&quot;&quot;&#39;&#39;&amp;&amp;');
  assert.equal(escapeHtml('Plain text, 100% fine.'), 'Plain text, 100% fine.');
  assert.equal(escapeHtml(''), '');
});

test('escapeHtml escapes each character once', async () => {
  const { escapeHtml } = await load();
  assert.equal(escapeHtml('&lt;'), '&amp;lt;');
  assert.equal(escapeHtml('&amp;'), '&amp;amp;');
  assert.equal(escapeHtml('<'), '&lt;');
});

test('renderNoticeCard shows a notice', async () => {
  const { renderNoticeCard } = await load();
  const html = renderNoticeCard({
    id: 'n-1',
    author: 'Ada',
    content: 'Quiz night on Friday.',
    status: 'approved',
    createdAt: '2026-12-19T18:30:00.000Z',
  });
  assert.equal(
    tidy(html),
    '<article class="notice-card" data-id="n-1">' +
      '<p class="notice-content">Quiz night on Friday.</p>' +
      '<footer class="notice-meta">' +
      '<span class="notice-author">Ada</span>' +
      '<time datetime="2026-12-19T18:30:00.000Z">2026-12-19</time>' +
      '</footer>' +
      '</article>',
  );
});

test('renderNoticeCard escapes every value', async () => {
  const { renderNoticeCard } = await load();
  const html = renderNoticeCard({
    id: '"><img src=x onerror=alert(1)>',
    author: `O'Neil & <Co>`,
    content: '<script>alert("hi")</script>',
    status: 'approved',
    createdAt: '2026-<b>12-19T18:30:00.000Z',
  });
  assert.doesNotMatch(html, /<script|<img|<b>/i);
  assert.equal(
    tidy(html),
    '<article class="notice-card" data-id="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;">' +
      '<p class="notice-content">&lt;script&gt;alert(&quot;hi&quot;)&lt;/script&gt;</p>' +
      '<footer class="notice-meta">' +
      '<span class="notice-author">O&#39;Neil &amp; &lt;Co&gt;</span>' +
      '<time datetime="2026-&lt;b&gt;12-19T18:30:00.000Z">2026-&lt;b&gt;12</time>' +
      '</footer>' +
      '</article>',
  );
});
