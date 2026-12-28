// בונה את בלוג המאמרים: supabase/upgrade3.sql עם טבלת articles וזריעת המאמרים,
// עמודים סטטיים תחת blog/, ועדכון sitemap.xml ו-llms.txt.
// מקור המאמרים: tools/articles.json. הרצה: node tools/build-blog.mjs
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { TAROT_CARDS } from "../assets/cards-data.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "https://moshe-zohar-tarot.github.io/tarot-forum";
const BRAND = "משה זוהר | פורום הטארוט והמיסטיקה";
const SLOGAN = "המקום שבו הסמלים מקבלים משמעות";
const TODAY = new Date().toISOString().slice(0, 10);

const articles = JSON.parse(await readFile(join(ROOT, "tools", "articles.json"), "utf8"));
const cardById = new Map(TAROT_CARDS.map((c) => [c.id, c]));
for (const a of articles) {
  const card = cardById.get(a.cover_card_id);
  if (!card) throw new Error(`cover card not found: ${a.cover_card_id} for ${a.slug}`);
  a.cover_image = card.image;
  a.cover_card_name = card.name;
}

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
const sqlStr = (s) => `'${String(s).replaceAll("'", "''")}'`;

/* ---------- supabase/upgrade3.sql ---------- */

const seedRows = articles.map((a) =>
  `  (${sqlStr(a.slug)}, ${sqlStr(a.title)}, ${sqlStr(a.excerpt)}, ${sqlStr(a.body)}, ${sqlStr(a.cover_image)}, true)`,
).join(",\n");

const sql = `-- ============================================================
-- פורום טארוט שדרוג שלישי: בלוג מאמרים
-- מיגרציה תוספתית בלבד בלי מחיקת נתונים ובטוחה להרצה חוזרת
-- הרצה דרך Supabase Dashboard בתוך SQL Editor בהדבקת כל הקובץ ולחיצה על Run
-- כולם קוראים מאמרים מפורסמים, רק מנהל יוצר עורך ומוחק
-- ============================================================

create table if not exists public.articles (
  id           bigint generated always as identity primary key,
  slug         text not null unique
               check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and slug not in ('new', 'edit')),
  title        text not null check (char_length(trim(title)) >= 3),
  excerpt      text,
  body         text not null check (char_length(trim(body)) >= 50),
  cover_image  text,
  author_id    uuid references public.profiles(id) on delete set null,
  is_published boolean not null default true,
  views_count  bigint not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_articles_published_created
  on public.articles(is_published, created_at desc);

drop trigger if exists articles_touch_updated_at on public.articles;
create trigger articles_touch_updated_at
  before update on public.articles
  for each row execute function public.touch_updated_at();

alter table public.articles enable row level security;

drop policy if exists articles_select on public.articles;
create policy articles_select on public.articles
  for select using (is_published = true or public.is_admin());

drop policy if exists articles_insert on public.articles;
create policy articles_insert on public.articles
  for insert with check (public.is_admin());

drop policy if exists articles_update on public.articles;
create policy articles_update on public.articles
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists articles_delete on public.articles;
create policy articles_delete on public.articles
  for delete using (public.is_admin());

grant usage on schema public to anon, authenticated;
grant select on public.articles to anon, authenticated;
grant insert, update, delete on public.articles to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ספירת צפיות במאמר בלי לפתוח עדכון לטבלה
create or replace function public.increment_article_views(aid bigint)
returns void language sql security definer set search_path = public
as $$
  update public.articles
  set views_count = views_count + 1
  where id = aid and is_published = true;
$$;
grant execute on function public.increment_article_views(bigint) to anon, authenticated;

-- מאמרי פתיחה לבלוג, מאת משה זוהר
-- בהרצה חוזרת המאמרים הקיימים לא נדרסים, כדי לא למחוק עריכות של המנהל
insert into public.articles (slug, title, excerpt, body, cover_image, is_published) values
${seedRows}
on conflict (slug) do nothing;

-- שיוך המאמרים למנהל הפורום אם עדיין אין מחבר
update public.articles
set author_id = (select id from public.profiles where role = 'admin' order by created_at limit 1)
where author_id is null;
`;
await writeFile(join(ROOT, "supabase", "upgrade3.sql"), sql);

/* ---------- עמודים סטטיים תחת blog/ ---------- */

