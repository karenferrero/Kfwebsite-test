import * as C from './core.js';
import { icon } from './icons.js';
import * as store from './store.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2024, i, 1).toLocaleString('en', { month: 'long' }));
const nice = (key) => { const [y, m, d] = key.split('-'); return `${MONTHS[m - 1].slice(0, 3)} ${+d}, ${y}`; };
const thisYear = () => C.dayKey().slice(0, 4);

const view = $('#view'), sheet = $('#sheet'), magic = $('#magic'), toastEl = $('#toast');
let S = C.newState();
const ui = { tab: 'home', shelf: 'read', format: '', sort: 'recent', q: '', list: '', year: thisYear(), form: null, results: [], pending: null };

const book = (id) => S.books.find((b) => b.id === id);

// ---------- Saving ----------
async function persist() {
  try { await store.save(S); return true; } catch { toast('That didn’t save. Your phone may be out of space.'); return false; }
}
function changed() { const won = C.awardBadges(S); persist(); render(); return won; }
let toastTimer;
function toast(msg) {
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  // A modal dialog sits above everything else, so the message has to move inside it.
  (sheet.open ? sheet : document.body).append(toastEl);
  toastEl.classList.add('on');
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 3500);
}

// ---------- Small pieces ----------
const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const coverURL = (n, size = 'M') => `https://covers.openlibrary.org/b/id/${n}-${size}.jpg`;
const coverImg = (n) => `<img src="${coverURL(n)}" alt="" loading="lazy" decoding="async">`;
const cover = (b, cls = '') => `<span class="cover tone${hash(b.title) % 5} ${cls}" data-cover="${esc(b.id)}" aria-hidden="true">
  <span class="ct">${esc(b.title)}</span><span class="ca">${esc(b.author)}</span>${b.cover ? coverImg(b.cover) : ''}${b.status === 'dnf' ? '<span class="dnf">DNF</span>' : ''}</span>`;
const stars = (n) => (n ? `<span class="stars" role="img" aria-label="${plural(n, 'star')}">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>` : '');
const fmt = (f) => `<span class="fmt" title="${C.FORMATS[f]}">${icon(f)}<span class="sr">${C.FORMATS[f]}</span></span>`;
const chip = (act, value, label, on) => `<button class="chip" data-act="${act}" data-v="${esc(value)}" aria-pressed="${on}">${label}</button>`;
const bar = (pct, label) => `<div class="bar" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct}%"></i></div>`;
const place = (b) => `${C.usesPages(b) ? `Page ${C.pageAt(b).toLocaleString()} of ${b.pages.toLocaleString()}, ` : ''}${Math.round(b.progress)}%`;
const empty = (title, text, btn = '') => `<div class="empty">${icon('moon')}<h2>${title}</h2><p>${text}</p>${btn}</div>`;

// ---------- Home ----------
function goalShelf() {
  const y = thisYear(), goal = S.goals[y], done = C.booksInYear(S.books, y).reverse();
  if (!goal) {
    return `<section class="panel"><h2>${y} reading goal</h2><p>${done.length ? `You’ve finished ${plural(done.length, 'book')} so far this year.` : 'How many books would you like to read this year?'}</p>
      <button class="btn" data-act="goal">Set a goal</button></section>`;
  }
  const spines = done.map(({ book: b }) => { const h = hash(b.title); return `<i class="spine tone${h % 5}" style="height:${40 + (h >> 3) % 17}px;width:${11 + (h >> 7) % 6}px"></i>`; });
  const ghosts = Array(Math.max(0, Math.min(goal, 80) - done.length)).fill('<i class="spine ghost"></i>');
  const left = goal - done.length;
  return `<section class="panel"><div class="row"><h2>${y} reading goal</h2><button class="link" data-act="goal">Change</button></div>
    <p class="big"><b>${done.length}</b> of ${plural(goal, 'book')}</p>
    <div class="shelf" aria-hidden="true">${spines.join('')}${ghosts.join('')}</div>
    <p class="soft">${left > 0 ? `${plural(left, 'more book')} to fill your shelf.` : 'Goal reached. Your shelf is full!'}</p></section>`;
}
function home() {
  const st = C.streak(S.checkins), reading = S.books.filter((b) => b.status === 'reading');
  const top = `<header class="brand"><h1>Spellbound</h1><button class="round" data-act="settings" aria-label="Settings">${icon('gear')}</button></header>`;
  const tip = needsInstall() ? `<aside class="note"><b>Add Spellbound to your Home Screen before you add books.</b> In Safari, tap Share, then Add to Home Screen, and open it from there. The Home Screen app keeps its own separate library.</aside>` : '';
  if (!S.books.length) {
    return `${top}${tip}${empty('Your library awaits', 'Bring in the books you’ve read on Goodreads, or start with one you’re reading now.',
      '<button class="btn" data-act="settings">Import from Goodreads</button><button class="btn quiet" data-act="add">Add a book</button>')}`;
  }
  const days = Array.from({ length: 7 }, (_, i) => C.shiftDay(C.dayKey(), i - 6));
  const favs = S.favorites.map(book);
  const stale = !S.lastBackup || S.lastBackup < C.shiftDay(C.dayKey(), -30);
  return `${top}${tip}
  <section class="candle ${st.today ? 'lit' : ''}">
    <div class="flamebox" aria-hidden="true"><i class="flame"></i><i class="wax"></i></div>
    <div><p class="big"><b>${st.current}</b> day streak</p>
      <p class="soft">${st.today ? 'Your candle is lit for today.' : st.current ? 'Read today to keep your candle burning.' : 'Read a little and light your candle.'}</p>
      <div class="week" aria-hidden="true">${days.map((d) => `<i class="${S.checkins.includes(d) ? 'on' : ''}"></i>`).join('')}</div>
      <button class="btn ${st.today ? 'quiet' : ''}" data-act="checkin">${st.today ? 'Undo check-in' : 'I read today'}</button></div>
  </section>
  <section><h2>Currently enchanted by</h2>${reading.length ? reading.map((b) => `<div class="now">
      <button class="bare" data-act="open" data-id="${esc(b.id)}" aria-label="${esc(b.title)}">${cover(b)}</button>
      <div><h3>${esc(b.title)}</h3><p class="soft">${esc(b.author)} ${fmt(b.format)}</p>
        ${bar(b.progress, `Progress in ${b.title}`)}<p class="soft">${place(b)}</p>
        <div class="pair"><button class="btn quiet" data-act="progress" data-id="${esc(b.id)}">Update</button><button class="btn" data-act="finish" data-id="${esc(b.id)}">Finished</button></div></div></div>`).join('')
    : '<p class="soft">Nothing on your nightstand yet.</p><button class="btn quiet" data-act="add">Find your next book</button>'}</section>
  ${goalShelf()}
  <section><h2>Four favorites</h2>${favs.length ? `<div class="grid four">${favs.map(tile).join('')}</div>` : '<p class="soft">Open any book you’ve read and tap the heart to show it here.</p>'}</section>
  ${stale ? '<aside class="note">Your library lives only on this phone. <button class="link" data-act="backup">Save a backup</button></aside>' : ''}`;
}

