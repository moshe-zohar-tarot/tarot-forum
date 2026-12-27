-- ============================================================
-- פורום טארוט שדרוג רביעי: דשבורד ניהול, הגדרות אתר ומדידה
-- מיגרציה תוספתית בלבד, בלי מחיקת נתונים ובטוחה להרצה חוזרת
-- סדר הרצה: בפורום קיים מריצים קודם את upgrade.sql, אחר כך
-- upgrade2.sql, אחר כך upgrade3.sql ורק אחר כך את הקובץ הזה
-- הרצה דרך Supabase Dashboard בתוך SQL Editor בהדבקת כל הקובץ
-- ולחיצה על Run. אם מופיעה אזהרת destructive על החלפת מדיניות,
-- מאשרים: מדובר בהחלפת מדיניות בלבד, לא במחיקת נתונים
-- מזהי תוכן הם bigint identity ומזהי משתמש הם uuid, כמו בשאר הפורום
-- הכול במסלול החינמי של Supabase, בלי מנוי ובלי כרטיס אשראי
-- ============================================================

-- ------------------------------------------------------------
-- צפיות בעמודים: מדידה פנימית חינמית לדשבורד המנהל
-- כל מבקר יכול לרשום צפייה, אבל רק מנהל יכול לקרוא את הנתונים
-- שימו לב: הכנסה מהאתר צריכה להיות בלי בקשת returning,
-- כי קריאת השורות מותרת למנהל בלבד
-- ------------------------------------------------------------

create table if not exists public.page_views (
  id         bigint generated always as identity primary key,
  path       text not null check (char_length(path) between 1 and 500),
  referrer   text check (referrer is null or char_length(referrer) <= 1000),
  user_agent text check (user_agent is null or char_length(user_agent) <= 512),
  created_at timestamptz not null default now()
);

create index if not exists idx_page_views_created_at
  on public.page_views(created_at desc);
create index if not exists idx_page_views_path_created
  on public.page_views(path, created_at desc);

alter table public.page_views enable row level security;

drop policy if exists page_views_insert on public.page_views;
create policy page_views_insert on public.page_views
  for insert to anon, authenticated
  with check (char_length(path) between 1 and 500
              and (referrer is null or char_length(referrer) <= 1000)
              and (user_agent is null or char_length(user_agent) <= 512));

drop policy if exists page_views_select on public.page_views;
create policy page_views_select on public.page_views
  for select to authenticated using (public.is_admin());

drop policy if exists page_views_update on public.page_views;
create policy page_views_update on public.page_views
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists page_views_delete on public.page_views;
create policy page_views_delete on public.page_views
  for delete to authenticated using (public.is_admin());

-- ------------------------------------------------------------
-- הגדרות אתר: שם, סלוגן, וואטסאפ, מבצע והודעת מערכת
-- כולם קוראים את ההגדרות כדי שהאתר יציג אותן, רק מנהל משנה
-- ------------------------------------------------------------

