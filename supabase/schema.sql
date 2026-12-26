-- ============================================================
-- פורום טארוט: סכמת מסד נתונים מלאה להתקנה חדשה
-- משקפת את הסכמה החיה בפרויקט tarot-forum פלוס השדרוג:
-- מזהי דיון/תגובה/קטגוריה bigint, מזהי משתמש uuid,
-- views_count / replies_count / likes_count / parent_post_id /
-- is_banned / location / icon / tags / image_url.
-- חלק ראשון: טבלאות בסיס, פונקציות ומדיניות בשמות החיים.
-- חלק שני (בהמשך הקובץ): תוכן upgrade.sql המלא.
-- הרצה: Supabase Dashboard, SQL Editor, New query, הדבק הכול, Run.
-- בטוח להרצה חוזרת (idempotent). לפורום קיים השתמשו ב-upgrade.sql.
-- הכול במסלול החינמי של Supabase, בלי כרטיס אשראי.
-- ============================================================

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null unique check (char_length(username) between 2 and 30),
  display_name text,
  bio          text,
  avatar_url   text,
  role         text not null default 'member' check (role in ('member','admin')),
  is_banned    boolean not null default false,
  created_at   timestamptz not null default now(),
  location     text
);

create table if not exists public.categories (
  id          bigint generated always as identity primary key,
  slug        text not null unique,
  name        text not null,
  description text,
  icon        text,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.threads (
  id               bigint generated always as identity primary key,
  category_id      bigint references public.categories(id) on delete restrict,
  author_id        uuid not null references public.profiles(id) on delete cascade,
  title            text not null check (char_length(title) between 3 and 160),
  body             text not null check (char_length(body) between 2 and 10000),
  tags             text[] not null default '{}',
  is_pinned        boolean not null default false,
  is_locked        boolean not null default false,
  is_deleted       boolean not null default false,
  views_count      int not null default 0,
  replies_count    int not null default 0,
  likes_count      int not null default 0,
  last_activity_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.posts (
  id             bigint generated always as identity primary key,
  thread_id      bigint not null references public.threads(id) on delete cascade,
  author_id      uuid not null references public.profiles(id) on delete cascade,
  parent_post_id bigint references public.posts(id) on delete cascade,
  body           text not null check (char_length(body) between 1 and 10000),
  is_deleted     boolean not null default false,
  likes_count    int not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists public.thread_likes (
  thread_id  bigint not null references public.threads(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create table if not exists public.post_likes (
  post_id    bigint not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.thread_bookmarks (
  thread_id  bigint not null references public.threads(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (thread_id, user_id)
);

create index if not exists idx_threads_category on public.threads(category_id, created_at desc);
create index if not exists idx_threads_popular  on public.threads(likes_count desc, replies_count desc);

-- ------------------------------------------------------------
-- פונקציות עזר (שמות חיים)
-- ------------------------------------------------------------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_banned = false
  );
$$;

create or replace function public.is_banned_user()
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select is_banned from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_username text := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
    split_part(new.email, '@', 1));
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    left(v_username, 30),
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '')
  )
  on conflict (id) do nothing;
  return new;
exception when unique_violation then
  insert into public.profiles (id, username)
  values (new.id, left(v_username, 22) || '_' || left(new.id::text, 6))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    new.role       := old.role;
    new.is_banned  := old.is_banned;
    new.id         := old.id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_fields();

create or replace function public.sync_thread_counters()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_table_name = 'posts' then
    if tg_op = 'INSERT' then
      update public.threads
      set replies_count = replies_count + 1, last_activity_at = now()
      where id = new.thread_id;
      return new;
    elsif tg_op = 'DELETE' then
      update public.threads
      set replies_count = greatest(replies_count - 1, 0)
      where id = old.thread_id;
      return old;
    end if;
  elsif tg_table_name = 'thread_likes' then
    if tg_op = 'INSERT' then
      update public.threads set likes_count = likes_count + 1 where id = new.thread_id;
      return new;
    elsif tg_op = 'DELETE' then
      update public.threads
      set likes_count = greatest(likes_count - 1, 0) where id = old.thread_id;
      return old;
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists posts_counters on public.posts;
create trigger posts_counters after insert or delete on public.posts
  for each row execute function public.sync_thread_counters();

drop trigger if exists thread_likes_counters on public.thread_likes;
create trigger thread_likes_counters after insert or delete on public.thread_likes
  for each row execute function public.sync_thread_counters();

create or replace function public.sync_post_likes()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set likes_count = likes_count + 1 where id = new.post_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.posts set likes_count = greatest(likes_count - 1, 0) where id = old.post_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists post_likes_counters on public.post_likes;
create trigger post_likes_counters after insert or delete on public.post_likes
  for each row execute function public.sync_post_likes();

drop trigger if exists threads_touch on public.threads;
create trigger threads_touch before update on public.threads
  for each row execute function public.touch_updated_at();

drop trigger if exists posts_touch on public.posts;
create trigger posts_touch before update on public.posts
  for each row execute function public.touch_updated_at();

create or replace function public.increment_thread_views(tid bigint)
returns void language sql security definer set search_path = public
as $$
  update public.threads set views_count = views_count + 1 where id = tid;
$$;

grant execute on function public.increment_thread_views(bigint) to anon, authenticated;
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.is_banned_user() to authenticated;

-- ------------------------------------------------------------
-- Row Level Security לטבלאות הבסיס (שמות מדיניות חיים)
-- ------------------------------------------------------------

alter table public.profiles         enable row level security;
alter table public.categories       enable row level security;
alter table public.threads          enable row level security;
alter table public.posts            enable row level security;
alter table public.thread_likes     enable row level security;
alter table public.post_likes       enable row level security;
alter table public.thread_bookmarks enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select using (true);

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

drop policy if exists categories_select on public.categories;
create policy categories_select on public.categories
  for select using (true);

drop policy if exists categories_admin_write on public.categories;
create policy categories_admin_write on public.categories
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists threads_select on public.threads;
create policy threads_select on public.threads
  for select using (is_deleted = false or author_id = auth.uid() or public.is_admin());

drop policy if exists threads_insert on public.threads;
create policy threads_insert on public.threads
  for insert with check (auth.uid() = author_id and not public.is_banned_user());

drop policy if exists threads_update on public.threads;
create policy threads_update on public.threads
  for update using (
    (auth.uid() = author_id and not public.is_banned_user()) or public.is_admin())
  with check (
    (auth.uid() = author_id and not public.is_banned_user()) or public.is_admin());

drop policy if exists threads_delete on public.threads;
create policy threads_delete on public.threads
  for delete using (auth.uid() = author_id or public.is_admin());

drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts
  for select using (is_deleted = false or author_id = auth.uid() or public.is_admin());

drop policy if exists posts_insert on public.posts;
create policy posts_insert on public.posts
  for insert with check (
    auth.uid() = author_id
    and not public.is_banned_user()
    and exists (
      select 1 from public.threads t
      where t.id = thread_id and t.is_deleted = false
        and (t.is_locked = false or public.is_admin())
    )
  );

drop policy if exists posts_update on public.posts;
create policy posts_update on public.posts
  for update using (
    (auth.uid() = author_id and not public.is_banned_user()) or public.is_admin())
  with check (
    (auth.uid() = author_id and not public.is_banned_user()) or public.is_admin());

drop policy if exists posts_delete on public.posts;
create policy posts_delete on public.posts
  for delete using (auth.uid() = author_id or public.is_admin());

drop policy if exists thread_likes_select on public.thread_likes;
create policy thread_likes_select on public.thread_likes
  for select using (true);

drop policy if exists thread_likes_insert on public.thread_likes;
create policy thread_likes_insert on public.thread_likes
  for insert with check (auth.uid() = user_id and not public.is_banned_user());

drop policy if exists thread_likes_delete on public.thread_likes;
create policy thread_likes_delete on public.thread_likes
  for delete using (auth.uid() = user_id);

drop policy if exists post_likes_select on public.post_likes;
create policy post_likes_select on public.post_likes
  for select using (true);

drop policy if exists post_likes_insert on public.post_likes;
create policy post_likes_insert on public.post_likes
  for insert with check (auth.uid() = user_id and not public.is_banned_user());

drop policy if exists post_likes_delete on public.post_likes;
create policy post_likes_delete on public.post_likes
  for delete using (auth.uid() = user_id);

drop policy if exists bookmarks_select on public.thread_bookmarks;
create policy bookmarks_select on public.thread_bookmarks
  for select using (auth.uid() = user_id);

drop policy if exists bookmarks_insert on public.thread_bookmarks;
create policy bookmarks_insert on public.thread_bookmarks
  for insert with check (auth.uid() = user_id and not public.is_banned_user());

drop policy if exists bookmarks_delete on public.thread_bookmarks;
create policy bookmarks_delete on public.thread_bookmarks
  for delete using (auth.uid() = user_id);

-- קטגוריות בסיס בשמות הישנים, השדרוג שבהמשך מעדכן לשמות החדשים
insert into public.categories (slug, name, sort_order) values
  ('beginners', 'לימוד טארוט למתחילים', 1),
  ('cards',     'קלפי טארוט ומשמעותם', 2),
  ('spreads',   'פריסות טארוט ופירושים', 3),
  ('love',      'אהבה וזוגיות', 4),
  ('career',    'קריירה, עבודה וכסף', 5),
  ('yes-no',    'שאלות כן ולא', 6),
  ('general',   'התייעצות ודיונים כלליים', 7),
  ('spiritual', 'התפתחות רוחנית', 8)
on conflict (slug) do nothing;

-- ============================================================
-- חלק שני: שדרוג הפורום (אותו תוכן כמו supabase/upgrade.sql)
-- ============================================================
-- ============================================================
-- פורום טארוט: שדרוג מסד הנתונים (מיגרציה תוספתית בלבד)
-- מותאם לסכמה החיה: מזהי דיון/תגובה/קטגוריה הם bigint,
-- מזהי משתמש הם uuid. שמות חיים: views_count, replies_count,
-- likes_count, parent_post_id, is_banned, is_banned_user(),
-- is_admin(), protect_profile_fields().
-- הרצה: Supabase Dashboard, SQL Editor, New query, הדבק את כל הקובץ, Run.
-- בטוח להרצה חוזרת (idempotent). לא מוחק נתונים ולא משנה משתמשים קיימים.
-- לא יוצר מחדש דברים קיימים (tags, avatar_url, last_activity_at,
-- likes_count, post_likes) ולא דורס פונקציות, טריגרים או מדיניות קיימים.
-- הכול במסלול החינמי של Supabase, בלי כרטיס אשראי.
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- עמודות חסרות בלבד לטבלאות קיימות
-- ------------------------------------------------------------

-- location נוספה כבר בהרצה חלקית קודמת, נשארת כאן לבטיחות הרצה חוזרת
alter table public.profiles
  add column if not exists location text;

alter table public.threads
  add column if not exists image_url text
    check (image_url is null or image_url like 'https://%/storage/v1/object/public/forum-images/%');

alter table public.posts
  add column if not exists image_url text
    check (image_url is null or image_url like 'https://%/storage/v1/object/public/forum-images/%');

-- הגבלת מספר התגיות לדיון (tags עצמה כבר קיימת בלייב)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'threads_tags_max') then
    alter table public.threads
      add constraint threads_tags_max check (cardinality(tags) <= 8);
  end if;
end $$;

create index if not exists idx_threads_last_activity on public.threads(last_activity_at desc);
create index if not exists idx_threads_tags on public.threads using gin (tags);
create index if not exists idx_posts_thread on public.posts(thread_id, created_at);
create index if not exists idx_posts_parent_post on public.posts(parent_post_id);

-- ------------------------------------------------------------
-- טבלאות חדשות (מזהי דיון/תגובה bigint, מזהי משתמש uuid)
-- ------------------------------------------------------------

-- שיחות פרטיות בין שני משתמשים
create table if not exists public.conversations (
  id              uuid primary key default gen_random_uuid(),
  user_a          uuid not null references public.profiles(id) on delete cascade,
  user_b          uuid not null references public.profiles(id) on delete cascade,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);

create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid not null references public.profiles(id) on delete cascade,
  body            text not null check (char_length(body) between 1 and 2000),
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists idx_messages_conversation on public.messages(conversation_id, created_at);
create index if not exists idx_conversations_a on public.conversations(user_a, last_message_at desc);
create index if not exists idx_conversations_b on public.conversations(user_b, last_message_at desc);

-- התראות למשתמשים (נוצרות בטריגרים בצד שרת בלבד)
create table if not exists public.notifications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade,
  actor_id        uuid references public.profiles(id) on delete set null,
  type            text not null check (type in ('reply','reply_to_comment','follow','mention','message')),
  thread_id       bigint references public.threads(id) on delete cascade,
  post_id         bigint references public.posts(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  is_read         boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists idx_notifications_user on public.notifications(user_id, created_at desc);
create index if not exists idx_notifications_unread on public.notifications(user_id) where is_read = false;

-- דיווחים על תוכן פוגעני
create table if not exists public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  thread_id   bigint references public.threads(id) on delete cascade,
  post_id     bigint references public.posts(id) on delete cascade,
  reason      text not null check (char_length(reason) between 2 and 500),
  status      text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  check ((thread_id is null) <> (post_id is null))
);
create index if not exists idx_reports_status on public.reports(status, created_at desc);
create unique index if not exists idx_reports_unique_open_thread
  on public.reports(reporter_id, thread_id) where thread_id is not null and status = 'open';
create unique index if not exists idx_reports_unique_open_post
  on public.reports(reporter_id, post_id) where post_id is not null and status = 'open';

-- ------------------------------------------------------------
-- פונקציות וטריגרים חדשים בלבד.
-- המונים הקיימים (replies_count, likes_count, views_count,
-- last_activity_at) ממשיכים להתנהל בטריגרים החיים
-- posts_counters, thread_likes_counters, post_likes_counters.
-- תשובה מועילה נספרת בעמודה הקיימת posts.likes_count.
-- ------------------------------------------------------------

-- יצירת התראות על תגובה חדשה: מחבר הדיון, מחבר תגובת האב, עוקבים, מתויגים
create or replace function public.notify_on_post()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_thread_author uuid;
  v_parent_author uuid;
  v_mentions text[];
begin
  select author_id into v_thread_author from public.threads where id = new.thread_id;
  if new.parent_post_id is not null then
    select author_id into v_parent_author from public.posts where id = new.parent_post_id;
  end if;
  select array_agg(m[1]) into v_mentions
  from regexp_matches(new.body, '@([[:alnum:]א-ת_]{2,30})', 'g') as m;

  insert into public.notifications (user_id, actor_id, type, thread_id, post_id)
  select distinct on (r.user_id) r.user_id, new.author_id, r.type, new.thread_id, new.id
  from (
    select p.id as user_id, 'mention' as type, 1 as prio
      from public.profiles p where v_mentions is not null and p.username = any(v_mentions)
    union all
    select v_parent_author, 'reply_to_comment', 2 where v_parent_author is not null
    union all
    select v_thread_author, 'reply', 3 where v_thread_author is not null
    union all
    select b.user_id, 'follow', 4 from public.thread_bookmarks b where b.thread_id = new.thread_id
  ) r
  where r.user_id is not null and r.user_id <> new.author_id
  order by r.user_id, r.prio;
  return new;
end;
$$;

drop trigger if exists trg_notify_post on public.posts;
create trigger trg_notify_post after insert on public.posts
  for each row execute function public.notify_on_post();

-- התראות תיוג בדיון חדש
create or replace function public.notify_on_thread()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_mentions text[];
begin
  select array_agg(m[1]) into v_mentions
  from regexp_matches(new.title || ' ' || new.body, '@([[:alnum:]א-ת_]{2,30})', 'g') as m;
  if v_mentions is not null then
    insert into public.notifications (user_id, actor_id, type, thread_id)
    select p.id, new.author_id, 'mention', new.id
    from public.profiles p
    where p.username = any(v_mentions) and p.id <> new.author_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_thread on public.threads;
create trigger trg_notify_thread after insert on public.threads
  for each row execute function public.notify_on_thread();

-- התראת הודעה פרטית ועדכון זמן פעילות השיחה
create or replace function public.notify_on_message()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_other uuid;
begin
  select case when user_a = new.sender_id then user_b else user_a end
    into v_other from public.conversations where id = new.conversation_id;
  update public.conversations set last_message_at = now() where id = new.conversation_id;
  if v_other is not null and v_other <> new.sender_id then
    insert into public.notifications (user_id, actor_id, type, conversation_id)
    values (v_other, new.sender_id, 'message', new.conversation_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_notify_message on public.messages;
create trigger trg_notify_message after insert on public.messages
  for each row execute function public.notify_on_message();

-- הגנת התראה: מותר לשנות רק את סימון הנקרא
create or replace function public.guard_notification_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    new.user_id         := old.user_id;
    new.actor_id        := old.actor_id;
    new.type            := old.type;
    new.thread_id       := old.thread_id;
    new.post_id         := old.post_id;
    new.conversation_id := old.conversation_id;
    new.created_at      := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_notification on public.notifications;
create trigger trg_guard_notification before update on public.notifications
  for each row execute function public.guard_notification_fields();

-- הגנת הודעה פרטית: מותר לשנות רק את סימון הנקרא
create or replace function public.guard_message_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then
    new.body            := old.body;
    new.sender_id       := old.sender_id;
    new.conversation_id := old.conversation_id;
    new.created_at      := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_message on public.messages;
create trigger trg_guard_message before update on public.messages
  for each row execute function public.guard_message_fields();

-- הגבלת קצב הודעות פרטיות ודיווחים
create or replace function public.rate_limit_messages()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if exists (
    select 1 from public.messages
    where sender_id = new.sender_id and created_at > now() - interval '3 seconds'
  ) then
    raise exception 'יש להמתין כמה שניות בין הודעות';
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
  if exists (
    select 1 from public.reports
    where reporter_id = new.reporter_id and created_at > now() - interval '60 seconds'
  ) then
    raise exception 'יש להמתין דקה בין דיווחים';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_rate_reports on public.reports;
create trigger trg_rate_reports before insert on public.reports
  for each row execute function public.rate_limit_reports();

-- פתיחת שיחה פרטית עם משתמש, או החזרת שיחה קיימת
create or replace function public.start_conversation(p_other uuid)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_a uuid;
  v_b uuid;
  v_id uuid;
begin
  if v_me is null then raise exception 'יש להתחבר תחילה'; end if;
  if p_other is null or p_other = v_me then raise exception 'אי אפשר לפתוח שיחה עם עצמכם'; end if;
  if public.is_banned_user() then raise exception 'החשבון חסום משליחת הודעות'; end if;
  if not exists (select 1 from public.profiles where id = p_other) then
    raise exception 'המשתמש לא נמצא';
  end if;
  v_a := least(v_me, p_other);
  v_b := greatest(v_me, p_other);
  insert into public.conversations (user_a, user_b) values (v_a, v_b)
  on conflict (user_a, user_b) do nothing;
  select id into v_id from public.conversations where user_a = v_a and user_b = v_b;
  return v_id;
end;
$$;

grant execute on function public.start_conversation(uuid) to authenticated;

-- ------------------------------------------------------------
-- Row Level Security לטבלאות החדשות בלבד.
-- המדיניות הקיימת על הטבלאות הוותיקות לא נוגעים בה.
-- ------------------------------------------------------------

alter table public.conversations enable row level security;
alter table public.messages      enable row level security;
alter table public.notifications enable row level security;
alter table public.reports       enable row level security;

-- שיחות: רק המשתתפים רואים
drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations
  for select using (auth.uid() in (user_a, user_b));

drop policy if exists conversations_insert on public.conversations;
create policy conversations_insert on public.conversations
  for insert with check (
    auth.uid() in (user_a, user_b) and not public.is_banned_user()
  );

-- הודעות: רק משתתפי השיחה קוראים, השולח כותב בשמו, המקבל מסמן נקרא
drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages
  for select using (
    exists (
      select 1 from public.conversations c
      where c.id = conversation_id and auth.uid() in (c.user_a, c.user_b)
    )
  );

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
  for insert with check (
    auth.uid() = sender_id
    and not public.is_banned_user()
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and auth.uid() in (c.user_a, c.user_b)
    )
  );

drop policy if exists messages_update_read on public.messages;
create policy messages_update_read on public.messages
  for update using (
    sender_id <> auth.uid()
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and auth.uid() in (c.user_a, c.user_b)
    )
  )
  with check (
    sender_id <> auth.uid()
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and auth.uid() in (c.user_a, c.user_b)
    )
  );

