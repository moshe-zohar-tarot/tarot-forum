// פורום טארוט: אפליקציית צד לקוח (ונילה JS, בלי build step)
// Backend: Supabase (Auth + Postgres + Storage + RLS) במסלול החינמי.
import { SUPABASE_URL, SUPABASE_ANON_KEY, FORUM_NAME, FORUM_TAGLINE } from "../config.js";
import { TAROT_CARDS } from "./cards-data.js";
import { LEGAL_PAGES, LEGAL_LINKS, LEGAL_UPDATED, BUSINESS_DETAILS } from "./legal-content.js?v=50";
import { PODCAST_SERIES, PODCAST_EPISODES } from "./podcasts-data.js?v=50";

const BRAND_NAME = "משה זוהר | פורום הטארוט והמיסטיקה";
const BRAND_SLOGAN = "המקום שבו הסמלים מקבלים משמעות";

const configured =
  SUPABASE_URL && !SUPABASE_URL.includes("YOUR-PROJECT-REF") &&
  SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.includes("YOUR-ANON");

const sb = configured && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;


const TIKTOK_URL = "https://www.tiktok.com/@themysteriouskai_";
function tiktokIcon(size = 26) {
  const note = "M14.5 4v9.6a3.6 3.6 0 1 1-3.6-3.6c.4 0 .8.1 1.1.2M14.5 4c.4 2.6 2 4.2 4.7 4.7";
  return `<svg class="tiktok-icon" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="6" fill="#000"/><g fill="none" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="${note}" stroke="#25F4EE" transform="translate(-.8 .5)"/><path d="${note}" stroke="#FE2C55" transform="translate(.8 -.5)"/><path d="${note}" stroke="#fff"/></g></svg>`;
}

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

/* ---------- הגדרות אתר, מעקב צפיות ויומן פעולות ---------- */
/* הכול חינם. אם טבלאות upgrade4 עדיין לא קיימות, האתר ממשיך עם ברירות המחדל. */

const DEFAULT_SETTINGS = {
  site_name: BRAND_NAME,
  site_slogan: BRAND_SLOGAN,
  whatsapp_number: "972522395321",
  contact_email: "moshe42z@icloud.com",
  promo_enabled: "true",
  promo_price: "70",
  promo_title: "שאלה אחת ממוקדת",
  promo_text: "יש שאלה שמעסיקה אתכם? שלחו למשה שאלה אחת ממוקדת בוואטסאפ וקבלו תשובה אישית ומכוונת מקלפי הטארוט.",
  promo_whatsapp_message: "משה אני רוצה שאלה אחת ממוקדת בטארוט",
  promo_delay_seconds: "30",
  announcement_enabled: "false",
  announcement_text: "",
};
state.settings = { ...DEFAULT_SETTINGS };
state.settingsAvailable = null;
state.settingsLoaded = false;
state.adminTab = "overview";
state.adminData = null;

function parseSettingValue(value) {
  if (value && typeof value === "object") {
    if ("value" in value) return parseSettingValue(value.value);
    return JSON.stringify(value);
  }
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  const text = String(value ?? "");
  if (text.length > 1 && text.startsWith('"') && text.endsWith('"')) {
    try { return String(JSON.parse(text)); } catch { return text; }
  }
  return text;
}
const setting = (key) => state.settings?.[key] ?? DEFAULT_SETTINGS[key] ?? "";
const settingBool = (key) => ["true", "1", "yes", "כן"].includes(String(setting(key)).trim().toLowerCase());
const settingNum = (key, fallback) => {
  const n = Number(setting(key));
  return Number.isFinite(n) ? n : fallback;
};
const siteName = () => String(setting("site_name") || BRAND_NAME).trim() || BRAND_NAME;
const siteSlogan = () => String(setting("site_slogan") || BRAND_SLOGAN).trim() || BRAND_SLOGAN;

function normalizeWhatsapp(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = "972" + digits.slice(1);
  else if (digits.startsWith("5") && digits.length === 9) digits = "972" + digits;
  return digits.length >= 11 && digits.length <= 15 ? digits : DEFAULT_SETTINGS.whatsapp_number;
}
const whatsappNumber = () => normalizeWhatsapp(setting("whatsapp_number"));
const whatsappDisplay = () => {
  const n = whatsappNumber();
  return n.startsWith("972") ? "0" + n.slice(3) : n;
};
const waLink = (message) => "https://wa.me/" + whatsappNumber() +
  (message ? "?text=" + encodeURIComponent(message) : "");

function applySiteSettings() {
  const nameEl = document.getElementById("forum-name");
  const tagEl = document.getElementById("forum-tagline");
  if (nameEl) nameEl.textContent = siteName();
  if (tagEl) tagEl.textContent = siteSlogan();
  const float = document.querySelector(".whatsapp-float");
  if (float) float.href = waLink();
  const footerName = document.querySelector(".site-footer p strong");
  if (footerName) footerName.textContent = siteName();
  let banner = document.getElementById("announcement-banner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "announcement-banner";
    banner.className = "announcement-banner wrap";
    banner.hidden = true;
    const header = document.querySelector(".site-header");
    if (header) header.after(banner);
    else document.body.prepend(banner);
  }
  const text = String(setting("announcement_text") || "").trim();
  let dismissed = false;
  try { dismissed = sessionStorage.getItem("announcementDismissed") === text; } catch {}
  if (settingBool("announcement_enabled") && text && !dismissed) {
    banner.innerHTML = `<span>${esc(text)}</span>
      <button type="button" class="announcement-close" aria-label="סגירת ההודעה">×</button>`;
    banner.hidden = false;
    banner.querySelector(".announcement-close").addEventListener("click", () => {
      banner.hidden = true;
      try { sessionStorage.setItem("announcementDismissed", text); } catch {}
    });
  } else {
    banner.hidden = true;
    banner.innerHTML = "";
  }
}

async function loadSiteSettings(force = false) {
  if (!sb) { state.settingsAvailable = false; applySiteSettings(); return state.settings; }
  if (state.settingsLoaded && !force) return state.settings;
  try {
    const { data, error } = await sb.from("site_settings").select("key,value");
    if (error) {
      state.settingsAvailable = false;
    } else {
      state.settingsAvailable = true;
      (data || []).forEach((row) => {
        if (row.key in DEFAULT_SETTINGS) state.settings[row.key] = parseSettingValue(row.value);
      });
    }
  } catch {
    state.settingsAvailable = false;
  }
  state.settingsLoaded = true;
  applySiteSettings();
  return state.settings;
}

async function saveSiteSettings(entries) {
  if (!sb) throw new Error("אין חיבור למסד הנתונים");
  const rows = Object.entries(entries).map(([key, value]) => ({
    key,
    value: String(value ?? ""),
    updated_at: new Date().toISOString(),
    updated_by: state.user?.id || null,
  }));
  const { error } = await sb.from("site_settings").upsert(rows, { onConflict: "key" });
  if (error) throw error;
  rows.forEach((row) => { state.settings[row.key] = row.value; });
  state.settingsAvailable = true;
  state.settingsLoaded = true;
  applySiteSettings();
}

let lastPageViewKey = "";
let lastPageViewAt = 0;
function cleanTrackPath(raw) {
  const text = String(raw || "#/").split("?")[0].slice(0, 200);
  return text.startsWith("#") ? text : "#/" + text.replace(/^\/+/, "");
}
async function recordPageView(rawPath, referrerOverride) {
  if (!sb) return;
  try { if (localStorage.getItem("tarotCookieChoice") !== "accepted") return; } catch { return; }
  const path = cleanTrackPath(rawPath);
  const key = path + "|" + (referrerOverride || "");
  const now = Date.now();
  if (key === lastPageViewKey && now - lastPageViewAt < 1500) return;
  lastPageViewKey = key;
  lastPageViewAt = now;
  let referrer = referrerOverride ? cleanTrackPath(referrerOverride) : "";
  if (!referrer && document.referrer) {
    try {
      const u = new URL(document.referrer);
      referrer = (u.origin + u.pathname).slice(0, 300);
    } catch { referrer = ""; }
  }
  try {
    await sb.from("page_views").insert({
      path,
      referrer: referrer || null,
      user_agent: String(navigator.userAgent || "").slice(0, 300),
    });
  } catch { /* מעקב שקט, לא מפריע לגלישה אם הטבלה עדיין לא קיימת */ }
}

async function logActivity(action, entityType, entityId, details) {
  if (!sb || !state.user) return false;
  const base = { actor_id: state.user.id, action, entity_type: entityType || null };
  const detailText = (typeof details === "string" ? details
    : JSON.stringify(details || {})).slice(0, 1900);
  const entityText = entityId == null ? null : String(entityId).slice(0, 100);
  const attempts = [
    { ...base, entity_id: entityText, details: detailText },
    { ...base, entity_id: entityText, details: details || {} },
  ];
  for (const payload of attempts) {
    try {
      const { error } = await sb.from("activity_log").insert(payload);
      if (!error) return true;
    } catch { /* מנסים את הצורה הבאה */ }
  }
  return false;
}

function downloadFile(filename, content, type = "text/plain;charset=utf-8") {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvCell = (v) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
const toLocalInput = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

// הגנה מפני הטמעת הפורום בתוך אתר מתחזה
if (window.top !== window.self) {
  try { window.top.location = window.self.location.href; } catch { document.body.innerHTML = ""; }
}

// כתובת תמונה בטוחה בלבד: תמונות שהועלו לפורום או קלפי ויקימדיה
function safeImageUrl(url) {
  const text = String(url || "").trim();
  if (/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/forum-images\//.test(text)) return text;
  if (/^https:\/\/upload\.wikimedia\.org\//.test(text)) return text;
  return "";
}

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
  const avatarUrl = safeImageUrl(p?.avatar_url);
  if (avatarUrl) {
    return `<img class="avatar ${size}" src="${esc(avatarUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
  }
  const initial = esc((displayName(p) || "?").trim().charAt(0) || "?");
  return `<span class="avatar avatar-fallback ${size}" aria-hidden="true">${initial}</span>`;
}

function scrollToTopInstant() {
  // גלילה מיידית לראש העמוד בכל מעבר דף. בלי זה, גלילת ה smooth
  // של האתר משאירה את המשתמש באמצע או בתחתית העמוד החדש.
  window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  requestAnimationFrame(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  });
}

function go(hash) {
  if (location.hash === hash) { route(); return; }
  location.hash = hash;
}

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
  if (/password should be|weak password/i.test(m)) return "הסיסמה חלשה מדי, בחרו סיסמה ארוכה וחזקה יותר";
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
  const fullTitle = title || `${siteName()} | ${siteSlogan()}`;
  document.title = fullTitle;
  const desc = excerpt(description ||
    `${siteName()}. ${siteSlogan()}. קהילת טארוט בעברית ללמידה, פריסות, פירושים ודיונים.`, 300);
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
    <a href="#/podcasts">פודקאסים</a>
    <a href="#/numerology">מחשבון נומרולוגיה</a>
    <a href="#/horoscope">הורוסקופ אונליין</a>
    <a href="#/birth-chart">מפה אסטרולוגית אישית</a>
    <a href="#/tarot-sos">טארוט SOS</a>
    <a href="#/love-return">החזרת אהבה</a>
    <a href="#/energy-massage">עיסוי אנרגטי לנשים בלבד</a>
    <a class="nav-tiktok" href="https://www.tiktok.com/@themysteriouskai_" target="_blank" rel="noopener">${tiktokIcon(22)} טיקטוק של משה</a>
    <a href="#/contact">יצירת קשר</a>
    ${LEGAL_LINKS.map(([slug,label]) => `<a href="#/${slug}">${label}</a>`).join("")}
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

async function hasRealImageSignature(file) {
  try {
    const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const starts = (...sig) => sig.every((b, i) => bytes[i] === b);
    if (file.type === "image/jpeg") return starts(0xff, 0xd8, 0xff);
    if (file.type === "image/png") return starts(0x89, 0x50, 0x4e, 0x47);
    if (file.type === "image/gif") return starts(0x47, 0x49, 0x46, 0x38);
    if (file.type === "image/webp") {
      return starts(0x52, 0x49, 0x46, 0x46) &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    }
  } catch { return false; }
  return false;
}

async function uploadImage(file) {
  if (!validateImageFile(file)) return null;
  if (!(await hasRealImageSignature(file))) {
    toast("הקובץ לא נראה כמו תמונה אמיתית מהסוג שנבחר", true);
    return null;
  }
  const ext = { "image/jpeg": "jpg", "image/png": "png",
    "image/webp": "webp", "image/gif": "gif" }[file.type] || "jpg";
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
      <img src="${esc(safeImageUrl(existingUrl))}" alt="תמונה מצורפת" referrerpolicy="no-referrer">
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
  const safe = safeImageUrl(url);
  return safe
    ? `<figure class="attached-image"><img src="${esc(safe)}" alt="תמונת קלפי טארוט שצורפה" loading="lazy" referrerpolicy="no-referrer"></figure>`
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
    <a class="special-card" href="#/birth-chart"><strong>✦ מפה אסטרולוגית אישית</strong>
      <small>הפקת מפת לידה מלאה עם גלגל מזלות ופירוש בעברית</small></a>
    <a class="special-card" href="#/tarot-sos"><strong>✦ טארוט SOS</strong>
      <small>פריסות טארוט אונליין, 3 קלפים, כן ולא, מסר שבועי וקלף יומי</small></a>
    <a class="special-card" href="#/podcasts"><strong>✦ פודקאסים</strong>
      <small>פרקים קוליים קצרים על קלפי הטארוט עם משה זוהר, להאזנה בכל מקום</small></a>
    <a class="special-card" href="#/energy-massage"><strong>✦ עיסוי אנרגטי לנשים בלבד</strong>
      <small>טיפול במגע ואנרגיה לנשים, להרפיה, שלווה ואיזון פנימי. אין טיפול לגברים</small></a>
    <a class="special-card" href="#/learn"><strong>🌱 אזור לימוד למתחילים</strong>
      <small>מסלול למידה צעד אחר צעד</small></a>
  </section>`;
}


function homeShareHtml() {
  const shareUrl = SITE_URL;
  const shareTitle = "משה זוהר | פורום הטארוט והמיסטיקה";
  const invite = "הצטרפו לפורום הטארוט והמיסטיקה של משה זוהר: דיונים ושאלות בטארוט, לימוד 78 הקלפים עם תמונות מקוריות, מחשבון נומרולוגיה, הורוסקופ ומאמרים יומיים. ההצטרפות חינם.";
  const shareText = encodeURIComponent(`${invite} ${shareUrl}`);
  const shareFb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(invite)}`;
  const shareTg = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(invite)}`;
  return `
    <section class="article-share home-share" aria-label="שיתוף הפורום">
      <h2>אוהבים טארוט ומיסטיקה? שתפו את הפורום עם חברים</h2>
      <p>שלחו את הפורום לחברים שיכולים ליהנות מדיונים, קלף יומי, מחשבון נומרולוגיה ומאמרים.</p>
      <div class="share-buttons">
        <a class="share-btn share-wa" href="https://wa.me/?text=${shareText}" target="_blank" rel="noopener" aria-label="שיתוף הפורום בוואטסאפ">וואטסאפ</a>
        <a class="share-btn share-fb" href="${shareFb}" target="_blank" rel="noopener" aria-label="שיתוף הפורום בפייסבוק">פייסבוק</a>
        <a class="share-btn share-tg" href="${shareTg}" target="_blank" rel="noopener" aria-label="שיתוף הפורום בטלגרם">טלגרם</a>
        <button type="button" class="share-btn share-copy" data-copy-home-link>העתקת קישור</button>
        ${navigator.share ? `<button type="button" class="share-btn share-native" data-native-home-share>שיתוף מהטלפון</button>` : ""}
      </div>
      <p class="share-status" data-home-share-status role="status" aria-live="polite"></p>
    </section>`;
}

function bindHomeShare() {
  const status = app.querySelector("[data-home-share-status]");
  const copyBtn = app.querySelector("[data-copy-home-link]");
  if (copyBtn) copyBtn.addEventListener("click", async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(SITE_URL);
      } else {
        const ta = document.createElement("textarea");
        ta.value = SITE_URL;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        if (!ok) throw new Error("copy failed");
      }
      if (status) status.textContent = "הקישור הועתק, אפשר להדביק ולשתף";
      toast("הקישור הועתק");
    } catch {
      if (status) status.textContent = "לא הצלחנו להעתיק, העתיקו את הכתובת משורת הכתובת";
    }
  });
  const nativeBtn = app.querySelector("[data-native-home-share]");
  if (nativeBtn && navigator.share) nativeBtn.addEventListener("click", async () => {
    try {
      await navigator.share({
        title: "משה זוהר | פורום הטארוט והמיסטיקה",
        text: "הצטרפו לפורום הטארוט והמיסטיקה של משה זוהר: דיונים ושאלות בטארוט, לימוד 78 הקלפים עם תמונות מקוריות, מחשבון נומרולוגיה, הורוסקופ ומאמרים יומיים. ההצטרפות חינם.",
        url: SITE_URL,
      });
    } catch { /* ביטול של המשתמש */ }
  });
}

function homeFaqHtml() {
  return `
    <section class="home-faq" aria-label="שאלות נפוצות">
      <h2>שאלות נפוצות</h2>
      <p class="home-faq-intro">תשובות חמות וברורות על טארוט, נומרולוגיה, אסטרולוגיה והחזרת אהבה</p>
      <div class="home-faq-list">
        <details class="home-faq-item"><summary><span class="home-faq-cat">טארוט</span>האם קלפי הטארוט מנבאים עתיד מוחלט?</summary><p>הקלפים אינם קובעים גורל ואינם מבטיחים תוצאה. הם מציעים מראה רגשית וסמלית שעוזרת לראות את המצב מזווית חדשה, להבין מניעים ופחדים ולבחור צעד הבא בבהירות. הבחירה תמיד נשארת בידיים שלכם.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">טארוט</span>איך מנסחים שאלה טובה לפתיחה בטארוט?</summary><p>שאלה טובה היא פתוחה וממוקדת בכם, למשל מה חשוב לי להבין עכשיו בקשר הזה, או מה יעזור לי להתקדם בעבודה. כדאי להימנע משאלה שמנסה לשלוט באדם אחר. אפשר ללמוד את הקלפים ב<a href="#/cards">אנציקלופדיית הקלפים</a> ולשאול את הקהילה בפורום.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">טארוט</span>מה עושים כשקלף יוצא הפוך בפריסה?</summary><p>קלף הפוך אינו סימן רע בהכרח. הוא יכול לרמוז על אנרגיה חסומה, על תהליך פנימי או על צורך להסתכל על הנושא אחרת. קוראים אותו יחד עם שאר הקלפים ועם השאלה, בלי להיבהל ובלי לקפוץ למסקנות.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">נומרולוגיה</span>מהו מספר נתיב החיים בנומרולוגיה?</summary><p>מספר נתיב החיים מחושב מתאריך הלידה ומתאר כיוון מרכזי, כישורים טבעיים ושיעורים שחוזרים לאורך הדרך. ב<a href="#/numerology">מחשבון הנומרולוגיה</a> בפורום תוכלו לחשב אותו יחד עם מספרי גורל, נשמה ואישיות, ולקבל הסבר בעברית.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">נומרולוגיה</span>למה במחשבון הנומרולוגיה מבקשים גם את שם האמא?</summary><p>שם האמא מוסיף שכבה רגשית ושורשית למפה, ומספר על הבית שממנו צמחנו ועל דפוסים מוקדמים. החישוב נעשה במכשיר שלכם בלבד, והפרטים אינם נשלחים לשרת ואינם נשמרים.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">נומרולוגיה</span>מהי שנה אישית ואיך היא עוזרת לתכנן את השנה?</summary><p>השנה האישית מתארת את האנרגיה המרכזית של השנה הנוכחית עבורכם, למשל שנה של התחלות, של סבלנות או של סגירת מעגלים. היא אינה הבטחה למה שיקרה, אלא כלי לתזמון חכם יותר של החלטות, ואפשר לראות אותה ב<a href="#/numerology">מחשבון הנומרולוגיה</a>.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">אסטרולוגיה</span>מה ההבדל בין מזל השמש למזל העולה?</summary><p>מזל השמש נקבע לפי תאריך הלידה ומספר על הזהות הפנימית. המזל העולה נקבע לפי שעת הלידה ומקום הלידה ומספר על הרושם הראשון ועל הדרך שבה אתם פוגשים את העולם. את שניהם אפשר לראות ב<a href="#/birth-chart">מפה האסטרולוגית האישית</a>, וב<a href="#/horoscope">הורוסקופ אונליין</a> תמצאו תחזית יומית, שבועית, חודשית ושנתית.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">אסטרולוגיה</span>מה צריך כדי להפיק מפת לידה אסטרולוגית?</summary><p>צריך תאריך לידה, שעת לידה מדויקת ככל האפשר ומקום לידה. אם שעת הלידה אינה ידועה, המפה תחושב לשעת צהריים ויופיע אזהרה שהאופק והבתים עלולים להיות לא מדויקים. אפשר להפיק מפה חינם ב<a href="#/birth-chart">מפה האסטרולוגית האישית</a> בפורום.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">החזרת אהבה</span>מהי החזרת אהבה ומה היא אינה?</summary><p>החזרת אהבה היא שם למאמצים רוחניים, רגשיים ומעשיים לקרב מחדש בין שני אנשים שהקשר ביניהם התרחק, בדרך של ריפוי הלב, תפילה ופתיחת הדרך. היא אינה כפייה על אדם אחר ואינה שליטה ברצון שלו. אפשר לקרוא עוד בדף <a href="#/love-return">החזרת אהבה</a>.</p></details>
        <details class="home-faq-item"><summary><span class="home-faq-cat">החזרת אהבה</span>האם אפשר להבטיח שאהוב או אהובה יחזרו?</summary><p>לא. איש אינו יכול להבטיח תוצאה כזאת, ומי שמבטיח זאת אינו מדבר אמת. אפשר ללוות אתכם בהבנת הדינמיקה, בריפוי הלב ובבניית דרך נקייה של תפילה וסגולות מהקבלה המעשית, והתוצאה נשארת בידי שמיים ובידי הבחירה החופשית של שני הצדדים. להתייעצות אישית אפשר לכתוב למשה ב<a href="https://wa.me/972522395321" target="_blank" rel="noopener">וואטסאפ</a>.</p></details>
      </div>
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
        ${isHome ? `<a class="hero-logo" href="#/" aria-label="לוגו משה זוהר, דף הבית"><img src="assets/logo-horizontal.png?v=50" alt="לוגו משה זוהר, Tarot and Mysticism" width="1200" height="480" fetchpriority="high"></a><div class="hero-shuffle" aria-hidden="true">
            <img class="shuffle-card shuffle-card-1" src="https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/RWS_Tarot_01_Magician.jpg/500px-RWS_Tarot_01_Magician.jpg" alt="" aria-hidden="true" loading="lazy">
            <img class="shuffle-card shuffle-card-2" src="https://upload.wikimedia.org/wikipedia/commons/thumb/d/db/RWS_Tarot_17_Star.jpg/500px-RWS_Tarot_17_Star.jpg" alt="" aria-hidden="true" loading="lazy">
            <img class="shuffle-card shuffle-card-3" src="https://upload.wikimedia.org/wikipedia/commons/thumb/7/7f/RWS_Tarot_18_Moon.jpg/500px-RWS_Tarot_18_Moon.jpg" alt="" aria-hidden="true" loading="lazy">
            <img class="shuffle-card shuffle-card-4" src="https://upload.wikimedia.org/wikipedia/commons/thumb/1/17/RWS_Tarot_19_Sun.jpg/500px-RWS_Tarot_19_Sun.jpg" alt="" aria-hidden="true" loading="lazy">
            <img class="shuffle-card shuffle-card-5" src="https://upload.wikimedia.org/wikipedia/commons/thumb/f/ff/RWS_Tarot_21_World.jpg/500px-RWS_Tarot_21_World.jpg" alt="" aria-hidden="true" loading="lazy">
          </div>` : `<div class="hero-ornament" aria-hidden="true">✦ ☾ ✦</div>`}
        <h1>${esc(siteName())}</h1>
        <p class="hero-slogan">${esc(siteSlogan())}</p>
        <p>קהילת טארוט ומיסטיקה בעברית ללמידה, שאלות ופירושים משותפים.
           הצפייה חופשית לכולם, ופרסום פתוח לחברים רשומים.</p>
        <div class="hero-actions">
          <a class="btn" href="#/new">✍️ פתיחת דיון חדש</a>
          ${state.user ? `<a class="btn btn-ghost" href="#/profile">הפרופיל שלי</a>`
            : `<a class="btn btn-ghost" href="#/register">הרשמה חינם</a>
               <a class="btn btn-ghost" href="#/login">התחברות</a>`}
          <a class="btn btn-ghost" href="#/contact">יצירת קשר</a>
        </div>
        <a class="tiktok-cta" href="https://www.tiktok.com/@themysteriouskai_" target="_blank" rel="noopener" aria-label="עקבו אחרי משה זוהר בטיקטוק">
          ${tiktokIcon(40)}
          <span class="tiktok-cta-text"><strong>עקבו אחריי בטיקטוק</strong><small>קלף יומי, מסרים ופתיחות חיות</small></span>
        </a>
      </div>
      <img class="hero-card hero-card-end" src="assets/cards/star-moon.jpg" alt="" aria-hidden="true">
    </section>
    ${isHome ? aboutMosheHtml() + homeShareHtml() + dailyCardHtml() + specialLinksHtml() + `<section id="home-articles"></section>` + homeFaqHtml() : ""}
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

  if (isHome) bindHomeShare();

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
      ${safeImageUrl(a.cover_image) ? `<img src="${esc(safeImageUrl(a.cover_image))}" alt="תמונת כיסוי למאמר ${esc(a.title)}" loading="lazy">` : `<span class="article-card-moon" aria-hidden="true">☾</span>`}
    </a>
    <div class="article-card-body">
      <h3><a href="#/blog/${esc(a.slug)}">${esc(a.title)}</a></h3>
      <p>${esc(a.excerpt || excerpt(a.body, 150))}</p>
      <div class="meta"><span>משה זוהר</span><span>${fmtDate(a.created_at)}</span>
        ${a.is_published ? (a.publish_at && new Date(a.publish_at) > new Date() ? `<span class="tag-admin">מתוזמן</span>` : "") : `<span class="tag-admin">טיוטה</span>`}</div>
      <div class="actions">
        <a class="btn btn-small" href="#/blog/${esc(a.slug)}">לקריאת המאמר</a>
        ${isAdmin() ? `<a class="btn btn-ghost btn-small" href="#/blog/edit/${esc(a.slug)}">עריכה</a>
        <button type="button" class="btn btn-danger btn-small" data-delete-article="${esc(a.slug)}">מחיקה</button>` : ""}
      </div>
    </div>
  </article>`;
}

const isArticlePublic = (a) => !!a?.is_published &&
  (!a.publish_at || new Date(a.publish_at).getTime() <= Date.now());

async function fetchArticles(limit = 50) {
  if (!sb) return { data: [], error: null };
  const extended = "id,slug,title,excerpt,cover_image,is_published,views_count,created_at,updated_at,publish_at,meta_title,meta_description";
  const basic = "id,slug,title,excerpt,cover_image,is_published,views_count,created_at,updated_at";
  const run = (cols) => {
    let query = sb.from("articles").select(cols)
      .order("created_at", { ascending: false }).limit(limit);
    if (!isAdmin()) query = query.eq("is_published", true);
    return query;
  };
  let res = await run(extended);
  if (res.error) res = await run(basic);
  if (!res.error && !isAdmin()) {
    res = { ...res, data: (res.data || []).filter(isArticlePublic) };
  }
  return res;
}