create table if not exists public.site_settings (
  key        text primary key check (char_length(key) between 1 and 100),
  value      text check (value is null or char_length(value) <= 4000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

drop trigger if exists site_settings_touch_updated_at on public.site_settings;
create trigger site_settings_touch_updated_at
  before update on public.site_settings
  for each row execute function public.touch_updated_at();

alter table public.site_settings enable row level security;

drop policy if exists site_settings_select on public.site_settings;
create policy site_settings_select on public.site_settings
  for select to anon, authenticated using (true);

drop policy if exists site_settings_insert on public.site_settings;
create policy site_settings_insert on public.site_settings
  for insert to authenticated with check (public.is_admin());

drop policy if exists site_settings_update on public.site_settings;
create policy site_settings_update on public.site_settings
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists site_settings_delete on public.site_settings;
create policy site_settings_delete on public.site_settings
  for delete to authenticated using (public.is_admin());

-- ערכי ברירת מחדל. בהרצה חוזרת ערכים קיימים לא נדרסים,
-- כדי לא למחוק שינויים שהמנהל עשה דרך הדשבורד
insert into public.site_settings (key, value) values
  ('site_name', 'משה זוהר | פורום הטארוט והמיסטיקה'),
  ('site_slogan', 'המקום שבו הסמלים מקבלים משמעות'),
  ('whatsapp_number', '972522395321'),
  ('contact_email', 'moshe42z@icloud.com'),
  ('promo_enabled', 'true'),
  ('promo_price', '70'),
  ('promo_title', 'שאלה אחת ממוקדת בטארוט'),
  ('promo_text', 'שאלה אחת ממוקדת בטארוט במחיר 70 שקלים בלבד. שלחו הודעה בוואטסאפ וקבלו הכוונה אישית וברורה.'),
  ('promo_whatsapp_message', 'משה אני רוצה שאלה אחת ממוקדת בטארוט'),
  ('promo_delay_seconds', '25'),
  ('announcement_enabled', 'false'),
  ('announcement_text', '')
on conflict (key) do nothing;

-- ------------------------------------------------------------
-- פניות מטופס יצירת קשר: נשמרות במסד כדי שלא ילכו לאיבוד
-- כל מבקר יכול לשלוח פנייה, רק מנהל קורא ומסמן כטופלה
-- גם כאן הכנסה מהאתר צריכה להיות בלי בקשת returning
-- ------------------------------------------------------------

create table if not exists public.contact_leads (
  id         bigint generated always as identity primary key,
  full_name  text not null check (char_length(trim(full_name)) between 2 and 120),
  phone      text not null check (char_length(trim(phone)) between 5 and 30),
  message    text not null check (char_length(trim(message)) between 2 and 2000),
  is_handled boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_contact_leads_created_at
  on public.contact_leads(created_at desc);
create index if not exists idx_contact_leads_handled_created
  on public.contact_leads(is_handled, created_at desc);

alter table public.contact_leads enable row level security;

drop policy if exists contact_leads_insert on public.contact_leads;
create policy contact_leads_insert on public.contact_leads
  for insert to anon, authenticated
  with check (char_length(trim(full_name)) between 2 and 120
              and char_length(trim(phone)) between 5 and 30
              and char_length(trim(message)) between 2 and 2000
              and is_handled = false);

drop policy if exists contact_leads_select on public.contact_leads;
create policy contact_leads_select on public.contact_leads
  for select to authenticated using (public.is_admin());

drop policy if exists contact_leads_update on public.contact_leads;
create policy contact_leads_update on public.contact_leads
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists contact_leads_delete on public.contact_leads;
create policy contact_leads_delete on public.contact_leads
  for delete to authenticated using (public.is_admin());

-- ------------------------------------------------------------
-- יומן פעילות ניהולי: מי עשה מה ומתי
-- משתמש מחובר יכול לרשום רק פעולות בשם עצמו, רק מנהל קורא
-- אין מדיניות עדכון או מחיקה, כדי שהיומן יישאר כפי שנרשם
-- ------------------------------------------------------------

create table if not exists public.activity_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profiles(id) on delete set null,
  action      text not null check (char_length(trim(action)) between 1 and 100),
  entity_type text check (entity_type is null or char_length(entity_type) <= 100),
  entity_id   text check (entity_id is null or char_length(entity_id) <= 100),
  details     text check (details is null or char_length(details) <= 2000),
  created_at  timestamptz not null default now()
);

create index if not exists idx_activity_log_created_at
  on public.activity_log(created_at desc);
create index if not exists idx_activity_log_actor_created
  on public.activity_log(actor_id, created_at desc);
create index if not exists idx_activity_log_entity
  on public.activity_log(entity_type, entity_id, created_at desc);

alter table public.activity_log enable row level security;

drop policy if exists activity_log_insert on public.activity_log;
create policy activity_log_insert on public.activity_log
  for insert to authenticated
  with check (actor_id = auth.uid()
              and char_length(trim(action)) between 1 and 100
              and (entity_type is null or char_length(entity_type) <= 100)
              and (entity_id is null or char_length(entity_id) <= 100)
              and (details is null or char_length(details) <= 2000));

drop policy if exists activity_log_select on public.activity_log;
create policy activity_log_select on public.activity_log
  for select to authenticated using (public.is_admin());

-- ------------------------------------------------------------
-- גרסאות קודמות של מאמרים, לשחזור עריכה מהדשבורד
-- מנהל בלבד קורא, יוצר ומוחק גרסאות. אין עדכון של גרסה קיימת
-- ------------------------------------------------------------

create table if not exists public.article_revisions (
  id               bigint generated always as identity primary key,
  article_id       bigint not null
                   references public.articles(id) on delete cascade,
  title            text check (title is null or char_length(title) <= 300),
  excerpt          text check (excerpt is null or char_length(excerpt) <= 1000),
  body             text check (body is null or char_length(body) <= 100000),
  cover_image      text check (cover_image is null or char_length(cover_image) <= 1000),
  meta_title       text check (meta_title is null or char_length(meta_title) <= 300),
  meta_description text check (meta_description is null
                               or char_length(meta_description) <= 500),
  created_at       timestamptz not null default now(),
  created_by       uuid references public.profiles(id) on delete set null
);

create index if not exists idx_article_revisions_article_created
  on public.article_revisions(article_id, created_at desc);

alter table public.article_revisions enable row level security;

drop policy if exists article_revisions_select on public.article_revisions;
create policy article_revisions_select on public.article_revisions
  for select to authenticated using (public.is_admin());

drop policy if exists article_revisions_insert on public.article_revisions;
create policy article_revisions_insert on public.article_revisions
  for insert to authenticated with check (public.is_admin());

drop policy if exists article_revisions_delete on public.article_revisions;
create policy article_revisions_delete on public.article_revisions
  for delete to authenticated using (public.is_admin());

-- ------------------------------------------------------------
-- מאמרים: פרסום מתוזמן ושדות מטא למנועי חיפוש
-- publish_at ריק פירושו פרסום מיידי כמו עד היום.
-- מאמר מפורסם עם publish_at עתידי לא נראה לציבור עד שיגיע הזמן,
-- אבל מנהל רואה הכול, כולל טיוטות ומאמרים מתוזמנים
-- ------------------------------------------------------------

alter table public.articles
  add column if not exists publish_at timestamptz;

alter table public.articles
  add column if not exists meta_title text
    check (meta_title is null or char_length(meta_title) <= 300);

alter table public.articles
  add column if not exists meta_description text
    check (meta_description is null or char_length(meta_description) <= 500);

create index if not exists idx_articles_publish_at
  on public.articles(is_published, publish_at);

-- החלפת מדיניות הקריאה הציבורית בלבד. מדיניות היצירה, העדכון
-- והמחיקה של מאמרים מ-upgrade3.sql נשארות כפי שהן, למנהל בלבד
drop policy if exists articles_select on public.articles;
create policy articles_select on public.articles
  for select using (
    public.is_admin()
    or (is_published = true
        and (publish_at is null or publish_at <= now()))
  );

-- ספירת צפיות לא נספרת למאמר שטרם הגיע זמן הפרסום שלו
create or replace function public.increment_article_views(aid bigint)
returns void language sql security definer set search_path = public
as $$
  update public.articles
  set views_count = views_count + 1
  where id = aid
    and is_published = true
    and (publish_at is null or publish_at <= now());
$$;
grant execute on function public.increment_article_views(bigint)
  to anon, authenticated;

-- ------------------------------------------------------------
-- הרשאות גישה לממשק הנתונים
-- מדיניות השורות קובעת בפועל מי קורא ומי כותב מה
-- ------------------------------------------------------------

grant usage on schema public to anon, authenticated;

grant insert on public.page_views to anon, authenticated;
grant select, update, delete on public.page_views to authenticated;

grant select on public.site_settings to anon, authenticated;
grant insert, update, delete on public.site_settings to authenticated;

grant insert on public.contact_leads to anon, authenticated;
grant select, update, delete on public.contact_leads to authenticated;

grant insert, select on public.activity_log to authenticated;

grant select, insert, delete on public.article_revisions to authenticated;

grant select on public.articles to anon, authenticated;
grant insert, update, delete on public.articles to authenticated;

-- מזהי bigint נוצרים מרצפים. הרשאת הרצף ניתנת רק לטבלאות
-- שהמבקר או המשתמש המחובר מכניסים אליהן שורות בעצמם
grant usage, select on sequence public.page_views_id_seq
  to anon, authenticated;
grant usage, select on sequence public.contact_leads_id_seq
  to anon, authenticated;
grant usage, select on sequence public.activity_log_id_seq
  to authenticated;
grant usage, select on sequence public.article_revisions_id_seq
  to authenticated;
grant usage, select on all sequences in schema public to authenticated;