-- התראות: כל משתמש רואה ומסמן רק את שלו. יצירה בטריגרים בלבד.
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select using (auth.uid() = user_id or public.is_admin());

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications
  for delete using (auth.uid() = user_id or public.is_admin());

-- דיווחים: משתמש מדווח בשמו ורואה את דיווחיו, מנהל מטפל בכול
drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports
  for insert with check (auth.uid() = reporter_id and not public.is_banned_user());

drop policy if exists reports_select on public.reports;
create policy reports_select on public.reports
  for select using (auth.uid() = reporter_id or public.is_admin());

drop policy if exists reports_admin_update on public.reports;
create policy reports_admin_update on public.reports
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists reports_admin_delete on public.reports;
create policy reports_admin_delete on public.reports
  for delete using (public.is_admin());

-- ------------------------------------------------------------
-- שמות ואייקוני קטגוריות חדשים, בלי למחוק דיונים
-- ------------------------------------------------------------

update public.categories set name = 'טארוט למתחילים', icon = '☾',
  description = 'צעדים ראשונים בעולם הטארוט, שאלות בסיס ותרגול מודרך', sort_order = 1
  where slug = 'beginners';
update public.categories set name = 'לימוד קלפי הטארוט', icon = '✦',
  description = 'משמעות הקלפים, סמליות, יסודות ופירושים מעמיקים', sort_order = 2
  where slug = 'cards';
