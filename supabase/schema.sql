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

do $$ begin if to_regprocedure('public.start_conversation(uuid)') is not null then execute 'grant execute on function public.start_conversation(uuid) to authenticated'; end if; end $$;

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

-- ============================================================
-- חלק רביעי: בלוג מאמרים (אותו תוכן כמו supabase/upgrade3.sql)
-- ============================================================

-- ============================================================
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
  ('choose-your-first-tarot-deck', 'איך לבחור את החפיסה הראשונה שלך', 'החפיסה הראשונה לא צריכה להיות מושלמת, היא צריכה להיות ברורה ונעימה ללמידה. כך תבחר חפיסה שתלווה אותך בביטחון מהקריאה הראשונה.', 'אם אתה עומד מול מדף מלא חפיסות ומרגיש שהלב רוצה אחת והראש רוצה אחרת, אתה במקום הנכון. בחירת החפיסה הראשונה היא רגע מרגש, אבל היא גם רגע שקל להסתבך בו. יש חפיסות יפות, חפיסות מסתוריות, חפיסות עם ציורים מודרניים וחפיסות שנראות כמו יצירת אמנות. השאלה החשובה באמת אינה איזו חפיסה היא הכי מיוחדת, אלא איזו חפיסה תעזור לך ללמוד לקרוא בביטחון, להבין את הסמלים וליהנות מהדרך.

## התחל מהבסיס שכולם לומדים ממנו

לרוב המתחילים אני ממליץ להתחיל מחפיסה שמבוססת על מסורת ריידר וייט סמית. הסיבה פשוטה. ברוב הספרים, הקורסים והדיונים בפורום תמצא הסברים שמתייחסים לציורים האלה. בכל קלף יש סצנה ברורה, דמויות, צבעים ופרטים קטנים שמספרים סיפור. כשאתה לומד, אתה לא צריך לנחש מה הציור מנסה לומר. אתה יכול לראות אדם עומד בצומת, אישה מחזיקה גביע, או דמות מביטה אל האופק, ומשם להתחיל לפרש.

זה לא אומר שאתה חייב לקנות בדיוק את החפיסה הקלאסית בצבעים המקוריים. יש גרסאות עדינות יותר, גרסאות עם צבעי מים, וגרסאות ששומרות על אותם סמלים אבל בסגנון רך ונעים. אם הציור המקורי מרגיש לך כבד או מיושן, בחר גרסה שקרובה אליו אבל נעימה לעין שלך. העיקר שהסמלים יישארו מוכרים וברורים.

## שאל את עצמך שלוש שאלות פשוטות

לפני שאתה קונה, עצור לרגע ושאל את עצמך שלוש שאלות. ראשית, האם אני מבין מה קורה בציור גם בלי לקרוא הסבר. שנית, האם נעים לי להביט בקלפים האלה לאורך זמן. שלישית, האם הקלפים נוחים לאחיזה ולערבוב בידיים שלי. אם התשובה לשלוש השאלות היא כן, כנראה שמצאת חפיסה טובה להתחלה.

שים לב גם לגודל הקלפים ולאיכות הנייר. קלפים גדולים מדי עלולים להיות מסורבלים, וקלפים דקים מדי עלולים להתבלות מהר. חפיסה טובה לא צריכה להיות יקרה, אבל היא צריכה להרגיש יציבה. אתה תערבב אותה הרבה, תפרוש אותה על שולחן, ותיקח אותה איתך ממקום למקום. נוחות היא חלק מהלמידה, לא פינוק.

## אל תיתן לפחד לעצור אותך

יש אמונה מוכרת שאסור לקנות חפיסה לעצמך ושצריך לקבל אותה במתנה. זו אמונה יפה ויש בה כבוד למסורת, אבל היא לא חובה. רבים מהקוראים הטובים ביותר קנו לעצמם את החפיסה הראשונה, למדו איתה, טעו איתה, צחקו איתה, ורק כך נוצר הקשר האמיתי. אם מישהו מעניק לך חפיסה באהבה, זה נהדר. אם אתה בוחר אותה בעצמך מתוך סקרנות וכוונה טובה, זה נהדר לא פחות.

גם לא צריך לחכות לסימן מיוחד. לפעמים החפיסה הראשונה היא פשוט זו שגרמה לך לעצור, להביט שוב, ולהרגיש סקרנות. הסקרנות הזאת חשובה יותר מכל הבטחה שיווקית על כוחות מיוחדים. טארוט לומדים בהתמדה, בהקשבה ובתרגול, והחפיסה היא כלי שעוזר לך לעשות בדיוק את זה.

## מה לעשות בשבוע הראשון עם החפיסה

כשהחפיסה מגיעה הביתה, אל תמהר לעשות פריסה גדולה ומורכבת. פתח אותה לאט, עבור על הקלפים אחד אחד, ושם לב לאילו ציורים אתה נמשך ואילו מעוררים בך אי נוחות. כתוב לעצמך מילה אחת לכל קלף, לפי התחושה הראשונה שלך. אחר כך בחר קלף אחד בכל בוקר ושאל מה הוא מלמד אותי היום. בערב חזור אליו ובדוק מה קרה במהלך היום.

התרגול הפשוט הזה בונה שפה אישית בינך לבין הקלפים. עם הזמן תוסיף את המשמעויות המקובלות, את המספרים, את היסודות ואת הקשר בין קלפים בפריסה. אבל הבסיס תמיד יישאר אותו בסיס. להביט, להרגיש, לשאול, ולהקשיב לתשובה שעולה בך.

## טעות נפוצה של מתחילים

הטעות הנפוצה ביותר היא לקנות כמה חפיסות בבת אחת לפני שלמדו אחת לעומק. כל חפיסה חדשה מביאה שפה מעט שונה, וכשקופצים ביניהן מהר מדי נוצר בלבול. תן לעצמך זמן עם חפיסה אחת טובה. למד אותה היטב, קרא איתה לעצמך ולחברים קרובים, ורק אחר כך, אם תרצה, הוסף חפיסה נוספת לאוסף.

זכור גם שאין חפיסה שתעשה את העבודה במקומך. החפיסה הטובה ביותר היא זו שתפתח שוב ושוב, שתלמד ממנה, ושתרגיש איתה בבית. אם בחרת חפיסה ברורה, נעימה ונוחה, עשית בחירה מצוינת.

ספר לנו בפורום איזו חפיסה בחרת ולמה היא דיברה אליך, ואם אתה מתלבט בין שתי חפיסות אתה מוזמן להעלות דיון ולקבל עצה מהקהילה, או להתייעץ איתי באופן אישי לפני שאתה מתחיל.', 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/90/RWS_Tarot_00_Fool.jpg/500px-RWS_Tarot_00_Fool.jpg', true),
  ('major-and-minor-arcana', 'מה ההבדל בין ארקנה גדולה לארקנה קטנה', 'הארקנה הגדולה מספרת על שיעורי חיים עמוקים, והארקנה הקטנה מספרת על חיי היומיום. כשתבין את ההבדל, כל פריסה תהפוך לברורה ומדויקת יותר.', 'כשפותחים חפיסת טארוט לראשונה, קל להתבלבל מהכמות. שבעים ושמונה קלפים, שמות רבים, ציורים עשירים, ותחושה שצריך לזכור הכול בבת אחת. אבל בתוך החפיסה יש מבנה פשוט ויפה. היא מחולקת לשתי קבוצות עיקריות, הארקנה הגדולה והארקנה הקטנה. ברגע שמבינים את ההבדל ביניהן, הקריאה נעשית רגועה יותר, והסיפור שהקלפים מספרים מתחיל להתחבר.

המילה ארקנה פירושה סודות או תעלומות. כל קלף מגלה חלק מהסוד, אבל לא באותה עוצמה ולא באותו עומק. יש קלפים שמדברים על תקופה שלמה בחיים, ויש קלפים שמדברים על שיחה אחת, על החלטה קטנה, או על מצב רוח של בוקר אחד. שני הסוגים חשובים, ושניהם יחד יוצרים תמונה שלמה.

## הארקנה הגדולה, שיעורי החיים

בארקנה הגדולה יש עשרים ושניים קלפים, מהשוטה ועד העולם. אלה הקלפים שרבים מכירים גם בלי ללמוד טארוט. הקוסם, הכוהנת הגדולה, האוהבים, המרכבה, המוות, השמש והכוכב. כל אחד מהם מייצג כוח גדול, שלב בהתפתחות, או שיעור שהחיים מבקשים ללמד אותנו.

כשקלף מהארקנה הגדולה מופיע בפריסה, כדאי להאט ולהקשיב. הוא בדרך כלל לא מדבר על פרט טכני קטן, אלא על כיוון, על זהות, על אמונה, או על שינוי עמוק שמתרחש מבפנים. לדוגמה, קלף המגדל יכול לדבר על מבנה ישן שמתפרק כדי לפנות מקום לאמת חדשה, וקלף הכוכב יכול לדבר על תקווה וריפוי אחרי תקופה קשה. אלה לא אירועים של יום אחד בלבד, אלא תהליכים שמלווים אותנו זמן מה.

אפשר לחשוב על הארקנה הגדולה כמו על פרקים בספר החיים. כל פרק מלמד משהו, וכל שלב מכין אותנו לשלב הבא. המסע מתחיל בשוטה שיוצא לדרך בתמימות, עובר דרך כוח, אהבה, פחד, חכמה ומשבר, ומסתיים בעולם שמסמל שלמות והשלמה.

## הארקנה הקטנה, החיים עצמם

בארקנה הקטנה יש חמישים ושישה קלפים, מחולקים לארבע סדרות. מטות, גביעים, חרבות ומטבעות. כל סדרה קשורה לתחום אחר בחיים. המטות קשורים לאש, לרצון, ליצירה ולפעולה. הגביעים קשורים למים, לרגש, לאהבה ולמערכות יחסים. החרבות קשורות לאוויר, למחשבה, למילים ולאתגרים. המטבעות קשורים לאדמה, לגוף, לכסף ולעבודה מעשית.

הקלפים האלה מספרים על היומיום. על שיחה עם בן זוג, על לחץ בעבודה, על החלטה כלכלית, על עייפות, על שמחה קטנה, או על צורך במנוחה. הם לא פחות חשובים מהקלפים הגדולים. להפך, הם אלה שמראים איך השיעור הגדול מתבטא בחיים האמיתיים, כאן ועכשיו.

בתוך כל סדרה יש קלפים ממוספרים מאס ועד עשר, וגם קלפי חצר. מלכה, מלך, אביר ונסיך או נער. הקלפים הממוספרים מראים שלב בתהליך, וקלפי החצר יכולים לייצג אדם, תכונה, או דרך התנהגות שכדאי לאמץ או לבחון.

## איך לקרוא את שתיהן יחד בפריסה

בפריסה טובה לא בוחרים בין גדולה לקטנה. קוראים את שתיהן יחד, כמו שמקשיבים גם למנגינה וגם למילים. אם מופיעים קלפים רבים מהארקנה הגדולה, סביר שהשאלה נוגעת לתקופה משמעותית או לשינוי עמוק. אם רוב הקלפים הם מהארקנה הקטנה, סביר שהנושא מעשי ויומיומי יותר, ושהפתרון נמצא בצעדים קטנים וברורים.

נסה לשאול את עצמך שלוש שאלות בכל פריסה. מה השיעור הגדול שמסתתר כאן. איך הוא מופיע בחיי היומיום שלי. ומה הצעד הקטן שאני יכול לעשות כבר עכשיו. שלוש השאלות האלה מחברות בין הרוח לבין המעשה, וזה בדיוק המקום שבו טארוט הופך לכלי מועיל באמת.

לדוגמה, אם יצא קלף האוהבים לצד שני גביעים, השיעור הגדול קשור לבחירה מהלב ולחיבור, והביטוי היומיומי הוא שיחה כנה עם אדם קרוב. אם יצא קלף גלגל המזל לצד שמונה מטבעות, השיעור הגדול קשור לשינוי ולמחזור חדש, והביטוי המעשי הוא ללמוד מיומנות, להתמיד בעבודה, ולהכין את הקרקע.

## לא צריך לזכור הכול מיד

אל תנסה לשנן שבעים ושמונה משמעויות בשבוע אחד. התחל בהבנת המבנה. הכר את עשרים ושניים הקלפים הגדולים כסיפור אחד, ואת ארבע הסדרות כארבעה תחומי חיים. משם, כל קלף חדש שתלמד ימצא את מקומו בקלות רבה יותר. הלמידה תהפוך ממאמץ של זיכרון למסע של הבנה.

עם הזמן תראה שהחלוקה הזאת עוזרת לך גם מחוץ לקלפים. לפעמים הבעיה היא לא השיחה הקטנה של היום, אלא שיעור גדול שחוזר שוב ושוב. ולפעמים לא צריך מהפכה גדולה, אלא רק צעד מעשי אחד, שיחה אחת טובה, או יום אחד של מנוחה.

איזה קלף מהארקנה הגדולה מלווה אותך בתקופה האחרונה, ואיך הוא מתבטא ביומיום שלך. שתף אותנו בדיון בפורום, ואם אתה רוצה להבין פריסה שבה יצאו לך קלפים משתי הקבוצות, אתה מוזמן להעלות אותה לדיון או להתייעץ איתי באופן אישי.', 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/RWS_Tarot_01_Magician.jpg/500px-RWS_Tarot_01_Magician.jpg', true),
  ('reading-reversed-cards', 'איך לקרוא קלף הפוך בלי להיבהל', 'קלף הפוך הוא לא סימן רע ולא עונש. הוא הזמנה להביט פנימה, לבדוק מה תקוע, ולמצוא דרך רכה ומדויקת יותר להתקדם.', 'כמעט כל מי שמתחיל לקרוא בטארוט נתקל ברגע הזה. מערבבים, פורשים, הופכים קלף, ופתאום הוא מופיע הפוך. הלב מתכווץ מעט, והמחשבה הראשונה היא שמשהו רע עומד לקרות. אני רוצה להרגיע אותך כבר בתחילת הדרך. קלף הפוך הוא לא קללה, הוא לא עונש, והוא לא אומר שהכול אבוד. הוא פשוט דרך נוספת של הקלפים לדבר איתנו, לפעמים בעדינות ולפעמים בישירות.

יש קוראים שבוחרים לא לקרוא קלפים הפוכים בכלל, וזה לגיטימי לגמרי. הם מערבבים כך שכל הקלפים יישארו ישרים, ומפרשים את הצל ואת האור מתוך ההקשר של הפריסה. אחרים מרגישים שהקלף ההפוך מוסיף עומק ודיוק. אין דרך אחת נכונה לכולם. יש דרך שמתאימה לך, לקצב שלך, ולשלב שבו אתה נמצא בלמידה.

## מה קלף הפוך יכול לומר

במקום לחשוב על הפוך כעל ההפך המוחלט, נסה לחשוב עליו כעל שינוי בעוצמה או בכיוון. לפעמים האנרגיה של הקלף חסומה או תקועה. לפעמים היא פנימית ולא חיצונית. לפעמים היא רק מתחילה להתעורר, ולפעמים היא כבר עברה את שיאה ומתחילה להירגע. לפעמים הקלף ההפוך מזמין אותנו לבדוק מה אנחנו לא רואים, או מה אנחנו נמנעים מלהרגיש.

קח לדוגמה את קלף הכוכב. כשהוא ישר, הוא מדבר על תקווה, ריפוי, השראה ואמון בדרך. כשהוא הפוך, הוא לא אומר שאין תקווה. הוא יכול לומר שהתקווה קיימת אבל קשה לך להרגיש אותה עכשיו, או שאתה צריך מנוחה לפני שתוכל שוב להאמין. זו קריאה אנושית ורכה הרבה יותר מאשר קביעה קשה ומפחידה.

גם קלף חזק כמו השמש, כשהוא הפוך, לא מבטל את השמחה. הוא יכול לרמוז שהשמחה נמצאת אבל מוסתרת מאחורי עייפות, דאגה או חוסר ביטחון. התפקיד שלך כקורא הוא לא להפחיד, אלא לעזור לאדם שמולך, וגם לעצמך, לראות היכן האור עדיין נמצא.

## שלוש שאלות שמרגיעות את הקריאה

כשמופיע קלף הפוך, עצור ושאל שלוש שאלות פשוטות. ראשית, מה האנרגיה הישרה של הקלף. שנית, מה יכול לחסום אותה או להפנות אותה פנימה. שלישית, מה הצעד הקטן שיכול לשחרר אותה. שלוש השאלות האלה הופכות פחד לסקרנות, וסקרנות היא הכלי הטוב ביותר בקריאת טארוט.

שים לב גם לקלפים שסביבו. קלף הפוך לא חי לבד. אם לצידו יש קלפים תומכים, ייתכן שהחסימה זמנית והדרך פתוחה. אם לצידו יש קלפים מאתגרים, ייתכן שצריך זמן, סבלנות או שיחה כנה. ההקשר תמיד חשוב יותר ממשמעות אחת קבועה בספר.

חשוב גם לבדוק את השאלה שנשאלה. אם שאלת על עבודה ויצא קלף הפוך שקשור לרגש, אולי הבעיה אינה המשימה עצמה אלא העומס הרגשי שאתה נושא. אם שאלת על זוגיות ויצא קלף הפוך שקשור למחשבה, אולי המילים שלא נאמרו הן לב העניין. הקלף ההפוך לעיתים מצביע בדיוק על המקום השקט שמתחת לפני השטח.

## טעות שכדאי להימנע ממנה

הטעות הנפוצה ביותר היא להפוך כל קלף הפוך לנבואה קשה. כך נוצר פחד, וכך אנשים מתרחקים מהטארוט במקום להתקרב לעצמם. טארוט טוב לא אמור לסגור דלתות. הוא אמור לפתוח הבנה. גם כשהמסר מאתגר, אפשר לנסח אותו בכבוד ובאחריות, ולהציע דרך פעולה, נקודת מבט חדשה, או זמן למחשבה.

טעות נוספת היא לנסות לזכור משמעות הפוכה נפרדת לכל אחד מהקלפים. זה מעמיס על הזיכרון ומרחיק מהאינטואיציה. במקום זאת, למד היטב את המשמעות הישרה, ואז שאל איך היא נראית כשהיא חסומה, פנימית, מוחלשת או מתעכבת. עם תרגול, התשובה תבוא בטבעיות.

## תרגול קטן לשבוע הקרוב

בכל יום השבוע, שלוף קלף אחד בבוקר. אם הוא ישר, כתוב מה הוא מזמין אותך לעשות היום. אם הוא הפוך, כתוב מה הוא מזמין אותך לבדוק, להרגיש או לשחרר היום. בערב חזור לרשימה ובדוק מה באמת קרה. אחרי שבוע תגלה שהקלפים ההפוכים לא הפחידו אותך, אלא לימדו אותך להקשיב לעצמך בעומק גדול יותר.

אם אתה עדיין מרגיש לא בנוח, מותר לך להחליט שבשלב הזה אתה לא קורא הפוכים. זו לא חולשה, זו בחירה מודעת. כשתרגיש מוכן, תוכל להוסיף את הרובד הזה לאט, בלי לחץ ובלי דרמה. הלמידה בטארוט היא מסע, וכל שלב בו ראוי לכבוד.

בפעם הבאה שיופיע אצלך קלף הפוך, נשום עמוק, הבט בו בסקרנות, ושאל מה הוא בא ללמד אותך מבפנים. שתף אותנו בפורום איזה קלף הפוך יצא לך ומה הבנת ממנו, ואם אתה רוצה עזרה בפרשנות של פריסה שלמה, אתה מוזמן לפתוח דיון או להתייעץ איתי באופן אישי.', 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/db/RWS_Tarot_17_Star.jpg/500px-RWS_Tarot_17_Star.jpg', true),
  ('three-card-spread-for-beginners', 'פריסת שלושה קלפים למתחילים', 'פריסת שלושה קלפים היא הדרך הפשוטה והחכמה להתחיל לקרוא בטארוט. במאמר תלמדו איך לפרוס, איך לפרש כל עמדה, ואיך לחבר את שלושת הקלפים לסיפור אחד ברור.', 'אם אתם בתחילת הדרך עם קלפי הטארוט, ודאי שמעתם על פריסות גדולות ומורכבות עם עשרה קלפים ויותר. האמת היא שכדי לקבל תשובה טובה וברורה, לא תמיד צריך הרבה קלפים. פריסת שלושה קלפים היא אחת הפריסות האהובות והשימושיות ביותר, גם אצל קוראים מנוסים, משום שהיא פשוטה, ממוקדת, ומאפשרת לראות תמונה שלמה בלי ללכת לאיבוד בפרטים. במאמר הזה נלמד יחד איך לעבוד איתה נכון, צעד אחר צעד, ובסוף תוכלו לנסות בעצמכם בביטחון.

## מהי פריסת שלושה קלפים ולמה היא מתאימה למתחילים

בפריסה זו שולפים שלושה קלפים ומניחים אותם בשורה, משמאל לימין או מימין לשמאל, לפי מה שנוח לכם. כל קלף מייצג עמדה אחרת, ושלושתם יחד מספרים סיפור קצר עם התחלה, אמצע וסוף. היתרון הגדול למתחילים הוא שאין עומס. במקום לנסות לזכור משמעויות של קלפים רבים ולחבר ביניהם, אתם מתמקדים בשלושה קלפים בלבד, לומדים להקשיב להם, ומגלים איך הם מדברים זה עם זה. כך בונים בהדרגה את האינטואיציה ואת הביטחון, בלי תחושת הצפה.

חשוב לזכור שהטארוט אינו קובע עבורכם את העתיד בצורה נוקשה. הקלפים משקפים אנרגיות, נטיות ואפשרויות, ומציעים נקודת מבט חדשה על מצב שאתם נמצאים בו. הבחירה תמיד נשארת בידיכם, וזה בדיוק הכוח של הקריאה.

## שלוש העמדות הקלאסיות

הצורה המוכרת ביותר של הפריסה היא עבר, הווה ועתיד. הקלף הראשון מספר על מה שהוביל אתכם למצב הנוכחי, על שורש העניין או על חוויה שעדיין משפיעה עליכם. הקלף השני מתאר את ההווה, את האנרגיה שסביבכם כרגע, את האתגר או את ההזדמנות שעומדים לפניכם. הקלף השלישי מצביע על הכיוון שאליו הדברים נוטים להתפתח אם תמשיכו באותה דרך, והוא בגדר אפשרות ולא גזירה.

עם הזמן תגלו שאפשר להתאים את העמדות לשאלה שלכם. למשל, מצב, אתגר ועצה. או, מה כדאי לי לדעת, מה כדאי לי לעשות, ומה כדאי לי לשחרר. או, גוף, לב ומחשבה. היופי בפריסה הוא הגמישות שלה. כל עוד אתם מגדירים מראש מה מייצג כל קלף, הקריאה תהיה בהירה ומדויקת יותר.

## איך לפרוס, צעד אחר צעד

ראשית, מצאו מקום שקט שבו תוכלו להתרכז כמה דקות בלי הפרעות. קחו נשימה עמוקה, וחשבו על השאלה שלכם. כדאי לנסח שאלה פתוחה, למשל מה כדאי לי להבין לגבי העבודה החדשה, במקום שאלה סגורה של כן או לא. אחר כך ערבבו את החפיסה בנחת, תוך כדי שאתם מחזיקים את השאלה במחשבה. אין דרך אחת נכונה לערבב, העיקר שתרגישו מחוברים לרגע.

כשתרגישו מוכנים, שלפו שלושה קלפים והניחו אותם לפניכם כשהם הפוכים. הפכו אותם אחד אחד, והתבוננו בכל קלף לפני שאתם עוברים לבא אחריו. שימו לב לצבעים, לדמויות, לתנועה ולתחושה הראשונה שעולה בכם. לעיתים התחושה הראשונה היא המדויקת ביותר, עוד לפני שפותחים ספר או מחפשים פירוש. רק לאחר מכן קראו את המשמעות המקובלת של כל קלף, וחברו אותה לעמדה שלו ולשאלה ששאלתם.

## דוגמה לקריאה קצרה

נניח ששאלתם על קשר חדש שמתחיל להתפתח, ויצאו לכם הקלפים הבאים. בעמדת העבר יצא קלף הירח, שמספר על בלבול, חוסר ודאות ופחדים ישנים שמלווים אתכם ממערכות יחסים קודמות. בעמדת ההווה יצא קלף השמש, שמביא בהירות, שמחה ותחושה שהדברים סוף סוף מתבהרים. בעמדת העתיד יצא קלף שני גביעים, שמסמל חיבור הדדי, הבנה ושותפות רגשית.

כשמחברים את שלושת הקלפים, מתקבל סיפור מעודד. בעבר היה ערפל וחשש, בהווה נכנס אור ובהירות, והכיוון הוא חיבור אמיתי ומאוזן. שימו לב איך הקלפים לא עומדים לבדם, אלא יוצרים תנועה. מהחושך אל האור, ומהאור אל החיבור. זו בדיוק המיומנות שתפתחו עם התרגול, לראות את הסיפור ולא רק את הקלף הבודד.

## טעויות נפוצות שכדאי להימנע מהן

טעות נפוצה אחת היא לשלוף קלף נוסף בכל פעם שהתשובה לא מוצאת חן בעיניכם, עד שיוצא קלף נעים. כך מאבדים את המסר האמיתי. עדיף להישאר עם שלושת הקלפים, גם אם הם מאתגרים, ולשאול מה הם באים ללמד אתכם. טעות נוספת היא לשאול את אותה שאלה שוב ושוב באותו יום. תנו לקריאה זמן לחלחל, ולעיתים התובנה מגיעה דווקא אחרי כמה שעות או ימים.

כדאי גם לרשום את הקריאות שלכם במחברת קטנה, עם התאריך, השאלה והקלפים שיצאו. אחרי כמה שבועות תוכלו לחזור אחורה ולראות עד כמה הקלפים דייקו, ומה למדתם על עצמכם בדרך. הרישום הזה הוא אחד הכלים הטובים ביותר להתקדמות.

## לסיכום

פריסת שלושה קלפים היא נקודת פתיחה מצוינת לכל מי שרוצה להיכנס לעולם הטארוט ברוגע ובביטחון. היא קצרה, ברורה, ועם זאת עמוקה מספיק כדי לתת תשובות משמעותיות על אהבה, עבודה, משפחה והתפתחות אישית. תרגלו אותה כמה פעמים בשבוע, הקשיבו לתחושות שלכם, ואל תפחדו לטעות. כל קריאה היא שיעור.

מוזמנים לשתף בפורום את הפריסה הראשונה שלכם, לספר אילו קלפים יצאו לכם, ולקבל עזרה בפירוש מהקהילה. ואם אתם מרגישים שאתם זקוקים לליווי אישי ומעמיק יותר, אתם מוזמנים לפנות אליי להתייעצות. אשמח ללוות אתכם בדרך.', 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/42/Pents03.jpg/500px-Pents03.jpg', true),
  ('how-to-ask-a-good-tarot-question', 'איך לנסח שאלה טובה לטארוט', 'איכות הקריאה מתחילה עוד לפני שליפת הקלף הראשון, בניסוח השאלה. במאמר תגלו איך להפוך שאלה סגורה ומבלבלת לשאלה פתוחה שמביאה תובנה אמיתית ויכולת פעולה.', 'רבים מגיעים אל הטארוט עם שאלה בוערת בלב, אבל לא תמיד יודעים איך לנסח אותה. הם שואלים האם הוא יחזור אליי, האם אקבל את העבודה, האם זה יצליח. אלו שאלות אנושיות ומובנות לגמרי, אך הן סוגרות את הקריאה לתשובה של כן או לא, ומשאירות אתכם בלי כלים אמיתיים לפעולה. הסוד לקריאה טובה ומעמיקה טמון דווקא בשאלה. כששואלים נכון, הקלפים מספרים סיפור עשיר, נותנים הכוונה, ומחזירים לידיכם את הכוח לבחור.

## למה ניסוח השאלה כל כך חשוב

הטארוט הוא כלי של תובנה והכוונה, לא מכונה שמנבאת תוצאות קבועות מראש. העתיד מושפע מהבחירות שלכם, מהנסיבות, ומאנשים נוספים סביבכם. כשאתם שואלים שאלה סגורה, אתם למעשה מבקשים מהקלפים להחליט במקומכם, ומוותרים על החלק שלכם בתהליך. לעומת זאת, שאלה פתוחה מזמינה את הקלפים להאיר את המצב מזוויות שלא חשבתם עליהן, לחשוף מה מסתתר מתחת לפני השטח, ולהציע דרכי פעולה.

חשבו על זה כך. שאלה סגורה היא כמו דלת שנפתחת או נסגרת. שאלה פתוחה היא כמו חלון גדול שדרכו נכנס אור, ואפשר לראות את כל הנוף. אתם עדיין בוחרים לאן ללכת, אבל עכשיו אתם רואים טוב יותר את הדרך.

## מהופך לשאלה פתוחה, דוגמאות מעשיות

במקום לשאול האם הוא אוהב אותי, נסו לשאול מה חשוב לי להבין על הקשר בינינו בתקופה הזו. במקום האם אצליח בעסק, שאלו מה יעזור לי לקדם את העסק שלי בחודשים הקרובים. במקום האם כדאי לי לעזוב את העבודה, שאלו מה עליי לשקול לפני שאני מקבל החלטה על שינוי תעסוקתי. שימו לב שהשאלות החדשות לא מתחמקות מהנושא, הן פשוט פותחות אותו. הן מאפשרות לקלפים לדבר על רגשות, על אתגרים, על הזדמנויות ועל צעדים מעשיים.

מילים שעוזרות לפתוח שאלה הן מה, איך, ובאיזו דרך. שאלות שמתחילות במילים האלו מזמינות תשובה עמוקה. לעומת זאת, שאלות שמתחילות במילה האם נוטות לצמצם את הקריאה. זה לא אומר שאסור לשאול אותן לעולם, אבל כדאי לדעת שהתשובה תהיה מוגבלת, ולעיתים גם מבלבלת.

## התמקדו בעצמכם, לא באחרים

עיקרון חשוב נוסף הוא לשאול על עצמכם ועל מה שבשליטתכם, ולא לנסות לחדור למחשבות של אדם אחר. במקום לשאול מה הוא חושב עליי בסתר, שאלו איך אני יכולה לתקשר בצורה ברורה ורגועה יותר בקשר הזה. במקום לשאול למה היא מתנהגת כך, שאלו מה השיעור שלי בתוך המצב הזה, ואיך נכון לי להגיב. שאלות כאלו מחזירות את המוקד אליכם, אל הצמיחה שלכם ואל הבחירות שלכם, וזה המקום שבו מתרחש שינוי אמיתי.

יש בכך גם כבוד לפרטיות של האדם האחר. הטארוט במיטבו כשהוא משמש מראה עבור השואל, ולא כלי לריגול אחרי אחרים. כשתשאלו על עצמכם, תופתעו לגלות כמה בהירות תקבלו גם לגבי המצב כולו.

## הגדירו מסגרת זמן הגיונית

שאלה טובה כוללת לרוב גם מסגרת זמן. במקום לשאול מתי אתחתן, שאלו מה כדאי לי לעשות בשנה הקרובה כדי לפתוח את הלב לקשר משמעותי. במקום לשאול האם אי פעם אהיה מאושר, שאלו מה יתמוך בי בתקופה הקרובה כדי להרגיש יותר שמחה וסיפוק. מסגרת זמן של כמה חודשים עד שנה היא בדרך כלל מעשית ומדויקת. היא נותנת לקלפים הקשר, ונותנת לכם יעד שאפשר לעבוד לקראתו.

כדאי גם להימנע משאלה שכוללת כמה נושאים בבת אחת, למשל מה יקרה עם העבודה, הזוגיות והבריאות שלי. פצלו את השאלה הגדולה לשאלות קטנות וממוקדות, וערכו קריאה נפרדת לכל נושא. כך כל תשובה תהיה חדה וברורה יותר.

## שאלה אחת, קריאה אחת

לפעמים, כשהתשובה לא נעימה או לא ברורה, מתעורר רצון לשאול שוב מיד, בניסוח אחר, בתקווה לתשובה אחרת. חשוב לעצור כאן. אם לא הבנתם את המסר, אפשר לשלוף קלף הבהרה אחד, או פשוט לתת לקריאה לשקוע ולחזור אליה אחרי זמן. שאילת אותה שאלה שוב ושוב יוצרת רעש ובלבול, ומקשה לשמוע את הקול הפנימי שלכם, שהוא חלק בלתי נפרד מהקריאה.

לפני הקריאה, קחו רגע שקט. נשמו עמוק, כתבו את השאלה על דף, וקראו אותה בקול. שאלו את עצמכם האם השאלה פתוחה, האם היא מתמקדת בי, והאם יש בה מסגרת זמן. אם התשובה חיובית, אתם מוכנים לערבב את הקלפים.

## לסיכום

ניסוח שאלה טובה הוא מיומנות שנלמדת עם הזמן, והיא משנה לגמרי את חוויית הקריאה. שאלה פתוחה, ממוקדת בכם, עם מסגרת זמן ברורה, תביא לכם תובנות שאפשר ממש לפעול לפיהן, במקום תשובה קצרה שמשאירה אתכם באותו מקום. זכרו, הקלפים לא באים להחליט במקומכם. הם באים להאיר לכם את הדרך, כדי שההחלטה שלכם תהיה מודעת ובטוחה יותר.

מוזמנים לכתוב בפורום שאלה שאתם מתלבטים איך לנסח, ונעזור לכם יחד להפוך אותה לשאלה פתוחה ומדויקת. ואם יש נושא שמעסיק אתכם ותרצו קריאה אישית ומעמיקה, אתם מוזמנים לפנות אליי להתייעצות. אשמח לעזור לכם לשאול את השאלה הנכונה, ולשמוע מה הקלפים מספרים.', 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/88/RWS_Tarot_02_High_Priestess.jpg/500px-RWS_Tarot_02_High_Priestess.jpg', true),
  ('tarot-and-love', 'טארוט ואהבה, מה הקלפים באמת מספרים', 'שאלות על אהבה הן מהשאלות הנפוצות ביותר בקריאות טארוט. במאמר נגלה מה הקלפים יכולים ללמד אותנו על קשרים, על הלב שלנו, ועל הדרך לבנות זוגיות בריאה ומאוזנת.', 'אין נושא שמביא אנשים אל קלפי הטארוט יותר מאשר האהבה. האם הוא חושב עליי, האם הקשר הזה נכון לי, מתי תגיע האהבה הגדולה, האם כדאי לתת עוד הזדמנות. מאחורי כל השאלות האלו מסתתרת כמיהה אנושית עמוקה לחיבור, לביטחון ולהבנה. הטארוט יכול להיות חבר נאמן בדרך הזו, אם יודעים להקשיב לו נכון. במאמר הזה נדבר על מה שהקלפים באמת מספרים על אהבה, ומה הם לא יכולים, וגם לא צריכים, לספר.

## הקלפים כמראה ללב שלכם

הדבר החשוב ביותר להבין הוא שהקלפים משקפים קודם כול אתכם. את הרגשות שלכם, את הפחדים שלכם, את הדפוסים שחוזרים על עצמם בקשרים שלכם, ואת מה שאתם באמת מחפשים. כשקלף חוזר ומופיע בקריאות אהבה שוב ושוב, כדאי לעצור ולשאול מה הוא בא ללמד אתכם על עצמכם. לפעמים המסר אינו על האדם האחר, אלא על גבול שצריך להציב, על פצע ישן שמבקש ריפוי, או על אהבה עצמית שצריך לחזק לפני שנכנסים לקשר חדש.

זו מתנה גדולה, משום שעל הלב שלכם יש לכם השפעה. אתם לא יכולים לשלוט ברגשות של אדם אחר, אבל אתם יכולים לבחור איך אתם נכנסים לקשר, מה אתם מביאים איתכם, ואילו בחירות אתם עושים. הקריאה הטובה מחזירה אתכם אל המקום הזה של כוח ובחירה.

## קלפי אהבה מוכרים ומשמעותם

יש קלפים שמזוהים במיוחד עם עולם האהבה. קלף האוהבים מדבר על חיבור עמוק, על בחירה מהלב, ועל התאמה בין שני אנשים, אך גם על הצורך לבחור מתוך ערכים ולא מתוך לחץ. קלף שני גביעים מסמל הדדיות, כבוד ומפגש בין שני לבבות בגובה העיניים. קלף אס הגביעים מבשר על פתיחה רגשית חדשה, על שפע של אהבה ועל הזדמנות להתחיל מחדש עם לב פתוח.

לצידם יש גם קלפים מאתגרים יותר. קלף שלושה חרבות עשוי לדבר על כאב, אכזבה או מילים שפגעו. קלף השטן יכול להצביע על תלות, על קשר שמחזיק אתכם מתוך הרגל או פחד ולא מתוך אהבה. קלף הירח מספר על חוסר בהירות, על ספקות ועל דברים שלא נאמרים. חשוב לא להיבהל מקלף מאתגר. הוא לא גזר דין, אלא הזמנה להסתכל באומץ על מה שצריך תשומת לב, ולפעול כדי לשנות.

## מה לשאול ומה לא לשאול על אהבה

במקום לשאול האם הוא יחזור אליי, שאלו מה חשוב לי להבין על הקשר הזה ועל מה שאני צריכה בתוכו. במקום לשאול האם היא הבחורה הנכונה, שאלו איך נראה קשר בריא ומאוזן עבורי, ומה יעזור לי לבנות אותו. במקום לשאול מתי אפגוש את האהבה, שאלו מה כדאי לי לעשות בתקופה הקרובה כדי להיות פתוחה ומוכנה לקשר משמעותי. שאלות כאלו נותנות לכם הכוונה מעשית ומחזקות אתכם, במקום להשאיר אתכם בהמתנה פסיבית לתשובה מבחוץ.

כדאי גם להיזהר מקריאות חוזרות על אותו אדם, יום אחרי יום. כשהלב סוער, קל לחפש אישור שוב ושוב, אבל זה בדרך כלל רק מגביר את החרדה. ערכו קריאה אחת טובה, רשמו את המסרים, ותנו לעצמכם זמן לעכל ולפעול. האהבה צומחת מתוך רוגע וביטחון, לא מתוך לחץ ומרדף.

## קריאת אהבה מאוזנת, הצעה לפריסה

אם אתם רוצים לבחון קשר קיים, נסו פריסה של ארבעה קלפים. הקלף הראשון מייצג אתכם בתוך הקשר, את התחושות והצרכים שלכם. הקלף השני מייצג את הצד האחר, כפי שהוא נראה דרך האנרגיה הכללית של הקשר. הקלף השלישי מספר על החיבור ביניכם, על מה שמחזק אתכם ועל מה שמאתגר. הקלף הרביעי הוא עצה, צעד אחד מעשי שיכול לשפר את התקשורת והקרבה. פריסה כזו עוזרת לראות את התמונה כולה, בלי להאשים צד אחד, ועם דגש על מה שאפשר לעשות מכאן.

שימו לב במיוחד לאיזון בין הקלפים. האם יש הרבה קלפי גביעים שמדברים על רגש, אבל מעט קלפים שמדברים על יציבות ומעשה. האם יש תחושת תנועה וצמיחה, או תקיעות שחוזרת על עצמה. האיזון הזה מספר סיפור חשוב על אופי הקשר.

## אהבה מתחילה מבפנים

אחד המסרים החוזרים בקריאות אהבה הוא שהקשר עם עצמכם הוא הבסיס לכל קשר אחר. כשאתם מכירים את הערך שלכם, יודעים מה אתם צריכים, ומסוגלים להיות טובים אל עצמכם גם כשאתם לבד, אתם נכנסים לזוגיות ממקום שלם ולא ממקום חסר. הקלפים מזכירים זאת שוב ושוב, בעדינות ובלי שיפוט. הם מזמינים אתכם לרפא, לגדול, ולבחור קשר שמכבד אתכם.

זכרו גם שהטארוט אינו מחליף שיחה כנה עם בן הזוג או בת הזוג, ואינו מחליף טיפול מקצועי כשיש קושי עמוק. הוא כלי להכוונה ולהתבוננות, שיכול לפתוח דלת להבנה חדשה. את הצעדים עצמם, אתם עושים בחיים האמיתיים, וזה חלק מהיופי של הדרך.

## לסיכום

הטארוט ואהבה הולכים יחד כבר מאות שנים, משום שהלב תמיד חיפש הכוונה. הקלפים לא יבטיחו לכם תוצאה קבועה, אבל הם יאירו את הדפוסים, את הצרכים ואת האפשרויות, ויעזרו לכם לבחור מתוך בהירות ולא מתוך פחד. זו בעיניי הקריאה הטובה ביותר, קריאה שמחזירה אתכם אל עצמכם, עם יותר אמון בדרך.

מוזמנים לשתף בפורום חוויות מקריאות אהבה, לשאול על קלף שיצא לכם, וללמוד יחד מהניסיון של כולם. ואם אתם נמצאים בצומת רגשי ותרצו קריאה אישית, רגישה ומעמיקה, אתם מוזמנים לפנות אליי להתייעצות. אשמח להקשיב, וללוות אתכם בפתיחת הלב.', 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/db/RWS_Tarot_06_Lovers.jpg/500px-RWS_Tarot_06_Lovers.jpg', true)
on conflict (slug) do nothing;

