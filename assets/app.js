// פורום טארוט: אפליקציית צד לקוח (ונילה JS, בלי build step)
// Backend: Supabase (Auth + Postgres + Storage + RLS) במסלול החינמי.
import { SUPABASE_URL, SUPABASE_ANON_KEY, FORUM_NAME, FORUM_TAGLINE } from "../config.js";

const configured =
  SUPABASE_URL && !SUPABASE_URL.includes("YOUR-PROJECT-REF") &&
  SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.includes("YOUR-ANON");

const sb = configured && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const SITE_URL = "https://moshe-zohar-tarot.github.io/tarot-forum/";
const IMAGE_BUCKET = "forum-images";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const state = {
  user: null,          // משתמש Auth
  profile: null,       // שורת profiles
  categories: [],      // מטמון קטגוריות
  likes: new Set(),    // thread_id שהמשתמש סימן כמעניין
  bookmarks: new Set(),// thread_id במעקב
  helpful: new Set(),  // post_id שסומנו כמועילים
  unreadNotifications: 0,
  unreadMessages: 0,
};

const FALLBACK_CATEGORIES = [
  { slug: "beginners", name: "טארוט למתחילים",          description: "צעדים ראשונים בעולם הטארוט, שאלות בסיס ותרגול מודרך" },
  { slug: "cards",     name: "לימוד קלפי הטארוט",       description: "משמעות הקלפים, סמליות, יסודות ופירושים מעמיקים" },
  { slug: "spreads",   name: "פריסות ופירושים",         description: "פריסות, שיטות קריאה ופירוש משותף של תוצאות" },
  { slug: "love",      name: "אהבה ויחסים",             description: "שאלות ודיונים על אהבה, זוגיות ומערכות יחסים" },
  { slug: "career",    name: "עבודה וקריירה",           description: "עבודה, פרנסה, עסקים והחלטות כלכליות" },
  { slug: "yes-no",    name: "שאלות ותשובות",           description: "שאלות קצרות וקריאות ממוקדות, כולל שאלות של כן ולא" },
  { slug: "general",   name: "התייעצות בין קוראי טארוט", description: "התייעצות מקצועית בין קוראי טארוט על קריאות ומקרים" },
  { slug: "spiritual", name: "מיסטיקה ורוחניות",        description: "צמיחה אישית, מודעות, חיבור פנימי ועולם הרוח" },
];

const CATEGORY_ICONS = {
  beginners: "☾", cards: "✦", spreads: "✧", love: "♥",
  career: "♜", "yes-no": "?", general: "☉", spiritual: "✶",
};

const app = document.getElementById("app");
const nav = document.getElementById("main-nav");

document.getElementById("forum-name").textContent = FORUM_NAME || "פורום טארוט";
document.getElementById("forum-tagline").textContent = FORUM_TAGLINE || "";
if (!sb) document.getElementById("setup-banner").hidden = false;

/* ---------- עזרים ---------- */