update public.categories set name = 'פריסות ופירושים', icon = '✧',
  description = 'פריסות, שיטות קריאה ופירוש משותף של תוצאות', sort_order = 3
  where slug = 'spreads';
update public.categories set name = 'אהבה ויחסים', icon = '♥',
  description = 'שאלות ודיונים על אהבה, זוגיות ומערכות יחסים', sort_order = 4
  where slug = 'love';
update public.categories set name = 'עבודה וקריירה', icon = '♜',
  description = 'עבודה, פרנסה, עסקים והחלטות כלכליות', sort_order = 5
  where slug = 'career';
update public.categories set name = 'שאלות ותשובות', icon = '?',
  description = 'שאלות קצרות וקריאות ממוקדות, כולל שאלות של כן ולא', sort_order = 6
  where slug = 'yes-no';
update public.categories set name = 'התייעצות בין קוראי טארוט', icon = '☉',
  description = 'התייעצות מקצועית בין קוראי טארוט על קריאות ומקרים', sort_order = 7
  where slug = 'general';
update public.categories set name = 'מיסטיקה ורוחניות', icon = '✶',
  description = 'צמיחה אישית, מודעות, חיבור פנימי ועולם הרוח', sort_order = 8
  where slug = 'spiritual';

-- ------------------------------------------------------------
-- אחסון תמונות: bucket ציבורי לקריאה, העלאה לתיקיית המשתמש בלבד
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
    and not public.is_banned_user()
  );

