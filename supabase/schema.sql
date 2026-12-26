-- ============================================================
-- פורום טארוט — סכמת מסד נתונים ל-Supabase (מסלול חינמי)
-- הרצה: Supabase Dashboard → SQL Editor → New query → הדבק את כל הקובץ → Run
-- הקובץ בטוח להרצה חוזרת (idempotent ככל האפשר).
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- טבלאות
-- ------------------------------------------------------------

create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null unique
               check (char_length(username) between 2 and 30),
  display_name text check (char_length(display_name) <= 60),
  bio          text check (char_length(bio) <= 500),
  role         text not null default 'user' check (role in ('user','admin')),
  is_blocked   boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9-]+$'),
  description text check (char_length(description) <= 300),
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.threads (
  id           uuid primary key default gen_random_uuid(),
  category_id  uuid not null references public.categories(id) on delete restrict,
  author_id    uuid not null references public.profiles(id) on delete cascade,
  title        text not null check (char_length(title) between 3 and 160),
  body         text not null check (char_length(body) between 2 and 10000),
  is_locked    boolean not null default false,
  is_pinned    boolean not null default false,
  view_count   int not null default 0,
  reply_count  int not null default 0,
  likes_count  int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.posts (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references public.threads(id) on delete cascade,
  author_id  uuid not null references public.profiles(id) on delete cascade,
  parent_id  uuid references public.posts(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.thread_likes (
  thread_id  uuid not null references public.threads(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create table if not exists public.thread_bookmarks (
  thread_id  uuid not null references public.threads(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create index if not exists idx_threads_category_created on public.threads(category_id, created_at desc);
create index if not exists idx_threads_created          on public.threads(created_at desc);
create index if not exists idx_threads_popular          on public.threads(likes_count desc, reply_count desc);
create index if not exists idx_threads_author           on public.threads(author_id);
create index if not exists idx_posts_thread_created     on public.posts(thread_id, created_at);
create index if not exists idx_posts_parent             on public.posts(parent_id);
create index if not exists idx_posts_author             on public.posts(author_id);

-- ------------------------------------------------------------
-- פונקציות עזר
-- ------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_blocked = false
  );
$$;

create or replace function public.is_blocked_user()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select is_blocked from public.profiles where id = auth.uid()),
    true  -- משתמש בלי פרופיל נחשב חסום מכתיבה
  );
$$;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated on public.profiles;
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_threads_updated on public.threads;
create trigger trg_threads_updated before update on public.threads
  for each row execute function public.set_updated_at();

drop trigger if exists trg_posts_updated on public.posts;
create trigger trg_posts_updated before update on public.posts
  for each row execute function public.set_updated_at();

-- יצירת פרופיל אוטומטית בהרשמה (הכינוי מגיע ממטא-דאטה של ההרשמה)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_username text;
begin
  v_username := nullif(trim(new.raw_user_meta_data->>'username'), '');
  if v_username is null or char_length(v_username) < 2 then
    v_username := 'user_' || substr(replace(new.id::text,'-',''), 1, 8);
  end if;
  -- אם הכינוי תפוס, מוסיפים סיומת ייחודית
  if exists (select 1 from public.profiles where username = v_username) then
    v_username := left(v_username, 22) || '_' || substr(replace(new.id::text,'-',''), 1, 6);
  end if;
  insert into public.profiles (id, username, display_name)
  values (new.id, v_username, nullif(trim(new.raw_user_meta_data->>'display_name'), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- מניעת הסלמת הרשאות: משתמש רגיל לא יכול לשנות role / is_blocked של עצמו
create or replace function public.guard_profile_privileges()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    new.role := old.role;
    new.is_blocked := old.is_blocked;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_profile on public.profiles;
create trigger trg_guard_profile before update on public.profiles
  for each row execute function public.guard_profile_privileges();

-- מניעת שינוי שדות ניהול/מונים בדיון על ידי משתמש רגיל
create or replace function public.guard_thread_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(current_setting('app.bypass_guard', true), '') = '1' then
    return new;
  end if;
  if not public.is_admin() then
    new.is_locked   := old.is_locked;
    new.is_pinned   := old.is_pinned;
    new.view_count  := old.view_count;
    new.reply_count := old.reply_count;
    new.likes_count := old.likes_count;
    new.author_id   := old.author_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_thread on public.threads;
create trigger trg_guard_thread before update on public.threads
  for each row execute function public.guard_thread_fields();

-- מוני תגובות ולייקים
create or replace function public.bump_reply_count()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.bypass_guard', '1', true);
  if tg_op = 'INSERT' then
    update public.threads set reply_count = reply_count + 1 where id = new.thread_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.threads set reply_count = greatest(reply_count - 1, 0) where id = old.thread_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_posts_count on public.posts;
create trigger trg_posts_count after insert or delete on public.posts
  for each row execute function public.bump_reply_count();

create or replace function public.bump_likes_count()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.bypass_guard', '1', true);
  if tg_op = 'INSERT' then
    update public.threads set likes_count = likes_count + 1 where id = new.thread_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.threads set likes_count = greatest(likes_count - 1, 0) where id = old.thread_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_likes_count on public.thread_likes;
create trigger trg_likes_count after insert or delete on public.thread_likes
  for each row execute function public.bump_likes_count();

-- הגנת ספאם בצד שרת: הגבלת קצב פרסום
create or replace function public.rate_limit_threads()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if exists (
    select 1 from public.threads
    where author_id = new.author_id
      and created_at > now() - interval '60 seconds'
  ) then
    raise exception 'יש להמתין דקה בין פתיחת דיונים';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rate_threads on public.threads;
create trigger trg_rate_threads before insert on public.threads
  for each row execute function public.rate_limit_threads();

create or replace function public.rate_limit_posts()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if exists (
    select 1 from public.posts
    where author_id = new.author_id
      and created_at > now() - interval '10 seconds'
  ) then
    raise exception 'יש להמתין כמה שניות בין תגובות';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rate_posts on public.posts;
create trigger trg_rate_posts before insert on public.posts
  for each row execute function public.rate_limit_posts();

-- ספירת צפיות (קריאה מהלקוח: supabase.rpc('increment_thread_views', {p_thread_id}))
create or replace function public.increment_thread_views(p_thread_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.bypass_guard', '1', true);
  update public.threads set view_count = view_count + 1 where id = p_thread_id;
end;
$$;

grant execute on function public.increment_thread_views(uuid) to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_blocked_user() to authenticated;

-- ------------------------------------------------------------
-- Row Level Security
-- ------------------------------------------------------------

alter table public.profiles         enable row level security;
alter table public.categories       enable row level security;
alter table public.threads          enable row level security;
alter table public.posts            enable row level security;
alter table public.thread_likes     enable row level security;
alter table public.thread_bookmarks enable row level security;

-- profiles: קריאה ציבורית, עריכה עצמית, ניהול מלא למנהל
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (true);

drop policy if exists profiles_insert_self on public.profiles;
create policy profiles_insert_self on public.profiles
  for insert with check (id = auth.uid());

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists profiles_admin_all on public.profiles;
create policy profiles_admin_all on public.profiles
  for all using (public.is_admin()) with check (public.is_admin());

-- categories: קריאה ציבורית, ניהול למנהל בלבד
drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories
  for select using (true);

drop policy if exists categories_admin_all on public.categories;
create policy categories_admin_all on public.categories
  for all using (public.is_admin()) with check (public.is_admin());

-- threads: קריאה ציבורית; יצירה למחובר לא-חסום; עריכה/מחיקה לבעלים או מנהל
drop policy if exists threads_select on public.threads;
create policy threads_select on public.threads
  for select using (true);

drop policy if exists threads_insert on public.threads;
create policy threads_insert on public.threads
  for insert with check (
    auth.uid() = author_id and not public.is_blocked_user()
  );

drop policy if exists threads_update_own on public.threads;
create policy threads_update_own on public.threads
  for update using (auth.uid() = author_id and not public.is_blocked_user())
  with check (auth.uid() = author_id);

drop policy if exists threads_delete_own on public.threads;
create policy threads_delete_own on public.threads
  for delete using (auth.uid() = author_id);

drop policy if exists threads_admin_all on public.threads;
create policy threads_admin_all on public.threads
  for all using (public.is_admin()) with check (public.is_admin());

-- posts: קריאה ציבורית; יצירה למחובר לא-חסום בדיון לא-נעול (מנהל יכול גם בנעול)
drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts
  for select using (true);

drop policy if exists posts_insert on public.posts;
create policy posts_insert on public.posts
  for insert with check (
    auth.uid() = author_id
    and not public.is_blocked_user()
    and (
      public.is_admin()
      or exists (select 1 from public.threads t
                 where t.id = thread_id and t.is_locked = false)
    )
  );

drop policy if exists posts_update_own on public.posts;
create policy posts_update_own on public.posts
  for update using (auth.uid() = author_id and not public.is_blocked_user())
  with check (auth.uid() = author_id);

drop policy if exists posts_delete_own on public.posts;
create policy posts_delete_own on public.posts
  for delete using (auth.uid() = author_id);

drop policy if exists posts_admin_all on public.posts;
create policy posts_admin_all on public.posts
  for all using (public.is_admin()) with check (public.is_admin());

-- likes: קריאה ציבורית, הוספה/הסרה עצמית
drop policy if exists likes_select on public.thread_likes;
create policy likes_select on public.thread_likes
  for select using (true);

drop policy if exists likes_insert_own on public.thread_likes;
create policy likes_insert_own on public.thread_likes
  for insert with check (auth.uid() = user_id and not public.is_blocked_user());

drop policy if exists likes_delete_own on public.thread_likes;
create policy likes_delete_own on public.thread_likes
  for delete using (auth.uid() = user_id);

-- bookmarks: פרטי לבעלים בלבד
drop policy if exists bookmarks_select_own on public.thread_bookmarks;
create policy bookmarks_select_own on public.thread_bookmarks
  for select using (auth.uid() = user_id);

drop policy if exists bookmarks_insert_own on public.thread_bookmarks;
create policy bookmarks_insert_own on public.thread_bookmarks
  for insert with check (auth.uid() = user_id and not public.is_blocked_user());

drop policy if exists bookmarks_delete_own on public.thread_bookmarks;
create policy bookmarks_delete_own on public.thread_bookmarks
  for delete using (auth.uid() = user_id);

-- ------------------------------------------------------------
-- קטגוריות התחלתיות
-- ------------------------------------------------------------

insert into public.categories (name, slug, description, sort_order) values
  ('קלפי טארוט ומשמעותם',        'cards-meaning',    'משמעות הקלפים, סמליות ופירושים',                    1),
  ('פריסות טארוט ופירושים',      'spreads',          'פריסות, שיטות קריאה ופירוש תוצאות',                  2),
  ('אהבה וזוגיות',               'love',             'שאלות ודיונים בנושא אהבה, זוגיות ומערכות יחסים',     3),
  ('שאלות כן ולא',               'yes-no',           'קריאות קצרות לשאלות של כן ולא',                      4),
  ('קריירה, עבודה וכסף',         'career-money',     'עבודה, פרנסה, עסקים והחלטות כלכליות',                5),
  ('התפתחות רוחנית',             'spiritual-growth', 'צמיחה אישית, מודעות וחיבור פנימי',                   6),
  ('התייעצות ודיונים כלליים',    'general',          'כל מה שלא נכנס לקטגוריה אחרת',                       7),
  ('לימוד טארוט למתחילים',       'beginners',        'צעדים ראשונים, שאלות בסיס ותרגול',                   8)
on conflict (slug) do nothing;

-- ------------------------------------------------------------
-- הרשאות גישה ל-Data API (GRANTs)
-- בלי אלה, anon/authenticated מקבלים "permission denied" גם כשיש RLS.
-- ה-RLS שלמעלה הוא שקובע בפועל מי רואה ומי כותב מה.
-- ------------------------------------------------------------

grant usage on schema public to anon, authenticated;

grant select on public.profiles, public.categories, public.threads,
  public.posts, public.thread_likes, public.post_likes to anon;

grant select, insert, update, delete on public.profiles, public.categories,
  public.threads, public.posts, public.thread_likes, public.post_likes,
  public.thread_bookmarks to authenticated;

-- ------------------------------------------------------------
-- הפיכת המשתמש הראשון למנהל
-- אחרי שנרשמת באתר עם האימייל שלך, הרץ כאן (החלף את הכינוי):
--
--   update public.profiles set role = 'admin' where username = 'הכינוי_שלך';
--
-- או לפי אימייל:
--
--   update public.profiles set role = 'admin'
--   where id = (select id from auth.users where email = 'you@example.com');
-- ------------------------------------------------------------