async function loadHomeArticles() {
  const el = document.getElementById("home-articles");
  if (!el || !sb) return;
  const { data, error } = await fetchArticles(12);
  const publicData = (data || []).filter(isArticlePublic).slice(0, 3);
  if (error || !publicData.length) { el.innerHTML = ""; return; }
  el.innerHTML = `
    <h2 class="section-title">📖 מאמרים אחרונים מהבלוג</h2>
    <section class="blog-grid">${publicData.map(articleCard).join("")}</section>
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
      const slug = btn.dataset.deleteArticle;
      const { error } = await sb.from("articles").delete().eq("slug", slug);
      if (error) { toast(errText(error), true); return; }
      await logActivity("מחיקת מאמר", "article", slug, { slug });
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

function bindArticleShare(title, url) {
  const status = app.querySelector("[data-share-status]");
  const copyBtn = app.querySelector("[data-copy-article-link]");
  if (copyBtn) copyBtn.addEventListener("click", async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        if (!ok) throw new Error("copy failed");
      }
      if (status) status.textContent = "הקישור הועתק, אפשר להדביק ולשתף";
      toast("הקישור הועתק");
    } catch {
      if (status) status.textContent = "לא הצלחנו להעתיק, העתיקו את הכתובת משורת הכתובת";
    }
  });
  const nativeBtn = app.querySelector("[data-native-article-share]");
  if (nativeBtn && navigator.share) nativeBtn.addEventListener("click", async () => {
    try { await navigator.share({ title, text: title, url }); } catch { /* ביטול של המשתמש */ }
  });
}

async function viewArticle(slug) {
  app.innerHTML = `<div class="loading">טוען מאמר…</div>`;
  if (!sb) { app.innerHTML = `<div class="empty">הפורום ממתין לחיבור למסד הנתונים.</div>`; return; }
  let query = sb.from("articles").select("*").eq("slug", slug);
  if (!isAdmin()) query = query.eq("is_published", true);
  const { data: a, error } = await query.single();
  if (error || !a || (!isAdmin() && !isArticlePublic(a))) {
    app.innerHTML = `<div class="empty">המאמר לא נמצא. <a href="#/blog">לכל המאמרים</a></div>`;
    return;
  }
  sb.rpc("increment_article_views", { aid: Number(a.id) }).then(() => {}, () => {});
  const shareUrl = `${SITE_URL}blog/${a.slug}.html`;
  const shareTitle = `${a.title} | בלוג המאמרים של משה זוהר`;
  const shareText = encodeURIComponent(`${shareTitle} ${shareUrl}`);
  const shareFb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`;
  const shareTg = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`;
  setMeta({
    title: a.meta_title || `${a.title} | בלוג מאמרים | ${BRAND_NAME}`,
    description: a.meta_description || a.excerpt || excerpt(a.body, 200),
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
      ${safeImageUrl(a.cover_image) ? `<img class="article-cover" src="${esc(safeImageUrl(a.cover_image))}" alt="תמונת כיסוי למאמר ${esc(a.title)}" loading="lazy">
      <p class="hint card-credit">איור מקורי של פמלה קולמן סמית מחפיסת ריידר וייט, מקור ויקישיתוף</p>` : ""}
      <h1>${esc(a.title)}</h1>
      <div class="meta"><span>מאת משה זוהר</span><span>${fmtDate(a.created_at)}</span>
        ${a.is_published ? (a.publish_at && new Date(a.publish_at) > new Date() ? `<span class="tag-admin">מתוזמן לפרסום</span>` : "") : `<span class="tag-admin">טיוטה</span>`}</div>
      ${a.excerpt ? `<p class="article-lead">${esc(a.excerpt)}</p>` : ""}
      <div class="article-body">${renderArticleBody(a.body)}</div>
      <div class="article-cta">
        <p>רוצים הכוונה אישית? דברו איתי</p>
        <a class="article-cta-btn" href="${waLink()}" target="_blank" rel="noopener">ליצירת קשר עם משה בוואטסאפ</a>
      </div>
      <section class="article-share" aria-label="שיתוף המאמר">
        <h2>אהבתם את המאמר? שתפו אותו</h2>
        <p>שלחו את המאמר לחברים שיכולים ליהנות ממנו</p>
        <div class="share-buttons">
          <a class="share-btn share-wa" href="https://wa.me/?text=${shareText}" target="_blank" rel="noopener" aria-label="שיתוף המאמר בוואטסאפ">וואטסאפ</a>
          <a class="share-btn share-fb" href="${shareFb}" target="_blank" rel="noopener" aria-label="שיתוף המאמר בפייסבוק">פייסבוק</a>
          <a class="share-btn share-tg" href="${shareTg}" target="_blank" rel="noopener" aria-label="שיתוף המאמר בטלגרם">טלגרם</a>
          <button type="button" class="share-btn share-copy" data-copy-article-link="${esc(shareUrl)}">העתקת קישור</button>
          ${navigator.share ? `<button type="button" class="share-btn share-native" data-native-article-share>שיתוף מהטלפון</button>` : ""}
        </div>
        <p class="share-status" data-share-status role="status" aria-live="polite"></p>
      </section>
      <div class="actions">
        <a class="btn btn-ghost btn-small" href="#/contact">יצירת קשר עם משה זוהר</a>
        <a class="btn btn-ghost btn-small" href="#/new?title=${encodeURIComponent("דיון על המאמר: " + a.title)}">דיון על המאמר בפורום</a>
        ${isAdmin() ? `<a class="btn btn-ghost btn-small" href="#/blog/edit/${esc(a.slug)}">עריכת המאמר</a>
        <button type="button" class="btn btn-danger btn-small" data-delete-article="${esc(a.slug)}">מחיקת המאמר</button>` : ""}
      </div>
    </article>
    <h2 class="section-title">מאמרים נוספים</h2>
    <section id="more-articles" class="blog-grid"><div class="loading">טוען…</div></section>`;
  bindArticleDelete(app, () => go("#/blog"));
  bindArticleShare(shareTitle, shareUrl);
  const { data: moreData } = await fetchArticles(12);
  const more = (moreData || []).filter((x) => isArticlePublic(x) && x.slug !== slug).slice(0, 3);
  const moreEl = document.getElementById("more-articles");
  if (moreEl) moreEl.innerHTML = more.length ? more.map(articleCard).join("")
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
        <label>כותרת למנועי חיפוש
          <input type="text" name="meta_title" maxlength="200"
            value="${esc(existing?.meta_title || "")}" placeholder="אם ריק תשמש כותרת המאמר"></label>
        <label>תיאור למנועי חיפוש
          <textarea name="meta_description" rows="2" maxlength="320"
            placeholder="משפט או שניים שיופיעו בתוצאות החיפוש">${esc(existing?.meta_description || "")}</textarea></label>
        <label>מועד פרסום מתוזמן
          <input type="datetime-local" name="publish_at" value="${esc(toLocalInput(existing?.publish_at))}"></label>
        <p class="hint">אם נבחר מועד עתידי והמאמר מסומן כמפורסם, הוא יופיע לכולם רק מהמועד הזה. שדה ריק פירושו פרסום מיידי.</p>
        <label class="check-label">
          <input type="checkbox" name="is_published" ${existing?.is_published !== false ? "checked" : ""}>
          המאמר מפורסם וגלוי לכולם</label>
        <div class="form-actions">
          <button class="btn" type="submit">${existing ? "שמירת המאמר" : "פרסום המאמר"}</button>
          <button class="btn btn-ghost" type="button" id="article-preview-btn">תצוגה מקדימה</button>
          ${existing ? `<button class="btn btn-ghost" type="button" id="article-revisions-btn">היסטוריית גרסאות</button>` : ""}
          <a class="btn btn-ghost" href="#/blog">ביטול</a>
        </div>
      </form>
      <div id="article-preview" aria-live="polite"></div>
      <div id="article-revisions" aria-live="polite"></div>
    </section>`;

  const form = document.getElementById("article-form");
  const readPayload = () => {
    const fd = new FormData(form);
    const publishRaw = String(fd.get("publish_at") || "").trim();
    return {
      title: String(fd.get("title") || "").trim(),
      slug: String(fd.get("slug") || "").trim().toLowerCase(),
      excerpt: String(fd.get("excerpt") || "").trim() || null,
      cover_image: String(fd.get("cover_image") || "").trim() || null,
      body: String(fd.get("body") || "").trim(),
      meta_title: String(fd.get("meta_title") || "").trim() || null,
      meta_description: String(fd.get("meta_description") || "").trim() || null,
      publish_at: publishRaw ? new Date(publishRaw).toISOString() : null,
      is_published: fd.get("is_published") === "on",
      author_id: state.user.id,
    };
  };

  document.getElementById("article-preview-btn").addEventListener("click", () => {
    const p = readPayload();
    const preview = document.getElementById("article-preview");
    preview.innerHTML = `
      <h2 class="section-title">תצוגה מקדימה לפני שמירה</h2>
      <article class="thread-head article-full">
        ${safeImageUrl(p.cover_image) ? `<img class="article-cover" src="${esc(safeImageUrl(p.cover_image))}" alt="תמונת כיסוי למאמר ${esc(p.title)}">` : ""}
        <h1>${esc(p.title || "ללא כותרת")}</h1>
        <div class="meta"><span>מאת משה זוהר</span>
          <span>${p.is_published ? (p.publish_at && new Date(p.publish_at) > new Date() ? "מתוזמן לפרסום" : "מפורסם") : "טיוטה"}</span></div>
        ${p.excerpt ? `<p class="article-lead">${esc(p.excerpt)}</p>` : ""}
        <div class="article-body">${renderArticleBody(p.body)}</div>
        <p class="hint">כותרת חיפוש: ${esc(p.meta_title || p.title || "ללא")}<br>
        תיאור חיפוש: ${esc(p.meta_description || p.excerpt || "ללא")}</p>
      </article>`;
    preview.scrollIntoView({ behavior: "smooth", block: "start" });
    toast("התצוגה המקדימה מוכנה");
  });

  const revisionsBtn = document.getElementById("article-revisions-btn");
  if (revisionsBtn && existing) {
    revisionsBtn.addEventListener("click", async () => {
      const box = document.getElementById("article-revisions");
      box.innerHTML = `<div class="loading">טוען גרסאות קודמות…</div>`;
      box.innerHTML = await articleRevisionsHtml(existing);
      bindRevisionRestore(box, () => viewArticleForm(existing.slug));
    });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = readPayload();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(payload.slug) || payload.slug === "new" || payload.slug === "edit") {
      toast("כתובת המאמר חייבת להיות באותיות אנגליות קטנות, מספרים ומקפים", true);
      return;
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    let revisionNote = "";
    if (existing) {
      const saved = await saveArticleRevision(existing);
      if (!saved) revisionNote = " הגרסה הקודמת לא נשמרה בהיסטוריה, ייתכן שיש להריץ את upgrade4.sql.";
    }
    const runSave = (data) => existing
      ? sb.from("articles").update(data).eq("id", existing.id).select("id").single()
      : sb.from("articles").insert(data).select("id").single();
    let { data: savedArticle, error } = await runSave(payload);
    let strippedNote = "";
    if (error && /publish_at|meta_title|meta_description|column|schema cache/i.test(error.message || "")) {
      const { publish_at, meta_title, meta_description, ...basic } = payload;
      const retry = await runSave(basic);
      if (!retry.error) {
        error = null;
        savedArticle = retry.data;
        strippedNote = " התזמון ושדות החיפוש יישמרו אחרי הרצת upgrade4.sql.";
      } else {
        error = retry.error;
      }
    }
    btn.disabled = false;
    if (error) {
      toast(error.code === "23505" ? "כבר קיים מאמר עם כתובת כזו, בחרו כתובת אחרת" : errText(error), true);
      return;
    }
    await logActivity(existing ? "עריכת מאמר" : "יצירת מאמר", "article",
      savedArticle?.id || existing?.id || payload.slug,
      { slug: payload.slug, title: payload.title });
    toast((existing ? "המאמר עודכן" : "המאמר פורסם בבלוג") + strippedNote + revisionNote,
      Boolean(strippedNote || revisionNote));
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

    const calcUrl = `${SITE_URL}#/numerology`;
    const shareLines = [
      "המפה הנומרולוגית שלי מפורום הטארוט של משה זוהר",
      `שביל חיים: ${lifePath} ${NUM_MEANINGS[lifePath].name}`,
      `מספר גורל וביטוי: ${destiny.reduced} ${NUM_MEANINGS[destiny.reduced].name}`,
    ];
    if (soul.reduced) shareLines.push(`מספר נשמה: ${soul.reduced} ${NUM_MEANINGS[soul.reduced].name}`);
    if (personality.reduced) shareLines.push(`מספר אישיות: ${personality.reduced} ${NUM_MEANINGS[personality.reduced].name}`);
    shareLines.push(`שנה אישית: ${personalYear} ${NUM_MEANINGS[personalYear].name}`);
    shareLines.push("חשבו גם אתם את המפה שלכם במחשבון הנומרולוגיה:");
    shareLines.push(calcUrl);
    const sharePlain = shareLines.join("\n");
    const shareEncoded = encodeURIComponent(sharePlain);
    const shareFb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(calcUrl)}&quote=${shareEncoded}`;
    const shareTg = `https://t.me/share/url?url=${encodeURIComponent(calcUrl)}&text=${encodeURIComponent(shareLines.slice(0, -1).join("\n"))}`;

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
          <a class="btn num-wa" href="${waLink()}?text=${waText}" target="_blank" rel="noopener">למפה אישית מעמיקה עם משה בוואטסאפ</a>
          <button class="btn btn-ghost" type="button" id="num-reset">חישוב מחדש</button>
        </section>
        <section class="article-share num-share" aria-label="שיתוף תוצאות המפה">
          <h2>אהבתם את המפה? שתפו את התוצאות</h2>
          <p>שלחו לחברים את המספרים העיקריים שיצאו לכם, בלי תאריך לידה ובלי שם האם</p>
          <div class="share-buttons">
            <a class="share-btn share-wa" href="https://wa.me/?text=${shareEncoded}" target="_blank" rel="noopener" aria-label="שיתוף תוצאות המפה בוואטסאפ">וואטסאפ</a>
            <a class="share-btn share-fb" href="${shareFb}" target="_blank" rel="noopener" aria-label="שיתוף תוצאות המפה בפייסבוק">פייסבוק</a>
            <a class="share-btn share-tg" href="${shareTg}" target="_blank" rel="noopener" aria-label="שיתוף תוצאות המפה בטלגרם">טלגרם</a>
            <button type="button" class="share-btn share-copy" data-copy-num-results>העתקת תוצאות</button>
            ${navigator.share ? `<button type="button" class="share-btn share-native" data-native-num-share>שיתוף מהטלפון</button>` : ""}
          </div>
          <p class="share-status" data-num-share-status role="status" aria-live="polite"></p>
        </section>
      </section>`;

    const numShareStatus = resultEl.querySelector("[data-num-share-status]");
    const copyNumBtn = resultEl.querySelector("[data-copy-num-results]");
    if (copyNumBtn) copyNumBtn.addEventListener("click", async () => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(sharePlain);
        } else {
          const ta = document.createElement("textarea");
          ta.value = sharePlain;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          ta.remove();
          if (!ok) throw new Error("copy failed");
        }
        if (numShareStatus) numShareStatus.textContent = "התוצאות הועתקו, אפשר להדביק ולשתף";
        toast("התוצאות הועתקו");
      } catch {
        if (numShareStatus) numShareStatus.textContent = "לא הצלחנו להעתיק, נסו שיתוף בוואטסאפ או מהטלפון";
      }
    });
    const nativeNumBtn = resultEl.querySelector("[data-native-num-share]");
    if (nativeNumBtn && navigator.share) nativeNumBtn.addEventListener("click", async () => {
      try { await navigator.share({ title: "המפה הנומרולוגית שלי", text: sharePlain, url: calcUrl }); } catch { /* ביטול של המשתמש */ }
    });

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
    const horoShareUrl = `${SITE_URL}horoscope.html`;
    const horoShareTitle = `הורוסקופ ${period.short} למזל ${selected.name} | הורוסקופ אונליין של משה זוהר`;
    const horoSharePlain = [
      `${period.label} למזל ${selected.name}`,
      "",
      t.general,
      "",
      `אהבה וזוגיות: ${t.love}`,
      "",
      `עבודה וכסף: ${t.work}`,
      "",
      `בריאות ואנרגיה: ${t.health}`,
      "",
      `טיפ מעשי: ${t.tip}`,
      "",
      `מספר מזל: ${t.luckyNumber} · צבע מזל: ${t.luckyColor}`,
    ].join("\n");
    const horoShareFull = `${horoSharePlain}\n\nלקריאת ההורוסקופ בפורום הטארוט והמיסטיקה של משה זוהר:\n${horoShareUrl}`;
    const horoShareText = encodeURIComponent(horoShareFull);
    const horoShareFb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(horoShareUrl)}&quote=${encodeURIComponent(horoSharePlain)}`;
    const horoShareTg = `https://t.me/share/url?url=${encodeURIComponent(horoShareUrl)}&text=${encodeURIComponent(horoSharePlain)}`;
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
        <a class="btn num-wa" href="${waLink()}?text=${waText}" target="_blank" rel="noopener">למפה אישית מעמיקה עם משה בוואטסאפ</a>
      </section>
      <section class="article-share horo-share" aria-label="שיתוף התחזית">
        <h2>אהבתם את התחזית? שתפו אותה</h2>
        <p>שלחו לחברים את התחזית המלאה שיצאה לכם, ההורוסקופ ה${esc(period.short)} למזל ${esc(selected.name)}.</p>
        <div class="share-buttons">
          <a class="share-btn share-wa" href="https://wa.me/?text=${horoShareText}" target="_blank" rel="noopener" aria-label="שיתוף התחזית בוואטסאפ">וואטסאפ</a>
          <a class="share-btn share-fb" href="${horoShareFb}" target="_blank" rel="noopener" aria-label="שיתוף התחזית בפייסבוק">פייסבוק</a>
          <a class="share-btn share-tg" href="${horoShareTg}" target="_blank" rel="noopener" aria-label="שיתוף התחזית בטלגרם">טלגרם</a>
          <button type="button" class="share-btn share-copy" data-copy-horo-link>העתקת התחזית</button>
          ${navigator.share ? `<button type="button" class="share-btn share-native" data-native-horo-share>שיתוף מהטלפון</button>` : ""}
        </div>
        <p class="share-status" data-horo-share-status role="status" aria-live="polite"></p>
      </section>`;
    const horoShareStatus = resultEl.querySelector("[data-horo-share-status]");
    const copyHoroBtn = resultEl.querySelector("[data-copy-horo-link]");
    if (copyHoroBtn) copyHoroBtn.addEventListener("click", async () => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(horoShareFull);
        } else {
          const ta = document.createElement("textarea");
          ta.value = horoShareFull;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          ta.remove();
          if (!ok) throw new Error("copy failed");
        }
        if (horoShareStatus) horoShareStatus.textContent = "התחזית הועתקה, אפשר להדביק ולשתף";
        toast("התחזית הועתקה");
      } catch {
        if (horoShareStatus) horoShareStatus.textContent = "לא הצלחנו להעתיק את התחזית, נסו שוב";
      }
    });
    const nativeHoroBtn = resultEl.querySelector("[data-native-horo-share]");
    if (nativeHoroBtn && navigator.share) nativeHoroBtn.addEventListener("click", async () => {
      try { await navigator.share({ title: horoShareTitle, text: horoSharePlain, url: horoShareUrl }); } catch { /* ביטול של המשתמש */ }
    });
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

/* ---------- החזרת אהבה ---------- */

function viewLoveReturn() {
  setMeta({
    title: "החזרת אהבה | מאגיה לבנה, מאגיה שחורה וסגולות מהקבלה המעשית לקירוב לבבות | משה זוהר",
    description: "החזרת אהבה בדרך האור: מה זה החזרת אהבה, איך זה עובד, מהי מאגיה שחורה ומהי מאגיה לבנה, וסגולות מהקבלה המעשית לקירוב לבבות, בלי כפייה ובלי הבטחות, עם כבוד לרצון חופשי.",
    hash: "#/love-return",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: "החזרת אהבה",
        description: "החזרת אהבה בדרך האור: מה זה החזרת אהבה, איך זה עובד, מהי מאגיה שחורה ומהי מאגיה לבנה, וסגולות מהקבלה המעשית לקירוב לבבות, בלי כפייה ובלי הבטחות, עם כבוד לרצון חופשי.",
        image: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/db/RWS_Tarot_06_Lovers.jpg/500px-RWS_Tarot_06_Lovers.jpg",
        inLanguage: "he",
        author: { "@type": "Person", name: "משה זוהר" },
        publisher: { "@type": "Person", name: "משה זוהר" },
        mainEntityOfPage: "https://moshe-zohar-tarot.github.io/tarot-forum/love-return.html",
      },
      {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": "מה זה החזרת אהבה?", "acceptedAnswer": {"@type": "Answer", "text": "החזרת אהבה היא שם כולל למאמצים רוחניים, רגשיים ומעשיים לקרב מחדש בין שני אנשים שהקשר ביניהם התרחק או נקטע, בדרך של ריפוי הלב, תפילה ופתיחת הדרך, תמיד מתוך כבוד לרצון החופשי של שני הצדדים."}}, {"@type": "Question", "name": "מה ההבדל בין מאגיה שחורה למאגיה לבנה?", "acceptedAnswer": {"@type": "Answer", "text": "מאגיה שחורה מנסה להשפיע על אדם אחר בכוח ובלי הסכמתו, והיא מסוכנת ופוגעת בכולם. מאגיה לבנה מכוונת לריפוי, לברכה ולפתיחת דרכים, בלי לכפות תוצאה ובלי לפגוע בחופש הבחירה של אף אדם."}}, {"@type": "Question", "name": "האם אפשר להבטיח שאהוב או אהובה יחזרו?", "acceptedAnswer": {"@type": "Answer", "text": "לא. איש אינו יכול להבטיח תוצאה כזאת, ומי שמבטיח זאת אינו מדבר אמת. אפשר ללוות, להבין את הדינמיקה בין הלבבות ולבנות דרך נקייה של ריפוי ותפילה, והתוצאה נשארת בידי שמיים ובידי הבחירה החופשית של שני הצדדים."}}, {"@type": "Question", "name": "מהן סגולות מהקבלה המעשית לקירוב לבבות?", "acceptedAnswer": {"@type": "Answer", "text": "בין הסגולות בדרך האור נמנים תפילה ותהילים, צדקה, הדלקת נר בכוונה, שמירת שבת ומצוות כמקור אור, תיקון המידות, סליחה ושחרור, והזכרת שם האדם בתפילה לברכה ולשלום, בלי נוסחאות כפייה ובלי הבטחות."}}]},
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "פורום הטארוט והמיסטיקה", item: "https://moshe-zohar-tarot.github.io/tarot-forum/" },
          { "@type": "ListItem", position: 2, name: "החזרת אהבה", item: "https://moshe-zohar-tarot.github.io/tarot-forum/love-return.html" },
        ],
      },
    ],
  });
  app.innerHTML = `
    <article class="love-page">
      <figure class="love-hero">
        <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/d/db/RWS_Tarot_06_Lovers.jpg/500px-RWS_Tarot_06_Lovers.jpg" alt="קלף האוהבים המקורי מחפיסת ריידר וייט, גבר ואישה תחת מלאך מברך ושמש גדולה בשמיים" loading="eager">
        <figcaption>תמונה: קלף האוהבים המקורי מחפיסת ריידר וייט, ויקימדיה קומונס</figcaption>
      </figure>
      <h1 class="love-title">החזרת אהבה</h1>
      <div class="love-body">
      <p>יש רגעים שבהם הלב מסרב להאמין שהסיפור נגמר. הטלפון שקט, הדלת סגורה, ובכל זאת משהו עמוק בפנים ממשיך ללחוש את אותו שם בלילה, כשכל העולם ישן. דווקא שם, במקום שבו הגעגוע פוגש את המסתורין, נולד המושג העתיק והטעון החזרת אהבה. במשך דורות פנו אנשים חכמים וגם אנשים שבורים אל תפילה, אל קבלה, אל סמלים ואל כוחות נסתרים, מתוך תקווה לפתוח שוב שער שנראה נעול.</p>
      <p>אבל לפני שצוללים אל העומק, חשוב לומר את האמת בקול ברור וצלול. החזרת אהבה אמיתית אינה טריק, אינה קסם של רגע ואינה דרך לעקוף את בחירתו של אדם אחר. היא מסע רגשי ורוחני שבו בודקים מה באמת קרה, מה עדיין חי בין שני הלבבות, מה חוסם את הדרך, והאם יש בכלל דרך נקייה ובטוחה לפתוח אותה מחדש. לפעמים התשובה מרגשת ומלאת אור. לפעמים היא כואבת ומלמדת לשחרר. בשני המקרים הלב יוצא חזק וצלול יותר.</p>
      <h2>מה זה החזרת אהבה בעצם</h2>
      <p>החזרת אהבה היא שם כולל למאמצים רוחניים, רגשיים ומעשיים שנועדו לקרב מחדש בין שני אנשים שהקשר ביניהם התרחק, התקרר או נקטע. יש מי שמחפש לחדש קשר עם אהוב או אהובה מן העבר, יש מי שמבקש להציל זוגיות שעומדת על סף פרידה, ויש מי שמרגיש שיש ביניהם חוט נסתר שעדיין לא נקרע, גם אם המילים האחרונות היו קשות. מתחת לכל הסיפורים האלה מסתתרת אותה שאלה אנושית עמוקה: האם האהבה הזאת סיימה את תפקידה, או שעדיין יש לה פרק נוסף שמחכה להיכתב.</p>
      <p>בתפיסה המיסטית, קשר בין שני אנשים אינו רק הודעות, מפגשים וזיכרונות. הוא גם שדה של רגשות, כוונות, פחדים ותקוות, מעין נהר אנרגטי שזורם בין שני לבבות. כשיש כעס, עלבון, קנאה או שתיקה ארוכה, הנהר הזה מתמלא בסלעים והזרימה נעצרת. עבודת החזרת אהבה בדרך האור מנסה לפנות את הסלעים האלה בעדינות, לרפא את המקומות הפצועים, להחזיר כבוד וכנות, ולבדוק אם המים יכולים לזרום שוב מעצמם. היא מנקה את הדרך כדי שהטבע האמיתי של הקשר יתגלה.</p>
      <h2>איך זה עובד כשעושים את זה בדרך הנכונה</h2>
      <p>הכול מתחיל בהתבוננות אמיצה. לפני כל תפילה ולפני כל סגולה, צריך להבין את שורש הריחוק. האם הייתה בגידה, האם הייתה שחיקה, האם פחד מקרבה דחף אחד הצדדים לברוח, או שמא מדובר במעגל ישן שחוזר על עצמו שוב ושוב. קלפי הטארוט, הנומרולוגיה והשיחה הכנה יכולים להאיר את המקומות האפלים האלה ולחשוף מה הלב באמת מבקש. לא פעם מתברר שהגעגוע אינו רק לאדם עצמו, אלא לתחושת הביטחון, לחום או לחלום שהאדם הזה ייצג. ההבנה הזאת לבדה משנה את כל התמונה ומחזירה את הכוח לידיים שלכם.</p>
      <p>אחרי ההבנה מגיעה העבודה הפנימית. סליחה על מה שהיה, שחרור של טינה ישנה, תיקון של התנהגות שפגעה, ובעיקר חזרה אל הערך העצמי. אדם שמרגיש שלם ובטוח מקרין אור אחר לגמרי מאדם שרודף, מתחנן או מנסה לשלוט. דווקא השקט הפנימי הזה, יחד עם תפילה נקייה וכוונה טהורה, יכול לפתוח דלתות ששום לחץ לא יצליח לפתוח. ואם בצד השני עדיין יש רגש ורצון חופשי להתקרב, החיבור יכול להתחדש ממקום בוגר, רגוע ובריא יותר. ואם לא, העבודה הזאת מכינה את הלב לאהבה הבאה, שתגיע בלי צללים מן העבר.</p>
      <h2>מהי מאגיה שחורה ולמה היא מסוכנת</h2>
      <p>מאגיה שחורה היא השם שניתן לאורך הדורות לניסיונות להשפיע על אדם אחר בכוח, בלי הסכמתו ובלי כבוד לרצונו החופשי. בעולם האהבה היא לובשת פנים מפתות ומסוכנות: הבטחות לכפות על מישהו לחזור, לגרום לו לחשוב רק עליכם, לעזוב קשר אחר או לאבד את שיקול דעתו. מאחורי ההבטחות הנוצצות האלה מסתתרת תפיסה אפלה שרואה באדם חפץ שאפשר להזיז ממקום למקום, ולא נשמה חופשית עם בחירה, רגשות וגבולות. כאן, בדף הזה, לא תמצאו הוראות כאלה, כי הדרך הזאת אינה דרכנו.</p>
      <p>הסכנה בדרך החושך כפולה. ראשית, היא פוגעת באדם המבקש עצמו, כי מי שמנסה לשלוט באהבה נכנס למעגל של פחד, תלות ואובססיה, ומאבד את השקט ואת הכבוד העצמי שלו. שנית, גם אם נדמה לרגע שמשהו זז, קשר שנבנה על כפייה אינו אהבה אלא כלוב, והוא מתפרק בכאב גדול עוד יותר. המסורת היהודית והקבלה מזהירות שוב ושוב מפני כוחות של חושך ומפני שימוש לרעה בשמות ובסודות. מי שמבטיח לכם תוצאה מובטחת, מי שמבקש סכומים גדולים תוך הפחדה, ומי שמדבר על שליטה באדם אחר, כדאי להתרחק ממנו מיד. אהבה אמיתית אינה נולדת מפחד.</p>
      <h2>מהי מאגיה לבנה ומה ההבדל בין אור לחושך</h2>
      <p>מאגיה לבנה, כפי שהיא מובנת במסורות רבות, היא עבודה רוחנית שמכוונת לריפוי, להגנה, לברכה ולפתיחת דרכים, תמיד מתוך כבוד לחופש הבחירה של כל אדם. היא אינה מנסה לכפות תוצאה אחת מסוימת, אלא מבקשת שהטוב והנכון ביותר יתגלה. במקום לשאול איך לגרום לו או לה לחזור בכל מחיר, היא שואלת מה צריך להתרפא בי, מה עלי לשחרר, ואיך אוכל לפתוח את לבי לאהבה בריאה, עם האדם הזה אם זה נכון, או עם אדם אחר אם זהו רצון שמיים. זו תפילה של אמון, לא של שליטה.</p>
      <p>ההבדל בין דרך האור לדרך החושך פשוט ועמוק כמו ההבדל בין נר שמאיר חדר לבין יד שסוגרת עליו. דרך האור מגדילה חופש, כבוד, רוגע ואמת. דרך החושך מגדילה פחד, סודיות, תלות ולחץ. דרך האור אומרת: אם יש אהבה אמיתית, היא תמצא את דרכה כשהדרך תהיה נקייה. דרך החושך אומרת: נעשה הכול כדי שהתוצאה תהיה בדיוק כפי שאני רוצה, ויהי מה. מי שבוחר באור אינו מוותר על החלום, הוא פשוט מסרב לשלם עליו במחיר הנשמה שלו. ודווקא היא פותחת שערים ששום כוח אחר אינו יכול לפתוח.</p>
      <h2>רצון חופשי הוא הגבול שאסור לחצות</h2>
      <p>בלב כל הדברים עומד עיקרון אחד שאין עליו פשרה: לכל אדם יש רצון חופשי. אי אפשר ואסור לנסות לבטל אותו, לעקוף אותו או לשבור אותו. גם האהבה הגדולה ביותר בעולם אינה מצדיקה כפייה, מעקב, איומים או מניפולציה רגשית. אם אדם אמר לא, אם הוא ביקש מרחק, אם הוא נמצא בקשר אחר, הכבוד אליו הוא חלק בלתי נפרד מהאהבה עצמה. לפעמים הדבר הרוחני ביותר שאפשר לעשות הוא לברך את האדם מרחוק, לשחרר אותו באהבה, ולסמוך שמה ששייך לכם באמת יגיע אליכם בלי מלחמה ובלי כאב מיותר.</p>
      <p>ולכן גם כאן לא תמצאו הבטחות תוצאה. איש אינו יכול להבטיח שמישהו יחזור, יתקשר או יתאהב מחדש, ומי שמבטיח זאת אינו מדבר אמת. מה שכן אפשר לעשות הוא ללוות אתכם בכנות, לבדוק יחד מה הקלפים והמספרים מספרים, להבין את הדינמיקה בין הלבבות, ולבנות דרך נקייה של ריפוי, תפילה וצעדים מעשיים נכונים. התוצאה תמיד נשארת בידי שמיים ובידי הבחירה החופשית של שני הצדדים. האמונה הזאת אינה חולשה, היא הכוח הגדול ביותר של מי שמחפש אהבה אמיתית ולא רק ניצחון רגעי.</p>
      <h2>כשהלב מבקש תשובה</h2>
      <p>אם אתם קוראים את המילים האלה עכשיו, כנראה שהלב שלכם עדיין לא ויתר. אולי אתם מתעוררים באמצע הלילה עם שמו או שמה על השפתיים, אולי אתם בודקים שוב ושוב אם הגיעה הודעה, ואולי אתם פשוט מרגישים שיש כאן סיפור שלא נסגר עד הסוף. התחושה הזאת ראויה לכבוד ולהקשבה, לא לזלזול ולא לפתרונות קסם מפוקפקים. קחו נשימה עמוקה. האהבה שלכם אינה טעות, והכאב שלכם אינו חולשה. הם סימן ללב חי, אמיץ ומלא אור, שמבקש להבין, להתרפא ולמצוא את דרכו הנכונה, בין אם חזרה אל אותו אדם ובין אם קדימה אל פרק חדש ומבורך.</p>
      </div>
      <h2 class="love-title love-title-second">סגולות מהקבלה המעשית לקירוב לבבות</h2>
      <div class="love-body">
      <p>הקבלה המעשית היא הענף העתיק והמסתורי של חכמת הקבלה שעוסק ביישום מעשי של תפילה, שמות קדושים, כוונה ומעשים טובים כדי למשוך שפע, רפואה וברכה אל החיים. לאורך הדורות נשמרו בה סגולות לקירוב לבבות, והן מעולם לא היו נוסחאות של כפייה, אלא דרכים של אור: לפתוח את הלב, לנקות את הדרך, ולהזמין את השכינה לשרות במקום שבו יש אהבה, כבוד ושלום. הסגולות שלפניכם מובאות ברוח הזאת בלבד, בלי הבטחות ובלי קיצורי דרך אפלים, מתוך אמונה שמעשה טוב אחד שווה יותר מאלף מילים של לחץ.</p>
      <h3>תפילה ותהילים מתוך הלב</h3>
      <p>אין כוח גדול מתפילה שנאמרת בדמעות ובכוונה נקייה. קריאת תהילים, במיוחד פרקי אהבה, שלום וביטחון, מרגיעה את הנפש ומחברת את הלב אל מקור האור. כשמתפללים על קירוב לבבות, לא מבקשים לשלוט באדם אחר, אלא מבקשים ריפוי, בהירות ושלום לשני הצדדים, ושהטוב ביותר יתגלה בדרכו. תפילה כזאת משנה קודם כול את המתפלל עצמו, ומשם מתחיל כל שינוי אמיתי.</p>
      <h3>צדקה שפותחת שערים</h3>
      <p>במסורת נאמר שהצדקה מצילה ומקרבת את הגאולה, ויש מי שנוהג לתת צדקה בכוונה של קירוב לבבות ושלום בית. נתינה שקטה, בלי פרסום ובלי תנאים, מזככת את הלב ומזכירה שהאהבה האמיתית מתחילה בנתינה ולא בדרישה. מי שנותן לאחרים מרחיב את הכלי שלו לקבל אהבה בחזרה, בדרך נקייה ומבורכת.</p>
      <h3>הדלקת נר וכוונת האור</h3>
      <p>הנר הוא סמל עתיק של נשמה ושל אור שדוחה חושך בלי מלחמה. הדלקת נר בערב שבת או לעילוי נשמת צדיק, מתוך כוונה שקטה לשלום ולאהבה, יוצרת רגע של קדושה שבו הלב מתרכך והמחשבות מתבהרות. האור הקטן של הנר מזכיר שגם חושך גדול נסוג מפני נקודת אור אחת אמיתית, ושאהבה מתחילה תמיד מבפנים.</p>
      <h3>שבת ומצוות כמקור אור</h3>
      <p>שמירת שבת ומצוות מתוארות בקבלה כמקור של אור עליון שיורד אל האדם ואל ביתו. שולחן שבת רגוע, ברכות בכוונה, כבוד הדדי ומילים טובות בונים אווירה שבה לבבות מתקרבים מעצמם. מי שמכניס אור אל חייו מגלה שגם מערכות היחסים שלו משתנות, כי קשה להישאר בכעס במקום שבו שורה קדושה ושמחה פשוטה.</p>
      <h3>תיקון המידות וסליחה ושחרור</h3>
      <p>בקבלה מדברים על תיקון המידות כעל עבודת החיים של האדם: לרכך את הכעס, לרפא את הקנאה, וללמוד ענווה והקשבה. סליחה אמיתית, גם בלי שהצד השני ביקש אותה, משחררת את הלב מכבלי העבר ומפנה מקום לאהבה חדשה או מחודשת. מי שמשחרר טינה אינו מפסיד, הוא מרוויח את החופש שלו בחזרה, וזהו תנאי ראשון לכל קירוב אמיתי.</p>
      <h3>כוונה ושם האדם בתפילה</h3>
      <p>יש הנוהגים להזכיר בתפילה את שם האדם ושם אמו, כמקובל בתפילות לרפואה ולישועה, ולבקש עליו טוב, שלום ובהירות. הכוונה כאן היא ברכה ולא שליטה: מבקשים שהלבבות יתקרבו אם זהו רצון שמיים וטוב לשני הצדדים, ושהדרך תיפתח בלי כאב ובלי כפייה. תפילה כזאת, הנאמרת באהבה ובאמון, היא לב לבה של הקבלה המעשית בדרך האור.</p>
      <p>כל הסגולות האלה אינן הבטחה ואינן תחליף לשיחה כנה, לכבוד הדדי או לייעוץ מקצועי כשצריך. הן הזמנה ללכת בדרך של אור, צעד אחר צעד, ולהאמין שהלב שמתרפא ומתנקה מושך אליו את האהבה הנכונה בזמן הנכון. אם אתם מרגישים שהגיע הזמן להבין מה באמת קורה בין הלבבות שלכם, משה זוהר כאן בשבילכם, לייעוץ אישי, רגיש וישר, בלי הבטחות שווא ועם הרבה כבוד ללב שלכם.</p>
      </div>
      <div class="love-cta">
        <p>רוצים להבין מה באמת קורה בין הלבבות שלכם?</p>
        <a class="love-wa-btn" href="https://wa.me/972522395321?text=%D7%A9%D7%9C%D7%95%D7%9D%20%D7%9E%D7%A9%D7%94%2C%20%D7%90%D7%A0%D7%99%20%D7%A8%D7%95%D7%A6%D7%94%20%D7%99%D7%99%D7%A2%D7%95%D7%A5%20%D7%90%D7%99%D7%A9%D7%99%20%D7%91%D7%A0%D7%95%D7%A9%D7%90%20%D7%94%D7%97%D7%96%D7%A8%D7%AA%20%D7%90%D7%94%D7%91%D7%94" target="_blank" rel="noopener">ייעוץ אישי עם משה בוואטסאפ</a>
        <p class="love-links">
          <a href="#/category/love">לדיון בפורום על אהבה ומערכות יחסים</a>
          <a href="#/blog">לבלוג המאמרים של משה זוהר</a>
        </p>
      </div>
    </article>`;
}


/* ---------- עיסוי אנרגטי ---------- */
function viewEnergyMassage() {
  const pageUrl = SITE_URL + "energy-massage.html";
  const waText = encodeURIComponent("שלום משה, אני אישה ואני רוצה לתאם טיפול עיסוי אנרגטי. אשמח לפרטים על מועד פנוי.");
  const shareText = encodeURIComponent("עיסוי אנרגטי וטיפול במגע ואנרגיה אצל משה זוהר, להרפיה, שלווה ואיזון פנימי. " + pageUrl);
  const faqs = [
    ["מהו עיסוי אנרגטי?", "עיסוי אנרגטי משלב מגע מרגיע, שמנים, נשימה ועבודה אנרגטית עדינה. המטרה היא ליצור מרחב של הרפיה ושקט, שבו הגוף והנפש יכולות להרפות ממתח שהצטבר."],
    ["למי מיועד הטיפול?", "הוא עשוי להתאים לך אם את מרגישה עומס, מתח בשרירים, עייפות רגשית או צורך בזמן של שקט ואיזון. לפני הטיפול נשוחח בקצרה ונתאים את העוצמה והקצב למצבך האישי."],
    ["האם צריך להתפשט לגמרי?", "לא. הנוחות והפרטיות שלך קודמות לכל. הטיפול מתבצע בכבוד מלא ובהתאם לגבולות שנוח לך, ואת יכולה לבקש שינוי בכל רגע."],
    ["מה מרגישים אחרי הטיפול?", "נשים רבות מדווחות על תחושת רוגע, קלילות וחיוניות, ולעיתים גם על עייפות נעימה שמזמינה מנוחה. החוויה אישית ומשתנה מאישה לאישה, ואין תוצאה אחת מובטחת."],
    ["האם העיסוי מחליף טיפול רפואי או נפשי?", "לא. עיסוי אנרגטי הוא טיפול תומך להרפיה ולאיזון ואינו תחליף לטיפול רפואי, פסיכולוגי או פסיכיאטרי. במצב של כאב מתמשך, חרדה או דכדוך משמעותי חשוב לפנות לאיש מקצוע מוסמך."],
    ["איך מתאמים טיפול?", "אם את אישה, לחצי על כפתור תיאום טיפול בוואטסאפ, שלחי הודעה קצרה ונתאם מועד. את יכולה גם לשאול שאלות לפני התיאום ולקבל הסבר מלא על מהלך הטיפול."],
  ];
  setMeta({
    title: "עיסוי אנרגטי לנשים בלבד | טיפול במגע ואנרגיה | משה זוהר",
    description: "עיסוי אנרגטי לנשים בלבד אצל משה זוהר: טיפול אנרגטי וטיפול במגע עם שמנים והרפיה, עיסוי להפגת מתחים, שחרור מתחים בגוף ואיזון אנרגטי. אין אפשרות להזמין טיפול לגברים. תיאום בוואטסאפ.",
    hash: "#/energy-massage",
    jsonLd: [
      { "@context":"https://schema.org", "@type":"Service", name:"עיסוי אנרגטי לנשים בלבד וטיפול באמצעות מגע ואנרגיה", serviceType:"עיסוי אנרגטי לנשים, טיפול אנרגטי, טיפול במגע", description:"שירות לנשים בלבד. עיסוי להפגת מתחים ולהרפיה, שחרור מתחים בגוף ואיזון אנרגטי, עם מגע, שמנים ועבודה אנרגטית עדינה. אין אפשרות להזמין טיפול לגברים.", audience:{ "@type":"PeopleAudience", suggestedGender:"female" }, provider:{ "@type":"Person", name:"משה זוהר" }, areaServed:"חדרה והסביבה", url:pageUrl, inLanguage:"he" },
      { "@context":"https://schema.org", "@type":"FAQPage", mainEntity:faqs.map(([q,a])=>({ "@type":"Question", name:q, acceptedAnswer:{ "@type":"Answer", text:a } })) },
      { "@context":"https://schema.org", "@type":"BreadcrumbList", itemListElement:[{ "@type":"ListItem", position:1, name:"פורום הטארוט והמיסטיקה", item:SITE_URL }, { "@type":"ListItem", position:2, name:"עיסוי אנרגטי לנשים בלבד", item:pageUrl }] },
    ],
  });
  app.innerHTML = `
  <article class="energy-page">
    <header class="energy-hero">
      <p class="energy-kicker">מגע · שמנים · הרפיה · איזון אנרגטי</p>
      <h1>עיסוי אנרגטי לנשים בלבד</h1>
      <p class="energy-lead">מרחב שקט ומכבד שבו את יכולה להרפות, לנשום ולהעניק לעצמך רגע של שלווה. טיפול באמצעות מגע ואנרגיה, עיסוי להפגת מתחים ולהרפיה, עם מגע קשוב, שמנים ועבודה אנרגטית עדינה.</p>
      <a class="love-wa-btn energy-wa" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">תיאום טיפול בוואטסאפ</a>
    </header>
    <figure class="energy-fig"><img src="https://upload.wikimedia.org/wikipedia/commons/a/a7/Spa_oils.jpg" alt="שמני עיסוי וספא באווירה רגועה" loading="eager"><figcaption>שמנים ואווירת ספא. תמונה מוויקישיתוף</figcaption></figure>
    <div class="love-body">
      <section class="energy-service-details" aria-label="פרטי השירות">
        <strong>פרטי השירות</strong>
        <p>הטיפול מתקיים באווירה פרטית, רגועה ומכבדת.</p>
      </section>
      <h2>מהו טיפול אנרגטי במגע</h2>
      <p>הגוף זוכר הכול. לחץ בעבודה, דאגות, חוסר שינה ורגשות שלא קיבלו מקום נאספים בכתפיים, בגב, בצוואר ובנשימה. עיסוי אנרגטי הוא הזמנה לעצור. זהו טיפול במגע שמשלב עיסוי להרפיה עם שמנים, קצב איטי ונוכחות קשובה, לצד עבודה אנרגטית עדינה שמכוונת לאיזון אנרגטי ולתחושת זרימה וחיוניות.</p>
      <p>בניגוד לעיסוי מהיר או טכני, כאן הדגש הוא על הקשבה. המגע מתאים את עצמו לגוף שלך, לעוצמה שנוחה לך ולמצב הרגשי שאיתו הגעת. המטרה אינה להילחם במתח אלא לרכך אותו בהדרגה, כדי ששחרור מתחים בגוף יקרה באופן טבעי ובטוח.</p>
      <h2>איך מתבצע הטיפול</h2>
      <p>הטיפול נפתח בשיחה קצרה ורגועה, שבה נבין מה מעסיק אותך, היכן מורגש המתח ומה הגבולות וההעדפות שלך. לאחר מכן, באווירה של אור רך, ריח נעים ושקט, מתחיל העיסוי בשמנים בתנועות ארוכות ומרגיעות. במהלך הטיפול משולבים רגעים של מגע אנרגטי שקט, נשימה מודעת והנחת ידיים במקומות שמבקשים תשומת לב, מתוך כבוד מלא לפרטיות ולנוחות.</p>
      <p>לקראת הסיום הקצב מאט עוד יותר, כדי לתת לגוף ולנפש זמן להטמיע את תחושת הרוגע. מומלץ לך לשתות מים, לנוח מעט ולא למהר חזרה לרעש היום, כדי שהשלווה תישאר איתך גם אחרי שתצאי מהחדר.</p>
    </div>
    <figure class="energy-fig"><img src="https://upload.wikimedia.org/wikipedia/commons/c/ce/Massage-hand-2.jpg" alt="מגע עדין ביד במהלך עיסוי מרגיע" loading="lazy"><figcaption>מגע קשוב ומרגיע. תמונה מוויקישיתוף, Lubyanka, רישיון CC BY-SA 3.0</figcaption></figure>
    <section class="energy-benefits" aria-label="יתרונות אפשריים">
      <h2>במה הטיפול עשוי לסייע</h2>
      <div class="energy-grid">
        ${[["הפגת מתחים","עיסוי להפגת מתחים עשוי לסייע בהפחתת תחושת לחץ ומתח יומיומי."],["הרגעה רגשית","מרחב שקט ומגע קשוב עשויים לתמוך בהרגעה נפשית ורגשית."],["שלווה ואיזון","איזון אנרגטי עשוי לחזק תחושת שלווה ואיזון פנימי."],["עומס רגשי","זמן של עצירה והרפיה עשוי לסייע בהתמודדות עם עומס רגשי ותחושות דכדוך קלות."],["מתח בשרירים","מגע ושמנים עשויים להקל בתחושת מתח וכבדות בשרירים ובגוף."],["שחרור חסימות","עבודה אנרגטית עדינה עשויה לסייע בשחרור תחושת חסימה וכבדות."],["חיוניות ורוגע","נשים רבות יוצאות עם תחושת חיוניות, רוגע ואיזון כללי."]].map(([t,d])=>`<div class="energy-card"><strong>${t}</strong><p>${d}</p></div>`).join("")}
      </div>
    </section>
    <div class="love-body">
      <h2>למה דווקא אצל משה זוהר</h2>
      <p>משה זוהר מלווה נשים בצמתי חיים ברגישות ובכבוד, ומשלב בעבודתו הקשבה עמוקה, ניסיון בעולם הרוח והאנרגיה וגישה אנושית וחמה. הטיפול מתקיים באווירה פרטית ומכבדת, בלי שיפוטיות ובלי הבטחות מוגזמות, ומתוך מטרה אחת: שתצאי רגועה, קלה ומחוברת יותר לעצמך.</p>
      <h2>הבהרה חשובה</h2>
      <p class="energy-note">העיסוי האנרגטי הוא טיפול תומך להרפיה, לשלווה ולאיזון. הוא אינו תחליף לטיפול רפואי או נפשי, ואינו מבטיח ריפוי של דיכאון, חרדות או מחלות נפשיות או גופניות. אם את מתמודדת עם כאב מתמשך, חרדה משמעותית או דכדוך עמוק, חשוב לפנות גם לאיש מקצוע מוסמך בתחום הרפואה או בריאות הנפש.</p>
      <h2>שאלות ותשובות</h2>
      ${faqs.map(([q,a])=>`<details class="home-faq-item"><summary>${q}</summary><p>${a}</p></details>`).join("")}
    </div>
    <figure class="energy-fig"><img src="https://upload.wikimedia.org/wikipedia/commons/6/62/Essential_oil_kit.jpg" alt="ערכת שמנים אתריים לטיפול והרפיה" loading="lazy"><figcaption>שמנים אתריים. תמונה מוויקישיתוף, Vanilla and lace, רישיון CC BY 2.0</figcaption></figure>
    <section class="energy-gallery" aria-label="אווירת הטיפול">
      <h2>אווירת הטיפול</h2>
      <figure class="energy-fig"><img src="https://upload.wikimedia.org/wikipedia/commons/thumb/7/7f/Massage_at_Emotions_Spa.jpg/960px-Massage_at_Emotions_Spa.jpg" alt="אישה במהלך עיסוי מרגיע באווירת ספא" loading="lazy"><figcaption>רגע של הרפיה עמוקה. תמונה מוויקישיתוף, Alvinategyeka</figcaption></figure>
      <figure class="energy-fig"><img src="https://upload.wikimedia.org/wikipedia/commons/thumb/f/f5/RELAXATION.jpg/960px-RELAXATION.jpg" alt="חדר טיפול רגוע ומזמין להרפיה" loading="lazy"><figcaption>מרחב שקט ומכבד. תמונה מוויקישיתוף, Alvinategyeka</figcaption></figure>
      <figure class="energy-fig"><img src="https://upload.wikimedia.org/wikipedia/commons/thumb/a/ad/Bathtub_Bath_Feet_Relax.jpg/500px-Bathtub_Bath_Feet_Relax.jpg" alt="אמבט מרגיע עם נר ופרח באווירה שלווה" loading="lazy"><figcaption>נר, מים ושלווה. תמונה מוויקישיתוף, Galus24, רישיון CC BY</figcaption></figure>
    </section>
    <div class="love-cta">
      <p>מוכנה לרגע של שקט אמיתי?</p>
      <a class="love-wa-btn" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">תיאום טיפול בוואטסאפ</a>
      <p class="love-links"><a href="#/contact">טופס יצירת קשר</a><a href="#/">חזרה לדף הבית</a></p>
    </div>
    <section class="article-share" aria-label="שיתוף העמוד">
      <h2>מכירה אישה שצריכה רגע של רוגע?</h2>
      <p>שתפי את העמוד עם חברות שיכולות ליהנות מעיסוי להרפיה ולאיזון.</p>
      <div class="share-buttons">
        <a class="share-btn share-wa" href="https://wa.me/?text=${shareText}" target="_blank" rel="noopener">וואטסאפ</a>
        <a class="share-btn share-fb" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(pageUrl)}" target="_blank" rel="noopener">פייסבוק</a>
        <a class="share-btn share-tg" href="https://t.me/share/url?url=${encodeURIComponent(pageUrl)}&text=${encodeURIComponent("עיסוי אנרגטי וטיפול במגע ואנרגיה אצל משה זוהר")}" target="_blank" rel="noopener">טלגרם</a>
        <button type="button" class="share-btn share-copy" data-copy-energy>העתקת קישור</button>
        ${navigator.share ? `<button type="button" class="share-btn share-native" data-native-energy>שיתוף מהטלפון</button>` : ""}
      </div>
      <p class="share-status" data-energy-status role="status" aria-live="polite"></p>
    </section>
    <p class="energy-women-only">השירות מיועד לנשים בלבד.</p>
  </article>`;
  const status = app.querySelector("[data-energy-status]");
  app.querySelector("[data-copy-energy]")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(pageUrl); status.textContent = "הקישור הועתק, אפשר להדביק ולשתף"; }
    catch { status.textContent = pageUrl; }
  });
  app.querySelector("[data-native-energy]")?.addEventListener("click", () =>
    navigator.share({ title: "עיסוי אנרגטי | משה זוהר", text: "עיסוי אנרגטי וטיפול במגע ואנרגיה להרפיה ואיזון.", url: pageUrl }).catch(() => {}));
}


/* ---------- פודקאסים ---------- */
// הפרקים מגיעים מ assets/podcasts-data.js. פרק חדש הוא רשומה חדשה שם
// יחד עם קובץ אודיו ותמונת קלף בתיקיית assets/podcasts.
function podcastDateLabel(iso) {
  const [y, m, d] = String(iso || "").split("-");
  return y && m && d ? `${d}.${m}.${y}` : "";
}

function viewPodcasts() {
  const pageUrl = SITE_URL + "podcasts.html";
  const waText = encodeURIComponent("שלום משה, האזנתי לפודקאסט שלך ואשמח להכוונה אישית בטארוט.");
  setMeta({
    title: "פודקאסים | הפודקאסים של משה זוהר על קלפי הטארוט | " + BRAND_NAME,
    description: PODCAST_SERIES.description,
    hash: "#/podcasts",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "PodcastSeries",
        name: PODCAST_SERIES.title,
        description: PODCAST_SERIES.description,
        url: pageUrl,
        inLanguage: "he",
        author: { "@type": "Person", name: "משה זוהר" },
        publisher: { "@type": "Organization", name: BRAND_NAME, url: SITE_URL },
        webFeed: pageUrl,
        episode: PODCAST_EPISODES.map((ep) => ({
          "@type": "PodcastEpisode",
          name: ep.title,
          description: ep.description,
          datePublished: ep.date,
          timeRequired: ep.durationIso,
          inLanguage: "he",
          url: pageUrl + "#" + ep.slug,
          image: SITE_URL + ep.cardImage,
          associatedMedia: { "@type": "MediaObject", contentUrl: SITE_URL + ep.audio, encodingFormat: "audio/mpeg" },
          partOfSeries: { "@type": "PodcastSeries", name: PODCAST_SERIES.title, url: pageUrl },
        })),
      },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "פורום הטארוט והמיסטיקה", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "פודקאסים", item: pageUrl },
      ] },
    ],
  });
  const episodeCard = (ep) => {
    const epUrl = pageUrl + "#" + ep.slug;
    const shareText = encodeURIComponent(ep.title + ". " + epUrl);
    return `
    <article class="podcast-card" id="podcast-${esc(ep.slug)}">
      <img class="podcast-card-img" src="${esc(ep.cardImage)}" alt="${esc(ep.cardAlt || ep.title)}" loading="lazy">
      <div class="podcast-card-body">
        <h2>${esc(ep.title)}</h2>
        <p class="podcast-meta">תאריך הפרק: <time datetime="${esc(ep.date)}">${esc(podcastDateLabel(ep.date))}</time>${ep.durationLabel ? ` · משך האזנה: ${esc(ep.durationLabel)}` : ""}</p>
        <p>${esc(ep.description)}</p>
        <audio class="podcast-audio" controls preload="metadata" src="${esc(ep.audio)}" aria-label="נגן האזנה לפרק ${esc(ep.title)}">הדפדפן שלכם אינו תומך בנגן אודיו. אפשר להוריד את הפרק בקישור הבא: <a href="${esc(ep.audio)}">הורדת הפרק</a></audio>
        <div class="podcast-actions">
          <a class="love-wa-btn podcast-wa" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">דברו עם משה בוואטסאפ 0522395321</a>
        </div>
        <section class="article-share podcast-share" aria-label="שיתוף הפרק">
          <h3>אהבתם את הפרק? שתפו עם חברים</h3>
          <div class="share-buttons">
            <a class="share-btn share-wa" href="https://wa.me/?text=${shareText}" target="_blank" rel="noopener" aria-label="שיתוף הפרק בוואטסאפ">וואטסאפ</a>
            <a class="share-btn share-fb" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(epUrl)}" target="_blank" rel="noopener" aria-label="שיתוף הפרק בפייסבוק">פייסבוק</a>
            <a class="share-btn share-tg" href="https://t.me/share/url?url=${encodeURIComponent(epUrl)}&text=${encodeURIComponent(ep.title)}" target="_blank" rel="noopener" aria-label="שיתוף הפרק בטלגרם">טלגרם</a>
            <button type="button" class="share-btn share-copy" data-copy-podcast="${esc(epUrl)}">העתקת קישור</button>
            ${navigator.share ? `<button type="button" class="share-btn share-native" data-native-podcast="${esc(epUrl)}" data-podcast-title="${esc(ep.title)}">שיתוף מהטלפון</button>` : ""}
          </div>
          <p class="share-status" data-podcast-status role="status" aria-live="polite"></p>
        </section>
      </div>
    </article>`;
  };
  app.innerHTML = `
  <article class="podcasts-page">
    <header class="podcasts-hero">
      <p class="podcasts-kicker">קלפים · סמלים · מסרים להאזנה</p>
      <h1>פודקאסים</h1>
      <p class="podcasts-lead">${esc(PODCAST_SERIES.description)}</p>
      <p>בחרו פרק, לחצו על כפתור ההפעלה בנגן והאזינו. פרקים חדשים מתווספים כאן בהמשך, וכל פרק מלווה בתמונת הקלף המקורית מחפיסת ריידר וייט.</p>
    </header>
    <section class="podcast-list" aria-label="רשימת פרקי הפודקאסט">
      ${PODCAST_EPISODES.length ? PODCAST_EPISODES.map(episodeCard).join("") : `<p class="empty">הפרקים הראשונים יעלו כאן בקרוב.</p>`}
    </section>
    <div class="love-cta">
      <p>רוצים הכוונה אישית מהקלפים?</p>
      <a class="love-wa-btn" href="https://wa.me/972522395321?text=${waText}" target="_blank" rel="noopener">דברו עם משה בוואטסאפ 0522395321</a>
      <p class="love-links"><a href="#/cards">אנציקלופדיית הקלפים</a><a href="#/blog">בלוג מאמרים</a><a href="#/">חזרה לדף הבית</a></p>
    </div>
  </article>`;
  app.querySelectorAll("[data-copy-podcast]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const status = btn.closest(".article-share")?.querySelector("[data-podcast-status]");
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(btn.dataset.copyPodcast);
        } else {
          const ta = document.createElement("textarea");
          ta.value = btn.dataset.copyPodcast;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          ta.remove();
          if (!ok) throw new Error("copy failed");
        }
        if (status) status.textContent = "הקישור הועתק, אפשר להדביק ולשתף";
        toast("הקישור הועתק");
      } catch {
        if (status) status.textContent = "לא הצלחנו להעתיק, העתיקו את הכתובת משורת הכתובת";
      }
    });
  });
  app.querySelectorAll("[data-native-podcast]").forEach((btn) => {
    btn.addEventListener("click", () =>
      navigator.share({ title: btn.dataset.podcastTitle, text: btn.dataset.podcastTitle, url: btn.dataset.nativePodcast }).catch(() => {}));
  });
}

function viewLegal(slug) {
  const page = LEGAL_PAGES[slug];
  if (!page) { app.innerHTML = `<div class="empty">המסמך לא נמצא. <a href="#/">חזרה לדף הבית</a></div>`; return; }
  setMeta({ title: `${page.title} | ${BRAND_NAME}`, description: page.description, hash: page.route });
  app.innerHTML = `
    <article class="legal-page">
      <p class="legal-updated">עודכן לאחרונה: ${LEGAL_UPDATED}</p>
      <h1>${esc(page.title)}</h1>
      <p class="legal-intro">${esc(page.intro)}</p>
      <aside class="legal-missing" role="note"><strong>להשלמה:</strong> ${esc(BUSINESS_DETAILS.missing)}</aside>
      ${page.sections.map((sec) => `<section><h2>${esc(sec.h)}</h2>
        ${(sec.ps || []).map((text) => `<p>${esc(text)}</p>`).join("")}
        ${sec.lis ? `<ul>${sec.lis.map((text) => `<li>${esc(text)}</li>`).join("")}</ul>` : ""}
      </section>`).join("")}
      <nav class="legal-links" aria-label="מסמכים משפטיים ונגישות">
        ${LEGAL_LINKS.map(([key,label]) => `<a href="#/${key}" ${key === slug ? 'aria-current="page"' : ""}>${label}</a>`).join("")}
        <a href="#/contact">יצירת קשר</a>
      </nav>
      <p>משה זוהר, נומרולוגיה וטארוט, חדרה. טלפון ווואטסאפ <a href="tel:+972522395321">0522395321</a>. דואר אלקטרוני <a href="mailto:${BUSINESS_DETAILS.email}">${BUSINESS_DETAILS.email}</a>.</p>
    </article>`;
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
        <label class="consent-row"><input type="checkbox" name="privacy_consent" required>
          <span>קראתי ואני מאשר את <a href="#/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a> ואת <a href="#/terms" target="_blank" rel="noopener">תקנון האתר</a>. ידוע לי שהפרטים ישמשו למענה לפנייתי.</span></label>
        <label class="consent-row"><input type="checkbox" name="marketing_consent">
          <span>אני מסכים לקבל בעתיד עדכונים שיווקיים ממשה זוהר. הסכמה זו נפרדת, אינה תנאי לפנייה ואפשר לבטלה בכל עת. כיום לא נשלח דיוור שיווקי אוטומטי.</span></label>
        <div class="hp" aria-hidden="true">
          <label>אין למלא שדה זה <input type="text" name="website" tabindex="-1" autocomplete="off"></label>
        </div>
        <div class="form-actions contact-actions">
          <button class="btn contact-submit" type="submit">שליחת הפנייה</button>
        </div>
        <div id="contact-status" aria-live="polite"></div>
      </form>
      <p class="contact-alt">אפשר גם לפנות בוואטסאפ:
        <a href="${waLink()}" target="_blank" rel="noopener">${esc(whatsappDisplay())}</a></p>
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
    const privacyConsent = fd.get("privacy_consent") === "on";
    const marketingConsent = fd.get("marketing_consent") === "on";
    const phone = rawPhone.replace(/[\s().-]/g, "").replace(/^\+972/, "0").replace(/^972(?=5)/, "0");
    const validPhone = /^0(?:[23489]\d{7}|[57]\d{8})$/.test(phone);

    if (String(fd.get("website") || "").trim()) return;
    if (!clientRateLimit("contact", 60)) return;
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
    if (!privacyConsent) {
      status.innerHTML = `<div class="error-box">יש לאשר את מדיניות הפרטיות והתקנון כדי לשלוח את הפנייה.</div>`;
      form.elements.privacy_consent.focus();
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
    const leadPromise = (async () => {
      if (!sb) return false;
      try {
        const { error } = await sb.from("contact_leads")
          .insert({ full_name: fullName, phone, message: message + "\n\nהסכמה שיווקית נפרדת: " + (marketingConsent ? "כן" : "לא") });
        return !error;
      } catch { return false; }
    })();
    try {
      const contactEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(setting("contact_email") || "").trim())
        ? String(setting("contact_email")).trim() : DEFAULT_SETTINGS.contact_email;
      const response = await fetch("https://formsubmit.co/ajax/" + encodeURIComponent(contactEmail), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
        },
        body: JSON.stringify({
          "שם מלא": fullName,
          "מספר טלפון": phone,
          "במה אני יכול לעזור": message,
          "הסכמה שיווקית נפרדת": marketingConsent ? "כן" : "לא",
          "_subject": `פנייה חדשה מהפורום: ${fullName}`,
          "_template": "table",
          "_captcha": "false",
        }),
      });
      const result = await response.json().catch(() => null);
      const succeeded = response.ok && result &&
        (result.success === true || String(result.success).toLowerCase() === "true");
      if (!succeeded) throw new Error("contact submit failed");
      await leadPromise;
      form.reset();
      status.innerHTML = `<div class="notice contact-success">הפנייה נשלחה בהצלחה. תודה, משה זוהר יחזור אליך בהקדם.</div>`;
      toast("הפנייה נשלחה בהצלחה");
    } catch {
      const leadSaved = await leadPromise;
      if (leadSaved) {
        form.reset();
        status.innerHTML = `<div class="notice contact-success">הפנייה נשמרה בהצלחה. תודה, משה זוהר יחזור אליך בהקדם.</div>`;
        toast("הפנייה נשמרה בהצלחה");
      } else {
        status.innerHTML = `<div class="error-box">השליחה לא הצליחה כרגע. אפשר לנסות שוב בעוד רגע או לפנות בוואטסאפ למספר <a href="${waLink()}" target="_blank" rel="noopener">${esc(whatsappDisplay())}</a>.</div>`;
        toast("השליחה לא הצליחה, אפשר לפנות בוואטסאפ", true);
      }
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
        <label>סיסמה <span class="hint">(לפחות 10 תווים, רצוי שילוב של אותיות ומספרים)</span>
          <input type="password" name="password" required minlength="10" autocomplete="new-password" dir="ltr"></label>
        <label class="consent-row"><input type="checkbox" name="legal_consent" required>
          <span>קראתי ואני מאשר את <a href="#/terms" target="_blank" rel="noopener">תקנון ותנאי השימוש</a> ואת <a href="#/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a>.</span></label>
        <label class="consent-row"><input type="checkbox" name="marketing_consent">
          <span>אני מסכים לקבל בעתיד עדכונים שיווקיים ממשה זוהר. זו הסכמה נפרדת, אינה תנאי להרשמה ואפשר לבטלה בכל עת. כיום לא נשלח דיוור שיווקי אוטומטי.</span></label>
        <div class="hp" aria-hidden="true"><label>אין למלא שדה זה
          <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
        <div class="form-actions"><button class="btn" type="submit">הרשמה</button></div>
        <p class="hint">כבר רשומים? <a href="#/login">התחברות</a></p>
        <div id="auth-msg"></div>
      </form>
    </section>`;

  const registerOpenedAt = Date.now();
  document.getElementById("register-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (String(fd.get("website") || "").trim()) return;
    if (Date.now() - registerOpenedAt < 3000) {
      toast("רגע אחד, מלאו את הטופס ונסו שוב", true); return;
    }
    if (!/^[\p{L}0-9_]{2,30}$/u.test(String(fd.get("username") || "").trim())) {
      toast("הכינוי יכול להכיל אותיות, מספרים וקו תחתון בלבד, בלי רווחים", true); return;
    }
    if (fd.get("legal_consent") !== "on") {
      toast("יש לאשר את התקנון ואת מדיניות הפרטיות כדי להירשם", true);
      e.target.elements.legal_consent.focus(); return;
    }
    if (String(fd.get("password") || "").length < 10) {
      toast("הסיסמה חייבת להיות באורך עשרה תווים לפחות", true); return;
    }
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    const { data, error } = await sb.auth.signUp({
      email: fd.get("email").trim(),
      password: fd.get("password"),
      options: {
        data: {
          username: fd.get("username").trim(),
          display_name: fd.get("display_name").trim(),
          legal_consent_at: new Date().toISOString(),
          marketing_consent: fd.get("marketing_consent") === "on",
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
        <div class="hp" aria-hidden="true"><label>אין למלא שדה זה
          <input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
        <div class="form-actions"><button class="btn" type="submit">התחברות</button></div>
        <p class="hint">אין חשבון? <a href="#/register">הרשמה</a> ·
           <a href="#/forgot">שכחתי סיסמה</a></p>
        <div id="auth-msg"></div>
      </form>
    </section>`;

  let loginFailures = 0;
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (String(fd.get("website") || "").trim()) return;
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({
      email: fd.get("email").trim(), password: fd.get("password"),
    });
    btn.disabled = false;
    if (error) {
      loginFailures += 1;
      document.getElementById("auth-msg").innerHTML =
        `<div class="error-box">${esc(errText(error))}${loginFailures >= 5
          ? " אחרי כמה ניסיונות כושלים כדאי להמתין מעט או לאפס סיסמה." : ""}</div>`;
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
        <label>סיסמה חדשה <span class="hint">(לפחות 10 תווים, רצוי שילוב של אותיות ומספרים)</span>
          <input type="password" name="password" required minlength="10" autocomplete="new-password" dir="ltr"></label>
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
    <section class="form-card privacy-rights" aria-labelledby="privacy-rights-title">
      <h2 id="privacy-rights-title">הפרטיות והמידע שלי</h2>
      <p>אפשר לייצא קובץ JSON עם נתונים הנגישים לחשבון, לבקש עיון, תיקון, מחיקת מידע או מחיקת חשבון, ולהתנגד לשימוש מסוים ככל שהדין מאפשר. בקשת מחיקה תיבדק, וייתכן שמידע מסוים יישמר אם חלה חובת שמירה או לצורך בטיחות והגנה על זכויות.</p>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" id="export-my-data">ייצוא המידע שלי כקובץ JSON</button>
        <a class="btn btn-ghost" href="#/privacy">מדיניות פרטיות</a>
      </div>
      <form id="privacy-request-form">
        <label>סוג הבקשה
          <select name="request_type" required>
            <option value="access">עיון במידע</option>
            <option value="correction">תיקון מידע</option>
            <option value="deletion">מחיקת מידע</option>
            <option value="account_deletion">מחיקת חשבון</option>
            <option value="objection">התנגדות או הגבלת שימוש</option>
            <option value="marketing_opt_out">ביטול הסכמה שיווקית</option>
          </select></label>
        <label>פרטי הבקשה
          <textarea name="details" rows="4" maxlength="2000" placeholder="כתבו מה תרצו שנבדוק או נתקן. אין צורך לכתוב סיסמה."></textarea></label>
        <div class="form-actions"><button class="btn" type="submit">שליחת בקשת פרטיות</button></div>
        <div id="privacy-request-msg" aria-live="polite"></div>
      </form>
      <p class="hint">אפשר גם לפנות בדואר האלקטרוני <a href="mailto:${BUSINESS_DETAILS.email}">${BUSINESS_DETAILS.email}</a> או ב<a href="${waLink("שלום משה, יש לי בקשה בנושא פרטיות ומידע אישי בפורום")}" target="_blank" rel="noopener">וואטסאפ</a>.</p>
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

  document.getElementById("export-my-data")?.addEventListener("click", async () => {
    const btn = document.getElementById("export-my-data"); btn.disabled = true;
    try {
      const uid = state.user.id;
      const queries = {
        profile: sb.from("profiles").select("*").eq("id", uid),
        threads: sb.from("threads").select("*").eq("author_id", uid),
        posts: sb.from("posts").select("*").eq("author_id", uid),
        thread_likes: sb.from("thread_likes").select("*").eq("user_id", uid),
        post_likes: sb.from("post_likes").select("*").eq("user_id", uid),
        bookmarks: sb.from("thread_bookmarks").select("*").eq("user_id", uid),
        notifications: sb.from("notifications").select("*").eq("user_id", uid),
        messages_sent: sb.from("messages").select("*").eq("sender_id", uid),
        following: sb.from("user_follows").select("*").eq("follower_id", uid),
        reports: sb.from("reports").select("*").eq("reporter_id", uid),
      };
      const entries = await Promise.all(Object.entries(queries).map(async ([key, q]) => {
        const res = await safeQuery(q); return [key, res.error ? { unavailable: true } : (res.data || [])];
      }));
      const payload = { exported_at: new Date().toISOString(), account: { id: uid, email: state.user.email }, ...Object.fromEntries(entries) };
      downloadFile("my-forum-data.json", JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
      toast("קובץ המידע הורד");
    } catch { toast("הייצוא לא הצליח כרגע", true); }
    btn.disabled = false;
  });
  document.getElementById("privacy-request-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById("privacy-request-msg");
    const payload = {
      user_id: state.user.id,
      request_type: String(fd.get("request_type") || "access"),
      full_name: displayName(state.profile),
      email: state.user.email,
      phone: null,
      details: String(fd.get("details") || "").trim() || null,
    };
    let saved = false;
    try { const { error } = await sb.from("privacy_requests").insert(payload); saved = !error; } catch {}
    if (!saved) {
      try {
        const { error } = await sb.from("contact_leads").insert({
          full_name: payload.full_name || "בקשת פרטיות",
          phone: BUSINESS_DETAILS.phone,
          message: `בקשת פרטיות מסוג ${payload.request_type}. דואר: ${payload.email}. פרטים: ${payload.details || "לא נמסרו פרטים נוספים"}`,
        });
        saved = !error;
      } catch {}
    }
    msg.innerHTML = saved
      ? `<div class="notice">הבקשה נשלחה ותטופל בזמן סביר. אפשר גם לשלוח עותק בדואר האלקטרוני.</div>`
      : `<div class="error-box">השליחה מהאתר לא הצליחה כרגע. שלחו את הבקשה בדואר האלקטרוני ${BUSINESS_DETAILS.email} או בוואטסאפ.</div>`;
    if (saved) e.target.reset();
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
  const { data: p } = await sb.from("profiles")
    .select("id,username,display_name,bio,avatar_url,role,created_at,location")
    .eq("username", username).single();
  if (!p) { app.innerHTML = `<div class="empty">המשתמש לא נמצא.</div>`; return; }
  setMeta({
    title: `${displayName(p)} | ${BRAND_NAME}`,
    description: p.bio || `הדיונים והתגובות של ${displayName(p)} בפורום הטארוט`,
    hash: `#/user/${encodeURIComponent(p.username)}`,
  });
  document.getElementById("export-my-data")?.addEventListener("click", async () => {
    const btn = document.getElementById("export-my-data"); btn.disabled = true;
    try {
      const uid = state.user.id;
      const queries = {
        profile: sb.from("profiles").select("*").eq("id", uid),
        threads: sb.from("threads").select("*").eq("author_id", uid),
        posts: sb.from("posts").select("*").eq("author_id", uid),
        thread_likes: sb.from("thread_likes").select("*").eq("user_id", uid),
        post_likes: sb.from("post_likes").select("*").eq("user_id", uid),
        bookmarks: sb.from("thread_bookmarks").select("*").eq("user_id", uid),
        notifications: sb.from("notifications").select("*").eq("user_id", uid),
        messages_sent: sb.from("messages").select("*").eq("sender_id", uid),
        following: sb.from("user_follows").select("*").eq("follower_id", uid),
        reports: sb.from("reports").select("*").eq("reporter_id", uid),
      };
      const entries = await Promise.all(Object.entries(queries).map(async ([key, q]) => {
        const res = await safeQuery(q); return [key, res.error ? { unavailable: true } : (res.data || [])];
      }));
      const payload = { exported_at: new Date().toISOString(), account: { id: uid, email: state.user.email }, ...Object.fromEntries(entries) };
      downloadFile("my-forum-data.json", JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
      toast("קובץ המידע הורד");
    } catch { toast("הייצוא לא הצליח כרגע", true); }
    btn.disabled = false;
  });
  document.getElementById("privacy-request-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const msg = document.getElementById("privacy-request-msg");
    const payload = {
      user_id: state.user.id,
      request_type: String(fd.get("request_type") || "access"),
      full_name: displayName(state.profile),
      email: state.user.email,
      phone: null,
      details: String(fd.get("details") || "").trim() || null,
    };
    let saved = false;
    try { const { error } = await sb.from("privacy_requests").insert(payload); saved = !error; } catch {}
    if (!saved) {
      try {
        const { error } = await sb.from("contact_leads").insert({
          full_name: payload.full_name || "בקשת פרטיות",
          phone: BUSINESS_DETAILS.phone,
          message: `בקשת פרטיות מסוג ${payload.request_type}. דואר: ${payload.email}. פרטים: ${payload.details || "לא נמסרו פרטים נוספים"}`,
        });
        saved = !error;
      } catch {}
    }
    msg.innerHTML = saved
      ? `<div class="notice">הבקשה נשלחה ותטופל בזמן סביר. אפשר גם לשלוח עותק בדואר האלקטרוני.</div>`
      : `<div class="error-box">השליחה מהאתר לא הצליחה כרגע. שלחו את הבקשה בדואר האלקטרוני ${BUSINESS_DETAILS.email} או בוואטסאפ.</div>`;
    if (saved) e.target.reset();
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

/* ---------- ניהול מורחב ---------- */
/* כל הנתונים אמיתיים מהמסד. טבלאות upgrade4 חסרות מוצגות בכנות ולא שוברות את המסך. */
/* כל הכלים חינמיים. שירות שדורש תשלום אינו מופעל ומסומן ככזה עם חלופה חינמית. */

const ADMIN_TABS = [
  { id: "overview", label: "סקירה", keywords: "סטטיסטיקה צפיות גרף פופולרי דיווחים וואטסאפ" },
  { id: "content", label: "תוכן", keywords: "מאמרים קטגוריות תגיות טיוטה תזמון גרסאות שכפול" },
  { id: "seo", label: "SEO", keywords: "חיפוש גוגל מטא קישורים שבורים מפת אתר" },
  { id: "users", label: "משתמשים", keywords: "חסימה מנהל חברים פעילות" },
  { id: "security", label: "אבטחה וגיבוי", keywords: "ייצוא תקינות יומן אימות דו שלבי" },
  { id: "media", label: "מדיה", keywords: "תמונות העלאה דחיסה אחסון קבצים" },
  { id: "marketing", label: "שיווק", keywords: "חלון קופץ מבצע באנר הודעה וואטסאפ לחיצות" },
  { id: "leads", label: "פניות", keywords: "יצירת קשר לידים טלפון טופל" },
  { id: "activity", label: "פעילות והמלצות", keywords: "יומן אחרון ישנים המלצות" },
  { id: "performance", label: "ביצועים", keywords: "מהירות גודל עמוד תמונות כבדות" },
  { id: "tools", label: "כלי עזר", keywords: "כותרות מטא כפילות קישורים פנימיים דוח חודשי" },
  { id: "settings", label: "הגדרות", keywords: "שם אתר סלוגן וואטסאפ אימייל ייצוא" },
];
let adminRangeDays = 7;
let adminMediaCache = null;
let adminGeneratedItems = [];
const adminRevisionsCache = new Map();

const fmtNum = (n) => Number(n || 0).toLocaleString("he-IL");
const fmtBytes = (n) => {
  const size = Number(n || 0);
  if (!size) return "ללא גודל ידוע";
  if (size < 1024) return `${fmtNum(size)} בתים`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} קילו בייט`;
  return `${(size / 1024 / 1024).toFixed(2)} מגה בייט`;
};
const upgradeNoteHtml = (feature) => `
  <div class="admin-upgrade" role="note">
    <strong>יש להריץ את upgrade4.sql</strong>
    <span>${esc(feature)} יופעל אחרי הרצת הקובץ ב Supabase. בינתיים שאר האתר והניהול ממשיכים לעבוד כרגיל.</span>
  </div>`;
const freeNoteHtml = (text) => `<p class="admin-free-note">${esc(text)}</p>`;

async function safeQuery(promise) {
  try {
    const res = await promise;
    return { data: res?.data ?? null, error: res?.error ?? null, count: res?.count ?? null };
  } catch (error) {
    return { data: null, error, count: null };
  }
}
const countQuery = (table, build) => {
  let query = sb.from(table).select("id", { count: "exact", head: true });
  if (build) query = build(query);
  return safeQuery(query);
};

const dateKeyLocal = (date) => {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
function dailySeries(rows, days) {
  const map = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    map.set(dateKeyLocal(d), 0);
  }
  (rows || []).forEach((row) => {
    const key = dateKeyLocal(row.created_at);
    if (map.has(key)) map.set(key, map.get(key) + 1);
  });
  return [...map.entries()].map(([key, count]) => ({ key, count }));
}
function activityChartHtml(d, days) {
  const series = [
    { label: "דיונים", cls: "chart-threads", values: dailySeries(d.dates.threads, days) },
    { label: "תגובות", cls: "chart-posts", values: dailySeries(d.dates.posts, days) },
    { label: "משתמשים חדשים", cls: "chart-users", values: dailySeries(d.dates.profiles, days) },
  ];
  const totals = series.map((x) => x.values.reduce((sum, v) => sum + v.count, 0));
  const max = Math.max(1, ...series[0].values.map((_, i) =>
    series.reduce((sum, x) => sum + x.values[i].count, 0)));
  const bars = series[0].values.map((day, i) => {
    const counts = series.map((x) => x.values[i].count);
    const total = counts.reduce((a, b) => a + b, 0);
    const label = new Date(day.key + "T12:00:00").toLocaleDateString("he-IL",
      { day: "numeric", month: "numeric" });
    const title = `${label}: ${series.map((x, j) => `${x.label} ${counts[j]}`).join(", ")}`;
    return `<div class="admin-bar-col" title="${esc(title)}">
      <div class="admin-bar-stack" style="height:${Math.max(3, Math.round(total / max * 100))}%">
        ${counts.map((count, j) => count
          ? `<span class="admin-bar-seg ${series[j].cls}" style="flex:${count}"></span>` : "").join("")}
      </div>
      <small>${days > 7 && i % 5 !== 0 && i !== days - 1 ? "" : esc(label)}</small>
    </div>`;
  }).join("");
  return `
    <div class="admin-chart" role="img" aria-label="גרף פעילות יומי ל ${days} הימים האחרונים">${bars}</div>
    <div class="admin-legend">
      ${series.map((x, i) => `<span><i class="${x.cls}"></i>${x.label}: ${fmtNum(totals[i])}</span>`).join("")}
    </div>`;
}

function adminStatCard(value, label, sub = "") {
  return `<div class="stat-card admin-stat" data-search-text="${esc(label + " " + sub)}">
    <strong>${esc(value)}</strong><small>${esc(label)}</small>
    ${sub ? `<span class="hint">${esc(sub)}</span>` : ""}</div>`;
}
const reportCardHtml = (r) => `
  <article class="thread-card" data-search-text="${esc("דיווח " + (r.reason || ""))}">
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

async function loadAdminData() {
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
  await loadSiteSettings(true);
  const [
    profilesCount, threadsCount, postsCount, articlesCount, openReportsCount,
    usersRes, recentRes, popularThreadsRes, tagThreadsRes, recentPostsRes,
    articlesRes, reportsRes, threadViewsRes,
    profileDates, threadDates, postDates, articleDates,
    pageViewsRes, leadsRes, privacyRes, activityRes,
  ] = await Promise.all([
    countQuery("profiles"),
    countQuery("threads", (q) => q.eq("is_deleted", false)),
    countQuery("posts", (q) => q.eq("is_deleted", false)),
    countQuery("articles"),
    countQuery("reports", (q) => q.eq("status", "open")),
    safeQuery(sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(200)),
    safeQuery(sb.from("threads").select(THREAD_SELECT).eq("is_deleted", false)
      .order("created_at", { ascending: false }).limit(20)),
    safeQuery(sb.from("threads").select("id,title,views_count,likes_count,replies_count,created_at,author_id")
      .eq("is_deleted", false).order("views_count", { ascending: false }).limit(10)),
    safeQuery(sb.from("threads").select("id,title,tags,views_count,likes_count,created_at,author_id")
      .eq("is_deleted", false).order("created_at", { ascending: false }).limit(500)),
    safeQuery(sb.from("posts").select("id,body,thread_id,author_id,created_at")
      .eq("is_deleted", false).order("created_at", { ascending: false }).limit(300)),
    safeQuery(sb.from("articles").select("*").order("created_at", { ascending: false }).limit(200)),
    safeQuery(sb.from("reports")
      .select("*, reporter:profiles!reporter_id(username,display_name), thread:threads(title), post:posts(body,thread_id)")
      .order("created_at", { ascending: false }).limit(100)),
    safeQuery(sb.from("threads").select("views_count,likes_count")
      .eq("is_deleted", false).limit(10000)),
    safeQuery(sb.from("profiles").select("created_at").gte("created_at", since30).limit(10000)),
    safeQuery(sb.from("threads").select("created_at").eq("is_deleted", false)
      .gte("created_at", since30).limit(10000)),
    safeQuery(sb.from("posts").select("created_at").eq("is_deleted", false)
      .gte("created_at", since30).limit(10000)),
    safeQuery(sb.from("articles").select("created_at").gte("created_at", since30).limit(10000)),
    safeQuery(sb.from("page_views").select("*").order("created_at", { ascending: false }).limit(500)),
    safeQuery(sb.from("contact_leads").select("*").order("created_at", { ascending: false }).limit(200)),
    safeQuery(sb.from("privacy_requests").select("*").order("created_at", { ascending: false }).limit(200)),
    safeQuery(sb.from("activity_log").select("*").order("created_at", { ascending: false }).limit(100)),
  ]);
  const articles = articlesRes.data || [];
  const threadViews = threadViewsRes.data || [];
  return {
    counts: {
      profiles: profilesCount.count ?? (usersRes.data || []).length,
      threads: threadsCount.count ?? 0,
      posts: postsCount.count ?? 0,
      articles: articlesCount.count ?? articles.length,
      openReports: openReportsCount.count ??
        (reportsRes.data || []).filter((r) => r.status === "open").length,
    },
    users: usersRes.data || [],
    recentThreads: recentRes.data || [],
    popularThreads: popularThreadsRes.data || [],
    tagThreads: tagThreadsRes.data || [],
    recentPosts: recentPostsRes.data || [],
    articles,
    reports: reportsRes.data || [],
    viewsSum: {
      articles: articles.reduce((sum, a) => sum + Number(a.views_count || 0), 0),
      threads: threadViews.reduce((sum, t) => sum + Number(t.views_count || 0), 0),
      threadLikes: threadViews.reduce((sum, t) => sum + Number(t.likes_count || 0), 0),
    },
    dates: {
      profiles: profileDates.data || [],
      threads: threadDates.data || [],
      posts: postDates.data || [],
      articles: articleDates.data || [],
    },
    pageViews: pageViewsRes.error ? null : (pageViewsRes.data || []),
    leads: leadsRes.error ? null : (leadsRes.data || []),
    privacyRequests: privacyRes.error ? null : (privacyRes.data || []),
    activity: activityRes.error ? null : (activityRes.data || []),
    errors: { articles: articlesRes.error, users: usersRes.error },
  };
}

function userLastActivityMap(d) {
  const map = new Map();
  const consider = (authorId, iso, kind, title) => {
    if (!authorId || !iso) return;
    const prev = map.get(authorId);
    if (!prev || new Date(iso) > new Date(prev.iso)) map.set(authorId, { iso, kind, title });
  };
  d.tagThreads.forEach((t) => consider(t.author_id, t.created_at, "דיון", t.title));
  d.recentPosts.forEach((p) => consider(p.author_id, p.created_at, "תגובה", excerpt(p.body, 60)));
  return map;
}

function adminRecommendations(d) {
  const recs = [];
  if (d.counts.openReports) recs.push({
    title: "דיווחים ממתינים לטיפול",
    text: `יש ${fmtNum(d.counts.openReports)} דיווחים פתוחים. כדאי לטפל בהם קודם.`,
    tab: "overview",
  });
  if (d.leads && d.leads.some((l) => !l.is_handled)) recs.push({
    title: "פניות חדשות שלא טופלו",
    text: `יש ${fmtNum(d.leads.filter((l) => !l.is_handled).length)} פניות שממתינות למענה.`,
    tab: "leads",
  });
  const missingCover = d.articles.filter((a) => a.is_published && !a.cover_image);
  if (missingCover.length) recs.push({
    title: "מאמרים בלי תמונת כיסוי",
    text: `${fmtNum(missingCover.length)} מאמרים מפורסמים בלי תמונת כיסוי. תמונה עוזרת בשיתוף ובחיפוש.`,
    tab: "seo",
  });
  const missingMeta = d.articles.filter((a) => a.is_published && (!a.meta_title || !a.meta_description));
  if (missingMeta.length) recs.push({
    title: "מאמרים בלי כותרת או תיאור חיפוש",
    text: `${fmtNum(missingMeta.length)} מאמרים יכולים לקבל כותרת ותיאור חיפוש מדויקים יותר.`,
    tab: "seo",
  });
  const old = d.articles.filter((a) => a.is_published &&
    Date.now() - new Date(a.updated_at || a.created_at).getTime() > 90 * 86400000);
  if (old.length) recs.push({
    title: "מאמרים שלא עודכנו זמן רב",
    text: `${fmtNum(old.length)} מאמרים לא עודכנו מעל תשעים יום. רענון קצר יכול לעזור לחיפוש.`,
    tab: "activity",
  });
  const lastArticle = d.articles[0];
  if (!lastArticle || Date.now() - new Date(lastArticle.created_at).getTime() > 14 * 86400000) {
    recs.push({
      title: "לא פורסם מאמר חדש לאחרונה",
      text: "מאמר חדש פעם בשבוע שומר על האתר חי בעיני הקוראים ומנועי החיפוש.",
      tab: "content",
    });
  }
  if (!d.pageViews) recs.push({
    title: "מעקב צפיות עדיין לא פעיל",
    text: "אחרי הרצת upgrade4.sql יופיעו כאן צפיות בעמודים ולחיצות וואטסאפ אמיתיות.",
    tab: "overview",
  });
  if (!recs.length) recs.push({
    title: "הכול נראה מסודר",
    text: "לא נמצאו משימות דחופות מהנתונים הנוכחיים. אפשר לפרסם מאמר חדש או לפתוח דיון בקהילה.",
    tab: "content",
  });
  return recs;
}
const recommendationsHtml = (d) => `
  <div class="admin-rec-list">
    ${adminRecommendations(d).map((r) => `
      <article class="admin-rec" data-search-text="${esc(r.title + " " + r.text)}">
        <strong>${esc(r.title)}</strong><p>${esc(r.text)}</p>
        <a class="btn btn-ghost btn-small" href="#/admin/${r.tab}">מעבר למסך המתאים</a>
      </article>`).join("")}
  </div>`;


function adminOverviewHtml(d) {
  const openReports = d.reports.filter((r) => r.status === "open");
  const handledReports = d.reports.filter((r) => r.status !== "open").slice(0, 10);
  const popularArticles = [...d.articles]
    .sort((a, b) => Number(b.views_count || 0) - Number(a.views_count || 0)).slice(0, 8);
  const popularThreads = [...d.popularThreads]
    .sort((a, b) => Number(b.views_count || 0) - Number(a.views_count || 0)).slice(0, 8);
  const views = d.pageViews;
  const publicViews = views ? views.filter((v) => !String(v.path || "").startsWith("#/admin")) : [];
  const adminViews = views ? views.filter((v) => String(v.path || "").startsWith("#/admin")) : [];
  const waClicks = views ? views.filter((v) => v.path === "#/event/whatsapp") : [];
  const byPath = new Map();
  publicViews.forEach((v) => byPath.set(v.path, (byPath.get(v.path) || 0) + 1));
  const topPaths = [...byPath.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const lastMap = userLastActivityMap(d);
  const recentActive = d.users
    .map((u) => ({ user: u, last: lastMap.get(u.id) }))
    .filter((x) => x.last)
    .sort((a, b) => new Date(b.last.iso) - new Date(a.last.iso)).slice(0, 8);
  const newLeads = d.leads ? d.leads.filter((l) => !l.is_handled).length : null;
  return `
    ${freeNoteHtml("כל הכלים בלוח הזה חינמיים. לא הופעל שום שירות בתשלום ולא נדרש כרטיס אשראי.")}
    <section class="stats-grid admin-stats" aria-label="נתוני האתר">
      ${adminStatCard(fmtNum(d.counts.profiles), "משתמשים רשומים")}
      ${adminStatCard(fmtNum(d.counts.threads), "דיונים")}
      ${adminStatCard(fmtNum(d.counts.posts), "תגובות")}
      ${adminStatCard(fmtNum(d.counts.articles), "מאמרים")}
      ${adminStatCard(fmtNum(d.counts.openReports), "דיווחים פתוחים")}
      ${adminStatCard(newLeads === null ? "לא זמין" : fmtNum(newLeads), "פניות חדשות",
        newLeads === null ? "יש להריץ את upgrade4.sql" : "")}
      ${adminStatCard(fmtNum(d.viewsSum.articles), "צפיות במאמרים")}
      ${adminStatCard(fmtNum(d.viewsSum.threads), "צפיות בדיונים")}
      ${adminStatCard(fmtNum(d.viewsSum.threadLikes), "סימוני מעניין בדיונים")}
      ${adminStatCard(views ? fmtNum(waClicks.length) : "לא זמין", "לחיצות וואטסאפ",
        views ? "מתוך הצפיות האחרונות שנטענו" : "יש להריץ את upgrade4.sql")}
    </section>

    <section class="admin-card">
      <div class="admin-card-head">
        <h3>פעילות לפי ימים</h3>
        <div class="tabs" role="group" aria-label="טווח ימים">
          <button type="button" class="btn btn-small ${adminRangeDays === 7 ? "" : "btn-ghost"}"
            data-admin-range="7">שבעה ימים</button>
          <button type="button" class="btn btn-small ${adminRangeDays === 30 ? "" : "btn-ghost"}"
            data-admin-range="30">שלושים יום</button>
        </div>
      </div>
      <div id="admin-activity-chart">${activityChartHtml(d, adminRangeDays)}</div>
      <p class="hint">הגרף בנוי מתאריכי היצירה האמיתיים של דיונים, תגובות ומשתמשים.</p>
    </section>

    <div class="admin-two">
      <section class="admin-card">
        <h3>מאמרים פופולריים</h3>
        ${popularArticles.length ? `<ol class="admin-rank-list">${popularArticles.map((a) => `
          <li data-search-text="${esc(a.title)}"><a href="#/blog/${esc(a.slug)}">${esc(a.title)}</a>
          <span>${fmtNum(a.views_count)} צפיות</span></li>`).join("")}</ol>`
          : `<div class="empty">עדיין אין מאמרים.</div>`}
      </section>
      <section class="admin-card">
        <h3>דיונים פופולריים</h3>
        ${popularThreads.length ? `<ol class="admin-rank-list">${popularThreads.map((t) => `
          <li data-search-text="${esc(t.title)}"><a href="#/thread/${t.id}">${esc(t.title)}</a>
          <span>${fmtNum(t.views_count)} צפיות · ${fmtNum(t.likes_count)} מעניין</span></li>`).join("")}</ol>`
          : `<div class="empty">עדיין אין דיונים.</div>`}
      </section>
    </div>

    <section class="admin-card">
      <h3>צפיות בעמודים</h3>
      ${views ? `
        <p>נטענו ${fmtNum(views.length)} צפיות אחרונות. מתוכן ${fmtNum(publicViews.length)} צפיות ציבוריות,
        ${fmtNum(adminViews.length)} צפיות במסכי הניהול שמסומנות בנפרד,
        ו ${fmtNum(waClicks.length)} לחיצות וואטסאפ.</p>
        <div class="admin-two">
          <div><h4>עמודים מובילים</h4>
            ${topPaths.length ? `<ol class="admin-rank-list">${topPaths.map(([path, count]) => `
              <li data-search-text="${esc(path)}"><span dir="ltr">${esc(path)}</span>
              <span>${fmtNum(count)} צפיות</span></li>`).join("")}</ol>`
              : `<div class="empty">עדיין לא נרשמו צפיות ציבוריות.</div>`}
          </div>
          <div><h4>צפיות אחרונות</h4>
            <div class="table-scroll"><table>
              <thead><tr><th>עמוד</th><th>זמן</th><th>מקור</th></tr></thead>
              <tbody>${views.slice(0, 15).map((v) => `<tr data-search-text="${esc(v.path || "")}">
                <td dir="ltr">${esc(v.path || "")}</td><td>${fmtDate(v.created_at)}</td>
                <td>${esc(excerpt(v.referrer || "כניסה ישירה", 60))}</td></tr>`).join("")}
              </tbody></table></div>
          </div>
        </div>`
        : upgradeNoteHtml("מעקב צפיות בעמודים ולחיצות וואטסאפ")}
    </section>

    <section class="admin-card">
      <h3>משתמשים פעילים לאחרונה</h3>
      <p class="hint">זו הערכה לפי הדיון או התגובה האחרונים שנטענו. אין באתר נוכחות בזמן אמת.</p>
      ${recentActive.length ? `<div class="member-list">${recentActive.map(({ user, last }) => `
        <a class="member-chip" href="#/user/${encodeURIComponent(user.username)}"
          data-search-text="${esc(displayName(user))}">
          ${avatarHtml(user, "avatar-small")} ${esc(displayName(user))}
          <small>${esc(last.kind)} · ${fmtDate(last.iso)}</small></a>`).join("")}</div>`
        : `<div class="empty">לא נמצאה פעילות תוכן אחרונה.</div>`}
    </section>

    <h3 class="section-title">דיווחים ממתינים (${fmtNum(openReports.length)})</h3>
    <div class="thread-list">${openReports.length ? openReports.map(reportCardHtml).join("")
      : `<div class="empty">אין דיווחים ממתינים. הקהילה רגועה.</div>`}</div>
    ${handledReports.length ? `
      <h3 class="section-title">דיווחים שטופלו לאחרונה</h3>
      <div class="thread-list">${handledReports.map(reportCardHtml).join("")}</div>` : ""}`;
}

function articleStatusLabel(a) {
  if (!a.is_published) return "טיוטה";
  if (a.publish_at && new Date(a.publish_at) > new Date()) return "מתוזמן";
  return "מפורסם";
}
function adminContentHtml(d) {
  const tagCounts = new Map();
  d.tagThreads.forEach((t) => (t.tags || []).forEach((tag) =>
    tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)));
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]);
  return `
    <section class="admin-card">
      <div class="admin-card-head">
        <h3>מאמרים (${fmtNum(d.articles.length)})</h3>
        <a class="btn btn-small" href="#/blog/new">מאמר חדש</a>
      </div>
      <label>חיפוש מאמר
        <input type="search" id="admin-article-search" placeholder="כותרת או כתובת מאמר"></label>
      <div class="table-scroll"><table>
        <thead><tr><th>כותרת</th><th>מצב</th><th>נוצר</th><th>מועד פרסום</th><th>צפיות</th><th>פעולות</th></tr></thead>
        <tbody id="admin-articles-body">
        ${d.articles.map((a) => `
          <tr data-article-row data-search-text="${esc(a.title + " " + a.slug)}">
            <td><a href="#/blog/${esc(a.slug)}">${esc(a.title)}</a></td>
            <td>${esc(articleStatusLabel(a))}</td>
            <td>${fmtDate(a.created_at)}</td>
            <td>${a.publish_at ? fmtDate(a.publish_at) : "מיידי"}</td>
            <td>${fmtNum(a.views_count)}</td>
            <td><div class="admin-row-actions">
              <a class="btn btn-ghost btn-small" href="#/blog/edit/${esc(a.slug)}">עריכה</a>
              <button type="button" class="btn btn-ghost btn-small"
                data-admin-article-duplicate="${a.id}">שכפול</button>
              <button type="button" class="btn btn-ghost btn-small"
                data-admin-article-toggle="${a.id}" data-val="${a.is_published}">
                ${a.is_published ? "העברה לטיוטה" : "פרסום"}</button>
              <button type="button" class="btn btn-ghost btn-small"
                data-admin-article-revisions="${a.id}">גרסאות</button>
              <button type="button" class="btn btn-danger btn-small"
                data-delete-article="${esc(a.slug)}">מחיקה</button>
            </div></td>
          </tr>`).join("") || `<tr><td colspan="6">עדיין אין מאמרים.</td></tr>`}
        </tbody></table></div>
      <p class="hint" id="admin-article-search-note" aria-live="polite"></p>
      <div id="admin-revisions-box" aria-live="polite"></div>
    </section>

    <section class="admin-card">
      <h3>תגיות מהדיונים</h3>
      ${tags.length ? `<div class="tags">${tags.map(([tag, count]) => `
        <a class="tag-chip" href="#/?tag=${encodeURIComponent(tag)}"
          data-search-text="${esc(tag)}">#${esc(tag)} · ${fmtNum(count)}</a>`).join("")}</div>
        <p class="hint">הספירה מבוססת על הדיונים האחרונים שנטענו למסך זה.</p>`
        : `<div class="empty">עדיין אין תגיות בדיונים שנטענו.</div>`}
    </section>

    <section class="admin-card">
      <h3>קטגוריות</h3>
      <div class="table-scroll"><table>
        <thead><tr><th>שם</th><th>כתובת</th><th>קטגוריית אב</th><th>תיאור</th><th>סדר</th><th>פעולות</th></tr></thead>
        <tbody>
        ${state.categories.filter((c) => c.id).map((c) => `
          <tr data-search-text="${esc(c.name + " " + c.slug)}">
            <td>${c.parent_id ? "↳ " : ""}${esc(c.name)}</td><td dir="ltr">${esc(c.slug)}</td>
            <td>${esc(state.categories.find((x) => Number(x.id) === Number(c.parent_id))?.name || "ראשית")}</td>
            <td>${esc(c.description || "ללא")}</td><td>${c.sort_order}</td>
            <td><div class="admin-row-actions">
              <button class="btn btn-ghost btn-small" data-action="admin-edit-category" data-id="${c.id}">עריכה</button>
              <button class="btn btn-danger btn-small" data-action="admin-delete-category" data-id="${c.id}">מחיקה</button>
            </div></td>
          </tr>`).join("")}
        </tbody></table></div>
      <form id="category-form" class="admin-form">
        <h4 id="cat-form-title">הוספת קטגוריה</h4>
        <input type="hidden" name="id">
        <div class="admin-form-grid">
          <label>שם הקטגוריה
            <input type="text" name="name" required minlength="2" maxlength="80"></label>
          <label>כתובת הקטגוריה <span class="hint">אנגלית קטנה ומספרים</span>
            <input type="text" name="slug" required pattern="[a-z0-9-]+" dir="ltr" placeholder="my-category"></label>
          <label>תיאור
            <input type="text" name="description" maxlength="300"></label>
          <label>סמל <span class="hint">תו אחד, למשל ☾</span>
            <input type="text" name="icon" maxlength="4"></label>
          <label>קטגוריית אב
            <select name="parent_id">
              <option value="">קטגוריה ראשית</option>
              ${topCategories().filter((c) => c.id).map((c) =>
                `<option value="${c.id}">${esc(c.name)}</option>`).join("")}
            </select></label>
          <label>סדר תצוגה
            <input type="text" name="sort_order" inputmode="numeric" value="0" dir="ltr"></label>
        </div>
        <div class="form-actions">
          <button class="btn" type="submit">שמירת קטגוריה</button>
          <button class="btn btn-ghost" type="button" id="cat-form-reset">ניקוי</button>
        </div>
      </form>
    </section>

    <section class="admin-card">
      <h3>דיונים אחרונים לפיקוח</h3>
      <div class="thread-list">${d.recentThreads.map(threadCard).join("") ||
        `<div class="empty">אין דיונים.</div>`}</div>
      <p class="hint">מחיקת דיונים ותגובות, נעילה ונעיצה נעשות מתוך עמוד הדיון עצמו.</p>
    </section>`;
}

async function saveArticleRevision(article) {
  if (!sb || !article?.id) return false;
  try {
    const { error } = await sb.from("article_revisions").insert({
      article_id: article.id,
      title: article.title,
      excerpt: article.excerpt || null,
      body: article.body,
      cover_image: article.cover_image || null,
      meta_title: article.meta_title || null,
      meta_description: article.meta_description || null,
      created_by: state.user?.id || null,
    });
    return !error;
  } catch { return false; }
}
async function articleRevisionsHtml(article) {
  const res = await safeQuery(sb.from("article_revisions").select("*")
    .eq("article_id", article.id).order("created_at", { ascending: false }).limit(50));
  if (res.error) return `<h3 class="section-title">היסטוריית גרסאות</h3>` +
    upgradeNoteHtml("היסטוריית גרסאות למאמרים");
  const rows = res.data || [];
  rows.forEach((row) => adminRevisionsCache.set(String(row.id), { revision: row, article }));
  if (!rows.length) {
    return `<h3 class="section-title">היסטוריית גרסאות של ${esc(article.title)}</h3>
      <div class="empty">עדיין אין גרסאות קודמות. מהעריכה הבאה הגרסה שלפני השינוי תישמר כאן.</div>`;
  }
  return `<h3 class="section-title">היסטוריית גרסאות של ${esc(article.title)}</h3>
    <div class="table-scroll"><table>
      <thead><tr><th>נשמרה</th><th>כותרת</th><th>תקציר</th><th>פעולה</th></tr></thead>
      <tbody>${rows.map((row) => `<tr data-search-text="${esc(row.title || "")}">
        <td>${fmtDate(row.created_at)}</td><td>${esc(row.title || "")}</td>
        <td>${esc(excerpt(row.excerpt || row.body || "", 100))}</td>
        <td><button type="button" class="btn btn-ghost btn-small"
          data-admin-revision-restore="${row.id}">שחזור גרסה זו</button></td></tr>`).join("")}
      </tbody></table></div>`;
}
function bindRevisionRestore(root, refresh) {
  root.querySelectorAll("[data-admin-revision-restore]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = adminRevisionsCache.get(String(btn.dataset.adminRevisionRestore));
      if (!item) { toast("הגרסה לא נמצאה, טענו שוב את ההיסטוריה", true); return; }
      if (!confirm("לשחזר את הגרסה הזו? הגרסה הנוכחית תישמר בהיסטוריה לפני השחזור.")) return;
      btn.disabled = true;
      await saveArticleRevision(item.article);
      const row = item.revision;
      const payload = {
        title: row.title,
        excerpt: row.excerpt || null,
        body: row.body,
        cover_image: row.cover_image || null,
      };
      let { error } = await sb.from("articles")
        .update({ ...payload, meta_title: row.meta_title || null,
          meta_description: row.meta_description || null })
        .eq("id", item.article.id);
      if (error && /meta_title|meta_description|column|schema cache/i.test(error.message || "")) {
        ({ error } = await sb.from("articles").update(payload).eq("id", item.article.id));
      }
      btn.disabled = false;
      if (error) { toast(errText(error), true); return; }
      await logActivity("שחזור גרסת מאמר", "article", item.article.id,
        { revision_id: row.id, slug: item.article.slug });
      toast("הגרסה שוחזרה");
      if (refresh) refresh();
    });
  });
}