drop policy if exists forum_images_update on storage.objects;
create policy forum_images_update on storage.objects
  for update using (
    bucket_id = 'forum-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  )
  with check (
    bucket_id = 'forum-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

drop policy if exists forum_images_delete on storage.objects;
create policy forum_images_delete on storage.objects
  for delete using (
    bucket_id = 'forum-images'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- ------------------------------------------------------------
-- הרשאות גישה ל-Data API (GRANTs)
-- ה-RLS קובע בפועל מי רואה ומי כותב מה.
-- ------------------------------------------------------------

grant usage on schema public to anon, authenticated;

grant select on public.profiles, public.categories, public.threads,
  public.posts, public.thread_likes, public.post_likes to anon;

grant select, insert, update, delete on public.profiles, public.categories,
  public.threads, public.posts, public.thread_likes, public.post_likes,
  public.thread_bookmarks, public.reports to authenticated;

grant select, insert on public.conversations to authenticated;
grant select, insert, update on public.messages to authenticated;
grant select, update, delete on public.notifications to authenticated;

-- מזהי bigint נוצרים מרצפים (sequences), נדרשת הרשאת שימוש בהם
grant usage, select on all sequences in schema public to authenticated;

-- הפיכת המשתמש הראשון למנהל: אחרי ההרשמה באתר, הריצו בנפרד
-- update public.profiles set role = 'admin' where username = 'הכינוי_שלכם';

-- ============================================================
-- חלק שלישי: שדרוג שני (אותו תוכן כמו supabase/upgrade2.sql)
-- ============================================================
-- ============================================================
-- פורום טארוט שדרוג שני של מסד הנתונים
-- מיגרציה תוספתית בלבד בלי מחיקת נתונים ובטוחה להרצה חוזרת
-- סדר הרצה: בהתקנה חדשה מריצים קודם את schema.sql
-- בפורום קיים מריצים קודם את upgrade.sql ורק אחר כך את הקובץ הזה
-- הרצה דרך Supabase Dashboard בתוך SQL Editor בהדבקת כל הקובץ ולחיצה על Run
-- לפני הרצה בלייב בדקו ששם אילוץ סוג ההתראות הוא notifications_type_check
-- אם בעתיד יתווספו סוגי התראות חדשים יש לעדכן את רשימת הערכים כאן לפני הרצה חוזרת
-- שמות הקטגוריות הזרועות ותיאוריהן יעודכנו בכל הרצה חוזרת
-- גם האב של תתי הקטגוריות הזרועות ייקבע מחדש בכל הרצה חוזרת
-- מזהי קטגוריה ודיון ותגובה וסקר הם bigint ומזהי משתמש הם uuid
-- ============================================================

create extension if not exists pgcrypto;

-- תיקון עמודות וטבלאות שנוצרו בעבר בטיפוס uuid שגוי
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'threads'
      and column_name = 'solution_post_id' and data_type = 'uuid'
  ) then
    alter table public.threads
      alter column solution_post_id type bigint using null;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'polls'
      and column_name in ('id', 'thread_id') and data_type = 'uuid'
  ) then
    drop table if exists public.poll_votes cascade;
    drop table if exists public.poll_options cascade;
    drop table if exists public.polls cascade;
  end if;
end $$;



-- ============================================================
-- קטגוריות עם קטגוריות אב ותתי קטגוריות
-- ============================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'categories'
      and column_name = 'parent_id' and data_type = 'uuid'
  ) then
    alter table public.categories
      alter column parent_id type bigint using null;
  end if;
