// פורום טארוט — אפליקציית צד-לקוח (ונילה JS, בלי build step)
// Backend: Supabase (Auth + Postgres + RLS) במסלול החינמי.
import { SUPABASE_URL, SUPABASE_ANON_KEY, FORUM_NAME, FORUM_TAGLINE } from "../config.js";

const configured =
  SUPABASE_URL && !SUPABASE_URL.includes("YOUR-PROJECT-REF") &&
  SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.includes("YOUR-ANON");

const sb = configured && window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const state = {
  user: null,        // משתמש Auth
  profile: null,     // שורת profiles
  categories: [],    // מטמון קטגוריות
  likes: new Set(),  // thread_id שהמשתמש סימן כמעניין
  bookmarks: new Set(),
};

const FALLBACK_CATEGORIES = [
  { slug: "cards-meaning",    name: "קלפי טארוט ומשמעותם",     description: "משמעות הקלפים, סמליות ופירושים" },
  { slug: "spreads",          name: "פריסות טארוט ופירושים",   description: "פריסות, שיטות קריאה ופירוש תוצאות" },
  { slug: "love",             name: "אהבה וזוגיות",            description: "שאלות ודיונים בנושא אהבה וזוגיות" },
  { slug: "yes-no",           name: "שאלות כן ולא",            description: "קריאות קצרות לשאלות של כן ולא" },
  { slug: "career-money",     name: "קריירה, עבודה וכסף",      description: "עבודה, פרנסה, עסקים והחלטות כלכליות" },
  { slug: "spiritual-growth", name: "התפתחות רוחנית",          description: "צמיחה אישית, מודעות וחיבור פנימי" },
  { slug: "general",          name: "התייעצות ודיונים כלליים", description: "כל מה שלא נכנס לקטגוריה אחרת" },
  { slug: "beginners",        name: "לימוד טארוט למתחילים",    description: "צעדים ראשונים, שאלות בסיס ותרגול" },
];

const app = document.getElementById("app");
const nav = document.getElementById("main-nav");

document.getElementById("forum-name").textContent = FORUM_NAME || "פורום טארוט";
document.getElementById("forum-tagline").textContent = FORUM_TAGLINE || "";
document.title = `${FORUM_NAME || "פורום טארוט"} — דיונים, שאלות ופירושים`;
if (!sb) document.getElementById("setup-banner").hidden = false;

/* ---------- עזרים ---------- */

