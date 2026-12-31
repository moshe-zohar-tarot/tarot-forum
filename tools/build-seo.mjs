// בונה שכבת SEO סטטית לפורום: עמוד לכל קלף, עמוד לכל קטגוריה,
// sitemap.xml, robots.txt ו-llms.txt. הרצה: node tools/build-seo.mjs
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TAROT_CARDS } from "../assets/cards-data.js";
import { LEGAL_PAGES, LEGAL_LINKS, LEGAL_UPDATED, BUSINESS_DETAILS } from "../assets/legal-content.js";
import { PODCAST_SERIES, PODCAST_EPISODES } from "../assets/podcasts-data.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "https://moshe-zohar-tarot.github.io/tarot-forum";
const BRAND = "משה זוהר | פורום הטארוט והמיסטיקה";
const SLOGAN = "המקום שבו הסמלים מקבלים משמעות";
const TODAY = new Date().toISOString().slice(0, 10);
let ARTICLES = [];
try {
  ARTICLES = JSON.parse(await readFile(join(ROOT, "tools", "articles.json"), "utf8"));
} catch { ARTICLES = []; }

const CATEGORIES = [
  { slug: "welcome", name: "קבלת פנים והיכרות", icon: "✿", description: "ברוכים הבאים לקהילה, הציגו את עצמכם והכירו חברים חדשים", long: "זה המקום הראשון להיכנס אליו כשמצטרפים לפורום הטארוט והמיסטיקה של משה זוהר. כאן מציגים את עצמכם, מספרים מה הביא אתכם לעולם הקלפים, ומכירים חברי קהילה ותיקים וחדשים. הצגה קצרה וחמה פותחת דלת לשיחות, לשאלות ולחברויות סביב הטארוט." },
  { slug: "beginners", name: "טארוט למתחילים", icon: "☾", description: "צעדים ראשונים בעולם הטארוט, שאלות בסיס ותרגול מודרך", long: "אזור הלימוד למי שעושה את הצעדים הראשונים עם קלפי הטארוט. כאן שואלים שאלות בסיס בלי חשש, מתרגלים קריאות קצרות, לומדים איך לבחור חפיסה ואיך להתחיל לזכור משמעויות. הקהילה מלווה כל מתחיל בסבלנות ובאהבה." },
  { slug: "cards", forumSlug: "cards-78", name: "לימוד 78 קלפי הטארוט", icon: "✦", description: "משמעות כל הקלפים, סמליות, יסודות ופירושים מעמיקים", long: "לב הפורום ללימוד מעמיק של כל 78 קלפי הטארוט. כאן חוקרים את משמעות הארקנה הגדולה והקטנה, את הסמלים המצוירים על כל קלף, את היסודות ואת הדרך שבה קלף משנה את פירושו לפי מיקומו בפריסה. לכל קלף יש גם עמוד באנציקלופדיית הקלפים של הפורום." },
  { slug: "reversed", forumSlug: "reversed-cards", name: "קלפים הפוכים", icon: "↺", description: "איך לקרוא קלפים הפוכים ומה הם מוסיפים לפריסה", long: "קלף הפוך אינו בהכרח קלף רע. באזור הזה לומדים את הגישות השונות לקריאת קלפים הפוכים, מתי הם מראים חסימה או עיכוב, מתי אנרגיה פנימית ומתי דווקא הקלה. מביאים דוגמאות מפריסות אמיתיות ומפרשים יחד." },
  { slug: "symbols", forumSlug: "symbols-combinations", name: "סמלים וצירופי קלפים", icon: "✧", description: "סמלים חוזרים, צירופים ויחסים בין קלפים בפריסה", long: "הטארוט מדבר בשפת סמלים. כאן עוקבים אחרי סמלים חוזרים כמו מים, הרים, חיות ודמויות, ובוחנים צירופי קלפים שמופיעים יחד ויוצרים משמעות גדולה מסך חלקיה. זה המקום להעמיק בקריאה אינטואיטיבית ובעין שרואה את התמונה כולה." },
  { slug: "spreads", name: "פריסות טארוט", icon: "♆", description: "פריסות מוכרות ומקוריות, שיטות קריאה ופירוש משותף", long: "ממשלושת הקלפים ועד הצלב הקלטי, כאן משתפים פריסות מוכרות ומקוריות, שיטות קריאה ושאלות טובות לפריסה. אפשר להעלות תמונת פריסה ולקבל פירוש משותף מהקהילה, וללמוד איך לבנות פריסה שמתאימה בדיוק לשאלה שלכם." },
  { slug: "love", name: "אהבה ומערכות יחסים", icon: "♥", description: "שאלות ודיונים על אהבה, זוגיות ומערכות יחסים", long: "הלב שואל והקלפים עונים. באזור האהבה ומערכות היחסים דנים בשאלות על זוגיות, רווקות, פרידות וגעגועים, ולומדים לנסח שאלות שמכבדות את כל הצדדים. הפירושים כאן ניתנים ברגישות, בלי הבטחות ובלי שיפוטיות." },
  { slug: "career", forumSlug: "career-money", name: "עבודה קריירה וכספים", icon: "♜", description: "עבודה, פרנסה, עסקים והחלטות כלכליות", long: "שאלות על עבודה, פרנסה, עסקים והחלטות כלכליות מקבלות כאן מקום משלהן. דנים בחיפוש עבודה, בשינוי כיוון מקצועי, בעצמאות ובעסקים, ולומדים אילו קלפים מדברים על שפע, על סבלנות ועל צעד נכון בזמן הנכון." },
  { slug: "yes-no", forumSlug: "spread-help", name: "עזרה בפירוש פריסות", icon: "?", description: "הביאו פריסה וקבלו עזרה בפירוש, כולל שאלות כן ולא", long: "נתקעתם עם פריסה שלא מתחברת? כאן מביאים את הקלפים שיצאו, את השאלה ששאלתם ואת הפירוש שלכם, וחברי הקהילה עוזרים לראות זוויות נוספות. כולל שאלות כן ולא, בחירה בין אפשרויות ופריסות שמבקשות עין נוספת." },
  { slug: "general", forumSlug: "readers", name: "התייעצות בין קוראי טארוט", icon: "☉", description: "התייעצות מקצועית בין קוראי טארוט על קריאות ומקרים", long: "מרחב מקצועי לקוראי טארוט שמבקשים להתייעץ עם עמיתים על קריאות ומקרים, בלי פרטים מזהים של לקוחות. כאן מדברים על אתיקה, על גבולות, על מקרים מורכבים ועל הדרך להמשיך להתפתח כקוראים." },
  { slug: "numerology", name: "נומרולוגיה", icon: "⑦", description: "מספרי גורל, שנה אישית ומשמעות המספרים בחיים", long: "המספרים מספרים סיפור. באזור הנומרולוגיה לומדים על מספר גורל, שנה אישית, מחזורים ומשמעות המספרים שמופיעים בחיים ובקלפים, ומחברים בין חכמת המספרים לבין קריאת הטארוט." },
  { slug: "astrology", name: "אסטרולוגיה", icon: "♇", description: "מפות לידה, מזלות, בתים והשפעות כוכבים", long: "מהכוכבים אל הקלפים. כאן דנים במפות לידה, במזלות ובבתים, בהשפעות כוכבים ובקשר שבין אסטרולוגיה לטארוט, כולל ההתאמות האסטרולוגיות של קלפי הארקנה הגדולה." },
  { slug: "spiritual", forumSlug: "kabbalah-mysticism", name: "קבלה ומיסטיקה", icon: "✶", description: "קבלה, רוחניות, התפתחות אישית וחיבור פנימי", long: "אזור לרוח ולעומק. כאן מדברים על קבלה ומיסטיקה, על עץ החיים והנתיבות, על התפתחות אישית וחיבור פנימי, ועל הדרך שבה הטארוט יכול להיות כלי למסע רוחני ולא רק לתשובות מהירות." },
  { slug: "professional", forumSlug: "tarot-profession", name: "טארוט כמקצוע", icon: "⚖", description: "עבודה עם לקוחות, אתיקה, תמחור ובניית פרקטיקה", long: "למי שקורא בקלפים לפרנסתו או חולם על כך. כאן דנים בעבודה עם לקוחות, באתיקה מקצועית, בתמחור הוגן, בבניית פרקטיקה ובשיווק מכבד, ומשתפים ניסיון מהשטח." },
  { slug: "community", name: "שיחות חופשיות וקהילה", icon: "☕", description: "שיחות חופשיות, אירועים, מפגשים וחיי הקהילה", long: "הסלון של הקהילה. שיחות חופשיות, אירועים ומפגשים, חגיגות קטנות וחיי קהילה, הכול באווירה חמה ומכבדת. כאן מכירים את האנשים שמאחורי הכינויים." },
];

