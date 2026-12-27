// פורום טארוט: אפליקציית צד לקוח (ונילה JS, בלי build step)
// Backend: Supabase (Auth + Postgres + Storage + RLS) במסלול החינמי.
import { SUPABASE_URL, SUPABASE_ANON_KEY, FORUM_NAME, FORUM_TAGLINE } from "../config.js";
import { TAROT_CARDS } from "./cards-data.js";

const BRAND_NAME = "משה זוהר | פורום הטארוט והמיסטיקה";
const BRAND_SLOGAN = "המקום שבו הסמלים מקבלים משמעות";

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
  followingUsers: new Set(),
};

const FALLBACK_CATEGORIES = [
  { slug: "welcome",     name: "קבלת פנים והיכרות",        description: "ברוכים הבאים לקהילה, הציגו את עצמכם והכירו חברים חדשים", icon: "✿", sort_order: 1 },
  { slug: "beginners",   name: "טארוט למתחילים",           description: "צעדים ראשונים בעולם הטארוט, שאלות בסיס ותרגול מודרך", icon: "☾", sort_order: 2 },
  { slug: "cards",       name: "לימוד 78 קלפי הטארוט",      description: "משמעות כל הקלפים, סמליות, יסודות ופירושים מעמיקים", icon: "✦", sort_order: 3 },
  { slug: "reversed",    name: "קלפים הפוכים",             description: "איך לקרוא קלפים הפוכים ומה הם מוסיפים לפריסה", icon: "↺", sort_order: 4 },
  { slug: "symbols",     name: "סמלים וצירופי קלפים",       description: "סמלים חוזרים, צירופים ויחסים בין קלפים בפריסה", icon: "✧", sort_order: 5 },
  { slug: "spreads",     name: "פריסות טארוט",             description: "פריסות מוכרות ומקוריות, שיטות קריאה ופירוש משותף", icon: "♆", sort_order: 6 },
  { slug: "love",        name: "אהבה ומערכות יחסים",        description: "שאלות ודיונים על אהבה, זוגיות ומערכות יחסים", icon: "♥", sort_order: 7 },
  { slug: "career",      name: "עבודה קריירה וכספים",       description: "עבודה, פרנסה, עסקים והחלטות כלכליות", icon: "♜", sort_order: 8 },
  { slug: "yes-no",      name: "עזרה בפירוש פריסות",        description: "הביאו פריסה וקבלו עזרה בפירוש, כולל שאלות כן ולא", icon: "?", sort_order: 9 },
  { slug: "general",     name: "התייעצות בין קוראי טארוט",   description: "התייעצות מקצועית בין קוראי טארוט על קריאות ומקרים", icon: "☉", sort_order: 10 },
  { slug: "numerology",  name: "נומרולוגיה",               description: "מספרי גורל, שנה אישית ומשמעות המספרים בחיים", icon: "⑦", sort_order: 11 },
  { slug: "astrology",   name: "אסטרולוגיה",               description: "מפות לידה, מזלות, בתים והשפעות כוכבים", icon: "♇", sort_order: 12 },
  { slug: "spiritual",   name: "קבלה ומיסטיקה",            description: "קבלה, רוחניות, התפתחות אישית וחיבור פנימי", icon: "✶", sort_order: 13 },
  { slug: "professional",name: "טארוט כמקצוע",             description: "עבודה עם לקוחות, אתיקה, תמחור ובניית פרקטיקה", icon: "⚖", sort_order: 14 },
  { slug: "community",   name: "שיחות חופשיות וקהילה",      description: "שיחות חופשיות, אירועים, מפגשים וחיי הקהילה", icon: "☕", sort_order: 15 },
];

const CATEGORY_ICONS = Object.fromEntries(
  FALLBACK_CATEGORIES.map((c) => [c.slug, c.icon]));

const app = document.getElementById("app");
const nav = document.getElementById("main-nav");

document.getElementById("forum-name").textContent = BRAND_NAME;
document.getElementById("forum-tagline").textContent = BRAND_SLOGAN;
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
  const fullTitle = title || `${BRAND_NAME} | ${BRAND_SLOGAN}`;
  document.title = fullTitle;
  const desc = excerpt(description ||
    `${BRAND_NAME}. ${BRAND_SLOGAN}. קהילת טארוט בעברית ללמידה, פריסות, פירושים ודיונים.`, 300);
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
  const privateRoute = /^#\/(admin|profile|messages|notifications|bookmarks|login|register|forgot|reset-password|new|edit-thread)/.test(hash);
  set('meta[name="robots"]', "content", privateRoute ? "noindex, nofollow" : "index, follow");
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

// פעמון התראות בכותרת: גלוי למחוברים, תגית מספר כשיש לא נקראות
function renderBell() {
  const bell = document.getElementById("notif-bell");
  if (!bell) return;
  bell.hidden = !state.user;
  const n = state.unreadNotifications || 0;
  const badge = document.getElementById("notif-badge");
  if (badge) {
    badge.hidden = n === 0;
    badge.textContent = n > 99 ? "99+" : String(n);
  }
  bell.setAttribute("aria-label",
    n > 0 ? `התראות, ${n} התראות שלא נקראו` : "התראות, אין התראות חדשות");
}