const esc = (s) => String(s ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

const fmtDate = (iso) => new Date(iso).toLocaleString("he-IL", {
  day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit",
});

const excerpt = (s, n = 160) => {
  const clean = String(s ?? "").replace(/\s+/g, " ").trim();
  return clean.length > n ? clean.slice(0, n) + "…" : clean;
};

// הפיכת תיוגים @username לקישורים לפרופיל, אחרי escape מלא
function renderBody(text) {
  return esc(text).replace(/@([\p{L}0-9_]{2,30})/gu,
    (m, name) => `<a class="mention" href="#/user/${encodeURIComponent(name)}">@${name}</a>`);
}

let toastTimer;
function toast(msg, isError = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = "toast" + (isError ? " error" : "");
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

const isAdmin = () => state.profile?.role === "admin" && !state.profile?.is_banned;
const displayName = (p) => p?.display_name || p?.username || "משתמש";

function avatarHtml(p, size = "") {
  if (p?.avatar_url) {
    return `<img class="avatar ${size}" src="${esc(p.avatar_url)}" alt="" loading="lazy">`;
  }
  const initial = esc((displayName(p) || "?").trim().charAt(0) || "?");
  return `<span class="avatar avatar-fallback ${size}" aria-hidden="true">${initial}</span>`;
}

function go(hash) { location.hash = hash; }

function requireLogin(nextHash) {
  if (state.user) return true;
  toast("כדי לפרסם או להגיב צריך להתחבר", true);
  go("#/login" + (nextHash ? `?next=${encodeURIComponent(nextHash)}` : ""));
  return false;
}

// הגנת ספאם בצד לקוח (בנוסף להגנות ב-DB)
function clientRateLimit(key, seconds) {
  const k = `rl_${key}`;
  const last = Number(localStorage.getItem(k) || 0);
  const wait = Math.ceil((last + seconds * 1000 - Date.now()) / 1000);
  if (wait > 0) { toast(`יש להמתין עוד ${wait} שניות לפני פרסום נוסף`, true); return false; }
  localStorage.setItem(k, String(Date.now()));
  return true;
}

function spamCheck(text, form) {
  if (form?.querySelector(".hp input")?.value) return false; // honeypot
  const links = (text.match(/https?:\/\//g) || []).length;
  if (links > 3) { toast("יותר מדי קישורים בהודעה אחת", true); return false; }
  return true;
}

function errText(error) {
  const m = error?.message || "אירעה שגיאה";
  if (/invalid login credentials/i.test(m)) return "אימייל או סיסמה שגויים";
  if (/already registered/i.test(m)) return "האימייל כבר רשום, נסו להתחבר";
  if (/password should be/i.test(m)) return "הסיסמה קצרה מדי (לפחות 6 תווים)";
  if (/email not confirmed/i.test(m)) return "יש לאשר את האימייל דרך הקישור שנשלח אליכם";
  if (/rate limit|too many/i.test(m)) return "יותר מדי ניסיונות, נסו שוב בעוד כמה דקות";
  if (/duplicate key|unique/i.test(m)) return "הערך כבר קיים במערכת (למשל כינוי תפוס או דיווח כפול)";
  if (/row-level security|violates/i.test(m)) return "אין הרשאה לבצע פעולה זו (ייתכן שהחשבון חסום או הדיון נעול)";
  if (/bucket not found/i.test(m)) return "אחסון התמונות עדיין לא הוגדר בשרת, פנו למנהל הפורום";
  if (/payload too large|exceeded.*size/i.test(m)) return "התמונה גדולה מדי, הגודל המרבי הוא 5 מגה";
  return m;
}

/* ---------- SEO דינמי ---------- */

function setMeta({ title, description, hash = "#/", jsonLd = null }) {
  const fullTitle = title || `${FORUM_NAME || "פורום טארוט"} | דיונים, שאלות ופירושים`;
  document.title = fullTitle;
  const desc = excerpt(description ||
    "פורום טארוט בעברית: לימוד קלפים, פריסות ופירושים, אהבה ויחסים, עבודה וקריירה, מיסטיקה ורוחניות.", 300);
  const set = (selector, attr, value) => {
    const el = document.querySelector(selector);
    if (el) el.setAttribute(attr, value);
  };
  set('meta[name="description"]', "content", desc);
  set('meta[property="og:title"]', "content", fullTitle);
  set('meta[property="og:description"]', "content", desc);
  set('meta[property="og:url"]', "content", SITE_URL + hash);
  set('meta[name="twitter:title"]', "content", fullTitle);
  set('meta[name="twitter:description"]', "content", desc);
  set('link[rel="canonical"]', "href", SITE_URL + hash);
  let ld = document.getElementById("dynamic-jsonld");
  if (jsonLd) {
    if (!ld) {
      ld = document.createElement("script");
      ld.type = "application/ld+json";
      ld.id = "dynamic-jsonld";
      document.head.appendChild(ld);
    }
    ld.textContent = JSON.stringify(jsonLd);
  } else if (ld) {
    ld.remove();
  }
}

/* ---------- ניווט עליון ---------- */

function badgeCount(n) {
  return n > 0 ? `<span class="nav-badge">${n > 99 ? "99+" : n}</span>` : "";
}

function renderNav() {
  const p = state.profile;
  nav.innerHTML = `
    <a href="#/">בית</a>
    <a href="#/new">דיון חדש</a>
    ${state.user ? `
      <a href="#/notifications">התראות${badgeCount(state.unreadNotifications)}</a>
      <a href="#/messages">הודעות${badgeCount(state.unreadMessages)}</a>
      <a href="#/bookmarks">במעקב</a>
      <a href="#/profile">הפרופיל שלי</a>
      ${isAdmin() ? `<a href="#/admin">ניהול</a>` : ""}
      <span class="who">${avatarHtml(p, "avatar-small")} שלום, ${esc(displayName(p))}${isAdmin() ? " (מנהל)" : ""}</span>
      <button type="button" data-action="logout">התנתקות</button>`
    : `
      <a href="#/login">התחברות</a>
      <a class="btn btn-small" href="#/register">הרשמה</a>`}`;
}

/* ---------- נתונים ---------- */

async function loadCategories() {
  if (!sb) { state.categories = FALLBACK_CATEGORIES; return; }
  const { data, error } = await sb.from("categories")
    .select("*").order("sort_order").order("name");
  state.categories = error || !data?.length ? FALLBACK_CATEGORIES : data;
}

async function loadProfile() {
  if (!sb || !state.user) { state.profile = null; return; }
  const { data } = await sb.from("profiles").select("*").eq("id", state.user.id).single();
  state.profile = data || null;
}

async function loadMyMarks() {
  state.likes.clear(); state.bookmarks.clear(); state.helpful.clear();
  if (!sb || !state.user) return;
  const [likes, marks, helpful] = await Promise.all([
    sb.from("thread_likes").select("thread_id").eq("user_id", state.user.id),
    sb.from("thread_bookmarks").select("thread_id").eq("user_id", state.user.id),
    sb.from("post_likes").select("post_id").eq("user_id", state.user.id),
  ]);
  (likes.data || []).forEach((r) => state.likes.add(r.thread_id));
  (marks.data || []).forEach((r) => state.bookmarks.add(r.thread_id));
  (helpful.data || []).forEach((r) => state.helpful.add(r.post_id));
}

async function loadUnreadCounts() {
  state.unreadNotifications = 0;
  state.unreadMessages = 0;
  if (!sb || !state.user) { renderNav(); return; }
  const [notif, msgs] = await Promise.all([
    sb.from("notifications").select("id", { count: "exact", head: true })
      .eq("user_id", state.user.id).eq("is_read", false),
    sb.from("messages").select("id", { count: "exact", head: true })
      .is("read_at", null).neq("sender_id", state.user.id),
  ]);
  state.unreadNotifications = notif.count || 0;
  state.unreadMessages = msgs.count || 0;
  renderNav();
}

const THREAD_SELECT =
  "*, author:profiles!author_id(username,display_name,role,avatar_url), category:categories(name,slug,icon)";
const POST_SELECT =
  "*, author:profiles!author_id(username,display_name,role,avatar_url)";

/* ---------- מוניטין ודרגות ---------- */

const RANKS = [
  { min: 1200, name: "מאסטר טארוט" },
  { min: 600,  name: "מומחה טארוט" },
  { min: 250,  name: "קורא מנוסה" },
  { min: 100,  name: "קורא מתפתח" },
  { min: 30,   name: "חוקר קלפים" },
  { min: 0,    name: "כוכב עולה" },
];

function rankFor(score) {
  return RANKS.find((r) => score >= r.min) || RANKS[RANKS.length - 1];
}

async function loadUserStats(userId) {
  const empty = { threads: 0, posts: 0, likes: 0, helpful: 0, score: 0, rank: rankFor(0).name };
  if (!sb) return empty;
  const [threads, posts, likes, helpful] = await Promise.all([
    sb.from("threads").select("id", { count: "exact", head: true }).eq("author_id", userId).eq("is_deleted", false),
    sb.from("posts").select("id", { count: "exact", head: true }).eq("author_id", userId).eq("is_deleted", false),
    sb.from("thread_likes").select("thread_id, threads!inner(author_id)", { count: "exact", head: true })
      .eq("threads.author_id", userId),
    sb.from("post_likes").select("post_id, posts!inner(author_id)", { count: "exact", head: true })
      .eq("posts.author_id", userId),
  ]);
  const stats = {
    threads: threads.count || 0,
    posts: posts.count || 0,
    likes: likes.count || 0,
    helpful: helpful.count || 0,
  };
  stats.score = stats.threads * 10 + stats.posts * 5 + stats.likes * 2 + stats.helpful * 3;
  stats.rank = rankFor(stats.score).name;
  return stats;
}

function statsHtml(stats) {
  return `
  <div class="stats-grid">
    <div class="stat"><strong>${esc(stats.rank)}</strong><span>דרגת פעילות</span></div>
    <div class="stat"><strong>${stats.score}</strong><span>נקודות מוניטין</span></div>
    <div class="stat"><strong>${stats.threads}</strong><span>דיונים</span></div>
    <div class="stat"><strong>${stats.posts}</strong><span>תגובות</span></div>
    <div class="stat"><strong>${stats.likes}</strong><span>סימוני מעניין</span></div>
    <div class="stat"><strong>${stats.helpful}</strong><span>תשובות מועילות</span></div>
  </div>`;
}

/* ---------- העלאת תמונות ---------- */

function validateImageFile(file) {
  if (!file || !file.size) return null;
  if (!IMAGE_TYPES.includes(file.type)) {
    toast("אפשר להעלות תמונות מסוג JPG, PNG, WEBP או GIF בלבד", true);
    return false;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    toast("התמונה גדולה מדי, הגודל המרבי הוא 5 מגה", true);
    return false;
  }
  return true;
}

async function uploadImage(file) {
  if (!validateImageFile(file)) return null;
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  const path = `${state.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const { error } = await sb.storage.from(IMAGE_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) { toast(errText(error), true); return null; }
  const { data } = sb.storage.from(IMAGE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

function imageFieldHtml(label, existingUrl) {
  return `
  <label>${label} <span class="hint">(לא חובה, עד 5 מגה)</span>
    <input type="file" name="image" accept="image/jpeg,image/png,image/webp,image/gif"></label>
  ${existingUrl ? `
    <div class="image-preview">
      <img src="${esc(existingUrl)}" alt="תמונה מצורפת">
      <label class="check-label"><input type="checkbox" name="remove_image"> הסרת התמונה הקיימת</label>
    </div>` : ""}`;
}

async function resolveImageUrl(form, existingUrl) {
  const fd = new FormData(form);
  const file = fd.get("image");
  if (file && file.size) return uploadImage(file);
  if (fd.get("remove_image")) return null;
  return existingUrl || null;
}

function attachedImageHtml(url) {
  return url
    ? `<figure class="attached-image"><img src="${esc(url)}" alt="תמונת קלפי טארוט שצורפה" loading="lazy"></figure>`
    : "";
}

function tagsHtml(tags) {
  if (!tags?.length) return "";
  return `<div class="tags">${tags.map((tag) =>
    `<a class="tag-chip" href="#/?q=${encodeURIComponent("#" + tag)}">#${esc(tag)}</a>`).join("")}</div>`;
}

function parseTags(raw) {
  const tags = [...new Set(String(raw || "")
    .split(/[,،\n]/)
    .map((t) => t.trim().replace(/^#+/, "").slice(0, 30))
    .filter(Boolean))];
  return tags.slice(0, 8);
}

/* ---------- כרטיס דיון וקטגוריות ---------- */

function threadCard(t) {
  return `
  <article class="thread-card">
    <div class="meta">
      ${t.is_pinned ? `<span class="badge pinned">📌 נעוץ</span>` : ""}
      ${t.is_locked ? `<span class="badge locked">🔒 נעול</span>` : ""}
      <a class="badge" href="#/category/${esc(t.category?.slug || "")}">${esc(t.category?.name || "")}</a>
      ${t.image_url ? `<span class="badge">🃏 עם תמונת קלפים</span>` : ""}
    </div>
    <h2 class="thread-title"><a href="#/thread/${t.id}">${esc(t.title)}</a></h2>
    <p class="thread-excerpt">${esc(t.body)}</p>
    ${tagsHtml(t.tags)}
    <div class="meta">
      <span class="author-line">${avatarHtml(t.author, "avatar-small")}
        <a href="#/user/${encodeURIComponent(t.author?.username || "")}">${esc(displayName(t.author))}</a></span>
      <span>🕐 ${fmtDate(t.created_at)}</span>
      <span>💬 ${t.replies_count} תגובות</span>
      <span>⭐ ${t.likes_count} מעניין</span>
      <span>👁️ ${t.views_count}</span>
    </div>
  </article>`;
}

function categoryChips(activeSlug) {
  return `<div class="chips">
    <a class="chip ${!activeSlug ? "active" : ""}" href="#/">הכול</a>
    ${state.categories.map((c) =>
      `<a class="chip ${c.slug === activeSlug ? "active" : ""}" href="#/category/${esc(c.slug)}">${esc(c.name)}</a>`
    ).join("")}
  </div>`;
}

function categoryGrid() {
  return `
  <section class="category-grid" aria-label="קטגוריות הפורום">
    ${state.categories.map((c) => `
      <a class="category-card" href="#/category/${esc(c.slug)}">
        <span class="category-icon" aria-hidden="true">${esc(c.icon || CATEGORY_ICONS[c.slug] || "✦")}</span>
        <strong>${esc(c.name)}</strong>
        <small>${esc(c.description || "")}</small>
      </a>`).join("")}
  </section>`;
}

/* ---------- דף הבית / רשימת דיונים ---------- */

async function viewHome(params) {
  const sortParam = params.get("sort");
  const sort = ["popular", "active"].includes(sortParam) ? sortParam : "latest";
  const q = (params.get("q") || "").trim();
  const catSlug = params.get("cat") || "";
  const cat = state.categories.find((c) => c.slug === catSlug);
  const base = catSlug ? `#/category/${catSlug}` : "#/";
  const sortHref = (s) => {
    const p = new URLSearchParams();
    if (s !== "latest") p.set("sort", s);
    if (q) p.set("q", q);
    const qs = p.toString();
    return qs ? `${base}?${qs}` : base;
  };

  setMeta(cat
    ? { title: `${cat.name} | פורום טארוט`, description: cat.description, hash: `#/category/${cat.slug}` }
    : { hash: "#/" });

  app.innerHTML = `
    <section class="hero">
      <img class="hero-card hero-card-start" src="assets/cards/magician.jpg" alt="" aria-hidden="true">
      <div class="hero-content">
        <div class="hero-ornament" aria-hidden="true">✦ ☾ ✦</div>
        <h1>${esc(FORUM_NAME || "פורום טארוט")}</h1>
        <p>קהילת טארוט בעברית ללמידה, שאלות ופירושים משותפים. משמעות קלפים, פריסות,
           אהבה ויחסים, עבודה וקריירה ומיסטיקה ורוחניות. הצפייה חופשית לכולם.</p>
        <a class="btn" href="#/new">✍️ פתיחת דיון חדש</a>
      </div>
      <img class="hero-card hero-card-end" src="assets/cards/star-moon.jpg" alt="" aria-hidden="true">
    </section>
    ${categoryGrid()}
    ${categoryChips(catSlug)}
    ${cat ? `<h2 class="section-title">${esc(cat.name)}</h2>
             <p class="hint">${esc(cat.description || "")}</p>` : ""}
    <div class="toolbar">
      <div class="tabs" role="tablist">
        <a class="btn btn-small ${sort === "latest" ? "" : "btn-ghost"}" href="${sortHref("latest")}">🕐 חדשים</a>
        <a class="btn btn-small ${sort === "active" ? "" : "btn-ghost"}" href="${sortHref("active")}">🔥 פעילים</a>
        <a class="btn btn-small ${sort === "popular" ? "" : "btn-ghost"}" href="${sortHref("popular")}">⭐ פופולריים</a>
      </div>
      <form class="search-box" id="search-form">
        <input type="search" name="q" placeholder="חיפוש לפי מילים או תגית עם #…" value="${esc(q)}" maxlength="80">
        <button class="btn btn-ghost btn-small" type="submit">חיפוש</button>
      </form>
    </div>
    <div id="thread-list" class="thread-list"><div class="loading">טוען דיונים…</div></div>`;

  document.getElementById("search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = new FormData(e.target).get("q").trim();
    const p = new URLSearchParams();
    if (sort !== "latest") p.set("sort", sort);
    if (val) p.set("q", val);
    const qs = p.toString();
    go(qs ? `${base}?${qs}` : base);
  });

  const listEl = document.getElementById("thread-list");
  if (!sb) {
    listEl.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase (ראו הודעה למעלה והוראות ב-README).
      אחרי החיבור יופיעו כאן הדיונים.</div>`;
    return;
  }

  const applyOrder = (query) => {
    if (sort === "popular") {
      return query.order("is_pinned", { ascending: false })
        .order("likes_count", { ascending: false })
        .order("replies_count", { ascending: false });
    }
    if (sort === "active") {
      return query.order("is_pinned", { ascending: false })
        .order("last_activity_at", { ascending: false });
    }
    return query.order("is_pinned", { ascending: false })
      .order("created_at", { ascending: false });
  };

  let query = applyOrder(sb.from("threads").select(THREAD_SELECT).eq("is_deleted", false).limit(50));
  if (cat?.id) query = query.eq("category_id", cat.id);

  let data = [];
  if (q) {
    const tag = q.replace(/^#+/, "").trim();
    const safe = q.replaceAll("%", "").replaceAll(",", " ").replace(/^#+/, "");
    let textQuery = applyOrder(sb.from("threads").select(THREAD_SELECT).eq("is_deleted", false).limit(50));
    if (cat?.id) textQuery = textQuery.eq("category_id", cat.id);
    textQuery = textQuery.or(`title.ilike.%${safe}%,body.ilike.%${safe}%`);
    let tagQuery = applyOrder(sb.from("threads").select(THREAD_SELECT).eq("is_deleted", false).limit(50));
    if (cat?.id) tagQuery = tagQuery.eq("category_id", cat.id);
    tagQuery = tagQuery.contains("tags", [tag]);
    const [textRes, tagRes] = await Promise.all([textQuery, tagQuery]);
    if (textRes.error && tagRes.error) {
      listEl.innerHTML = `<div class="error-box">${esc(errText(textRes.error))}</div>`;
      return;
    }
    const byId = new Map();
    [...(tagRes.data || []), ...(textRes.data || [])].forEach((t) => byId.set(t.id, t));
    data = [...byId.values()];
    const key = sort === "popular" ? "likes_count"
      : sort === "active" ? "last_activity_at" : "created_at";
    data.sort((a, b) =>
      (Number(b.is_pinned) - Number(a.is_pinned)) ||
      (key === "likes_count" ? b.likes_count - a.likes_count
        : new Date(b[key]) - new Date(a[key])));
  } else {
    const res = await query;
    if (res.error) {
      listEl.innerHTML = `<div class="error-box">${esc(errText(res.error))}</div>`;
      return;
    }
    data = res.data || [];
  }

  listEl.innerHTML = data.length
    ? data.map(threadCard).join("")
    : `<div class="empty">${q ? "לא נמצאו דיונים התואמים לחיפוש." :
        "עדיין אין דיונים כאן. היו הראשונים לפתוח דיון!"}<br><br>
       <a class="btn" href="#/new">פתיחת דיון חדש</a></div>`;
}

/* ---------- צפייה בדיון ---------- */

function postHtml(post, isReply) {
  const mine = state.user && post.author_id === state.user.id;
  const canManage = mine || isAdmin();
  const helpful = state.helpful.has(post.id);
  return `
  <article class="post ${isReply ? "reply" : ""}" id="post-${post.id}">
    <div class="meta">
      <span class="author-line">${avatarHtml(post.author, "avatar-small")}
        <a href="#/user/${encodeURIComponent(post.author?.username || "")}">${esc(displayName(post.author))}</a>
        ${post.author?.role === "admin" ? `<span class="tag-admin">מנהל</span>` : ""}</span>
      <span>🕐 ${fmtDate(post.created_at)}</span>
      ${post.updated_at !== post.created_at ? `<span>(נערך)</span>` : ""}
    </div>
    <div class="post-body" data-body>${renderBody(post.body)}</div>
    ${attachedImageHtml(post.image_url)}
    <div class="actions">
      <button class="btn btn-small ${helpful ? "active" : "btn-ghost"}" data-action="helpful" data-id="${post.id}">
        💡 תשובה מועילה (${post.likes_count || 0})</button>
      <button class="btn btn-ghost btn-small" data-action="reply" data-id="${post.id}">↩️ השבה</button>
      ${mine ? `<button class="btn btn-ghost btn-small" data-action="edit-post" data-id="${post.id}">✏️ עריכה</button>` : ""}
      ${canManage ? `<button class="btn btn-danger btn-small" data-action="delete-post" data-id="${post.id}">🗑️ מחיקה</button>` : ""}
      ${state.user && !mine ? `<button class="btn btn-ghost btn-small" data-action="report-post" data-id="${post.id}">🚩 דיווח</button>` : ""}
    </div>
    <div class="reply-slot" id="reply-slot-${post.id}"></div>
  </article>`;
}

async function viewThread(id) {
  if (!sb) { app.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase.</div>`; return; }
  app.innerHTML = `<div class="loading">טוען דיון…</div>`;

  const [{ data: t, error }, { data: posts }] = await Promise.all([
    sb.from("threads").select(THREAD_SELECT).eq("id", id).single(),
    sb.from("posts").select(POST_SELECT).eq("thread_id", id).eq("is_deleted", false).order("created_at"),
  ]);
  if (error || !t) {
    app.innerHTML = `<div class="empty">הדיון לא נמצא. <a href="#/">חזרה לבית</a></div>`;
    return;
  }
  sb.rpc("increment_thread_views", { tid: Number(id) }).then(() => {}, () => {});

  setMeta({
    title: `${t.title} | פורום טארוט`,
    description: excerpt(t.body, 200),
    hash: `#/thread/${t.id}`,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "DiscussionForumPosting",
      headline: t.title,
      text: excerpt(t.body, 500),
      datePublished: t.created_at,
      author: { "@type": "Person", name: displayName(t.author) },
      url: `${SITE_URL}#/thread/${t.id}`,
      ...(t.image_url ? { image: t.image_url } : {}),
    },
  });

  const mine = state.user && t.author_id === state.user.id;
  const topLevel = (posts || []).filter((p) => !p.parent_post_id);
  const repliesOf = (pid) => (posts || []).filter((p) => p.parent_post_id === pid);
  const liked = state.likes.has(t.id);
  const following = state.bookmarks.has(t.id);

  // דיונים קשורים מאותה קטגוריה, לקישורים פנימיים
  let related = [];
  if (t.category_id) {
    const { data } = await sb.from("threads").select(THREAD_SELECT)
      .eq("category_id", t.category_id).neq("id", t.id).eq("is_deleted", false)
      .order("last_activity_at", { ascending: false }).limit(3);
    related = data || [];
  }

  app.innerHTML = `
    <p><a href="#/">→ חזרה לכל הדיונים</a></p>
    <article class="thread-head">
      <div class="meta">
        ${t.is_pinned ? `<span class="badge pinned">📌 נעוץ</span>` : ""}
        ${t.is_locked ? `<span class="badge locked">🔒 דיון נעול</span>` : ""}
        <a class="badge" href="#/category/${esc(t.category?.slug || "")}">${esc(t.category?.name || "")}</a>
      </div>
      <h1>${esc(t.title)}</h1>
      <div class="meta">
        <span class="author-line">${avatarHtml(t.author, "avatar-small")}
          <a href="#/user/${encodeURIComponent(t.author?.username || "")}">${esc(displayName(t.author))}</a>
          ${t.author?.role === "admin" ? `<span class="tag-admin">מנהל</span>` : ""}</span>
        <span>🕐 ${fmtDate(t.created_at)}</span>
        <span>💬 ${t.replies_count} תגובות</span>
        <span>👁️ ${t.views_count + 1}</span>
      </div>
      <div class="post-body">${renderBody(t.body)}</div>
      ${attachedImageHtml(t.image_url)}
      ${tagsHtml(t.tags)}
      <div class="actions">
        <button class="btn btn-small ${liked ? "active" : "btn-ghost"}" data-action="like" data-id="${t.id}">
          ⭐ מעניין (${t.likes_count})</button>
        <button class="btn btn-small ${following ? "active" : "btn-ghost"}" data-action="bookmark" data-id="${t.id}">
          🔔 ${following ? "במעקב, התראות פעילות" : "מעקב אחרי הדיון"}</button>
        ${mine ? `<a class="btn btn-ghost btn-small" href="#/edit-thread/${t.id}">✏️ עריכה</a>` : ""}
        ${(mine || isAdmin()) ? `<button class="btn btn-danger btn-small" data-action="delete-thread" data-id="${t.id}">🗑️ מחיקת דיון</button>` : ""}
        ${state.user && !mine ? `<button class="btn btn-ghost btn-small" data-action="report-thread" data-id="${t.id}">🚩 דיווח</button>` : ""}
        ${isAdmin() ? `
          <button class="btn btn-ghost btn-small" data-action="toggle-lock" data-id="${t.id}" data-val="${t.is_locked}">
            ${t.is_locked ? "🔓 פתיחת נעילה" : "🔒 נעילת דיון"}</button>
          <button class="btn btn-ghost btn-small" data-action="toggle-pin" data-id="${t.id}" data-val="${t.is_pinned}">
            ${t.is_pinned ? "📌 ביטול נעיצה" : "📌 נעיצה"}</button>` : ""}
      </div>
    </article>

    <h2 class="section-title">תגובות (${(posts || []).length})</h2>
    <section class="posts">
      ${topLevel.length
        ? topLevel.map((p) => postHtml(p, false) +
            repliesOf(p.id).map((r) => postHtml(r, true)).join("")).join("")
        : `<div class="empty">עדיין אין תגובות. היו הראשונים להגיב.</div>`}
    </section>

    ${t.is_locked && !isAdmin()
      ? `<div class="empty">🔒 הדיון נעול לתגובות חדשות.</div>`
      : `<section class="form-card" style="max-width:none">
           <h1 style="font-size:1.2rem">הוספת תגובה</h1>
           ${state.user ? `
           <form id="post-form">
             <label>התגובה שלכם <span class="hint">(אפשר לתייג משתמש עם @כינוי)</span>
               <textarea name="body" rows="4" required minlength="1" maxlength="10000"
                 placeholder="כתבו תגובה מכבדת ומועילה…"></textarea></label>
             ${imageFieldHtml("צירוף תמונת קלפים")}
             <div class="hp"><label>אל תמלאו<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
             <div class="form-actions"><button class="btn" type="submit">פרסום תגובה</button></div>
           </form>`
           : `<p>כדי להגיב יש <a href="#/login?next=${encodeURIComponent("#/thread/" + t.id)}">להתחבר</a>
              או <a href="#/register">להירשם</a>.</p>`}
         </section>`}

    ${related.length ? `
    <h2 class="section-title">דיונים נוספים בקטגוריה</h2>
    <div class="thread-list">${related.map(threadCard).join("")}</div>` : ""}`;

  const form = document.getElementById("post-form");
  if (form) form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = new FormData(form).get("body").trim();
    if (!spamCheck(body, form) || !clientRateLimit("post", 10)) return;
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true;
    const imageUrl = await resolveImageUrl(form, null);
    if (imageUrl === null && form.querySelector('input[name="image"]')?.files?.length) {
      btn.disabled = false; return;
    }
    const { error: err } = await sb.from("posts")
      .insert({ thread_id: t.id, author_id: state.user.id, body, image_url: imageUrl });
    if (err) { toast(errText(err), true); btn.disabled = false; return; }
    toast("התגובה פורסמה");
    viewThread(t.id);
  });

  app.dataset.threadId = t.id;
}

