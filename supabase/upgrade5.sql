-- ============================================================
-- פורום טארוט שדרוג חמישי: חיזוק אבטחה
-- מטרה: שלא יוכלו להשתלט על הפורום. הרשאות מנהל נאכפות
-- בצד השרת בלבד, משתמש רגיל לא יכול להפוך למנהל, לזייף
-- מונים, לנעוץ דיונים, למחוק תוכן של אחרים או להציף ספאם.
-- מיגרציה תוספתית בלבד, בלי מחיקת נתונים, בטוחה להרצה חוזרת.
-- סדר הרצה: אחרי upgrade.sql, upgrade2.sql, upgrade3.sql,
-- upgrade4.sql. הרצה דרך Supabase Dashboard בתוך SQL Editor.
-- אם מופיעה אזהרת destructive על החלפת מדיניות, מאשרים:
-- מדובר בהחלפת מדיניות ובהוספת טריגרי הגנה, לא במחיקת נתונים.
-- מזהי תוכן bigint ומזהי משתמש uuid, כמו בשאר הפורום.
-- הכול במסלול החינמי של Supabase, בלי מנוי ובלי כרטיס אשראי.
-- שימו לב: אין אבטחה מוחלטת. הצעד הקריטי הנוסף הוא אימות
-- דו שלבי בחשבונות GitHub ו Supabase של בעל האתר.
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- 1. RLS מופעל בכל טבלאות הפורום, בלי יוצא מן הכלל
-- ------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','categories','threads','posts','thread_likes',
    'post_likes','thread_bookmarks','conversations','messages',
    'notifications','reports','user_follows','polls',
    'poll_options','poll_votes','articles','page_views',
    'site_settings','contact_leads','activity_log',
    'article_revisions'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------
-- 2. הרשאות גישה מינימליות ל Data API
-- מבטלים הרשאות רחבות קודמות ומחזירים רק את הנדרש.
-- ה RLS קובע בפועל מי רואה ומי כותב מה.
-- ------------------------------------------------------------

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

grant usage on schema public to anon, authenticated;

-- אורח: קריאת תוכן ציבורי בלבד, בלי שדה החסימה של פרופילים
grant select (id, username, display_name, bio, avatar_url, role,
              created_at, location)
  on public.profiles to anon;
grant select on public.categories, public.threads, public.posts,
  public.thread_likes, public.post_likes, public.user_follows,
  public.polls, public.poll_options, public.poll_votes,
  public.articles, public.site_settings to anon;
grant insert on public.page_views, public.contact_leads to anon;

-- משתמש מחובר: קריאה ציבורית וכתיבה כפופה ל RLS.
-- אין מחיקת פרופילים מהאתר בכלל, כדי שלא יימחק חשבון מנהל.
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.categories,
  public.threads, public.posts, public.thread_likes,
  public.post_likes, public.thread_bookmarks, public.reports,
  public.user_follows, public.polls, public.poll_options,
  public.poll_votes, public.articles to authenticated;
grant select, insert on public.conversations to authenticated;
grant select, insert, update on public.messages to authenticated;
grant select, update, delete on public.notifications to authenticated;
grant insert, select, update, delete on public.page_views to authenticated;
grant select, insert, update, delete on public.site_settings to authenticated;
grant insert, select, update, delete on public.contact_leads to authenticated;
grant insert, select on public.activity_log to authenticated;
grant select, insert, delete on public.article_revisions to authenticated;

-- רצפים למזהי bigint, רק לטבלאות שמכניסים אליהן מהאתר
do $$
declare
  s text;
begin
  foreach s in array array[
    'categories_id_seq','threads_id_seq','posts_id_seq',
    'polls_id_seq','poll_options_id_seq','articles_id_seq',
    'activity_log_id_seq','article_revisions_id_seq'
  ] loop
    if to_regclass('public.' || s) is not null then
      execute format('grant usage, select on sequence public.%I to authenticated', s);
    end if;
  end loop;
  foreach s in array array['page_views_id_seq','contact_leads_id_seq'] loop
    if to_regclass('public.' || s) is not null then
      execute format(
        'grant usage, select on sequence public.%I to anon, authenticated', s);
    end if;
  end loop;