function renderNav() {
  renderBell();
  const p = state.profile;
  nav.innerHTML = `
    <a href="#/">דף הבית</a>
    <a href="#/cards">אנציקלופדיית הקלפים</a>
    <a href="#/spreads">פריסות</a>
    <a href="#/learn">לימוד למתחילים</a>
    <a href="#/challenge">אתגר שבועי</a>
    <a href="#/blog">בלוג מאמרים</a>
    <a href="#/numerology">מחשבון נומרולוגיה</a>
    <a href="#/horoscope">הורוסקופ</a>
    <a href="#/contact">יצירת קשר</a>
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
      <a class="btn btn-ghost btn-small nav-login" href="#/login">התחברות</a>
      <a class="btn btn-small nav-register" href="#/register">הרשמה חינם</a>`}`;
}

/* ---------- נתונים ---------- */

async function loadCategories() {
  if (!sb) { state.categories = FALLBACK_CATEGORIES; return; }
  const { data, error } = await sb.from("categories")
    .select("*").order("sort_order").order("name");
  state.categories = error || !data?.length ? FALLBACK_CATEGORIES : data.filter((c) => !c.is_archived);
}

async function loadProfile() {
  if (!sb || !state.user) { state.profile = null; return; }
  const { data } = await sb.from("profiles").select("*").eq("id", state.user.id).single();
  state.profile = data || null;
}

async function loadMyMarks() {
  state.likes.clear(); state.bookmarks.clear(); state.helpful.clear(); state.followingUsers.clear();
  if (!sb || !state.user) return;
  const [likes, marks, helpful, follows] = await Promise.all([
    sb.from("thread_likes").select("thread_id").eq("user_id", state.user.id),
    sb.from("thread_bookmarks").select("thread_id").eq("user_id", state.user.id),
    sb.from("post_likes").select("post_id").eq("user_id", state.user.id),
    sb.from("user_follows").select("following_id").eq("follower_id", state.user.id),
  ]);
  (likes.data || []).forEach((r) => state.likes.add(Number(r.thread_id)));
  (marks.data || []).forEach((r) => state.bookmarks.add(Number(r.thread_id)));
  (helpful.data || []).forEach((r) => state.helpful.add(Number(r.post_id)));
  state.followingUsers = new Set((follows.data || []).map((r) => r.following_id));
}

let unreadCountsLoading = false;
async function loadUnreadCounts() {
  if (!sb || !state.user) {
    state.unreadNotifications = 0;
    state.unreadMessages = 0;
    renderNav();
    return;
  }
  if (unreadCountsLoading) return;
  unreadCountsLoading = true;
  try {
    const [notif, msgs] = await Promise.all([
      sb.from("notifications").select("id", { count: "exact", head: true })
        .eq("user_id", state.user.id).eq("is_read", false),
      sb.from("messages").select("id", { count: "exact", head: true })
        .is("read_at", null).neq("sender_id", state.user.id),
    ]);
    if (!notif.error) state.unreadNotifications = notif.count || 0;
    if (!msgs.error) state.unreadMessages = msgs.count || 0;
  } catch { /* שומרים את המספר האחרון הידוע */ }
  unreadCountsLoading = false;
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

const topCategories = () => state.categories.filter((c) => !c.parent_id);
const subCategories = (parentId) =>
  state.categories.filter((c) => c.parent_id && Number(c.parent_id) === Number(parentId));
const categoryBySlug = (slug) => state.categories.find((c) => c.slug === slug);

function dailyCard(date = new Date()) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  return TAROT_CARDS[((day % TAROT_CARDS.length) + TAROT_CARDS.length) % TAROT_CARDS.length];
}

const WEEKLY_CHALLENGES = [
  { title: "קלף אחד לשאלה פתוחה", body: "שאלו שאלה פתוחה, שלפו קלף אחד ופרשו אותו בשלושה משפטים: מה רואים, מה מרגישים, ומה הצעד הבא." },
  { title: "שלושה קלפים על השבוע", body: "פרסו שלושה קלפים על השבוע הקרוב: אנרגיה, אתגר ומתנה. שתפו את הפריסה וקבלו פירושים נוספים." },
  { title: "הקלף שהכי קשה לכם", body: "בחרו קלף שאתם מתקשים לפרש, כתבו מה מבלבל בו, ותנו לקהילה להאיר אותו מזוויות חדשות." },
  { title: "סמל חוזר", body: "חפשו סמל שחוזר בכמה קלפים, כמו מים, חיות או צבע, וכתבו מה הוא מספר בעיניכם." },
  { title: "פריסת כן ולא מנומקת", body: "שאלו שאלת כן ולא, שלפו קלף, ונמקו את התשובה מתוך התמונה ולא רק מהמשמעות המוכרת." },
  { title: "קלף הפוך בכוונה", body: "הפכו קלף אחד בכוונה ופרשו אותו כהזמנה להתבוננות פנימה. מה משתנה כשהאנרגיה מתהפכת?" },
  { title: "צירוף של שני קלפים", body: "שלפו שני קלפים וכתבו את הסיפור שנוצר ביניהם, כאילו הם דמויות שמשוחחות." },
  { title: "קלף לאהבה עצמית", body: "שלפו קלף עם השאלה מה הלב שלי צריך השבוע, ושתפו תובנה אחת קטנה ומעשית." },
  { title: "קלף לעבודה", body: "שלפו קלף על צעד מקצועי אחד לשבוע הקרוב, וכתבו איך תיישמו אותו בפועל." },
  { title: "דמות בקלף", body: "התמקדו בדמות אחת בקלף לבחירתכם וכתבו מה היא הייתה אומרת לכם היום." },
  { title: "צבע מוביל", body: "בחרו קלף עם צבע בולט ופרשו את המסר דרך הצבע בלבד." },
  { title: "שאלה טובה לפריסה", body: "נסחו שאלה טובה אחת לפריסה ושתפו למה היא מנוסחת כך. הקהילה תציע שיפורים." },
];
function weeklyChallenge(date = new Date()) {
  const week = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / (7 * 86400000));
  return WEEKLY_CHALLENGES[((week % WEEKLY_CHALLENGES.length) + WEEKLY_CHALLENGES.length) % WEEKLY_CHALLENGES.length];
}

function threadCard(t) {
  return `
  <article class="thread-card" data-thread-link="${t.id}" role="link" tabindex="0" aria-label="כניסה לדיון ${esc(t.title)}">
    <div class="meta">
      ${t.is_pinned ? `<span class="badge pinned">📌 נעוץ</span>` : ""}
      ${t.is_locked ? `<span class="badge locked">🔒 נעול</span>` : ""}
      ${t.is_solved ? `<span class="badge solved">✅ נפתר</span>` : ""}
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
      ${t.last_activity_at ? `<span>פעילות אחרונה ${fmtDate(t.last_activity_at)}</span>` : ""}
    </div>
  </article>`;
}

function categoryChips(activeSlug) {
  return `<div class="chips">
    <a class="chip ${!activeSlug ? "active" : ""}" href="#/">הכול</a>
    ${topCategories().map((c) =>
      `<a class="chip ${c.slug === activeSlug ? "active" : ""}" href="#/category/${esc(c.slug)}">${esc(c.name)}</a>`
    ).join("")}
  </div>`;
}

function subCategoryChips(cat) {
  if (!cat?.id) return "";
  const subs = subCategories(cat.id);
  const parent = cat.parent_id
    ? state.categories.find((c) => Number(c.id) === Number(cat.parent_id)) : null;
  const siblings = parent ? subCategories(parent.id) : subs;
  if (!siblings.length) return "";
  return `<div class="chips sub-chips">
    ${parent ? `<a class="chip" href="#/category/${esc(parent.slug)}">כל ${esc(parent.name)}</a>` : ""}
    ${siblings.map((c) =>
      `<a class="chip ${c.slug === cat.slug ? "active" : ""}" href="#/category/${esc(c.slug)}">${esc(c.name)}</a>`
    ).join("")}
  </div>`;
}

function categoryGrid() {
  return `
  <section class="category-grid" aria-label="קטגוריות הפורום">
    ${topCategories().map((c) => {
      const subs = c.id ? subCategories(c.id) : [];
      return `
      <article class="category-card">
        <a class="category-main" href="#/category/${esc(c.slug)}">
          <span class="category-icon" aria-hidden="true">${esc(c.icon || CATEGORY_ICONS[c.slug] || "✦")}</span>
          <strong>${esc(c.name)}</strong>
          <small>${esc(c.description || "")}</small>
        </a>
        ${subs.length ? `<div class="sub-links">${subs.map((sub) =>
          `<a href="#/category/${esc(sub.slug)}">${esc(sub.name)}</a>`).join("")}</div>` : ""}
      </article>`;
    }).join("")}
  </section>`;
}

function dailyCardHtml() {
  const card = dailyCard();
  return `
  <section class="daily-card">
    <a href="#/card/${esc(card.id)}"><img class="tarot-img daily-card-img" src="${esc(card.image)}" alt="קלף ${esc(card.name)} מחפיסת ריידר וייט" loading="lazy"></a>
    <div>
      <h2>קלף הטארוט היומי</h2>
      <p class="daily-card-name"><a href="#/card/${esc(card.id)}">${esc(card.name)}</a>
        <span class="hint">${esc(card.suit)} · ${esc(card.number)}</span></p>
      <p>${esc(card.upright)}</p>
      <p class="hint">מילות מפתח: ${card.keywords.map(esc).join(", ")}</p>
      <div class="actions">
        <a class="btn btn-small" href="#/card/${esc(card.id)}">לעמוד הקלף</a>
        <a class="btn btn-ghost btn-small" href="#/new?cat=beginners&title=${encodeURIComponent("קלף יומי: " + card.name)}">פתיחת דיון על הקלף</a>
      </div>
    </div>
  </section>`;
}

function specialLinksHtml() {
  const ch = weeklyChallenge();
  return `
  <section class="special-grid" aria-label="תכנים מיוחדים">
    <a class="special-card" href="#/cards"><strong>📚 אנציקלופדיית 78 הקלפים</strong>
      <small>משמעות, סמלים וקלף הפוך לכל קלף</small></a>
    <a class="special-card" href="#/challenge"><strong>🏆 אתגר פרשנות שבועי</strong>
      <small>${esc(ch.title)}</small></a>
    <a class="special-card" href="#/spreads"><strong>🃏 מדור פריסות מיוחדות</strong>
      <small>שלושה קלפים, צלב קלטי, אהבה ועוד</small></a>
    <a class="special-card" href="#/numerology"><strong>🔢 מחשבון נומרולוגיה</strong>
      <small>מפה נומרולוגית אישית משם ותאריך לידה</small></a>
    <a class="special-card" href="#/horoscope"><strong>♈ הורוסקופ אונליין</strong>
      <small>יומי, שבועי, חודשי ושנתי לכל המזלות</small></a>
    <a class="special-card" href="#/learn"><strong>🌱 אזור לימוד למתחילים</strong>
      <small>מסלול למידה צעד אחר צעד</small></a>
  </section>`;
}


function aboutMosheHtml() {
  return `
    <section class="about-moshe" aria-label="הכירו את משה זוהר">
      <img class="about-photo" src="assets/moshe-zohar.jpg" alt="משה זוהר" width="320" height="320" loading="lazy">
      <div class="about-text">
        <h2>הכירו את משה זוהר</h2>
        <p>אני משה זוהר, נומרולוג וקורא טארוט מחדרה ומלווה רגשי. אני עוסק בפתיחה בקלפי טארוט, בנומרולוגיה, באסטרולוגיה ובקבלה מעשית, ומלווה אנשים בצמתי חיים כמו אהבה וזוגיות, עבודה וכסף והתפתחות אישית. פתחתי את הפורום הזה כדי שיהיה מקום בעברית ללמוד, לשאול ולהתייעץ, בכבוד ובפתיחות.</p>
      </div>
    </section>
    <section class="fit-grid" aria-label="למי הפורום מתאים ולמי לא">
      <div class="fit-card fit-yes">
        <h2>למי הפורום מתאים</h2>
        <ul>
          <li>למתחילים שרוצים ללמוד טארוט מהבסיס, צעד אחר צעד</li>
          <li>לקוראי טארוט שרוצים להתייעץ על פריסות ופירושים</li>
          <li>למי שמחפש הכוונה בנושאי אהבה וזוגיות, עבודה וקריירה</li>
          <li>לאוהבי מיסטיקה, נומרולוגיה, אסטרולוגיה וקבלה מעשית</li>
        </ul>
      </div>
      <div class="fit-card fit-no">
        <h2>למי זה לא מתאים</h2>
        <ul>
          <li>למי שמחפש הבטחת תוצאה או תחזית מוחלטת על העתיד</li>
          <li>למי שמחפש תחליף לטיפול רפואי, נפשי או משפטי</li>
          <li>למי שרוצה לשלוט באדם אחר או לפגוע במישהו</li>
          <li>לספאם ולפרסום עצמי בלי קשר לדיון</li>
        </ul>
      </div>
    </section>`;
}

/* ---------- דף הבית / רשימת דיונים ---------- */

async function viewHome(params) {
  const sortParam = params.get("sort");
  const sort = ["popular", "active"].includes(sortParam) ? sortParam : "latest";
  const q = (params.get("q") || "").trim();
  const authorQ = (params.get("author") || "").trim();
  const tagQ = (params.get("tag") || "").trim().replace(/^#+/, "");
  const catSlug = params.get("cat") || "";
  const cat = categoryBySlug(catSlug);
  const isHome = !catSlug && !q && !authorQ && !tagQ;
  const base = catSlug ? `#/category/${catSlug}` : "#/";
  const buildHref = (overrides = {}) => {
    const p = new URLSearchParams();
    const vals = { sort, q, author: authorQ, tag: tagQ, ...overrides };
    if (vals.sort && vals.sort !== "latest") p.set("sort", vals.sort);
    if (vals.q) p.set("q", vals.q);
    if (vals.author) p.set("author", vals.author);
    if (vals.tag) p.set("tag", vals.tag);
    const qs = p.toString();
    return qs ? `${base}?${qs}` : base;
  };

  setMeta(cat
    ? { title: `${cat.name} | ${BRAND_NAME}`, description: cat.description, hash: `#/category/${cat.slug}` }
    : { hash: "#/" });

  app.innerHTML = `
    <section class="hero">
      <img class="hero-card hero-card-start" src="assets/cards/magician.jpg" alt="" aria-hidden="true">
      <div class="hero-content">
        ${isHome ? `<div class="hero-shuffle" aria-hidden="true">
            <img class="shuffle-card shuffle-card-1" src="https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/RWS_Tarot_01_Magician.jpg/500px-RWS_Tarot_01_Magician.jpg" alt="" aria-hidden="true" loading="lazy">
            <img class="shuffle-card shuffle-card-2" src="https://upload.wikimedia.org/wikipedia/commons/thumb/d/db/RWS_Tarot_17_Star.jpg/500px-RWS_Tarot_17_Star.jpg" alt="" aria-hidden="true" loading="lazy">
            <img class="shuffle-card shuffle-card-3" src="https://upload.wikimedia.org/wikipedia/commons/thumb/7/7f/RWS_Tarot_18_Moon.jpg/500px-RWS_Tarot_18_Moon.jpg" alt="" aria-hidden="true" loading="lazy">
            <img class="shuffle-card shuffle-card-4" src="https://upload.wikimedia.org/wikipedia/commons/thumb/1/17/RWS_Tarot_19_Sun.jpg/500px-RWS_Tarot_19_Sun.jpg" alt="" aria-hidden="true" loading="lazy">
            <img class="shuffle-card shuffle-card-5" src="https://upload.wikimedia.org/wikipedia/commons/thumb/f/ff/RWS_Tarot_21_World.jpg/500px-RWS_Tarot_21_World.jpg" alt="" aria-hidden="true" loading="lazy">
          </div>` : `<div class="hero-ornament" aria-hidden="true">✦ ☾ ✦</div>`}
        <h1>${esc(BRAND_NAME)}</h1>
        <p class="hero-slogan">${esc(BRAND_SLOGAN)}</p>
        <p>קהילת טארוט ומיסטיקה בעברית ללמידה, שאלות ופירושים משותפים.
           הצפייה חופשית לכולם, ופרסום פתוח לחברים רשומים.</p>
        <div class="hero-actions">
          <a class="btn" href="#/new">✍️ פתיחת דיון חדש</a>
          ${state.user ? `<a class="btn btn-ghost" href="#/profile">הפרופיל שלי</a>`
            : `<a class="btn btn-ghost" href="#/register">הרשמה חינם</a>
               <a class="btn btn-ghost" href="#/login">התחברות</a>`}
          <a class="btn btn-ghost" href="#/contact">יצירת קשר</a>
        </div>
      </div>
      <img class="hero-card hero-card-end" src="assets/cards/star-moon.jpg" alt="" aria-hidden="true">
    </section>
    ${isHome ? aboutMosheHtml() + dailyCardHtml() + specialLinksHtml() + `<section id="home-articles"></section>` : ""}
    ${categoryGrid()}
    ${categoryChips(catSlug)}
    ${cat ? `<h2 class="section-title">${esc(cat.name)}</h2>
             <p class="hint">${esc(cat.description || "")}</p>
             ${subCategoryChips(cat)}
             <p><a class="btn btn-small" href="#/new?cat=${esc(cat.slug)}">פתיחת דיון בקטגוריה זו</a></p>` : ""}
    ${isHome ? `
    <div class="home-columns">
      <section><h2 class="section-title">🔥 דיונים חמים</h2>
        <div id="hot-threads" class="thread-list"><div class="loading">טוען…</div></div></section>
      <section><h2 class="section-title">🌟 חברים חדשים</h2>
        <div id="new-members" class="member-list"><div class="loading">טוען…</div></div></section>
    </div>
    <h2 class="section-title">דיונים אחרונים</h2>` : ""}
    <div class="toolbar">
      <div class="tabs" role="tablist">
        <a class="btn btn-small ${sort === "latest" ? "" : "btn-ghost"}" href="${buildHref({ sort: "latest" })}">🕐 חדשים</a>
        <a class="btn btn-small ${sort === "active" ? "" : "btn-ghost"}" href="${buildHref({ sort: "active" })}">🔥 פעילים</a>
        <a class="btn btn-small ${sort === "popular" ? "" : "btn-ghost"}" href="${buildHref({ sort: "popular" })}">⭐ פופולריים</a>
      </div>
    </div>
    <form class="advanced-search" id="search-form">
      <input type="search" name="q" placeholder="מילות חיפוש" value="${esc(q)}" maxlength="80" aria-label="מילות חיפוש">
      <input type="search" name="author" placeholder="מחבר, כינוי או שם" value="${esc(authorQ)}" maxlength="60" aria-label="מחבר">
      <input type="search" name="tag" placeholder="תגית" value="${esc(tagQ)}" maxlength="30" aria-label="תגית">
      <select name="cat" aria-label="קטגוריה">
        <option value="">כל הקטגוריות</option>
        ${topCategories().map((c) => `
          <option value="${esc(c.slug)}" ${catSlug === c.slug ? "selected" : ""}>${esc(c.name)}</option>
          ${(c.id ? subCategories(c.id) : []).map((sub) =>
            `<option value="${esc(sub.slug)}" ${catSlug === sub.slug ? "selected" : ""}>↳ ${esc(sub.name)}</option>`).join("")}
        `).join("")}
      </select>
      <button class="btn btn-ghost btn-small" type="submit">חיפוש מתקדם</button>
      ${(q || authorQ || tagQ || catSlug) ? `<a class="btn btn-ghost btn-small" href="#/">ניקוי</a>` : ""}
    </form>
    <div id="thread-list" class="thread-list"><div class="loading">טוען דיונים…</div></div>`;

  document.getElementById("search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const chosenCat = fd.get("cat");
    const p = new URLSearchParams();
    if (sort !== "latest") p.set("sort", sort);
    if (fd.get("q").trim()) p.set("q", fd.get("q").trim());
    if (fd.get("author").trim()) p.set("author", fd.get("author").trim());
    if (fd.get("tag").trim()) p.set("tag", fd.get("tag").trim().replace(/^#+/, ""));
    const targetBase = chosenCat ? `#/category/${chosenCat}` : "#/";
    const qs = p.toString();
    go(qs ? `${targetBase}?${qs}` : targetBase);
  });

  const listEl = document.getElementById("thread-list");
  if (!sb) {
    listEl.innerHTML = `<div class="empty">הפורום ממתין לחיבור למסד הנתונים.
      אחרי החיבור יופיעו כאן הדיונים.</div>`;
    return;
  }

  if (isHome) {
    loadHomeArticles();
    sb.from("threads").select(THREAD_SELECT).eq("is_deleted", false)
      .order("likes_count", { ascending: false })
      .order("replies_count", { ascending: false }).limit(3)
      .then(({ data }) => {
        const el = document.getElementById("hot-threads");
        if (el) el.innerHTML = data?.length ? data.map(threadCard).join("")
          : `<div class="empty">עדיין אין דיונים חמים. פתחו את הדיון הראשון.</div>`;
      }, () => {});
    sb.from("profiles").select("username,display_name,avatar_url,role,created_at")
      .order("created_at", { ascending: false }).limit(6)
      .then(({ data }) => {
        const el = document.getElementById("new-members");
        if (el) el.innerHTML = data?.length ? data.map((m) => `
          <a class="member-chip" href="#/user/${encodeURIComponent(m.username)}">
            ${avatarHtml(m, "avatar-small")} ${esc(displayName(m))}
            ${m.role === "admin" ? `<span class="tag-admin">מנהל</span>` : ""}</a>`).join("")
          : `<div class="empty">עדיין אין חברים.</div>`;
      }, () => {});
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

  const catIds = cat?.id
    ? [cat.id, ...subCategories(cat.id).map((c) => c.id)] : null;

  let authorIds = null;
  if (authorQ) {
    const safeAuthor = authorQ.replaceAll("%", "").replaceAll(",", " ");
    const { data: authors } = await sb.from("profiles").select("id")
      .or(`username.ilike.%${safeAuthor}%,display_name.ilike.%${safeAuthor}%`).limit(20);
    authorIds = (authors || []).map((a) => a.id);
    if (!authorIds.length) {
      listEl.innerHTML = `<div class="empty">לא נמצא מחבר בשם זה.</div>`;
      return;
    }
  }

  const baseQuery = () => {
    let query = applyOrder(
      sb.from("threads").select(THREAD_SELECT).eq("is_deleted", false).limit(50));
    if (catIds) query = query.in("category_id", catIds);
    if (authorIds) query = query.in("author_id", authorIds);
    if (tagQ) query = query.contains("tags", [tagQ]);
    return query;
  };

  let data = [];
  if (q) {
    const tag = q.replace(/^#+/, "").trim();
    const safe = q.replaceAll("%", "").replaceAll(",", " ").replace(/^#+/, "");
    const textQuery = baseQuery().or(`title.ilike.%${safe}%,body.ilike.%${safe}%`);
    const tagQuery = baseQuery().contains("tags", [tag]);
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
    const res = await baseQuery();
    if (res.error) {
      listEl.innerHTML = `<div class="error-box">${esc(errText(res.error))}</div>`;
      return;
    }
    data = res.data || [];
  }

  listEl.innerHTML = data.length
    ? data.map(threadCard).join("")
    : `<div class="empty">${(q || authorQ || tagQ) ? "לא נמצאו דיונים התואמים לחיפוש." :
        "עדיין אין דיונים כאן. היו הראשונים לפתוח דיון!"}<br><br>
       <a class="btn" href="#/new${catSlug ? `?cat=${esc(catSlug)}` : ""}">פתיחת דיון חדש</a></div>`;
}


/* ---------- צפייה בדיון ---------- */

function postHtml(post, isReply, thread = null) {
  const isSolution = thread && Number(thread.solution_post_id) === Number(post.id);
  const canMarkSolution = thread && state.user &&
    (thread.author_id === state.user.id || isAdmin());
  const mine = state.user && post.author_id === state.user.id;
  const canManage = mine || isAdmin();
  const helpful = state.helpful.has(post.id);
  return `
  <article class="post ${isReply ? "reply" : ""} ${isSolution ? "solution" : ""}" id="post-${post.id}">
    <div class="meta">
      <span class="author-line">${avatarHtml(post.author, "avatar-small")}
        <a href="#/user/${encodeURIComponent(post.author?.username || "")}">${esc(displayName(post.author))}</a>
        ${post.author?.role === "admin" ? `<span class="tag-admin">מנהל</span>` : ""}</span>
      <span>🕐 ${fmtDate(post.created_at)}</span>
      ${post.updated_at !== post.created_at ? `<span>(נערך)</span>` : ""}
      ${isSolution ? `<span class="badge solved">✅ פתרון שהתקבל</span>` : ""}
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
      ${canMarkSolution ? `<button class="btn btn-ghost btn-small" data-action="mark-solution" data-id="${post.id}" data-thread="${thread.id}">
        ${isSolution ? "ביטול סימון פתרון" : "✅ סימון כפתרון שהתקבל"}</button>` : ""}
    </div>
    <div class="reply-slot" id="reply-slot-${post.id}"></div>
  </article>`;
}

async function loadPoll(threadId) {
  if (!sb) return null;
  const { data: poll } = await sb.from("polls").select("*")
    .eq("thread_id", threadId).maybeSingle();
  if (!poll) return null;
  const [{ data: options }, { data: votes }] = await Promise.all([
    sb.from("poll_options").select("*").eq("poll_id", poll.id).order("sort_order"),
    sb.from("poll_votes").select("*").eq("poll_id", poll.id),
  ]);
  return { poll, options: options || [], votes: votes || [] };
}

function pollHtml(pollData) {
  if (!pollData) return "";
  const { poll, options, votes } = pollData;
  const total = votes.length;
  const myVote = state.user ? votes.find((v) => v.user_id === state.user.id) : null;
  return `
  <section class="poll-card" aria-label="סקר קהילתי">
    <h2>📊 ${esc(poll.question)}</h2>
    <div class="poll-options">
      ${options.map((opt) => {
        const count = votes.filter((v) => Number(v.option_id) === Number(opt.id)).length;
        const pct = total ? Math.round((count / total) * 100) : 0;
        const mine = myVote && Number(myVote.option_id) === Number(opt.id);
        return `
        <div class="poll-option ${mine ? "mine" : ""}">
          <button type="button" class="poll-vote-btn" data-action="poll-vote"
            data-id="${opt.id}" data-poll="${poll.id}" ${state.user ? "" : "disabled"}>
            <span>${esc(opt.label)} ${mine ? "✓" : ""}</span>
            <span>${count} קולות · ${pct}%</span>
          </button>
          <div class="poll-bar"><span style="width:${pct}%"></span></div>
        </div>`;
      }).join("")}
    </div>
    <p class="hint">סך הכול ${total} קולות.${state.user
      ? " אפשר לשנות הצבעה בלחיצה על אפשרות אחרת."
      : " כדי להצביע יש להתחבר."}</p>
  </section>`;
}

async function viewThread(id) {
  if (!sb) { app.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase.</div>`; return; }
  app.innerHTML = `<div class="loading">טוען דיון…</div>`;

  const threadId = Number(id);
  if (!Number.isFinite(threadId) || threadId <= 0) {
    app.innerHTML = `<div class="empty">הקישור לדיון אינו תקין. <a href="#/">חזרה לדף הבית</a></div>`;
    return;
  }
  let t = null, posts = [], postsError = null;
  try {
    const [threadRes, postsRes] = await Promise.all([
      sb.from("threads").select(THREAD_SELECT).eq("id", threadId).maybeSingle(),
      sb.from("posts").select(POST_SELECT).eq("thread_id", threadId).eq("is_deleted", false).order("created_at"),
    ]);
    if (threadRes.error) throw threadRes.error;
    t = threadRes.data;
    posts = postsRes.data || [];
    postsError = postsRes.error || null;
  } catch (err) {
    app.innerHTML = `<div class="empty">לא הצלחנו לטעון את הדיון כרגע. בדקו את החיבור ונסו שוב.<br><br>
      <button class="btn" type="button" data-action="retry-thread" data-id="${threadId}">ניסיון נוסף</button>
      <a class="btn btn-ghost" href="#/">חזרה לדף הבית</a></div>`;
    return;
  }
  if (!t) {
    app.innerHTML = `<div class="empty">הדיון לא נמצא או הוסר. <a href="#/">חזרה לדף הבית</a></div>`;
    return;
  }
  if (t.is_deleted && !isAdmin()) {
    app.innerHTML = `<div class="empty">הדיון הוסר. <a href="#/">חזרה לדף הבית</a></div>`;
    return;
  }
  sb.rpc("increment_thread_views", { tid: threadId }).then(() => {}, () => {});

  setMeta({
    title: `${t.title} | ${BRAND_NAME}`,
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
  const repliesOf = (pid) => (posts || []).filter((p) => Number(p.parent_post_id) === Number(pid));
  const liked = state.likes.has(Number(t.id));
  const following = state.bookmarks.has(Number(t.id));

  // דיונים קשורים מאותה קטגוריה, לקישורים פנימיים
  let related = [];
  let pollData = null;
  try {
    const extras = await Promise.race([
      Promise.all([
        t.category_id
          ? sb.from("threads").select(THREAD_SELECT)
              .eq("category_id", t.category_id).neq("id", t.id).eq("is_deleted", false)
              .order("last_activity_at", { ascending: false }).limit(3)
          : Promise.resolve({ data: [] }),
        loadPoll(t.id),
      ]),
      new Promise((resolve) => setTimeout(() => resolve(null), 6000)),
    ]);
    if (extras) {
      related = extras[0]?.data || [];
      pollData = extras[1] || null;
    }
  } catch { related = []; pollData = null; }

  app.innerHTML = `
    <p><a href="#/">→ חזרה לכל הדיונים</a></p>
    <article class="thread-head">
      <div class="meta">
        ${t.is_pinned ? `<span class="badge pinned">📌 נעוץ</span>` : ""}
        ${t.is_locked ? `<span class="badge locked">🔒 דיון נעול</span>` : ""}
        ${t.is_solved ? `<span class="badge solved">✅ הדיון נפתר</span>` : ""}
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
      ${pollHtml(pollData)}
      <div class="actions">
        <button class="btn btn-small ${liked ? "active" : "btn-ghost"}" data-action="like" data-id="${t.id}">
          ⭐ מעניין (${t.likes_count})</button>
        <button class="btn btn-small ${following ? "active" : "btn-ghost"}" data-action="bookmark" data-id="${t.id}">
          🔔 ${following ? "במעקב, התראות פעילות" : "מעקב אחרי הדיון"}</button>
        ${mine ? `<a class="btn btn-ghost btn-small" href="#/edit-thread/${t.id}">✏️ עריכה</a>` : ""}
        ${(mine || isAdmin()) ? `<button class="btn btn-ghost btn-small" data-action="toggle-solved" data-id="${t.id}" data-val="${!!t.is_solved}">
          ${t.is_solved ? "ביטול סימון נפתר" : "✅ סימון הדיון כפתור"}</button>` : ""}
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
    ${postsError ? `<div class="empty">התגובות לא נטענו כרגע, אבל אפשר לנסות להגיב או לרענן את העמוד.</div>` : ""}
    <section class="posts">
      ${topLevel.length
        ? topLevel.map((p) => postHtml(p, false, t) +
            repliesOf(p.id).map((r) => postHtml(r, true, t)).join("")).join("")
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
      .insert({ thread_id: Number(t.id), author_id: state.user.id, body, image_url: imageUrl });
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

/* ---------- תכנים מיוחדים ---------- */

function viewCards(params) {
  const q = (params.get("q") || "").trim();
  const suit = params.get("suit") || "";
  setMeta({
    title: `אנציקלופדיית 78 קלפי הטארוט | ${BRAND_NAME}`,
    description: "משמעות כל 78 קלפי הטארוט בעברית: מילות מפתח, משמעות ישרה והפוכה וסמלים.",
    hash: "#/cards",
    jsonLd: { "@context": "https://schema.org", "@type": "CollectionPage",
      name: "אנציקלופדיית 78 קלפי הטארוט", url: `${SITE_URL}#/cards`, inLanguage: "he" },
  });
  const suits = [...new Set(TAROT_CARDS.map((c) => c.suit))];
  const filtered = TAROT_CARDS.filter((c) =>
    (!suit || c.suit === suit) &&
    (!q || c.name.includes(q) || c.keywords.some((k) => k.includes(q)) ||
      c.upright.includes(q) || c.symbols.includes(q)));
  app.innerHTML = `
    <h2 class="section-title">📚 אנציקלופדיית 78 קלפי הטארוט</h2>
    <p class="hint">${esc(BRAND_SLOGAN)}. חפשו קלף לפי שם, מילת מפתח או סמל, או סננו לפי סדרה.</p>
    <form class="advanced-search" id="cards-search">
      <input type="search" name="q" placeholder="חיפוש קלף או מילת מפתח" value="${esc(q)}" maxlength="60">
      <select name="suit" aria-label="סדרה">
        <option value="">כל הסדרות</option>
        ${suits.map((sName) => `<option value="${esc(sName)}" ${suit === sName ? "selected" : ""}>${esc(sName)}</option>`).join("")}
      </select>
      <button class="btn btn-ghost btn-small" type="submit">חיפוש</button>
    </form>
    <p class="hint">נמצאו ${filtered.length} קלפים</p>
    <section class="cards-grid">
      ${filtered.map((c) => `
        <a class="tarot-card-tile" href="#/card/${esc(c.id)}">
          <img class="tarot-img tile-img" src="${esc(c.image)}" alt="קלף ${esc(c.name)} מחפיסת ריידר וייט" loading="lazy">
          <span class="tarot-card-num">${esc(c.number)}</span>
          <strong>${esc(c.name)}</strong>
          <small>${esc(c.suit)}</small>
          <small>${c.keywords.map(esc).join(", ")}</small>
        </a>`).join("") || `<div class="empty">לא נמצאו קלפים התואמים לחיפוש.</div>`}
    </section>`;
  document.getElementById("cards-search").addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const p = new URLSearchParams();
    if (fd.get("q").trim()) p.set("q", fd.get("q").trim());
    if (fd.get("suit")) p.set("suit", fd.get("suit"));
    const qs = p.toString();
    go(qs ? `#/cards?${qs}` : "#/cards");
  });
}

async function viewCard(cardId) {
  const card = TAROT_CARDS.find((c) => c.id === cardId);
  if (!card) { app.innerHTML = `<div class="empty">הקלף לא נמצא. <a href="#/cards">לכל הקלפים</a></div>`; return; }
  const idx = TAROT_CARDS.indexOf(card);
  const prev = TAROT_CARDS[(idx + TAROT_CARDS.length - 1) % TAROT_CARDS.length];
  const next = TAROT_CARDS[(idx + 1) % TAROT_CARDS.length];
  setMeta({
    title: `${card.name} | משמעות הקלף | ${BRAND_NAME}`,
    description: `${card.name}: ${excerpt(card.upright, 160)}`,
    hash: `#/card/${card.id}`,
    jsonLd: { "@context": "https://schema.org", "@type": "Article",
      headline: `משמעות קלף ${card.name}`, inLanguage: "he",
      url: `${SITE_URL}#/card/${card.id}`,
      author: { "@type": "Person", name: "משה זוהר" } },
  });
  app.innerHTML = `
    <p><a href="#/cards">→ לכל 78 הקלפים</a></p>
    <article class="thread-head card-detail">
      <img class="tarot-img card-detail-img" src="${esc(card.image)}" alt="קלף ${esc(card.name)} מחפיסת ריידר וייט" loading="lazy">
      <p class="hint card-credit">איור מקורי של פמלה קולמן סמית מחפיסת ריידר וייט, מקור ויקישיתוף</p>
      <h1>${esc(card.name)}</h1>
      <div class="meta"><span>${esc(card.suit)}</span><span>מספר או דרגה: ${esc(card.number)}</span></div>
      <p><strong>מילות מפתח:</strong> ${card.keywords.map(esc).join(", ")}</p>
      <h2 class="section-title">משמעות ישרה</h2>
      <div class="post-body">${esc(card.upright)}</div>
      <h2 class="section-title">משמעות הפוכה</h2>
      <div class="post-body">${esc(card.reversed)}</div>
      <h2 class="section-title">סמלים עיקריים</h2>
      <div class="post-body">${esc(card.symbols)}</div>
      <div class="actions">
        <a class="btn btn-small" href="#/new?cat=cards&title=${encodeURIComponent("דיון על קלף " + card.name)}">פתיחת דיון על הקלף</a>
        <a class="btn btn-ghost btn-small" href="#/?q=${encodeURIComponent(card.name)}">דיונים על הקלף</a>
        <a class="btn btn-ghost btn-small" href="#/card/${esc(prev.id)}">הקלף הקודם: ${esc(prev.name)}</a>
        <a class="btn btn-ghost btn-small" href="#/card/${esc(next.id)}">הקלף הבא: ${esc(next.name)}</a>
      </div>
    </article>
    <h2 class="section-title">דיונים קשורים</h2>
    <div id="card-threads" class="thread-list"><div class="loading">טוען…</div></div>`;
  const el = document.getElementById("card-threads");
  if (!sb) { el.innerHTML = `<div class="empty">הפורום ממתין לחיבור למסד הנתונים.</div>`; return; }
  const safe = card.name.replaceAll("%", "").replaceAll(",", " ");
  const { data } = await sb.from("threads").select(THREAD_SELECT)
    .eq("is_deleted", false)
    .or(`title.ilike.%${safe}%,body.ilike.%${safe}%`)
    .order("last_activity_at", { ascending: false }).limit(5);
  el.innerHTML = data?.length ? data.map(threadCard).join("")
    : `<div class="empty">עדיין אין דיונים על קלף זה. היו הראשונים לפתוח דיון.</div>`;
}

const SPREADS = [
  { name: "פריסת שלושה קלפים", cards: "3 קלפים", body: "עבר, הווה ועתיד, או מצב, אתגר ועצה. פריסה פשוטה ובהירה לשאלות יומיומיות ולמתחילים.", cat: "spreads" },
  { name: "הצלב הקלטי", cards: "10 קלפים", body: "הפריסה הקלאסית המעמיקה: מצב נוכחי, מכשול, עבר, עתיד קרוב, שאיפות, תת מודע, גישה, סביבה, תקוות ופחדים ותוצאה.", cat: "spreads" },
  { name: "פריסת אהבה וזוגיות", cards: "5 עד 7 קלפים", body: "מה אני מביא לקשר, מה הצד השני מביא, החיבור בינינו, האתגר המשותף והכיוון שאליו הקשר נע.", cat: "love" },
  { name: "פריסת כן ולא", cards: "קלף אחד עד 3 קלפים", body: "שאלה סגורה עם קלף מרכזי וקלפי תמיכה שמסבירים את התנאים מאחורי התשובה.", cat: "yes-no" },
  { name: "פריסת החלטה", cards: "5 קלפים", body: "שתי אפשרויות זו מול זו, עם קלף מרכזי לשאלה עצמה וקלף מסכם לכיוון המומלץ.", cat: "spreads" },
  { name: "פריסת שנה אישית", cards: "12 קלפים", body: "קלף לכל חודש בשנה הקרובה, עם קלף מרכזי לנושא השנתי. מתאים לימי הולדת ולתחילת שנה.", cat: "numerology" },
  { name: "פריסת קריירה", cards: "6 קלפים", body: "מצב מקצועי נוכחי, חוזקות, חסמים, הזדמנות, צעד מעשי ותוצאה אפשרית.", cat: "career" },
  { name: "פריסת צל ומתנה", cards: "4 קלפים", body: "מה גלוי, מה נסתר, מה הצל שמבקש תשומת לב ומה המתנה שמסתתרת בתוך הקושי.", cat: "spiritual" },
];

function viewSpreads() {
  setMeta({ title: `מדור פריסות טארוט מיוחדות | ${BRAND_NAME}`,
    description: "פריסות טארוט מוכרות עם הסבר: שלושה קלפים, צלב קלטי, אהבה, כן ולא, החלטה, קריירה ועוד.",
    hash: "#/spreads" });
  app.innerHTML = `
    <h2 class="section-title">🃏 מדור פריסות מיוחדות</h2>
    <p class="hint">בחרו פריסה, נסחו שאלה ברורה, ושתפו את התוצאה בקהילה לקבלת פירושים נוספים.</p>
    <section class="special-grid">
      ${SPREADS.map((sp) => `
        <article class="special-card static">
          <strong>${esc(sp.name)}</strong>
          <small>${esc(sp.cards)}</small>
          <p>${esc(sp.body)}</p>
          <a class="btn btn-ghost btn-small" href="#/new?cat=${esc(sp.cat)}&title=${encodeURIComponent(sp.name + ": ")}">פתיחת דיון עם הפריסה</a>
        </article>`).join("")}
    </section>`;
}

function viewLearn() {
  setMeta({ title: `אזור לימוד טארוט למתחילים | ${BRAND_NAME}`,
    description: "מסלול לימוד טארוט למתחילים צעד אחר צעד: הכרת הקלפים, סמלים, פריסות ראשונות ותרגול בקהילה.",
    hash: "#/learn" });
  const steps = [
    ["הכירו את החפיסה", "78 קלפים: 22 קלפי ארקנה גדולה וארבע סדרות של 14 קלפים. התחילו מהאנציקלופדיה שלנו, קלף אחד ביום.", "#/cards"],
    ["למדו את הסדרות", "מטות לאש ולעשייה, גביעים למים ולרגש, חרבות לאוויר ולמחשבה, מטבעות לאדמה ולחומר.", "#/category/cards"],
    ["התבוננו בתמונה", "לפני המשמעות המוכרת, תארו מה רואים: דמויות, צבעים, חיות, מזג אוויר וכיוון מבט.", "#/category/symbols"],
    ["קלף יומי ותרגול", "שלפו קלף בבוקר, כתבו משפט אחד, ובערב בדקו איך הוא פגש את היום שלכם.", "#/category/beginners"],
    ["פריסה ראשונה", "התחילו בשלושה קלפים: מצב, אתגר ועצה. שאלה פתוחה אחת, בלי לערבב כמה נושאים.", "#/spreads"],
    ["קלפים הפוכים", "רק אחרי שהישר מוכר, הוסיפו הפוכים כהזמנה להתבוננות, לא כבשורה רעה.", "#/category/reversed"],
    ["שתפו וקבלו משוב", "העלו פריסה לעזרה בפירוש, ספרו את השאלה וההקשר, וקראו איך אחרים רואים את אותם קלפים.", "#/category/yes-no"],
  ];
  app.innerHTML = `
    <h2 class="section-title">🌱 אזור לימוד למתחילים</h2>
    <p class="hint">${esc(BRAND_SLOGAN)}. מסלול רגוע ובטוח, בלי למהר ובלי לפחד מהקלפים.</p>
    <ol class="learn-steps">
      ${steps.map(([title, body, href]) => `
        <li><strong>${esc(title)}</strong><p>${esc(body)}</p>
        <a href="${href}">להמשך למידה</a></li>`).join("")}
    </ol>
    ${dailyCardHtml()}`;
}

function viewChallenge() {
  const ch = weeklyChallenge();
  setMeta({ title: `אתגר פרשנות שבועי | ${BRAND_NAME}`,
    description: `האתגר השבועי של הקהילה: ${ch.title}. ${excerpt(ch.body, 140)}`,
    hash: "#/challenge" });
  app.innerHTML = `
    <article class="thread-head challenge-card">
      <div class="hero-ornament" aria-hidden="true">✦ ☾ ✦</div>
      <h1>🏆 אתגר הפרשנות השבועי</h1>
      <h2 class="section-title">${esc(ch.title)}</h2>
      <div class="post-body">${esc(ch.body)}</div>
      <p class="hint">האתגר מתחלף בכל שבוע. פרסמו את הפרשנות שלכם בדיון חדש,
        הגיבו לחברים אחרים, וסמנו תשובות מועילות.</p>
      <div class="actions">
        <a class="btn" href="#/new?cat=beginners&title=${encodeURIComponent("אתגר שבועי: " + ch.title)}">פרסום פרשנות לאתגר</a>
        <a class="btn btn-ghost" href="#/?q=${encodeURIComponent("אתגר שבועי")}">דיוני אתגר קודמים</a>
      </div>
    </article>
    ${dailyCardHtml()}`;
}


/* ---------- דיון חדש / עריכת דיון ---------- */

async function viewThreadForm(editId, params = new URLSearchParams()) {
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

  const presetCat = existing ? null : categoryBySlug(params.get("cat") || "");
  const presetTitle = existing ? "" : (params.get("title") || "").slice(0, 160);
  app.innerHTML = `
    <section class="form-card" style="max-width:760px">
      <h1>${existing ? "עריכת דיון" : "פתיחת דיון חדש"}</h1>
      <form id="thread-form">
        <label>קטגוריה
          <select name="category_id" required>
            ${topCategories().filter((c) => c.id).map((c) => `
              <option value="${c.id}" ${(existing?.category_id === c.id || presetCat?.id === c.id) ? "selected" : ""}>${esc(c.name)}</option>
              ${subCategories(c.id).map((sub) =>
                `<option value="${sub.id}" ${(existing?.category_id === sub.id || presetCat?.id === sub.id) ? "selected" : ""}>↳ ${esc(sub.name)}</option>`).join("")}
            `).join("")}
          </select></label>
        <label>כותרת
          <input type="text" name="title" required minlength="3" maxlength="160"
            value="${esc(existing?.title || presetTitle)}" placeholder="למשל: מה משמעות קלף הכוכב בפריסת אהבה?"></label>
        <label>תוכן הדיון / השאלה <span class="hint">(אפשר לתייג משתמש עם @כינוי)</span>
          <textarea name="body" rows="8" required minlength="2" maxlength="10000"
            placeholder="ספרו על השאלה, הקלפים שיצאו וההקשר…">${esc(existing?.body || "")}</textarea></label>
        <label>תגיות <span class="hint">(עד 8 תגיות, מופרדות בפסיקים, למשל: אהבה, קלף הכוכב, פריסה קלטית)</span>
          <input type="text" name="tags" maxlength="300"
            value="${esc((existing?.tags || []).join(", "))}" placeholder="תגית, תגית נוספת"></label>
        ${imageFieldHtml("צירוף תמונת קלפים", existing?.image_url)}
        ${existing ? "" : `
        <fieldset class="poll-fields">
          <legend>📊 סקר קהילתי (לא חובה)</legend>
          <label>שאלת הסקר
            <input type="text" name="poll_question" maxlength="200" placeholder="למשל: איזה קלף הכי מדבר אליכם השבוע?"></label>
          <label>אפשרויות <span class="hint">(אפשרות בכל שורה, 2 עד 8 אפשרויות)</span>
            <textarea name="poll_options" rows="4" maxlength="800" placeholder="אפשרות ראשונה&#10;אפשרות שנייה"></textarea></label>
        </fieldset>`}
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
      const pollQuestion = (fd.get("poll_question") || "").trim();
      const pollOptions = [...new Set(String(fd.get("poll_options") || "")
        .split("\n").map((o) => o.trim().slice(0, 120)).filter(Boolean))].slice(0, 8);
      if (pollQuestion && pollOptions.length >= 2) {
        const { data: poll, error: pollErr } = await sb.from("polls")
          .insert({ thread_id: data.id, question: pollQuestion.slice(0, 200), created_by: state.user.id })
          .select("id").single();
        if (!pollErr && poll) {
          await sb.from("poll_options").insert(
            pollOptions.map((label, i) => ({ poll_id: poll.id, label, sort_order: i })));
        }
      }
      // מעקב אוטומטי אחרי הדיון של עצמכם, כדי לקבל התראות על תגובות
      await sb.from("thread_bookmarks")
        .insert({ thread_id: data.id, user_id: state.user.id })
        .then(() => state.bookmarks.add(data.id), () => {});
      toast("הדיון פורסם 🎉"); go(`#/thread/${data.id}`);
    }
  });
}

/* ---------- יצירת קשר ---------- */


/* ---------- בלוג מאמרים ---------- */

function articleCard(a) {
  return `
  <article class="article-card">
    <a class="article-card-media" href="#/blog/${esc(a.slug)}">
      ${a.cover_image ? `<img src="${esc(a.cover_image)}" alt="תמונת כיסוי למאמר ${esc(a.title)}" loading="lazy">` : `<span class="article-card-moon" aria-hidden="true">☾</span>`}
    </a>
    <div class="article-card-body">
      <h3><a href="#/blog/${esc(a.slug)}">${esc(a.title)}</a></h3>
      <p>${esc(a.excerpt || excerpt(a.body, 150))}</p>
      <div class="meta"><span>משה זוהר</span><span>${fmtDate(a.created_at)}</span>
        ${a.is_published ? "" : `<span class="tag-admin">טיוטה</span>`}</div>
      <div class="actions">
        <a class="btn btn-small" href="#/blog/${esc(a.slug)}">לקריאת המאמר</a>
        ${isAdmin() ? `<a class="btn btn-ghost btn-small" href="#/blog/edit/${esc(a.slug)}">עריכה</a>
        <button type="button" class="btn btn-danger btn-small" data-delete-article="${esc(a.slug)}">מחיקה</button>` : ""}
      </div>
    </div>
  </article>`;
}

async function fetchArticles(limit = 50) {
  if (!sb) return { data: [], error: null };
  let query = sb.from("articles")
    .select("id,slug,title,excerpt,cover_image,is_published,views_count,created_at,updated_at")
    .order("created_at", { ascending: false }).limit(limit);
  if (!isAdmin()) query = query.eq("is_published", true);
  return query;
}

async function loadHomeArticles() {
  const el = document.getElementById("home-articles");
  if (!el || !sb) return;
  const { data, error } = await sb.from("articles")
    .select("id,slug,title,excerpt,cover_image,is_published,created_at")
    .eq("is_published", true)
    .order("created_at", { ascending: false }).limit(3);
  if (error || !data?.length) { el.innerHTML = ""; return; }
  el.innerHTML = `
    <h2 class="section-title">📖 מאמרים אחרונים מהבלוג</h2>
    <section class="blog-grid">${data.map(articleCard).join("")}</section>
    <p><a class="btn btn-ghost btn-small" href="#/blog">לכל המאמרים בבלוג</a></p>`;
}

async function viewBlog() {
  setMeta({
    title: `בלוג מאמרים | ${BRAND_NAME}`,
    description: "מאמרי טארוט ומיסטיקה בעברית מאת משה זוהר: לימוד הקלפים, פריסות, קלפים הפוכים, אהבה וזוגיות ועוד.",
    hash: "#/blog",
    jsonLd: { "@context": "https://schema.org", "@type": "Blog",
      name: "בלוג המאמרים של משה זוהר", url: `${SITE_URL}#/blog`, inLanguage: "he",
      author: { "@type": "Person", name: "משה זוהר" } },
  });
  app.innerHTML = `
    <h2 class="section-title">📖 בלוג מאמרים</h2>
    <p class="hint">מאמרי טארוט ומיסטיקה מאת משה זוהר. ${esc(BRAND_SLOGAN)}.</p>
    ${isAdmin() ? `<p><a class="btn btn-small" href="#/blog/new">✍️ מאמר חדש</a></p>` : ""}
    <section id="blog-list" class="blog-grid"><div class="loading">טוען מאמרים…</div></section>`;
  const el = document.getElementById("blog-list");
  if (!sb) { el.innerHTML = `<div class="empty">הפורום ממתין לחיבור למסד הנתונים.</div>`; return; }
  const { data, error } = await fetchArticles();
  if (error) {
    el.innerHTML = `<div class="empty">המאמרים יופיעו כאן בקרוב.</div>`;
    return;
  }
  el.innerHTML = data?.length ? data.map(articleCard).join("")
    : `<div class="empty">עדיין אין מאמרים בבלוג.</div>`;
  bindArticleDelete(el, viewBlog);
}

function bindArticleDelete(root, refresh) {
  root.querySelectorAll("[data-delete-article]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("למחוק את המאמר? אי אפשר לשחזר אחרי המחיקה.")) return;
      const { error } = await sb.from("articles").delete().eq("slug", btn.dataset.deleteArticle);
      if (error) { toast(errText(error), true); return; }
      toast("המאמר נמחק");
      refresh();
    });
  });
}