function replyFormHtml(parentId) {
  if (!state.user) return `<p class="hint">כדי להשיב יש <a href="#/login">להתחבר</a>.</p>`;
  return `
  <form class="reply-form" data-parent="${parentId}">
    <label>השבה לתגובה
      <textarea name="body" rows="3" required maxlength="10000" placeholder="כתבו השבה…"></textarea></label>
    ${imageFieldHtml("צירוף תמונת קלפים")}
    <div class="hp"><label>אל תמלאו<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
    <div class="form-actions">
      <button class="btn btn-small" type="submit">פרסום השבה</button>
      <button class="btn btn-ghost btn-small" type="button" data-action="cancel-reply" data-id="${parentId}">ביטול</button>
    </div>
  </form>`;
}

/* ---------- דיון חדש / עריכת דיון ---------- */

async function viewThreadForm(editId) {
  if (!requireLogin(editId ? `#/edit-thread/${editId}` : "#/new")) return;
  if (!sb) { app.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase.</div>`; return; }
  if (state.profile?.is_banned) {
    app.innerHTML = `<div class="empty">החשבון חסום מפרסום. לפרטים פנו למנהל הפורום.</div>`; return;
  }

  let existing = null;
  if (editId) {
    const { data } = await sb.from("threads").select("*").eq("id", editId).single();
    if (!data || (data.author_id !== state.user.id && !isAdmin())) {
      app.innerHTML = `<div class="empty">אין הרשאה לערוך דיון זה.</div>`; return;
    }
    existing = data;
  }

  app.innerHTML = `
    <section class="form-card" style="max-width:760px">
      <h1>${existing ? "עריכת דיון" : "פתיחת דיון חדש"}</h1>
      <form id="thread-form">
        <label>קטגוריה
          <select name="category_id" required>
            ${state.categories.filter((c) => c.id).map((c) =>
              `<option value="${c.id}" ${existing?.category_id === c.id ? "selected" : ""}>${esc(c.name)}</option>`
            ).join("")}
          </select></label>
        <label>כותרת
          <input type="text" name="title" required minlength="3" maxlength="160"
            value="${esc(existing?.title || "")}" placeholder="למשל: מה משמעות קלף הכוכב בפריסת אהבה?"></label>
        <label>תוכן הדיון / השאלה <span class="hint">(אפשר לתייג משתמש עם @כינוי)</span>
          <textarea name="body" rows="8" required minlength="2" maxlength="10000"
            placeholder="ספרו על השאלה, הקלפים שיצאו וההקשר…">${esc(existing?.body || "")}</textarea></label>
        <label>תגיות <span class="hint">(עד 8 תגיות, מופרדות בפסיקים, למשל: אהבה, קלף הכוכב, פריסה קלטית)</span>
          <input type="text" name="tags" maxlength="300"
            value="${esc((existing?.tags || []).join(", "))}" placeholder="תגית, תגית נוספת"></label>
        ${imageFieldHtml("צירוף תמונת קלפים", existing?.image_url)}
        <div class="hp"><label>אל תמלאו<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
        <div class="form-actions">
          <button class="btn" type="submit">${existing ? "שמירת שינויים" : "פרסום הדיון"}</button>
          <a class="btn btn-ghost" href="${existing ? `#/thread/${existing.id}` : "#/"}">ביטול</a>
        </div>
      </form>
    </section>`;

  document.getElementById("thread-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      category_id: Number(fd.get("category_id")),
      title: fd.get("title").trim(),
      body: fd.get("body").trim(),
      tags: parseTags(fd.get("tags")),
    };
    if (!spamCheck(payload.title + payload.body, e.target)) return;
    if (!existing && !clientRateLimit("thread", 60)) return;
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    const imageUrl = await resolveImageUrl(e.target, existing?.image_url);
    if (imageUrl === null && e.target.querySelector('input[name="image"]')?.files?.length) {
      btn.disabled = false; return;
    }
    payload.image_url = imageUrl;

    if (existing) {
      const { error } = await sb.from("threads").update(payload).eq("id", existing.id);
      if (error) { toast(errText(error), true); btn.disabled = false; return; }
      toast("הדיון עודכן"); go(`#/thread/${existing.id}`);
    } else {
      const { data, error } = await sb.from("threads")
        .insert({ ...payload, author_id: state.user.id }).select("id").single();
      if (error) { toast(errText(error), true); btn.disabled = false; return; }
      // מעקב אוטומטי אחרי הדיון של עצמכם, כדי לקבל התראות על תגובות
      await sb.from("thread_bookmarks")
        .insert({ thread_id: data.id, user_id: state.user.id })
        .then(() => state.bookmarks.add(data.id), () => {});
      toast("הדיון פורסם 🎉"); go(`#/thread/${data.id}`);
    }
  });
}

