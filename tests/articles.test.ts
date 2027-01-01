import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countWords as readerWords, parseArticle, parseInline, plainExcerpt } from '../src/lib/article';
process.env.DATABASE_URL ??= 'postgresql://u:p@localhost/db';
const { countWords, mediaIn, readArticle } = await import('../server/utils/articles');

const ID = '11111111-2222-4333-8444-555555555555';
const BLANK = { title: '', subtitle: '', cover_url: null, body: '' };
const refuses = (run: () => unknown, status: number) => assert.throws(run, error => (error as { status?: number }).status === status);

test('Markdown becomes plain blocks', () => {
  const kinds = parseArticle(`# Title\nHello **bold** and *soft*\nsecond line\n\n> quoted\n\n- one\n- two\n\n3. three\n4. four\n\n---\n\n![A moon](/api/media/${ID})\n\n\`\`\`\n<b>code</b>\n\`\`\``).map(block => block.kind);
  assert.deepEqual(kinds, ['heading', 'paragraph', 'quote', 'list', 'list', 'divider', 'image', 'code']);
});

test('links only ever go to http and https', () => {
  for (const bad of ['[x](javascript:alert(1))', '[x](data:text/html,hi)', '[x](//evil.example)', '[x](vbscript:x)'])
    assert.ok(!JSON.stringify(parseInline(bad)).includes('"link"'), bad);
  assert.deepEqual(parseInline('[site](https://example.com/a_b)'), [{ kind: 'link', href: 'https://example.com/a_b', children: [{ kind: 'text', text: 'site' }] }]);
});

test('pictures only come from this site', () => {
  for (const bad of ['![x](https://evil.example/track.gif)', '![x](/api/media/../me)', '![x](/api/me)'])
    assert.ok(!parseArticle(bad).some(block => block.kind === 'image'), bad);
});

test('snake_case and 2 * 3 * 4 are left alone', () => {
  assert.deepEqual(parseInline('use my_long_name and 2 * 3 * 4'), [{ kind: 'text', text: 'use my_long_name and 2 * 3 * 4' }]);
});

test('hostile text is parsed quickly', () => {
  for (const unit of ['[', '**', '*a', '_a ', '`', '~~', '![', '[a](https://', '**a *b ', '# ', '> ', '1. ', ' ']) {
    const started = performance.now();
    parseArticle(unit.repeat(Math.floor(60_000 / unit.length)));
    plainExcerpt(unit.repeat(Math.floor(60_000 / unit.length)));
    assert.ok(performance.now() - started < 1500, `${JSON.stringify(unit)} took ${Math.round(performance.now() - started)} ms`);
  }
});

test('the server and the page count words alike', () => {
  const text = `## It’s here\n\nA [good link](https://example.com/one/two) and ![cap tion](/api/media/${ID}) for 3 people.`;
  assert.equal(countWords(text), readerWords(text));
  assert.equal(countWords(text), 9);
});

test('fields are checked, and those left out stay', () => {
  const current = { title: 'Old', subtitle: 'Sub', cover_url: null, body: 'Text' };
  assert.deepEqual(readArticle({ title: '  New\n title ' }, current), { ...current, title: 'New title' });
  refuses(() => readArticle({ title: 'x'.repeat(151) }, BLANK), 400);
  refuses(() => readArticle({ body: 'x'.repeat(60_001) }, BLANK), 400);
  refuses(() => readArticle({ body: 5 }, BLANK), 400);
  refuses(() => readArticle({ cover_url: 'https://evil.example/a.png' }, BLANK), 400);
  refuses(() => readArticle({ cover_url: `/api/media/${ID}?x=1` }, BLANK), 400);
  assert.equal(readArticle({ body: 'a\u0000b\r\nc' }, BLANK).body, 'ab\nc');
});

test('every picture used is found, once', () => {
  assert.deepEqual(mediaIn({ cover_url: `/api/media/${ID}`, body: `![](/api/media/${ID}) ![](/api/media/${ID.replace('1', '9')})` }), [ID, ID.replace('1', '9')]);
});