function renderArticleBody(text) {
  return String(text || "").split(/\n\s*\n/).map((block) => {
    const t = block.trim();
    if (!t) return "";
    if (t.startsWith("## ")) return `<h2 class="section-title">${esc(t.slice(3).trim())}</h2>`;
    return `<p>${renderBody(t).replaceAll("\n", "<br>")}</p>`;
  }).join("");
}

async function viewArticle(slug) {
  app.innerHTML = `<div class="loading">טוען מאמר…</div>`;
  if (!sb) { app.innerHTML = `<div class="empty">הפורום ממתין לחיבור למסד הנתונים.</div>`; return; }
  let query = sb.from("articles").select("*").eq("slug", slug);
  if (!isAdmin()) query = query.eq("is_published", true);
  const { data: a, error } = await query.single();
  if (error || !a) {
    app.innerHTML = `<div class="empty">המאמר לא נמצא. <a href="#/blog">לכל המאמרים</a></div>`;
    return;
  }
  sb.rpc("increment_article_views", { aid: Number(a.id) }).then(() => {}, () => {});
  const shareUrl = `${SITE_URL}blog/${a.slug}.html`;
  const shareText = encodeURIComponent(`${a.title} | בלוג המאמרים של משה זוהר ${shareUrl}`);
  setMeta({
    title: `${a.title} | בלוג מאמרים | ${BRAND_NAME}`,
    description: a.excerpt || excerpt(a.body, 200),
    hash: `#/blog/${a.slug}`,
    jsonLd: { "@context": "https://schema.org", "@type": "Article",
      headline: a.title, description: a.excerpt || excerpt(a.body, 200),
      image: a.cover_image || undefined, inLanguage: "he",
      datePublished: a.created_at, dateModified: a.updated_at,
      url: shareUrl,
      author: { "@type": "Person", name: "משה זוהר" },
      publisher: { "@type": "Organization", name: BRAND_NAME, url: SITE_URL } },
  });
  app.innerHTML = `
    <p><a href="#/blog">→ לכל המאמרים</a></p>
    <article class="thread-head article-full">
      ${a.cover_image ? `<img class="article-cover" src="${esc(a.cover_image)}" alt="תמונת כיסוי למאמר ${esc(a.title)}" loading="lazy">
      <p class="hint card-credit">איור מקורי של פמלה קולמן סמית מחפיסת ריידר וייט, מקור ויקישיתוף</p>` : ""}
      <h1>${esc(a.title)}</h1>
      <div class="meta"><span>מאת משה זוהר</span><span>${fmtDate(a.created_at)}</span>
        ${a.is_published ? "" : `<span class="tag-admin">טיוטה</span>`}</div>
      ${a.excerpt ? `<p class="article-lead">${esc(a.excerpt)}</p>` : ""}
      <div class="article-body">${renderArticleBody(a.body)}</div>
      <div class="article-cta">
        <p>רוצים הכוונה אישית? דברו איתי</p>
        <a class="article-cta-btn" href="https://wa.me/972522395321" target="_blank" rel="noopener">ליצירת קשר עם משה בוואטסאפ</a>
      </div>
      <div class="actions">
        <a class="btn btn-small" href="https://wa.me/?text=${shareText}" target="_blank" rel="noopener">שיתוף בוואטסאפ</a>
        <a class="btn btn-ghost btn-small" href="#/contact">יצירת קשר עם משה זוהר</a>
        <a class="btn btn-ghost btn-small" href="#/new?title=${encodeURIComponent("דיון על המאמר: " + a.title)}">דיון על המאמר בפורום</a>
        ${isAdmin() ? `<a class="btn btn-ghost btn-small" href="#/blog/edit/${esc(a.slug)}">עריכת המאמר</a>
        <button type="button" class="btn btn-danger btn-small" data-delete-article="${esc(a.slug)}">מחיקת המאמר</button>` : ""}
      </div>
    </article>
    <h2 class="section-title">מאמרים נוספים</h2>
    <section id="more-articles" class="blog-grid"><div class="loading">טוען…</div></section>`;
  bindArticleDelete(app, () => go("#/blog"));
  const { data: more } = await sb.from("articles")
    .select("id,slug,title,excerpt,cover_image,is_published,created_at")
    .eq("is_published", true).neq("slug", slug)
    .order("created_at", { ascending: false }).limit(3);
  const moreEl = document.getElementById("more-articles");
  if (moreEl) moreEl.innerHTML = more?.length ? more.map(articleCard).join("")
    : `<div class="empty">עדיין אין מאמרים נוספים.</div>`;
}

