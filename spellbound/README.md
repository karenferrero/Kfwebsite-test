# Spellbound

A private reading journal for iPhone: Goodreads import, reviews and 5-star ratings, a diary, lists, a yearly goal, streaks, badges, and stats. Plain HTML, CSS and JavaScript with no build step.

- **Data** stays in the browser on the phone (IndexedDB). There is no server or account. Settings has backup and restore.
- **Book search and covers** come from [Open Library](https://openlibrary.org).
- **Never commit a Goodreads export or a Spellbound backup** to this repository.

| File | What it does |
| --- | --- |
| `core.js` | Goodreads parsing, streaks, stats, badges (no DOM) |
| `app.js` | Screens and actions |
| `store.js` | Saving on the device |
| `icons.js`, `app.css` | Look and feel |
| `sw.js` | Offline support. Add new files to `SHELL` |

Run the tests: `node --test tests/*.test.mjs`

Run locally: `python3 -m http.server` in this folder, then open http://localhost:8000. Installing on a phone needs an HTTPS host such as GitHub Pages.
