# The shelf

The front of the site: every work in the written catalog, standing as a bound book. Choosing a
book opens its page, with what the work is and where to read it.

The page is plain HTML, CSS and JavaScript modules. It has no build step of its own.

## What is where

| Path                              | What it is                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------ |
| `index.html`, `styles.css`        | The page around the shelf: masthead, title ribbon, book pages, index, about    |
| `js/scene.js`                     | The shelf itself, drawn with three.js (loaded from a CDN, named in `three.js`) |
| `js/bookart.js`                   | Bindings: the size, cloth and stamping of each spine and cover                 |
| `js/main.js`, `js/ui.js`          | Moving along the shelf, the address after `#`, and everything that is text     |
| `data/books.json`                 | One record per work. Generated; do not edit by hand                            |
| `../scripts/build-shelf-data.mjs` | Reads `content/*.md` and writes `data/books.json`                              |
| `../scripts/shelf-overrides.json` | What is set by hand for each work (see below)                                  |
| `../scripts/build-shelf.mjs`      | Puts the shelf at the front of the built site, beside the catalog              |

## Working on it

```sh
npm run shelf:data                       # after changing content/*.md or the overrides
python3 -m http.server -d shelf 4173     # then open http://localhost:4173
npm run site                             # the whole site into public/, as it is deployed
```

`node scripts/build-shelf-data.mjs --list` prints one line per work with its key, and `--check`
fails if `data/books.json` no longer matches the catalog.

## What comes from the catalog and what is set by hand

Everything a reader reads on a book's page (description, extent, dates, where to find it) is taken
from the catalog pages in `content/`.

How a work looks on the shelf is worked out from that text and can be set per work in
`scripts/shelf-overrides.json`: the short title, the Hebrew stamped on the spine, how many volumes
thick it stands, its format (`standard`, `folio`, `pocket`, or `kuntres` for a pamphlet), the colour
of its cloth, and the place and year on its title page. Years and places are first printings as
the catalog gives them; where the catalog gives none, the imprint is left empty.

A work the catalog lists under two Rebbes stands on the shelf once, under its author. Those
entries carry an `exclude` line in the overrides saying why; delete the line to shelve the work
in both places.

The bindings are drawn in the browser from these records. They are not pictures of real editions.

## The built site

`npm run site` (and the deploy workflow) builds the written catalog into `public/catalog/` and
copies the shelf into `public/`. Every address a catalog page had while the catalog was the whole
site gets a forwarding page, and `404.html` forwards anything else into `catalog/`. The catalog's
feed (`index.xml`) and `sitemap.xml` are also kept at their old addresses.