end $$;

-- פונקציות RPC: בלי הרשאת public, רק מי שצריך
revoke all on function public.is_admin() from public;
revoke all on function public.is_banned_user() from public;
revoke all on function public.increment_thread_views(bigint) from public;
revoke all on function public.increment_article_views(bigint) from public;
do $$ begin if to_regprocedure('public.start_conversation(uuid)') is not null then execute 'revoke all on function public.start_conversation(uuid) from public, anon'; end if; end $$;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_banned_user() to anon, authenticated;
grant execute on function public.increment_thread_views(bigint)
  to anon, authenticated;
grant execute on function public.increment_article_views(bigint)
  to anon, authenticated;
do $$ begin if to_regprocedure('public.start_conversation(uuid)') is not null then execute 'grant execute on function public.start_conversation(uuid) to authenticated'; end if; end $$;

-- ------------------------------------------------------------
-- 3. הידוק מדיניות נקודתי
-- ------------------------------------------------------------

-- יצירת פרופיל עצמי רק כחבר רגיל ולא חסום. זה סוגר את הדרך
-- שבה משתמש בלי פרופיל יוצר לעצמו פרופיל מנהל.
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert to authenticated
  with check (auth.uid() = id and role = 'member' and is_banned = false);

-- התראות הן פרטיות: רק הבעלים רואה ומוחק, גם לא מנהל אחר
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications
  for delete to authenticated using (auth.uid() = user_id);

-- פתיחת שיחה רק עם משתמש קיים ולא חסום
drop policy if exists conversations_insert on public.conversations;
create policy conversations_insert on public.conversations
  for insert to authenticated
  with check (
    auth.uid() in (user_a, user_b)
    and not public.is_banned_user()
    and exists (
      select 1 from public.profiles p
      where p.id = case when user_a = auth.uid() then user_b else user_a end
        and p.is_banned = false
    )
  );

-- הגדרות אתר: הציבור קורא רק מפתחות מוכרים ובטוחים להצגה.
-- מפתח לא מוכר שייווצר בעתיד לא ייחשף בטעות.
drop policy if exists site_settings_select on public.site_settings;
create policy site_settings_select on public.site_settings
  for select to anon, authenticated
  using (key in (
    'site_name','site_slogan','whatsapp_number','contact_email',
    'promo_enabled','promo_price','promo_title','promo_text',
    'promo_whatsapp_message','promo_delay_seconds',
    'announcement_enabled','announcement_text'
  ) or public.is_admin());

-- יומן פעילות: רק מנהל רושם, ורק בשם עצמו. אי אפשר לזייף
-- פעולות מנהל ביומן או להציף אותו כמשתמש רגיל.
drop policy if exists activity_log_insert on public.activity_log;
create policy activity_log_insert on public.activity_log
  for insert to authenticated
  with check (actor_id = auth.uid() and public.is_admin()
              and char_length(trim(action)) between 1 and 100
              and (entity_type is null or char_length(entity_type) <= 100)
              and (entity_id is null or char_length(entity_id) <= 100)
              and (details is null or char_length(details) <= 2000));

-- גרסאות מאמרים: מנהל בלבד, ויוצר הגרסה הוא המנהל עצמו
drop policy if exists article_revisions_insert on public.article_revisions;
create policy article_revisions_insert on public.article_revisions
  for insert to authenticated
  with check (public.is_admin()
              and (created_by is null or created_by = auth.uid()));