const ADMIN_STATIC_PAGES = [
  { label: "דף הבית", path: "", hash: "#/" },
  { label: "אנציקלופדיית הקלפים", path: "cards/", hash: "#/cards" },
  { label: "קטגוריות הפורום", path: "categories/", hash: "#/" },
  { label: "בלוג המאמרים", path: "blog/", hash: "#/blog" },
  { label: "מחשבון נומרולוגיה", path: "numerology.html", hash: "#/numerology" },
  { label: "אודות משה זוהר", path: "about.html", hash: "#/contact" },
  { label: "הורוסקופ אונליין", path: "horoscope.html", hash: "#/horoscope" },
  { label: "מפה אסטרולוגית אישית", path: "birth-chart.html", hash: "#/birth-chart" },
  { label: "טארוט SOS", path: "tarot-sos.html", hash: "#/tarot-sos" },
  { label: "עיסוי אנרגטי לנשים בלבד", path: "energy-massage.html", hash: "#/energy-massage" },
  { label: "פודקאסים", path: "podcasts.html", hash: "#/podcasts" },
];
function seoRecommendations(d) {
  const items = [];
  d.articles.filter((a) => a.is_published).forEach((a) => {
    if (!a.cover_image) items.push({ article: a, text: "חסרה תמונת כיסוי" });
    if (String(a.excerpt || "").trim().length < 80) {
      items.push({ article: a, text: "התקציר קצר משמונים תווים" });
    }
    if (!a.meta_title) items.push({ article: a, text: "חסרה כותרת חיפוש" });
    if (!a.meta_description) items.push({ article: a, text: "חסר תיאור חיפוש" });
    if (Date.now() - new Date(a.updated_at || a.created_at).getTime() > 90 * 86400000) {
      items.push({ article: a, text: "המאמר לא עודכן מעל תשעים יום" });
    }
  });
  return items;
}
function adminSeoHtml(d) {
  const recs = seoRecommendations(d);
  return `
    ${freeNoteHtml("כל כלי החיפוש כאן חינמיים. לא הופעל שירות בתשלום, בלי מנוי ובלי כרטיס אשראי.")}
    <section class="admin-card">
      <h3>עמודים סטטיים ידועים</h3>
      <div class="table-scroll"><table>
        <thead><tr><th>עמוד</th><th>כתובת</th><th>פתיחה</th></tr></thead>
        <tbody>${ADMIN_STATIC_PAGES.map((page) => `<tr data-search-text="${esc(page.label)}">
          <td>${esc(page.label)}</td><td dir="ltr">${esc(page.path || "index.html")}</td>
          <td><a class="btn btn-ghost btn-small" href="${esc(page.path || "./")}"
            target="_blank" rel="noopener">פתיחת העמוד</a>
            <a class="btn btn-ghost btn-small" href="${esc(page.hash)}">בתוך האתר</a></td></tr>`).join("")}
        </tbody></table></div>
      <div class="actions">
        <a class="btn btn-ghost btn-small" href="sitemap.xml" target="_blank" rel="noopener">מפת האתר</a>
        <a class="btn btn-ghost btn-small" href="robots.txt" target="_blank" rel="noopener">קובץ הרובוטים</a>
        <a class="btn btn-ghost btn-small" href="llms.txt" target="_blank" rel="noopener">קובץ מידע לכלי בינה</a>
      </div>
    </section>

    <section class="admin-card">
      <h3>מאמרים וכותרות חיפוש</h3>
      <div class="table-scroll"><table>
        <thead><tr><th>מאמר</th><th>כותרת חיפוש</th><th>תיאור חיפוש</th><th>תמונה</th><th>עריכה</th></tr></thead>
        <tbody>${d.articles.map((a) => `<tr data-search-text="${esc(a.title)}">
          <td><a href="#/blog/${esc(a.slug)}">${esc(a.title)}</a><br>
            <small>${esc(articleStatusLabel(a))}</small></td>
          <td>${a.meta_title ? esc(a.meta_title) : "חסרה, תשמש כותרת המאמר"}</td>
          <td>${a.meta_description ? esc(excerpt(a.meta_description, 120)) : "חסר, ישמש התקציר"}</td>
          <td>${a.cover_image ? "יש תמונה" : "אין תמונה"}</td>
          <td><a class="btn btn-ghost btn-small" href="#/blog/edit/${esc(a.slug)}">עריכה</a></td>
        </tr>`).join("") || `<tr><td colspan="5">עדיין אין מאמרים.</td></tr>`}
        </tbody></table></div>
    </section>

    <section class="admin-card">
      <h3>המלצות מהנתונים</h3>
      ${recs.length ? `<ul class="admin-simple-list">${recs.slice(0, 60).map((item) => `
        <li data-search-text="${esc(item.article.title + " " + item.text)}">
          <a href="#/blog/edit/${esc(item.article.slug)}">${esc(item.article.title)}</a>
          <span>${esc(item.text)}</span></li>`).join("")}</ul>`
        : `<div class="empty">לא נמצאו חוסרים במאמרים המפורסמים לפי הבדיקות כאן.</div>`}
    </section>

    <section class="admin-card">
      <h3>בדיקת קישורים פנימיים</h3>
      <p>הבדיקה פונה מהדפדפן לכתובות הפנימיות הידועות ולעמודי המאמרים המפורסמים,
      ומציגה את התשובה האמיתית שהתקבלה.</p>
      <button type="button" class="btn btn-small" id="admin-seo-check">הפעלת בדיקת קישורים</button>
      <div id="admin-seo-results" aria-live="polite"></div>
    </section>

    <section class="admin-card">
      <h3>כלים חינמיים של גוגל</h3>
      <p><a href="https://search.google.com/search-console" target="_blank" rel="noopener">Search Console</a>
      הוא כלי חינמי של גוגל שמראה הופעות בחיפוש, לחיצות ושאילתות שהביאו מבקרים.
      זו גם החלופה החינמית למעקב אחרי מיקומי מילות מפתח.</p>
      <p><a href="https://analytics.google.com/" target="_blank" rel="noopener">Analytics</a>
      הוא כלי חינמי של גוגל למדידת ביקורים. הקישור כאן בלבד, קוד מדידה של Analytics
      אינו מותקן באתר כרגע, ובינתיים מעקב הצפיות הפנימי החינמי מופיע במסך הסקירה.</p>
      <p>הפניות קבועות מסוג 301 דורשות שליטה בשרת, ובאחסון Pages אי אפשר להגדיר אותן.
      החלופה החינמית היא עמוד הפניה רגיל ב HTML כשצריך להעביר כתובת ישנה לחדשה.
      מעקב מיקומי מילות מפתח בשירות חיצוני בתשלום אינו מופעל כאן.</p>
    </section>`;
}

