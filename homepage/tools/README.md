# Rebuilding a book for the reader

The reader loads each book from `books/<id>/`: `index.js` (contents, glossary, one-line summaries) and `p01.js`, `p02.js` … (one file per part).

To rebuild Shaarei Orah from its PDF:

    pdftohtml -xml -i -q ShaareiOrah.pdf all     # writes all.xml (poppler-utils)
    python3 parse_book.py all.xml out
    cp out/index.js out/p*.js ../books/shaarei-orah/

The parser reads the PDF's fonts to tell apart the Rebbe's words, the "What it means" panels, the one-line summaries, tables, Hebrew lines and notes. To add a book, list it in `texts.js` with `parts` set to its number of parts.
