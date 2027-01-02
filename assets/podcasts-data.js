// נתוני הפודקאסים של משה זוהר.
// הוספת פרק חדש: מוסיפים רשומה אחת למערך PODCAST_EPISODES למטה,
// שמים את קובץ האודיו ותמונת הקלף בתיקיית assets/podcasts,
// ואז מריצים node tools/build-seo.mjs כדי לעדכן את הדף הסטטי podcasts.html,
// את sitemap.xml ואת llms.txt. הפרק החדש ביותר שמים ראשון במערך.
// שדות: slug מזהה באנגלית, title כותרת הפרק, date תאריך בפורמט שנה חודש יום,
// durationLabel משך האזנה לתצוגה, durationIso משך בפורמט תקני למנועי חיפוש,
// cardImage נתיב תמונת הקלף, cardAlt תיאור התמונה, audio נתיב קובץ האודיו,
// description תיאור קצר של הפרק. בלי מקפים בטקסט הנראה בעברית.

export const PODCAST_SERIES = {
  title: "הפודקאסים של משה זוהר",
  description:
    "פרקי פודקאסט קצרים בעברית עם משה זוהר על קלפי הטארוט, הסמלים שעליהם והמסרים שהם מביאים לחיי היום יום. בכל פרק מתמקדים בקלף אחד, מקשיבים לסיפור שלו ומגלים איך הוא פוגש אותנו באהבה, בעבודה ובדרך האישית.",
};

export const PODCAST_EPISODES = [
  {
    slug: "the-high-priestess-inner-voice",
    title: "הפודקאסט של משה זוהר על קלף הכוהנת הגדולה והקול הפנימי",
    date: "2027-01-02",
    durationLabel: "7 דקות בקירוב",
    durationIso: "PT7M16S",
    cardImage: "assets/podcasts/high-priestess.jpg",
    cardAlt: "קלף הכוהנת הגדולה מחפיסת ריידר וייט",
    audio: "assets/podcasts/the-high-priestess-inner-voice.mp3",
    description:
      "משה זוהר מדבר על קלף הכוהנת הגדולה בטארוט ועל הקול הפנימי. על שני העמודים ועל הפרוכת עם הרימונים, על המגילה והירח, על אינטואיציה מול פזיזות, ועל המשמעות של הקלף באהבה, בעבודה ובדרך האישית.",
  },
  {
    slug: "the-fool-new-year",
    title: "הפודקאסט של משה זוהר על קלף השוטה ופתיחת שנה חדשה",
    date: "2027-01-01",
    durationLabel: "8 דקות בקירוב",
    durationIso: "PT7M35S",
    cardImage: "assets/podcasts/fool.jpg",
    cardAlt: "קלף השוטה מחפיסת ריידר וייט",
    audio: "assets/podcasts/the-fool-new-year.mp3",
    description:
      "משה זוהר מדבר על קלף השוטה בטארוט ועל פתיחת שנה חדשה. על המספר אפס ועל האפשרויות שהוא פותח, על הפרח הלבן והצרור הקטן, על אמון זהיר מול פזיזות, ועל הצעד הקטן הראשון שמתחיל מסע שלם באהבה, בעבודה ובדרך האישית.",
  },
  {
    slug: "hakosem",
    title: "הפודקאסט של משה זוהר על קלף הקוסם בטארוט",
    date: "2026-12-31",
    durationLabel: "7 דקות בקירוב",
    durationIso: "PT7M",
    cardImage: "assets/podcasts/magician.jpg",
    cardAlt: "קלף הקוסם מחפיסת ריידר וייט",
    audio: "assets/podcasts/hakosem.mp3",
    description:
      "בפרק הראשון משה זוהר מדבר על קלף הקוסם בטארוט, על הכלים שמונחים על השולחן לפניו, על כוח הרצון והיוזמה ועל הדרך להפוך רעיון למעשה. האזינו וגלו מה הקלף הזה מלמד על התחלות חדשות ועל היכולת שלנו ליצור את המציאות במו ידינו.",
  },
];
