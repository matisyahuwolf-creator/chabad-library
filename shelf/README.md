# The library

The front of the site: a hall to walk through, with a bay for each of the seven Rebbes, where
every work in the written catalog stands as a bound book. Take one from its shelf and it says what
it is. Open it, and it is read there: the whole text, where the library has been given one, and
otherwise a few printed pages about the work (an overview, then what the catalog records of it).
Behind each Rebbe's case is a secret room with four of his ideas in it, and his table. Three of his
books are the way in.

The page is plain HTML, CSS and JavaScript modules. It has no build step of its own. Where a
browser cannot draw the hall, the index is the page, and everything but the opened book is there.

## What is where

| Path                                | What it is                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `index.html`, `styles.css`          | The page round the hall: the card, a book's page, the index, about          |
| `js/main.js`                        | What the visitor is doing, and the address after `#`                        |
| `js/controls.js`, `js/walk.js`      | Fingers, mouse and keys; walking, and what cannot be walked through         |
| `js/world.js`                       | All that is drawn, and in what order (three.js, named in `three.js`)        |
| `js/hall.js`, `js/hallmaterials.js` | The hall and what it is made of: stone, walnut, marble, brass, glass        |
| `js/stacks.js`                      | The books that only fill the shelves. They have no titles and do not open   |
| `js/copies.js`, `js/volumes.js`     | The books that can be taken: what stands in each lit case, and where        |
| `js/bookart.js`                     | Bindings: the size, cloth and stamping of each spine and cover              |
| `js/secrets.js`, `js/doors.js`      | The secret doors: how the way in is found, and going from place to place    |
| `js/room.js`, `js/roommaterials.js` | The seven rooms behind them, and how each is lit                            |
| `js/letters.js`, `js/forms.js`      | The letters over a room's stage, and the shape they take for each idea      |
| `js/demos.js`, `js/chamber.js`      | Showing what can be done with a shape; and all that is said in a room       |
| `js/hand.js`, `js/openbook.js`      | The book in the hand, and lying open: boards, pages and the leaf that turns |
| `js/pages.js`                       | The few pages about a work, set in type and drawn on a canvas               |
| `js/texts.js`, `js/manuscript.js`   | Where a whole text comes from, and how its file becomes chapters            |
| `js/longtext.js`, `js/hyphens.js`   | Setting a whole book in pages, while it is being read                       |
| `js/reading.js`, `js/bars.js`       | The reader's place; the contents, search and size of type                   |
| `js/ui.js`                          | Everything that is text and is not on a page                                |
| `overviews/*.md`                    | The overview of each work, one file per Rebbe (see below)                   |
| `data/books.json`                   | One record per work. Generated; do not edit by hand                         |
| `data/rooms.json`                   | What is in the rooms: ideas, answers, clues, and the source of each         |
| `data/hyphens.json`                 | Where English words may be divided (see the end)                            |
| `hall/`, `rooms/`                   | The geometry and light of the hall and rooms. Made by `../scripts/hall/`    |
| `../scripts/build-shelf-data.mjs`   | Reads `content/*.md` and `overviews/*.md`, and writes `data/books.json`     |
| `../scripts/shelf-overrides.json`   | What is set by hand for each work (see below)                               |
| `../scripts/check-room-quotes.mjs`  | Looks up every quotation in `data/rooms.json` on the page it is taken from  |
| `../scripts/build-shelf.mjs`        | Puts the library at the front of the built site, beside the catalog         |

## Working on it

```sh
npm run shelf:data                       # after changing content/*.md, the overviews or the overrides
python3 -m http.server -d shelf 4173     # then open http://localhost:4173
npm run site                             # the whole site into public/, as it is deployed
```

`node scripts/build-shelf-data.mjs --list` prints one line per work with its key, and `--check`
fails if `data/books.json` no longer matches the catalog and the overviews.

The address after `#` is the whole route: nothing is the hall, `#bay-3` is before the third Rebbe's
books, a book's address (`#tanya`) is that book in the hand, `#open-tanya` is the same book lying
open, and `#index` and `#about` are the two sheets. `#door-3` is looking for the way into the third
Rebbe's room, `#room-3` is in it, `#room-3-2` is before the second of its ideas, `#room-3-meet` at
his table, and `#room-3-meet-4` hearing the fourth of his answers. In the browser's console
`__library` holds the parts of the page, for looking at them.

## The whole texts

No text of any work is in this repository. The library looks for a list beside the page,
`texts/volumes.json`, and gives every volume in it a place on its Rebbe's shelf:

```json
{
  "volumes": [
    {
      "id": "a-work-volume-1",
      "work": "the slug of the work in data/books.json",
      "name": "Volume One",
      "words": 120000,
      "parts": [{ "kind": "txt", "file": "a-work/volume-1.txt", "words": 120000 }]
    }
  ]
}
```