const CSS = `
*{box-sizing:border-box}
body{margin:0;font-family:"Segoe UI",Arial,sans-serif;background:#0a1030;color:#f3efff;line-height:1.8}
a{color:#e9c979}
.wrap{max-width:860px;margin:0 auto;padding:1.2rem 1rem 3rem}
header.site{border-bottom:1px solid #3a2f6b;background:#0d0a24}
header.site .wrap{padding:.9rem 1rem;display:flex;flex-wrap:wrap;gap:.4rem 1.2rem;align-items:center;justify-content:space-between}
.brand{font-weight:800;color:#e9c979;text-decoration:none;font-size:1.1rem}
nav.top a{margin-inline-start:1rem;text-decoration:none}
h1{color:#fff;line-height:1.35}
h2{color:#e9c979;margin-top:2rem}
.cover{display:block;width:min(300px,80vw);margin:1.2rem auto;border:3px solid #c9a227;border-radius:14px;box-shadow:0 10px 34px rgba(0,0,0,.55)}
.credit{color:#b9aede;font-size:.9rem;text-align:center}
.lead{font-size:1.1rem;border-inline-start:3px solid #c9a227;padding-inline-start:.8rem}
.meta{color:#b9aede}
.cta{display:inline-block;background:linear-gradient(180deg,#e9c979,#c9a227);color:#2a1a00;font-weight:800;border-radius:999px;padding:.7rem 1.6rem;text-decoration:none;margin:.6rem .3rem}
.cta.ghost{background:transparent;color:#e9c979;border:1px solid #c9a227}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:1rem;margin-top:1rem}
.tile{background:#171140;border:1px solid #3a2f6b;border-radius:14px;padding:1rem;text-decoration:none;color:#f3efff;display:flex;flex-direction:column;gap:.4rem}
.tile img{width:100%;height:200px;object-fit:contain;background:#171140;border-radius:8px}
.tile strong{color:#e9c979;font-size:1.05rem;line-height:1.4}
.tile small{color:#b9aede}
footer.site{border-top:1px solid #3a2f6b;color:#b9aede;font-size:.95rem}
.crumb{color:#b9aede;font-size:.95rem}
.article-cta{margin:2rem 0 1.2rem;padding:1.4rem 1rem;text-align:center;background:linear-gradient(180deg,#171140,#0d0a24);border:1px solid #c9a227;border-radius:14px}
.article-cta p{margin:0 0 1rem;font-size:1.2rem;font-weight:700;color:#e9c979}
.article-cta-btn{display:block;max-width:480px;margin:0 auto;padding:1rem 1.4rem;background:#25d366;color:#06281a;font-size:1.15rem;font-weight:800;text-decoration:none;border-radius:999px;box-shadow:0 8px 24px rgba(37,211,102,.35)}
.article-share{margin:1.2rem 0;padding:1.4rem 1rem;text-align:center;background:linear-gradient(180deg,#221254,#0d0a24);border:1px solid #c9a227;border-radius:14px}
.article-share h2{margin:0 0 .4rem;color:#e9c979;font-size:1.35rem}
.article-share p{margin:0 0 1rem}
.share-buttons{display:flex;flex-wrap:wrap;gap:.6rem;justify-content:center}
.share-btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:.7rem 1.3rem;border:0;border-radius:999px;font:inherit;font-weight:800;text-decoration:none;cursor:pointer;color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.35)}
.share-btn:hover{filter:brightness(1.1);text-decoration:none}
.share-btn:active{transform:scale(.97)}
.share-wa{background:#25d366;color:#06281a}
.share-fb{background:#1877f2}
.share-tg{background:#229ed9}
.share-copy{background:#3a2f6b;color:#e9c979;border:1px solid #c9a227}
.share-native{background:linear-gradient(180deg,#e9c979,#c9a227);color:#2a1a00}
.share-status{min-height:1.4em;margin:.8rem 0 0!important;color:#e9c979!important;font-weight:700}
@media (max-width:480px){.share-btn{flex:1 1 42%}}

.brand{display:inline-flex;align-items:center;gap:.55rem}
.brand-logo{width:48px;height:48px;object-fit:contain;flex:none}
.footer-logo{text-align:center;margin:0 0 1rem}
.footer-logo a{display:inline-block}
.footer-logo img{width:min(320px,82vw);height:auto;object-fit:contain}
@media(max-width:640px){.brand-logo{width:42px;height:42px}.brand{font-size:1rem}}
${TIKTOK_CSS}`;

const org = {
  "@type": "Organization",
  name: BRAND,
  url: BASE + "/",
  founder: { "@type": "Person", name: "משה זוהר" },
};