/* ---------- הרשמה / התחברות / שחזור סיסמה ---------- */

function authGuardConfigured() {
  if (sb) return true;
  app.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase (ראו README).</div>`;
  return false;
}

function viewRegister() {
  if (!authGuardConfigured()) return;
  app.innerHTML = `
    <section class="form-card">
      <h1>הרשמה לפורום</h1>
      <form id="register-form">
        <label>כינוי משתמש <span class="hint">(יוצג בפורום, 2 עד 30 תווים, בלי רווחים)</span>
          <input type="text" name="username" required minlength="2" maxlength="30" autocomplete="username"></label>
        <label>שם תצוגה <span class="hint">(לא חובה)</span>
          <input type="text" name="display_name" maxlength="60" autocomplete="name"></label>
        <label>אימייל
          <input type="email" name="email" required autocomplete="email" dir="ltr"></label>
        <label>סיסמה <span class="hint">(לפחות 6 תווים)</span>
          <input type="password" name="password" required minlength="6" autocomplete="new-password" dir="ltr"></label>
        <div class="form-actions"><button class="btn" type="submit">הרשמה</button></div>
        <p class="hint">כבר רשומים? <a href="#/login">התחברות</a></p>
        <div id="auth-msg"></div>
      </form>
    </section>`;

  document.getElementById("register-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    const { data, error } = await sb.auth.signUp({
      email: fd.get("email").trim(),
      password: fd.get("password"),
      options: {
        data: {
          username: fd.get("username").trim(),
          display_name: fd.get("display_name").trim(),
        },
        emailRedirectTo: location.origin + location.pathname,
      },
    });
    btn.disabled = false;
    const msg = document.getElementById("auth-msg");
    if (error) { msg.innerHTML = `<div class="error-box">${esc(errText(error))}</div>`; return; }
    if (data.session) { toast("נרשמתם בהצלחה, ברוכים הבאים! 🎉"); go("#/"); }
    else msg.innerHTML = `<div class="notice">נשלח אליכם מייל אישור. לחצו על הקישור בו ואז התחברו.</div>`;
  });
}

function viewLogin(params) {
  if (!authGuardConfigured()) return;
  const next = params.get("next") || "#/";
  app.innerHTML = `
    <section class="form-card">
      <h1>התחברות</h1>
      <form id="login-form">
        <label>אימייל
          <input type="email" name="email" required autocomplete="email" dir="ltr"></label>
        <label>סיסמה
          <input type="password" name="password" required autocomplete="current-password" dir="ltr"></label>
        <div class="form-actions"><button class="btn" type="submit">התחברות</button></div>
        <p class="hint">אין חשבון? <a href="#/register">הרשמה</a> ·
           <a href="#/forgot">שכחתי סיסמה</a></p>
        <div id="auth-msg"></div>
      </form>
    </section>`;

  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({
      email: fd.get("email").trim(), password: fd.get("password"),
    });
    btn.disabled = false;
    if (error) {
      document.getElementById("auth-msg").innerHTML =
        `<div class="error-box">${esc(errText(error))}</div>`;
      return;
    }
    toast("התחברתם בהצלחה");
    go(next.startsWith("#/") ? next : "#/");
  });
}

function viewForgot() {
  if (!authGuardConfigured()) return;
  app.innerHTML = `
    <section class="form-card">
      <h1>שחזור סיסמה</h1>
      <p class="hint">הזינו את האימייל שאיתו נרשמתם ונשלח קישור לאיפוס הסיסמה.</p>
      <form id="forgot-form">
        <label>אימייל
          <input type="email" name="email" required autocomplete="email" dir="ltr"></label>
        <div class="form-actions"><button class="btn" type="submit">שליחת קישור איפוס</button></div>
        <div id="auth-msg"></div>
      </form>
    </section>`;

  document.getElementById("forgot-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = new FormData(e.target).get("email").trim();
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: location.origin + location.pathname,
    });
    btn.disabled = false;
    document.getElementById("auth-msg").innerHTML = error
      ? `<div class="error-box">${esc(errText(error))}</div>`
      : `<div class="notice">אם האימייל רשום במערכת, נשלח אליו קישור לאיפוס סיסמה. בדקו גם בספאם.</div>`;
  });
}

function viewResetPassword() {
  if (!authGuardConfigured()) return;
  app.innerHTML = `
    <section class="form-card">
      <h1>קביעת סיסמה חדשה</h1>
      <form id="reset-form">
        <label>סיסמה חדשה <span class="hint">(לפחות 6 תווים)</span>
          <input type="password" name="password" required minlength="6" autocomplete="new-password" dir="ltr"></label>
        <div class="form-actions"><button class="btn" type="submit">שמירת סיסמה</button></div>
        <div id="auth-msg"></div>
      </form>
    </section>`;

  document.getElementById("reset-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const password = new FormData(e.target).get("password");
    const { data: sessionData } = await sb.auth.getSession();
    if (!sessionData.session) {
      document.getElementById("auth-msg").innerHTML =
        `<div class="error-box">קישור האיפוס פג תוקף או שכבר נעשה בו שימוש. <a href="#/forgot">בקשת קישור חדש</a></div>`;
      return;
    }
    const { error } = await sb.auth.updateUser({ password });
    if (error) {
      document.getElementById("auth-msg").innerHTML =
        `<div class="error-box">${esc(errText(error))}</div>`;
      return;
    }
    toast("הסיסמה עודכנה בהצלחה");
    go("#/");
  });
}

/* ---------- פרופיל ומשתמשים ---------- */

async function viewProfile() {
  if (!requireLogin("#/profile")) return;
  if (!authGuardConfigured()) return;
  const p = state.profile;
  app.innerHTML = `
    <section class="form-card">
      <h1>הפרופיל שלי</h1>
      <div class="profile-head">${avatarHtml(p, "avatar-large")}
        <div>
          <strong>${esc(displayName(p))}</strong>
          <div class="hint">@${esc(p?.username || "")}</div>
        </div>
      </div>
      <p class="hint">אימייל: <span dir="ltr">${esc(state.user.email)}</span>
        ${isAdmin() ? ` · <span class="tag-admin">מנהל פורום</span>` : ""}
        ${p?.is_banned ? ` · <span class="tag-blocked">החשבון חסום מפרסום</span>` : ""}</p>
      <div id="my-stats"><div class="loading">טוען מוניטין…</div></div>
      <form id="profile-form">
        <label>כינוי משתמש
          <input type="text" name="username" required minlength="2" maxlength="30" value="${esc(p?.username || "")}"></label>
        <label>שם תצוגה
          <input type="text" name="display_name" maxlength="60" value="${esc(p?.display_name || "")}"></label>
        <label>מיקום <span class="hint">(לא חובה, למשל: חדרה)</span>
          <input type="text" name="location" maxlength="80" value="${esc(p?.location || "")}"></label>
        <label>קצת עליי
          <textarea name="bio" rows="3" maxlength="500" placeholder="למשל: קוראת טארוט, אוהבת פריסות קלטיות…">${esc(p?.bio || "")}</textarea></label>
        ${imageFieldHtml("תמונת פרופיל", p?.avatar_url)}
        <div class="form-actions"><button class="btn" type="submit">שמירת פרופיל</button></div>
        <div id="profile-msg"></div>
      </form>
    </section>
    <h2 class="section-title">הדיונים שלי</h2>
    <div id="my-threads" class="thread-list"><div class="loading">טוען…</div></div>
    <h2 class="section-title">התגובות האחרונות שלי</h2>
    <div id="my-posts"><div class="loading">טוען…</div></div>`;

  document.getElementById("profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    const avatarUrl = await resolveImageUrl(e.target, p?.avatar_url);
    if (avatarUrl === null && e.target.querySelector('input[name="image"]')?.files?.length) {
      btn.disabled = false; return;
    }
    const { error } = await sb.from("profiles").update({
      username: fd.get("username").trim(),
      display_name: fd.get("display_name").trim() || null,
      bio: fd.get("bio").trim() || null,
      location: fd.get("location").trim() || null,
      avatar_url: avatarUrl,
    }).eq("id", state.user.id);
    btn.disabled = false;
    const msg = document.getElementById("profile-msg");
    if (error) { msg.innerHTML = `<div class="error-box">${esc(errText(error))}</div>`; return; }
    await loadProfile(); renderNav();
    msg.innerHTML = `<div class="notice">הפרופיל נשמר.</div>`;
    viewProfile();
  });

  const [stats, threadsRes, postsRes] = await Promise.all([
    loadUserStats(state.user.id),
    sb.from("threads").select(THREAD_SELECT)
      .eq("author_id", state.user.id).eq("is_deleted", false).order("created_at", { ascending: false }).limit(50),
    sb.from("posts").select("*, thread:threads(title)")
      .eq("author_id", state.user.id).eq("is_deleted", false).order("created_at", { ascending: false }).limit(20),
  ]);
  const statsEl = document.getElementById("my-stats");
  if (statsEl) statsEl.innerHTML = statsHtml(stats);
  const threadsEl = document.getElementById("my-threads");
  if (threadsEl) {
    threadsEl.innerHTML = threadsRes.data?.length
      ? threadsRes.data.map(threadCard).join("")
      : `<div class="empty">עדיין לא פתחתם דיונים. <a href="#/new">פתיחת דיון ראשון</a></div>`;
  }
  const postsEl = document.getElementById("my-posts");
  if (postsEl) postsEl.innerHTML = postHistoryHtml(postsRes.data);
}

function postHistoryHtml(posts) {
  if (!posts?.length) return `<div class="empty">אין תגובות עדיין.</div>`;
  return `<div class="thread-list">${posts.map((post) => `
    <article class="thread-card">
      <div class="meta"><span>🕐 ${fmtDate(post.created_at)}</span>
        <span>💡 ${post.likes_count || 0} מועיל</span></div>
      <p class="thread-excerpt">${esc(post.body)}</p>
      <a href="#/thread/${post.thread_id}">לדיון: ${esc(post.thread?.title || "צפייה בדיון")}</a>
    </article>`).join("")}</div>`;
}

async function viewUser(username) {
  if (!sb) { app.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase.</div>`; return; }
  app.innerHTML = `<div class="loading">טוען פרופיל…</div>`;
  const { data: p } = await sb.from("profiles").select("*").eq("username", username).single();
  if (!p) { app.innerHTML = `<div class="empty">המשתמש לא נמצא.</div>`; return; }
  setMeta({
    title: `${displayName(p)} | פורום טארוט`,
    description: p.bio || `הדיונים והתגובות של ${displayName(p)} בפורום הטארוט`,
    hash: `#/user/${encodeURIComponent(p.username)}`,
  });
  const [stats, threadsRes, postsRes] = await Promise.all([
    loadUserStats(p.id),
    sb.from("threads").select(THREAD_SELECT)
      .eq("author_id", p.id).eq("is_deleted", false).order("created_at", { ascending: false }).limit(50),
    sb.from("posts").select("*, thread:threads(title)")
      .eq("author_id", p.id).eq("is_deleted", false).order("created_at", { ascending: false }).limit(20),
  ]);
  const isSelf = state.user?.id === p.id;
  app.innerHTML = `
    <section class="thread-head">
      <div class="profile-head">${avatarHtml(p, "avatar-large")}
        <div>
          <h1 style="margin:0">${esc(displayName(p))}
            ${p.role === "admin" ? `<span class="tag-admin">(מנהל)</span>` : ""}</h1>
          <div class="meta"><span>@${esc(p.username)}</span>
            <span>חבר/ה מאז ${fmtDate(p.created_at)}</span>
            ${p.location ? `<span>📍 ${esc(p.location)}</span>` : ""}</div>
        </div>
      </div>
      ${p.bio ? `<div class="post-body">${esc(p.bio)}</div>` : ""}
      ${statsHtml(stats)}
      <div class="actions">
        ${isSelf
          ? `<a class="btn btn-ghost btn-small" href="#/profile">עריכת הפרופיל שלי</a>`
          : `<button class="btn btn-small" data-action="start-conversation" data-id="${p.id}">✉️ שליחת הודעה פרטית</button>`}
      </div>
    </section>
    <h2 class="section-title">דיונים של ${esc(displayName(p))}</h2>
    <div class="thread-list">${threadsRes.data?.length ? threadsRes.data.map(threadCard).join("")
      : `<div class="empty">אין דיונים עדיין.</div>`}</div>
    <h2 class="section-title">תגובות אחרונות</h2>
    ${postHistoryHtml(postsRes.data)}`;
}