-- צפיות דף: רק נתיב פנימי קצר, בלי שאילתות ובלי מידע אישי
drop policy if exists page_views_insert on public.page_views;
create policy page_views_insert on public.page_views
  for insert to anon, authenticated
  with check (path like '#/%' and char_length(path) <= 200
              and path not like '%?%'
              and (referrer is null or char_length(referrer) <= 300)
              and (referrer is null or referrer not like '%?%')
              and (user_agent is null or char_length(user_agent) <= 300));

-- ------------------------------------------------------------
-- 4. עזרי בדיקה משותפים
-- ------------------------------------------------------------

-- ספירת קישורים בתוכן, לחסימת ספאם של משתמשים חדשים
create or replace function public.count_links(p_text text)
returns int language sql immutable
as $$
  select coalesce(
    (select count(*)::int
     from regexp_matches(coalesce(p_text, ''),
                         '(https?://|www\.)', 'gi')), 0);
$$;
revoke all on function public.count_links(text) from public, anon, authenticated;

-- האם החשבון חדש, פחות מיממה מההרשמה
create or replace function public.is_new_account(p_user uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select created_at > now() - interval '24 hours'
     from public.profiles where id = p_user), true);
$$;
revoke all on function public.is_new_account(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 5. הגנת פרופילים: תפקיד וחסימה רק בידי מנהל
-- ------------------------------------------------------------

create or replace function public.guard_profile_insert()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  -- הרשמה רגילה עוברת בטריגר auth בלי auth.uid, והיא תמיד
  -- חבר רגיל. יצירה ישירה מהאתר כפופה לאותו כלל בדיוק.
  if not public.is_admin() then
    new.role := 'member';
    new.is_banned := false;
  end if;
  if auth.uid() is not null then
    new.created_at := now();
  end if;
  if new.username ~ '\s' or new.username ~ '[[:cntrl:]]' then
    raise exception 'הכינוי לא יכול להכיל רווחים';
  end if;
  if char_length(coalesce(new.display_name, '')) > 60
     or char_length(coalesce(new.bio, '')) > 500
     or char_length(coalesce(new.location, '')) > 80 then
    raise exception 'אחד משדות הפרופיל ארוך מדי';
  end if;
  if new.avatar_url is not null
     and new.avatar_url !~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/forum-images/' then
    raise exception 'תמונת הפרופיל חייבת להיות תמונה שהועלתה לפורום';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_insert on public.profiles;
create trigger profiles_guard_insert before insert on public.profiles
  for each row execute function public.guard_profile_insert();

create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    -- משתמש רגיל לעולם לא משנה תפקיד, חסימה, מזהה או ותק
    new.role := old.role;
    new.is_banned := old.is_banned;
    new.id := old.id;
    new.created_at := old.created_at;
  end if;
  -- מנהל לא יכול לנעול את עצמו בחוץ בטעות או בזדון של חשבון שנפרץ
  if auth.uid() is not null and old.id = auth.uid()
     and old.role = 'admin'
     and (new.role <> 'admin' or new.is_banned) then
    raise exception 'מנהל לא יכול להסיר מעצמו הרשאות או לחסום את עצמו';
  end if;
  if new.username ~ '\s' or new.username ~ '[[:cntrl:]]' then
    raise exception 'הכינוי לא יכול להכיל רווחים';
  end if;
  if char_length(coalesce(new.display_name, '')) > 60
     or char_length(coalesce(new.bio, '')) > 500
     or char_length(coalesce(new.location, '')) > 80 then
    raise exception 'אחד משדות הפרופיל ארוך מדי';
  end if;
  if new.avatar_url is not null
     and new.avatar_url !~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/forum-images/' then
    raise exception 'תמונת הפרופיל חייבת להיות תמונה שהועלתה לפורום';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- ------------------------------------------------------------
-- 6. הגנת דיונים ותגובות: מונים, נעיצה ונעילה רק בשרת
-- ------------------------------------------------------------

create or replace function public.guard_thread_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and not public.is_admin() then
      new.is_pinned := false;
      new.is_locked := false;
      new.is_deleted := false;
      new.is_solved := false;
      new.solution_post_id := null;
      new.views_count := 0;
      new.replies_count := 0;
      new.likes_count := 0;
      new.created_at := now();
      new.updated_at := now();
      new.last_activity_at := now();
      -- הגבלת קצב וקישורים למשתמשים חדשים
      if exists (select 1 from public.threads
                 where author_id = new.author_id
                   and created_at > now() - interval '60 seconds') then
        raise exception 'יש להמתין דקה בין דיונים חדשים';
      end if;
      if (select count(*) from public.threads
          where author_id = new.author_id
            and created_at > now() - interval '1 hour') >= 5 then
        raise exception 'פתחתם דיונים רבים מדי בשעה האחרונה, נסו שוב מאוחר יותר';
      end if;
      if public.is_new_account(new.author_id)
         and public.count_links(new.title || ' ' || new.body) > 1 then
        raise exception 'משתמשים חדשים יכולים לצרף קישור אחד בלבד בדיון';
      end if;
      if public.count_links(new.title || ' ' || new.body) > 5 then
        raise exception 'יותר מדי קישורים בדיון אחד';
      end if;
    end if;
    return new;
  end if;

  -- עדכון מונים בלבד מטריגרי השרת מותר תמיד
  if new.title is not distinct from old.title
     and new.body is not distinct from old.body
     and new.category_id is not distinct from old.category_id
     and new.tags is not distinct from old.tags
     and new.image_url is not distinct from old.image_url
     and new.is_pinned is not distinct from old.is_pinned
     and new.is_locked is not distinct from old.is_locked
     and new.is_deleted is not distinct from old.is_deleted
     and new.author_id is not distinct from old.author_id
     and new.is_solved is not distinct from old.is_solved
     and new.solution_post_id is not distinct from old.solution_post_id then
    return new;
  end if;

  if auth.uid() is not null and not public.is_admin() then
    new.author_id := old.author_id;
    new.is_pinned := old.is_pinned;
    new.is_locked := old.is_locked;
    new.is_deleted := old.is_deleted;
    new.views_count := old.views_count;
    new.replies_count := old.replies_count;
    new.likes_count := old.likes_count;
    new.created_at := old.created_at;
    if public.count_links(new.title || ' ' || new.body) > 5 then
      raise exception 'יותר מדי קישורים בדיון אחד';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_thread_fields on public.threads;
create trigger trg_guard_thread_fields
  before insert or update on public.threads
  for each row execute function public.guard_thread_fields();

create or replace function public.guard_post_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null and not public.is_admin() then
      new.is_deleted := false;
      new.likes_count := 0;
      new.created_at := now();
      new.updated_at := now();
      if exists (select 1 from public.posts
                 where author_id = new.author_id
                   and created_at > now() - interval '10 seconds') then
        raise exception 'יש להמתין כמה שניות בין תגובות';
      end if;
      if (select count(*) from public.posts
          where author_id = new.author_id
            and created_at > now() - interval '1 hour') >= 30 then
        raise exception 'כתבתם תגובות רבות מדי בשעה האחרונה, נסו שוב מאוחר יותר';
      end if;
      if public.is_new_account(new.author_id)
         and public.count_links(new.body) > 1 then
        raise exception 'משתמשים חדשים יכולים לצרף קישור אחד בלבד בתגובה';
      end if;
      if public.count_links(new.body) > 5 then
        raise exception 'יותר מדי קישורים בתגובה אחת';
      end if;
      -- תגובת אב חייבת להיות באותו דיון
      if new.parent_post_id is not null and not exists (
        select 1 from public.posts p
        where p.id = new.parent_post_id and p.thread_id = new.thread_id
      ) then
        raise exception 'התגובה שעליה משיבים לא שייכת לדיון זה';
      end if;
    end if;
    return new;
  end if;

  if new.body is not distinct from old.body
     and new.image_url is not distinct from old.image_url
     and new.is_deleted is not distinct from old.is_deleted
     and new.thread_id is not distinct from old.thread_id
     and new.parent_post_id is not distinct from old.parent_post_id
     and new.author_id is not distinct from old.author_id then
    return new;
  end if;

  if auth.uid() is not null and not public.is_admin() then
    new.author_id := old.author_id;
    new.thread_id := old.thread_id;
    new.parent_post_id := old.parent_post_id;
    new.is_deleted := old.is_deleted;
    new.likes_count := old.likes_count;
    new.created_at := old.created_at;
    if public.count_links(new.body) > 5 then
      raise exception 'יותר מדי קישורים בתגובה אחת';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_post_fields on public.posts;
create trigger trg_guard_post_fields
  before insert or update on public.posts
  for each row execute function public.guard_post_fields();

-- ------------------------------------------------------------
-- 7. הודעות, דיווחים ופניות: קצב וזיוף מצב
-- ------------------------------------------------------------

create or replace function public.rate_limit_messages()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.created_at := now();
    new.read_at := null;
  end if;
  if exists (select 1 from public.messages
             where sender_id = new.sender_id
               and created_at > now() - interval '3 seconds') then
    raise exception 'יש להמתין כמה שניות בין הודעות';
  end if;
  if (select count(*) from public.messages
      where sender_id = new.sender_id
        and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'שלחתם הודעות רבות מדי בשעה האחרונה, נסו שוב מאוחר יותר';
  end if;
  if public.is_new_account(new.sender_id)
     and (select count(*) from public.messages
          where sender_id = new.sender_id
            and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'משתמשים חדשים יכולים לשלוח עד עשרים הודעות ביום הראשון';
  end if;
  if public.count_links(new.body) > 3 then
    raise exception 'יותר מדי קישורים בהודעה אחת';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rate_messages on public.messages;
create trigger trg_rate_messages before insert on public.messages
  for each row execute function public.rate_limit_messages();

create or replace function public.rate_limit_reports()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.status := 'open';
    new.resolved_by := null;
    new.resolved_at := null;
    new.created_at := now();
  end if;
  if exists (select 1 from public.reports
             where reporter_id = new.reporter_id
               and created_at > now() - interval '60 seconds') then
    raise exception 'יש להמתין דקה בין דיווחים';
  end if;
  if (select count(*) from public.reports
      where reporter_id = new.reporter_id
        and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'שלחתם דיווחים רבים מדי היום, נסו שוב מחר';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rate_reports on public.reports;
create trigger trg_rate_reports before insert on public.reports
  for each row execute function public.rate_limit_reports();

create or replace function public.guard_contact_lead()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  new.is_handled := false;
  new.created_at := now();
  new.phone := regexp_replace(new.phone, '[^0-9+]', '', 'g');
  if new.phone !~ '^\+?[0-9]{9,15}$' then
    raise exception 'מספר הטלפון לא תקין';
  end if;
  if public.count_links(new.message) > 2 then
    raise exception 'יותר מדי קישורים בפנייה אחת';
  end if;
  if (select count(*) from public.contact_leads
      where phone = new.phone
        and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'כבר נשלחו פניות ממספר זה, משה יחזור אליכם בהקדם';
  end if;
  if (select count(*) from public.contact_leads
      where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'הטופס עמוס כרגע, אפשר לפנות בוואטסאפ';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_contact_lead on public.contact_leads;
create trigger trg_guard_contact_lead before insert on public.contact_leads
  for each row execute function public.guard_contact_lead();

create or replace function public.guard_page_view()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  new.created_at := now();
  if (select count(*) from public.page_views
      where created_at > now() - interval '1 hour') >= 5000 then
    raise exception 'מדידת הצפיות עמוסה כרגע';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_page_view on public.page_views;
create trigger trg_guard_page_view before insert on public.page_views
  for each row execute function public.guard_page_view();

-- ------------------------------------------------------------
-- 8. לייקים, מעקב וסימנים: קצב נגד הצפה
-- ------------------------------------------------------------

create or replace function public.rate_limit_marks()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_count int;
begin
  if tg_table_name = 'thread_likes' then
    select count(*) into v_count from public.thread_likes
    where user_id = new.user_id
      and created_at > now() - interval '1 minute';
  elsif tg_table_name = 'post_likes' then
    select count(*) into v_count from public.post_likes
    where user_id = new.user_id
      and created_at > now() - interval '1 minute';
  elsif tg_table_name = 'thread_bookmarks' then
    select count(*) into v_count from public.thread_bookmarks
    where user_id = new.user_id
      and created_at > now() - interval '1 minute';
  elsif tg_table_name = 'user_follows' then
    select count(*) into v_count from public.user_follows
    where follower_id = new.follower_id
      and created_at > now() - interval '1 hour';
    if v_count >= 20 then
      raise exception 'עקבתם אחרי משתמשים רבים מדי, נסו שוב מאוחר יותר';
    end if;
    return new;
  else
    return new;
  end if;
  if v_count >= 60 then
    raise exception 'פעולות רבות מדי בדקה אחת, נסו שוב בעוד רגע';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rate_thread_likes on public.thread_likes;
create trigger trg_rate_thread_likes before insert on public.thread_likes
  for each row execute function public.rate_limit_marks();
drop trigger if exists trg_rate_post_likes on public.post_likes;
create trigger trg_rate_post_likes before insert on public.post_likes
  for each row execute function public.rate_limit_marks();
drop trigger if exists trg_rate_bookmarks on public.thread_bookmarks;
create trigger trg_rate_bookmarks before insert on public.thread_bookmarks
  for each row execute function public.rate_limit_marks();
drop trigger if exists trg_rate_follows on public.user_follows;
create trigger trg_rate_follows before insert on public.user_follows
  for each row execute function public.rate_limit_marks();

-- ------------------------------------------------------------
-- 9. מאמרים, קטגוריות, סקרים והגדרות: אורכים וכתובות בטוחות
-- ------------------------------------------------------------

create or replace function public.guard_article_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if char_length(new.title) > 300
     or char_length(coalesce(new.excerpt, '')) > 1000
     or char_length(new.body) > 100000 then
    raise exception 'אחד משדות המאמר ארוך מדי';
  end if;
  if new.cover_image is not null
     and new.cover_image !~ '^https://(upload\.wikimedia\.org/|[a-z0-9-]+\.supabase\.co/storage/v1/object/public/forum-images/|moshe-zohar-tarot\.github\.io/tarot-forum/)' then
    raise exception 'תמונת הכיסוי חייבת להיות מויקימדיה או מתמונות הפורום';
  end if;
  if tg_op = 'INSERT' and auth.uid() is not null then
    new.views_count := 0;
    new.created_at := now();
    new.updated_at := now();
    new.author_id := auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_article_fields on public.articles;
create trigger trg_guard_article_fields
  before insert or update on public.articles
  for each row execute function public.guard_article_fields();

create or replace function public.guard_category_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
     or char_length(new.name) > 80
     or char_length(coalesce(new.description, '')) > 300
     or char_length(coalesce(new.icon, '')) > 8 then
    raise exception 'פרטי הקטגוריה לא תקינים';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_category_fields on public.categories;
create trigger trg_guard_category_fields
  before insert or update on public.categories
  for each row execute function public.guard_category_fields();

create or replace function public.guard_poll_option_count()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if (select count(*) from public.poll_options
      where poll_id = new.poll_id) >= 8 then
    raise exception 'בסקר יכולות להיות עד שמונה אפשרויות';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_poll_option_count on public.poll_options;
create trigger trg_guard_poll_option_count before insert on public.poll_options
  for each row execute function public.guard_poll_option_count();

create or replace function public.guard_site_setting()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.key not in (
    'site_name','site_slogan','whatsapp_number','contact_email',
    'promo_enabled','promo_price','promo_title','promo_text',
    'promo_whatsapp_message','promo_delay_seconds',
    'announcement_enabled','announcement_text'
  ) then
    raise exception 'מפתח הגדרה לא מוכר';
  end if;
  if char_length(coalesce(new.value, '')) > 1000 then
    raise exception 'ערך ההגדרה ארוך מדי';
  end if;
  if auth.uid() is not null then
    new.updated_by := auth.uid();
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_site_setting on public.site_settings;
create trigger trg_guard_site_setting
  before insert or update on public.site_settings
  for each row execute function public.guard_site_setting();

create or replace function public.guard_activity_log()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  new.created_at := now();
  return new;
end;
$$;

drop trigger if exists trg_guard_activity_log on public.activity_log;
create trigger trg_guard_activity_log before insert on public.activity_log
  for each row execute function public.guard_activity_log();

create or replace function public.guard_conversation_insert()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.created_at := now();
    new.last_message_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_conversation_insert on public.conversations;
create trigger trg_guard_conversation_insert before insert on public.conversations
  for each row execute function public.guard_conversation_insert();

-- ------------------------------------------------------------
-- 10. אחסון תמונות: סוג, גודל ותיקיית המשתמש בלבד
-- ------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'forum-images', 'forum-images', true, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

drop policy if exists forum_images_read on storage.objects;
create policy forum_images_read on storage.objects
  for select using (bucket_id = 'forum-images');

drop policy if exists forum_images_insert on storage.objects;
create policy forum_images_insert on storage.objects
  for insert with check (
    bucket_id = 'forum-images'
    and auth.uid() is not null
    and (storage.foldername(name))[1] = auth.uid()::text
    and array_length(storage.foldername(name), 1) = 1
    and lower(name) ~ '\.(jpg|jpeg|png|webp|gif)$'
    and name not like '%..%'
    and not public.is_banned_user()
  );

drop policy if exists forum_images_update on storage.objects;
create policy forum_images_update on storage.objects
  for update using (
    bucket_id = 'forum-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
    and not public.is_banned_user()
  )
  with check (
    bucket_id = 'forum-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
    and array_length(storage.foldername(name), 1) = 1
    and lower(name) ~ '\.(jpg|jpeg|png|webp|gif)$'
    and name not like '%..%'
  );

drop policy if exists forum_images_delete on storage.objects;
create policy forum_images_delete on storage.objects
  for delete using (
    bucket_id = 'forum-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- ------------------------------------------------------------
-- 11. אינדקסים לבדיקות הקצב, כדי שיהיו מהירות
-- ------------------------------------------------------------

create index if not exists idx_threads_author_created
  on public.threads(author_id, created_at desc);
create index if not exists idx_posts_author_created
  on public.posts(author_id, created_at desc);
create index if not exists idx_messages_sender_created
  on public.messages(sender_id, created_at desc);
create index if not exists idx_reports_reporter_created
  on public.reports(reporter_id, created_at desc);
create index if not exists idx_contact_leads_phone_created
  on public.contact_leads(phone, created_at desc);
create index if not exists idx_thread_likes_user_created
  on public.thread_likes(user_id, created_at desc);
create index if not exists idx_post_likes_user_created
  on public.post_likes(user_id, created_at desc);
create index if not exists idx_bookmarks_user_created
  on public.thread_bookmarks(user_id, created_at desc);
create index if not exists idx_user_follows_follower_created
  on public.user_follows(follower_id, created_at desc);

-- בדיקה אחרי הרצה: כל הטבלאות עם RLS מופעל
-- select relname, relrowsecurity from pg_class
-- where relnamespace = 'public'::regnamespace and relkind = 'r'
-- order by relname;