async function viewArticleForm(editSlug) {
  if (!state.user) { requireLogin(editSlug ? `#/blog/edit/${editSlug}` : "#/blog/new"); return; }
  if (!isAdmin()) {
    app.innerHTML = `<div class="empty">רק מנהל הפורום יכול לכתוב מאמרים בבלוג. <a href="#/blog">לבלוג</a></div>`;
    return;
  }
  let existing = null;
  if (editSlug) {
    app.innerHTML = `<div class="loading">טוען מאמר…</div>`;
    const { data, error } = await sb.from("articles").select("*").eq("slug", editSlug).single();
    if (error || !data) { app.innerHTML = `<div class="empty">המאמר לא נמצא. <a href="#/blog">לבלוג</a></div>`; return; }
    existing = data;
  }
  setMeta({ title: `${existing ? "עריכת מאמר" : "מאמר חדש"} | ${BRAND_NAME}`, hash: "#/blog/new" });
  app.innerHTML = `
    <section class="form-card">
      <h1>${existing ? "עריכת מאמר" : "מאמר חדש בבלוג"}</h1>
      <form id="article-form">
        <label>כותרת המאמר
          <input type="text" name="title" required minlength="3" maxlength="160"
            value="${esc(existing?.title || "")}" placeholder="כותרת המאמר"></label>
        <label>כתובת המאמר באנגלית
          <input type="text" name="slug" required maxlength="120" dir="ltr"
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            value="${esc(existing?.slug || "")}" placeholder="my-article-slug"></label>
        <p class="hint">אותיות אנגליות קטנות, מספרים ומקפים בלבד. הכתובת תהיה חלק מקישור המאמר.</p>
        <label>תקציר
          <textarea name="excerpt" rows="3" maxlength="500"
            placeholder="תקציר קצר שמופיע בכרטיס המאמר ובחיפוש">${esc(existing?.excerpt || "")}</textarea></label>
        <label>תמונת כיסוי, כתובת תמונה
          <input type="url" name="cover_image" maxlength="600" dir="ltr"
            value="${esc(existing?.cover_image || "")}" placeholder="https://"></label>
        <label>תוכן המאמר
          <textarea name="body" required minlength="50" rows="18"
            placeholder="כתבו כאן את המאמר. שורה ריקה מפרידה בין פסקאות, ושורה שמתחילה בסולמית כפולה היא כותרת משנה.">${esc(existing?.body || "")}</textarea></label>
        <label class="check-label">
          <input type="checkbox" name="is_published" ${existing?.is_published !== false ? "checked" : ""}>
          המאמר מפורסם וגלוי לכולם</label>
        <div class="form-actions">
          <button class="btn" type="submit">${existing ? "שמירת המאמר" : "פרסום המאמר"}</button>
          <a class="btn btn-ghost" href="#/blog">ביטול</a>
        </div>
      </form>
    </section>`;
  document.getElementById("article-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      title: String(fd.get("title") || "").trim(),
      slug: String(fd.get("slug") || "").trim().toLowerCase(),
      excerpt: String(fd.get("excerpt") || "").trim() || null,
      cover_image: String(fd.get("cover_image") || "").trim() || null,
      body: String(fd.get("body") || "").trim(),
      is_published: fd.get("is_published") === "on",
      author_id: state.user.id,
    };
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(payload.slug) || payload.slug === "new" || payload.slug === "edit") {
      toast("כתובת המאמר חייבת להיות באותיות אנגליות קטנות, מספרים ומקפים", true);
      return;
    }
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    const { error } = existing
      ? await sb.from("articles").update(payload).eq("id", existing.id)
      : await sb.from("articles").insert(payload);
    btn.disabled = false;
    if (error) {
      toast(error.code === "23505" ? "כבר קיים מאמר עם כתובת כזו, בחרו כתובת אחרת" : errText(error), true);
      return;
    }
    toast(existing ? "המאמר עודכן" : "המאמר פורסם בבלוג");
    go(`#/blog/${payload.slug}`);
  });
}