async function viewBookmarks() {
  if (!requireLogin("#/bookmarks")) return;
  if (!authGuardConfigured()) return;
  app.innerHTML = `<h2 class="section-title">🔔 דיונים במעקב</h2>
    <p class="hint">דיונים שאתם עוקבים אחריהם. תקבלו התראה על כל תגובה חדשה בהם.</p>
    <div class="thread-list" id="bm-list"><div class="loading">טוען…</div></div>`;
  const { data: marks } = await sb.from("thread_bookmarks")
    .select("thread_id, created_at").eq("user_id", state.user.id)
    .order("created_at", { ascending: false });
  const ids = (marks || []).map((m) => m.thread_id);
  if (!ids.length) {
    document.getElementById("bm-list").innerHTML =
      `<div class="empty">אין דיונים במעקב עדיין. בתוך דיון לחצו ״מעקב אחרי הדיון״.</div>`;
    return;
  }
  const { data } = await sb.from("threads").select(THREAD_SELECT).in("id", ids).eq("is_deleted", false);
  const byId = new Map((data || []).map((t) => [t.id, t]));
  document.getElementById("bm-list").innerHTML =
    ids.map((id) => byId.get(id)).filter(Boolean).map(threadCard).join("");
}

/* ---------- התראות ---------- */

const NOTIFICATION_TEXT = {
  reply: "הגיב/ה בדיון שלכם",
  reply_to_comment: "השיב/ה לתגובה שלכם",
  follow: "הגיב/ה בדיון שאתם עוקבים אחריו",
  mention: "תייג/ה אתכם",
  message: "שלח/ה לכם הודעה פרטית",
};