end $$;

alter table public.categories
  add column if not exists parent_id bigint
    references public.categories(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'categories_parent_not_self'
      and conrelid = 'public.categories'::regclass
  ) then
    alter table public.categories
      add constraint categories_parent_not_self
      check (parent_id is null or parent_id <> id);
  end if;
end $$;

create index if not exists idx_categories_parent_sort
  on public.categories(parent_id, sort_order);

-- חמש עשרה קטגוריות ראשיות לפי הסדר המבוקש
-- בעדכון קטגוריה קיימת לא נוגעים באב שלה כדי לא לדרוס שינוי ידני
insert into public.categories (slug, name, description, icon, sort_order) values
  ('welcome',      'קבלת פנים והיכרות',        'מקום להציג את עצמכם ולהכיר את חברי הקהילה',              '✿', 1),
  ('beginners',    'טארוט למתחילים',           'צעדים ראשונים בעולם הטארוט שאלות בסיס ותרגול מודרך',     '☾', 2),
  ('cards',        'לימוד 78 קלפי הטארוט',     'משמעותם של 78 הקלפים סמליות יסודות ופירושים מעמיקים',    '✦', 3),
  ('reversed',     'קלפים הפוכים',             'משמעות קלפים כשהם מופיעים הפוכים בקריאה',                '↺', 4),
  ('symbols',      'סמלים וצירופי קלפים',      'סמלים חוזרים צירופי קלפים והקשרים בין קלפים בפריסה',     '♠', 5),
  ('spreads',      'פריסות טארוט',             'פריסות מוכרות שיטות קריאה ובחירת פריסה לשאלה',           '✧', 6),
  ('love',         'אהבה ומערכות יחסים',       'שאלות ודיונים על אהבה זוגיות ומערכות יחסים',             '♥', 7),
  ('career',       'עבודה קריירה וכספים',      'עבודה פרנסה עסקים והחלטות כלכליות',                      '♜', 8),
  ('yes-no',       'עזרה בפירוש פריסות',       'עזרה משותפת בפירוש פריסות שכבר נפתחו',                   '?', 9),
  ('general',      'התייעצות בין קוראי טארוט', 'התייעצות מקצועית בין קוראי טארוט על קריאות ומקרים',      '☉', 10),
  ('numerology',   'נומרולוגיה',               'מספרים תאריכי לידה שם אישי ומשמעותם',                    '7', 11),
  ('astrology',    'אסטרולוגיה',               'מזלות מפות לידה כוכבים ותחזיות',                         '★', 12),
  ('spiritual',    'קבלה ומיסטיקה',            'קבלה מיסטיקה צמיחה אישית וחיבור פנימי',                  '✶', 13),
  ('professional', 'טארוט כמקצוע',             'עבודה עם לקוחות אתיקה מחירים ובניית עסק בתחום הטארוט',   '⚜', 14),
  ('community',    'שיחות חופשיות וקהילה',     'שיחות חופשיות היכרות וקשרים בין חברי הפורום',            '☺', 15)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      icon = excluded.icon,
      sort_order = excluded.sort_order;