function adminUsersHtml(d) {
  const lastMap = userLastActivityMap(d);
  const admins = d.users.filter((u) => u.role === "admin").length;
  const banned = d.users.filter((u) => u.is_banned).length;
  const weekAgo = Date.now() - 7 * 86400000;
  const newWeek = d.users.filter((u) => new Date(u.created_at).getTime() >= weekAgo).length;
  return `
    <section class="stats-grid admin-stats">
      ${adminStatCard(fmtNum(d.counts.profiles), "משתמשים רשומים")}
      ${adminStatCard(fmtNum(admins), "מנהלים", "מתוך המשתמשים שנטענו")}
      ${adminStatCard(fmtNum(banned), "חסומים", "מתוך המשתמשים שנטענו")}
      ${adminStatCard(fmtNum(newWeek), "חדשים השבוע", "מתוך המשתמשים שנטענו")}
    </section>
    <section class="admin-card">
      <label>חיפוש משתמש
        <input type="search" id="admin-user-search" placeholder="כינוי או שם תצוגה"></label>
      <div class="table-scroll"><table>
        <thead><tr><th>כינוי</th><th>שם תצוגה</th><th>תפקיד</th><th>סטטוס</th>
        <th>הצטרף</th><th>פעילות אחרונה</th><th>פעולות</th></tr></thead>
        <tbody id="admin-users-body">
        ${d.users.map((u) => {
          const last = lastMap.get(u.id);
          return `<tr data-user-row data-search-text="${esc(u.username + " " + (u.display_name || ""))}">
          <td><span class="author-line">${avatarHtml(u, "avatar-small")}
            <a href="#/user/${encodeURIComponent(u.username)}">${esc(u.username)}</a></span></td>
          <td>${esc(u.display_name || "ללא")}</td>
          <td>${u.role === "admin" ? `<span class="tag-admin">מנהל</span>` : "משתמש"}</td>
          <td>${u.is_banned ? `<span class="tag-blocked">חסום</span>` : "פעיל"}</td>
          <td>${fmtDate(u.created_at)}</td>
          <td>${last ? `${esc(last.kind)} · ${fmtDate(last.iso)}` : "לא נמצאה בתוכן שנטען"}</td>
          <td>${u.id === state.user.id ? `<span class="hint">זה אתם</span>` : `
            <div class="admin-row-actions">
            <button class="btn btn-ghost btn-small" data-action="admin-toggle-block" data-id="${u.id}" data-val="${u.is_banned}">
              ${u.is_banned ? "ביטול חסימה" : "חסימה"}</button>
            <button class="btn btn-ghost btn-small" data-action="admin-toggle-role" data-id="${u.id}" data-val="${u.role}">
              ${u.role === "admin" ? "הסרת ניהול" : "הפיכה למנהל"}</button>
            </div>`}</td>
        </tr>`;
        }).join("")}
        </tbody></table></div>
      <p class="hint" id="admin-user-search-note" aria-live="polite"></p>
      <p class="hint">פעילות אחרונה מחושבת מהדיונים והתגובות האחרונים שנטענו, לא מנוכחות בזמן אמת.
      פעולות חסימה ושינוי תפקיד נרשמות ביומן הפעילות כשהטבלה קיימת.</p>
    </section>`;
}

