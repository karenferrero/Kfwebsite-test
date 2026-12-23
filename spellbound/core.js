// Pure logic: no DOM, no storage. Tested by tests/core.test.mjs.
export const FORMATS = { print: 'Print', ebook: 'Ebook', audio: 'Audiobook' };

export const newState = () => ({
  version: 1, books: [], favorites: [], lists: [], checkins: [], goals: {}, badges: {}, lastBackup: '',
});

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- Dates: always local calendar days, as YYYY-MM-DD ----------
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function shiftDay(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}
const validDate = (s) => {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(String(s || '').trim());
  if (!m) return '';
  const key = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return shiftDay(key, 0) === key ? key : '';
};

// ---------- CSV ----------
export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0]) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.length > 1 || row[0]) rows.push(row);
  return rows;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function plainReview(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    })
    .replace(/\n{3,}/g, '\n\n').trim();
}

export function formatFromBinding(b) {
  if (/audi|mp3|\bcd\b/i.test(b)) return 'audio';
  if (/kindle|ebook|e-book|nook|digital/i.test(b)) return 'ebook';
  return 'print';
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// Goodreads has no fixed "did not finish" field, so people use a shelf or a tag for it.
const isDNFShelf = (s) => !/series|trilogy/.test(s)
  && /(^|-)(dnf|unfinished|abandoned|gave-up|(did-not|didn-?t|not|never|couldn-?t|could-not)-finish(ed)?)(-|$)/.test(s);

export function parseGoodreads(text) {
  const [head, ...rows] = parseCSV(text);
  const col = Object.fromEntries((head || []).map((h, i) => [clean(h), i]));
  if (!('Title' in col) || !('Author' in col) || !('Exclusive Shelf' in col)) {
    throw new Error('This file isn’t a Goodreads library export. Look for goodreads_library_export.csv.');
  }
  const books = [];
  const skipped = {};
  for (const r of rows) {
    const get = (name) => r[col[name]] ?? '';
    const full = clean(get('Title'));
    if (!full) continue;
    const shelf = clean(get('Exclusive Shelf')).toLowerCase();
    const waiting = shelf === 'to-read' || shelf === 'currently-reading';
    const dnf = !waiting && [shelf, ...get('Bookshelves').toLowerCase().split(',').map(clean)].some(isDNFShelf);
    // Someone's own shelf counts as read when the book has a date, rating, or review.
    const touched = validDate(get('Date Read')) || Number(get('My Rating')) > 0 || clean(get('My Review'));
    if (waiting || (shelf !== 'read' && !dnf && !touched)) { skipped[shelf || 'no shelf'] = (skipped[shelf || 'no shelf'] || 0) + 1; continue; }
    const date = validDate(get('Date Read'));
    const series = /^(.+?)\s*\(([^()]*#[^()]*)\)$/.exec(full);
    const isbn = (get('ISBN13') || get('ISBN')).replace(/[^0-9Xx]/g, '') || get('ISBN').replace(/[^0-9Xx]/g, '');
    books.push(normalizeBook({
      gid: clean(get('Book Id')), title: series ? series[1] : full, series: series ? series[2] : '',
      author: clean(get('Author')), isbn, pages: get('Number of Pages'),
      format: formatFromBinding(get('Binding')), status: dnf ? 'dnf' : 'read', source: dnf ? 'dnf' : 'read', rating: get('My Rating'),
      review: plainReview(get('My Review')), reads: dnf ? [] : [date], stopped: date,
      added: validDate(get('Date Added')),
    }));
  }
  return { books, skipped };
}

const matchKey = (b) => `${b.title}|${b.author}`.toLowerCase().replace(/[^\p{L}\p{N}|]/gu, '');

// Adds imported books. A finished book already here is left alone, so re-importing never undoes edits.
export function mergeImport(state, incoming) {
  const byGid = new Map(state.books.filter((b) => b.gid).map((b) => [b.gid, b]));
  const byKey = new Map(state.books.map((b) => [matchKey(b), b]));
  let added = 0, kept = 0;
  for (const b of incoming) {
    const sameTitle = byKey.get(matchKey(b));
    const old = byGid.get(b.gid) || (sameTitle && (!sameTitle.gid || !b.gid) ? sameTitle : null);
    if (!old) {
      state.books.push(b);
      if (b.gid) byGid.set(b.gid, b);
      byKey.set(matchKey(b), b);
      added++;
    } else if (!old.reads.length && old.status !== 'dnf') {
      Object.assign(old, { gid: b.gid, source: b.source, reads: b.reads, rating: old.rating || b.rating, review: old.review || b.review });
      if (old.status === 'want') Object.assign(old, { status: b.status, stopped: b.stopped });
      added++;
    } else {
      // Imports made before unfinished books were recognized stored them as finished; correct those once.
      if (b.status === 'dnf' && old.status === 'read' && old.gid && !old.source && old.reads.join() === b.stopped) Object.assign(old, { status: 'dnf', reads: [], stopped: b.stopped });
      if (old.gid) old.source = b.source;
      kept++;
    }
  }
  return { added, kept };
}

// ---------- Shape checks, used for imports and restored backups ----------
export function normalizeBook(b) {
  const int = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v)) || 0));
  const status = ['read', 'reading', 'want', 'dnf'].includes(b.status) ? b.status : 'read';
  let reads = Array.isArray(b.reads) ? b.reads.map(validDate) : [];
  if (status === 'read' && !reads.length) reads = [''];
  return {
    id: String(b.id || uid()), gid: String(b.gid || ''), title: clean(b.title) || 'Untitled',
    series: clean(b.series), author: clean(b.author), isbn: String(b.isbn || ''), pages: int(b.pages, 99999),
    format: Object.hasOwn(FORMATS, b.format) ? b.format : 'print', status, rating: int(b.rating, 5),
    progress: status === 'reading' ? Math.min(100, Math.max(0, Number(b.progress) || 0)) : 0, // percent
    stopped: status === 'dnf' ? validDate(b.stopped) : '', source: ['read', 'dnf'].includes(b.source) ? b.source : '',
    review: String(b.review || ''), reads: reads.sort(), added: validDate(b.added) || dayKey(),
    cover: int(b.cover, 1e12), coverTried: !!b.coverTried,
  };
}