const esc = (s) => String(s ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

const TIKTOK_URL = "https://www.tiktok.com/@themysteriouskai_";
const TIKTOK_CSS = `
.tiktok-icon{flex:none;display:inline-block;vertical-align:middle}
.footer-tiktok{text-align:center;margin:1.1rem 0}
.footer-tiktok a{display:inline-flex;align-items:center;gap:.8rem;padding:.7rem 1.4rem;background:#000;color:#fff;border:2px solid #25F4EE;border-radius:999px;box-shadow:3px 3px 0 #FE2C55,-3px -3px 0 rgba(37,244,238,.55),0 12px 30px rgba(0,0,0,.5);text-decoration:none;transition:filter .15s ease}
.footer-tiktok a:hover{text-decoration:none;filter:brightness(1.15)}
.tiktok-cta-text{display:flex;flex-direction:column;align-items:flex-start;line-height:1.25;text-align:start}
.tiktok-cta-text strong{font-size:1.18rem;font-weight:800;color:#fff}
.tiktok-cta-text small{color:#d8d8e6;font-size:.88rem}
@media (max-width:480px){.footer-tiktok a{width:100%;justify-content:center}.tiktok-cta-text strong{font-size:1.1rem}}
`;
const TIKTOK_FOOTER = `<p class="footer-tiktok"><a href="${TIKTOK_URL}" target="_blank" rel="noopener" aria-label="עקבו אחרי משה זוהר בטיקטוק"><svg class="tiktok-icon" viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="6" fill="#000"/><g fill="none" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4v9.6a3.6 3.6 0 1 1-3.6-3.6c.4 0 .8.1 1.1.2M14.5 4c.4 2.6 2 4.2 4.7 4.7" stroke="#25F4EE" transform="translate(-.8 .5)"/><path d="M14.5 4v9.6a3.6 3.6 0 1 1-3.6-3.6c.4 0 .8.1 1.1.2M14.5 4c.4 2.6 2 4.2 4.7 4.7" stroke="#FE2C55" transform="translate(.8 -.5)"/><path d="M14.5 4v9.6a3.6 3.6 0 1 1-3.6-3.6c.4 0 .8.1 1.1.2M14.5 4c.4 2.6 2 4.2 4.7 4.7" stroke="#fff"/></g></svg><span class="tiktok-cta-text"><strong>עקבו אחריי בטיקטוק</strong><small>קלף יומי, מסרים ופתיחות חיות</small></span></a></p>`;

const CSS = `
*{box-sizing:border-box}
body{margin:0;font-family:"Segoe UI",Arial,sans-serif;background:#0a1030;color:#f3efff;line-height:1.7}
a{color:#e9c979}
.wrap{max-width:860px;margin:0 auto;padding:1.2rem 1rem 3rem}
header.site{border-bottom:1px solid #3a2f6b;background:#0d0a24}
header.site .wrap{padding:.9rem 1rem;display:flex;flex-wrap:wrap;gap:.4rem 1.2rem;align-items:center;justify-content:space-between}
.brand{font-weight:800;color:#e9c979;text-decoration:none;font-size:1.1rem}
nav.top a{margin-inline-start:1rem;text-decoration:none}
h1{color:#fff;line-height:1.3}
h2{color:#e9c979;margin-top:2rem}
.card-img{display:block;width:min(320px,80vw);margin:1.2rem auto;border:3px solid #c9a227;border-radius:14px;box-shadow:0 10px 34px rgba(0,0,0,.55)}
.keywords{display:flex;flex-wrap:wrap;gap:.5rem;list-style:none;padding:0}
.keywords li{background:#241a52;border:1px solid #4a3a8a;border-radius:999px;padding:.15rem .8rem}
.cta{display:inline-block;background:linear-gradient(180deg,#e9c979,#c9a227);color:#2a1a00;font-weight:800;border-radius:999px;padding:.7rem 1.6rem;text-decoration:none;margin:.6rem .3rem}
.cta.ghost{background:transparent;color:#e9c979;border:1px solid #c9a227}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:1rem;margin-top:1rem}
.tile{background:#171140;border:1px solid #3a2f6b;border-radius:14px;padding:1rem;text-align:center;text-decoration:none;color:#f3efff}
.tile img{width:100%;max-width:110px;border-radius:8px;border:2px solid #c9a227}
.tile span{display:block;margin-top:.5rem;font-weight:700}
.credit{color:#b9aede;font-size:.9rem;text-align:center}
footer.site{border-top:1px solid #3a2f6b;color:#b9aede;font-size:.95rem}
.crumb{color:#b9aede;font-size:.95rem}

.brand{display:inline-flex;align-items:center;gap:.55rem}
.brand-logo{width:48px;height:48px;object-fit:contain;flex:none}
.footer-logo{text-align:center;margin:0 0 1rem}
.footer-logo a{display:inline-block}
.footer-logo img{width:min(320px,82vw);height:auto;object-fit:contain}
@media(max-width:640px){.brand-logo{width:42px;height:42px}.brand{font-size:1rem}}
${TIKTOK_CSS}`;

const SECURITY_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self' data: https://upload.wikimedia.org https://*.supabase.co; object-src 'none'; base-uri 'self'; form-action 'none'; upgrade-insecure-requests">
<meta name="referrer" content="strict-origin-when-cross-origin">`;

function page({ title, description, canonical, image, jsonLd, body }) {
  return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${SECURITY_META}
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index, follow">
<link rel="icon" type="image/png" sizes="192x192" href="../assets/favicon.png?v=43">
<link rel="apple-touch-icon" sizes="192x192" href="../assets/favicon.png?v=43">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="${esc(BRAND)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:locale" content="he_IL">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(image)}">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
<style>${CSS}</style>
</head>
<body>
<header class="site"><div class="wrap">
<a class="brand" href="../" aria-label="משה זוהר, מעבר לדף הבית"><img class="brand-logo" src="../assets/logo-icon.png?v=43" alt="לוגו משה זוהר, מונוגרם האות מ עם ירח וכוכבים" width="256" height="256"><span>${esc(BRAND)}</span></a>
<nav class="top">
<a href="../">בית</a>
<a href="../blog/">בלוג מאמרים</a>
<a href="../cards/">אנציקלופדיית הקלפים</a>
<a href="../categories/">קטגוריות הפורום</a>
<a href="../#/contact">יצירת קשר</a>
</nav>
</div></header>
<main class="wrap">
${body}
</main>
<footer class="site"><div class="wrap">
<p class="footer-logo"><a href="../" aria-label="משה זוהר, מעבר לדף הבית"><img src="../assets/logo-horizontal.png?v=43" alt="לוגו משה זוהר, Tarot and Mysticism" width="1200" height="480" loading="lazy"></a></p>
<p><strong>${esc(BRAND)}</strong><br>${esc(SLOGAN)}. התוכן בפורום הוא דעות המשתמשים ואינו תחליף לייעוץ מקצועי.</p>
<p><a href="../privacy.html">מדיניות פרטיות</a> · <a href="../terms.html">תקנון</a> · <a href="../accessibility.html">הצהרת נגישות</a> · <a href="../cookies.html">מדיניות עוגיות</a> · <a href="../business.html">פרטי העסק</a> · <a href="../copyright.html">זכויות יוצרים</a></p>
<p><a href="../">לפורום</a> · <a href="../cards/">אנציקלופדיית 78 הקלפים</a> · <a href="../categories/">כל הקטגוריות</a> · <a href="https://wa.me/972522395321">וואטסאפ עם משה זוהר</a></p>
${TIKTOK_FOOTER}
</div></footer>
</body>
</html>
`;
}