A part is one file: `txt`, `md` or `epub`. It is found by `file`, a path beside the list, or by
`id`, the id of a file in Google Drive. The second kind is read only inside the Claude app, by
someone whose own Google Drive connection may open that file; nothing is copied. Claude asks the
reader for leave the first time a book is opened to be read, not when one is only taken down.
Without the list the library stands as it is, and each book opens to the pages about the work.

`shelf/texts/` is kept out of the repository by `.gitignore`, because what is pushed here is
public. Most translations of these works are under copyright. Before a text is put on the open site,
whoever holds the rights to it has to have agreed.

## What comes from the catalog and what is set by hand

The facts a reader reads about a work (description, extent, dates, where to find it) are taken
from the catalog pages in `content/`.

The overview is the one part written for the library. `overviews/` holds a file per Rebbe, named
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
the catalog gives them; where the catalog gives none, the imprint is left empty. `by` says whose
work it is where it is not simply the Rebbe's own, as with one compiled by a disciple; it then
stands on the cover and the title page in place of the Rebbe's name.

A work the catalog lists under two Rebbes stands in the library once, under its author. Those
entries carry an `exclude` line in the overrides saying why; delete the line to shelve the work
in both places.

The hall is imagined. The bindings are drawn in the browser from these records; they are not
pictures of real editions.

## The secret rooms

Everything that is said in them is in `data/rooms.json`. A room has a `title`, the three `books` that
open its door (any volume of the work will do) with a clue to each, four `ideas`, and under
`meeting` what the Rebbe told people who came or wrote to him. The seventh has a `closing` as well.

An idea or an answer rests on a quotation: `he` is the original, `en` a translation made for this
library, `source` where it was printed, and `page` the number of its page (or of two pages) on
chabadlibrary.org. In `he` and `en`, `…` stands for words left out, and in `en` square brackets hold
what was added and `*asterisks*` what is in italics. An answer has an `ask` if the source records the
question that was asked, and otherwise only a `topic`.

```sh
node scripts/check-room-quotes.mjs       # is every quotation on the page it names?
```

Nobody speaks for a Rebbe here. What is given in his name is what he wrote or was recorded as saying,
and nothing is to be added that has no page to link to. There is no picture of him either. The rooms
are imagined, and are not meant to look like any place where the Rebbes lived or taught.

Which doors a visitor has found is kept in their own browser, and nowhere else.

What the letters do for an idea is in `js/forms.js`, under the idea's `id`; the hand that shows it is
in `js/demos.js`. How a room looks (its light, its air, the colours of its letters) is at the top of
`js/room.js`.

## Making the hall and the rooms again

The hall is a model made by a script, and its light is worked out beforehand with Blender's path
tracer: once for the day and once for the lamps, which the page mixes. This needs Python with
`numpy`, `pillow` and `bpy` (Blender as a Python module), and most of an hour on four cores.

```sh
python scripts/hall/model.py build/hall                       # the geometry
python scripts/hall/bake.py build/hall bake day 96            # the light by day
python scripts/hall/bake.py build/hall bake lamp 96           # and by lamplight
python scripts/hall/pack.py build/hall shelf/hall             # what the page loads

python scripts/hall/rooms.py build/rooms build                # the geometry of the seven rooms
python scripts/hall/rooms.py build/rooms bake 48              # their light, their own and their letters'
python scripts/hall/rooms.py build/rooms pack shelf/rooms     # what the page loads
```

The files in `shelf/hall/` belong together: a new model needs new light. `bake.py` also draws
quick previews, and so does `rooms.py` with `look`. A room can be made by itself: add its number to
the end of the line. The measures of the hall that the page has to know are in `hall.json`, except
for where a visitor may stand, which is in `js/walk.js`; so are the measures of the rooms.

## The built site

`npm run site` (and the deploy workflow) builds the written catalog into `public/catalog/` and
copies the library into `public/`. Every address a catalog page had while the catalog was the whole
site gets a forwarding page, and `404.html` forwards anything else into `catalog/`. The catalog's
feed (`index.xml`) and `sitemap.xml` are also kept at their old addresses.

## Other people's work in it

three.js (MIT licence) is loaded from cdnjs, and the typefaces Cormorant, EB Garamond and Frank Ruhl
Libre (SIL Open Font License) from Google Fonts. `data/hyphens.json` holds the TeX hyphenation
patterns for American English, in another form: Copyright (C) 1990, 2004, 2005 Gerard D.C. Kuiken.
Copying and distribution of this file, with or without modification, are permitted in any medium
without royalty provided the copyright notice and this notice are preserved.