async function viewNotifications() {
  if (!requireLogin("#/notifications")) return;
  if (!authGuardConfigured()) return;
  app.innerHTML = `<div class="loading">טוען התראות…</div>`;
  const { data, error } = await sb.from("notifications")
    .select("*, actor:profiles!actor_id(username,display_name,avatar_url), thread:threads(title)")
    .eq("user_id", state.user.id)
    .order("created_at", { ascending: false }).limit(100);
  if (error) { app.innerHTML = `<div class="error-box">${esc(errText(error))}</div>`; return; }

  app.innerHTML = `
    <div class="toolbar">
      <h2 class="section-title" style="margin:0">🔔 התראות</h2>
      <span class="spacer"></span>
      ${(data || []).some((n) => !n.is_read)
        ? `<button class="btn btn-ghost btn-small" data-action="mark-all-read">סימון הכול כנקרא</button>` : ""}
    </div>
    <div class="notification-list">
      ${data?.length ? data.map((n) => {
        const target = n.type === "message" && n.conversation_id
          ? `#/messages/${n.conversation_id}`
          : n.thread_id ? `#/thread/${n.thread_id}` : "#/notifications";
        return `
        <a class="notification ${n.is_read ? "" : "unread"}" href="${target}"
           data-action="open-notification" data-id="${n.id}">
          ${avatarHtml(n.actor, "avatar-small")}
          <span class="notification-text">
            <strong>${esc(displayName(n.actor))}</strong>
            ${esc(NOTIFICATION_TEXT[n.type] || "עדכון חדש")}
            ${n.thread?.title ? `: <em>${esc(n.thread.title)}</em>` : ""}
            <small>${fmtDate(n.created_at)}</small>
          </span>
          ${n.is_read ? "" : `<span class="unread-dot" aria-label="לא נקרא"></span>`}
        </a>`;
      }).join("") : `<div class="empty">אין התראות עדיין. תגובות, תיוגים והודעות יופיעו כאן.</div>`}
    </div>`;
}

/* ---------- הודעות פרטיות ---------- */

async function viewMessages() {
  if (!requireLogin("#/messages")) return;
  if (!authGuardConfigured()) return;
  app.innerHTML = `<div class="loading">טוען הודעות…</div>`;
  const { data: convs, error } = await sb.from("conversations")
    .select("*").order("last_message_at", { ascending: false }).limit(100);
  if (error) { app.innerHTML = `<div class="error-box">${esc(errText(error))}</div>`; return; }
  if (!convs?.length) {
    app.innerHTML = `<h2 class="section-title">✉️ הודעות פרטיות</h2>
      <div class="empty">אין שיחות עדיין. אפשר לפתוח שיחה מעמוד הפרופיל של כל משתמש.</div>`;
    return;
  }
  const otherIds = convs.map((c) => c.user_a === state.user.id ? c.user_b : c.user_a);
  const [{ data: profiles }, { data: recent }] = await Promise.all([
    sb.from("profiles").select("id,username,display_name,avatar_url,role").in("id", otherIds),
    sb.from("messages").select("*")
      .in("conversation_id", convs.map((c) => c.id))
      .order("created_at", { ascending: false }).limit(300),
  ]);
  const profileById = new Map((profiles || []).map((p) => [p.id, p]));
  const lastByConv = new Map();
  const unreadByConv = new Map();
  (recent || []).forEach((m) => {
    if (!lastByConv.has(m.conversation_id)) lastByConv.set(m.conversation_id, m);
    if (!m.read_at && m.sender_id !== state.user.id) {
      unreadByConv.set(m.conversation_id, (unreadByConv.get(m.conversation_id) || 0) + 1);
    }
  });

  app.innerHTML = `
    <h2 class="section-title">✉️ הודעות פרטיות</h2>
    <div class="notification-list">
      ${convs.map((c) => {
        const other = profileById.get(c.user_a === state.user.id ? c.user_b : c.user_a);
        const last = lastByConv.get(c.id);
        const unread = unreadByConv.get(c.id) || 0;
        return `
        <a class="notification ${unread ? "unread" : ""}" href="#/messages/${c.id}">
          ${avatarHtml(other, "avatar-small")}
          <span class="notification-text">
            <strong>${esc(displayName(other))}</strong>
            <span>${last ? esc(excerpt(last.body, 90)) : "שיחה חדשה, עדיין בלי הודעות"}</span>
            <small>${fmtDate(c.last_message_at)}</small>
          </span>
          ${unread ? `<span class="nav-badge">${unread}</span>` : ""}
        </a>`;
      }).join("")}
    </div>`;
}

let conversationTimer = null;

async function viewConversation(id) {
  if (!requireLogin(`#/messages/${id}`)) return;
  if (!authGuardConfigured()) return;
  app.innerHTML = `<div class="loading">טוען שיחה…</div>`;
  const { data: conv, error } = await sb.from("conversations")
    .select("*").eq("id", id).single();
  if (error || !conv) {
    app.innerHTML = `<div class="empty">השיחה לא נמצאה. <a href="#/messages">חזרה להודעות</a></div>`;
    return;
  }
  const otherId = conv.user_a === state.user.id ? conv.user_b : conv.user_a;
  const [{ data: other }, { data: messages }] = await Promise.all([
    sb.from("profiles").select("id,username,display_name,avatar_url,role").eq("id", otherId).single(),
    sb.from("messages").select("*").eq("conversation_id", id)
      .order("created_at", { ascending: true }).limit(200),
  ]);

  // סימון הודעות נכנסות כנקראו
  const unreadIds = (messages || [])
    .filter((m) => !m.read_at && m.sender_id !== state.user.id).map((m) => m.id);
  if (unreadIds.length) {
    await sb.from("messages").update({ read_at: new Date().toISOString() }).in("id", unreadIds);
    loadUnreadCounts();
  }

  app.innerHTML = `
    <p><a href="#/messages">→ חזרה לכל השיחות</a></p>
    <section class="thread-head">
      <div class="profile-head">${avatarHtml(other, "avatar-large")}
        <div>
          <h1 style="margin:0;font-size:1.4rem">
            <a href="#/user/${encodeURIComponent(other?.username || "")}">${esc(displayName(other))}</a>
          </h1>
          <div class="meta"><span>@${esc(other?.username || "")}</span></div>
        </div>
      </div>
      <div class="chat" id="chat">
        ${messages?.length ? messages.map((m) => `
          <div class="chat-row ${m.sender_id === state.user.id ? "mine" : "theirs"}">
            <div class="chat-bubble">
              <div>${renderBody(m.body)}</div>
              <small>${fmtDate(m.created_at)}</small>
            </div>
          </div>`).join("")
          : `<div class="empty">עדיין אין הודעות בשיחה. שלחו את הראשונה.</div>`}
      </div>
      ${state.profile?.is_banned
        ? `<div class="empty">החשבון חסום משליחת הודעות.</div>`
        : `<form id="message-form" class="message-form">
             <textarea name="body" rows="2" required maxlength="2000"
               placeholder="כתבו הודעה פרטית…"></textarea>
             <button class="btn" type="submit">שליחה</button>
           </form>`}
    </section>`;

  const chat = document.getElementById("chat");
  if (chat) chat.scrollTop = chat.scrollHeight;

  const form = document.getElementById("message-form");
  if (form) form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = new FormData(form).get("body").trim();
    if (!body || !clientRateLimit("message", 3)) return;
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true;
    const { error: err } = await sb.from("messages")
      .insert({ conversation_id: id, sender_id: state.user.id, body });
    if (err) { toast(errText(err), true); btn.disabled = false; return; }
    viewConversation(id);
  });

  // רענון עדין של השיחה כל עוד נשארים בה
  clearInterval(conversationTimer);
  conversationTimer = setInterval(() => {
    if (location.hash === `#/messages/${id}` &&
        !document.querySelector("#message-form textarea")?.value) {
      viewConversation(id);
    } else if (location.hash !== `#/messages/${id}`) {
      clearInterval(conversationTimer);
    }
  }, 20000);
}

/* ---------- ממשק ניהול ---------- */