const org = {
  "@type": "Organization",
  name: BRAND,
  url: BASE + "/",
  founder: { "@type": "Person", name: "משה זוהר" },
};

function cardPage(card, i) {
  const canonical = `${BASE}/cards/${card.id}.html`;
  const title = `קלף ${card.name} בטארוט | משמעות ישרה והפוכה | ${BRAND}`;
  const description = clip(
    `משמעות קלף ${card.name} (${card.suit}) בטארוט: ${card.keywords.join(", ")}. ${card.upright}`,
    300,
  );
  const related = TAROT_CARDS.filter((c, j) => c.suit === card.suit && j !== i).slice(0, 4);
  const prev = TAROT_CARDS[(i - 1 + TAROT_CARDS.length) % TAROT_CARDS.length];
  const next = TAROT_CARDS[(i + 1) % TAROT_CARDS.length];
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: `קלף ${card.name} בטארוט`,
      description,
      image: card.image,
      inLanguage: "he",
      author: { "@type": "Person", name: "משה זוהר" },
      publisher: org,
      mainEntityOfPage: canonical,
      about: { "@type": "Thing", name: `קלף ${card.name}` },
      keywords: card.keywords.join(", "),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "בית", item: BASE + "/" },
        { "@type": "ListItem", position: 2, name: "אנציקלופדיית הקלפים", item: BASE + "/cards/" },
        { "@type": "ListItem", position: 3, name: `קלף ${card.name}`, item: canonical },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: `מה משמעות קלף ${card.name} בטארוט?`,
          acceptedAnswer: { "@type": "Answer", text: card.upright },
        },
        {
          "@type": "Question",
          name: `מה משמעות קלף ${card.name} הפוך?`,
          acceptedAnswer: { "@type": "Answer", text: card.reversed },
        },
      ],
    },
  ];
  const body = `
<p class="crumb"><a href="../">בית</a> · <a href="./">אנציקלופדיית הקלפים</a> · קלף ${esc(card.name)}</p>
<h1>קלף ${esc(card.name)} בטארוט</h1>
<p>${esc(card.suit)} · מספר ${esc(card.number)} בחפיסת ריידר וייט</p>
<img class="card-img" src="${esc(card.image)}" alt="קלף ${esc(card.name)} מחפיסת ריידר וייט" width="500" height="857" loading="lazy">
<p class="credit">איור מקורי של פמלה קולמן סמית מחפיסת ריידר וייט משנת 1909, נחלת הכלל, מקור ויקישיתוף</p>
<h2>מילות מפתח</h2>
<ul class="keywords">${card.keywords.map((k) => `<li>${esc(k)}</li>`).join("")}</ul>
<h2>משמעות ישרה של קלף ${esc(card.name)}</h2>
<p>${esc(card.upright)}</p>
<h2>משמעות הפוכה של קלף ${esc(card.name)}</h2>
<p>${esc(card.reversed)}</p>
<h2>סמלים בקלף</h2>
<p>${esc(card.symbols)}</p>
<p>
<a class="cta" href="../#/card/${card.id}">לדיון על הקלף בפורום</a>
<a class="cta ghost" href="../#/category/cards-78">לימוד 78 הקלפים</a>
<a class="cta ghost" href="../#/contact">יצירת קשר עם משה זוהר</a>
</p>
<h2>קלפים קשורים מאותה סדרה</h2>
<div class="grid">
${related.map((c) => `<a class="tile" href="${c.id}.html"><img src="${esc(c.image)}" alt="קלף ${esc(c.name)} מחפיסת ריידר וייט" loading="lazy"><span>קלף ${esc(c.name)}</span></a>`).join("\n")}
</div>
<p><a href="${prev.id}.html">הקלף הקודם: ${esc(prev.name)}</a> · <a href="${next.id}.html">הקלף הבא: ${esc(next.name)}</a> · <a href="./">כל 78 הקלפים</a></p>`;
  return page({ title, description, canonical, image: card.image, jsonLd, body });
}

function categoryPage(cat) {
  const canonical = `${BASE}/categories/${cat.slug}.html`;
  const title = `${cat.name} | ${BRAND}`;
  const description = clip(`${cat.name} בפורום הטארוט והמיסטיקה של משה זוהר. ${cat.description}. ${SLOGAN}.`, 300);
  const others = CATEGORIES.filter((c) => c.slug !== cat.slug);
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: cat.name,
      description,
      url: canonical,
      inLanguage: "he",
      isPartOf: { "@type": "WebSite", name: BRAND, url: BASE + "/" },
      publisher: org,
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "בית", item: BASE + "/" },
        { "@type": "ListItem", position: 2, name: "קטגוריות הפורום", item: BASE + "/categories/" },
        { "@type": "ListItem", position: 3, name: cat.name, item: canonical },
      ],
    },
  ];
  const body = `
<p class="crumb"><a href="../">בית</a> · <a href="./">קטגוריות הפורום</a> · ${esc(cat.name)}</p>
<h1>${esc(cat.icon)} ${esc(cat.name)}</h1>
<p>${esc(cat.long)}</p>
<p>
<a class="cta" href="../#/category/${cat.forumSlug || cat.slug}">לדיונים בקטגוריית ${esc(cat.name)}</a>
<a class="cta ghost" href="../#/new">פתיחת דיון חדש</a>
</p>
<h2>עוד קטגוריות בפורום</h2>
<div class="grid">
${others.map((c) => `<a class="tile" href="${c.slug}.html"><span>${esc(c.icon)} ${esc(c.name)}</span></a>`).join("\n")}
</div>
<p><a href="../cards/">אנציקלופדיית 78 הקלפים</a> · <a href="../">חזרה לפורום</a></p>`;
  return page({
    title, description, canonical,
    image: `${BASE}/assets/og-image.jpg`,
    jsonLd, body,
  });
}

function cardsIndex() {
  const canonical = `${BASE}/cards/`;
  const title = `אנציקלופדיית 78 קלפי הטארוט | משמעות כל הקלפים | ${BRAND}`;
  const description = "אנציקלופדיית 78 קלפי הטארוט בעברית: משמעות ישרה והפוכה, סמלים ומילות מפתח לכל קלף, עם התמונה המקורית מחפיסת ריידר וייט.";
  const suits = [...new Set(TAROT_CARDS.map((c) => c.suit))];
  const body = `
<p class="crumb"><a href="../">בית</a> · אנציקלופדיית הקלפים</p>
<h1>אנציקלופדיית 78 קלפי הטארוט</h1>
<p>${esc(description)} לחצו על קלף כדי לקרוא את משמעותו ולהצטרף לדיון עליו בפורום.</p>
${suits.map((suit) => `
<h2>${esc(suit)}</h2>
<div class="grid">
${TAROT_CARDS.filter((c) => c.suit === suit).map((c) => `<a class="tile" href="${c.id}.html"><img src="${esc(c.image)}" alt="קלף ${esc(c.name)} מחפיסת ריידר וייט" loading="lazy"><span>קלף ${esc(c.name)}</span></a>`).join("\n")}
</div>`).join("\n")}`;
  return page({
    title, description, canonical,
    image: `${BASE}/assets/og-image.jpg`,
    jsonLd: [{
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "אנציקלופדיית 78 קלפי הטארוט",
      description, url: canonical, inLanguage: "he", publisher: org,
      hasPart: TAROT_CARDS.map((c) => ({ "@type": "Article", name: `קלף ${c.name}`, url: `${BASE}/cards/${c.id}.html` })),
    }],
    body,
  });
}

