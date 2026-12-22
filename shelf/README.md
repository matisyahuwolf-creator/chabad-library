# The shelf

The front of the site: every work in the written catalog, standing as a bound book. A book opens
to a few printed pages about the work (an overview, then what the catalog records about it), and
has a details page with the same and the links to where it can be read.

The page is plain HTML, CSS and JavaScript modules. It has no build step of its own.

## What is where

| Path                              | What it is                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------ |
| `index.html`, `styles.css`        | The page around the shelf: masthead, title ribbon, book pages, index, about    |
| `js/scene.js`                     | The shelf itself, drawn with three.js (loaded from a CDN, named in `three.js`) |
| `js/bookart.js`                   | Bindings: the size, cloth and stamping of each spine and cover                 |
| `js/openbook.js`                  | A book lying open: boards, spine, two piles of pages and the leaf that turns   |
| `js/pages.js`                     | What is printed in an open book: its pages, set in type and drawn on a canvas  |
| `js/main.js`, `js/ui.js`          | Moving along the shelf, the address after `#`, and everything that is text     |
| `overviews/*.md`                  | The overview each book opens to, one file per Rebbe (see below)                |
| `data/books.json`                 | One record per work. Generated; do not edit by hand                            |
| `../scripts/build-shelf-data.mjs` | Reads `content/*.md` and `overviews/*.md`, and writes `data/books.json`        |
| `../scripts/shelf-overrides.json` | What is set by hand for each work (see below)                                  |
| `../scripts/build-shelf.mjs`      | Puts the shelf at the front of the built site, beside the catalog              |

## Working on it

```sh
npm run shelf:data                       # after changing content/*.md, the overviews or the overrides
python3 -m http.server -d shelf 4173     # then open http://localhost:4173
npm run site                             # the whole site into public/, as it is deployed
```

`node scripts/build-shelf-data.mjs --list` prints one line per work with its key, and `--check`
fails if `data/books.json` no longer matches the catalog and the overviews.

The address after `#` is the whole route: a book's address (`#tanya`) is its details page, `#open-`
and that address (`#open-tanya`) is the book lying open, `#index` and `#about` are the two sheets,
and nothing is the shelf.

## What comes from the catalog and what is set by hand

The facts a reader reads about a work (description, extent, dates, where to find it) are taken
from the catalog pages in `content/`.

The overview is the one part written for the shelf. `overviews/` holds a file per Rebbe, named
like his catalog page, with a `## Title` heading for each work (the title exactly as `--list`
prints it) and plain paragraphs under it; `*asterisks*` set a word in italics and there is no other
markup. The data script warns about a heading that matches no work, a heading written twice, an
asterisk without a partner and a work with no overview, and it stops without writing anything if
it finds no overview at all. An overview introduces a work; it does not quote or stand in for it,
and it should not say anything the catalog page contradicts.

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