export function restoreState(raw) {
  if (!raw || !Array.isArray(raw.books)) throw new Error('This file isn’t a Spellbound backup.');
  const s = newState();
  s.books = raw.books.map(normalizeBook);
  const ids = new Set(s.books.map((b) => b.id));
  s.favorites = [...new Set(raw.favorites || [])].filter((id) => ids.has(id)).slice(0, 4);
  s.lists = (raw.lists || []).map((l) => ({
    id: String(l.id || uid()), name: clean(l.name) || 'Untitled list', books: (l.books || []).filter((id) => ids.has(id)),
  }));
  s.checkins = [...new Set((raw.checkins || []).map(validDate).filter(Boolean))].sort();
  for (const [y, n] of Object.entries(raw.goals || {})) if (/^\d{4}$/.test(y) && Number(n) > 0) s.goals[y] = Math.min(999, Math.round(Number(n)));
  for (const { id } of BADGES) if (raw.badges?.[id]) s.badges[id] = validDate(raw.badges[id]) || dayKey();
  s.lastBackup = validDate(raw.lastBackup);
  return s;
}

// ---------- Derived ----------
export const usesPages = (b) => b.pages > 0 && b.format !== 'audio';
export const pageAt = (b) => Math.round((b.progress * b.pages) / 100);
export const isRead = (b) => b.reads.length > 0;
export const isLogged = (b) => isRead(b) || b.status === 'dnf';
export const lastRead = (b) => b.reads.reduce((a, d) => (d > a ? d : a), '');

// When a book was last finished or set aside.
export const lastDate = (b) => (b.stopped > lastRead(b) ? b.stopped : lastRead(b));

export function streak(checkins, today = dayKey()) {
  const set = new Set(checkins);
  let day = set.has(today) ? today : shiftDay(today, -1), current = 0;
  while (set.has(day)) { current++; day = shiftDay(day, -1); }
  let best = 0;
  for (const d of set) {
    if (set.has(shiftDay(d, -1))) continue;
    let n = 1;
    while (set.has(shiftDay(d, n))) n++;
    best = Math.max(best, n);
  }
  return { current, best, today: set.has(today) };
}