/* ---------- מחשבון נומרולוגיה ---------- */

const GEMATRIA = { "א":1,"ב":2,"ג":3,"ד":4,"ה":5,"ו":6,"ז":7,"ח":8,"ט":9,"י":10,"כ":20,"ך":20,"ל":30,"מ":40,"ם":40,"נ":50,"ן":50,"ס":60,"ע":70,"פ":80,"ף":80,"צ":90,"ץ":90,"ק":100,"ר":200,"ש":300,"ת":400 };
const VOWEL_LETTERS = new Set(["א","ה","ו","י"]);

const NUM_MEANINGS = {
  1: { name: "המנהיג", text: "אנרגיה של התחלה, עצמאות ויוזמה. יש כאן רצון ללכת בדרך שלכם ולהוביל, ולצד זה חשוב ללמוד גם להקשיב ולא להישאר לבד עם הכול." },
  2: { name: "המגשר", text: "אנרגיה של רגישות, שיתוף פעולה ואיזון. אתם קולטים אווירה ואנשים בעדינות, והכוח שלכם גדל כשיש הרמוניה וביטחון רגשי סביבכם." },
  3: { name: "היוצר", text: "אנרגיה של ביטוי, שמחה ויצירתיות. מילים, רעיונות וחיבור לאנשים באים לכם בטבעיות, וכדאי לתת מקום קבוע למה שמדליק אתכם מבפנים." },
  4: { name: "הבונה", text: "אנרגיה של יציבות, סדר והתמדה. אתם בונים צעד אחר צעד ומחפשים קרקע בטוחה, והשיעור הוא להשאיר גם מקום לגמישות ולשינוי." },
  5: { name: "החופשי", text: "אנרגיה של תנועה, סקרנות וחופש. שינוי וחוויות חדשות מזינים אתכם, וכדאי למצוא עוגן אחד יציב כדי שהחופש לא יהפוך לפיזור." },
  6: { name: "המטפל", text: "אנרגיה של אהבה, אחריות ובית. חשוב לכם לדאוג לקרובים וליצור הרמוניה, ולצד זה לזכור שגם לכם מגיע לקבל ולא רק לתת." },
  7: { name: "המחפש", text: "אנרגיה של עומק, חכמה וחיפוש פנימי. אתם זקוקים לזמן שקט כדי להבין דברים באמת, והאינטואיציה שלכם חזקה כשאתם מקשיבים לה." },
  8: { name: "המגשים", text: "אנרגיה של כוח, הישגים וניהול. יש כאן יכולת לבנות הצלחה בעולם החומר, והאיזון מגיע כשזוכרים שגם הלב והמשמעות חשובים לא פחות מהתוצאה." },
  9: { name: "הנותן", text: "אנרגיה של חמלה, רוחב לב וסיום מעגלים. אתם רואים את התמונה הגדולה ורוצים להיטיב, וכדאי לשים גבולות כדי לא להתרוקן למען כולם." },
  11: { name: "המאיר", text: "מספר מאסטר של השראה ואינטואיציה חזקה. יש כאן רגישות גבוהה ורצון להאיר לאחרים את הדרך, ולצד זה צורך בקרקוע ובמנוחה כדי לא להישחק." },
  22: { name: "הבונה הגדול", text: "מספר מאסטר של חזון שמתגשם במציאות. יש כאן יכולת להפוך רעיון גדול למבנה ממשי, צעד אחר צעד, בסבלנות ובאחריות." },
  33: { name: "המרפא", text: "מספר מאסטר של אהבה, ריפוי ונתינה מהלב. יש כאן קריאה ללוות ולחזק אחרים, ולצד זה חשוב לשמור גם על עצמכם ועל הגבולות שלכם." },
};

function reduceNum(n) {
  let x = Math.abs(Math.trunc(n));
  while (x > 9 && x !== 11 && x !== 22 && x !== 33) {
    x = String(x).split("").reduce((a, d) => a + Number(d), 0);
  }
  return x;
}

function hebrewLetters(str) {
  return [...String(str || "")].filter((ch) => GEMATRIA[ch]);
}

function nameSum(str, filterFn) {
  const letters = hebrewLetters(str).filter((ch) => !filterFn || filterFn(ch));
  const parts = letters.map((ch) => ({ ch, val: GEMATRIA[ch] }));
  const total = parts.reduce((a, p) => a + p.val, 0);
  return { letters, parts, total, reduced: total ? reduceNum(total) : null };
}

function calcDetail(parts, total, reduced) {
  const seq = parts.map((p) => `${p.ch} ${p.val}`).join(" + ");
  return `${seq} = ${total} ובצמצום ${reduced}`;
}

function numCard(title, aspect, result, detail) {
  if (!result) {
    return `<article class="num-card"><div class="num-big">אין</div>
      <h3>${esc(title)}</h3><p class="num-aspect">${esc(aspect)}</p>
      <p>בשם שהוזן לא נמצאו אותיות מתאימות לחישוב הזה.</p></article>`;
  }
  const m = NUM_MEANINGS[result];
  return `<article class="num-card">
    <div class="num-big" aria-label="מספר ${result}">${result}</div>
    <h3>${esc(title)}: ${esc(m.name)}</h3>
    <p class="num-aspect">${esc(aspect)}</p>
    <p>${esc(m.text)}</p>
    <p class="num-detail">דרך החישוב: ${esc(detail)}</p>
  </article>`;
}

