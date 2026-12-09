/* The finished books. Only books listed here appear on the site.
   Each book's text lives in books/<id>/ (index.js plus p01.js, p02.js …), built by
   tools/parse_book.py (PDF) or tools/epub_book.py (EPUB). `parts` is the number of reader parts;
   `spines` are the books drawn on the shelf, and `n` is the part a spine opens. */
window.CIE = {
  R: [
    {k:"alter",    n:"The Alter Rebbe",    full:"Rabbi Schneur Zalman of Liadi", y:"1745–1812", c:"#6d4a2a"},
    {k:"mitteler", n:"The Mitteler Rebbe", full:"Rabbi DovBer of Lubavitch",     y:"1773–1827", c:"#5a6a34"},
    {k:"rashab",   n:"The Rebbe Rashab",   full:"Rabbi Shalom DovBer of Lubavitch", y:"1860–1920", c:"#7a3b2e"},
    {k:"guide",    n:"Guides",             full:"For learning Chassidus",        y:"In the words of the Rebbeim", c:"#3f5a5e"}
  ],
  B: [
    {id:"shaarei-orah", r:"mitteler", t:"Shaarei Orah", en:"Gates of Light", he:"שערי אורה", parts:22,
     u:"22 parts · about 324,000 words", start:"Part 1, the Author’s Introduction",
     d:"The Mitteler Rebbe’s discourses on Chanukah and Purim: why the miracles came through lamps and through a royal garment, and what that means for the soul in prayer and in daily life. Every section gives the Rebbe’s words in clear English, then what it means, then one line to remember.",
     spines:[{sp:"Shaarei Orah · Chanukah", h:236, n:2},{sp:"Shaarei Orah · Purim", h:222, n:13}],
     tags:"chanukah purim light menorah prayer soul esther mordechai maamarim discourses"},
    {id:"siddur", r:"alter", t:"Siddur im Dach", en:"The Prayer Book with Chassidic Discourses", he:"סידור עם דא״ח", parts:101, u:"2 volumes · 99 discourses · about 650,000 words", start:"The Gate of Tzitzis",
     d:"The Alter Rebbe’s discourses on the prayers and the mitzvos of the day, arranged around the siddur: from tzitzis and tefillin through the Shema, Shabbos and the festivals of the year.",
     spines:[{sp:"Siddur · I · Prayer",h:250,n:3},{sp:"Siddur · I · Shema",h:244,n:24},{sp:"Siddur · II · Shabbos",h:250,n:54},{sp:"Siddur · II · Festivals",h:238,n:77}],
     contents:["Volume I, part 1: Tzitzis, Tefillin and Prayer","Volume I, part 2: From the Shema to Tikkun Chatzos","Volume II, part 1: From Shabbos to Rosh Hashanah","Volume II, part 2: From Yom Kippur to Shavuos"],
     tags:"prayer siddur tefillin tzitzis shema shabbos festivals daily"},
    {id:"5643", r:"rashab", t:"Sefer HaMaamarim 5643", en:"Discourses of the year 1882–83", he:"ספר המאמרים תרמ״ג", parts:18, u:"18 maamarim · about 173,000 words", start:"Behold, One People",
     d:"The Rebbe Rashab’s discourses from the first year of his leadership, following the weekly parsha from Noach through Pesach, Shabbos and Elul.",
     spines:[{sp:"Maamarim 5643",h:230}],
     contents:["Behold, One People · Noach","Go Forth, and I Will Make You a Great Nation · Lech Lecha","A Hundred Blessings · Chayei Sarah","Avraham Begot Yitzchak · Toldos","The Lamp at the Door · Shabbos Chanukah","Life in Egypt · Vayechi","I Have Come Into My Garden · Shemos","A Page of Study Notes","The Name of the Essence · Yisro","Yours, G-d, Is the Greatness · Terumah","Will G-d Truly Dwell on Earth? · Terumah","To Plant the Heavens · Terumah","The Bread of Faith · Pesach","Leaping Over the Mountains · Pesach","Keep My Shabbosos","Rain and Dew","I Am My Beloved’s · Elul","Better One Hour"],
     tags:"maamarim parsha weekly pesach shabbos elul discourses"},
    {id:"how-to-learn", r:"guide", t:"How Chassidus Is Meant to Be Learned", en:"Expanded edition", he:"דרכי לימוד החסידות", parts:23, u:"10 chapters and 2,533 sources", start:"About this book",
     d:"A sourcebook in the words of the Rebbeim on how to learn Chassidus: preparing, contemplating before prayer, bringing it into life, keeping a schedule, learning with others, and the farbrengen.",
     spines:[{sp:"How to Learn Chassidus",h:212}],
     contents:["Why Chassidus Is Learned","Preparing to Learn","How to Learn","From Mind to Heart: Contemplation and Prayer","Into Life: Middos and Action","Order, Schedule and Curriculum","Learning Together: Teacher, Chavrusa, Chazarah","The Farbrengen","Pitfalls the Rebbeim Warn Against","Teaching with AI","Appendices"],
     tags:"guide how to learn beginner contemplation hisbonenus farbrengen chavrusa schedule"}
  ]
};
/* Book data arrives through these two hooks (see books/<id>/*.js). */
window.CIE.idx = {}; window.CIE.parts = {}; window.CIE.wait = {};
window.CIE_BOOK = (id, data) => { window.CIE.idx[id] = data; };
window.CIE_LOAD = (id, n, data) => {
  window.CIE.parts[id + ":" + n] = data;
  const w = window.CIE.wait[id + ":" + n]; if (w) { delete window.CIE.wait[id + ":" + n]; w(data); }
};
