import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../core.js';

const HEAD = 'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies';
const csv = [HEAD,
  '1,"The Made-Up Wind (Pretend Saga, #1)",Ann  Example,"Example, Ann",,"=""0316556343""","=""9780316556347""",5,4.2,Pub,Hardcover,662,2007,2007,2024/03/09,2023/01/02,,,read,"Loved it, ""truly"".<br/><br/>Would read &amp; reread.",,,1,0',
  '2,Listening Book,Bo Example,"Example, Bo",,"=""""","=""""",0,3.9,Pub,Audible Audio,,2020,2020,,2023/01/02,,,read,,,,1,0',
  '3,Someday,Cy Example,"Example, Cy",,"=""""","=""""",0,3.9,Pub,Paperback,300,2020,2020,,2023/01/02,to-read,to-read (#1),to-read,,,,0,0',
  '4,Midway,Di Example,"Example, Di",,"=""""","=""""",0,3.9,Pub,Kindle Edition,300,2020,2020,,2023/01/02,currently-reading,,currently-reading,,,,1,0',
].join('\r\n');

test('Goodreads import takes only read books and keeps their details', () => {
  const { books, skipped } = c.parseGoodreads(csv);
  assert.equal(books.length, 2);
  assert.equal(skipped, 2);
  const [a, b] = books;
  assert.deepEqual([a.title, a.series, a.author, a.rating, a.pages, a.isbn, a.reads], ['The Made-Up Wind', 'Pretend Saga, #1', 'Ann Example', 5, 662, '9780316556347', ['2024-03-09']]);
  assert.equal(a.review, 'Loved it, "truly".\n\nWould read & reread.');
  assert.deepEqual([b.format, b.isbn, b.rating, b.reads], ['audio', '', 0, ['']]);
});

test('a file that is not a Goodreads export is refused', () => {
  assert.throws(() => c.parseGoodreads('a,b\n1,2'), /Goodreads/);
  assert.throws(() => c.parseGoodreads(''), /Goodreads/);
});

test('importing twice adds nothing and keeps edits', () => {
  const s = c.newState();
  assert.deepEqual(c.mergeImport(s, c.parseGoodreads(csv).books), { added: 2, kept: 0 });
  s.books[0].review = 'edited';
  assert.deepEqual(c.mergeImport(s, c.parseGoodreads(csv).books), { added: 0, kept: 2 });
  assert.equal(s.books[0].review, 'edited');
});

test('importing marks a matching want-to-read book as read', () => {
  const s = c.newState();
  s.books.push(c.normalizeBook({ title: 'Listening Book', author: 'Bo Example', status: 'want' }));
  c.mergeImport(s, c.parseGoodreads(csv).books);
  assert.equal(s.books.length, 2);
  assert.equal(s.books[0].status, 'read');
});

test('streak survives until the end of the next day', () => {
  const days = ['2024-02-28', '2024-02-29', '2024-03-01'];
  assert.deepEqual(c.streak(days, '2024-03-01'), { current: 3, best: 3, today: true });
  assert.deepEqual(c.streak(days, '2024-03-02'), { current: 3, best: 3, today: false });
  assert.equal(c.streak(days, '2024-03-03').current, 0);
  assert.deepEqual(c.streak([], '2024-03-03'), { current: 0, best: 0, today: false });
});

test('stats count rereads by year and undated books only in all time', () => {
  const books = [
    c.normalizeBook({ title: 'A', author: 'X', pages: 100, rating: 5, reads: ['2024-01-05', '2023-06-01'] }),
    c.normalizeBook({ title: 'B', author: 'X', pages: 200, rating: 2, format: 'audio' }),
  ];
  const y = c.stats(books, '2024');
  assert.deepEqual([y.total, y.pages, y.average, y.timeline[0][1]], [1, 100, 5, 1]);
  const all = c.stats(books);
  assert.deepEqual([all.total, all.undated, all.pages, all.average], [3, 1, 400, 3.5]);
  assert.deepEqual(all.timeline, [[2023, 1], [2024, 1]]);
  assert.deepEqual(all.authors, [['X', 2]]);
  assert.deepEqual(c.diary(books).map((e) => [e.date, e.reread]), [['2024-01-05', true], ['2023-06-01', false], ['', false]]);
});

test('badges are awarded once', () => {
  const s = c.newState();
  assert.equal(c.awardBadges(s).length, 0);
  s.books.push(c.normalizeBook({ title: 'Big', pages: 700 }));
  assert.deepEqual(c.awardBadges(s).map((b) => b.id), ['first', 'tome']);
  assert.equal(c.awardBadges(s).length, 0);
});

test('a backup round-trips and bad files are refused', () => {
  const s = c.newState();
  c.mergeImport(s, c.parseGoodreads(csv).books);
  s.favorites = [s.books[0].id];
  s.lists = [{ id: 'l', name: 'Cozy', books: [s.books[1].id, 'gone'] }];
  s.goals = { 2024: 20 };
  s.checkins = ['2024-03-01'];
  c.awardBadges(s);
  const back = c.restoreState(JSON.parse(JSON.stringify(s)));
  s.lists[0].books.pop();
  assert.deepEqual(back, s);
  assert.throws(() => c.restoreState({}), /backup/);
});
