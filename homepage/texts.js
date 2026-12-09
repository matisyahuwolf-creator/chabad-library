/* Content for Chassidus in English.
   R: the seven Rebbes. B: the works. G: glossary. Q: daily quotes. CH: chapters by book id.
   In chapter text, [key|word] marks a glossary term: key is the glossary id, word is what is shown.
   Progress figures (p, percent translated) are placeholders until editions are published. */
window.CIE = {
R: [
  { k: "ar", n: "Alter Rebbe", full: "R. Schneur Zalman of Liadi", y: "1745–1812", c: "#6b3a2a" },
  { k: "mr", n: "Mitteler Rebbe", full: "R. Dovber Schneuri", y: "1773–1827", c: "#4a5a35" },
  { k: "tt", n: "Tzemach Tzedek", full: "R. Menachem Mendel Schneersohn", y: "1789–1866", c: "#5a3e4f" },
  { k: "mh", n: "Rebbe Maharash", full: "R. Shmuel Schneersohn", y: "1834–1882", c: "#8a6432" },
  { k: "rs", n: "Rebbe Rashab", full: "R. Sholom Dovber Schneersohn", y: "1860–1920", c: "#3d4a52" },
  { k: "ry", n: "Frierdiker Rebbe", full: "R. Yosef Yitzchak Schneersohn", y: "1880–1950", c: "#7a4436" },
  { k: "re", n: "The Rebbe", full: "R. Menachem Mendel Schneerson", y: "1902–1994", c: "#2f3b2a" }
],

B: [
  { id: "tanya", r: "ar", t: "Tanya", he: "ספר התניא", u: "53 chapters + 4 parts", p: 12, h: 250, tags: "intro soul",
    d: "The foundational map of the soul: two souls, the beinoni, and the path to joy." },
  { id: "to", r: "ar", t: "Torah Or", he: "תורה אור", u: "Maamarim", p: 3, h: 215, tags: "deep",
    d: "Maamarim on Bereishis, Shemos and the festivals." },
  { id: "lt", r: "ar", t: "Likkutei Torah", he: "לקוטי תורה", u: "Maamarim", p: 0, h: 232, tags: "deep",
    d: "Maamarim on Vayikra through Devarim and Shir HaShirim." },
  { id: "ib", r: "mr", t: "Imrei Binah", he: "אמרי בינה", u: "Discourse", p: 0, h: 205, tags: "deep",
    d: "A sustained meditation on Shema and the unity of G-d." },
  { id: "sh", r: "mr", t: "Shaar HaYichud", he: "שער היחוד", u: "Contemplation guide", p: 6, h: 190, tags: "deep meditation",
    d: "How to contemplate, step by step: the Mitteler Rebbe's guide to hisbonenus." },
  { id: "dm", r: "tt", t: "Derech Mitzvosecha", he: "דרך מצותיך", u: "The mitzvos explained", p: 0, h: 220, tags: "mitzvos",
    d: "The inner meaning of the commandments." },
  { id: "oh", r: "tt", t: "Or HaTorah", he: "אור התורה", u: "40+ volumes", p: 0, h: 248, tags: "deep",
    d: "The Tzemach Tzedek's vast commentary across all of Tanach." },
  { id: "ts", r: "mh", t: "Toras Shmuel", he: "תורת שמואל", u: "About 27 volumes", p: 0, h: 212, tags: "deep",
    d: "Maamarim year by year, including the famous Lechatchila Ariber." },
  { id: "sv", r: "rs", t: "Samach Vov", he: "המשך תרס״ו", u: "Hemshech (series)", p: 0, h: 240, tags: "deep",
    d: "The great continuous discourse of 5666 on the purpose of creation." },
  { id: "kt", r: "rs", t: "Kuntres HaTefillah", he: "קונטרס התפלה", u: "Booklet", p: 9, h: 178, tags: "intro prayer",
    d: "On prayer as the service of the heart." },
  { id: "ld", r: "ry", t: "Likkutei Dibburim", he: "לקוטי דיבורים", u: "Talks and stories", p: 0, h: 226, tags: "stories",
    d: "Talks and stories of the chassidim of earlier generations." },
  { id: "hy", r: "re", t: "Hayom Yom", he: "היום יום", u: "One entry a day", p: 40, h: 170, tags: "intro daily",
    d: "One short teaching for each day of the year, compiled by the Rebbe." },
  { id: "is", r: "re", t: "On the Essence of Chassidus", sp: "Inyanah", he: "קונטרס ענינה של תורת החסידות", u: "Booklet", p: 18, h: 184, tags: "intro",
    d: "What Chassidus is and why it matters, from a 1965 talk." },
  { id: "ls", r: "re", t: "Likkutei Sichos", he: "לקוטי שיחות", u: "39 volumes", p: 2, h: 252, tags: "weekly",
    d: "Edited talks on each week's parsha and the festivals." }
],

G: [
  { k: "chassidus", n: "Chassidus", he: "חסידות", d: "The inner dimension of Torah, as taught by the Baal Shem Tov and the Rebbes of Chabad." },
  { k: "beinoni", n: "Beinoni", he: "בינוני", d: "The 'intermediate' person: one whose actions are always right, though the inner struggle continues." },
  { k: "tzaddik", n: "Tzaddik", he: "צדיק", d: "One in whom the good has fully transformed the inclination to evil." },
  { k: "rasha", n: "Rasha", he: "רשע", d: "Here: one in whom, at that moment, the lower side wins in thought, speech or action." },
  { k: "kelipah", n: "Kelipah", he: "קליפה", d: "A 'shell' or husk: whatever conceals G-dliness and feels itself separate." },
  { k: "sitra achra", n: "Sitra Achra", he: "סטרא אחרא", d: "Literally 'the other side': forces opposed to holiness." },
  { k: "kelipas nogah", n: "Kelipas Nogah", he: "קליפת נוגה", d: "The 'translucent shell' holding both good and bad, which can be raised up." },
  { k: "nefesh", n: "Nefesh", he: "נפש", d: "Soul; the life-force that animates. Tanya speaks of two." },
  { k: "maamar", n: "Maamar", he: "מאמר", d: "A formal discourse of Chassidus, delivered by a Rebbe." },
  { k: "sicha", n: "Sicha", he: "שיחה", d: "A talk, often more conversational, given at a farbrengen or gathering." },
  { k: "farbrengen", n: "Farbrengen", he: "התוועדות", d: "A chassidic gathering of song, stories, words of Torah and resolutions." },
  { k: "hisbonenus", n: "Hisbonenus", he: "התבוננות", d: "Contemplation: dwelling on an idea of Chassidus until it is felt, not only known." }
],

Q: [
  { he: "ואפילו כל העולם כולו אומרים לך צדיק אתה, היה בעיניך כרשע",
    e: "Even if the whole world tells you that you are righteous, see yourself as one who still has work to do.", c: "Tanya, chapter 1" },
  { he: "איזהו חכם? הלומד מכל אדם",
    e: "Who is wise? One who learns from every person.", c: "Pirkei Avos 4:1" },
  { he: "",
    e: "Chassidus is not only to be learned; it is meant to change how the learner thinks, feels and lives.", c: "From the introduction to this project" }
],

CH: {
  tanya: { total: 53, label: "Likkutei Amarim", chapters: [
    { n: 1, t: "Two Souls", he: "ספר התניא, פרק א", min: 9,
      paras: [
        { s: "תניא [בסוף פרק ג' דנדה]: משביעים אותו: תהי צדיק ואל תהי רשע, ואפילו כל העולם כולו אומרים לך צדיק אתה, היה בעיניך כרשע.",
          e: "We learn at the end of the third chapter of Tractate Niddah: before a soul comes down into this world, it is made to take an oath. “Be a [tzaddik|tzaddik], and do not be a [rasha|rasha]. And even if the whole world tells you that you are a tzaddik, be in your own eyes like a rasha.”",
          n: "The book opens with an oath taken before birth. Every reader, the Alter Rebbe implies, has already been given a mission." },
        { s: "וצריך להבין, דהא תנן [אבות פרק ב]: ואל תהי רשע בפני עצמך.",
          e: "This needs to be understood. For we learned in Pirkei Avos: “Do not be a rasha in your own eyes.” Moreover, if a person considers himself a rasha, his heart will be heavy and sad, and he will not be able to serve G-d with joy and a glad heart. And if it does not sadden him at all, it may lead him to take things lightly." },
        { e: "We also need to understand who the [beinoni|beinoni] is. Clearly the beinoni is not one whose good deeds and bad deeds are exactly half and half; for if that were so, how could the sage Rabbah call himself a beinoni, when the Talmud tells us that he never stopped learning Torah for a moment?",
          n: "Here is the question that will drive the first fourteen chapters: if even a great sage counts as 'intermediate', what does the word really mean?" },
        { e: "To explain this, the Alter Rebbe begins with a foundation. Every Jew, whether a tzaddik or a rasha, has two souls, as the verse says, “and the souls I have made”: two souls." },
        { e: "One soul comes from the side of [kelipah|kelipah] and the [sitra achra|sitra achra]. It is clothed in the blood of a person and gives life to the body, as it is written, “for the soul of the flesh is in the blood.” From it come all the bad traits, which grow out of the four elements: anger and pride from fire; the appetite for pleasures from water; frivolity, boasting and idle talk from air; and laziness and sadness from earth.",
          n: "Notice the move: before asking us to overcome anything, Tanya first lets us recognise where our moods come from. Anger is not 'who I am'; it is fire in one of my two souls." },
        { e: "But from this same soul also come good traits that are natural to every Jew: compassion and kindness. For in a Jew, this soul comes from [kelipas nogah|kelipas nogah], the translucent shell that also holds good." }
      ],
      reflect: "Where today did I feel two pulls at once? Which one was really me?" }
  ] }
}
};
