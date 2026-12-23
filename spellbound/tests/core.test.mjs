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
  assert.deepEqual(skipped, { 'to-read': 1, 'currently-reading': 1 });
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

const line = (id, o) => [id, o.title, 'Ed Example', '', '', '', '', o.rating || 0, 4, 'P', 'Paperback', 300, 2020, 2020, o.date || '', '2023/01/02', `"${o.tags || ''}"`, '', o.shelf, '', '', '', 1, 0].join(',');
const dnfCSV = [HEAD, line(1, { title: 'Own shelf', shelf: 'did-not-finish', date: '2024/02/03' }), line(2, { title: 'Tagged', shelf: 'read', tags: 'fantasy, dnf', date: '2024/02/04', rating: 2 }),
  line(3, { title: 'Series', shelf: 'read', tags: 'unfinished-series' }), line(4, { title: 'Custom', shelf: 'beach', rating: 4 }), line(5, { title: 'Wish', shelf: 'wishlist' }),
  line(6, { title: 'TBR', shelf: 'to-read', tags: 'to-read, dnf', date: '2020/01/01', rating: 5 })].join('\n');

test('unfinished books are imported and marked, and TBR never is', () => {
  const { books, skipped } = c.parseGoodreads(dnfCSV);
  assert.deepEqual(books.map((b) => [b.title, b.status, b.reads, b.stopped]), [['Own shelf', 'dnf', [], '2024-02-03'], ['Tagged', 'dnf', [], '2024-02-04'], ['Series', 'read', [''], ''], ['Custom', 'read', [''], '']]);
  assert.deepEqual(skipped, { wishlist: 1, 'to-read': 1 });
  const s = c.stats(books, '2024');
  assert.deepEqual([s.total, s.unfinished], [0, 2]);
  assert.deepEqual(c.journal(books).slice(0, 2).map((e) => [e.date, e.dnf]), [['2024-02-04', true], ['2024-02-03', true]]);
});

test('an older import is corrected once, and later edits stay', () => {
  const s = c.newState(), fresh = () => c.parseGoodreads(dnfCSV).books;
  s.books.push(c.normalizeBook({ gid: '2', title: 'Tagged', author: 'Ed Example', reads: ['2024-02-04'] }));
  c.mergeImport(s, fresh());
  assert.equal(s.books.length, 4);
  assert.deepEqual([s.books[0].status, s.books[0].reads], ['dnf', []]);
  Object.assign(s.books[0], { status: 'read', reads: ['2024-02-04'], stopped: '' });
  assert.deepEqual(c.mergeImport(s, fresh()), { added: 0, kept: 4 });
  assert.equal(s.books[0].status, 'read');
});

test('covers match on title and author, never a different book', () => {
  const docs = [{ title: 'Moon Messiah', author_name: ['Fay Example'], cover_i: 1 }, { title: 'Moon', author_name: ['Someone Else'], cover_i: 2 }, { title: 'Moon', author_name: ['Fay Example'] }, { title: 'Moon', author_name: ['Fay Example'], cover_i: 4 }];
  assert.equal(c.matchCover({ title: 'Moon: A Novel', author: 'Fay Example' }, docs), 4);
  assert.equal(c.matchCover({ title: 'Sun', author: 'Fay Example' }, docs), 0);
  assert.equal(c.coverQuery([{ title: 'Say "Hi": Sub', author: 'Al Example Jr.' }, { title: 'B', author: '' }]), '(title:"Say Hi" AND author:"Example") OR (title:"B")');
});

test('reading progress is kept only while reading', () => {
  const b = { title: 'A', pages: 404, progress: (123 / 404) * 100 };
  assert.equal(c.pageAt(c.normalizeBook({ ...b, status: 'reading' })), 123);
  assert.equal(c.normalizeBook({ ...b, status: 'read' }).progress, 0);
  assert.equal(c.normalizeBook({ status: 'reading', progress: 'x' }).progress, 0);
});