const SECURITY_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: https://upload.wikimedia.org https://*.supabase.co; object-src 'none'; base-uri 'self'; form-action 'none'; upgrade-insecure-requests">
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
<a href="./">בלוג מאמרים</a>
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
<p><a href="../">לפורום</a> · <a href="./">בלוג מאמרים</a> · <a href="../cards/">אנציקלופדיית 78 הקלפים</a> · <a href="https://wa.me/972522395321">וואטסאפ עם משה זוהר</a></p>
${TIKTOK_FOOTER}
</div></footer>
<script src="../assets/share.js?v=34" defer></script>
</body>
</html>
`;
}

function bodyHtml(text) {
  return String(text).split(/\n\s*\n/).map((block) => {
    const t = block.trim();
    if (!t) return "";
    if (t.startsWith("## ")) return `<h2>${esc(t.slice(3).trim())}</h2>`;
    return `<p>${esc(t).replaceAll("\n", "<br>")}</p>`;
  }).join("\n");
}

function articlePage(a) {
  const canonical = `${BASE}/blog/${a.slug}.html`;
  const title = `${a.title} | בלוג מאמרים | ${BRAND}`;
  const description = clip(a.excerpt || a.body.replace(/\s+/g, " "), 300);
  const others = articles.filter((x) => x.slug !== a.slug).slice(0, 3);
  const shareTitle = `${a.title} | בלוג המאמרים של משה זוהר`;
  const shareText = encodeURIComponent(`${shareTitle} ${canonical}`);
  const shareFb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(canonical)}`;
  const shareTg = `https://t.me/share/url?url=${encodeURIComponent(canonical)}&text=${encodeURIComponent(shareTitle)}`;
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: a.title,
      description,
      image: a.cover_image,
      inLanguage: "he",
      datePublished: TODAY,
      dateModified: TODAY,
      author: { "@type": "Person", name: "משה זוהר" },
      publisher: org,
      mainEntityOfPage: canonical,
      articleSection: "בלוג מאמרים",
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "בית", item: BASE + "/" },
        { "@type": "ListItem", position: 2, name: "בלוג מאמרים", item: BASE + "/blog/" },
        { "@type": "ListItem", position: 3, name: a.title, item: canonical },
      ],
    },
  ];
  const body = `
<p class="crumb"><a href="../">בית</a> · <a href="./">בלוג מאמרים</a> · ${esc(a.title)}</p>
<article>
<h1>${esc(a.title)}</h1>
<p class="meta">מאת משה זוהר · בלוג המאמרים של פורום הטארוט והמיסטיקה</p>
<img class="cover" src="${esc(a.cover_image)}" alt="קלף ${esc(a.cover_card_name)} מחפיסת ריידר וייט" width="500" height="857" loading="lazy">
<p class="credit">איור מקורי של פמלה קולמן סמית מחפיסת ריידר וייט משנת 1909, נחלת הכלל, מקור ויקישיתוף</p>
<p class="lead">${esc(a.excerpt)}</p>
${bodyHtml(a.body)}
<div class="article-cta">
<p>רוצים הכוונה אישית? דברו איתי</p>
<a class="article-cta-btn" href="https://wa.me/972522395321" target="_blank" rel="noopener">ליצירת קשר עם משה בוואטסאפ</a>
</div>
<section class="article-share" aria-label="שיתוף המאמר">
<h2>אהבתם את המאמר? שתפו אותו</h2>
<p>שלחו את המאמר לחברים שיכולים ליהנות ממנו</p>
<div class="share-buttons">
<a class="share-btn share-wa" href="https://wa.me/?text=${shareText}" target="_blank" rel="noopener" aria-label="שיתוף המאמר בוואטסאפ">וואטסאפ</a>
<a class="share-btn share-fb" href="${shareFb}" target="_blank" rel="noopener" aria-label="שיתוף המאמר בפייסבוק">פייסבוק</a>
<a class="share-btn share-tg" href="${shareTg}" target="_blank" rel="noopener" aria-label="שיתוף המאמר בטלגרם">טלגרם</a>
<button type="button" class="share-btn share-copy" data-copy-link="${canonical}">העתקת קישור</button>
<button type="button" class="share-btn share-native" data-native-share="${canonical}" data-share-title="${esc(shareTitle)}" data-share-text="${esc(shareTitle)}" hidden>שיתוף מהטלפון</button>
</div>
<p class="share-status" data-share-status role="status" aria-live="polite"></p>
</section>
<p>
<a class="cta ghost" href="../#/blog/${a.slug}">למאמר בפורום</a>
<a class="cta ghost" href="../#/contact">יצירת קשר עם משה זוהר</a>
</p>
</article>
<h2>מאמרים נוספים בבלוג</h2>
<div class="grid">
${others.map((x) => `<a class="tile" href="${x.slug}.html"><img src="${esc(x.cover_image)}" alt="קלף ${esc(x.cover_card_name)} מחפיסת ריידר וייט" loading="lazy"><strong>${esc(x.title)}</strong><small>${esc(x.excerpt)}</small></a>`).join("\n")}
</div>
<p><a href="./">לכל המאמרים בבלוג</a> · <a href="../cards/">אנציקלופדיית 78 הקלפים</a></p>`;
  return page({ title, description, canonical, image: a.cover_image, jsonLd, body });
}