function viewNumerology() {
  setMeta({
    title: `מחשבון נומרולוגיה ומפה נומרולוגית | ${BRAND_NAME}`,
    description: "מחשבון נומרולוגיה בעברית: שם מלא, שם האמא ותאריך לידה ומקבלים מפה נומרולוגית עם נתיב חיים, מספר גורל, נשמה, אישיות ושנה אישית.",
    hash: "#/numerology",
  });
  const todayIso = new Date().toISOString().slice(0, 10);
  app.innerHTML = `
    <section class="form-card num-wrap">
      <h1>מחשבון נומרולוגיה</h1>
      <p class="contact-intro">רשמו שם מלא, שם האמא ותאריך לידה, וקבלו מפה נומרולוגית אישית עם נתיב חיים, מספר גורל, מספר נשמה, אישיות, השפעת שם האמא והשנה האישית שלכם.</p>
      <p class="hint">החישוב נעשה כאן בדפדפן שלכם בלבד. הפרטים לא נשלחים לשרת ולא נשמרים אצלנו.</p>
      <form id="num-form" novalidate>
        <label>שם מלא
          <input type="text" name="full_name" required minlength="2" maxlength="80" autocomplete="name" placeholder="למשל דנה לוי"></label>
        <label>שם האמא
          <input type="text" name="mother_name" required minlength="2" maxlength="60" placeholder="למשל רחל"></label>
        <label>תאריך לידה
          <input type="date" name="birth_date" required min="1900-01-01" max="${todayIso}"></label>
        <p class="form-error" id="num-error" role="alert" hidden></p>
        <button class="btn num-submit" type="submit">חישוב המפה שלי</button>
      </form>
      <div id="num-result" aria-live="polite"></div>
    </section>`;

  const form = document.getElementById("num-form");
  const errEl = document.getElementById("num-error");
  const resultEl = document.getElementById("num-result");

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const fullName = String(fd.get("full_name") || "").trim();
    const motherName = String(fd.get("mother_name") || "").trim();
    const birth = String(fd.get("birth_date") || "").trim();
    const showError = (msg) => { errEl.textContent = msg; errEl.hidden = false; resultEl.innerHTML = ""; };
    errEl.hidden = true;

    if (hebrewLetters(fullName).length < 2) return showError("נא לרשום שם מלא בעברית, לפחות שתי אותיות.");
    if (hebrewLetters(motherName).length < 2) return showError("נא לרשום את שם האמא בעברית, לפחות שתי אותיות.");
    const m = birth.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return showError("נא לבחור תאריך לידה מלא.");
    const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
    const birthDate = new Date(year, month - 1, day);
    if (birthDate.getFullYear() !== year || birthDate.getMonth() !== month - 1 || birthDate.getDate() !== day)
      return showError("תאריך הלידה אינו תקין, בדקו אותו ונסו שוב.");
    if (birthDate > new Date()) return showError("תאריך הלידה לא יכול להיות בעתיד.");
    if (year < 1900) return showError("נא לרשום תאריך לידה משנת 1900 והלאה.");

    const digits = `${String(day).padStart(2, "0")}${String(month).padStart(2, "0")}${year}`.split("").map(Number);
    const lifeTotal = digits.reduce((a, d) => a + d, 0);
    const lifePath = reduceNum(lifeTotal);
    const destiny = nameSum(fullName);
    const soul = nameSum(fullName, (ch) => VOWEL_LETTERS.has(ch));
    const personality = nameSum(fullName, (ch) => !VOWEL_LETTERS.has(ch));
    const mother = nameSum(motherName);
    const combinedTotal = destiny.total + mother.total;
    const combined = reduceNum(combinedTotal);
    const birthDayNum = reduceNum(day);
    const attitude = reduceNum(day + month);

    const now = new Date();
    const curYear = now.getFullYear(), curMonth = now.getMonth() + 1, curDay = now.getDate();
    const pyParts = [reduceNum(day), reduceNum(month), reduceNum(curYear)];
    const personalYear = reduceNum(pyParts.reduce((a, b) => a + b, 0));
    const personalMonth = reduceNum(personalYear + curMonth);
    const personalDay = reduceNum(personalMonth + curDay);

    const dateText = `${day}.${month}.${year}`;
    const waText = encodeURIComponent(`שלום משה, חישבתי מפה נומרולוגית בפורום ואשמח למפה אישית מעמיקה. השם שלי ${fullName} ותאריך הלידה שלי ${dateText}`);

    resultEl.innerHTML = `
      <section class="num-map" aria-label="המפה הנומרולוגית שלכם">
        <h2 class="section-title">המפה הנומרולוגית של ${esc(fullName)}</h2>
        <p class="hint">תאריך לידה ${esc(dateText)} ושם האמא ${esc(motherName)}. המספרים חושבו בגימטריה עברית ובצמצום ספרות, עם שמירת מספרי מאסטר 11 ו 22 ו 33.</p>
        <div class="num-grid">
          ${numCard("נתיב חיים", "הדרך המרכזית והשיעורים שהחיים מזמנים לכם", lifePath,
            `${digits.join(" + ")} = ${lifeTotal} ובצמצום ${lifePath}`)}
          ${numCard("מספר גורל וביטוי", "הכישרונות והדרך שבה אתם מבטאים את עצמכם בעולם", destiny.reduced,
            calcDetail(destiny.parts, destiny.total, destiny.reduced))}
          ${numCard("מספר נשמה", "הרצון הפנימי ומה שהלב באמת מבקש", soul.reduced,
            soul.reduced ? calcDetail(soul.parts, soul.total, soul.reduced) : "")}
          ${numCard("מספר אישיות", "הרושם הראשוני והדרך שבה אחרים רואים אתכם", personality.reduced,
            personality.reduced ? calcDetail(personality.parts, personality.total, personality.reduced) : "")}
          ${numCard("מספר יום לידה", "מתנה וכישרון שנולדתם איתם", birthDayNum,
            `יום הלידה ${day} ובצמצום ${birthDayNum}`)}
          ${numCard("מספר גישה", "הגישה שלכם לחיים ולאנשים סביבכם", attitude,
            `יום ${day} + חודש ${month} = ${day + month} ובצמצום ${attitude}`)}
          ${numCard("השפעת שם האמא", "השורש והבסיס הרגשי שממנו צמחתם", mother.reduced,
            calcDetail(mother.parts, mother.total, mother.reduced))}
          ${numCard("שם מלא עם שם האמא", "החיבור בין הזהות שלכם לשורש המשפחתי", combined,
            `שם מלא ${destiny.total} + שם האמא ${mother.total} = ${combinedTotal} ובצמצום ${combined}`)}
          ${numCard("שנה אישית", `האנרגיה שמלווה אתכם בשנת ${curYear}`, personalYear,
            `יום ${pyParts[0]} + חודש ${pyParts[1]} + שנה ${pyParts[2]} ובצמצום ${personalYear}`)}
          ${numCard("חודש אישי", "האנרגיה שמלווה אתכם בחודש הנוכחי", personalMonth,
            `שנה אישית ${personalYear} + חודש ${curMonth} ובצמצום ${personalMonth}`)}
          ${numCard("יום אישי", "האנרגיה שמלווה אתכם היום", personalDay,
            `חודש אישי ${personalMonth} + יום ${curDay} ובצמצום ${personalDay}`)}
        </div>
        <section class="num-summary">
          <h3>סיכום המפה</h3>
          <p>נתיב החיים ${lifePath} (${esc(NUM_MEANINGS[lifePath].name)}) מספר על הדרך והשיעורים שלכם. מספר הגורל ${destiny.reduced} (${esc(NUM_MEANINGS[destiny.reduced].name)}) מספר על הכישרונות והביטוי שלכם בעולם${soul.reduced ? `, ומספר הנשמה ${soul.reduced} (${esc(NUM_MEANINGS[soul.reduced].name)}) מספר על מה שהלב מבקש מבפנים` : ""}. כששלושתם עובדים יחד, הדרך החיצונית והרצון הפנימי נפגשים, ומשם מגיעה תחושת המשמעות. זו מפה כללית להכוונה ולהתבוננות, לא תחזית מוחלטת.</p>
          <a class="btn num-wa" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">למפה אישית מעמיקה עם משה בוואטסאפ</a>
          <button class="btn btn-ghost" type="button" id="num-reset">חישוב מחדש</button>
        </section>
      </section>`;

    document.getElementById("num-reset").addEventListener("click", () => {
      form.reset();
      resultEl.innerHTML = "";
      errEl.hidden = true;
      form.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

/* ---------- הורוסקופ אונליין ---------- */

const ZODIAC_SIGNS = [
  { id: "aries", name: "טלה", symbol: "♈", dates: "21 במרץ עד 19 באפריל", from: [3, 21], to: [4, 19], element: "אש", trait: "יוזמה ואומץ" },
  { id: "taurus", name: "שור", symbol: "♉", dates: "20 באפריל עד 20 במאי", from: [4, 20], to: [5, 20], element: "אדמה", trait: "יציבות וסבלנות" },
  { id: "gemini", name: "תאומים", symbol: "♊", dates: "21 במאי עד 20 ביוני", from: [5, 21], to: [6, 20], element: "אוויר", trait: "סקרנות ותקשורת" },
  { id: "cancer", name: "סרטן", symbol: "♋", dates: "21 ביוני עד 22 ביולי", from: [6, 21], to: [7, 22], element: "מים", trait: "רגישות ובית" },
  { id: "leo", name: "אריה", symbol: "♌", dates: "23 ביולי עד 22 באוגוסט", from: [7, 23], to: [8, 22], element: "אש", trait: "ביטחון ויצירתיות" },
  { id: "virgo", name: "בתולה", symbol: "♍", dates: "23 באוגוסט עד 22 בספטמבר", from: [8, 23], to: [9, 22], element: "אדמה", trait: "דיוק וסדר" },
  { id: "libra", name: "מאזניים", symbol: "♎", dates: "23 בספטמבר עד 22 באוקטובר", from: [9, 23], to: [10, 22], element: "אוויר", trait: "איזון והרמוניה" },
  { id: "scorpio", name: "עקרב", symbol: "♏", dates: "23 באוקטובר עד 21 בנובמבר", from: [10, 23], to: [11, 21], element: "מים", trait: "עומק ונחישות" },
  { id: "sagittarius", name: "קשת", symbol: "♐", dates: "22 בנובמבר עד 21 בדצמבר", from: [11, 22], to: [12, 21], element: "אש", trait: "חופש ואופטימיות" },
  { id: "capricorn", name: "גדי", symbol: "♑", dates: "22 בדצמבר עד 19 בינואר", from: [12, 22], to: [1, 19], element: "אדמה", trait: "שאפתנות ואחריות" },
  { id: "aquarius", name: "דלי", symbol: "♒", dates: "20 בינואר עד 18 בפברואר", from: [1, 20], to: [2, 18], element: "אוויר", trait: "מקוריות וחברות" },
  { id: "pisces", name: "דגים", symbol: "♓", dates: "19 בפברואר עד 20 במרץ", from: [2, 19], to: [3, 20], element: "מים", trait: "דמיון וחמלה" },
];

const HORO_BANK = {
  general: [
    "האנרגיה סביבכם מתבהרת וקל יותר לראות מה באמת חשוב כעת.",
    "זה זמן טוב להאט מעט, לנשום עמוק ולבחור צעד אחד ברור קדימה.",
    "שיחה קטנה עשויה לפתוח דלת שחיכיתם לה זמן רב.",
    "האינטואיציה שלכם חדה במיוחד, שווה להקשיב לה לפני שמחליטים.",
    "משהו שהיה תקוע מתחיל לזוז, גם אם בקצב שקט ועדין.",
    "הכוחות שלכם חוזרים אליכם כשאתם מפסיקים לרצות את כולם.",
    "הפתעה נעימה יכולה להגיע מכיוון שלא ציפיתם לו.",
    "זה זמן לסדר עדיפויות ולשחרר מה שכבר לא משרת אתכם.",
    "הקסם האישי שלכם מורגש, ואנשים נמשכים לחום ולנוכחות שלכם.",
    "צעד קטן היום עשוי להפוך למפנה גדול בהמשך הדרך.",
    "הלב מבקש פשטות: פחות רעש, יותר אמת וקרבה.",
    "אתם מתקרבים לתשובה שחיפשתם, גם אם היא מגיעה בהדרגה.",
    "היקום מזכיר לכם שהקצב שלכם הוא הקצב הנכון עבורכם.",
    "מפגש עם אדם מהעבר או זיכרון ישן מביא איתו הבנה חדשה.",
    "הביטחון שלכם מתחזק כשאתם עומדים מאחורי הבחירות שלכם.",
    "זה זמן טוב להתחיל משהו חדש, אפילו בקטן ובזהירות.",
  ],
  general2: [
    "התכונה שלכם, {trait}, תעזור לכם לעבור את התקופה הזאת בחן.",
    "כמזל {element}, אתם יודעים להפוך אתגר להזדמנות לצמיחה.",
    "שמרו על לב פתוח, אבל גם על גבולות ברורים ומכבדים.",
    "מה שתזרעו בתקופה הזאת עשוי להבשיל מהר מהצפוי.",
    "אל תמהרו לשפוט את עצמכם, אתם בדרך הנכונה לכם.",
    "רגע של שקט עם עצמכם יחזיר לכם צלילות וכוח.",
    "הסביבה מגיבה טוב לכנות שלכם, במיוחד כשמדברים מהלב.",
    "הזדמנות ללמוד משהו חדש על עצמכם עומדת בפתח.",
    "האמונה בעצמכם היא המפתח, גם כשהדרך עדיין לא לגמרי ברורה.",
    "חיוך קטן ומילה טובה יכולים לשנות את כל האווירה סביבכם.",
    "התקופה הזאת מזמינה אתכם לסמוך על התהליך ועל עצמכם.",
    "בחרו במה שממלא אתכם, והשאר יסתדר סביב הבחירה הזאת.",
  ],
  love: [
    "באהבה, כנות עדינה תקרב אליכם את מי שחשוב לכם.",
    "זה זמן טוב לומר מה אתם מרגישים, בלי לחכות לרגע המושלם.",
    "מחווה קטנה של תשומת לב תעשה הבדל גדול בלב של מישהו.",
    "אם אתם בזוגיות, רגע משותף ושקט יחזק את הקרבה ביניכם.",
    "אם אתם מחפשים אהבה, הישארו פתוחים למפגש לא צפוי.",
    "הלב שלכם מבקש ביטחון, ותקשורת ברורה תביא אותו.",
    "הימנעו מהנחות, שאלו והקשיבו באמת לתשובה.",
    "רומנטיקה מתחילה בפרטים הקטנים, שימו לב אליהם.",
    "זה זמן לרפא פצע ישן ולפנות מקום לאהבה חדשה.",
    "המשיכה סביבכם מתחזקת כשאתם נינוחים ובטוחים בעצמכם.",
    "מילה חמה בזמן הנכון יכולה להמיס מרחק שנוצר ביניכם.",
    "תנו לאהבה לגדול בקצב טבעי, בלי לחץ ובלי מבחנים.",
    "הקשרים שלכם מתעמקים כשאתם מראים גם את הצד הרך שלכם.",
    "פגישה עם אדם חדש עשויה להרגיש מוכרת ונעימה מהרגע הראשון.",
  ],
  work: [
    "בעבודה, מיקוד במשימה אחת בכל פעם יביא תוצאות יפות.",
    "רעיון שעלה לכם שווה בדיקה, הוא עשוי להתפתח למשהו גדול.",
    "זה זמן טוב לסדר כספים ותוכניות, בשקט ובלי לחץ.",
    "שיתוף פעולה עם אדם מהימן יקדם אתכם יותר מעבודה לבד.",
    "אל תפחדו לבקש את מה שמגיע לכם, בנימוס ובביטחון.",
    "הזדמנות מקצועית עשויה להגיע דרך המלצה או שיחה אקראית.",
    "סבלנות משתלמת, במיוחד כשהתוצאות מתעכבות מעט.",
    "זה זמן ללמוד מיומנות חדשה שתפתח בפניכם דלתות.",
    "הימנעו מהוצאה פזיזה, בדקו פעמיים לפני שאתם מתחייבים.",
    "העבודה הקשה שלכם מתחילה להיראות, וההכרה בדרך אליכם.",
    "סדר וארגון קטנים יחסכו לכם זמן ואנרגיה בהמשך.",
    "זה זמן טוב להציג את עצמכם ואת מה שאתם יודעים לעשות.",
    "החלטה כלכלית שקולה כעת תשרת אתכם לאורך זמן.",
    "היצירתיות שלכם היא נכס, תנו לה מקום גם בענייני כסף.",
  ],
  health: [
    "הגוף מבקש מנוחה אמיתית, הקשיבו לו בלי רגשות אשם.",
    "תנועה קלה באוויר הפתוח תחזיר לכם אנרגיה ושמחה.",
    "שינה טובה תעשה פלאים למצב הרוח ולצלילות שלכם.",
    "שתו מים, אכלו לאט, ותנו לגוף את מה שהוא צריך.",
    "זה זמן לשחרר מתח מהכתפיים ומהנשימה, צעד אחר צעד.",
    "האנרגיה שלכם עולה כשאתם מקיפים את עצמכם באנשים טובים.",
    "הקשיבו לגוף לפני שהוא צריך לצעוק, הוא מדבר בשקט.",
    "רגע של מדיטציה או תפילה ירגיע את הלב והמחשבות.",
    "הימנעו מעומס יתר, גם מנוחה היא חלק מההתקדמות.",
    "טבע, שמש וים הם תרופה טובה לנפש שלכם כעת.",
    "הגבולות שלכם חשובים לבריאות שלכם, שמרו עליהם באהבה.",
    "צחוק טוב עם חברים הוא ריפוי אמיתי בתקופה הזאת.",
    "זה זמן לחזור להרגל בריא אחד קטן ולהתמיד בו.",
    "הנפש נרגעת כשמפסיקים להשוות את עצמכם לאחרים.",
  ],
  tip: [
    "כתבו שלושה דברים שאתם מודים עליהם, וקראו אותם לפני השינה.",
    "התקשרו לאדם שאתם אוהבים, בלי סיבה מיוחדת.",
    "סדרו פינה אחת בבית, הסדר בחוץ עושה סדר גם בפנים.",
    "צאו להליכה קצרה ותנו למחשבות להסתדר מעצמן.",
    "אמרו כן להזדמנות אחת שמרגשת אתכם, גם אם היא קטנה.",
    "הניחו את הטלפון בצד לשעה ותיהנו מהשקט.",
    "כתבו את החלום שלכם על דף, כאילו הוא כבר בדרך אליכם.",
    "עשו מעשה טוב קטן למישהו, בלי לצפות לתמורה.",
    "בחרו שיר שאתם אוהבים ורקדו איתו במטבח.",
    "התחילו את היום עם כוס מים וחיוך למראה.",
    "סלחו לעצמכם על משהו ישן, מגיע לכם להמשיך הלאה.",
    "שאלו את עצמכם מה הלב באמת רוצה, והקשיבו לתשובה.",
    "קבעו זמן לעצמכם ביומן, כמו פגישה חשובה לכל דבר.",
    "הביטו בשמיים כמה דקות, זה מרחיב את הלב.",
  ],
  colors: ["זהב", "סגול עמוק", "ורוד עדין", "תכלת", "ירוק אזמרגד", "אדום חם", "לבן", "כתום", "כחול מלכותי", "צהוב שמש", "טורקיז", "בורדו"],
};

function horoSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function horoRng(seedStr) {
  let a = horoSeed(seedStr);
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function horoPick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

function signForDate(month, day) {
  const v = month * 100 + day;
  for (const s of ZODIAC_SIGNS) {
    const from = s.from[0] * 100 + s.from[1];
    const to = s.to[0] * 100 + s.to[1];
    if (from <= to ? (v >= from && v <= to) : (v >= from || v <= to)) return s;
  }
  return ZODIAC_SIGNS[0];
}

function horoPeriod(kind, now) {
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
  const fmt = (dt) => dt.toLocaleDateString("he-IL", { day: "numeric", month: "long", year: "numeric" });
  if (kind === "daily") {
    return { key: `daily-${y}-${m}-${d}`, label: `ההורוסקופ היומי ל${now.toLocaleDateString("he-IL", { weekday: "long" })}, ${fmt(now)}`, short: "יומי" };
  }
  if (kind === "weekly") {
    const sunday = new Date(y, now.getMonth(), d - now.getDay());
    const saturday = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + 6);
    return { key: `weekly-${sunday.getFullYear()}-${sunday.getMonth() + 1}-${sunday.getDate()}`,
      label: `ההורוסקופ השבועי לשבוע של ${fmt(sunday)} עד ${fmt(saturday)}`, short: "שבועי" };
  }
  if (kind === "monthly") {
    return { key: `monthly-${y}-${m}`, label: `ההורוסקופ החודשי לחודש ${now.toLocaleDateString("he-IL", { month: "long" })} ${y}`, short: "חודשי" };
  }
  return { key: `yearly-${y}`, label: `ההורוסקופ השנתי לשנת ${y}`, short: "שנתי" };
}

function horoscopeText(sign, periodKey) {
  const rng = horoRng(`${sign.id}|${periodKey}`);
  const fill = (t) => t.replace("{trait}", sign.trait).replace("{element}", sign.element);
  return {
    general: `${horoPick(rng, HORO_BANK.general)} ${fill(horoPick(rng, HORO_BANK.general2))}`,
    love: horoPick(rng, HORO_BANK.love),
    work: horoPick(rng, HORO_BANK.work),
    health: horoPick(rng, HORO_BANK.health),
    tip: horoPick(rng, HORO_BANK.tip),
    luckyNumber: 1 + Math.floor(rng() * 49),
    luckyColor: horoPick(rng, HORO_BANK.colors),
  };
}

function viewHoroscope() {
  setMeta({
    title: `הורוסקופ אונליין יומי שבועי חודשי ושנתי | ${BRAND_NAME}`,
    description: "הורוסקופ אונליין בעברית לכל 12 המזלות: תחזית יומית, שבועית, חודשית ושנתית שמתעדכנת אוטומטית, עם אהבה, עבודה וכסף, בריאות, מספר מזל וצבע מזל.",
    hash: "#/horoscope",
  });
  const now = new Date();
  let selected = signForDate(now.getMonth() + 1, now.getDate());
  let kind = "daily";

  app.innerHTML = `
    <section class="form-card horo-wrap">
      <h1>הורוסקופ אונליין</h1>
      <p class="contact-intro">בחרו את המזל שלכם וקבלו תחזית יומית, שבועית, חודשית ושנתית שמתעדכנת אוטומטית. אפשר גם לרשום תאריך לידה והמזל יזוהה לבד.</p>
      <div class="horo-birth">
        <label>תאריך הלידה שלכם
          <input type="date" id="horo-birth-date"></label>
        <button class="btn btn-ghost" type="button" id="horo-birth-btn">זהה את המזל שלי</button>
        <p class="form-error" id="horo-error" role="alert" hidden></p>
      </div>
      <div class="horo-signs" role="group" aria-label="בחירת מזל">
        ${ZODIAC_SIGNS.map((s) => `
          <button type="button" class="horo-sign" data-sign="${s.id}" aria-pressed="false">
            <span class="horo-symbol" aria-hidden="true">${s.symbol}</span>
            <strong>מזל ${s.name}</strong>
            <small>${s.dates}</small>
          </button>`).join("")}
      </div>
      <div class="horo-tabs" role="group" aria-label="בחירת תקופה">
        ${[["daily", "יומי"], ["weekly", "שבועי"], ["monthly", "חודשי"], ["yearly", "שנתי"]]
          .map(([k, label]) => `<button type="button" class="horo-tab" data-kind="${k}" aria-pressed="false">${label}</button>`).join("")}
      </div>
      <div id="horo-result" aria-live="polite"></div>
      <p class="hint">ההורוסקופ הוא תוכן להשראה ולהתבוננות בלבד, ואינו תחליף לייעוץ אישי מקצועי.</p>
    </section>`;

  const resultEl = document.getElementById("horo-result");
  const errEl = document.getElementById("horo-error");

  function render() {
    document.querySelectorAll(".horo-sign").forEach((b) => {
      const on = b.dataset.sign === selected.id;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    document.querySelectorAll(".horo-tab").forEach((b) => {
      const on = b.dataset.kind === kind;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const period = horoPeriod(kind, new Date());
    const t = horoscopeText(selected, period.key);
    const waText = encodeURIComponent(`שלום משה, קראתי את ההורוסקופ ה${period.short} למזל ${selected.name} בפורום ואשמח למפה אישית מעמיקה`);
    resultEl.innerHTML = `
      <section class="horo-card" aria-label="ההורוסקופ של מזל ${esc(selected.name)}">
        <div class="horo-head">
          <span class="horo-big-symbol" aria-hidden="true">${selected.symbol}</span>
          <div>
            <h2>מזל ${esc(selected.name)}</h2>
            <p>${esc(selected.dates)} · מזל ${esc(selected.element)} · ${esc(selected.trait)}</p>
            <p class="horo-period">${esc(period.label)}</p>
          </div>
        </div>
        <p class="horo-general">${esc(t.general)}</p>
        <div class="horo-grid">
          <article class="horo-tile"><h3>אהבה וזוגיות</h3><p>${esc(t.love)}</p></article>
          <article class="horo-tile"><h3>עבודה וכסף</h3><p>${esc(t.work)}</p></article>
          <article class="horo-tile"><h3>בריאות ואנרגיה</h3><p>${esc(t.health)}</p></article>
          <article class="horo-tile"><h3>טיפ מעשי</h3><p>${esc(t.tip)}</p></article>
        </div>
        <p class="horo-lucky">מספר מזל: <strong>${t.luckyNumber}</strong> · צבע מזל: <strong>${esc(t.luckyColor)}</strong></p>
        <a class="btn num-wa" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">למפה אישית מעמיקה עם משה בוואטסאפ</a>
      </section>`;
  }

  document.querySelectorAll(".horo-sign").forEach((b) =>
    b.addEventListener("click", () => {
      selected = ZODIAC_SIGNS.find((s) => s.id === b.dataset.sign) || selected;
      errEl.hidden = true;
      render();
    }));
  document.querySelectorAll(".horo-tab").forEach((b) =>
    b.addEventListener("click", () => { kind = b.dataset.kind; render(); }));
  document.getElementById("horo-birth-btn").addEventListener("click", () => {
    const val = document.getElementById("horo-birth-date").value;
    const m = String(val || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) { errEl.textContent = "נא לבחור תאריך לידה מלא כדי לזהות את המזל."; errEl.hidden = false; return; }
    errEl.hidden = true;
    selected = signForDate(Number(m[2]), Number(m[3]));
    render();
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  render();
}

function viewContact() {
  setMeta({
    title: `יצירת קשר | ${BRAND_NAME}`,
    description: "פנייה אישית למשה זוהר בנושאי טארוט, נומרולוגיה ומיסטיקה.",
    hash: "#/contact",
  });
  app.innerHTML = `
    <section class="form-card contact-card">
      <h1>יצירת קשר</h1>
      <p class="contact-intro">מלאו את הפרטים ומשה זוהר יחזור אליכם בהקדם.</p>
      <form id="contact-form" novalidate>
        <label>שם מלא
          <input type="text" name="full_name" required minlength="2" maxlength="80"
            autocomplete="name" placeholder="השם המלא שלכם"></label>
        <label>מספר טלפון
          <input type="tel" name="phone" required maxlength="20" autocomplete="tel"
            inputmode="tel" dir="ltr" placeholder="0521234567"></label>
        <label>במה אני יכול לעזור לך?
          <textarea name="message" required minlength="3" maxlength="2000" rows="6"
            placeholder="כתבו כאן במה תרצו עזרה"></textarea></label>
        <div class="hp" aria-hidden="true">
          <label>אין למלא שדה זה <input type="text" name="website" tabindex="-1" autocomplete="off"></label>
        </div>
        <div class="form-actions contact-actions">
          <button class="btn contact-submit" type="submit">שליחת הפנייה</button>
        </div>
        <div id="contact-status" aria-live="polite"></div>
      </form>
      <p class="contact-alt">אפשר גם לפנות בוואטסאפ:
        <a href="https://wa.me/972522395321" target="_blank" rel="noopener">0522395321</a></p>
    </section>`;

  document.getElementById("contact-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const status = document.getElementById("contact-status");
    const btn = form.querySelector("button[type=submit]");
    const fd = new FormData(form);
    const fullName = String(fd.get("full_name") || "").trim();
    const rawPhone = String(fd.get("phone") || "").trim();
    const message = String(fd.get("message") || "").trim();
    const phone = rawPhone.replace(/[\s().-]/g, "").replace(/^\+972/, "0").replace(/^972(?=5)/, "0");
    const validPhone = /^0(?:[23489]\d{7}|[57]\d{8})$/.test(phone);

    if (String(fd.get("website") || "").trim()) return;
    if (fullName.length < 2) {
      status.innerHTML = `<div class="error-box">יש למלא שם מלא.</div>`;
      form.elements.full_name.focus();
      return;
    }
    if (!validPhone) {
      status.innerHTML = `<div class="error-box">יש למלא מספר טלפון ישראלי תקין.</div>`;
      form.elements.phone.focus();
      return;
    }
    if (message.length < 3) {
      status.innerHTML = `<div class="error-box">יש לכתוב במה אפשר לעזור לך.</div>`;
      form.elements.message.focus();
      return;
    }

    btn.disabled = true;
    btn.textContent = "שולח את הפנייה";
    status.innerHTML = "";
    try {
      const response = await fetch("https://formsubmit.co/ajax/moshe42z@icloud.com", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify({
          "שם מלא": fullName,
          "מספר טלפון": phone,
          "במה אני יכול לעזור": message,
          "_subject": `פנייה חדשה מהפורום: ${fullName}`,
          "_template": "table",
          "_captcha": "false",
        }),
      });
      const result = await response.json().catch(() => null);
      const succeeded = response.ok && result &&
        (result.success === true || String(result.success).toLowerCase() === "true");
      if (!succeeded) throw new Error("contact submit failed");
      form.reset();
      status.innerHTML = `<div class="notice contact-success">הפנייה נשלחה בהצלחה. תודה, משה זוהר יחזור אליך בהקדם.</div>`;
      toast("הפנייה נשלחה בהצלחה");
    } catch {
      status.innerHTML = `<div class="error-box">השליחה לא הצליחה כרגע. אפשר לנסות שוב בעוד רגע או לפנות בוואטסאפ למספר <a href="https://wa.me/972522395321" target="_blank" rel="noopener">0522395321</a>.</div>`;
      toast("השליחה לא הצליחה, אפשר לפנות בוואטסאפ", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "שליחת הפנייה";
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
    title: `${displayName(p)} | ${BRAND_NAME}`,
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
  const [followersRes, followingRes] = sb ? await Promise.all([
    sb.from("user_follows").select("follower_id", { count: "exact", head: true }).eq("following_id", p.id),
    sb.from("user_follows").select("following_id", { count: "exact", head: true }).eq("follower_id", p.id),
  ]) : [{ count: 0 }, { count: 0 }];
  const isFollowingUser = state.followingUsers.has(p.id);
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
          : `<button class="btn btn-small" data-action="start-conversation" data-id="${p.id}">✉️ שליחת הודעה פרטית</button>
             <button class="btn btn-small ${isFollowingUser ? "active" : "btn-ghost"}" data-action="follow-user" data-id="${p.id}">
               ${isFollowingUser ? "✓ עוקבים" : "➕ מעקב אחרי המשתמש"}</button>`}
        <span class="hint">${followersRes.count || 0} עוקבים · עוקב אחרי ${followingRes.count || 0}</span>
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
  followed_user_thread: "פתח/ה דיון חדש",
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

  // צפייה בעמוד ההתראות מסמנת אותן כנקראות ומאפסת את מספר הפעמון.
  // הסימון החזותי של החדשות נשאר בתצוגה הנוכחית.
  if ((data || []).some((n) => !n.is_read)) {
    sb.from("notifications").update({ is_read: true })
      .eq("user_id", state.user.id).eq("is_read", false)
      .then(() => loadUnreadCounts(), () => {});
  }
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

  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const [usersRes, recentRes, reportsRes, threadCount, postCount, newUsersWeek, newThreadsWeek] =
    await Promise.all([
    sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(200),
    sb.from("threads").select(THREAD_SELECT).order("created_at", { ascending: false }).limit(20),
    sb.from("reports")
      .select("*, reporter:profiles!reporter_id(username,display_name), thread:threads(title), post:posts(body,thread_id)")
      .order("created_at", { ascending: false }).limit(100),
    sb.from("threads").select("id", { count: "exact", head: true }).eq("is_deleted", false),
    sb.from("posts").select("id", { count: "exact", head: true }).eq("is_deleted", false),
    sb.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", weekAgo),
    sb.from("threads").select("id", { count: "exact", head: true }).gte("created_at", weekAgo),
  ]);
  const users = usersRes.data;
  const recent = recentRes.data;
  const reports = reportsRes.data;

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
    <section class="stats-grid" aria-label="נתוני פעילות הקהילה">
      <div class="stat-card"><strong>${(users || []).length}</strong><small>משתמשים רשומים</small></div>
      <div class="stat-card"><strong>${threadCount.count || 0}</strong><small>דיונים</small></div>
      <div class="stat-card"><strong>${postCount.count || 0}</strong><small>תגובות</small></div>
      <div class="stat-card"><strong>${openReports.length}</strong><small>דיווחים פתוחים</small></div>
      <div class="stat-card"><strong>${newUsersWeek.count || 0}</strong><small>משתמשים חדשים השבוע</small></div>
      <div class="stat-card"><strong>${newThreadsWeek.count || 0}</strong><small>דיונים חדשים השבוע</small></div>
    </section>
    <div class="actions">
      <button class="btn btn-ghost btn-small" data-action="admin-export">⬇️ ייצוא גיבוי נתונים כקובץ JSON</button>
    </div>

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
      <thead><tr><th>שם</th><th>כתובת</th><th>קטגוריית אב</th><th>תיאור</th><th>סדר</th><th>פעולות</th></tr></thead>
      <tbody>
      ${state.categories.filter((c) => c.id).map((c) => `
        <tr>
          <td>${c.parent_id ? "↳ " : ""}${esc(c.name)}</td><td dir="ltr">${esc(c.slug)}</td>
          <td>${esc(state.categories.find((x) => Number(x.id) === Number(c.parent_id))?.name || "ראשית")}</td>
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
        <label>קטגוריית אב <span class="hint">(ריק לקטגוריה ראשית)</span>
          <select name="parent_id">
            <option value="">קטגוריה ראשית</option>
            ${topCategories().filter((c) => c.id).map((c) =>
              `<option value="${c.id}">${esc(c.name)}</option>`).join("")}
          </select></label>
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
      parent_id: fd.get("parent_id") ? Number(fd.get("parent_id")) : null,
    };
    if (payload.parent_id && id && Number(id) === payload.parent_id) {
      toast("קטגוריה לא יכולה להיות האב של עצמה", true); return;
    }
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

function closeMenu() {
  nav.classList.remove("open");
  const toggle = document.getElementById("menu-toggle");
  if (toggle) {
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "פתיחת תפריט");
  }
}

document.addEventListener("click", async (e) => {
  if (e.target.closest("#menu-toggle")) {
    const open = nav.classList.toggle("open");
    const toggle = document.getElementById("menu-toggle");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "סגירת תפריט" : "פתיחת תפריט");
    return;
  }
  if (e.target.closest("#main-nav a, #main-nav button")) closeMenu();
  const card = e.target.closest("[data-thread-link]");
  if (card && !e.target.closest("a, button")) {
    go(`#/thread/${card.dataset.threadLink}`);
    return;
  }
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;

  if (action === "retry-thread") { viewThread(id); return; }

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

  if (action === "follow-user") {
    if (!requireLogin(location.hash)) return;
    btn.disabled = true;
    const { error } = state.followingUsers.has(id)
      ? await sb.from("user_follows").delete()
          .eq("follower_id", state.user.id).eq("following_id", id)
      : await sb.from("user_follows")
          .insert({ follower_id: state.user.id, following_id: id });
    if (error) { toast(errText(error), true); btn.disabled = false; return; }
    state.followingUsers.has(id)
      ? state.followingUsers.delete(id) : state.followingUsers.add(id);
    toast(state.followingUsers.has(id)
      ? "עוקבים אחרי המשתמש, תקבלו התראה על דיונים חדשים"
      : "המעקב אחרי המשתמש בוטל");
    route();
    return;
  }

  if (action === "poll-vote") {
    if (!requireLogin(location.hash)) return;
    if (!clientRateLimit("pollvote", 2)) return;
    btn.disabled = true;
    const { error } = await sb.from("poll_votes").upsert(
      { poll_id: Number(btn.dataset.poll), option_id: Number(id), user_id: state.user.id },
      { onConflict: "poll_id,user_id" });
    if (error) { toast(errText(error), true); btn.disabled = false; return; }
    toast("ההצבעה נקלטה");
    refreshThreadView();
    return;
  }

  if (action === "toggle-solved") {
    const solved = btn.dataset.val === "true";
    const { error } = await sb.from("threads")
      .update({ is_solved: !solved, ...(solved ? { solution_post_id: null } : {}) })
      .eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast(solved ? "סימון הנפתר בוטל" : "הדיון סומן כפתור");
    refreshThreadView();
    return;
  }

  if (action === "mark-solution") {
    const threadId = Number(btn.dataset.thread);
    const { data: thread } = await sb.from("threads")
      .select("solution_post_id").eq("id", threadId).single();
    const isCurrent = Number(thread?.solution_post_id) === Number(id);
    const { error } = await sb.from("threads").update({
      solution_post_id: isCurrent ? null : Number(id),
      is_solved: !isCurrent,
    }).eq("id", threadId);
    if (error) { toast(errText(error), true); return; }
    toast(isCurrent ? "סימון הפתרון בוטל" : "התשובה סומנה כפתרון שהתקבל");
    refreshThreadView();
    return;
  }

  if (action === "admin-export") {
    if (!isAdmin()) return;
    btn.disabled = true;
    try {
      const tables = ["profiles", "categories", "threads", "posts",
        "thread_likes", "post_likes", "thread_bookmarks", "reports",
        "user_follows", "polls", "poll_options", "poll_votes"];
      const backup = { exported_at: new Date().toISOString(), forum: BRAND_NAME, tables: {} };
      for (const table of tables) {
        const { data, error } = await sb.from(table).select("*").limit(5000);
        backup.tables[table] = error ? { error: error.message } : data;
      }
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tarot-forum-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast("קובץ הגיבוי הורד");
    } catch (err) {
      toast("הייצוא נכשל, נסו שוב", true);
    }
    btn.disabled = false;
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
    els.namedItem("parent_id").value = c.parent_id || "";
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

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMenu();
  const card = e.target.closest?.("[data-thread-link]");
  if (card && (e.key === "Enter" || e.key === " ") && !e.target.closest("a, button")) {
    e.preventDefault();
    go(`#/thread/${card.dataset.threadLink}`);
  }
});

/* ---------- ניתוב ---------- */

function route() {
  closeMenu();
  if (state.user) loadUnreadCounts();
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
  if (parts[0] === "cards") return viewCards(params);
  if (parts[0] === "card" && parts[1]) return viewCard(decodeURIComponent(parts[1]));
  if (parts[0] === "spreads") return viewSpreads();
  if (parts[0] === "learn") return viewLearn();
  if (parts[0] === "challenge") return viewChallenge();
  if (parts[0] === "contact") return viewContact();
  if (parts[0] === "numerology") return viewNumerology();
  if (parts[0] === "horoscope") return viewHoroscope();
  if (parts[0] === "blog" && parts[1] === "new") return viewArticleForm(null);
  if (parts[0] === "blog" && parts[1] === "edit" && parts[2]) return viewArticleForm(decodeURIComponent(parts[2]));
  if (parts[0] === "blog" && parts[1]) return viewArticle(decodeURIComponent(parts[1]));
  if (parts[0] === "blog") return viewBlog();
  if (parts[0] === "new") return viewThreadForm(null, params);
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
  app.innerHTML = `<div class="empty">העמוד לא נמצא. <a href="#/">חזרה לדף הבית</a></div>`;
}

/* ---------- חלון קופץ מבצע ---------- */

let promoShownThisVisit = false;

function schedulePromoPopup() {
  const KEY = null;
  const today = null;
  setTimeout(() => {
    if (promoShownThisVisit) return;
    if (document.visibilityState !== "visible") {
      const onVisible = () => {
        if (document.visibilityState === "visible") {
          document.removeEventListener("visibilitychange", onVisible);
          showPromoPopup(KEY, today);
        }
      };
      document.addEventListener("visibilitychange", onVisible);
      return;
    }
    showPromoPopup(KEY, today);
  }, 25000);
}

function showPromoPopup(key, today) {
  if (promoShownThisVisit || document.getElementById("promo-popup")) return;
  promoShownThisVisit = true;
  
  const waText = encodeURIComponent("משה אני רוצה שאלה אחת ממוקדת בטארוט");
  const overlay = document.createElement("div");
  overlay.className = "promo-overlay";
  overlay.id = "promo-popup";
  overlay.innerHTML = `
    <div class="promo-card" role="dialog" aria-modal="true" aria-labelledby="promo-title">
      <button type="button" class="promo-close" aria-label="סגירת החלון">×</button>
      <div class="promo-cards" aria-hidden="true">
        <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/RWS_Tarot_01_Magician.jpg/500px-RWS_Tarot_01_Magician.jpg" alt="" loading="lazy">
        <img class="promo-card-mid" src="https://upload.wikimedia.org/wikipedia/commons/thumb/d/db/RWS_Tarot_17_Star.jpg/500px-RWS_Tarot_17_Star.jpg" alt="" loading="lazy">
        <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/7/7f/RWS_Tarot_18_Moon.jpg/500px-RWS_Tarot_18_Moon.jpg" alt="" loading="lazy">
      </div>
      <div class="promo-badge">מבצע מיוחד</div>
      <h2 id="promo-title"><span class="promo-c-gold">שאלה אחת ממוקדת</span> <span class="promo-c-white">במחיר</span> <span class="promo-c-purple">70 ₪ בלבד</span></h2>
      <p>יש שאלה שמעסיקה אתכם? שלחו למשה <span class="promo-c-gold">שאלה אחת ממוקדת</span> בוואטסאפ וקבלו <span class="promo-c-purple">תשובה אישית ומכוונת</span> מקלפי הטארוט.</p>
      <a class="promo-wa-btn" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">לשליחת השאלה בוואטסאפ</a>
      <button type="button" class="promo-later">אולי אחר כך</button>
    </div>`;
  const prevFocus = document.activeElement;
  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
    if (prevFocus && prevFocus.focus) prevFocus.focus();
  };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  overlay.querySelector(".promo-close").addEventListener("click", close);
  overlay.querySelector(".promo-later").addEventListener("click", close);
  overlay.querySelector(".promo-wa-btn").addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  document.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
  overlay.querySelector(".promo-close").focus();
}

/* ---------- נגישות ואישור עוגיות ---------- */

const A11Y_KEY = "tarotA11ySettings";
const COOKIE_KEY = "tarotCookieChoice";
const A11Y_DEFAULTS = { fontScale: 1, contrast: false, links: false, motion: false };

function loadA11ySettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(A11Y_KEY) || "{}");
    return {
      fontScale: Math.min(1.5, Math.max(0.8, Number(saved.fontScale) || 1)),
      contrast: Boolean(saved.contrast),
      links: Boolean(saved.links),
      motion: Boolean(saved.motion),
    };
  } catch {
    return { ...A11Y_DEFAULTS };
  }
}

function initAccessibility() {
  const toggle = document.getElementById("a11y-toggle");
  const panel = document.getElementById("a11y-panel");
  if (!toggle || !panel) return;
  let settings = loadA11ySettings();

  const apply = () => {
    document.documentElement.style.fontSize = `${Math.round(16 * settings.fontScale)}px`;
    document.documentElement.classList.toggle("a11y-contrast", settings.contrast);
    document.documentElement.classList.toggle("a11y-links", settings.links);
    document.documentElement.classList.toggle("a11y-no-motion", settings.motion);
    document.getElementById("a11y-font-size").textContent =
      `${Math.round(settings.fontScale * 100)}%`;
    document.getElementById("a11y-contrast").setAttribute("aria-pressed", String(settings.contrast));
    document.getElementById("a11y-links").setAttribute("aria-pressed", String(settings.links));
    document.getElementById("a11y-motion").setAttribute("aria-pressed", String(settings.motion));
    try { localStorage.setItem(A11Y_KEY, JSON.stringify(settings)); } catch {}
  };

  const setOpen = (open) => {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "סגירת תפריט נגישות" : "פתיחת תפריט נגישות");
    if (open) document.getElementById("a11y-close").focus();
  };

  toggle.addEventListener("click", () => setOpen(panel.hidden));
  document.getElementById("a11y-close").addEventListener("click", () => {
    setOpen(false);
    toggle.focus();
  });
  document.addEventListener("click", (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !toggle.contains(e.target)) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  document.getElementById("a11y-font-up").addEventListener("click", () => {
    settings.fontScale = Math.min(1.5, Math.round((settings.fontScale + 0.1) * 10) / 10);
    apply();
  });
  document.getElementById("a11y-font-down").addEventListener("click", () => {
    settings.fontScale = Math.max(0.8, Math.round((settings.fontScale - 0.1) * 10) / 10);
    apply();
  });
  document.getElementById("a11y-contrast").addEventListener("click", () => {
    settings.contrast = !settings.contrast;
    apply();
  });
  document.getElementById("a11y-links").addEventListener("click", () => {
    settings.links = !settings.links;
    apply();
  });
  document.getElementById("a11y-motion").addEventListener("click", () => {
    settings.motion = !settings.motion;
    apply();
  });
  document.getElementById("a11y-reset").addEventListener("click", () => {
    settings = { ...A11Y_DEFAULTS };
    apply();
  });

  apply();
}

function initCookieBanner() {
  const banner = document.getElementById("cookie-banner");
  if (!banner) return;
  let choice = null;
  try { choice = localStorage.getItem(COOKIE_KEY); } catch {}
  if (choice === "accepted" || choice === "essential") return;
  banner.hidden = false;
  const save = (value) => {
    try { localStorage.setItem(COOKIE_KEY, value); } catch {}
    banner.hidden = true;
  };
  document.getElementById("cookie-accept").addEventListener("click", () => save("accepted"));
  document.getElementById("cookie-essential").addEventListener("click", () => save("essential"));
}

/* ---------- אתחול ---------- */

async function init() {
  initAccessibility();
  initCookieBanner();
  schedulePromoPopup();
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
  // רענון מספר ההתראות כל 30 שניות כשהעמוד פתוח וגלוי
  setInterval(() => {
    if (state.user && document.visibilityState === "visible") loadUnreadCounts();
  }, 30000);
  document.addEventListener("visibilitychange", () => {
    if (state.user && document.visibilityState === "visible") loadUnreadCounts();
  });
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
    if (!isRecovery && (location.hash === "#/" || location.hash === "" ||
        location.hash.startsWith("#/category/"))) route();
  })();
}

init();