-- תתי קטגוריות זרועות עם אב לפי slug של הקטגוריה הראשית
-- סדר המיון של תת קטגוריה נגזר מסדר האב כדי לשמור על קיבוץ גם במיון כללי
insert into public.categories (slug, name, description, icon, sort_order, parent_id)
select v.slug, v.name, v.description, v.icon, v.sort_order, p.id
from (values
  ('beginners', 'beginners-first-questions',   'שאלות ראשונות',    'שאלות של מי שמתחילים ללמוד טארוט',              '☾', 201),
  ('beginners', 'beginners-daily-practice',    'תרגול יומי',       'קלף יומי תרגילים קצרים והרגלי לימוד',           '✦', 202),
  ('cards',     'cards-major-arcana',          'ארקנה גדולה',      'עשרים ושניים קלפי הארקנה הגדולה ומשמעותם',      '✶', 301),
  ('cards',     'cards-suits',                 'סדרות הקלפים',     'מטות גביעים חרבות ומטבעות וקלפי החצר',          '♠', 302),
  ('spreads',   'spreads-classic',             'פריסות קלאסיות',   'פריסות מוכרות כמו הצלב הקלטי ושלושה קלפים',     '✧', 601),
  ('spreads',   'spreads-original',            'פריסות מקוריות',   'פריסות שיצרתם בעצמכם ושיתוף שיטות חדשות',       '✦', 602),
  ('love',      'love-existing-relationship',  'זוגיות קיימת',     'שאלות על קשר קיים תקשורת וקירבה',               '♥', 701),
  ('love',      'love-searching',              'חיפוש אהבה',       'היכרויות פתיחות לקשר חדש וציפייה לאהבה',        '♡', 702),
  ('community', 'community-open-intros',       'היכרות חופשית',    'שיחות היכרות קלילות בין חברי הקהילה',           '☺', 1501),
  ('community', 'community-events',            'אירועים ומפגשים',  'מפגשים סדנאות ואירועים של קהילת הטארוט',        '✿', 1502)
) as v(parent_slug, slug, name, description, icon, sort_order)
join public.categories p on p.slug = v.parent_slug
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      icon = excluded.icon,
      sort_order = excluded.sort_order,
      parent_id = excluded.parent_id;

-- ============================================================
-- דיון שנפתר עם תגובת פתרון
-- ============================================================

alter table public.threads
  add column if not exists is_solved boolean not null default false;

alter table public.threads
  add column if not exists solution_post_id bigint
    references public.posts(id) on delete set null;

update public.threads set is_solved = false where is_solved is null;

alter table public.threads
  alter column is_solved set default false;

alter table public.threads
  alter column is_solved set not null;

create index if not exists idx_threads_solution_post
  on public.threads(solution_post_id)
  where solution_post_id is not null;

create index if not exists idx_threads_unsolved
  on public.threads(category_id, last_activity_at desc)
  where is_solved = false and is_deleted = false;

-- רק מחבר הדיון או מנהל משנים את שדות הפתרון
-- הטריגר פועל רק כששדות הפתרון נמצאים בעדכון ולכן מוני התגובות והלייקים והצפיות לא נחסמים
-- מחיקת תגובת הפתרון מנקה את הקישור דרך המפתח הזר ומסמנת את הדיון כלא פתור
create or replace function public.guard_thread_solution_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.solution_post_id is not null then
      raise exception 'אי אפשר לבחור פתרון לפני שנכתבו תגובות בדיון';
    end if;
    return new;
  end if;

  if new.is_solved is not distinct from old.is_solved
     and new.solution_post_id is not distinct from old.solution_post_id then
    return new;
  end if;

  if old.solution_post_id is not null
     and new.solution_post_id is null
     and not exists (
       select 1 from public.posts p
       where p.id = old.solution_post_id and p.is_deleted = false
     ) then
    new.is_solved := false;
    return new;
  end if;

  if auth.uid() is not null
     and not (
       (auth.uid() = old.author_id and not public.is_banned_user())
       or public.is_admin()
     ) then
    raise exception 'רק מחבר הדיון או מנהל יכולים לשנות את סימון הפתרון';
  end if;

  if new.solution_post_id is not null
     and not exists (
       select 1 from public.posts p
       where p.id = new.solution_post_id
         and p.thread_id = old.id
         and p.is_deleted = false
     ) then
    raise exception 'תגובת הפתרון חייבת להיות תגובה פעילה באותו דיון';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_thread_solution on public.threads;
create trigger trg_guard_thread_solution
  before insert or update of is_solved, solution_post_id on public.threads
  for each row execute function public.guard_thread_solution_fields();

-- מחיקה רכה של תגובת הפתרון מנקה את הקישור ומסמנת את הדיון כלא פתור
create or replace function public.clear_solution_on_post_delete()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  update public.threads
  set solution_post_id = null, is_solved = false
  where solution_post_id = new.id;
  return new;