async function viewAdmin() {
  if (!requireLogin("#/admin")) return;
  if (!authGuardConfigured()) return;
  if (!isAdmin()) {
    app.innerHTML = `<div class="empty">אזור זה מיועד למנהלי הפורום בלבד.</div>`; return;
  }
  app.innerHTML = `<div class="loading">טוען ניהול…</div>`;

  const [{ data: users }, { data: recent }, { data: reports }] = await Promise.all([
    sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(200),
    sb.from("threads").select(THREAD_SELECT).order("created_at", { ascending: false }).limit(20),
    sb.from("reports")
      .select("*, reporter:profiles!reporter_id(username,display_name), thread:threads(title), post:posts(body,thread_id)")
      .order("created_at", { ascending: false }).limit(100),
  ]);
  const openReports = (reports || []).filter((r) => r.status === "open");
  const handledReports = (reports || []).filter((r) => r.status !== "open").slice(0, 10);

  const reportHtml = (r) => `
    <article class="thread-card">
      <div class="meta">
        <span class="badge ${r.status === "open" ? "locked" : ""}">
          ${r.status === "open" ? "ממתין לטיפול" : r.status === "resolved" ? "טופל" : "נדחה"}</span>
        <span>דיווח מאת ${esc(displayName(r.reporter))}</span>
        <span>🕐 ${fmtDate(r.created_at)}</span>
      </div>
      <p class="thread-excerpt">סיבה: ${esc(r.reason)}</p>
      ${r.thread_id ? `<p>דיון מדווח: <a href="#/thread/${r.thread_id}">${esc(r.thread?.title || "צפייה בדיון")}</a></p>` : ""}
      ${r.post_id ? `<p>תגובה מדווחת: ${esc(excerpt(r.post?.body || "", 140))}
        ${r.post?.thread_id ? `<a href="#/thread/${r.post.thread_id}">לצפייה בדיון</a>` : ""}</p>` : ""}
      ${r.status === "open" ? `
      <div class="actions">
        <button class="btn btn-small" data-action="report-resolve" data-id="${r.id}">סימון כטופל</button>
        <button class="btn btn-ghost btn-small" data-action="report-dismiss" data-id="${r.id}">דחיית הדיווח</button>
        ${r.thread_id ? `<button class="btn btn-danger btn-small" data-action="delete-thread" data-id="${r.thread_id}">מחיקת הדיון</button>` : ""}
        ${r.post_id ? `<button class="btn btn-danger btn-small" data-action="delete-post" data-id="${r.post_id}">מחיקת התגובה</button>` : ""}
      </div>` : ""}
    </article>`;

  app.innerHTML = `
    <h2 class="section-title">🛡️ ניהול הפורום</h2>

    <h3 class="section-title">🚩 דיווחים ממתינים (${openReports.length})</h3>
    <div class="thread-list">${openReports.length ? openReports.map(reportHtml).join("")
      : `<div class="empty">אין דיווחים ממתינים. הקהילה רגועה.</div>`}</div>
    ${handledReports.length ? `
      <h3 class="section-title">דיווחים שטופלו לאחרונה</h3>
      <div class="thread-list">${handledReports.map(reportHtml).join("")}</div>` : ""}

    <h3 class="section-title">משתמשים (${(users || []).length})</h3>
    <div class="table-scroll"><table>
      <thead><tr><th>כינוי</th><th>שם תצוגה</th><th>תפקיד</th><th>סטטוס</th><th>הצטרף</th><th>פעולות</th></tr></thead>
      <tbody>
      ${(users || []).map((u) => `
        <tr>
          <td><span class="author-line">${avatarHtml(u, "avatar-small")}
            <a href="#/user/${encodeURIComponent(u.username)}">${esc(u.username)}</a></span></td>
          <td>${esc(u.display_name || "ללא")}</td>
          <td>${u.role === "admin" ? `<span class="tag-admin">מנהל</span>` : "משתמש"}</td>
          <td>${u.is_banned ? `<span class="tag-blocked">חסום</span>` : "פעיל"}</td>
          <td>${fmtDate(u.created_at)}</td>
          <td>
            ${u.id === state.user.id ? `<span class="hint">זה אתם</span>` : `
            <button class="btn btn-ghost btn-small" data-action="admin-toggle-block" data-id="${u.id}" data-val="${u.is_banned}">
              ${u.is_banned ? "ביטול חסימה" : "חסימה"}</button>
            <button class="btn btn-ghost btn-small" data-action="admin-toggle-role" data-id="${u.id}" data-val="${u.role}">
              ${u.role === "admin" ? "הסרת ניהול" : "הפיכה למנהל"}</button>`}
          </td>
        </tr>`).join("")}
      </tbody></table></div>

    <h3 class="section-title">קטגוריות</h3>
    <div class="table-scroll"><table>
      <thead><tr><th>שם</th><th>כתובת</th><th>תיאור</th><th>סדר</th><th>פעולות</th></tr></thead>
      <tbody>
      ${state.categories.filter((c) => c.id).map((c) => `
        <tr>
          <td>${esc(c.name)}</td><td dir="ltr">${esc(c.slug)}</td>
          <td>${esc(c.description || "ללא")}</td><td>${c.sort_order}</td>
          <td>
            <button class="btn btn-ghost btn-small" data-action="admin-edit-category" data-id="${c.id}">עריכה</button>
            <button class="btn btn-danger btn-small" data-action="admin-delete-category" data-id="${c.id}">מחיקה</button>
          </td>
        </tr>`).join("")}
      </tbody></table></div>

    <section class="form-card" style="max-width:none">
      <h1 style="font-size:1.2rem" id="cat-form-title">הוספת קטגוריה</h1>
      <form id="category-form">
        <input type="hidden" name="id">
        <label>שם הקטגוריה
          <input type="text" name="name" required minlength="2" maxlength="80"></label>
        <label>כתובת הקטגוריה <span class="hint">(אנגלית קטנה ומספרים, מופיעה בכתובת העמוד)</span>
          <input type="text" name="slug" required pattern="[a-z0-9-]+" dir="ltr" placeholder="my-category"></label>
        <label>תיאור
          <input type="text" name="description" maxlength="300"></label>
        <label>סמל <span class="hint">(תו אחד, למשל ☾)</span>
          <input type="text" name="icon" maxlength="4"></label>
        <label>סדר תצוגה
          <input type="text" name="sort_order" inputmode="numeric" value="0" dir="ltr"></label>
        <div class="form-actions">
          <button class="btn" type="submit">שמירת קטגוריה</button>
          <button class="btn btn-ghost" type="button" id="cat-form-reset">ניקוי</button>
        </div>
      </form>
    </section>

    <h3 class="section-title">דיונים אחרונים (פיקוח)</h3>
    <div class="thread-list">${(recent || []).map(threadCard).join("") ||
      `<div class="empty">אין דיונים.</div>`}</div>
    <p class="hint">מחיקת דיונים ותגובות, נעילה ונעיצה נעשות מתוך עמוד הדיון עצמו.</p>`;

  const form = document.getElementById("category-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      name: fd.get("name").trim(),
      slug: fd.get("slug").trim().toLowerCase(),
      description: fd.get("description").trim() || null,
      icon: fd.get("icon").trim() || null,
      sort_order: parseInt(fd.get("sort_order"), 10) || 0,
    };
    const id = fd.get("id");
    const { error } = id
      ? await sb.from("categories").update(payload).eq("id", id)
      : await sb.from("categories").insert(payload);
    if (error) { toast(errText(error), true); return; }
    toast("הקטגוריה נשמרה");
    await loadCategories(); viewAdmin();
  });
  document.getElementById("cat-form-reset").addEventListener("click", () => {
    form.reset(); form.elements.namedItem("id").value = "";
    document.getElementById("cat-form-title").textContent = "הוספת קטגוריה";
  });
}

/* ---------- פעולות (האצלת אירועים) ---------- */

async function refreshThreadView() {
  const id = app.dataset.threadId;
  if (id && location.hash.startsWith("#/thread/")) viewThread(id);
}

async function submitReport(target) {
  if (!requireLogin(location.hash)) return;
  const reason = prompt("מה הבעיה בתוכן הזה? כתבו בקצרה והמנהל יבדוק.");
  if (reason === null) return;
  if (reason.trim().length < 2) { toast("יש לכתוב סיבה קצרה לדיווח", true); return; }
  const { error } = await sb.from("reports")
    .insert({ reporter_id: state.user.id, reason: reason.trim().slice(0, 500), ...target });
  if (error) { toast(errText(error), true); return; }
  toast("הדיווח נשלח למנהל, תודה על הערנות");
}