function activityRowsHtml(rows, users) {
  if (!rows) return upgradeNoteHtml("יומן פעילות מנהלים");
  if (!rows.length) return `<div class="empty">עדיין לא נרשמו פעולות ביומן.</div>`;
  const names = new Map((users || []).map((u) => [u.id, displayName(u)]));
  return `<div class="table-scroll"><table>
    <thead><tr><th>זמן</th><th>מי</th><th>פעולה</th><th>על מה</th><th>פרטים</th></tr></thead>
    <tbody>${rows.map((row) => {
      let details = row.details;
      if (details && typeof details === "object") details = JSON.stringify(details);
      return `<tr data-search-text="${esc(row.action || "")}">
        <td>${fmtDate(row.created_at)}</td>
        <td>${esc(names.get(row.actor_id) || "מנהל")}</td>
        <td>${esc(row.action || "")}</td>
        <td>${esc(row.entity_type || "")}${row.entity_id ? ` · ${esc(row.entity_id)}` : ""}</td>
        <td>${esc(excerpt(details || "", 140))}</td></tr>`;
    }).join("")}</tbody></table></div>`;
}

function adminSecurityHtml(d) {
  return `
    ${freeNoteHtml("הגיבוי והבדיקות כאן חינמיים וידניים. לא הופעל שירות גיבוי בתשלום.")}
    <section class="admin-card">
      <h3>מצב ההגנות</h3>
      <p>הרשאות מנהל נאכפות בצד השרת במסד הנתונים, לא רק במסך הזה.
      משתמש רגיל לא יכול להפוך את עצמו למנהל, למחוק תוכן של אחרים,
      לנעוץ דיונים או לזייף מוני צפיות ותגובות. חסומים לא כותבים,
      הודעות פרטיות נראות רק למשתתפים, ופניות ויומן נראים רק למנהל.
      אין אבטחה מוחלטת באף אתר, ולכן הצעדים האישיים למטה חשובים לא פחות מהקוד.</p>
      <button type="button" class="btn btn-small" id="admin-security-check">הפעלת בדיקת אבטחה</button>
      <div id="admin-security-results" aria-live="polite"></div>
      <p class="hint">הבדיקה סופרת מנהלים, חסומים, משתמשים חדשים ופעילות חריגה בשעה האחרונה,
      ובודקת שהאתר נטען בחיבור מאובטח ועם מדיניות תוכן מגבילה.</p>
    </section>

    <section class="admin-card">
      <h3>צעדים שרק בעל האתר יכול לעשות</h3>
      <p>אלה הצעדים הקריטיים נגד השתלטות, והם חינמיים. בלי אימות דו שלבי,
      סיסמה אחת שדלפה יכולה לפתוח את כל הפורום.</p>
      <ol>
        <li>אימות דו שלבי בחשבון GitHub, עם אפליקציית אימות בטלפון ושמירת קודי הגיבוי במקום בטוח.</li>
        <li>אימות דו שלבי בחשבון Supabase, באותה דרך.</li>
        <li>סיסמה ארוכה וייחודית לכל חשבון, לא אותה סיסמה בכמה מקומות.</li>
        <li>בהגדרות ההתחברות של Supabase: הפעלת אישור אימייל בהרשמה, הגבלת קצב ניסיונות,
        וכתובות הפניה אחרי התחברות רק לכתובת הפורום.</li>
        <li>בדיקה מדי פעם בלשונית המשתמשים שאין מנהל נוסף שלא מוכר לכם.</li>
      </ol>
      <div class="actions">
        <a class="btn btn-ghost btn-small" href="https://github.com/settings/security"
          target="_blank" rel="noopener">הגדרות אבטחה ב GitHub</a>
        <a class="btn btn-ghost btn-small" href="https://supabase.com/dashboard/account/security"
          target="_blank" rel="noopener">הגדרות אבטחה ב Supabase</a>
      </div>
    </section>
    <section class="admin-card">
      <h3>ייצוא גיבוי מלא</h3>
      <p>הקובץ כולל את הטבלאות הנגישות למנהל: משתמשים, קטגוריות, דיונים, תגובות,
      מאמרים, דיווחים, סקרים, הגדרות אתר, פניות, יומן פעילות וצפיות אחרונות.
      טבלה שעדיין לא קיימת תסומן בקובץ עם הודעת שגיאה במקום לעצור את הייצוא.</p>
      <button class="btn btn-small" data-action="admin-export">ייצוא גיבוי נתונים כקובץ JSON</button>
    </section>

    <section class="admin-card">
      <h3>בדיקת תקינות</h3>
      <p>הבדיקה סופרת שורות בטבלאות המרכזיות ובודקת גישה לאחסון התמונות, ומציגה תוצאה אמיתית לכל חלק.</p>
      <button type="button" class="btn btn-small" id="admin-integrity-check">הפעלת בדיקת תקינות</button>
      <div id="admin-integrity-results" aria-live="polite"></div>
    </section>

    <section class="admin-card">
      <h3>יומן פעילות מנהלים</h3>
      ${activityRowsHtml(d.activity ? d.activity.slice(0, 30) : null, d.users)}
    </section>

    <section class="admin-card">
      <h3>אימות דו שלבי לחשבון Supabase</h3>
      <p>אימות דו שלבי מוסיף קוד מהטלפון בנוסף לסיסמה כשנכנסים ללוח הבקרה של Supabase,
      והוא חינמי. ההפעלה נעשית בחשבון האישי בלוח הבקרה, לא מתוך האתר.</p>
      <a class="btn btn-ghost btn-small" href="https://supabase.com/dashboard/account/security"
        target="_blank" rel="noopener">פתיחת הגדרות האבטחה ב Supabase</a>
      <p>גיבוי אוטומטי ושחזור בלחיצה אינם מופעלים מהדשבורד הזה.
      החלופה החינמית היא ייצוא ידני קבוע מהמסך הזה ושמירת הקובץ במקום בטוח.
      שחזור מקובץ דורש ייבוא ידני וזהיר ב Supabase, לכן כדאי לשמור כמה עותקים מתאריכים שונים.</p>
    </section>`;
}