function categoriesIndex() {
  const canonical = `${BASE}/categories/`;
  const title = `קטגוריות הפורום | ${BRAND}`;
  const description = "כל קטגוריות פורום הטארוט והמיסטיקה של משה זוהר: לימוד הקלפים, פריסות, אהבה ויחסים, קריירה, נומרולוגיה, אסטרולוגיה, קבלה ועוד.";
  const body = `
<p class="crumb"><a href="../">בית</a> · קטגוריות הפורום</p>
<h1>קטגוריות הפורום</h1>
<p>${esc(description)}</p>
<div class="grid">
${CATEGORIES.map((c) => `<a class="tile" href="${c.slug}.html"><span>${esc(c.icon)} ${esc(c.name)}</span></a>`).join("\n")}
</div>
<p><a class="cta" href="../">לפורום</a> <a class="cta ghost" href="../cards/">אנציקלופדיית הקלפים</a></p>`;
  return page({
    title, description, canonical,
    image: `${BASE}/assets/og-image.jpg`,
    jsonLd: [{
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "קטגוריות הפורום",
      description, url: canonical, inLanguage: "he", publisher: org,
    }],
    body,
  });
}

await mkdir(join(ROOT, "cards"), { recursive: true });
await mkdir(join(ROOT, "categories"), { recursive: true });

for (const [i, card] of TAROT_CARDS.entries()) {
  await writeFile(join(ROOT, "cards", `${card.id}.html`), cardPage(card, i));
}
await writeFile(join(ROOT, "cards", "index.html"), cardsIndex());
for (const cat of CATEGORIES) {
  await writeFile(join(ROOT, "categories", `${cat.slug}.html`), categoryPage(cat));
}
await writeFile(join(ROOT, "categories", "index.html"), categoriesIndex());


function legalPage(pageData) {
  const canonical = `${BASE}/${pageData.file}`;
  const body = `
<p class="crumb"><a href="./">בית</a> · ${esc(pageData.title)}</p>
<p>עודכן לאחרונה: ${esc(LEGAL_UPDATED)}</p>
<h1>${esc(pageData.title)}</h1>
<p>${esc(pageData.intro)}</p>
<aside style="border:2px solid #ffd60a;background:#3a2d00;color:#fff;padding:1rem;border-radius:14px"><strong>להשלמה:</strong> ${esc(BUSINESS_DETAILS.missing)}</aside>
${pageData.sections.map((sec) => `<section><h2>${esc(sec.h)}</h2>${(sec.ps || []).map((t) => `<p>${esc(t)}</p>`).join("")}${sec.lis ? `<ul>${sec.lis.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}</section>`).join("\n")}
<nav aria-label="מסמכים משפטיים ונגישות"><p>${LEGAL_LINKS.map(([slug,label]) => `<a href="${LEGAL_PAGES[slug].file}">${esc(label)}</a>`).join(" · ")} · <a href="./#/contact">יצירת קשר</a></p></nav>
<p>משה זוהר, נומרולוגיה וטארוט, חדרה. טלפון ווואטסאפ <a href="tel:+972522395321">0522395321</a>. דואר אלקטרוני <a href="mailto:${BUSINESS_DETAILS.email}">${BUSINESS_DETAILS.email}</a>.</p>`;
  const html = page({
    title: `${pageData.title} | ${BRAND}`,
    description: pageData.description,
    canonical,
    image: `${BASE}/assets/og-image.jpg`,
    jsonLd: [{ "@context":"https://schema.org", "@type":"WebPage", name:pageData.title, description:pageData.description, url:canonical, inLanguage:"he", publisher:org }],
    body,
  });
  return html.replaceAll('href="../', 'href="./').replaceAll('src="../', 'src="./').replace('href="./#/contact"', 'href="./#/contact"');
}
for (const pageData of Object.values(LEGAL_PAGES)) {
  await writeFile(join(ROOT, pageData.file), legalPage(pageData));
}

// דף טארוט SOS סטטי למנועי חיפוש.
{
  const canonical = BASE + "/tarot-sos.html";
  const modes = [
    ["פריסת טארוט 3 קלפים", "חושבים על שאלה או נושא שמעסיק אתכם ושולפים שלושה קלפים מחפיסת ריידר וייט, בעבר הווה ועתיד או במצב אתגר והכוונה. לכל קלף פירוש מפורט, ובסיום פירוש משולב של שלושת הקלפים כמסר אחד."],
    ["מסר מקלף אחד", "לחיצה אחת על החפיסה ושליפת קלף אחד עם מסר אישי, פירוש סמלי והכוונה להמשך הדרך. מתאים לרגע שבו צריך כיוון אחד ברור."],
    ["שאלות ותשובות כן או לא", "מנסחים שאלה ממוקדת, שולפים קלף אחד ומקבלים תשובה של כן, לא או תשובה לא חד משמעית, עם הסבר מלא לפי משמעות הקלף והסמלים שעליו."],
    ["מסר שבועי", "קלף מרכזי אחד שמלווה את השבוע הקרוב, עם פירוש והכוונה מעשית. המסר מתעדכן אוטומטית אחת לשבוע וזהה לכל הגולשים."],
    ["קלף יומי", "קלף טארוט יומי מתחלף עם תמונת הקלף המקורית, משמעותו, המסר שלו והכוונה ליום. כל הגולשים מקבלים את אותו קלף באותו יום."],
  ];
  const body = `
<p class="crumb"><a href="./">בית</a> · טארוט SOS</p>
<h1>טארוט SOS, מרכז פריסות טארוט אונליין</h1>
<p>ברוכים הבאים למרכז הפריסות של משה זוהר. כאן אפשר לבצע פריסות טארוט ממוחשבות ולקבל מסרים ופירושים באופן אוטומטי, בחינם וללא צורך בפנייה לייעוץ אישי. כל שליפה מערבבת את כל 78 קלפי חפיסת ריידר וייט, כולל קלפים זקופים והפוכים, וכל פירוש משלב את משמעות הקלף, הסמלים שמצוירים עליו והמיקום שלו בפריסה.</p>
<p><a class="cta" href="./#/tarot-sos">כניסה למרכז הפריסות</a> <a class="cta ghost" href="https://wa.me/972522395321" target="_blank" rel="noopener">ייעוץ אישי עם משה בוואטסאפ</a></p>
${modes.map(([t, d]) => `<section><h2>${t}</h2><p>${d}</p></section>`).join("\n")}
<h2>איך מקבלים פירוש מעמיק יותר</h2>
<p>הפריסות האוטומטיות נותנות כיוון ומסר, אבל שאלה אישית עמוקה ראויה לקריאה אישית. משה זוהר, נומרולוג וקורא טארוט מחדרה, מלווה אנשים בצמתי אהבה וזוגיות, עבודה וכסף והתפתחות אישית. אפשר לפנות אליו בוואטסאפ במספר 0522395321 או דרך <a href="./#/contact">טופס יצירת הקשר</a>, וללמוד את משמעות כל הקלפים ב<a href="cards/">אנציקלופדיית 78 הקלפים</a>.</p>
<p>הפריסות הן כלי להכוונה ולהתבוננות ואינן תחליף לייעוץ אישי, רפואי, נפשי או משפטי.</p>`;
  const html = page({
    title: `טארוט SOS, מרכז פריסות טארוט אונליין | ${BRAND}`,
    description: "פריסות טארוט אונליין בחינם עם חפיסת ריידר וייט מלאה: פריסת 3 קלפים, מסר מקלף אחד, שאלות כן ולא, מסר שבועי וקלף יומי, עם פירושים מפורטים בעברית.",
    canonical,
    image: `${BASE}/assets/og-image.jpg`,
    jsonLd: [
      { "@context":"https://schema.org", "@type":"WebApplication", name:"טארוט SOS, מרכז פריסות טארוט אונליין", url:canonical, applicationCategory:"EntertainmentApplication", inLanguage:"he", offers:{ "@type":"Offer", price:"0", priceCurrency:"ILS" }, publisher:org },
      { "@context":"https://schema.org", "@type":"BreadcrumbList", itemListElement:[{ "@type":"ListItem", position:1, name:"בית", item:BASE + "/" }, { "@type":"ListItem", position:2, name:"טארוט SOS", item:canonical }] },
    ],
    body,
  });
  await writeFile(join(ROOT, "tarot-sos.html"), html.replaceAll('href="../', 'href="./').replaceAll('src="../', 'src="./'));
}

// דף עיסוי אנרגטי סטטי למנועי חיפוש.
{
  const canonical = BASE + "/energy-massage.html";
  const faqs = [
    ["מהו עיסוי אנרגטי?", "עיסוי אנרגטי משלב מגע מרגיע, שמנים, נשימה ועבודה אנרגטית עדינה, במטרה ליצור מרחב של הרפיה ושקט שבו הגוף והנפש יכולות להרפות ממתח שהצטבר."],
    ["למי מיועד הטיפול?", "הוא עשוי להתאים לך אם את מרגישה עומס, מתח בשרירים, עייפות רגשית או צורך בזמן של שקט ואיזון. לפני הטיפול נשוחח בקצרה ונתאים את העוצמה והקצב למצבך האישי."],
    ["האם העיסוי מחליף טיפול רפואי או נפשי?", "לא. עיסוי אנרגטי הוא טיפול תומך להרפיה ולאיזון ואינו תחליף לטיפול רפואי, פסיכולוגי או פסיכיאטרי, ואינו מבטיח ריפוי של דיכאון, חרדות או מחלות."],
    ["איך מתאמים טיפול?", "אם את אישה, שלחי הודעת וואטסאפ למשה זוהר במספר 0522395321 ונתאם מועד. את יכולה לשאול שאלות לפני התיאום ולקבל הסבר מלא על מהלך הטיפול."],
  ];
  const benefits = ["הפחתת מתחים ולחצים", "הרגעה נפשית ורגשית", "שלווה ואיזון פנימי", "התמודדות עם עומס רגשי", "הקלה בתחושת מתח בשרירים ובגוף", "שחרור תחושת חסימה וכבדות", "חיוניות, רוגע ואיזון כללי"];
  const body = `