-- שיוך המאמרים למנהל הפורום אם עדיין אין מחבר
update public.articles
set author_id = (select id from public.profiles where role = 'admin' order by created_at limit 1)
where author_id is null;

-- ============================================================
-- חלק חמישי: שדרוג רביעי, דשבורד ניהול והגדרות אתר
-- (אותו תוכן כמו supabase/upgrade4.sql)
-- ============================================================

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
  ('promo_delay_seconds', '30'),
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


-- ============================================================
-- חלק שישי: חיזוק אבטחה (אותו תוכן כמו supabase/upgrade5.sql)
-- ============================================================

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

-- חלק שביעי: בקשות פרטיות, ראו supabase/upgrade6.sql
-- בקשות פרטיות לפורום הטארוט. תוספת בטוחה בלבד, בלי מחיקת נתונים.
-- להריץ ב Supabase SQL Editor. האתר עובד גם לפני ההרצה עם חלופת פניות קשר ודואר.

create table if not exists public.privacy_requests (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(id) on delete set null,
  request_type text not null check (request_type in (
    'access','correction','deletion','account_deletion','objection','marketing_opt_out'
  )),
  full_name text,
  email text,
  phone text,
  details text,
  status text not null default 'open' check (status in ('open','in_progress','done','rejected')),
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_privacy_requests_created
  on public.privacy_requests(created_at desc);
create index if not exists idx_privacy_requests_user_created
  on public.privacy_requests(user_id, created_at desc);
create index if not exists idx_privacy_requests_status_created
  on public.privacy_requests(status, created_at desc);

alter table public.privacy_requests enable row level security;
revoke all on public.privacy_requests from public, anon, authenticated;
grant insert on public.privacy_requests to anon, authenticated;
grant select, update, delete on public.privacy_requests to authenticated;
grant usage, select on sequence public.privacy_requests_id_seq to anon, authenticated;

drop policy if exists privacy_requests_insert on public.privacy_requests;
create policy privacy_requests_insert on public.privacy_requests
  for insert to anon, authenticated
  with check (
    (auth.uid() is null and user_id is null)
    or (auth.uid() is not null and user_id = auth.uid())
  );

drop policy if exists privacy_requests_select on public.privacy_requests;
create policy privacy_requests_select on public.privacy_requests
  for select to authenticated
  using (public.is_admin() or user_id = auth.uid());

drop policy if exists privacy_requests_update on public.privacy_requests;
create policy privacy_requests_update on public.privacy_requests
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists privacy_requests_delete on public.privacy_requests;
create policy privacy_requests_delete on public.privacy_requests
  for delete to authenticated
  using (public.is_admin());

create or replace function public.guard_privacy_request()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'open';
    new.admin_notes := null;
    new.created_at := now();
    new.updated_at := now();
    if char_length(coalesce(new.full_name, '')) > 100
       or char_length(coalesce(new.email, '')) > 200
       or char_length(coalesce(new.phone, '')) > 30
       or char_length(coalesce(new.details, '')) > 2000 then
      raise exception 'אחד משדות בקשת הפרטיות ארוך מדי';
    end if;
    if new.email is not null and new.email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'כתובת הדואר האלקטרוני לא תקינה';
    end if;
    if (select count(*) from public.privacy_requests
        where created_at > now() - interval '1 hour') >= 60 then
      raise exception 'מערכת בקשות הפרטיות עמוסה כרגע, אפשר לפנות בדואר האלקטרוני';
    end if;
    if new.email is not null and (select count(*) from public.privacy_requests
        where email = new.email and created_at > now() - interval '1 hour') >= 5 then
      raise exception 'כבר נשלחו בקשות מכתובת זו, נטפל בהן בהקדם';
    end if;
  else
    new.updated_at := now();
    new.created_at := old.created_at;
    new.user_id := old.user_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_privacy_request on public.privacy_requests;
create trigger trg_guard_privacy_request
  before insert or update on public.privacy_requests
  for each row execute function public.guard_privacy_request();