document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;

  if (action === "logout") {
    await sb?.auth.signOut();
    toast("התנתקתם");
    go("#/");
    return;
  }

  if (action === "like" || action === "bookmark") {
    if (!requireLogin(location.hash)) return;
    const table = action === "like" ? "thread_likes" : "thread_bookmarks";
    const set = action === "like" ? state.likes : state.bookmarks;
    const threadId = Number(id);
    btn.disabled = true;
    const { error } = set.has(threadId)
      ? await sb.from(table).delete().eq("thread_id", threadId).eq("user_id", state.user.id)
      : await sb.from(table).insert({ thread_id: threadId, user_id: state.user.id });
    if (error) { toast(errText(error), true); btn.disabled = false; return; }
    set.has(threadId) ? set.delete(threadId) : set.add(threadId);
    if (action === "bookmark") {
      toast(set.has(threadId) ? "עוקבים אחרי הדיון, תקבלו התראות על תגובות" : "המעקב אחרי הדיון בוטל");
    }
    refreshThreadView();
    return;
  }

  if (action === "helpful") {
    if (!requireLogin(location.hash)) return;
    btn.disabled = true;
    const postId = Number(id);
    const { error } = state.helpful.has(postId)
      ? await sb.from("post_likes").delete().eq("post_id", postId).eq("user_id", state.user.id)
      : await sb.from("post_likes").insert({ post_id: postId, user_id: state.user.id });
    if (error) { toast(errText(error), true); btn.disabled = false; return; }
    state.helpful.has(postId) ? state.helpful.delete(postId) : state.helpful.add(postId);
    refreshThreadView();
    return;
  }

  if (action === "report-thread") { submitReport({ thread_id: Number(id) }); return; }
  if (action === "report-post") { submitReport({ post_id: Number(id) }); return; }

  if (action === "report-resolve" || action === "report-dismiss") {
    const { error } = await sb.from("reports").update({
      status: action === "report-resolve" ? "resolved" : "dismissed",
      resolved_by: state.user.id,
      resolved_at: new Date().toISOString(),
    }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast("הדיווח עודכן"); viewAdmin();
    return;
  }

  if (action === "open-notification") {
    // הקישור עצמו מנווט, כאן רק מסמנים נקרא
    sb.from("notifications").update({ is_read: true }).eq("id", id)
      .then(() => loadUnreadCounts(), () => {});
    return;
  }

  if (action === "mark-all-read") {
    const { error } = await sb.from("notifications")
      .update({ is_read: true }).eq("user_id", state.user.id).eq("is_read", false);
    if (error) { toast(errText(error), true); return; }
    await loadUnreadCounts();
    viewNotifications();
    return;
  }

  if (action === "start-conversation") {
    if (!requireLogin(location.hash)) return;
    btn.disabled = true;
    const { data, error } = await sb.rpc("start_conversation", { p_other: id });
    btn.disabled = false;
    if (error) { toast(errText(error), true); return; }
    go(`#/messages/${data}`);
    return;
  }

  if (action === "reply") {
    const slot = document.getElementById(`reply-slot-${id}`);
    slot.innerHTML = slot.innerHTML ? "" : replyFormHtml(id);
    slot.querySelector("textarea")?.focus();
    return;
  }
  if (action === "cancel-reply") {
    document.getElementById(`reply-slot-${id}`).innerHTML = "";
    return;
  }

  if (action === "edit-post") {
    const article = document.getElementById(`post-${id}`);
    const bodyEl = article.querySelector("[data-body]");
    const current = bodyEl.textContent;
    bodyEl.innerHTML = `
      <form class="edit-post-form" data-id="${id}">
        <textarea name="body" rows="4" required maxlength="10000">${esc(current)}</textarea>
        <div class="form-actions">
          <button class="btn btn-small" type="submit">שמירה</button>
          <button class="btn btn-ghost btn-small" type="button" data-action="cancel-edit-post">ביטול</button>
        </div>
      </form>`;
    return;
  }
  if (action === "cancel-edit-post") { refreshThreadView(); return; }

  if (action === "delete-post") {
    if (!confirm("למחוק את התגובה?")) return;
    const { error } = await sb.from("posts").delete().eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast("התגובה נמחקה");
    if (location.hash.startsWith("#/admin")) viewAdmin(); else refreshThreadView();
    return;
  }

  if (action === "delete-thread") {
    if (!confirm("למחוק את הדיון וכל התגובות שלו? פעולה זו אינה הפיכה.")) return;
    const { error } = await sb.from("threads").delete().eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast("הדיון נמחק");
    if (location.hash.startsWith("#/admin")) viewAdmin(); else go("#/");
    return;
  }

  if (action === "toggle-lock" || action === "toggle-pin") {
    const field = action === "toggle-lock" ? "is_locked" : "is_pinned";
    const { error } = await sb.from("threads")
      .update({ [field]: btn.dataset.val !== "true" }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    refreshThreadView();
    return;
  }

  if (action === "admin-toggle-block") {
    const blocked = btn.dataset.val === "true";
    if (!confirm(blocked ? "לבטל את חסימת המשתמש?" : "לחסום את המשתמש מפרסום?")) return;
    const { error } = await sb.from("profiles")
      .update({ is_banned: !blocked }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast(blocked ? "החסימה בוטלה" : "המשתמש נחסם"); viewAdmin();
    return;
  }

  if (action === "admin-toggle-role") {
    const isAdm = btn.dataset.val === "admin";
    if (!confirm(isAdm ? "להסיר הרשאות מנהל?" : "להעניק הרשאות מנהל מלאות?")) return;
    const { error } = await sb.from("profiles")
      .update({ role: isAdm ? "member" : "admin" }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast("התפקיד עודכן"); viewAdmin();
    return;
  }

  if (action === "admin-edit-category") {
    const c = state.categories.find((x) => x.id === Number(id));
    const form = document.getElementById("category-form");
    if (!c || !form) return;
    const els = form.elements;
    els.namedItem("id").value = c.id;
    els.namedItem("name").value = c.name;
    els.namedItem("slug").value = c.slug;
    els.namedItem("description").value = c.description || "";
    els.namedItem("icon").value = c.icon || "";
    els.namedItem("sort_order").value = c.sort_order;
    document.getElementById("cat-form-title").textContent = `עריכת קטגוריה: ${c.name}`;
    form.scrollIntoView({ behavior: "smooth" });
    return;
  }

  if (action === "admin-delete-category") {
    if (!confirm("למחוק את הקטגוריה? אי אפשר למחוק קטגוריה שיש בה דיונים.")) return;
    const { error } = await sb.from("categories").delete().eq("id", id);
    if (error) { toast("לא ניתן למחוק: כנראה שיש דיונים בקטגוריה זו", true); return; }
    toast("הקטגוריה נמחקה");
    await loadCategories(); viewAdmin();
  }
});

// טפסי השבה ועריכת תגובה (נוצרים דינמית)
document.addEventListener("submit", async (e) => {
  const replyForm = e.target.closest(".reply-form");
  if (replyForm) {
    e.preventDefault();
    const body = new FormData(replyForm).get("body").trim();
    if (!spamCheck(body, replyForm) || !clientRateLimit("post", 10)) return;
    const imageUrl = await resolveImageUrl(replyForm, null);
    if (imageUrl === null && replyForm.querySelector('input[name="image"]')?.files?.length) return;
    const { error } = await sb.from("posts").insert({
      thread_id: Number(app.dataset.threadId),
      parent_post_id: Number(replyForm.dataset.parent),
      author_id: state.user.id,
      body,
      image_url: imageUrl,
    });
    if (error) { toast(errText(error), true); return; }
    toast("ההשבה פורסמה"); refreshThreadView();
    return;
  }
  const editForm = e.target.closest(".edit-post-form");
  if (editForm) {
    e.preventDefault();
    const body = new FormData(editForm).get("body").trim();
    const { error } = await sb.from("posts")
      .update({ body }).eq("id", editForm.dataset.id);
    if (error) { toast(errText(error), true); return; }
    toast("התגובה עודכנה"); refreshThreadView();
  }
});

/* ---------- ניתוב ---------- */

function route() {
  const hash = location.hash || "#/";
  // קישור איפוס סיסמה של Supabase מגיע כ-hash עם type=recovery וטוקן.
  // מציגים מיד את טופס קביעת הסיסמה החדשה.
  if (hash.includes("type=recovery")) return viewResetPassword();
  if (!hash.startsWith("#/")) return;
  const [path, queryString] = hash.slice(2).split("?");
  const params = new URLSearchParams(queryString || "");
  const parts = path.split("/").filter(Boolean);
  app.dataset.threadId = "";
  clearInterval(conversationTimer);
  window.scrollTo(0, 0);
  setMeta({ hash });

  if (parts.length === 0) return viewHome(params);
  if (parts[0] === "category" && parts[1]) {
    params.set("cat", decodeURIComponent(parts[1]));
    return viewHome(params);
  }
  if (parts[0] === "thread" && parts[1]) return viewThread(parts[1]);
  if (parts[0] === "new") return viewThreadForm(null);
  if (parts[0] === "edit-thread" && parts[1]) return viewThreadForm(parts[1]);
  if (parts[0] === "register") return viewRegister();
  if (parts[0] === "login") return viewLogin(params);
  if (parts[0] === "forgot") return viewForgot();
  if (parts[0] === "reset-password") return viewResetPassword();
  if (parts[0] === "profile") return viewProfile();
  if (parts[0] === "bookmarks") return viewBookmarks();
  if (parts[0] === "notifications") return viewNotifications();
  if (parts[0] === "messages" && parts[1]) return viewConversation(parts[1]);
  if (parts[0] === "messages") return viewMessages();
  if (parts[0] === "admin") return viewAdmin();
  if (parts[0] === "user" && parts[1]) return viewUser(decodeURIComponent(parts[1]));
  app.innerHTML = `<div class="empty">העמוד לא נמצא. <a href="#/">חזרה לבית</a></div>`;
}

/* ---------- אתחול ---------- */

async function init() {
  const isRecovery = location.hash.includes("type=recovery");
  if (sb) {
    sb.auth.onAuthStateChange((event, session) => {
      state.user = session?.user || null;
      setTimeout(async () => {
        await loadProfile();
        await loadMyMarks();
        renderNav();
        loadUnreadCounts();
        if (event === "PASSWORD_RECOVERY" && !location.hash.startsWith("#/reset-password")) {
          go("#/reset-password"); route();
        } else if (event === "SIGNED_OUT") route();
      }, 0);
    });
  }
  // העמוד מוצג מיד. סשן וקטגוריות נטענים ברקע ולא חוסמים את התצוגה.
  state.categories = FALLBACK_CATEGORIES;
  renderNav();
  window.addEventListener("hashchange", route);
  if (isRecovery) viewResetPassword();
  else route();
  (async () => {
    if (sb) {
      const { data } = await sb.auth.getSession();
      state.user = data.session?.user || null;
      await loadProfile();
      await loadMyMarks();
    }
    await loadCategories();
    renderNav();
    loadUnreadCounts();
    if (!isRecovery && (location.hash === "#/" || location.hash === "")) route();
  })();
}

init();