<p class="crumb"><a href="./">בית</a> · עיסוי אנרגטי</p>
<h1>עיסוי אנרגטי לנשים בלבד</h1>
<p>מרחב שקט ומכבד שבו את יכולה להרפות, לנשום ולהעניק לעצמך רגע של שלווה. אצל משה זוהר תמצאי עיסוי אנרגטי המשלב טיפול במגע, שמנים, הרפיה ועבודה אנרגטית עדינה, כעיסוי להפגת מתחים וכעיסוי להרפיה, לשחרור מתחים בגוף ולאיזון אנרגטי.</p>
<p><a class="cta" href="https://wa.me/972522395321?text=${encodeURIComponent("שלום משה, אני אישה ואני רוצה לתאם טיפול עיסוי אנרגטי. אשמח לפרטים על מועד פנוי.")}" target="_blank" rel="noopener">תיאום טיפול בוואטסאפ</a> <a class="cta ghost" href="./#/energy-massage">לעמוד הטיפול בפורום</a></p>
<img class="card-img" style="width:min(760px,100%)" src="https://upload.wikimedia.org/wikipedia/commons/a/a7/Spa_oils.jpg" alt="שמני עיסוי וספא באווירה רגועה" loading="lazy">
<p class="credit">שמנים ואווירת ספא, תמונה מוויקישיתוף</p>
<h2>פרטי השירות</h2>
<p>הטיפול מתקיים באווירה פרטית, רגועה ומכבדת.</p>
<h2>מהו טיפול אנרגטי במגע</h2>
<p>הגוף זוכר הכול. לחץ, דאגות, חוסר שינה ורגשות שלא קיבלו מקום נאספים בכתפיים, בגב ובנשימה. טיפול אנרגטי במגע הוא הזמנה לעצור: עיסוי להרפיה עם שמנים וקצב איטי, לצד עבודה אנרגטית עדינה שמכוונת לאיזון אנרגטי ולתחושת זרימה וחיוניות. המגע קשוב ומתאים את עצמו לגוף שלך, לעוצמה שנוחה לך ולמצב הרגשי שאיתו הגעת.</p>
<h2>איך מתבצע הטיפול</h2>
<p>הטיפול נפתח בשיחה קצרה על מה שמעסיק אותך, היכן מורגש המתח ומה הגבולות שלך. באווירה של אור רך וריח נעים מתחיל העיסוי בשמנים בתנועות ארוכות ומרגיעות, עם רגעי מגע אנרגטי שקט ונשימה מודעת, בכבוד מלא לפרטיות ולנוחות. בסיום הקצב מאט כדי להטמיע את תחושת הרוגע, ומומלץ לך לשתות מים ולנוח מעט.</p>
<h2>במה הטיפול עשוי לסייע</h2>
<ul>${benefits.map((b) => `<li>${b}, בניסוח זהיר: הטיפול עשוי לסייע ותומך בהרפיה, והחוויה אישית ומשתנה מאישה לאישה.</li>`).join("")}</ul>
<img class="card-img" style="width:min(760px,100%)" src="https://upload.wikimedia.org/wikipedia/commons/c/ce/Massage-hand-2.jpg" alt="מגע עדין ביד במהלך עיסוי מרגיע" loading="lazy">
<p class="credit">מגע קשוב ומרגיע, תמונה מוויקישיתוף, Lubyanka, רישיון CC BY-SA 3.0</p>
<h2>אווירת הטיפול</h2>
<img class="card-img" style="width:min(760px,100%)" src="https://upload.wikimedia.org/wikipedia/commons/thumb/7/7f/Massage_at_Emotions_Spa.jpg/960px-Massage_at_Emotions_Spa.jpg" alt="אישה במהלך עיסוי מרגיע באווירת ספא" loading="lazy">
<p class="credit">רגע של הרפיה עמוקה, תמונה מוויקישיתוף, Alvinategyeka</p>
<img class="card-img" style="width:min(760px,100%)" src="https://upload.wikimedia.org/wikipedia/commons/thumb/f/f5/RELAXATION.jpg/960px-RELAXATION.jpg" alt="חדר טיפול רגוע ומזמין להרפיה" loading="lazy">
<p class="credit">מרחב שקט ומכבד, תמונה מוויקישיתוף, Alvinategyeka</p>
<img class="card-img" style="width:min(760px,100%)" src="https://upload.wikimedia.org/wikipedia/commons/thumb/a/ad/Bathtub_Bath_Feet_Relax.jpg/500px-Bathtub_Bath_Feet_Relax.jpg" alt="אמבט מרגיע עם נר ופרח באווירה שלווה" loading="lazy">
<p class="credit">נר, מים ושלווה, תמונה מוויקישיתוף, Galus24, רישיון CC BY</p>
<img class="card-img" style="width:min(760px,100%)" src="https://upload.wikimedia.org/wikipedia/commons/6/62/Essential_oil_kit.jpg" alt="ערכת שמנים אתריים לטיפול והרפיה" loading="lazy">
<p class="credit">שמנים אתריים, תמונה מוויקישיתוף, Vanilla and lace, רישיון CC BY 2.0</p>
<h2>הבהרה חשובה</h2>
<p>העיסוי האנרגטי הוא טיפול תומך להרפיה, לשלווה ולאיזון. הוא אינו תחליף לטיפול רפואי או נפשי, ואינו מבטיח ריפוי של דיכאון, חרדות או מחלות נפשיות או גופניות. במצב של כאב מתמשך, חרדה משמעותית או דכדוך עמוק חשוב לפנות גם לאיש מקצוע מוסמך.</p>
<h2>שאלות ותשובות על עיסוי אנרגטי</h2>
${faqs.map(([q, a]) => `<h3>${q}</h3><p>${a}</p>`).join("\n")}
<h2>תיאום טיפול</h2>
<p>מוכנה לרגע של שקט אמיתי? אם את אישה, שלחי הודעה למשה זוהר בוואטסאפ במספר 0522395321, או דרך <a href="./#/contact">טופס יצירת הקשר</a>, ונתאם מועד שמתאים לך.</p>
<p><strong>השירות מיועד לנשים בלבד.</strong></p>`;
  const html = page({
    title: `עיסוי אנרגטי לנשים בלבד | טיפול במגע ואנרגיה | ${BRAND}`,
    description: "עיסוי אנרגטי לנשים בלבד אצל משה זוהר: טיפול אנרגטי וטיפול במגע עם שמנים והרפיה, עיסוי להפגת מתחים, שחרור מתחים בגוף ואיזון אנרגטי. אין אפשרות להזמין טיפול לגברים. תיאום בוואטסאפ.",
    canonical,
    image: "https://upload.wikimedia.org/wikipedia/commons/a/a7/Spa_oils.jpg",
    jsonLd: [
      { "@context":"https://schema.org", "@type":"Service", name:"עיסוי אנרגטי לנשים בלבד וטיפול באמצעות מגע ואנרגיה", serviceType:"עיסוי אנרגטי לנשים, טיפול אנרגטי, טיפול במגע", description:"שירות לנשים בלבד. עיסוי להפגת מתחים ולהרפיה, שחרור מתחים בגוף ואיזון אנרגטי, עם מגע, שמנים ועבודה אנרגטית עדינה. אין אפשרות להזמין טיפול לגברים.", audience:{ "@type":"PeopleAudience", suggestedGender:"female" }, provider:{ "@type":"Person", name:"משה זוהר" }, areaServed:"חדרה והסביבה", url:canonical, inLanguage:"he" },
      { "@context":"https://schema.org", "@type":"FAQPage", mainEntity:faqs.map(([q,a]) => ({ "@type":"Question", name:q, acceptedAnswer:{ "@type":"Answer", text:a } })) },
      { "@context":"https://schema.org", "@type":"BreadcrumbList", itemListElement:[{ "@type":"ListItem", position:1, name:"בית", item:BASE + "/" }, { "@type":"ListItem", position:2, name:"עיסוי אנרגטי לנשים בלבד", item:canonical }] },
    ],
    body,
  });
  await writeFile(join(ROOT, "energy-massage.html"), html.replaceAll('href="../', 'href="./').replaceAll('src="../', 'src="./'));
}


// דף פודקאסים סטטי למנועי חיפוש. הפרקים מגיעים מ assets/podcasts-data.js,
// כך שפרק חדש שם נכנס לכאן, ל sitemap ול llms בבנייה הבאה.
{
  const canonical = BASE + "/podcasts.html";
  const waText = encodeURIComponent("שלום משה, האזנתי לפודקאסט שלך ואשמח להכוונה אישית בטארוט.");
  const dateLabel = (iso) => {
    const [y, m, d] = String(iso || "").split("-");
    return y && m && d ? `${d}.${m}.${y}` : "";
  };
  const episodeHtml = (ep) => {
    const epUrl = canonical + "#" + ep.slug;
    const shareText = encodeURIComponent(ep.title + ". " + epUrl);
    return `