const esc = (s) => String(s ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

const fmtDate = (iso) => {
  const d = new Date(iso);
  return d.toLocaleString("he-IL", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
};

let toastTimer;
function toast(msg, isError = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.className = "toast" + (isError ? " error" : "");
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

const isAdmin = () => state.profile?.role === "admin" && !state.profile?.is_blocked;
const displayName = (p) => p?.display_name || p?.username || "משתמש";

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
  if (/duplicate key|unique/i.test(m)) return "הכינוי כבר תפוס, בחרו כינוי אחר";
  if (/row-level security|violates/i.test(m)) return "אין הרשאה לבצע פעולה זו (ייתכן שהחשבון חסום או הדיון נעול)";
  return m;
}

/* ---------- ניווט עליון ---------- */

function renderNav() {
  const p = state.profile;
  nav.innerHTML = `
    <a href="#/">בית</a>
    <a href="#/new">דיון חדש</a>
    ${state.user ? `
      <a href="#/bookmarks">הסימניות שלי</a>
      <a href="#/profile">הפרופיל שלי</a>
      ${isAdmin() ? `<a href="#/admin">ניהול</a>` : ""}
      <span class="who">שלום, ${esc(displayName(p))}${isAdmin() ? " (מנהל)" : ""}</span>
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
  state.likes.clear(); state.bookmarks.clear();
  if (!sb || !state.user) return;
  const [likes, marks] = await Promise.all([
    sb.from("thread_likes").select("thread_id").eq("user_id", state.user.id),
    sb.from("thread_bookmarks").select("thread_id").eq("user_id", state.user.id),
  ]);
  (likes.data || []).forEach((r) => state.likes.add(r.thread_id));
  (marks.data || []).forEach((r) => state.bookmarks.add(r.thread_id));
}

const THREAD_SELECT =
  "*, author:profiles!threads_author_id_fkey(username,display_name,role), category:categories(name,slug)";
const POST_SELECT =
  "*, author:profiles!posts_author_id_fkey(username,display_name,role)";

function threadCard(t) {
  return `
  <article class="thread-card">
    <div class="meta">
      ${t.is_pinned ? `<span class="badge pinned">📌 נעוץ</span>` : ""}
      ${t.is_locked ? `<span class="badge locked">🔒 נעול</span>` : ""}
      <a class="badge" href="#/category/${esc(t.category?.slug || "")}">${esc(t.category?.name || "")}</a>
    </div>
    <h2 class="thread-title"><a href="#/thread/${t.id}">${esc(t.title)}</a></h2>
    <p class="thread-excerpt">${esc(t.body)}</p>
    <div class="meta">
      <span>✍️ <a href="#/user/${encodeURIComponent(t.author?.username || "")}">${esc(displayName(t.author))}</a></span>
      <span>🕐 ${fmtDate(t.created_at)}</span>
      <span>💬 ${t.reply_count} תגובות</span>
      <span>⭐ ${t.likes_count} מעניין</span>
      <span>👁️ ${t.view_count}</span>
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

/* ---------- דף הבית / רשימת דיונים ---------- */

async function viewHome(params) {
  const sort = params.get("sort") === "popular" ? "popular" : "latest";
  const q = (params.get("q") || "").trim();
  const catSlug = params.get("cat") || "";
  const cat = state.categories.find((c) => c.slug === catSlug);

  app.innerHTML = `
    <section class="hero">
      <h1>🔮 ${esc(FORUM_NAME || "פורום טארוט")}</h1>
      <p>מרחב קהילתי לשאלות, דיונים ופירושים בקלפי הטארוט — משמעות קלפים, פריסות,
         אהבה וזוגיות, קריירה וכסף והתפתחות רוחנית. הצפייה חופשית לכולם.</p>
      <a class="btn" href="#/new">✍️ פתיחת דיון חדש</a>
    </section>
    ${categoryChips(catSlug)}
    ${cat ? `<h2 class="section-title">${esc(cat.name)}</h2>
             <p class="hint">${esc(cat.description || "")}</p>` : ""}
    <div class="toolbar">
      <div class="tabs" role="tablist">
        <a class="btn btn-small ${sort === "latest" ? "" : "btn-ghost"}"
           href="#/${catSlug ? `category/${catSlug}` : ""}">🕐 אחרונים</a>
        <a class="btn btn-small ${sort === "popular" ? "" : "btn-ghost"}"
           href="#/${catSlug ? `category/${catSlug}` : ""}?sort=popular">⭐ פופולריים</a>
      </div>
      <form class="search-box" id="search-form">
        <input type="search" name="q" placeholder="חיפוש דיונים…" value="${esc(q)}" maxlength="80">
        <button class="btn btn-ghost btn-small" type="submit">חיפוש</button>
      </form>
    </div>
    <div id="thread-list" class="thread-list"><div class="loading">טוען דיונים…</div></div>`;

  document.getElementById("search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = new FormData(e.target).get("q").trim();
    const base = catSlug ? `#/category/${catSlug}` : "#/";
    go(val ? `${base}?q=${encodeURIComponent(val)}` : base);
  });

  const listEl = document.getElementById("thread-list");
  if (!sb) {
    listEl.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase (ראו הודעה למעלה והוראות ב-README).
      אחרי החיבור יופיעו כאן הדיונים.</div>`;
    return;
  }

  let query = sb.from("threads").select(THREAD_SELECT).limit(50);
  if (cat?.id) query = query.eq("category_id", cat.id);
  if (q) {
    const safe = q.replaceAll("%", "").replaceAll(",", " ");
    query = query.or(`title.ilike.%${safe}%,body.ilike.%${safe}%`);
  }
  query = sort === "popular"
    ? query.order("is_pinned", { ascending: false })
           .order("likes_count", { ascending: false })
           .order("reply_count", { ascending: false })
    : query.order("is_pinned", { ascending: false })
           .order("created_at", { ascending: false });

  const { data, error } = await query;
  if (error) { listEl.innerHTML = `<div class="error-box">${esc(errText(error))}</div>`; return; }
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
  return `
  <article class="post ${isReply ? "reply" : ""}" id="post-${post.id}">
    <div class="meta">
      <span>✍️ <a href="#/user/${encodeURIComponent(post.author?.username || "")}">${esc(displayName(post.author))}</a>
        ${post.author?.role === "admin" ? `<span class="tag-admin">מנהל</span>` : ""}</span>
      <span>🕐 ${fmtDate(post.created_at)}</span>
      ${post.updated_at !== post.created_at ? `<span>(נערך)</span>` : ""}
    </div>
    <div class="post-body" data-body>${esc(post.body)}</div>
    <div class="actions">
      <button class="btn btn-ghost btn-small" data-action="reply" data-id="${post.id}">↩️ השבה</button>
      ${mine ? `<button class="btn btn-ghost btn-small" data-action="edit-post" data-id="${post.id}">✏️ עריכה</button>` : ""}
      ${canManage ? `<button class="btn btn-danger btn-small" data-action="delete-post" data-id="${post.id}">🗑️ מחיקה</button>` : ""}
    </div>
    <div class="reply-slot" id="reply-slot-${post.id}"></div>
  </article>`;
}

async function viewThread(id) {
  if (!sb) { app.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase.</div>`; return; }
  app.innerHTML = `<div class="loading">טוען דיון…</div>`;

  const [{ data: t, error }, { data: posts }] = await Promise.all([
    sb.from("threads").select(THREAD_SELECT).eq("id", id).single(),
    sb.from("posts").select(POST_SELECT).eq("thread_id", id).order("created_at"),
  ]);
  if (error || !t) {
    app.innerHTML = `<div class="empty">הדיון לא נמצא. <a href="#/">חזרה לבית</a></div>`;
    return;
  }
  sb.rpc("increment_thread_views", { p_thread_id: id }).then(() => {}, () => {});

  const mine = state.user && t.author_id === state.user.id;
  const topLevel = (posts || []).filter((p) => !p.parent_id);
  const repliesOf = (pid) => (posts || []).filter((p) => p.parent_id === pid);
  const liked = state.likes.has(t.id);
  const marked = state.bookmarks.has(t.id);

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
        <span>✍️ <a href="#/user/${encodeURIComponent(t.author?.username || "")}">${esc(displayName(t.author))}</a>
          ${t.author?.role === "admin" ? `<span class="tag-admin">מנהל</span>` : ""}</span>
        <span>🕐 ${fmtDate(t.created_at)}</span>
        <span>💬 ${t.reply_count} תגובות</span>
        <span>👁️ ${t.view_count + 1}</span>
      </div>
      <div class="post-body">${esc(t.body)}</div>
      <div class="actions">
        <button class="btn btn-small ${liked ? "active" : "btn-ghost"}" data-action="like" data-id="${t.id}">
          ⭐ מעניין (${t.likes_count})</button>
        <button class="btn btn-small ${marked ? "active" : "btn-ghost"}" data-action="bookmark" data-id="${t.id}">
          🔖 ${marked ? "בסימניות" : "שמירה לסימניות"}</button>
        ${mine ? `<a class="btn btn-ghost btn-small" href="#/edit-thread/${t.id}">✏️ עריכה</a>` : ""}
        ${(mine || isAdmin()) ? `<button class="btn btn-danger btn-small" data-action="delete-thread" data-id="${t.id}">🗑️ מחיקת דיון</button>` : ""}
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
             <label>התגובה שלכם
               <textarea name="body" rows="4" required minlength="1" maxlength="10000"
                 placeholder="כתבו תגובה מכבדת ומועילה…"></textarea></label>
             <div class="hp"><label>אל תמלאו<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>
             <div class="form-actions"><button class="btn" type="submit">פרסום תגובה</button></div>
           </form>`
           : `<p>כדי להגיב יש <a href="#/login?next=${encodeURIComponent("#/thread/" + t.id)}">להתחבר</a>
              או <a href="#/register">להירשם</a>.</p>`}
         </section>`}`;

  const form = document.getElementById("post-form");
  if (form) form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = new FormData(form).get("body").trim();
    if (!spamCheck(body, form) || !clientRateLimit("post", 10)) return;
    const btn = form.querySelector("button[type=submit]"); btn.disabled = true;
    const { error: err } = await sb.from("posts")
      .insert({ thread_id: t.id, author_id: state.user.id, body });
    if (err) { toast(errText(err), true); btn.disabled = false; return; }
    toast("התגובה פורסמה");
    viewThread(t.id);
  });

  // טפסי השבה לתגובה (נפתחים בלחיצה, מטופלים בהאצלת אירועים למטה)
  app.dataset.threadId = t.id;
}

function replyFormHtml(parentId) {
  if (!state.user) return `<p class="hint">כדי להשיב יש <a href="#/login">להתחבר</a>.</p>`;
  return `
  <form class="reply-form" data-parent="${parentId}">
    <label>השבה לתגובה
      <textarea name="body" rows="3" required maxlength="10000" placeholder="כתבו השבה…"></textarea></label>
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
  if (state.profile?.is_blocked) {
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
        <label>תוכן הדיון / השאלה
          <textarea name="body" rows="8" required minlength="2" maxlength="10000"
            placeholder="ספרו על השאלה, הקלפים שיצאו וההקשר…">${esc(existing?.body || "")}</textarea></label>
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
      category_id: fd.get("category_id"),
      title: fd.get("title").trim(),
      body: fd.get("body").trim(),
    };
    if (!spamCheck(payload.title + payload.body, e.target)) return;
    if (!existing && !clientRateLimit("thread", 60)) return;
    const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;

    if (existing) {
      const { error } = await sb.from("threads").update(payload).eq("id", existing.id);
      if (error) { toast(errText(error), true); btn.disabled = false; return; }
      toast("הדיון עודכן"); go(`#/thread/${existing.id}`);
    } else {
      const { data, error } = await sb.from("threads")
        .insert({ ...payload, author_id: state.user.id }).select("id").single();
      if (error) { toast(errText(error), true); btn.disabled = false; return; }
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
        <label>כינוי משתמש <span class="hint">(יוצג בפורום, 2–30 תווים)</span>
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

/* ---------- פרופיל ---------- */

async function viewProfile() {
  if (!requireLogin("#/profile")) return;
  if (!authGuardConfigured()) return;
  const p = state.profile;
  app.innerHTML = `
    <section class="form-card">
      <h1>הפרופיל שלי</h1>
      <p class="hint">אימייל: <span dir="ltr">${esc(state.user.email)}</span>
        ${isAdmin() ? ` · <span class="tag-admin">מנהל פורום</span>` : ""}
        ${p?.is_blocked ? ` · <span class="tag-blocked">החשבון חסום מפרסום</span>` : ""}</p>
      <form id="profile-form">
        <label>כינוי משתמש
          <input type="text" name="username" required minlength="2" maxlength="30" value="${esc(p?.username || "")}"></label>
        <label>שם תצוגה
          <input type="text" name="display_name" maxlength="60" value="${esc(p?.display_name || "")}"></label>
        <label>קצת עליי
          <textarea name="bio" rows="3" maxlength="500" placeholder="למשל: קוראת טארוט, אוהבת פריסות קלטיות…">${esc(p?.bio || "")}</textarea></label>
        <div class="form-actions"><button class="btn" type="submit">שמירת פרופיל</button></div>
        <div id="profile-msg"></div>
      </form>
    </section>
    <h2 class="section-title">הדיונים שלי</h2>
    <div id="my-threads" class="thread-list"><div class="loading">טוען…</div></div>`;

  document.getElementById("profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const { error } = await sb.from("profiles").update({
      username: fd.get("username").trim(),
      display_name: fd.get("display_name").trim() || null,
      bio: fd.get("bio").trim() || null,
    }).eq("id", state.user.id);
    const msg = document.getElementById("profile-msg");
    if (error) { msg.innerHTML = `<div class="error-box">${esc(errText(error))}</div>`; return; }
    await loadProfile(); renderNav();
    msg.innerHTML = `<div class="notice">הפרופיל נשמר.</div>`;
  });

  const { data } = await sb.from("threads").select(THREAD_SELECT)
    .eq("author_id", state.user.id).order("created_at", { ascending: false }).limit(50);
  document.getElementById("my-threads").innerHTML = data?.length
    ? data.map(threadCard).join("")
    : `<div class="empty">עדיין לא פתחתם דיונים. <a href="#/new">פתיחת דיון ראשון</a></div>`;
}