async function loadMediaFiles(force = false) {
  if (adminMediaCache && !force) return adminMediaCache;
  const root = await sb.storage.from(IMAGE_BUCKET).list("", {
    limit: 200, sortBy: { column: "created_at", order: "desc" },
  });
  if (root.error) throw root.error;
  const entries = root.data || [];
  const files = [];
  const folders = [];
  entries.forEach((entry) => {
    if (entry.id || entry.metadata) files.push({ ...entry, path: entry.name });
    else folders.push(entry.name);
  });
  for (const folder of folders.slice(0, 40)) {
    try {
      const res = await sb.storage.from(IMAGE_BUCKET).list(folder, {
        limit: 200, sortBy: { column: "created_at", order: "desc" },
      });
      (res.data || []).forEach((entry) => {
        if (entry.id || entry.metadata) {
          files.push({ ...entry, path: `${folder}/${entry.name}` });
        }
      });
    } catch { /* תיקייה אחת שלא נטענה לא עוצרת את השאר */ }
  }
  files.sort((a, b) => new Date(b.created_at || b.updated_at || 0) -
    new Date(a.created_at || a.updated_at || 0));
  adminMediaCache = files;
  return files;
}
function mediaListHtml(files) {
  if (!files.length) return `<div class="empty">לא נמצאו קבצים באחסון התמונות.</div>`;
  return `<div class="admin-media-grid">${files.map((file) => {
    const { data } = sb.storage.from(IMAGE_BUCKET).getPublicUrl(file.path);
    const size = file.metadata?.size;
    const when = file.updated_at || file.created_at;
    return `<article class="admin-media-card" data-media-row
      data-search-text="${esc(file.path)}">
      <a href="${esc(data.publicUrl)}" target="_blank" rel="noopener">
        <img src="${esc(data.publicUrl)}" alt="תמונה מהמדיה ${esc(file.name)}" loading="lazy"></a>
      <strong dir="ltr">${esc(file.path)}</strong>
      <small>${esc(fmtBytes(size))}${when ? ` · ${fmtDate(when)}` : ""}</small>
      <div class="admin-row-actions">
        <a class="btn btn-ghost btn-small" href="${esc(data.publicUrl)}"
          target="_blank" rel="noopener">קישור ציבורי</a>
        <button type="button" class="btn btn-danger btn-small"
          data-admin-media-delete="${esc(file.path)}">מחיקה</button>
      </div>
    </article>`;
  }).join("")}</div>`;
}
function adminMediaHtml() {
  return `
    <section class="admin-card">
      <h3>העלאת תמונה עם דחיסה</h3>
      <p>התמונה מוקטנת בדפדפן לרוחב מרבי של 1600 פיקסלים ונדחסת לפני ההעלאה,
      כך שהאחסון החינמי נשמר. קובץ GIF מועלה כמו שהוא כדי לא לאבד תנועה.</p>
      <form id="admin-media-form" class="admin-form">
        <label>בחירת תמונה
          <input type="file" name="media_file" required
            accept="image/jpeg,image/png,image/webp,image/gif"></label>
        <div class="form-actions">
          <button class="btn btn-small" type="submit">דחיסה והעלאה</button>
        </div>
        <p class="hint" id="admin-media-status" aria-live="polite"></p>
      </form>
    </section>
    <section class="admin-card">
      <div class="admin-card-head">
        <h3>קבצים באחסון התמונות</h3>
        <button type="button" class="btn btn-ghost btn-small" id="admin-media-refresh">רענון רשימה</button>
      </div>
      <label>חיפוש קובץ
        <input type="search" id="admin-media-search" placeholder="שם קובץ או תיקייה"></label>
      <div id="admin-media-list"><div class="loading">טוען קבצים…</div></div>
    </section>`;
}
async function compressImageFile(file) {
  if (file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bitmap.width);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  if (bitmap.close) bitmap.close();
  const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.82));
  let blob = await toBlob("image/webp");
  let ext = "webp";
  if (!blob || blob.type !== "image/webp") {
    blob = await toBlob("image/jpeg");
    ext = "jpg";
  }
  if (!blob) throw new Error("דחיסת התמונה נכשלה");
  const base = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 40) || "image";
  return new File([blob], `${base}.${ext}`, { type: blob.type });
}

function settingsFormNote() {
  return state.settingsAvailable === false
    ? upgradeNoteHtml("שמירת הגדרות האתר")
    : `<p class="hint">ההגדרות נטענו מהמסד ויישמרו בו. השינוי נראה באתר מיד אחרי השמירה.</p>`;
}
function adminMarketingHtml(d) {
  const waClicks = d.pageViews
    ? d.pageViews.filter((v) => v.path === "#/event/whatsapp") : null;
  return `
    ${freeNoteHtml("השיווק כאן חינמי לגמרי: חלון קופץ, באנר הודעה ומעקב לחיצות פנימי, בלי שירות בתשלום.")}
    <section class="admin-card">
      <h3>חלון קופץ ובאנר הודעה</h3>
      ${settingsFormNote()}
      <form id="admin-marketing-form" class="admin-form">
        <label class="check-label">
          <input type="checkbox" name="promo_enabled" ${settingBool("promo_enabled") ? "checked" : ""}>
          החלון הקופץ מופעל, פעם בכניסה ופעם לפני יציאה, מקסימום פעמיים בביקור</label>
        <div class="admin-form-grid">
          <label>מחיר בשקלים
            <input type="number" name="promo_price" min="0" max="100000" step="1"
              value="${esc(setting("promo_price"))}"></label>
          <label>השהיה בשניות לפני ההופעה הראשונה
            <input type="number" name="promo_delay_seconds" min="0" max="600" step="1"
              value="${esc(setting("promo_delay_seconds"))}"></label>
          <label>כותרת החלון
            <input type="text" name="promo_title" maxlength="120"
              value="${esc(setting("promo_title"))}"></label>
          <label>הודעת וואטסאפ מוכנה
            <input type="text" name="promo_whatsapp_message" maxlength="300"
              value="${esc(setting("promo_whatsapp_message"))}"></label>
        </div>
        <label>טקסט החלון
          <textarea name="promo_text" rows="3" maxlength="600">${esc(setting("promo_text"))}</textarea></label>
        <label class="check-label">
          <input type="checkbox" name="announcement_enabled"
            ${settingBool("announcement_enabled") ? "checked" : ""}>
          באנר הודעה בראש האתר מופעל</label>
        <label>טקסט הבאנר
          <input type="text" name="announcement_text" maxlength="240"
            value="${esc(setting("announcement_text"))}"
            placeholder="למשל: השבוע פתיחה ממוקדת במחיר מיוחד"></label>
        <div class="form-actions">
          <button class="btn btn-small" type="submit">שמירת הגדרות שיווק</button>
          <button class="btn btn-ghost btn-small" type="button" id="admin-promo-preview">תצוגת החלון עכשיו</button>
        </div>
      </form>
    </section>
    <section class="admin-card">
      <h3>לחיצות וואטסאפ</h3>
      ${waClicks ? `
        <p>נרשמו ${fmtNum(waClicks.length)} לחיצות וואטסאפ בצפיות האחרונות שנטענו.
        הלחיצה נרשמת בלי מידע אישי, רק העמוד שממנו לחצו.</p>
        ${waClicks.length ? `<div class="table-scroll"><table>
          <thead><tr><th>זמן</th><th>מהעמוד</th></tr></thead>
          <tbody>${waClicks.slice(0, 20).map((v) => `<tr>
            <td>${fmtDate(v.created_at)}</td><td dir="ltr">${esc(v.referrer || "")}</td></tr>`).join("")}
          </tbody></table></div>` : `<div class="empty">עדיין לא נרשמו לחיצות.</div>`}`
        : upgradeNoteHtml("מעקב לחיצות וואטסאפ")}
    </section>`;
}

function adminContactLeadsHtml(d) {
  if (!d.leads) {
    return `<section class="admin-card"><h3>פניות מטופס יצירת הקשר</h3>
      ${upgradeNoteHtml("שמירת פניות מטופס יצירת הקשר וצפייה בהן כאן")}
      <p>בינתיים טופס יצירת הקשר ממשיך לשלוח את הפניות באימייל כמו היום.</p></section>`;
  }
  const open = d.leads.filter((l) => !l.is_handled).length;
  return `
    <section class="admin-card">
      <div class="admin-card-head">
        <h3>פניות (${fmtNum(d.leads.length)}) · חדשות ${fmtNum(open)}</h3>
        <button type="button" class="btn btn-ghost btn-small" id="admin-leads-csv">ייצוא CSV</button>
      </div>
      <label>חיפוש פנייה
        <input type="search" id="admin-lead-search" placeholder="שם, טלפון או תוכן"></label>
      <div class="table-scroll"><table>
        <thead><tr><th>זמן</th><th>שם</th><th>טלפון</th><th>הודעה</th><th>מצב</th><th>פעולות</th></tr></thead>
        <tbody>${d.leads.map((lead) => {
          const phoneDigits = String(lead.phone || "").replace(/\D/g, "");
          const isMobile = /^05\d{8}$/.test(phoneDigits) || /^9725\d{8}$/.test(phoneDigits);
          const wa = "https://wa.me/" + normalizeWhatsapp(lead.phone);
          return `<tr data-lead-row data-search-text="${esc(lead.full_name + " " + lead.phone + " " + lead.message)}">
          <td>${fmtDate(lead.created_at)}</td>
          <td>${esc(lead.full_name)}</td>
          <td dir="ltr">${esc(lead.phone)}</td>
          <td>${esc(excerpt(lead.message, 220))}</td>
          <td>${lead.is_handled ? "טופלה" : "חדשה"}</td>
          <td><div class="admin-row-actions">
            ${isMobile ? `<a class="btn btn-ghost btn-small" href="${esc(wa)}" target="_blank" rel="noopener">וואטסאפ</a>` : ""}
            <a class="btn btn-ghost btn-small" href="tel:${esc(String(lead.phone).replace(/[^\d+]/g, ""))}">חיוג</a>
            <button type="button" class="btn btn-ghost btn-small"
              data-admin-lead-toggle="${lead.id}" data-val="${lead.is_handled}">
              ${lead.is_handled ? "סימון כלא טופלה" : "סימון כטופלה"}</button>
            <button type="button" class="btn btn-danger btn-small"
              data-admin-lead-delete="${lead.id}">מחיקה</button>
          </div></td></tr>`;
        }).join("") || `<tr><td colspan="6">עדיין אין פניות שמורות.</td></tr>`}
        </tbody></table></div>
    </section>`;
}


function adminPrivacyRequestsHtml(d) {
  if (!d.privacyRequests) return `<section class="admin-card"><h3>בקשות פרטיות</h3>
    <div class="admin-upgrade" role="note"><strong>יש להריץ את upgrade6.sql</strong>
    <span>טבלת בקשות הפרטיות תופעל אחרי הרצת הקובץ ב Supabase. בינתיים בקשות מהפרופיל נשמרות כפניות קשר אם אפשר, ואפשר לקבלן גם בדואר האלקטרוני ובוואטסאפ.</span></div></section>`;
  const labels = { access:"עיון", correction:"תיקון", deletion:"מחיקת מידע", account_deletion:"מחיקת חשבון", objection:"התנגדות", marketing_opt_out:"ביטול שיווק" };
  return `<section class="admin-card"><div class="admin-card-head"><h3>בקשות פרטיות (${fmtNum(d.privacyRequests.length)})</h3></div>
    <div class="table-scroll"><table><thead><tr><th>זמן</th><th>סוג</th><th>שם ודואר</th><th>פרטים</th><th>מצב</th><th>פעולות</th></tr></thead>
    <tbody>${d.privacyRequests.map((r) => `<tr><td>${fmtDate(r.created_at)}</td><td>${esc(labels[r.request_type] || r.request_type)}</td>
      <td>${esc(r.full_name || "")}<br><span dir="ltr">${esc(r.email || "")}</span></td><td>${esc(excerpt(r.details || "",220))}</td>
      <td>${esc(r.status || "open")}</td><td><div class="admin-row-actions">
      <button type="button" class="btn btn-ghost btn-small" data-privacy-status="${r.id}" data-val="${r.status === "done" ? "open" : "done"}">${r.status === "done" ? "פתיחה מחדש" : "סימון כטופלה"}</button>
      <button type="button" class="btn btn-danger btn-small" data-privacy-delete="${r.id}">מחיקה</button></div></td></tr>`).join("") || `<tr><td colspan="6">אין בקשות פרטיות.</td></tr>`}
    </tbody></table></div></section>`;
}
function adminLeadsHtml(d) { return adminContactLeadsHtml(d) + adminPrivacyRequestsHtml(d); }

function adminActivityHtml(d) {
  const oldArticles = d.articles.filter((a) =>
    Date.now() - new Date(a.updated_at || a.created_at).getTime() > 90 * 86400000);
  return `
    <section class="admin-card">
      <h3>המלצות מהנתונים</h3>
      ${recommendationsHtml(d)}
    </section>
    <section class="admin-card">
      <h3>יומן פעילות מנהלים</h3>
      ${activityRowsHtml(d.activity, d.users)}
    </section>
    <div class="admin-two">
      <section class="admin-card">
        <h3>תוכן אחרון</h3>
        <ul class="admin-simple-list">
          ${d.recentThreads.slice(0, 8).map((t) => `<li data-search-text="${esc(t.title)}">
            <a href="#/thread/${t.id}">${esc(t.title)}</a>
            <span>דיון · ${fmtDate(t.created_at)}</span></li>`).join("")}
          ${d.articles.slice(0, 8).map((a) => `<li data-search-text="${esc(a.title)}">
            <a href="#/blog/${esc(a.slug)}">${esc(a.title)}</a>
            <span>מאמר · ${fmtDate(a.created_at)}</span></li>`).join("")}
          ${d.recentPosts.slice(0, 8).map((p) => `<li data-search-text="${esc(excerpt(p.body, 80))}">
            <a href="#/thread/${p.thread_id}">${esc(excerpt(p.body, 80))}</a>
            <span>תגובה · ${fmtDate(p.created_at)}</span></li>`).join("")}
        </ul>
      </section>
      <section class="admin-card">
        <h3>מאמרים ישנים</h3>
        ${oldArticles.length ? `<ul class="admin-simple-list">${oldArticles.map((a) => `
          <li data-search-text="${esc(a.title)}">
            <a href="#/blog/edit/${esc(a.slug)}">${esc(a.title)}</a>
            <span>עודכן ${fmtDate(a.updated_at || a.created_at)}</span></li>`).join("")}</ul>`
          : `<div class="empty">אין מאמרים שלא עודכנו מעל תשעים יום.</div>`}
      </section>
    </div>`;
}

function adminPerformanceHtml() {
  const pageSpeed = "https://pagespeed.web.dev/analysis?url=" + encodeURIComponent(SITE_URL);
  return `
    ${freeNoteHtml("מדידת הביצועים כאן חינמית ומקומית מהדפדפן. לא הופעל שירות ניטור בתשלום.")}
    <section class="admin-card">
      <h3>מדידת עמודים מרכזיים</h3>
      <p>המדידה פונה מהדפדפן הנוכחי לעמודים המרכזיים ומציגה זמן תגובה וגודל אמיתיים.
      התוצאה תלויה בחיבור שלכם באותו רגע.</p>
      <button type="button" class="btn btn-small" id="admin-perf-check">הפעלת מדידה</button>
      <div id="admin-perf-results" aria-live="polite"></div>
    </section>
    <section class="admin-card">
      <h3>תמונות כבדות במדיה</h3>
      <div id="admin-heavy-media"><div class="loading">טוען רשימת מדיה…</div></div>
    </section>
    <section class="admin-card">
      <h3>בדיקה חינמית של גוגל</h3>
      <p>PageSpeed Insights הוא כלי חינמי של גוגל לבדיקת מהירות וחוויית משתמש.</p>
      <a class="btn btn-ghost btn-small" href="${esc(pageSpeed)}" target="_blank" rel="noopener">
        פתיחת PageSpeed Insights לאתר</a>
    </section>`;
}

const ADMIN_STOP_WORDS = new Set(["של", "את", "על", "עם", "הוא", "היא", "זה", "זו", "מה", "איך",
  "למה", "כדי", "גם", "או", "אם", "לא", "כן", "בין", "אחרי", "לפני", "כל", "יש", "אין",
  "מאמר", "טארוט", "קלף", "קלפי", "משה", "זוהר"]);