<section class="podcast-episode" id="${esc(ep.slug)}">
<h2>${esc(ep.title)}</h2>
<p class="podcast-meta">תאריך הפרק: <time datetime="${esc(ep.date)}">${esc(dateLabel(ep.date))}</time>${ep.durationLabel ? ` · משך האזנה: ${esc(ep.durationLabel)}` : ""}</p>
<img class="card-img podcast-img" src="./${esc(ep.cardImage)}" alt="${esc(ep.cardAlt || ep.title)}" loading="lazy">
<p class="credit">איור מקורי של פמלה קולמן סמית מחפיסת ריידר וייט משנת 1909, נחלת הכלל</p>
<p>${esc(ep.description)}</p>
<audio class="podcast-audio" controls preload="metadata" src="./${esc(ep.audio)}" aria-label="נגן האזנה לפרק ${esc(ep.title)}">הדפדפן שלכם אינו תומך בנגן אודיו. אפשר להוריד את הפרק בקישור הבא: <a href="./${esc(ep.audio)}">הורדת הפרק</a></audio>
<p><a class="cta" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">דברו עם משה בוואטסאפ 0522395321</a></p>
<section class="article-share" aria-label="שיתוף הפרק">
<h3>אהבתם את הפרק? שתפו עם חברים</h3>
<div class="share-buttons">
<a class="share-btn share-wa" href="https://wa.me/?text=${shareText}" target="_blank" rel="noopener" aria-label="שיתוף הפרק בוואטסאפ">וואטסאפ</a>
<a class="share-btn share-fb" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(epUrl)}" target="_blank" rel="noopener" aria-label="שיתוף הפרק בפייסבוק">פייסבוק</a>
<a class="share-btn share-tg" href="https://t.me/share/url?url=${encodeURIComponent(epUrl)}&text=${encodeURIComponent(ep.title)}" target="_blank" rel="noopener" aria-label="שיתוף הפרק בטלגרם">טלגרם</a>
<button type="button" class="share-btn share-copy" data-copy-link="${esc(epUrl)}">העתקת קישור</button>
<button type="button" class="share-btn share-native" data-native-share="${esc(epUrl)}" data-share-title="${esc(ep.title)}" data-share-text="${esc(ep.title)}" hidden>שיתוף מהטלפון</button>
</div>
<p class="share-status" data-share-status role="status" aria-live="polite"></p>
</section>
</section>`;
  };
  const body = `
<p class="crumb"><a href="./">בית</a> · פודקאסים</p>
<h1>פודקאסים</h1>
<p>${esc(PODCAST_SERIES.description)}</p>
<p>בחרו פרק, לחצו על כפתור ההפעלה בנגן והאזינו. פרקים חדשים מתווספים כאן בהמשך, וכל פרק מלווה בתמונת הקלף המקורית מחפיסת ריידר וייט. אפשר להאזין גם בדף <a href="./#/podcasts">הפודקאסים בפורום</a>.</p>
<p><a class="cta" href="./#/podcasts">לדף הפודקאסים בפורום</a> <a class="cta ghost" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">הכוונה אישית עם משה בוואטסאפ</a></p>
${PODCAST_EPISODES.map(episodeHtml).join("\n")}
<h2>רוצים הכוונה אישית מהקלפים?</h2>
<p>הפודקאסט נותן כיוון ומסר, אבל שאלה אישית עמוקה ראויה לקריאה אישית. משה זוהר, נומרולוג וקורא טארוט מחדרה, מלווה אנשים בצמתי אהבה וזוגיות, עבודה וכסף והתפתחות אישית. אפשר לפנות אליו בוואטסאפ במספר 0522395321 או דרך <a href="./#/contact">טופס יצירת הקשר</a>, וללמוד את משמעות כל הקלפים ב<a href="cards/">אנציקלופדיית 78 הקלפים</a>.</p>`;
  const podcastCss = `