function blogIndex() {
  const canonical = `${BASE}/blog/`;
  const title = `בלוג מאמרים | מאמרי טארוט ומיסטיקה | ${BRAND}`;
  const description = "בלוג המאמרים של משה זוהר: מאמרי טארוט ומיסטיקה בעברית על לימוד הקלפים, פריסות, קלפים הפוכים, אהבה וזוגיות ועוד.";
  const body = `
<p class="crumb"><a href="../">בית</a> · בלוג מאמרים</p>
<h1>בלוג מאמרים</h1>
<p>${esc(description)} ${esc(SLOGAN)}.</p>
<div class="grid">
${articles.map((a) => `<a class="tile" href="${a.slug}.html"><img src="${esc(a.cover_image)}" alt="קלף ${esc(a.cover_card_name)} מחפיסת ריידר וייט" loading="lazy"><strong>${esc(a.title)}</strong><small>${esc(a.excerpt)}</small></a>`).join("\n")}
</div>
<p><a class="cta" href="../#/blog">לבלוג בפורום</a> <a class="cta ghost" href="../cards/">אנציקלופדיית הקלפים</a></p>`;
  return page({
    title, description, canonical,
    image: `${BASE}/assets/og-image.jpg`,
    jsonLd: [{
      "@context": "https://schema.org",
      "@type": "Blog",
      name: "בלוג המאמרים של משה זוהר",
      description, url: canonical, inLanguage: "he", publisher: org,
      author: { "@type": "Person", name: "משה זוהר" },
      blogPost: articles.map((a) => ({
        "@type": "Article", headline: a.title, url: `${BASE}/blog/${a.slug}.html`,
      })),
    }],
    body,
  });
}

await mkdir(join(ROOT, "blog"), { recursive: true });
for (const a of articles) {
  await writeFile(join(ROOT, "blog", `${a.slug}.html`), articlePage(a));
}
await writeFile(join(ROOT, "blog", "index.html"), blogIndex());

/* ---------- sitemap.xml ו-llms.txt ---------- */

const blogUrls = [
  { loc: BASE + "/blog/", freq: "weekly", pri: "0.9" },
  ...articles.map((a) => ({ loc: `${BASE}/blog/${a.slug}.html`, freq: "monthly", pri: "0.8" })),
];

let sitemap = await readFile(join(ROOT, "sitemap.xml"), "utf8");
// הסרת רשומות בלוג קודמות כדי שההרצה תהיה אידמפוטנטית
sitemap = sitemap.replace(/\s*<url>\s*<loc>[^<]*\/blog\/[^<]*<\/loc>[\s\S]*?<\/url>/g, "");
const entries = blogUrls.map((u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${TODAY}</lastmod>
    <changefreq>${u.freq}</changefreq>
    <priority>${u.pri}</priority>
  </url>`).join("\n");
sitemap = sitemap.replace("</urlset>", entries + "\n</urlset>");
await writeFile(join(ROOT, "sitemap.xml"), sitemap);

let llms = await readFile(join(ROOT, "llms.txt"), "utf8");
llms = llms.replace(/\n## בלוג מאמרים\n[\s\S]*?(?=\n## |$)/, "\n");
const blogSection = `
## בלוג מאמרים

* [בלוג המאמרים של משה זוהר](${BASE}/blog/): מאמרי טארוט ומיסטיקה בעברית מאת משה זוהר.
${articles.map((a) => `* [${a.title}](${BASE}/blog/${a.slug}.html): ${a.excerpt}`).join("\n")}
`;
if (llms.includes("\n## על בעל הפורום")) {
  llms = llms.replace("\n## על בעל הפורום", blogSection + "\n## על בעל הפורום");
} else {
  llms = llms.trimEnd() + "\n" + blogSection;
}
await writeFile(join(ROOT, "llms.txt"), llms);

console.log(`articles: ${articles.length}, blog pages: ${articles.length + 1}, upgrade3.sql written, sitemap and llms updated`);