function significantWords(text) {
  return new Set(String(text || "").toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/)
    .map((w) => w.trim()).filter((w) => w.length >= 3 && !ADMIN_STOP_WORDS.has(w)));
}
function wordSimilarity(a, b) {
  const left = significantWords(a);
  const right = significantWords(b);
  if (!left.size || !right.size) return 0;
  const shared = [...left].filter((w) => right.has(w)).length;
  return shared / Math.max(left.size, right.size);
}
function duplicatePairs(d) {
  const pairs = [];
  for (let i = 0; i < d.articles.length; i++) {
    for (let j = i + 1; j < d.articles.length; j++) {
      const score = wordSimilarity(d.articles[i].title, d.articles[j].title);
      if (score >= 0.35) pairs.push({ a: d.articles[i], b: d.articles[j], score });
    }
  }
  return pairs.sort((x, y) => y.score - x.score).slice(0, 20);
}
function internalLinkSuggestions(d) {
  const suggestions = [];
  for (let i = 0; i < d.articles.length; i++) {
    for (let j = 0; j < d.articles.length; j++) {
      if (i === j) continue;
      const from = d.articles[i];
      const to = d.articles[j];
      if (!from.is_published || !to.is_published) continue;
      if (String(from.body || "").includes(to.slug)) continue;
      const fromWords = significantWords(from.title + " " + (from.excerpt || ""));
      const toWords = significantWords(to.title + " " + (to.excerpt || ""));
      const shared = [...fromWords].filter((w) => toWords.has(w));
      if (shared.length >= 2) suggestions.push({ from, to, shared });
    }
  }
  return suggestions.sort((a, b) => b.shared.length - a.shared.length).slice(0, 20);
}
function monthlyReportText(d) {
  const in30 = (rows) => rows.length;
  const lines = [
    `דוח חודשי של ${siteName()}`,
    `הופק בתאריך ${new Date().toLocaleDateString("he-IL")}`,
    "",
    `משתמשים רשומים: ${d.counts.profiles}`,
    `דיונים: ${d.counts.threads}`,
    `תגובות: ${d.counts.posts}`,
    `מאמרים: ${d.counts.articles}`,
    `דיווחים פתוחים: ${d.counts.openReports}`,
    `צפיות במאמרים: ${d.viewsSum.articles}`,
    `צפיות בדיונים: ${d.viewsSum.threads}`,
    "",
    "פעילות בשלושים הימים האחרונים לפי תאריך יצירה:",
    `דיונים חדשים: ${in30(d.dates.threads)}`,
    `תגובות חדשות: ${in30(d.dates.posts)}`,
    `משתמשים חדשים: ${in30(d.dates.profiles)}`,
    `מאמרים חדשים: ${in30(d.dates.articles)}`,
    "",
    d.pageViews
      ? `צפיות בעמודים בצפיות האחרונות שנטענו: ${d.pageViews.length}`
      : "מעקב צפיות בעמודים עדיין לא פעיל, יש להריץ את upgrade4.sql",
    d.pageViews
      ? `לחיצות וואטסאפ בצפיות האחרונות שנטענו: ${d.pageViews.filter((v) => v.path === "#/event/whatsapp").length}`
      : "מעקב לחיצות וואטסאפ עדיין לא פעיל, יש להריץ את upgrade4.sql",
    d.leads
      ? `פניות שמורות: ${d.leads.length}, מהן חדשות: ${d.leads.filter((l) => !l.is_handled).length}`
      : "פניות שמורות עדיין לא פעילות, יש להריץ את upgrade4.sql",
    "",
    "מאמרים מובילים לפי צפיות:",
    ...[...d.articles].sort((a, b) => Number(b.views_count || 0) - Number(a.views_count || 0))
      .slice(0, 10).map((a) => `${a.title}: ${a.views_count || 0} צפיות`),
    "",
    "דיונים מובילים לפי צפיות:",
    ...d.popularThreads.slice(0, 10)
      .map((t) => `${t.title}: ${t.views_count || 0} צפיות, ${t.likes_count || 0} מעניין`),
  ];
  return lines.join("\n");
}
function adminToolsHtml(d) {
  const dupes = duplicatePairs(d);
  const links = internalLinkSuggestions(d);
  return `
    ${freeNoteHtml("כלי העזר כאן מקומיים וחינמיים לגמרי. אין בינה חיצונית בלי מפתח, לא הופעל שירות בתשלום ולא נשלח תוכן החוצה.")}
    <section class="admin-card">
      <h3>מחולל כותרות וכותרות חיפוש מתבניות</h3>
      <form id="admin-title-form" class="admin-form">
        <label>נושא המאמר
          <input type="text" name="topic" required maxlength="120"
            placeholder="למשל: קלף הירח באהבה"></label>
        <div class="form-actions">
          <button class="btn btn-small" type="submit">יצירת הצעות</button>
        </div>
      </form>
      <div id="admin-title-results" aria-live="polite"></div>
    </section>
    <section class="admin-card">
      <h3>בדיקת כפילות מאמרים</h3>
      <p class="hint">ההשוואה נעשית לפי מילים משותפות בכותרות המאמרים שנטענו.</p>
      ${dupes.length ? `<ul class="admin-simple-list">${dupes.map((pair) => `
        <li data-search-text="${esc(pair.a.title + " " + pair.b.title)}">
          <span><a href="#/blog/${esc(pair.a.slug)}">${esc(pair.a.title)}</a> וגם
          <a href="#/blog/${esc(pair.b.slug)}">${esc(pair.b.title)}</a></span>
          <span>דמיון כותרת ${Math.round(pair.score * 100)} אחוז</span></li>`).join("")}</ul>`
        : `<div class="empty">לא נמצאו כותרות דומות במידה חריגה.</div>`}
    </section>
    <section class="admin-card">
      <h3>הצעות קישורים פנימיים בין מאמרים</h3>
      <p class="hint">ההצעות מבוססות על מילים משותפות בכותרת ובתקציר, ורק כשעוד אין קישור בגוף המאמר.</p>
      ${links.length ? `<ul class="admin-simple-list">${links.map((item) => `
        <li data-search-text="${esc(item.from.title + " " + item.to.title)}">
          <span>מתוך <a href="#/blog/edit/${esc(item.from.slug)}">${esc(item.from.title)}</a>
          לקשר אל <a href="#/blog/${esc(item.to.slug)}">${esc(item.to.title)}</a></span>
          <span>מילים משותפות: ${esc(item.shared.join(", "))}</span></li>`).join("")}</ul>`
        : `<div class="empty">לא נמצאו הצעות קישור מהנתונים הנוכחיים.</div>`}
    </section>
    <section class="admin-card">
      <h3>דוח חודשי מהנתונים האמיתיים</h3>
      <div class="actions">
        <button type="button" class="btn btn-small" id="admin-report-txt">הורדת דוח טקסט</button>
        <button type="button" class="btn btn-ghost btn-small" id="admin-report-csv">הורדת דוח CSV</button>
      </div>
    </section>`;
}

function adminSettingsHtml() {
  return `
    ${freeNoteHtml("ההגדרות נשמרות במסד החינמי הקיים. לא נדרש תשלום או מנוי.")}
    <section class="admin-card">
      <h3>הגדרות אתר</h3>
      ${settingsFormNote()}
      <form id="admin-settings-form" class="admin-form">
        <div class="admin-form-grid">
          <label>שם האתר
            <input type="text" name="site_name" maxlength="120" value="${esc(setting("site_name"))}"></label>
          <label>סלוגן
            <input type="text" name="site_slogan" maxlength="160" value="${esc(setting("site_slogan"))}"></label>
          <label>מספר וואטסאפ
            <input type="tel" name="whatsapp_number" maxlength="24" dir="ltr"
              value="${esc(setting("whatsapp_number"))}"></label>
          <label>אימייל ליצירת קשר
            <input type="email" name="contact_email" maxlength="160" dir="ltr"
              value="${esc(setting("contact_email"))}"></label>
        </div>
        <p class="hint">מספר הוואטסאפ מעדכן את הכפתור הצף ואת הקישורים המרכזיים באתר.
        אם השדה ריק או לא תקין, האתר חוזר למספר ברירת המחדל.
        שינוי אימייל הקשר עשוי לדרוש אישור חד פעמי מהשירות החינמי ששולח את הטופס.</p>
        <div class="form-actions">
          <button class="btn btn-small" type="submit">שמירת הגדרות</button>
        </div>
      </form>
    </section>
    <section class="admin-card">
      <h3>ייצוא נתונים</h3>
      <p>ייצוא מלא של הטבלאות הנגישות כקובץ JSON לשמירה אישית.</p>
      <button class="btn btn-ghost btn-small" data-action="admin-export">ייצוא גיבוי נתונים כקובץ JSON</button>
    </section>`;
}

function filterRows(input, rowSelector, noteEl) {
  const q = input.value.trim().toLowerCase();
  let visible = 0;
  document.querySelectorAll(rowSelector).forEach((row) => {
    const show = !q || String(row.dataset.searchText || row.textContent)
      .toLowerCase().includes(q);
    row.hidden = !show;
    if (show) visible++;
  });
  if (noteEl) noteEl.textContent = q ? `נמצאו ${fmtNum(visible)} תוצאות` : "";
  return visible;
}

function bindAdminContent(d) {
  const search = document.getElementById("admin-article-search");
  if (search) search.addEventListener("input", () =>
    filterRows(search, "[data-article-row]",
      document.getElementById("admin-article-search-note")));
  bindArticleDelete(app, () => viewAdmin("content"));
  app.querySelectorAll("[data-admin-article-duplicate]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const source = d.articles.find((a) => Number(a.id) === Number(btn.dataset.adminArticleDuplicate));
      if (!source) { toast("המאמר לא נמצא", true); return; }
      btn.disabled = true;
      const suffix = Date.now().toString(36);
      const payload = {
        title: source.title + " עותק",
        slug: source.slug.slice(0, 100) + "-copy-" + suffix,
        excerpt: source.excerpt || null,
        body: source.body,
        cover_image: source.cover_image || null,
        is_published: false,
        author_id: state.user.id,
      };
      let { error } = await sb.from("articles").insert({
        ...payload,
        publish_at: null,
        meta_title: source.meta_title || null,
        meta_description: source.meta_description || null,
      });
      if (error && /publish_at|meta_title|meta_description|column|schema cache/i
        .test(error.message || "")) {
        ({ error } = await sb.from("articles").insert(payload));
      }
      btn.disabled = false;
      if (error) { toast(errText(error), true); return; }
      await logActivity("שכפול מאמר", "article", source.id, { from: source.slug, to: payload.slug });
      toast("המאמר שוכפל כטיוטה");
      viewAdmin("content");
    });
  });
  app.querySelectorAll("[data-admin-article-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const published = btn.dataset.val === "true";
      btn.disabled = true;
      const { error } = await sb.from("articles")
        .update({ is_published: !published }).eq("id", btn.dataset.adminArticleToggle);
      btn.disabled = false;
      if (error) { toast(errText(error), true); return; }
      await logActivity(published ? "העברת מאמר לטיוטה" : "פרסום מאמר",
        "article", btn.dataset.adminArticleToggle, {});
      toast(published ? "המאמר עבר לטיוטה" : "המאמר פורסם");
      viewAdmin("content");
    });
  });
  app.querySelectorAll("[data-admin-article-revisions]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const article = d.articles.find((a) =>
        Number(a.id) === Number(btn.dataset.adminArticleRevisions));
      const box = document.getElementById("admin-revisions-box");
      if (!article || !box) return;
      box.innerHTML = `<div class="loading">טוען גרסאות קודמות…</div>`;
      box.innerHTML = await articleRevisionsHtml(article);
      bindRevisionRestore(box, () => viewAdmin("content"));
      box.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  const form = document.getElementById("category-form");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const id = fd.get("id");
      const payload = {
        name: fd.get("name").trim(),
        slug: fd.get("slug").trim().toLowerCase(),
        description: fd.get("description").trim() || null,
        icon: fd.get("icon").trim() || null,
        sort_order: parseInt(fd.get("sort_order"), 10) || 0,
        parent_id: fd.get("parent_id") ? Number(fd.get("parent_id")) : null,
      };
      if (payload.parent_id && id && Number(id) === payload.parent_id) {
        toast("קטגוריה לא יכולה להיות האב של עצמה", true);
        return;
      }
      const { error } = id
        ? await sb.from("categories").update(payload).eq("id", id)
        : await sb.from("categories").insert(payload);
      if (error) { toast(errText(error), true); return; }
      await logActivity(id ? "עריכת קטגוריה" : "יצירת קטגוריה",
        "category", id || payload.slug, { slug: payload.slug, name: payload.name });
      toast("הקטגוריה נשמרה");
      await loadCategories();
      viewAdmin("content");
    });
    document.getElementById("cat-form-reset").addEventListener("click", () => {
      form.reset();
      form.elements.namedItem("id").value = "";
      document.getElementById("cat-form-title").textContent = "הוספת קטגוריה";
      toast("הטופס נוקה");
    });
  }
}

async function fetchCheck(url) {
  const started = performance.now();
  const isPage = url === "./" || url.endsWith("/") || url.endsWith(".html");
  try {
    let response;
    let size = 0;
    let pageTitle = "";
    let pageDescription = "";
    if (isPage) {
      response = await fetch(url, { method: "GET", cache: "no-store" });
      const text = await response.text();
      size = new Blob([text]).size;
      const doc = new DOMParser().parseFromString(text, "text/html");
      pageTitle = doc.querySelector("title")?.textContent?.trim() || "";
      pageDescription = doc.querySelector('meta[name="description"]')
        ?.getAttribute("content")?.trim() || "";
    } else {
      response = await fetch(url, { method: "HEAD", cache: "no-store" });
      size = Number(response.headers.get("content-length") || 0);
      if (response.status === 405 || response.status === 501) {
        response = await fetch(url, { method: "GET", cache: "no-store" });
        size = (await response.clone().blob()).size;
      }
    }
    return {
      ok: response.ok, status: response.status,
      ms: Math.round(performance.now() - started), size, pageTitle, pageDescription,
    };
  } catch {
    return { ok: false, status: 0, ms: Math.round(performance.now() - started),
      size: 0, pageTitle: "", pageDescription: "" };
  }
}
function bindAdminSeo(d) {
  const btn = document.getElementById("admin-seo-check");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    const box = document.getElementById("admin-seo-results");
    btn.disabled = true;
    box.innerHTML = `<div class="loading">בודק קישורים…</div>`;
    const targets = [
      ...ADMIN_STATIC_PAGES.map((page) => ({ label: page.label, url: page.path || "./" })),
      { label: "מפת האתר", url: "sitemap.xml" },
      { label: "קובץ הרובוטים", url: "robots.txt" },
      { label: "קובץ מידע לכלי בינה", url: "llms.txt" },
      ...d.articles.filter(isArticlePublic).slice(0, 30)
        .map((a) => ({ label: a.title, url: `blog/${a.slug}.html` })),
    ];
    const rows = [];
    for (const target of targets) {
      const result = await fetchCheck(target.url);
      rows.push({ ...target, ...result });
    }
    const broken = rows.filter((row) => !row.ok);
    box.innerHTML = `
      <p>${broken.length
        ? `נמצאו ${fmtNum(broken.length)} כתובות שלא החזירו תשובה תקינה מתוך ${fmtNum(rows.length)}.`
        : `כל ${fmtNum(rows.length)} הכתובות שנבדקו החזירו תשובה תקינה.`}</p>
      <div class="table-scroll"><table>
        <thead><tr><th>מצב</th><th>עמוד</th><th>כתובת</th><th>כותרת ותיאור בעמוד</th><th>קוד תשובה</th><th>זמן</th></tr></thead>
        <tbody>${rows.map((row) => `<tr>
          <td>${row.ok ? "✓ תקין" : "✗ בעיה"}</td>
          <td>${esc(row.label)}</td><td dir="ltr">${esc(row.url)}</td>
          <td>${row.pageTitle || row.pageDescription
            ? `${esc(excerpt(row.pageTitle, 80))}<br><small>${esc(excerpt(row.pageDescription, 120))}</small>`
            : "לא נבדק לקובץ זה"}</td>
          <td>${row.status || "אין תשובה"}</td><td>${fmtNum(row.ms)} מילישניות</td></tr>`).join("")}
        </tbody></table></div>`;
    btn.disabled = false;
    toast(broken.length ? "הבדיקה הסתיימה ויש כתובות לבדוק" : "כל הקישורים שנבדקו תקינים",
      broken.length > 0);
  });
}

function bindAdminSecurity() {
  const btn = document.getElementById("admin-integrity-check");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    const box = document.getElementById("admin-integrity-results");
    btn.disabled = true;
    box.innerHTML = `<div class="loading">בודק תקינות…</div>`;
    const tables = [
      ["profiles", "משתמשים"], ["categories", "קטגוריות"], ["threads", "דיונים"],
      ["posts", "תגובות"], ["articles", "מאמרים"], ["reports", "דיווחים"],
      ["polls", "סקרים"], ["site_settings", "הגדרות אתר"],
      ["contact_leads", "פניות"], ["activity_log", "יומן פעילות"],
      ["page_views", "צפיות בעמודים"], ["article_revisions", "גרסאות מאמרים"],
    ];
    const rows = [];
    for (const [table, label] of tables) {
      const res = await countQuery(table);
      rows.push({
        label, ok: !res.error, count: res.count,
        note: res.error ? "לא נגיש, ייתכן שיש להריץ את upgrade4.sql" : "נגיש",
      });
    }
    try {
      const storage = await sb.storage.from(IMAGE_BUCKET).list("", { limit: 1 });
      rows.push({
        label: "אחסון תמונות", ok: !storage.error, count: null,
        note: storage.error ? errText(storage.error) : "נגיש",
      });
    } catch {
      rows.push({ label: "אחסון תמונות", ok: false, count: null, note: "לא נגיש" });
    }
    const failed = rows.filter((row) => !row.ok);
    box.innerHTML = `<div class="table-scroll"><table>
      <thead><tr><th>מצב</th><th>חלק</th><th>שורות</th><th>הערה</th></tr></thead>
      <tbody>${rows.map((row) => `<tr>
        <td>${row.ok ? "✓" : "✗"}</td><td>${esc(row.label)}</td>
        <td>${row.count === null || row.count === undefined ? "לא נספר" : fmtNum(row.count)}</td>
        <td>${esc(row.note)}</td></tr>`).join("")}</tbody></table></div>`;
    btn.disabled = false;
    toast(failed.length ? "הבדיקה הסתיימה ויש חלקים לא נגישים" : "כל החלקים שנבדקו תקינים",
      failed.length > 0);
  });

  const secBtn = document.getElementById("admin-security-check");
  if (!secBtn) return;
  secBtn.addEventListener("click", async () => {
    const box = document.getElementById("admin-security-results");
    secBtn.disabled = true;
    box.innerHTML = `<div class="loading">בודק אבטחה…</div>`;
    const hourAgo = new Date(Date.now() - 3600000).toISOString();
    const dayAgo = new Date(Date.now() - 86400000).toISOString();
    const [admins, banned, newUsers, recentThreads, recentPosts, recentLeads] =
      await Promise.all([
        countQuery("profiles", (q) => q.eq("role", "admin")),
        countQuery("profiles", (q) => q.eq("is_banned", true)),
        countQuery("profiles", (q) => q.gte("created_at", dayAgo)),
        countQuery("threads", (q) => q.gte("created_at", hourAgo)),
        countQuery("posts", (q) => q.gte("created_at", hourAgo)),
        countQuery("contact_leads", (q) => q.gte("created_at", hourAgo)),
      ]);
    const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    const rows = [
      ["חיבור מאובטח", location.protocol === "https:",
        location.protocol === "https:" ? "האתר נטען ב HTTPS" : "האתר לא נטען ב HTTPS"],
      ["מדיניות תוכן מגבילה", !!csp,
        csp ? "פעילה בעמוד זה" : "לא נמצאה בעמוד זה"],
      ["מנהלי פורום", !admins.error && (admins.count ?? 0) >= 1,
        admins.error ? "לא ניתן לספור" : `${fmtNum(admins.count)} מנהלים, ודאו שכולם מוכרים לכם`],
      ["משתמשים חסומים", !banned.error,
        banned.error ? "לא ניתן לספור" : `${fmtNum(banned.count)} חסומים`],
      ["משתמשים חדשים ביממה", !newUsers.error,
        newUsers.error ? "לא ניתן לספור" : `${fmtNum(newUsers.count)} נרשמו ביממה האחרונה`],
      ["דיונים בשעה האחרונה", !recentThreads.error,
        recentThreads.error ? "לא ניתן לספור" : `${fmtNum(recentThreads.count)} דיונים`],
      ["תגובות בשעה האחרונה", !recentPosts.error,
        recentPosts.error ? "לא ניתן לספור" : `${fmtNum(recentPosts.count)} תגובות`],
      ["פניות בשעה האחרונה", !recentLeads.error,
        recentLeads.error ? "לא ניתן לספור" : `${fmtNum(recentLeads.count)} פניות`],
    ];
    box.innerHTML = `<div class="table-scroll"><table>
      <thead><tr><th>מצב</th><th>בדיקה</th><th>תוצאה</th></tr></thead>
      <tbody>${rows.map(([label, ok, note]) => `<tr>
        <td>${ok ? "✓" : "✗"}</td><td>${esc(label)}</td><td>${esc(note)}</td></tr>`).join("")}
      </tbody></table></div>
      <p class="hint">מספרים חריגים בשעה האחרונה יכולים להעיד על הצפת ספאם.
      במקרה כזה חסמו את המשתמשים בלשונית המשתמשים ומחקו את התוכן.</p>`;
    secBtn.disabled = false;
    toast("בדיקת האבטחה הסתיימה");
  });
}