.podcast-episode{background:#171140;border:1px solid #3a2f6b;border-radius:16px;padding:1.2rem;margin:1.4rem 0}
.podcast-episode h2{margin-top:.2rem}
.podcast-meta{color:#b9aede;font-weight:700}
.podcast-img{width:min(260px,78vw)}
.podcast-audio{display:block;width:100%;margin:1rem 0}
.article-share{margin:1.2rem 0;padding:1.4rem 1rem;text-align:center;background:linear-gradient(180deg,#221254,#0d0a24);border:1px solid #c9a227;border-radius:14px}
.article-share h3{margin:0 0 .8rem;color:#e9c979}
.share-buttons{display:flex;flex-wrap:wrap;gap:.6rem;justify-content:center}
.share-btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:.7rem 1.3rem;border:0;border-radius:999px;font:inherit;font-weight:800;text-decoration:none;cursor:pointer;color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.35)}
.share-btn:hover{filter:brightness(1.1);text-decoration:none}
.share-btn:active{transform:scale(.97)}
.share-wa{background:#25d366;color:#06281a}
.share-fb{background:#1877f2}
.share-tg{background:#229ed9}
.share-copy{background:#3a2f6b;color:#e9c979;border:1px solid #c9a227}
.share-native{background:linear-gradient(180deg,#e9c979,#c9a227);color:#2a1a00}
.share-status{min-height:1.4em;margin:.8rem 0 0;color:#e9c979;font-weight:700}
@media (max-width:480px){.share-btn{flex:1 1 42%}}
`;
  const html = page({
    title: `פודקאסים | הפודקאסים של משה זוהר על קלפי הטארוט | ${BRAND}`,
    description: PODCAST_SERIES.description,
    canonical,
    image: PODCAST_EPISODES[0] ? `${BASE}/${PODCAST_EPISODES[0].cardImage}` : `${BASE}/assets/og-image.jpg`,
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "PodcastSeries",
        name: PODCAST_SERIES.title,
        description: PODCAST_SERIES.description,
        url: canonical,
        inLanguage: "he",
        author: { "@type": "Person", name: "משה זוהר" },
        publisher: org,
        webFeed: canonical,
        episode: PODCAST_EPISODES.map((ep) => ({
          "@type": "PodcastEpisode",
          name: ep.title,
          description: ep.description,
          datePublished: ep.date,
          timeRequired: ep.durationIso,
          inLanguage: "he",
          url: canonical + "#" + ep.slug,
          image: `${BASE}/${ep.cardImage}`,
          associatedMedia: { "@type": "MediaObject", contentUrl: `${BASE}/${ep.audio}`, encodingFormat: "audio/mpeg" },
          partOfSeries: { "@type": "PodcastSeries", name: PODCAST_SERIES.title, url: canonical },
        })),
      },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "בית", item: BASE + "/" },
        { "@type": "ListItem", position: 2, name: "פודקאסים", item: canonical },
      ] },
    ],
    body,
  });
  const fixed = html
    .replaceAll('href="../', 'href="./')
    .replaceAll('src="../', 'src="./')
    .replaceAll("?v=43", "?v=50")
    .replace("script-src 'none'", "script-src 'self'; media-src 'self'")
    .replace("</style>", podcastCss + "</style>")
    .replace("</body>", '<script src="./assets/share.js?v=50" defer></script>\n</body>');
  await writeFile(join(ROOT, "podcasts.html"), fixed);
}

const urls = [
  { loc: BASE + "/", freq: "daily", pri: "1.0" },
  { loc: BASE + "/cards/", freq: "weekly", pri: "0.9" },
  { loc: BASE + "/categories/", freq: "weekly", pri: "0.9" },
  { loc: BASE + "/numerology.html", freq: "weekly", pri: "0.9" },
  { loc: BASE + "/about.html", freq: "monthly", pri: "0.8" },
  { loc: BASE + "/horoscope.html", freq: "daily", pri: "0.9" },
  { loc: BASE + "/birth-chart.html", freq: "weekly", pri: "0.9" },
  { loc: BASE + "/tarot-sos.html", freq: "daily", pri: "0.9" },
  { loc: BASE + "/love-return.html", freq: "weekly", pri: "0.9" },
  { loc: BASE + "/energy-massage.html", freq: "weekly", pri: "0.9" },
  { loc: BASE + "/podcasts.html", freq: "daily", pri: "0.9" },
  ...Object.values(LEGAL_PAGES).map((pageData) => ({ loc: `${BASE}/${pageData.file}`, freq: "monthly", pri: "0.6" })),
  ...TAROT_CARDS.map((c) => ({ loc: `${BASE}/cards/${c.id}.html`, freq: "monthly", pri: "0.8" })),
  ...CATEGORIES.map((c) => ({ loc: `${BASE}/categories/${c.slug}.html`, freq: "weekly", pri: "0.8" })),
  ...(ARTICLES.length ? [
    { loc: BASE + "/blog/", freq: "weekly", pri: "0.9" },
    ...ARTICLES.map((a) => ({ loc: `${BASE}/blog/${a.slug}.html`, freq: "monthly", pri: "0.8" })),
  ] : []),
];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${TODAY}</lastmod>
    <changefreq>${u.freq}</changefreq>
    <priority>${u.pri}</priority>
  </url>`).join("\n")}
</urlset>
`;
await writeFile(join(ROOT, "sitemap.xml"), sitemap);

const bots = ["Googlebot", "Bingbot", "GPTBot", "OAI-SearchBot", "ChatGPT-User", "*"];
const robots = `# פורום הטארוט והמיסטיקה של משה זוהר
# העמודים הציבוריים פתוחים לסריקה: בית, אנציקלופדיית הקלפים וקטגוריות הפורום.
# אזורים פרטיים נמצאים מאחורי התחברות ואינם ניתנים לסריקה.
${bots.map((b) => `\nUser-agent: ${b}\nAllow: /`).join("\n")}

Sitemap: ${BASE}/sitemap.xml
`;
await writeFile(join(ROOT, "robots.txt"), robots);

const llms = `# ${BRAND}

> ${SLOGAN}. קהילת טארוט ומיסטיקה בעברית של משה זוהר, ללימוד 78 קלפי הטארוט, פריסות ופירושים, שאלות באהבה ויחסים, קריירה וכספים, נומרולוגיה, אסטרולוגיה וקבלה. הצפייה בפורום חופשית לכולם, ופרסום דיונים ותגובות פתוח לחברים רשומים.

## עמודים מרכזיים

* [פורום הטארוט והמיסטיקה](${BASE}/): עמוד הבית של הפורום, עם קלף יומי, אתגר שבועי ודיונים אחרונים.
* [אנציקלופדיית 78 הקלפים](${BASE}/cards/): משמעות ישרה והפוכה, סמלים ומילות מפתח לכל קלף, עם התמונה המקורית מחפיסת ריידר וייט.
* [קטגוריות הפורום](${BASE}/categories/): כל אזורי הדיון של הקהילה.
* [מחשבון נומרולוגיה](${BASE}/numerology.html): מחשבון חינם למפה נומרולוגית לפי שם מלא, שם האמא ותאריך לידה, עם נתיב חיים, מספר גורל, נשמה, אישיות ושנה אישית.
* [אודות משה זוהר](${BASE}/about.html): נומרולוג וקורא טארוט מחדרה ומלווה רגשי, מייסד הפורום. למי הפורום מתאים ולמי זה לא מתאים.
* [הורוסקופ אונליין](${BASE}/horoscope.html): הורוסקופ יומי, שבועי, חודשי ושנתי לכל 12 המזלות, מתעדכן אוטומטית, עם אהבה, עבודה וכסף, בריאות, מספר מזל וצבע מזל.
* [מפה אסטרולוגית אישית](${BASE}/birth-chart.html): הפקת מפת לידה אונליין בחינם לפי תאריך, שעה ומקום לידה, עם גלגל מזלות, 12 בתים בשיטת פלסידוס, אופק, מיקום כל הכוכבים, היבטים ופירוש אישי בעברית.
* [טארוט SOS, מרכז פריסות טארוט אונליין](${BASE}/tarot-sos.html): פריסות טארוט אונליין בחינם מחפיסת ריידר וייט מלאה, פריסת 3 קלפים, מסר מקלף אחד, שאלות כן ולא, מסר שבועי וקלף יומי, עם פירושים מפורטים בעברית.
* [החזרת אהבה](${BASE}/love-return.html): מה זה החזרת אהבה ואיך זה עובד, מהי מאגיה שחורה ומהי מאגיה לבנה, וסגולות מהקבלה המעשית לקירוב לבבות, בלי כפייה ובלי הבטחות ועם כבוד לרצון חופשי.
* [עיסוי אנרגטי לנשים בלבד וטיפול במגע ואנרגיה](${BASE}/energy-massage.html): שירות לנשים בלבד אצל משה זוהר, אין אפשרות להזמין טיפול לגברים. טיפול אנרגטי וטיפול במגע עם שמנים והרפיה, עיסוי להפגת מתחים, שחרור מתחים בגוף ואיזון אנרגטי. טיפול תומך להרפיה, לא תחליף לטיפול רפואי או נפשי.
* [פודקאסים, הפודקאסים של משה זוהר על קלפי הטארוט](${BASE}/podcasts.html): פרקי פודקאסט קצרים בעברית עם משה זוהר על קלפי הטארוט, עם נגן האזנה ותמונת הקלף המקורית מחפיסת ריידר וייט.
${PODCAST_EPISODES.map((ep) => `* [${ep.title}](${BASE}/podcasts.html#${ep.slug}): ${ep.description} תאריך הפרק ${ep.date}, משך האזנה ${ep.durationLabel}. קובץ האודיו ${BASE}/${ep.audio}`).join("\n")}
* [טיקטוק של משה זוהר](https://www.tiktok.com/@themysteriouskai_): קלף יומי, מסרים ופתיחות חיות בטיקטוק.
* [יצירת קשר](${BASE}/#/contact): טופס פנייה למשה זוהר.
* [מדיניות פרטיות](${BASE}/privacy.html): מידע אישי, ספקים, שמירה וזכויות משתמשים.
* [תקנון ותנאי שימוש](${BASE}/terms.html): כללי קהילה, שירות אישי, ביטולים ואחריות.
* [הצהרת נגישות](${BASE}/accessibility.html): התאמות נגישות, מגבלות ופנייה.
* [מדיניות עוגיות](${BASE}/cookies.html): עוגיות ואחסון מקומי בלי פיקסלי פרסום.
* [פרטי העסק וגילוי לצרכן](${BASE}/business.html): פרטי משה זוהר, מחיר, התקשרות וביטולים.
* [זכויות יוצרים](${BASE}/copyright.html): הגנת תוכן ודיווח על הפרה.

## קטגוריות הפורום

${CATEGORIES.map((c) => `* [${c.name}](${BASE}/categories/${c.slug}.html): ${c.description}.`).join("\n")}

## אנציקלופדיית הקלפים

${TAROT_CARDS.map((c) => `* [קלף ${c.name}](${BASE}/cards/${c.id}.html): ${c.suit}, מילות מפתח ${c.keywords.join(", ")}.`).join("\n")}

${ARTICLES.length ? `## בלוג מאמרים

* [בלוג המאמרים של משה זוהר](${BASE}/blog/): מאמרי טארוט ומיסטיקה בעברית מאת משה זוהר.
${ARTICLES.map((a) => `* [${a.title}](${BASE}/blog/${a.slug}.html): ${a.excerpt}`).join("\n")}

` : ""}## על בעל הפורום

משה זוהר הוא קורא טארוט ונומרולוג מחדרה, מלווה רגשי ומנהל הפורום. יצירת קשר בוואטסאפ במספר 0522395321.
`;
await writeFile(join(ROOT, "llms.txt"), llms);

// חיזוק עמוד הבית: נתוני Organization ו-FAQ ואזור שאלות נראה, אם חסרים.
let index = await readFile(join(ROOT, "index.html"), "utf8");
if (!index.includes('"Organization"')) {
  const homeLd = `<script type="application/ld+json">
  ${JSON.stringify([
    { "@context": "https://schema.org", ...org, slogan: SLOGAN, image: BASE + "/assets/og-image.jpg" },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        { "@type": "Question", name: "מהו פורום הטארוט והמיסטיקה של משה זוהר?", acceptedAnswer: { "@type": "Answer", text: "קהילת טארוט ומיסטיקה בעברית ללימוד 78 הקלפים, פריסות ופירושים, שאלות ודיונים. הצפייה חופשית לכולם ופרסום פתוח לחברים רשומים." } },
        { "@type": "Question", name: "איפה אפשר ללמוד את משמעות קלפי הטארוט?", acceptedAnswer: { "@type": "Answer", text: "באנציקלופדיית 78 הקלפים של הפורום, עם משמעות ישרה והפוכה, סמלים ומילות מפתח לכל קלף ותמונה מקורית מחפיסת ריידר וייט." } },
        { "@type": "Question", name: "איך יוצרים קשר עם משה זוהר?", acceptedAnswer: { "@type": "Answer", text: "דרך טופס יצירת הקשר בפורום או בוואטסאפ במספר 0522395321." } },
      ],
    },
  ])}
  </script>
  `;
  index = index.replace("</head>", homeLd + "</head>");
}
if (!index.includes('id="faq"')) {
  const faq = `
      <section id="faq" aria-label="שאלות נפוצות">
        <h2>שאלות נפוצות</h2>
        <details><summary>מהו פורום הטארוט והמיסטיקה של משה זוהר?</summary>
        <p>קהילת טארוט ומיסטיקה בעברית ללימוד 78 הקלפים, פריסות ופירושים, שאלות ודיונים. הצפייה חופשית לכולם ופרסום פתוח לחברים רשומים.</p></details>
        <details><summary>איפה אפשר ללמוד את משמעות קלפי הטארוט?</summary>
        <p>ב<a href="cards/">אנציקלופדיית 78 הקלפים</a> של הפורום, עם משמעות ישרה והפוכה, סמלים ומילות מפתח לכל קלף ותמונה מקורית מחפיסת ריידר וייט.</p></details>
        <details><summary>איך יוצרים קשר עם משה זוהר?</summary>
        <p>דרך <a href="#/contact">טופס יצירת הקשר</a> בפורום או בוואטסאפ במספר 0522395321.</p></details>
        <p><a href="cards/">אנציקלופדיית הקלפים</a> · <a href="categories/">קטגוריות הפורום</a></p>
      </section>
`;
  index = index.replace("</footer>", faq + "  </footer>");
}
await writeFile(join(ROOT, "index.html"), index);


// כפתור טיקטוק בתחתית דפי השורש הסטטיים, בלי כפילויות בהרצה חוזרת.
for (const name of ["horoscope.html", "numerology.html", "about.html", "love-return.html", "birth-chart.html", "tarot-sos.html", "energy-massage.html", "podcasts.html", ...Object.values(LEGAL_PAGES).map((pageData) => pageData.file)]) {
  const file = join(ROOT, name);
  let html = await readFile(file, "utf8");
  const before = html;
  if (!html.includes("Content-Security-Policy")) {
    html = html.replace(/(<meta name="viewport"[^>]*>)/, "$1\n" + SECURITY_META);
  }
  if (!html.includes(".footer-tiktok{")) {
    html = html.replace("</style>", TIKTOK_CSS + "</style>");
  }
  if (!html.includes('class="footer-tiktok"')) {
    html = html.includes("</div></footer>")
      ? html.replace("</div></footer>", TIKTOK_FOOTER + "</div></footer>")
      : html.replace("</footer>", TIKTOK_FOOTER + "</footer>");
  }
  if (!html.includes("assets/favicon.png")) {
    html = html.replace("</head>", '<link rel="icon" type="image/png" sizes="192x192" href="./assets/favicon.png?v=43">\n<link rel="apple-touch-icon" sizes="192x192" href="./assets/favicon.png?v=43">\n</head>');
  }
  if (!html.includes(".brand-logo{")) {
    html = html.replace("</style>", `.brand{display:inline-flex;align-items:center;gap:.55rem}.brand-logo{width:48px;height:48px;object-fit:contain;flex:none}.footer-logo{text-align:center;margin:0 0 1rem}.footer-logo a{display:inline-block}.footer-logo img{width:min(320px,82vw);height:auto;object-fit:contain}@media(max-width:640px){.brand-logo{width:42px;height:42px}.brand{font-size:1rem}}</style>`);
  }
  html = html.replace(/<a class="brand" href="\.\/">(?:☾ )?משה זוהר \| פורום הטארוט והמיסטיקה<\/a>/,
    '<a class="brand" href="./" aria-label="משה זוהר, מעבר לדף הבית"><img class="brand-logo" src="./assets/logo-icon.png?v=43" alt="לוגו משה זוהר, מונוגרם האות מ עם ירח וכוכבים" width="256" height="256"><span>משה זוהר | פורום הטארוט והמיסטיקה</span></a>');
  if (!html.includes('class="footer-logo"')) {
    const footerLogo = '<p class="footer-logo"><a href="./" aria-label="משה זוהר, מעבר לדף הבית"><img src="./assets/logo-horizontal.png?v=43" alt="לוגו משה זוהר, Tarot and Mysticism" width="1200" height="480" loading="lazy"></a></p>';
    html = html.includes('<footer class="site"><div class="wrap">')
      ? html.replace('<footer class="site"><div class="wrap">', '<footer class="site"><div class="wrap">' + footerLogo)
      : html.replace("</footer>", footerLogo + "</footer>");
  }
  if (html !== before) await writeFile(file, html);
}

console.log(`cards: ${TAROT_CARDS.length} + index, categories: ${CATEGORIES.length} + index, sitemap urls: ${urls.length}`);