// One entry per time a book was finished, newest first; undated last.
export function diary(books) {
  return books.flatMap((b) => {
    const reads = [...b.reads].sort();
    return reads.map((date, i) => ({ date, book: b, reread: i > 0 }));
  }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// The diary plus books that were set aside. Those never count toward goals, badges, or totals.
export const journal = (books) => [...diary(books), ...books.filter((b) => b.status === 'dnf').map((book) => ({ date: book.stopped, book, dnf: true }))]
  .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

export const booksInYear = (books, year) => diary(books).filter((e) => e.date.startsWith(`${year}-`));

export function stats(books, year = '') {
  const entries = year ? booksInYear(books, year) : diary(books);
  const unique = [...new Set(entries.map((e) => e.book))];
  const rated = unique.filter((b) => b.rating);
  const count = (items, key) => {
    const m = new Map();
    for (const it of items) { const k = key(it); if (k) m.set(k, (m.get(k) || 0) + 1); }
    return m;
  };
  const when = count(entries, (e) => (year ? e.date.slice(5, 7) : e.date.slice(0, 4)));
  let timeline;
  if (year) timeline = Array.from({ length: 12 }, (_, i) => [i, when.get(String(i + 1).padStart(2, '0')) || 0]);
  else {
    const ys = [...when.keys()].map(Number);
    const hi = Math.max(...ys);
    timeline = ys.length ? Array.from({ length: Math.min(12, hi - Math.min(...ys) + 1) }, (_, i, ) => hi - i).reverse().map((y) => [y, when.get(String(y)) || 0]) : [];
  }
  const formats = count(entries, (e) => e.book.format);
  return {
    unfinished: books.filter((b) => b.status === 'dnf' && b.stopped.startsWith(year)).length,
    total: entries.length, undated: entries.filter((e) => !e.date).length,
    pages: entries.reduce((n, e) => n + e.book.pages, 0),
    average: rated.length ? rated.reduce((n, b) => n + b.rating, 0) / rated.length : 0,
    timeline,
    ratings: [5, 4, 3, 2, 1].map((r) => [r, rated.filter((b) => b.rating === r).length]),
    formats: Object.keys(FORMATS).map((f) => [f, formats.get(f) || 0]),
    authors: [...count(unique, (b) => b.author)].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5),
    longest: unique.filter((b) => b.pages).sort((a, b) => b.pages - a.pages)[0] || null,
    loved: unique.filter((b) => b.rating === 5),
  };
}

const finished = (s) => s.books.reduce((n, b) => n + b.reads.length, 0);
const best = (s) => streak(s.checkins).best;
export const BADGES = [
  { id: 'first', name: 'First Spell', how: 'Finish a book', art: 'wand', test: (s) => finished(s) >= 1 },
  { id: 'b10', name: 'Apprentice', how: 'Finish 10 books', art: 'potion', test: (s) => finished(s) >= 10 },
  { id: 'b50', name: 'Enchanter', how: 'Finish 50 books', art: 'potion', test: (s) => finished(s) >= 50 },
  { id: 'b100', name: 'Archmage', how: 'Finish 100 books', art: 'crown', test: (s) => finished(s) >= 100 },
  { id: 'b250', name: 'Keeper of the Library', how: 'Finish 250 books', art: 'key', test: (s) => finished(s) >= 250 },
  { id: 'b500', name: 'Living Legend', how: 'Finish 500 books', art: 'crown', test: (s) => finished(s) >= 500 },
  { id: 's7', name: 'Seven Candles', how: 'Read 7 days in a row', art: 'candle', test: (s) => best(s) >= 7 },
  { id: 's30', name: 'Full Moon', how: 'Read 30 days in a row', art: 'moon', test: (s) => best(s) >= 30 },
  { id: 's100', name: 'Eternal Flame', how: 'Read 100 days in a row', art: 'candle', test: (s) => best(s) >= 100 },
  { id: 'goal', name: 'Promise Kept', how: 'Reach a yearly goal', art: 'star', test: (s) => Object.entries(s.goals).some(([y, n]) => booksInYear(s.books, y).length >= n) },
  { id: 'audio5', name: 'Whispering Shell', how: 'Finish 5 audiobooks', art: 'audio', test: (s) => s.books.filter((b) => b.format === 'audio').reduce((n, b) => n + b.reads.length, 0) >= 5 },
  { id: 'tome', name: 'Tome Tamer', how: 'Finish a book of 600+ pages', art: 'print', test: (s) => s.books.some((b) => isRead(b) && b.pages >= 600) },
  { id: 'scribe', name: 'The Scribe', how: 'Write 10 reviews', art: 'quill', test: (s) => s.books.filter((b) => b.review).length >= 10 },
  { id: 'again', name: 'Twice Enchanted', how: 'Read a book again', art: 'again', test: (s) => s.books.some((b) => b.reads.length > 1) },
];

// Records newly earned badges on the state and returns them.
export function awardBadges(state) {
  const won = BADGES.filter((b) => !state.badges[b.id] && b.test(state));
  for (const b of won) state.badges[b.id] = dayKey();
  return won;
}

// ---------- Cover matching ----------
const words = (s) => String(s).split(':')[0].replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim();
const surname = (s) => String(s).replace(/["\\]/g, ' ').replace(/,?\s+(jr|sr|ii|iii|phd)\.?$/i, '').trim().split(/\s+/).pop();
const plain = (s) => String(s).normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const coverQuery = (books) => books.map((b) => `(title:"${words(b.title)}"${b.author ? ` AND author:"${surname(b.author)}"` : ''})`).join(' OR ');
export function matchCover(book, docs) {
  const title = plain(words(book.title)), who = plain(surname(book.author));
  const same = docs.filter((d) => d.cover_i > 0 && (!who || (d.author_name || []).some((n) => plain(n).includes(who))));
  const hit = same.find((d) => plain(d.title) === plain(book.title)) || same.find((d) => plain(words(d.title)) === title);
  return hit ? hit.cover_i : 0;
}