function bindAdminMedia() {
  const listBox = document.getElementById("admin-media-list");
  const search = document.getElementById("admin-media-search");
  const renderList = async (force = false) => {
    listBox.innerHTML = `<div class="loading">טוען קבצים…</div>`;
    try {
      const files = await loadMediaFiles(force);
      listBox.innerHTML = `<p class="hint">נמצאו ${fmtNum(files.length)} קבצים.</p>` +
        mediaListHtml(files);
      listBox.querySelectorAll("[data-admin-media-delete]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const path = btn.dataset.adminMediaDelete;
          if (!confirm("למחוק את הקובץ מהאחסון? אם הוא מופיע בעמוד כלשהו, התמונה שם תישבר.")) return;
          btn.disabled = true;
          const { error } = await sb.storage.from(IMAGE_BUCKET).remove([path]);
          btn.disabled = false;
          if (error) { toast(errText(error), true); return; }
          adminMediaCache = null;
          await logActivity("מחיקת קובץ מדיה", "media", path, { path });
          toast("הקובץ נמחק");
          renderList(true);
        });
      });
      if (search?.value) filterRows(search, "[data-media-row]");
    } catch (error) {
      listBox.innerHTML = `<div class="error-box">${esc(errText(error))}</div>`;
      toast("טעינת המדיה נכשלה", true);
    }
  };
  renderList();
  document.getElementById("admin-media-refresh")?.addEventListener("click", async () => {
    await renderList(true);
    toast("רשימת המדיה רועננה");
  });
  search?.addEventListener("input", () => filterRows(search, "[data-media-row]"));
  const form = document.getElementById("admin-media-form");
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const file = new FormData(form).get("media_file");
    const status = document.getElementById("admin-media-status");
    if (!file || !file.size) { toast("יש לבחור תמונה", true); return; }
    if (!IMAGE_TYPES.includes(file.type)) {
      toast("אפשר להעלות תמונות מסוג JPG, PNG, WEBP או GIF בלבד", true);
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast("התמונה המקורית גדולה מדי, הגודל המרבי לפני דחיסה הוא 20 מגה", true);
      return;
    }
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      status.textContent = "דוחס את התמונה בדפדפן…";
      const compressed = await compressImageFile(file);
      if (compressed.size > MAX_IMAGE_BYTES) {
        throw new Error("גם אחרי הדחיסה התמונה גדולה מחמישה מגה");
      }
      const ext = compressed.name.split(".").pop() || "jpg";
      const path = `${state.user.id}/admin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      status.textContent = `מעלה תמונה בגודל ${fmtBytes(compressed.size)}…`;
      const { error } = await sb.storage.from(IMAGE_BUCKET)
        .upload(path, compressed, { contentType: compressed.type, upsert: false });
      if (error) throw error;
      adminMediaCache = null;
      await logActivity("העלאת תמונה למדיה", "media", path,
        { path, size: compressed.size, original_size: file.size });
      form.reset();
      status.textContent = `התמונה הועלתה. גודל מקורי ${fmtBytes(file.size)}, גודל אחרי דחיסה ${fmtBytes(compressed.size)}.`;
      toast("התמונה הועלתה למדיה");
      renderList(true);
    } catch (error) {
      status.textContent = "";
      toast(errText(error), true);
    }
    btn.disabled = false;
  });
}

function bindSettingsForm(formId, buildEntries, successText, actionLabel) {
  const form = document.getElementById(formId);
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const entries = buildEntries(new FormData(form));
      await saveSiteSettings(entries);
      await logActivity(actionLabel, "site_settings", null, { keys: Object.keys(entries) });
      toast(successText);
      viewAdmin(state.adminTab);
    } catch (error) {
      toast("השמירה נכשלה. ייתכן שיש להריץ את upgrade4.sql. " + errText(error), true);
    }
    btn.disabled = false;
  });
}
function bindAdminMarketing() {
  bindSettingsForm("admin-marketing-form", (fd) => ({
    promo_enabled: fd.get("promo_enabled") === "on" ? "true" : "false",
    promo_price: String(fd.get("promo_price") || "").trim(),
    promo_delay_seconds: String(fd.get("promo_delay_seconds") || "30").trim(),
    promo_title: String(fd.get("promo_title") || "").trim(),
    promo_text: String(fd.get("promo_text") || "").trim(),
    promo_whatsapp_message: String(fd.get("promo_whatsapp_message") || "").trim(),
    announcement_enabled: fd.get("announcement_enabled") === "on" ? "true" : "false",
    announcement_text: String(fd.get("announcement_text") || "").trim(),
  }), "הגדרות השיווק נשמרו", "עדכון הגדרות שיווק");
  document.getElementById("admin-promo-preview")?.addEventListener("click", () => {
    const form = document.getElementById("admin-marketing-form");
    const fd = form ? new FormData(form) : null;
    const backup = { ...state.settings };
    if (fd) {
      state.settings.promo_enabled = fd.get("promo_enabled") === "on" ? "true" : "false";
      state.settings.promo_price = String(fd.get("promo_price") || "");
      state.settings.promo_title = String(fd.get("promo_title") || "");
      state.settings.promo_text = String(fd.get("promo_text") || "");
      state.settings.promo_whatsapp_message = String(fd.get("promo_whatsapp_message") || "");
    }
    if (!settingBool("promo_enabled")) {
      state.settings = backup;
      toast("החלון הקופץ כבוי בטופס", true);
      return;
    }
    showPromoPopup({ preview: true });
    state.settings = backup;
    toast("מוצגת תצוגה לפי הטופס. כדי להחיל באתר יש לשמור");
  });
}
function bindAdminSettings() {
  bindSettingsForm("admin-settings-form", (fd) => ({
    site_name: String(fd.get("site_name") || "").trim() || BRAND_NAME,
    site_slogan: String(fd.get("site_slogan") || "").trim() || BRAND_SLOGAN,
    whatsapp_number: normalizeWhatsapp(fd.get("whatsapp_number")),
    contact_email: String(fd.get("contact_email") || "").trim(),
  }), "ההגדרות נשמרו", "עדכון הגדרות אתר");
}

function bindAdminLeads(d) {
  const search = document.getElementById("admin-lead-search");
  search?.addEventListener("input", () => filterRows(search, "[data-lead-row]"));
  app.querySelectorAll("[data-admin-lead-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const handled = btn.dataset.val === "true";
      btn.disabled = true;
      const { error } = await sb.from("contact_leads")
        .update({ is_handled: !handled }).eq("id", btn.dataset.adminLeadToggle);
      btn.disabled = false;
      if (error) { toast(errText(error), true); return; }
      await logActivity(handled ? "סימון פנייה כלא טופלה" : "סימון פנייה כטופלה",
        "contact_lead", btn.dataset.adminLeadToggle, {});
      toast(handled ? "הפנייה סומנה כלא טופלה" : "הפנייה סומנה כטופלה");
      viewAdmin("leads");
    });
  });
  app.querySelectorAll("[data-admin-lead-delete]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("למחוק את הפנייה לצמיתות?")) return;
      btn.disabled = true;
      const { error } = await sb.from("contact_leads")
        .delete().eq("id", btn.dataset.adminLeadDelete);
      btn.disabled = false;
      if (error) { toast(errText(error), true); return; }
      await logActivity("מחיקת פנייה", "contact_lead", btn.dataset.adminLeadDelete, {});
      toast("הפנייה נמחקה");
      viewAdmin("leads");
    });
  });
  document.querySelectorAll("[data-privacy-status]").forEach((btn) => btn.addEventListener("click", async () => {
    const { error } = await sb.from("privacy_requests").update({ status: btn.dataset.val, updated_at: new Date().toISOString() }).eq("id", btn.dataset.privacyStatus);
    toast(error ? "העדכון לא הצליח" : "בקשת הפרטיות עודכנה", Boolean(error)); if (!error) viewAdmin("leads");
  }));
  document.querySelectorAll("[data-privacy-delete]").forEach((btn) => btn.addEventListener("click", async () => {
    if (!confirm("למחוק את בקשת הפרטיות?")) return;
    const { error } = await sb.from("privacy_requests").delete().eq("id", btn.dataset.privacyDelete);
    toast(error ? "המחיקה לא הצליחה" : "בקשת הפרטיות נמחקה", Boolean(error)); if (!error) viewAdmin("leads");
  }));
  document.getElementById("admin-leads-csv")?.addEventListener("click", async () => {
    const rows = [["זמן", "שם מלא", "טלפון", "הודעה", "טופלה"],
      ...(d.leads || []).map((lead) => [lead.created_at, lead.full_name, lead.phone,
        lead.message, lead.is_handled ? "כן" : "לא"])];
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\n");
    downloadFile(`contact-leads-${new Date().toISOString().slice(0, 10)}.csv`,
      csv, "text/csv;charset=utf-8");
    await logActivity("ייצוא פניות", "contact_leads", null, { count: (d.leads || []).length });
    toast("קובץ הפניות הורד");
  });
}

function bindAdminPerformance() {
  document.getElementById("admin-perf-check")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const box = document.getElementById("admin-perf-results");
    btn.disabled = true;
    box.innerHTML = `<div class="loading">מודד עמודים…</div>`;
    const targets = [
      ["דף הבית", "./"], ["גיליון העיצוב", "assets/styles.css?v=50"],
      ["קוד האתר", "assets/app.js?v=50"], ["בלוג", "blog/"],
      ["אנציקלופדיית הקלפים", "cards/"], ["קטגוריות", "categories/"],
      ["מחשבון נומרולוגיה", "numerology.html"], ["אודות", "about.html"],
      ["הורוסקופ", "horoscope.html"], ["מפה אסטרולוגית", "birth-chart.html"],
    ];
    const rows = [];
    for (const [label, url] of targets) {
      const started = performance.now();
      try {
        const response = await fetch(url, { cache: "no-store" });
        const blob = await response.blob();
        rows.push({ label, url, ok: response.ok, status: response.status,
          ms: Math.round(performance.now() - started), size: blob.size });
      } catch {
        rows.push({ label, url, ok: false, status: 0,
          ms: Math.round(performance.now() - started), size: 0 });
      }
    }
    box.innerHTML = `<div class="table-scroll"><table>
      <thead><tr><th>מצב</th><th>עמוד</th><th>זמן</th><th>גודל</th><th>קוד תשובה</th></tr></thead>
      <tbody>${rows.map((row) => `<tr>
        <td>${row.ok ? "✓" : "✗"}</td><td>${esc(row.label)}</td>
        <td>${fmtNum(row.ms)} מילישניות</td><td>${esc(fmtBytes(row.size))}</td>
        <td>${row.status || "אין תשובה"}</td></tr>`).join("")}</tbody></table></div>
      <p class="hint">הגודל הוא גודל קובץ העמוד עצמו, בלי תמונות וקבצים נוספים שהדפדפן טוען אחר כך.</p>`;
    btn.disabled = false;
    toast(rows.some((row) => !row.ok) ? "המדידה הסתיימה ויש עמודים לבדוק" : "המדידה הסתיימה",
      rows.some((row) => !row.ok));
  });
  const heavy = document.getElementById("admin-heavy-media");
  if (heavy) {
    loadMediaFiles().then((files) => {
      const sorted = [...files].sort((a, b) =>
        Number(b.metadata?.size || 0) - Number(a.metadata?.size || 0)).slice(0, 15);
      heavy.innerHTML = sorted.length ? `<div class="table-scroll"><table>
        <thead><tr><th>קובץ</th><th>גודל</th><th>עודכן</th></tr></thead>
        <tbody>${sorted.map((file) => {
          const { data } = sb.storage.from(IMAGE_BUCKET).getPublicUrl(file.path);
          return `<tr data-search-text="${esc(file.path)}">
            <td><a href="${esc(data.publicUrl)}" target="_blank" rel="noopener" dir="ltr">${esc(file.path)}</a></td>
            <td>${esc(fmtBytes(file.metadata?.size))}</td>
            <td>${file.updated_at || file.created_at ? fmtDate(file.updated_at || file.created_at) : "לא ידוע"}</td></tr>`;
        }).join("")}</tbody></table></div>
        <p class="hint">תמונות כבדות במיוחד כדאי להעלות מחדש דרך מסך המדיה, שם הן נדחסות לפני ההעלאה.</p>`
        : `<div class="empty">לא נמצאו קבצים במדיה.</div>`;
    }, (error) => {
      heavy.innerHTML = `<div class="error-box">${esc(errText(error))}</div>`;
    });
  }
}

function bindAdminTools(d) {
  const form = document.getElementById("admin-title-form");
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const topic = String(new FormData(form).get("topic") || "").trim();
    if (!topic) { toast("יש להזין נושא", true); return; }
    adminGeneratedItems = [
      `${topic}: מדריך ברור ומעשי`,
      `מה חשוב לדעת על ${topic}`,
      `${topic} צעד אחר צעד`,
      `שאלות נפוצות על ${topic} ותשובות פשוטות`,
      `איך לפרש נכון: ${topic}`,
      `${topic} למתחילים ולמתקדמים`,
      `הטעויות הנפוצות בנושא ${topic}`,
      `${topic}: סמלים, משמעות ודוגמאות מהחיים`,
      `כותרת חיפוש: ${topic} | משה זוהר פורום הטארוט והמיסטיקה`,
      `תיאור חיפוש: מדריך בעברית על ${topic} עם הסבר ברור, סמלים, דוגמאות וטיפים מעשיים מאת משה זוהר.`,
    ];
    const box = document.getElementById("admin-title-results");
    box.innerHTML = `<ul class="admin-simple-list">${adminGeneratedItems.map((item, i) => `
      <li><span>${esc(item)}</span>
      <button type="button" class="btn btn-ghost btn-small" data-admin-copy="${i}">העתקה</button></li>`).join("")}</ul>`;
    box.querySelectorAll("[data-admin-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const text = adminGeneratedItems[Number(btn.dataset.adminCopy)];
        try {
          await navigator.clipboard.writeText(text);
          toast("הטקסט הועתק");
        } catch {
          toast("ההעתקה האוטומטית נכשלה, אפשר לסמן ולהעתיק ידנית", true);
        }
      });
    });
    toast("ההצעות מוכנות");
  });
  document.getElementById("admin-report-txt")?.addEventListener("click", async () => {
    downloadFile(`monthly-report-${new Date().toISOString().slice(0, 10)}.txt`,
      monthlyReportText(d));
    await logActivity("הורדת דוח חודשי", "report", null, { format: "txt" });
    toast("הדוח הורד");
  });
  document.getElementById("admin-report-csv")?.addEventListener("click", async () => {
    const rows = [["מדד", "ערך"],
      ["משתמשים רשומים", d.counts.profiles], ["דיונים", d.counts.threads],
      ["תגובות", d.counts.posts], ["מאמרים", d.counts.articles],
      ["דיווחים פתוחים", d.counts.openReports],
      ["צפיות במאמרים", d.viewsSum.articles], ["צפיות בדיונים", d.viewsSum.threads],
      ["דיונים חדשים בשלושים יום", d.dates.threads.length],
      ["תגובות חדשות בשלושים יום", d.dates.posts.length],
      ["משתמשים חדשים בשלושים יום", d.dates.profiles.length],
      ["מאמרים חדשים בשלושים יום", d.dates.articles.length],
      ["צפיות בעמודים שנטענו", d.pageViews ? d.pageViews.length : "לא פעיל"],
      ["לחיצות וואטסאפ שנטענו", d.pageViews
        ? d.pageViews.filter((v) => v.path === "#/event/whatsapp").length : "לא פעיל"],
      ["פניות שמורות", d.leads ? d.leads.length : "לא פעיל"]];
    downloadFile(`monthly-report-${new Date().toISOString().slice(0, 10)}.csv`,
      "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\n"),
      "text/csv;charset=utf-8");
    await logActivity("הורדת דוח חודשי", "report", null, { format: "csv" });
    toast("הדוח הורד");
  });
}

function adminPanelHtml(tab, d) {
  if (tab === "content") return adminContentHtml(d);
  if (tab === "seo") return adminSeoHtml(d);
  if (tab === "users") return adminUsersHtml(d);
  if (tab === "security") return adminSecurityHtml(d);
  if (tab === "media") return adminMediaHtml(d);
  if (tab === "marketing") return adminMarketingHtml(d);
  if (tab === "leads") return adminLeadsHtml(d);
  if (tab === "activity") return adminActivityHtml(d);
  if (tab === "performance") return adminPerformanceHtml(d);
  if (tab === "tools") return adminToolsHtml(d);
  if (tab === "settings") return adminSettingsHtml(d);
  return adminOverviewHtml(d);
}
function bindAdminPanel(tab, d) {
  app.querySelectorAll("[data-admin-range]").forEach((btn) => {
    btn.addEventListener("click", () => {
      adminRangeDays = Number(btn.dataset.adminRange) === 30 ? 30 : 7;
      app.querySelectorAll("[data-admin-range]").forEach((item) => {
        item.classList.toggle("btn-ghost",
          Number(item.dataset.adminRange) !== adminRangeDays);
      });
      const chart = document.getElementById("admin-activity-chart");
      if (chart) chart.innerHTML = activityChartHtml(d, adminRangeDays);
      toast(adminRangeDays === 30 ? "מוצגת פעילות של שלושים יום" : "מוצגת פעילות של שבעה ימים");
    });
  });
  if (tab === "content") bindAdminContent(d);
  if (tab === "seo") bindAdminSeo(d);
  if (tab === "users") {
    const search = document.getElementById("admin-user-search");
    search?.addEventListener("input", () => filterRows(search, "[data-user-row]",
      document.getElementById("admin-user-search-note")));
  }
  if (tab === "security") bindAdminSecurity();
  if (tab === "media") bindAdminMedia();
  if (tab === "marketing") bindAdminMarketing();
  if (tab === "leads") bindAdminLeads(d);
  if (tab === "performance") bindAdminPerformance();
  if (tab === "tools") bindAdminTools(d);
  if (tab === "settings") bindAdminSettings();
}

async function viewAdmin(tabId = "") {
  if (!requireLogin("#/admin")) return;
  if (!authGuardConfigured()) return;
  if (!isAdmin()) {
    app.innerHTML = `<div class="empty">אזור זה מיועד למנהלי הפורום בלבד.</div>`;
    return;
  }
  const valid = ADMIN_TABS.some((tab) => tab.id === tabId);
  if (valid) state.adminTab = tabId;
  if (!ADMIN_TABS.some((tab) => tab.id === state.adminTab)) state.adminTab = "overview";
  const activeTab = state.adminTab;
  setMeta({ title: `ניהול הפורום | ${BRAND_NAME}`, hash: "#/admin" });
  app.innerHTML = `<div class="loading">טוען ניהול…</div>`;
  let d;
  try {
    d = await loadAdminData();
    state.adminData = d;
  } catch (error) {
    app.innerHTML = `<div class="error-box">טעינת הניהול נכשלה: ${esc(errText(error))}<br><br>
      <button type="button" class="btn btn-small" id="admin-retry">ניסיון נוסף</button></div>`;
    document.getElementById("admin-retry")?.addEventListener("click", () => viewAdmin(activeTab));
    toast("טעינת הניהול נכשלה", true);
    return;
  }
  const activeLabel = ADMIN_TABS.find((tab) => tab.id === activeTab)?.label || "סקירה";
  app.innerHTML = `
    <section class="admin-shell">
      <header class="admin-head">
        <div>
          <h2 class="section-title">ניהול הפורום</h2>
          <p class="hint">מסך נוכחי: ${esc(activeLabel)}. כל הכלים חינמיים, בלי מנוי ובלי כרטיס אשראי.</p>
        </div>
        <label class="admin-quick-search">חיפוש מהיר בניהול
          <input type="search" id="admin-quick-search"
            placeholder="למשל מאמרים, פניות, גיבוי, וואטסאפ">
        </label>
      </header>
      <div id="admin-search-results" aria-live="polite"></div>
      <div class="admin-layout">
        <nav class="admin-side" aria-label="מסכי ניהול">
          ${ADMIN_TABS.map((tab) => `
            <a href="#/admin/${tab.id}" data-admin-tab-link
              data-search-text="${esc(tab.label + " " + tab.keywords)}"
              class="${tab.id === activeTab ? "active" : ""}"
              ${tab.id === activeTab ? 'aria-current="page"' : ""}>${esc(tab.label)}</a>`).join("")}
        </nav>
        <div class="admin-panel" id="admin-panel">
          ${adminPanelHtml(activeTab, d)}
        </div>
      </div>
    </section>`;
  bindAdminPanel(activeTab, d);
  const quick = document.getElementById("admin-quick-search");
  quick?.addEventListener("input", () => {
    const q = quick.value.trim().toLowerCase();
    const results = document.getElementById("admin-search-results");
    let visibleTabs = 0;
    app.querySelectorAll("[data-admin-tab-link]").forEach((link) => {
      const show = !q || link.dataset.searchText.toLowerCase().includes(q);
      link.hidden = !show;
      if (show) visibleTabs++;
    });
    let visibleItems = 0;
    app.querySelectorAll("#admin-panel [data-search-text]").forEach((item) => {
      const show = !q || item.dataset.searchText.toLowerCase().includes(q);
      item.hidden = !show;
      if (show) visibleItems++;
    });
    if (!q) {
      results.innerHTML = "";
      return;
    }
    const matchingTabs = ADMIN_TABS.filter((tab) =>
      (tab.label + " " + tab.keywords).toLowerCase().includes(q));
    results.innerHTML = `<div class="admin-search-box">
      <strong>${matchingTabs.length
        ? "מסכים מתאימים: " + matchingTabs.map((tab) =>
          `<a href="#/admin/${tab.id}">${esc(tab.label)}</a>`).join(" · ")
        : "לא נמצא מסך מתאים לחיפוש הזה"}</strong>
      <span>במסך הנוכחי נמצאו ${fmtNum(visibleItems)} פריטים מתאימים,
      ובתפריט הצד מוצגים ${fmtNum(visibleTabs)} מסכים.</span>
    </div>`;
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

function positionMenuBelowHeader() {
  const header = document.querySelector(".site-header");
  if (!header) return;
  const bottom = Math.max(0, Math.round(header.getBoundingClientRect().bottom + 8));
  document.documentElement.style.setProperty("--site-header-bottom", `${bottom}px`);
}

function resetMenuScroll() {
  nav.scrollTop = 0;
  requestAnimationFrame(() => { nav.scrollTop = 0; });
}

function closeMenu() {
  nav.classList.remove("open");
  nav.scrollTop = 0;
  const toggle = document.getElementById("menu-toggle");
  if (toggle) {
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "פתיחת תפריט");
  }
}

window.addEventListener("resize", () => {
  if (nav.classList.contains("open")) positionMenuBelowHeader();
});
window.addEventListener("orientationchange", () => {
  if (nav.classList.contains("open")) positionMenuBelowHeader();
});

document.addEventListener("click", async (e) => {
  const waAnchor = e.target.closest('a[href*="wa.me/"]');
  if (waAnchor && /wa\.me\/\d/.test(waAnchor.href)) {
    recordPageView("#/event/whatsapp", location.hash || "#/");
  }
  if (e.target.closest("#menu-toggle")) {
    positionMenuBelowHeader();
    const open = nav.classList.toggle("open");
    if (open) resetMenuScroll();
    const toggle = document.getElementById("menu-toggle");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "סגירת תפריט" : "פתיחת תפריט");
    return;
  }
  if (e.target.closest("#main-nav a, #main-nav button")) closeMenu();
  // לחיצה על קישור לדף הנוכחי לא יוצרת hashchange, אז עולים לראש ידנית
  const samePageLink = e.target.closest('a[href^="#/"]');
  if (samePageLink && samePageLink.getAttribute("href") === (location.hash || "#/")) {
    e.preventDefault();
    scrollToTopInstant();
  }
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
      await logActivity("ייצוא גיבוי נתונים", "backup", null, {});
      const tables = ["profiles", "categories", "threads", "posts", "articles",
        "thread_likes", "post_likes", "thread_bookmarks", "reports",
        "user_follows", "polls", "poll_options", "poll_votes",
        "site_settings", "contact_leads", "activity_log", "article_revisions"];
      const backup = { exported_at: new Date().toISOString(), forum: siteName(), tables: {} };
      for (const table of tables) {
        const { data, error } = await sb.from(table).select("*").limit(5000);
        backup.tables[table] = error
          ? { error: error.message, note: "ייתכן שיש להריץ את upgrade4.sql" } : data;
      }
      const pageViews = await sb.from("page_views").select("*")
        .order("created_at", { ascending: false }).limit(1000);
      backup.tables.page_views = pageViews.error
        ? { error: pageViews.error.message, note: "ייתכן שיש להריץ את upgrade4.sql" }
        : pageViews.data;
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
    await logActivity(action === "report-resolve" ? "סימון דיווח כטופל" : "דחיית דיווח",
      "report", id, {});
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
    if (isAdmin()) await logActivity("מחיקת תגובה", "post", id, {});
    toast("התגובה נמחקה");
    if (location.hash.startsWith("#/admin")) viewAdmin(); else refreshThreadView();
    return;
  }

  if (action === "delete-thread") {
    if (!confirm("למחוק את הדיון וכל התגובות שלו? פעולה זו אינה הפיכה.")) return;
    const { error } = await sb.from("threads").delete().eq("id", id);
    if (error) { toast(errText(error), true); return; }
    if (isAdmin()) await logActivity("מחיקת דיון", "thread", id, {});
    toast("הדיון נמחק");
    if (location.hash.startsWith("#/admin")) viewAdmin(); else go("#/");
    return;
  }

  if (action === "toggle-lock" || action === "toggle-pin") {
    const field = action === "toggle-lock" ? "is_locked" : "is_pinned";
    const nextVal = btn.dataset.val !== "true";
    const { error } = await sb.from("threads")
      .update({ [field]: nextVal }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    await logActivity(action === "toggle-lock"
      ? (nextVal ? "נעילת דיון" : "פתיחת נעילת דיון")
      : (nextVal ? "נעיצת דיון" : "ביטול נעיצת דיון"), "thread", id, {});
    toast(action === "toggle-lock"
      ? (nextVal ? "הדיון ננעל" : "נעילת הדיון בוטלה")
      : (nextVal ? "הדיון ננעץ" : "נעיצת הדיון בוטלה"));
    refreshThreadView();
    return;
  }

  if (action === "admin-toggle-block") {
    const blocked = btn.dataset.val === "true";
    if (!confirm(blocked ? "לבטל את חסימת המשתמש?" : "לחסום את המשתמש מפרסום?")) return;
    const { error } = await sb.from("profiles")
      .update({ is_banned: !blocked }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    await logActivity(blocked ? "ביטול חסימת משתמש" : "חסימת משתמש", "profile", id, {});
    toast(blocked ? "החסימה בוטלה" : "המשתמש נחסם"); viewAdmin();
    return;
  }

  if (action === "admin-toggle-role") {
    const isAdm = btn.dataset.val === "admin";
    if (!confirm(isAdm ? "להסיר הרשאות מנהל?" : "להעניק הרשאות מנהל מלאות?")) return;
    const { error } = await sb.from("profiles")
      .update({ role: isAdm ? "member" : "admin" }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    await logActivity(isAdm ? "הסרת הרשאות מנהל" : "הענקת הרשאות מנהל", "profile", id, {});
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
    toast("הקטגוריה נטענה לעריכה");
    return;
  }

  if (action === "admin-delete-category") {
    if (!confirm("למחוק את הקטגוריה? אי אפשר למחוק קטגוריה שיש בה דיונים.")) return;
    const { error } = await sb.from("categories").delete().eq("id", id);
    if (error) { toast("לא ניתן למחוק: כנראה שיש דיונים בקטגוריה זו", true); return; }
    await logActivity("מחיקת קטגוריה", "category", id, {});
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

async function viewBirthChartLazy() {
  app.innerHTML = `<div class="loading">טוען את מחשבון מפת הלידה…</div>`;
  try {
    const mod = await import("./birth-chart.js?v=50");
    mod.viewBirthChart({ app, esc, setMeta, waLink, SITE_URL, BRAND_NAME });
  } catch (err) {
    app.innerHTML = `<div class="empty">מחשבון מפת הלידה לא נטען כרגע. <a href="#/birth-chart">נסו שוב</a> או חזרו <a href="#/">לדף הבית</a>.</div>`;
  }
}

async function viewTarotSosLazy() {
  app.innerHTML = `<div class="loading">טוען את מרכז הפריסות…</div>`;
  try {
    const mod = await import("./tarot-sos.js?v=50");
    mod.viewTarotSos({ app, esc, setMeta, SITE_URL, BRAND_NAME });
  } catch (err) {
    app.innerHTML = `<div class="empty">מרכז הפריסות לא נטען כרגע. <a href="#/tarot-sos">נסו שוב</a> או חזרו <a href="#/">לדף הבית</a>.</div>`;
  }
}

/* ---------- ניתוב ---------- */

function route() {
  closeMenu();
  if (state.user) loadUnreadCounts();
  const hash = location.hash || "#/";
  // קישור איפוס סיסמה של Supabase מגיע כ-hash עם type=recovery וטוקן.
  // מציגים מיד את טופס קביעת הסיסמה החדשה.
  if (hash.includes("type=recovery")) { scrollToTopInstant(); return viewResetPassword(); }
  if (!hash.startsWith("#/")) return;
  const [path, queryString] = hash.slice(2).split("?");
  const params = new URLSearchParams(queryString || "");
  const parts = path.split("/").filter(Boolean);
  app.dataset.threadId = "";
  clearInterval(conversationTimer);
  scrollToTopInstant();
  setMeta({ hash });
  recordPageView(hash);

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
  if (LEGAL_PAGES[parts[0]]) return viewLegal(parts[0]);
  if (parts[0] === "numerology") return viewNumerology();
  if (parts[0] === "horoscope") return viewHoroscope();
  if (parts[0] === "birth-chart") return viewBirthChartLazy();
  if (parts[0] === "tarot-sos") return viewTarotSosLazy();
  if (parts[0] === "love-return") return viewLoveReturn();
  if (parts[0] === "energy-massage") return viewEnergyMassage();
  if (parts[0] === "podcasts") return viewPodcasts();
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
  if (parts[0] === "admin") return viewAdmin(parts[1] || "");
  if (parts[0] === "user" && parts[1]) return viewUser(decodeURIComponent(parts[1]));
  app.innerHTML = `<div class="empty">העמוד לא נמצא. <a href="#/">חזרה לדף הבית</a></div>`;
}

/* ---------- חלון קופץ מבצע ---------- */

let promoTimer = null;
let promoShownCount = 0;
let promoEntryShown = false;
let promoExitShown = false;
let promoExitListenersReady = false;
let promoPendingExitOnReturn = false;
let promoVisitStartedAt = Date.now();
let promoMaxScrollY = 0;
let promoLastScrollY = 0;
let promoLastScrollAt = Date.now();

function schedulePromoPopup() {
  if (!settingBool("promo_enabled") || promoEntryShown || promoExitShown) return;
  initPromoExitIntent();
  if (promoTimer) clearTimeout(promoTimer);
  const wait = Math.min(600, Math.max(0, settingNum("promo_delay_seconds", 30))) * 1000;
  promoTimer = setTimeout(() => {
    promoTimer = null;
    if (document.getElementById("promo-popup") || promoEntryShown || promoExitShown) return;
    if (document.visibilityState !== "visible") {
      const onVisible = () => {
        if (document.visibilityState === "visible") {
          document.removeEventListener("visibilitychange", onVisible);
          if (!document.getElementById("promo-popup")) showPromoPopup({ source: "entry" });
        }
      };
      document.addEventListener("visibilitychange", onVisible);
      return;
    }
    showPromoPopup({ source: "entry" });
  }, wait);
}

function triggerPromoExitIntent() {
  if (!settingBool("promo_enabled") || promoExitShown || promoShownCount >= 2) return;
  if (document.getElementById("promo-popup")) return;
  if (promoTimer) { clearTimeout(promoTimer); promoTimer = null; }
  showPromoPopup({ source: "exit" });
}

function initPromoExitIntent() {
  if (promoExitListenersReady) return;
  promoExitListenersReady = true;
  document.documentElement.addEventListener("mouseleave", (e) => {
    if (e.clientY <= 0) triggerPromoExitIntent();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      promoPendingExitOnReturn = !promoExitShown && promoShownCount < 2;
    } else if (promoPendingExitOnReturn) {
      promoPendingExitOnReturn = false;
      setTimeout(triggerPromoExitIntent, 600);
    }
  });
  window.addEventListener("scroll", () => {
    const y = window.scrollY || 0;
    const now = Date.now();
    promoMaxScrollY = Math.max(promoMaxScrollY, y);
    const upwardSpeed = (promoLastScrollY - y) / Math.max(1, now - promoLastScrollAt);
    if (promoEntryShown && !promoExitShown && now - promoVisitStartedAt > 20000 &&
        promoMaxScrollY > 800 && y < 80 && upwardSpeed > 1.2) {
      triggerPromoExitIntent();
    }
    promoLastScrollY = y;
    promoLastScrollAt = now;
  }, { passive: true });
}

function showPromoPopup(options) {
  if (!settingBool("promo_enabled") && !(options && options.preview)) return;
  if (document.getElementById("promo-popup")) return;
  if (!options || !options.preview) {
    if (promoShownCount >= 2) return;
    if (options?.source === "exit") {
      if (promoExitShown) return;
      promoExitShown = true;
    } else {
      if (promoEntryShown || promoExitShown) return;
      promoEntryShown = true;
    }
    promoShownCount += 1;
    initPromoExitIntent();
  }
  const title = String(setting("promo_title") || DEFAULT_SETTINGS.promo_title).trim();
  const text = String(setting("promo_text") || DEFAULT_SETTINGS.promo_text).trim();
  const price = String(setting("promo_price") || "").trim();
  const message = String(setting("promo_whatsapp_message") ||
    DEFAULT_SETTINGS.promo_whatsapp_message).trim();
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
      <h2 id="promo-title"><span class="promo-c-gold">${esc(title)}</span>${price ? ` <span class="promo-c-white">במחיר</span> <span class="promo-c-purple">${esc(price)} ₪ בלבד</span>` : ""}</h2>
      <p>${esc(text)}</p>
      <a class="promo-wa-btn" href="${waLink(message)}" target="_blank" rel="noopener">לשליחת השאלה בוואטסאפ</a>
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
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  initAccessibility();
  initCookieBanner();
  loadSiteSettings().then(() => schedulePromoPopup(), () => schedulePromoPopup());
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
        location.hash.startsWith("#/category/") ||
        location.hash.startsWith("#/admin") ||
        location.hash.startsWith("#/blog"))) route();
  })();
}

init();