async function viewUser(username) {
  if (!sb) { app.innerHTML = `<div class="empty">הפורום ממתין לחיבור ל-Supabase.</div>`; return; }
  app.innerHTML = `<div class="loading">טוען פרופיל…</div>`;
  const { data: p } = await sb.from("profiles").select("*").eq("username", username).single();
  if (!p) { app.innerHTML = `<div class="empty">המשתמש לא נמצא.</div>`; return; }
  const { data: threads } = await sb.from("threads").select(THREAD_SELECT)
    .eq("author_id", p.id).order("created_at", { ascending: false }).limit(50);
  app.innerHTML = `
    <section class="thread-head">
      <h1>${esc(displayName(p))} ${p.role === "admin" ? `<span class="tag-admin">(מנהל)</span>` : ""}</h1>
      <div class="meta"><span>@${esc(p.username)}</span><span>חבר/ה מאז ${fmtDate(p.created_at)}</span></div>
      ${p.bio ? `<div class="post-body">${esc(p.bio)}</div>` : ""}
    </section>
    <h2 class="section-title">דיונים של ${esc(displayName(p))}</h2>
    <div class="thread-list">${threads?.length ? threads.map(threadCard).join("")
      : `<div class="empty">אין דיונים עדיין.</div>`}</div>`;
}