end;
$$;

drop trigger if exists trg_clear_solution_on_post_delete on public.posts;
create trigger trg_clear_solution_on_post_delete
  after update of is_deleted on public.posts
  for each row
  when (old.is_deleted = false and new.is_deleted = true)
  execute function public.clear_solution_on_post_delete();

-- ============================================================
-- מעקב אחרי משתמשים והתראה על דיון חדש של משתמש במעקב
-- ============================================================

-- הרחבת סוגי ההתראות עם שמירת כל הערכים הקיימים
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (type in (
    'reply',
    'reply_to_comment',
    'follow',
    'mention',
    'message',
    'followed_user_thread'
  ));

create index if not exists idx_notifications_user_type
  on public.notifications(user_id, type, created_at desc);

create table if not exists public.user_follows (
  follower_id  uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create index if not exists idx_user_follows_following
  on public.user_follows(following_id, created_at desc);

create index if not exists idx_user_follows_follower
  on public.user_follows(follower_id, created_at desc);

alter table public.user_follows enable row level security;

drop policy if exists user_follows_select on public.user_follows;
create policy user_follows_select on public.user_follows
  for select using (true);

drop policy if exists user_follows_insert on public.user_follows;
create policy user_follows_insert on public.user_follows
  for insert with check (
    auth.uid() = follower_id and not public.is_banned_user()
  );

drop policy if exists user_follows_delete on public.user_follows;
create policy user_follows_delete on public.user_follows
  for delete using (
    auth.uid() = follower_id and not public.is_banned_user()
  );

-- התראה לכל העוקבים אחרי מחבר הדיון החדש
-- מי שגם תויגו בדיון מקבלים את התראת התיוג בלבד ולא התראה כפולה
create or replace function public.notify_followers_on_thread()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_mentions text[];
begin
  if new.is_deleted then
    return new;
  end if;

  select array_agg(m[1]) into v_mentions
  from regexp_matches(new.title || ' ' || new.body, '@([[:alnum:]א-ת_]{2,30})', 'g') as m;

  insert into public.notifications (user_id, actor_id, type, thread_id)
  select uf.follower_id, new.author_id, 'followed_user_thread', new.id
  from public.user_follows uf
  join public.profiles p on p.id = uf.follower_id
  where uf.following_id = new.author_id
    and uf.follower_id <> new.author_id
    and p.is_banned = false
    and (v_mentions is null or not (p.username = any(v_mentions)));
  return new;
end;
$$;

drop trigger if exists trg_notify_thread_followers on public.threads;
create trigger trg_notify_thread_followers
  after insert on public.threads
  for each row execute function public.notify_followers_on_thread();

-- ============================================================
-- סקרים בדיונים
-- ============================================================

create table if not exists public.polls (
  id         bigint generated always as identity primary key,
  thread_id  bigint not null unique
               references public.threads(id) on delete cascade,
  question   text not null check (char_length(question) between 3 and 300),
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  closes_at  timestamptz
);

create index if not exists idx_polls_created_by
  on public.polls(created_by, created_at desc);

create index if not exists idx_polls_closes_at
  on public.polls(closes_at)
  where closes_at is not null;

create table if not exists public.poll_options (
  id         bigint generated always as identity primary key,
  poll_id    bigint not null references public.polls(id) on delete cascade,
  label      text not null check (char_length(label) between 1 and 200),
  sort_order int not null default 0,
  constraint poll_options_id_poll_unique unique (id, poll_id)
);

create index if not exists idx_poll_options_poll_sort
  on public.poll_options(poll_id, sort_order, id);

create table if not exists public.poll_votes (
  poll_id    bigint not null references public.polls(id) on delete cascade,
  option_id  bigint not null,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id),
  constraint poll_votes_option_belongs_to_poll
    foreign key (option_id, poll_id)
    references public.poll_options(id, poll_id) on delete cascade
);

create index if not exists idx_poll_votes_option
  on public.poll_votes(option_id);

create index if not exists idx_poll_votes_user_updated
  on public.poll_votes(user_id, updated_at desc);

-- שיוך סקר לדיון ויוצר הסקר לא משתנים דרך הממשק
create or replace function public.guard_poll_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null
     and (new.thread_id <> old.thread_id or new.created_by <> old.created_by) then
    raise exception 'אי אפשר להעביר סקר לדיון אחר או לשנות את יוצרו';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_poll_fields on public.polls;
create trigger trg_guard_poll_fields
  before update on public.polls
  for each row execute function public.guard_poll_fields();

-- אפשרות לא עוברת בין סקרים דרך הממשק
create or replace function public.guard_poll_option_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and new.poll_id <> old.poll_id then
    raise exception 'אי אפשר להעביר אפשרות בין סקרים';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_poll_option_fields on public.poll_options;
create trigger trg_guard_poll_option_fields
  before update on public.poll_options
  for each row execute function public.guard_poll_option_fields();

-- בדיקת שיוך האפשרות לסקר וסגירת הסקר והגבלת קצב בסיסית
-- עד עשר הצבעות חדשות בדקה למשתמש והמתנה של חמש שניות בין שינויי הצבעה
create or replace function public.guard_poll_vote()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_closes_at timestamptz;
  v_thread_deleted boolean;