// ---------- Library ----------
const tile = (b) => `<button class="tile" data-act="open" data-id="${esc(b.id)}" aria-label="${esc(`${b.title} by ${b.author}${b.status === 'dnf' ? ', didn’t finish' : ''}${C.lastDate(b) ? `, ${nice(C.lastDate(b))}` : ''}`)}">${cover(b)}<span class="meta">${stars(b.rating)}${fmt(b.format)}</span>${C.isLogged(b) ? `<span class="when">${C.lastDate(b) ? nice(C.lastDate(b)) : 'No date'}</span>` : ''}</button>`;
const SORTS = { recent: 'Most recent', rating: 'Highest rated', title: 'Title', author: 'Author' };
function shelfBooks() {
  const on = { read: C.isLogged, dnf: (b) => b.status === 'dnf', reading: (b) => b.status === 'reading', want: (b) => b.status === 'want' }[ui.shelf];
  const list = S.lists.find((l) => l.id === ui.list);
  const q = ui.q.trim().toLowerCase();
  const books = S.books.filter((b) => (list ? list.books.includes(b.id) : on(b)) && (!ui.format || b.format === ui.format)
    && (!q || `${b.title} ${b.series} ${b.author}`.toLowerCase().includes(q)));
  const by = {
    recent: (a, b) => C.lastDate(b).localeCompare(C.lastDate(a)) || b.added.localeCompare(a.added),
    rating: (a, b) => b.rating - a.rating || a.title.localeCompare(b.title),
    title: (a, b) => a.title.localeCompare(b.title), author: (a, b) => a.author.localeCompare(b.author),
  }[ui.sort];
  return books.sort(by);
}
function shelfGrid() {
  const books = shelfBooks();
  if (!books.length) return ui.q || ui.format ? '<p class="soft pad">No books match.</p>' : '<p class="soft pad">No books here yet.</p>';
  const dnf = ui.shelf === 'read' && !ui.list ? books.filter((b) => b.status === 'dnf').length : 0;
  return `<p class="soft">${plural(books.length, 'book')}${dnf ? `, including ${dnf.toLocaleString()} you didn’t finish` : ''}</p><div class="soft covernote">${coverNote()}</div><div class="grid">${books.map(tile).join('')}</div>`;
}
function library() {
  const list = S.lists.find((l) => l.id === ui.list);
  const tabs = [['read', 'Read'], ['reading', 'Reading'], ['want', 'Want to read'], ['dnf', 'Didn’t finish'], ['lists', 'Lists']];
  const head = list
    ? `<header class="row"><button class="round" data-act="list" data-v="" aria-label="All lists">${icon('back')}</button><h1>${esc(list.name)}</h1><button class="link" data-act="editlist" data-v="${esc(list.id)}">Edit</button></header>`
    : `<h1>The Grimoire</h1><div class="chips">${tabs.map(([k, l]) => chip('shelf', k, l, ui.shelf === k)).join('')}</div>`;
  if (ui.shelf === 'lists' && !list) {
    return `${head}<button class="btn" data-act="editlist" data-v="">New list</button>${S.lists.length ? S.lists.map((l) => `<button class="listrow" data-act="list" data-v="${esc(l.id)}">
      <span class="fan">${l.books.slice(0, 4).map((id) => cover(book(id))).join('')}</span><b>${esc(l.name)}</b><span class="soft">${plural(l.books.length, 'book')}</span></button>`).join('')
      : empty('No lists yet', 'Gather books by mood, theme, or anything you like. Try “Cozy fall reads.”')}`;
  }
  return `${head}<input type="search" id="q" aria-label="Search your library" placeholder="Search your library" value="${esc(ui.q)}">
    <div class="chips">${chip('format', '', 'All', !ui.format)}${Object.entries(C.FORMATS).map(([k, l]) => chip('format', k, `${icon(k)}${l}`, ui.format === k)).join('')}</div>
    <label class="sort">Sort by <select id="sort">${Object.entries(SORTS).map(([k, l]) => `<option value="${k}" ${ui.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <div id="results">${shelfGrid()}</div>`;
}

// ---------- Diary ----------
function diary() {
  const entries = C.journal(S.books);
  if (!entries.length) return `<h1>Diary</h1>${empty('A blank page', 'Every book you finish is recorded here by date.', '<button class="btn" data-act="add">Add a book</button>')}`;
  let last = null, out = '';
  for (const { date, book: b, reread, dnf } of entries) {
    const month = date.slice(0, 7);
    if (month !== last) {
      if (last !== null) out += '</ul>';
      out += `<h2>${date ? `${MONTHS[date.slice(5, 7) - 1]} <span class="soft">${date.slice(0, 4)}</span>` : 'Date unknown'}</h2><ul class="diary">`;
      last = month;
    }
    out += `<li><button data-act="open" data-id="${esc(b.id)}"><span class="day">${date ? +date.slice(8) : '·'}</span>${cover(b, 'mini')}
      <span class="what"><b>${esc(b.title)}</b><span class="soft">${esc(b.author)}</span><span class="meta">${stars(b.rating)}${fmt(b.format)}${reread ? `<span class="fmt" title="Reread">${icon('again')}<span class="sr">Reread</span></span>` : ''}${dnf ? '<span class="tag">Didn’t finish</span>' : ''}</span></span></button></li>`;
  }
  return `<h1>Diary</h1>${out}</ul>`;
}

// ---------- Crystal Ball ----------
const bars = (rows) => {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return `<ul class="hbars">${rows.map(([label, n]) => `<li><span>${label}</span><i><u style="width:${(n / max) * 100}%"></u></i><b>${n}</b></li>`).join('')}</ul>`;
};
function crystal() {
  const years = [...new Set([thisYear(), ...C.diary(S.books).map((e) => e.date.slice(0, 4)).filter(Boolean)])].sort().reverse();
  if (ui.year && !years.includes(ui.year)) ui.year = thisYear();
  const s = C.stats(S.books, ui.year), y = ui.year;
  const max = Math.max(1, ...s.timeline.map((t) => t[1]));
  const st = C.streak(S.checkins);
  const busiest = y && s.timeline.reduce((a, t) => (t[1] > a[1] ? t : a), [0, 0]);
  const recap = y && s.total ? `<section class="panel recap"><h2>Your ${y} in spells</h2><p>You finished <b>${plural(s.total, 'book')}</b>${s.pages ? ` and turned <b>${plural(s.pages, 'page')}</b>` : ''}.
      ${busiest[1] ? `Your most magical month was <b>${MONTHS[busiest[0]]}</b>, with ${plural(busiest[1], 'book')}.` : ''}
      ${s.longest ? `The mightiest tome was <b>${esc(s.longest.title)}</b> at ${plural(s.longest.pages, 'page')}.` : ''}</p>
      ${s.loved.length ? `<h3>Five-star magic</h3><div class="grid four">${s.loved.slice(0, 8).map(tile).join('')}</div>` : ''}</section>` : '';
  return `<h1>The Crystal Ball</h1><div class="chips scroll">${chip('year', '', 'All time', !y)}${years.map((v) => chip('year', v, v, y === v)).join('')}</div>
  <div class="facts"><p class="big"><b>${s.total.toLocaleString()}</b> ${s.total === 1 ? 'book' : 'books'}</p>
    <dl><div><dt>Pages</dt><dd>${s.pages.toLocaleString()}</dd></div><div><dt>Average rating</dt><dd>${s.average ? s.average.toFixed(1) : 'None yet'}</dd></div><div><dt>Best streak</dt><dd>${plural(st.best, 'day')}</dd></div></dl></div>
  ${s.unfinished ? `<p class="soft">${plural(s.unfinished, 'more book')} you didn’t finish, not counted here.</p>` : ''}
  ${s.total ? `${recap}
  <section class="panel"><h2>${y ? 'Books by month' : 'Books by year'}</h2>
    <ul class="cols">${s.timeline.map(([k, n]) => `<li><b>${n || ''}</b><u style="height:${(n / max) * 110}px"></u><span aria-hidden="true">${y ? MONTHS[k][0] : `’${String(k).slice(2)}`}</span><span class="sr">${y ? MONTHS[k] : k}: ${n}</span></li>`).join('')}</ul>
    ${!y && s.undated ? `<p class="soft">${plural(s.undated, 'book has', 'books have')} no finish date, so ${s.undated === 1 ? 'it isn’t' : 'they aren’t'} in this chart.</p>` : ''}</section>
  <section class="panel"><h2>Your ratings</h2>${bars(s.ratings.map(([r, n]) => [stars(r), n]))}</section>
  <section class="panel"><h2>How you read</h2>${bars(s.formats.map(([f, n]) => [`${icon(f)}${C.FORMATS[f]}`, n]))}</section>
  <section class="panel"><h2>Most-read authors</h2>${bars(s.authors.map(([a, n]) => [esc(a), n]))}</section>`
    : `<p class="soft pad">No finished books ${y ? `in ${y}` : 'yet'}. The mist will clear when you finish one.</p>`}
  <section><h2>Charms</h2><p class="soft">${Object.keys(S.badges).length} of ${C.BADGES.length} collected</p><ul class="charms">${C.BADGES.map((b) => `<li class="${S.badges[b.id] ? 'won' : ''}"><span class="charm">${icon(b.art)}</span><b>${b.name}</b><span class="soft">${S.badges[b.id] ? `Earned ${nice(S.badges[b.id])}` : b.how}</span></li>`).join('')}</ul></section>`;
}

// ---------- Rendering ----------
const TABS = [['home', 'Home'], ['library', 'Library'], ['add', 'Add'], ['diary', 'Diary'], ['crystal', 'Stats']];
function render() {
  view.innerHTML = { home, library, diary, crystal }[ui.tab]();
  view.dataset.tab = ui.tab;
  $('#tabs').innerHTML = TABS.map(([k, l]) => (k === 'add'
    ? `<button class="plus" data-act="add" aria-label="Add a book">${icon('plus')}</button>`
    : `<button data-act="tab" data-v="${k}" ${ui.tab === k ? 'aria-current="page"' : ''}>${icon(k)}<span>${l}</span></button>`)).join('');
}
function openSheet(html, title) {
  sheet.innerHTML = `<header class="row"><h2 id="st">${title}</h2><button class="round" data-act="close" aria-label="Close">${icon('close')}</button></header>${html}`;
  sheet.setAttribute('aria-labelledby', 'st');
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

// ---------- Book sheet ----------
function showBook(id) {
  const b = book(id);
  if (!b) return;
  const fav = S.favorites.includes(id), I = `data-id="${esc(id)}"`;
  const next = { want: ['start', 'Start reading'], reading: ['finish', 'I finished it'], read: ['start', 'Read it again'], dnf: ['start', 'Try it again'] }[b.status];
  openSheet(`<div class="bookhead">${cover(b, 'large')}<div><h3>${esc(b.title)}</h3>${b.series ? `<p class="soft">${esc(b.series)}</p>` : ''}<p>${esc(b.author)}</p>
      <p class="meta">${icon(b.format)}${C.FORMATS[b.format]}${b.pages ? `, ${plural(b.pages, 'page')}` : ''}</p>${stars(b.rating)}${b.status === 'dnf' ? '<p><span class="tag">Didn’t finish</span></p>' : ''}</div></div>
    <div class="actions"><button class="btn" data-act="${next[0]}" ${I}>${next[1]}</button>
      ${C.isRead(b) ? `<button class="btn quiet" data-act="fav" ${I} aria-pressed="${fav}">${icon('heart', fav ? 'full' : '')}Favorite</button>` : ''}
      ${b.status === 'reading' ? `<button class="btn quiet" data-act="progress" ${I}>Update progress</button><button class="btn quiet" data-act="stop" ${I}>Didn’t finish</button>` : ''}
      <button class="btn quiet" data-act="edit" ${I}>Edit</button></div>
    ${b.status === 'reading' ? `<h3>Progress</h3>${bar(b.progress, 'Reading progress')}<p class="soft">${place(b)}</p>` : ''}
    ${C.isLogged(b) ? `<h3>Review</h3>${b.review ? `<p class="review">${esc(b.review)}</p>` : `<p class="soft">No review yet. <button class="link" data-act="edit" ${I}>Write one</button></p>`}
    ${b.reads.length ? `<h3>Finished</h3><p>${b.reads.map((d) => (d ? nice(d) : 'Date unknown')).join('<br>')}</p>` : ''}
    ${b.status === 'dnf' ? `<h3>Stopped reading</h3><p>${b.stopped ? nice(b.stopped) : 'Date unknown'}</p>` : ''}` : ''}
    <h3>Lists</h3><div class="chips">${S.lists.map((l) => `<button class="chip" data-act="inlist" data-v="${esc(l.id)}" ${I} aria-pressed="${l.books.includes(id)}">${esc(l.name)}</button>`).join('')}
      <button class="chip" data-act="editlist" data-v="" ${I}>${icon('plus')}New list</button></div>`, 'Book');
}

// ---------- Add / edit / finish form ----------
const starInput = (n) => `<div class="starinput" role="group" aria-label="Rating">${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-act="star" data-v="${i}" class="${i <= n ? 'on' : ''}" aria-label="${plural(i, 'star')}" aria-pressed="${i === n}">★</button>`).join('')}<input type="hidden" name="rating" value="${n}"></div>`;
const radios = (name, opts, v) => `<div class="seg">${opts.map(([k, l]) => `<label><input type="radio" name="${name}" value="${k}" ${v === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
const dateRow = (d) => `<div class="daterow"><input type="date" name="read" value="${d}" max="${C.dayKey()}" aria-label="Date finished"><button type="button" class="link" data-act="rmdate">Remove</button></div>`;
function showForm(mode, b) {
  ui.form = { mode, b };
  const f = radios('format', Object.entries(C.FORMATS).map(([k, l]) => [k, `${icon(k)}${l}`]), b.format);
  const rate = `<fieldset><legend>Your rating</legend>${starInput(b.rating)}</fieldset><label>Your review<textarea name="review" rows="6" placeholder="What did you think?">${esc(b.review)}</textarea></label>`;
  const body = mode === 'finish'
    ? `<div class="bookhead">${cover(b)}<div><h3>${esc(b.title)}</h3><p>${esc(b.author)}</p></div></div>
       <label>Date finished<input type="date" name="finished" value="${C.dayKey()}" max="${C.dayKey()}"></label>${rate}<fieldset><legend>Format</legend>${f}</fieldset>`
    : `<fieldset><legend>Shelf</legend>${radios('status', [['reading', 'Reading'], ['read', 'Read'], ['want', 'Want to read'], ['dnf', 'Didn’t finish']], b.status)}</fieldset>
       <fieldset><legend>Format</legend>${f}</fieldset>
       <div class="readonly ${mode === 'edit' && C.isRead(b) ? 'always' : ''}">${rate}
         <label class="stopped">Stopped reading on<input type="date" name="stopped" value="${mode === 'add' ? C.dayKey() : b.stopped || C.lastRead(b)}" max="${C.dayKey()}"></label>
         <fieldset class="finishes"><legend>Finished on</legend><div id="dates">${(b.reads.length ? b.reads : [mode === 'add' ? C.dayKey() : b.stopped]).map(dateRow).join('')}</div><button type="button" class="link" data-act="adddate">Add another read</button></fieldset></div>
       <label>Title<input name="title" required value="${esc(b.title)}"></label><label>Author<input name="author" value="${esc(b.author)}"></label>
       <label>Series<input name="series" value="${esc(b.series)}"></label><label>Pages<input name="pages" type="number" inputmode="numeric" min="0" max="99999" value="${b.pages || ''}"></label>`;
  openSheet(`<form id="bookform">${body}<button class="btn wide">${mode === 'finish' ? 'Finish the book' : mode === 'add' ? 'Add to library' : 'Save'}</button></form>
    ${mode === 'edit' ? `<button class="link danger" data-act="delete" data-id="${esc(b.id)}">Delete this book</button>` : ''}`, { add: 'Add a book', edit: 'Edit book', finish: 'Cast a review' }[mode]);
}
function submitBook(form) {
  const { mode, b } = ui.form, d = new FormData(form), before = b.reads.length;
  const next = { ...b, format: d.get('format'), rating: d.get('rating'), review: d.get('review').trim() };
  if (mode === 'finish') Object.assign(next, { status: 'read', reads: [...b.reads, d.get('finished')] });
  else {
    const keepsReads = d.get('status') === 'read' || (mode === 'edit' && before);
    Object.assign(next, { status: d.get('status'), title: d.get('title'), author: d.get('author'), series: d.get('series'), pages: d.get('pages'), reads: keepsReads ? d.getAll('read') : [] });
    // Marking a finished book as unfinished turns its latest finish into the day it was set aside.
    if (next.status === 'dnf') Object.assign(next, { stopped: d.get('stopped'), reads: mode === 'add' ? [] : b.status === 'read' ? b.reads.slice(0, -1) : b.reads });
    else if (mode === 'add' && !keepsReads) Object.assign(next, { rating: 0, review: '' });
    if (mode === 'edit' && (next.title !== b.title || next.author !== b.author) && !b.cover) next.coverTried = false;
  }
  const saved = C.normalizeBook(next), i = S.books.findIndex((x) => x.id === saved.id);
  if (i < 0) S.books.push(saved); else S.books[i] = saved;
  if (!C.isRead(saved)) S.favorites = S.favorites.filter((id) => id !== saved.id);
  sheet.close();
  const won = changed();
  if (mode !== 'edit' && saved.reads.length > before) celebrate(saved, won);
  else if (won.length) celebrate(null, won);
  else toast(mode === 'add' ? 'Added to your library.' : 'Saved.');
  findCovers();
}

// ---------- Celebration ----------
const CHEERS = ['Another spell complete!', 'The end. What a journey!', 'One more tale for the Grimoire!', 'Closed the cover, kept the magic!', 'Bravely read, brave reader!'];
function celebrate(b, won) {
  const y = thisYear(), goal = S.goals[y], n = C.booksInYear(S.books, y).length;
  const sparks = Array.from({ length: 36 }, (_, i) => {
    const a = (i / 36) * Math.PI * 2, r = 130 + (i * 53) % 190;
    return `<i style="--x:${Math.round(Math.cos(a) * r)}px;--y:${Math.round(Math.sin(a) * r)}px;--s:${8 + (i * 7) % 16}px;--d:${(i * 37) % 260}ms"></i>`;
  }).join('');
  magic.innerHTML = `<div class="sparks" aria-hidden="true">${sparks}</div><div class="cheer" role="dialog" aria-modal="true" aria-labelledby="cheer">
    ${b ? cover(b, 'large') : ''}<h2 id="cheer">${b ? CHEERS[Math.floor(Math.random() * CHEERS.length)] : 'You earned a charm!'}</h2>
    ${b ? `<p>${esc(b.title)}</p>${goal && C.lastRead(b).startsWith(y) ? `<p class="soft">${n >= goal ? `You’ve reached your ${y} goal: ${n} of ${goal}!` : `${n} of ${goal} for ${y}`}</p>` : ''}` : ''}
    ${won.length ? `<ul class="charms">${won.map((w) => `<li class="won"><span class="charm">${icon(w.art)}</span><b>${w.name}</b><span class="soft">${w.how}</span></li>`).join('')}</ul>` : ''}
    <button class="btn" data-act="endmagic">Lovely</button></div>`;
  magic.hidden = false;
  $('.btn', magic).focus();
}

// ---------- Finding books ----------
function showSearch() {
  ui.results = [];
  openSheet(`<form id="find" class="find"><input type="search" name="q" aria-label="Title or author" placeholder="Title or author" required><button class="btn">Search</button></form>
    <div id="found"><p class="soft">Search by title or author, or <button class="link" data-act="manual">enter a book yourself</button>.</p></div>`, 'Add a book');
  $('#find input').focus();
}
const ol = async (params) => {
  const res = await fetch(`https://openlibrary.org/search.json?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(res.status);
  return (await res.json()).docs || [];
};
async function search(q) {
  const box = $('#found');
  box.innerHTML = '<p class="soft">Searching the stacks…</p>';
  const manual = '<button class="btn quiet" data-act="manual">Enter it yourself</button>';
  try {
    const docs = await ol({ q, limit: 20, fields: 'title,author_name,cover_i,first_publish_year,number_of_pages_median' });
    if (!box.isConnected) return;
    ui.results = docs.map((d) => ({ title: d.title, author: d.author_name?.[0] || '', cover: d.cover_i > 0 ? d.cover_i : 0, pages: d.number_of_pages_median || 0, year: d.first_publish_year }));
    box.innerHTML = ui.results.length ? `${ui.results.map((r, i) => `<button class="hit" data-act="pick" data-v="${i}">${cover({ ...r, id: '' }, 'mini')}<span><b>${esc(r.title)}</b><span class="soft">${esc(r.author)}${r.year ? `, ${esc(r.year)}` : ''}</span></span></button>`).join('')}${manual}`
      : `<p>No matches for “${esc(q)}”.</p>${manual}`;
  } catch {
    if (box.isConnected) box.innerHTML = `<p>Book search isn’t reachable right now. Check your connection and try again, or add the book by hand.</p>${manual}`;
  }
}

// Looks up missing covers in the background, newest reads first: by ISBN, then by title and author, both in batches.
let finding = false, coverTotal = 0, searchedISBN = new Set();
const needCover = () => S.books.filter((b) => !b.cover && !b.coverTried);
const coverNote = () => { const n = needCover().length; return finding && n ? `${bar(((coverTotal - n) / coverTotal) * 100, 'Cover search')}Looking for covers: ${n.toLocaleString()} to go. Keep Spellbound open.` : ''; };
const showCoverNote = () => { for (const el of document.querySelectorAll('.covernote')) el.innerHTML = coverNote(); };
function setCover(b, n) {
  b.cover = n;
  for (const el of document.querySelectorAll(`[data-cover="${CSS.escape(b.id)}"]`)) if (!$('img', el)) el.insertAdjacentHTML('beforeend', coverImg(n));
}
async function findCovers() {
  if (finding || !navigator.onLine || !needCover().length) return;
  finding = true;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let failures = 0;
  coverTotal = needCover().length;
  while (needCover().length && failures < 6) {
    coverTotal = Math.max(coverTotal, needCover().length);
    showCoverNote();
    const need = needCover().sort((x, y) => C.lastDate(y).localeCompare(C.lastDate(x)));
    const isbn = need.filter((b) => b.isbn && !searchedISBN.has(b.id)).slice(0, 20);
    const batch = isbn.length ? isbn : need.slice(0, 10);
    try {
      if (isbn.length) {
        const docs = await ol({ q: `isbn:(${batch.map((b) => b.isbn).join(' OR ')})`, limit: 40, fields: 'cover_i,isbn' });
        for (const b of batch) {
          searchedISBN.add(b.id);
          const hit = docs.find((d) => d.cover_i > 0 && d.isbn?.includes(b.isbn));
          if (hit) setCover(b, hit.cover_i);
        }
      } else {
        const docs = await ol({ q: C.coverQuery(batch), limit: 100, fields: 'title,author_name,cover_i' });
        for (const b of batch) {
          b.coverTried = true;
          const n = C.matchCover(b, docs);
          if (n) setCover(b, n);
        }
      }
      failures = 0;
      await persist();
      await wait(1200);
    } catch { failures++; await wait(Math.min(30000, 2000 * 2 ** failures)); }
  }
  finding = false;
  showCoverNote();
}
addEventListener('online', findCovers);

// ---------- Settings, import, backup ----------
const isiOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const needsInstall = () => isiOS && !navigator.standalone;
function showSettings() {
  openSheet(`<section><h3>Import from Goodreads</h3>
      <ol><li>On a computer, open Goodreads and go to My Books, then Import and Export.</li><li>Choose Export Library and download the file.</li><li>Send it to your phone with AirDrop, iCloud Drive, or email, and save it to Files.</li></ol>
      <p class="soft">Every book you’ve read comes in, including ones you didn’t finish. Your Want to Read shelf stays out. Importing again later won’t create duplicates.</p>
      <label class="btn file">Choose Goodreads file<input type="file" id="gr"></label></section>
    ${S.books.some((b) => !b.cover) ? `<section><h3>Book covers</h3><p>${plural(S.books.filter((b) => !b.cover).length, 'book')} without a cover picture.</p><div class="soft covernote">${coverNote()}</div>
      <button class="btn quiet" data-act="recover">Look again</button></section>` : ''}
    <section><h3>Backup</h3><p>Your library is stored only on this phone. Save a copy to Files or iCloud Drive now and then.</p>
      <p class="soft">${S.lastBackup ? `Last backup: ${nice(S.lastBackup)}` : 'No backup yet.'}</p>
      <div class="actions"><button class="btn" data-act="backup">Save a backup</button><label class="btn quiet file">Restore a backup<input type="file" id="restore"></label></div></section>
    <section><h3>Privacy</h3><p class="soft">There’s no account and no tracking. To search for books and find covers, Spellbound sends titles, authors, and ISBNs to Open Library. Your ratings and reviews never leave this phone.</p></section>`, 'Settings');
}
async function readGoodreads(file) {
  try {
    const { books, skipped } = C.parseGoodreads(await file.text());
    if (!books.length) return toast('That file has no books you’ve read.');
    ui.pending = { books };
    const n = (test) => books.filter(test).length, dnf = n((b) => b.status === 'dnf'), undated = n((b) => !C.lastDate(b));
    const names = { 'to-read': 'Want to Read', 'currently-reading': 'Currently Reading' };
    openSheet(`<p class="big"><b>${books.length.toLocaleString()}</b> ${books.length === 1 ? 'book' : 'books'}</p>
      <ul class="sums"><li>${(books.length - dnf).toLocaleString()} finished</li><li>${dnf.toLocaleString()} you didn’t finish</li>
        <li>${plural(n((b) => b.rating), 'rating')} and ${plural(n((b) => b.review), 'review')}</li>
        <li>${(books.length - undated).toLocaleString()} with a date${undated ? `, ${undated.toLocaleString()} without one in Goodreads` : ''}</li></ul>
      ${Object.keys(skipped).length ? `<p class="soft">Staying out: ${Object.entries(skipped).map(([k, v]) => `${esc(names[k] || k)} (${v.toLocaleString()})`).join(', ')}.</p>` : ''}
      <button class="btn wide" data-act="doimport">Add to Spellbound</button>`, 'Ready to import');
  } catch (e) { toast(e.message); }
}
async function readBackup(file) {
  try {
    const state = C.restoreState(JSON.parse(await file.text()));
    ui.pending = { state };
    openSheet(`<p>This backup has <b>${plural(state.books.length, 'book')}</b>. Restoring it replaces the ${plural(S.books.length, 'book')} in Spellbound now, along with your lists, goals, and streak.</p>
      <button class="btn wide" data-act="dorestore">Replace my library</button>`, 'Restore a backup');
  } catch { toast('That file isn’t a Spellbound backup.'); }
}
async function backup() {
  const day = C.dayKey(), file = new File([JSON.stringify({ ...S, lastBackup: day })], `spellbound-${day}.json`, { type: 'application/json' });
  try {
    if (isiOS && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
  } catch (e) { if (e.name !== 'AbortError') toast('The backup couldn’t be saved. Try again.'); return; }
  S.lastBackup = day;
  changed();
  if (sheet.open) showSettings();
}

// ---------- Actions ----------
const go = (tab) => { ui.tab = tab; render(); scrollTo(0, 0); };
const actions = {
  tab: (d) => go(d.v), add: showSearch, settings: showSettings, close: () => sheet.close(), backup,
  open: (d) => showBook(d.id),
  shelf: (d) => { ui.shelf = d.v; ui.list = ''; render(); },
  format: (d) => { ui.format = d.v; render(); },
  year: (d) => { ui.year = d.v; const x = $('.scroll').scrollLeft; render(); $('.scroll').scrollLeft = x; },
  list: (d) => { ui.list = d.v; ui.q = ''; ui.format = ''; go('library'); },
  checkin() {
    const t = C.dayKey(), had = S.checkins.includes(t);
    S.checkins = had ? S.checkins.filter((d) => d !== t) : [...S.checkins, t].sort();
    const won = changed();
    if (won.length) celebrate(null, won); else if (!had) toast('Candle lit. Happy reading!');
  },
  finish: (d) => showForm('finish', book(d.id)), edit: (d) => showForm('edit', book(d.id)),
  stop: (d) => showForm('edit', { ...book(d.id), status: 'dnf', stopped: C.dayKey() }),
  progress(d) {
    const b = book(d.id), pages = C.usesPages(b);
    openSheet(`<form id="progressform" data-id="${esc(b.id)}"><div class="bookhead">${cover(b)}<div><h3>${esc(b.title)}</h3><p>${esc(b.author)}</p></div></div>
      ${pages ? `<label>Page you’re on, out of ${b.pages.toLocaleString()}<input name="page" type="number" inputmode="numeric" min="0" max="${b.pages}" value="${C.pageAt(b) || ''}"></label>` : ''}
      <label>How far along<input name="pct" type="range" min="0" max="100" step="any" value="${b.progress}"></label><output class="big"><b>${Math.round(b.progress)}</b>%</output>
      <button class="btn wide">Save progress</button></form>`, 'Update progress');
  },
  start(d) { book(d.id).status = 'reading'; changed(); sheet.close(); toast('Enjoy the story!'); },
  fav(d) {
    if (S.favorites.includes(d.id)) S.favorites = S.favorites.filter((x) => x !== d.id);
    else if (S.favorites.length >= 4) return toast('You already have four favorites. Remove one first.');
    else S.favorites.push(d.id);
    changed(); showBook(d.id);
  },
  inlist(d) {
    const l = S.lists.find((x) => x.id === d.v);
    l.books = l.books.includes(d.id) ? l.books.filter((x) => x !== d.id) : [...l.books, d.id];
    changed(); showBook(d.id);
  },
  editlist(d) {
    const l = S.lists.find((x) => x.id === d.v);
    openSheet(`<form id="listform" data-v="${esc(d.v)}" data-id="${esc(d.id || '')}"><label>List name<input name="name" required maxlength="60" value="${esc(l?.name || '')}" placeholder="Cozy fall reads"></label><button class="btn wide">${l ? 'Save' : 'Create list'}</button></form>
      ${l ? `<button class="link danger" data-act="dellist" data-v="${esc(l.id)}">Delete this list</button>` : '<p class="soft">To add a book, open it and tap the list’s name.</p>'}`, l ? 'Edit list' : 'New list');
  },
  dellist(d) { if (!confirm('Delete this list? The books stay in your library.')) return; S.lists = S.lists.filter((l) => l.id !== d.v); ui.list = ''; sheet.close(); changed(); },
  delete(d) {
    if (!confirm(`Delete “${book(d.id).title}” and its review? This can’t be undone.`)) return;
    S.books = S.books.filter((b) => b.id !== d.id);
    S.favorites = S.favorites.filter((x) => x !== d.id);
    for (const l of S.lists) l.books = l.books.filter((x) => x !== d.id);
    sheet.close(); changed();
  },
  goal() {
    openSheet(`<form id="goalform"><label>Books to read in ${thisYear()}<input name="n" type="number" inputmode="numeric" min="1" max="999" required value="${S.goals[thisYear()] || ''}"></label><button class="btn wide">Save goal</button></form>`, 'Reading goal');
  },
  star(d, el) {
    const box = el.closest('.starinput'), input = $('input', box), n = +input.value === +d.v ? 0 : +d.v;
    input.value = n;
    for (const s of box.querySelectorAll('button')) { s.classList.toggle('on', +s.dataset.v <= n); s.setAttribute('aria-pressed', +s.dataset.v === n); }
  },
  adddate: () => $('#dates').insertAdjacentHTML('beforeend', dateRow('')),
  rmdate: (d, el) => el.closest('.daterow').remove(),
  manual: () => showForm('add', { ...C.normalizeBook({ title: '-', status: 'reading' }), title: $('#find input')?.value || '' }),
  pick: (d) => showForm('add', C.normalizeBook({ ...ui.results[d.v], status: 'reading' })),
  async doimport() {
    const { added, kept } = C.mergeImport(S, ui.pending.books);
    ui.pending = null;
    C.awardBadges(S);
    if (!await persist()) return;
    sheet.close(); ui.shelf = 'read'; ui.list = ''; go('library');
    toast(`${plural(added, 'book')} added.${kept ? ` ${plural(kept, 'book was', 'books were')} already here.` : ''}`);
    navigator.storage?.persist?.();
    findCovers();
  },
  dorestore() { S = ui.pending.state; ui.pending = null; persist(); sheet.close(); go('home'); toast('Your library is back.'); findCovers(); },
  recover() {
    searchedISBN = new Set();
    for (const b of S.books) if (!b.cover) b.coverTried = false;
    sheet.close(); go('library'); toast('Looking for covers.'); findCovers();
  },
  endmagic() { magic.hidden = true; magic.innerHTML = ''; },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el) actions[el.dataset.act]?.(el.dataset, el);
  else if (e.target === sheet && !$('form', sheet)) sheet.close();
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, d = new FormData(f);
  if (f.id === 'bookform') submitBook(f);
  if (f.id === 'progressform') {
    const b = book(f.dataset.id);
    b.progress = Math.min(100, Math.max(0, +d.get('pct') || 0));
    if (b.progress === 100) { changed(); showForm('finish', b); } else { sheet.close(); changed(); toast('Progress saved.'); }
  }
  if (f.id === 'find') search(d.get('q').trim());
  if (f.id === 'goalform') { S.goals[thisYear()] = +d.get('n'); sheet.close(); const won = changed(); if (won.length) celebrate(null, won); }
  if (f.id === 'listform') {
    const l = S.lists.find((x) => x.id === f.dataset.v), name = d.get('name').trim();
    if (!name) return;
    if (l) l.name = name; else S.lists.push({ id: C.uid(), name, books: f.dataset.id ? [f.dataset.id] : [] });
    changed();
    if (f.dataset.id) showBook(f.dataset.id); else sheet.close();
  }
});
document.addEventListener('input', (e) => {
  const f = e.target.form;
  if (f?.id === 'progressform') {
    const { pages } = book(f.dataset.id), { page, pct } = f.elements;
    if (e.target === page) pct.value = Math.min(100, (page.value / pages) * 100); else if (page) page.value = Math.round((pct.value * pages) / 100);
    $('output b', f).textContent = Math.round(pct.value);
  }
  if (e.target.id === 'q') { ui.q = e.target.value; $('#results').innerHTML = shelfGrid(); } });
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'sort') { ui.sort = t.value; $('#results').innerHTML = shelfGrid(); }
  if (t.type === 'file' && t.files[0]) { (t.id === 'gr' ? readGoodreads : readBackup)(t.files[0]); t.value = ''; }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !magic.hidden) actions.endmagic(); });
// Missing covers fall back to the drawn one underneath.
document.addEventListener('error', (e) => { if (e.target.matches?.('.cover img')) e.target.remove(); }, true);
document.addEventListener('load', (e) => { if (e.target.matches?.('.cover img') && e.target.naturalWidth < 10) e.target.remove(); }, true);
sheet.addEventListener('close', () => { document.body.append(toastEl); sheet.innerHTML = ''; });
// The app can stay open overnight, so refresh the streak when it comes back.
let shownDay = C.dayKey();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  findCovers();
  if (shownDay !== C.dayKey()) { shownDay = C.dayKey(); render(); }
});

try {
  const saved = await store.load();
  if (saved) S = C.restoreState(saved);
  render();
  findCovers();
} catch (e) {
  console.error(e);
  view.innerHTML = empty('Your library couldn’t be opened', 'Nothing has been deleted. Close Spellbound and open it again. Private browsing can also cause this.');
}
navigator.serviceWorker?.register('sw.js').catch(() => {});