async function viewBookmarks() {
  if (!requireLogin("#/bookmarks")) return;
  if (!authGuardConfigured()) return;
  app.innerHTML = `<h2 class="section-title">🔖 הסימניות שלי</h2>
    <div class="thread-list" id="bm-list"><div class="loading">טוען…</div></div>`;
  const { data: marks } = await sb.from("thread_bookmarks")
    .select("thread_id, created_at").eq("user_id", state.user.id)
    .order("created_at", { ascending: false });
  const ids = (marks || []).map((m) => m.thread_id);
  if (!ids.length) {
    document.getElementById("bm-list").innerHTML =
      `<div class="empty">אין סימניות עדיין. בתוך דיון לחצו ״שמירה לסימניות״.</div>`;
    return;
  }
  const { data } = await sb.from("threads").select(THREAD_SELECT).in("id", ids);
  const byId = new Map((data || []).map((t) => [t.id, t]));
  document.getElementById("bm-list").innerHTML =
    ids.map((id) => byId.get(id)).filter(Boolean).map(threadCard).join("");
}

/* ---------- ממשק ניהול ---------- */

async function viewAdmin() {
  if (!requireLogin("#/admin")) return;
  if (!authGuardConfigured()) return;
  if (!isAdmin()) {
    app.innerHTML = `<div class="empty">אזור זה מיועד למנהלי הפורום בלבד.</div>`; return;
  }
  app.innerHTML = `<div class="loading">טוען ניהול…</div>`;

  const [{ data: users }, { data: recent }] = await Promise.all([
    sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(200),
    sb.from("threads").select(THREAD_SELECT).order("created_at", { ascending: false }).limit(20),
  ]);

  app.innerHTML = `
    <h2 class="section-title">🛡️ ניהול הפורום</h2>

    <h3 class="section-title">משתמשים (${(users || []).length})</h3>
    <div class="table-scroll"><table>
      <thead><tr><th>כינוי</th><th>שם תצוגה</th><th>תפקיד</th><th>סטטוס</th><th>הצטרף</th><th>פעולות</th></tr></thead>
      <tbody>
      ${(users || []).map((u) => `
        <tr>
          <td><a href="#/user/${encodeURIComponent(u.username)}">${esc(u.username)}</a></td>
          <td>${esc(u.display_name || "—")}</td>
          <td>${u.role === "admin" ? `<span class="tag-admin">מנהל</span>` : "משתמש"}</td>
          <td>${u.is_blocked ? `<span class="tag-blocked">חסום</span>` : "פעיל"}</td>
          <td>${fmtDate(u.created_at)}</td>
          <td>
            ${u.id === state.user.id ? `<span class="hint">זה אתם</span>` : `
            <button class="btn btn-ghost btn-small" data-action="admin-toggle-block" data-id="${u.id}" data-val="${u.is_blocked}">
              ${u.is_blocked ? "ביטול חסימה" : "חסימה"}</button>
            <button class="btn btn-ghost btn-small" data-action="admin-toggle-role" data-id="${u.id}" data-val="${u.role}">
              ${u.role === "admin" ? "הסרת ניהול" : "הפיכה למנהל"}</button>`}
          </td>
        </tr>`).join("")}
      </tbody></table></div>

    <h3 class="section-title">קטגוריות</h3>
    <div class="table-scroll"><table>
      <thead><tr><th>שם</th><th>Slug</th><th>תיאור</th><th>סדר</th><th>פעולות</th></tr></thead>
      <tbody>
      ${state.categories.filter((c) => c.id).map((c) => `
        <tr>
          <td>${esc(c.name)}</td><td dir="ltr">${esc(c.slug)}</td>
          <td>${esc(c.description || "—")}</td><td>${c.sort_order}</td>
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
        <label>Slug <span class="hint">(אנגלית קטנה, מספרים ומקפים — מופיע בכתובת)</span>
          <input type="text" name="slug" required pattern="[a-z0-9-]+" dir="ltr" placeholder="my-category"></label>
        <label>תיאור
          <input type="text" name="description" maxlength="300"></label>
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
    <p class="hint">מחיקת דיונים/תגובות, נעילה ונעיצה נעשות מתוך עמוד הדיון עצמו.</p>`;

  const form = document.getElementById("category-form");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      name: fd.get("name").trim(),
      slug: fd.get("slug").trim().toLowerCase(),
      description: fd.get("description").trim() || null,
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
    btn.disabled = true;
    const { error } = set.has(id)
      ? await sb.from(table).delete().eq("thread_id", id).eq("user_id", state.user.id)
      : await sb.from(table).insert({ thread_id: id, user_id: state.user.id });
    if (error) { toast(errText(error), true); btn.disabled = false; return; }
    set.has(id) ? set.delete(id) : set.add(id);
    refreshThreadView();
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
    toast("התגובה נמחקה"); refreshThreadView();
    return;
  }

  if (action === "delete-thread") {
    if (!confirm("למחוק את הדיון וכל התגובות שלו? פעולה זו אינה הפיכה.")) return;
    const { error } = await sb.from("threads").delete().eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast("הדיון נמחק"); go("#/");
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
      .update({ is_blocked: !blocked }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast(blocked ? "החסימה בוטלה" : "המשתמש נחסם"); viewAdmin();
    return;
  }

  if (action === "admin-toggle-role") {
    const isAdm = btn.dataset.val === "admin";
    if (!confirm(isAdm ? "להסיר הרשאות מנהל?" : "להעניק הרשאות מנהל מלאות?")) return;
    const { error } = await sb.from("profiles")
      .update({ role: isAdm ? "user" : "admin" }).eq("id", id);
    if (error) { toast(errText(error), true); return; }
    toast("התפקיד עודכן"); viewAdmin();
    return;
  }

  if (action === "admin-edit-category") {
    const c = state.categories.find((x) => x.id === id);
    const form = document.getElementById("category-form");
    if (!c || !form) return;
    const els = form.elements;
    els.namedItem("id").value = c.id;
    els.namedItem("name").value = c.name;
    els.namedItem("slug").value = c.slug;
    els.namedItem("description").value = c.description || "";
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
    const { error } = await sb.from("posts").insert({
      thread_id: app.dataset.threadId,
      parent_id: replyForm.dataset.parent,
      author_id: state.user.id,
      body,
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
  // קישורי Auth של Supabase מגיעים כ-#access_token=... — לא ניתוב שלנו
  if (!hash.startsWith("#/")) return;
  const [path, queryString] = hash.slice(2).split("?");
  const params = new URLSearchParams(queryString || "");
  const parts = path.split("/").filter(Boolean);
  app.dataset.threadId = "";
  window.scrollTo(0, 0);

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
  if (parts[0] === "admin") return viewAdmin();
  if (parts[0] === "user" && parts[1]) return viewUser(decodeURIComponent(parts[1]));
  app.innerHTML = `<div class="empty">העמוד לא נמצא. <a href="#/">חזרה לבית</a></div>`;
}

/* ---------- אתחול ---------- */

async function init() {
  await loadCategories();
  if (sb) {
    const { data } = await sb.auth.getSession();
    state.user = data.session?.user || null;
    await loadProfile();
    await loadMyMarks();
    sb.auth.onAuthStateChange(async (event, session) => {
      state.user = session?.user || null;
      await loadProfile();
      await loadMyMarks();
      renderNav();
      if (event === "PASSWORD_RECOVERY") { go("#/reset-password"); route(); }
      else if (event === "SIGNED_OUT") route();
    });
  }
  renderNav();
  window.addEventListener("hashchange", route);
  route();
}

init();