begin
  if tg_op = 'UPDATE' and auth.uid() is not null
     and (new.poll_id <> old.poll_id
          or new.user_id <> old.user_id
          or new.created_at <> old.created_at) then
    raise exception 'אפשר לשנות רק את האפשרות שנבחרה';
  end if;

  select p.closes_at, t.is_deleted
    into v_closes_at, v_thread_deleted
  from public.polls p
  join public.threads t on t.id = p.thread_id
  where p.id = new.poll_id;

  if not found then
    raise exception 'הסקר לא נמצא';
  end if;

  if v_thread_deleted then
    raise exception 'אי אפשר להצביע בדיון שנמחק';
  end if;

  if v_closes_at is not null and v_closes_at <= now() then
    raise exception 'הסקר כבר נסגר';
  end if;

  if not exists (
    select 1 from public.poll_options o
    where o.id = new.option_id and o.poll_id = new.poll_id
  ) then
    raise exception 'האפשרות שנבחרה לא שייכת לסקר הזה';
  end if;

  if tg_op = 'INSERT' then
    if (
      select count(*) from public.poll_votes v
      where v.user_id = new.user_id
        and v.created_at > now() - interval '1 minute'
    ) >= 10 then
      raise exception 'הצבעתם פעמים רבות מדי נסו שוב בעוד דקה';
    end if;
    if auth.uid() is not null then
      new.created_at := now();
      new.updated_at := now();
    end if;
  else
    if new.option_id is distinct from old.option_id
       and old.updated_at > now() - interval '5 seconds' then
      raise exception 'יש להמתין כמה שניות בין שינויי הצבעה';
    end if;
    new.updated_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_poll_vote on public.poll_votes;
create trigger trg_guard_poll_vote
  before insert or update on public.poll_votes
  for each row execute function public.guard_poll_vote();

alter table public.polls        enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes   enable row level security;

-- קריאת סקרים ואפשרויות והצבעות פתוחה לכולם
drop policy if exists polls_select on public.polls;
create policy polls_select on public.polls
  for select using (true);

drop policy if exists poll_options_select on public.poll_options;
create policy poll_options_select on public.poll_options
  for select using (true);

drop policy if exists poll_votes_select on public.poll_votes;
create policy poll_votes_select on public.poll_votes
  for select using (true);

-- יצירת סקר רק למחבר הדיון או למנהל ורק כשאינם חסומים
drop policy if exists polls_insert on public.polls;
create policy polls_insert on public.polls
  for insert with check (
    auth.uid() = created_by
    and not public.is_banned_user()
    and exists (
      select 1 from public.threads t
      where t.id = thread_id
        and t.is_deleted = false
        and (t.author_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists polls_update on public.polls;
create policy polls_update on public.polls
  for update using (
    (
      not public.is_banned_user()
      and (
        auth.uid() = created_by
        or exists (
          select 1 from public.threads t
          where t.id = thread_id and t.author_id = auth.uid()
        )
      )
    )
    or public.is_admin()
  )
  with check (
    (
      not public.is_banned_user()
      and (
        auth.uid() = created_by
        or exists (
          select 1 from public.threads t
          where t.id = thread_id and t.author_id = auth.uid()
        )
      )
    )
    or public.is_admin()
  );

drop policy if exists polls_delete on public.polls;
create policy polls_delete on public.polls
  for delete using (
    (
      not public.is_banned_user()
      and (
        auth.uid() = created_by
        or exists (
          select 1 from public.threads t
          where t.id = thread_id and t.author_id = auth.uid()
        )
      )
    )
    or public.is_admin()
  );

-- יצירת אפשרויות ועריכתן רק למחבר הדיון או למנהל ורק כשאינם חסומים
drop policy if exists poll_options_insert on public.poll_options;
create policy poll_options_insert on public.poll_options
  for insert with check (
    not public.is_banned_user()
    and exists (
      select 1
      from public.polls p
      join public.threads t on t.id = p.thread_id
      where p.id = poll_id
        and t.is_deleted = false
        and (t.author_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists poll_options_update on public.poll_options;
create policy poll_options_update on public.poll_options
  for update using (
    not public.is_banned_user()
    and exists (
      select 1
      from public.polls p
      join public.threads t on t.id = p.thread_id
      where p.id = poll_id
        and (t.author_id = auth.uid() or public.is_admin())
    )
  )
  with check (
    not public.is_banned_user()
    and exists (
      select 1
      from public.polls p
      join public.threads t on t.id = p.thread_id
      where p.id = poll_id
        and (t.author_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists poll_options_delete on public.poll_options;
create policy poll_options_delete on public.poll_options
  for delete using (
    not public.is_banned_user()
    and exists (
      select 1
      from public.polls p
      join public.threads t on t.id = p.thread_id
      where p.id = poll_id
        and (t.author_id = auth.uid() or public.is_admin())
    )
  );

-- הצבעה ושינוי הצבעה רק בשם המשתמש המחובר וכשהוא לא חסום
drop policy if exists poll_votes_insert on public.poll_votes;
create policy poll_votes_insert on public.poll_votes
  for insert with check (
    auth.uid() = user_id and not public.is_banned_user()
  );

drop policy if exists poll_votes_update on public.poll_votes;
create policy poll_votes_update on public.poll_votes
  for update using (
    auth.uid() = user_id and not public.is_banned_user()
  )
  with check (
    auth.uid() = user_id and not public.is_banned_user()
  );

drop policy if exists poll_votes_delete on public.poll_votes;
create policy poll_votes_delete on public.poll_votes
  for delete using (auth.uid() = user_id);

-- ============================================================
-- הרשאות גישה לממשק הנתונים
-- מדיניות השורות קובעת בפועל מי קורא ומי כותב
-- ============================================================

grant usage on schema public to anon, authenticated;

grant select on public.user_follows, public.polls,
  public.poll_options, public.poll_votes to anon;

grant select, insert, delete on public.user_follows to authenticated;

grant select, insert, update, delete on public.polls,
  public.poll_options to authenticated;

grant select, insert, update, delete on public.poll_votes to authenticated;

-- מזהי bigint נוצרים מרצפים ונדרשת הרשאת שימוש בהם למשתמשים מחוברים
grant usage, select on all sequences in schema public to authenticated;

-- ============================================================
-- בדיקות ידניות אחרי הרצה בלייב
-- select slug, name, parent_id, sort_order from public.categories order by sort_order;
-- select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_type_check';
-- select count(*) from public.categories where parent_id is null;
-- ============================================================
