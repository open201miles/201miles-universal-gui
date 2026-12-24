# Demo without a host

A public look at the interface: real pages, recorded answers, invented data. Nothing is saved or run.

| File | Purpose |
|---|---|
| `host.py` | Starts an installed 201miles on a throwaway database and fills it with a garden club's summer fair. |
| `record.mjs` | Opens the pages in a browser and writes every answer they read to `data.json`. |
| `build.mjs` | Copies the chosen pages from `dist/` to `demo-dist/`, moves all paths below `/demo` and adds `demo.js`. |
| `demo.js` | Answers `/api/` from the recording, refuses writes and shows the yellow bar. |

```bash
npm run build
python3 demo/host.py <workspace>/ocean.runtime-spec.json   # prints READY {"base": …, "token": …}; macOS and Linux
node demo/record.mjs <base> <token>                        # only when pages or answers changed
node demo/build.mjs --base /demo                           # add --serve 4173 for a local preview
```

The list of pages is `PAGES` in `build.mjs`. Health, finances, taxes, contacts and support reports stay out.
