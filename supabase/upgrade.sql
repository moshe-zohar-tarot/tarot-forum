-- ============================================================
-- פורום טארוט: שדרוג מסד הנתונים (מיגרציה תוספתית בלבד)
-- הרצה: Supabase Dashboard, SQL Editor, New query, הדבק את כל הקובץ, Run.
-- בטוח להרצה חוזרת (idempotent). לא מוחק נתונים ולא משנה משתמשים קיימים.
-- מניח שהסכמה הבסיסית (schema.sql) כבר רצה בפרויקט.
-- הכול במסלול החינמי של Supabase, בלי כרטיס אשראי.
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- עמודות חדשות לטבלאות קיימות
-- ------------------------------------------------------------

alter table public.profiles
  add column if not exists avatar_url text
  check (avatar_url is null or avatar_url like 'https://%/storage/v1/object/public/forum-images/%');

alter table public.threads
  add column if not exists tags text[] not null default '{}',
  add column if not exists image_url text
    check (image_url is null or image_url like 'https://%/storage/v1/object/public/forum-images/%'),
  add column if not exists last_activity_at timestamptz not null default now();

alter table public.posts
  add column if not exists image_url text
    check (image_url is null or image_url like 'https://%/storage/v1/object/public/forum-images/%'),
  add column if not exists helpful_count int not null default 0;

-- הגבלת מספר התגיות לדיון
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'threads_tags_max') then
    alter table public.threads
      add constraint threads_tags_max check (cardinality(tags) <= 8);
  end if;
end $$;

-- מילוי פעילות אחרונה לדיונים קיימים לפי התגובה האחרונה
select set_config('app.bypass_guard', '1', false);
update public.threads t
set last_activity_at = greatest(
  t.created_at,
  coalesce((select max(p.created_at) from public.posts p where p.thread_id = t.id), t.created_at)
)
where t.last_activity_at < greatest(
  t.created_at,
  coalesce((select max(p.created_at) from public.posts p where p.thread_id = t.id), t.created_at)
);
select set_config('app.bypass_guard', '', false);

create index if not exists idx_threads_last_activity on public.threads(last_activity_at desc);
create index if not exists idx_threads_tags on public.threads using gin (tags);

-- ------------------------------------------------------------
-- טבלאות חדשות
-- ------------------------------------------------------------

-- סימון תשובה מועילה לתגובה
create table if not exists public.post_likes (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_likes
  add column if not exists created_at timestamptz not null default now();

-- מילוי מונה תשובות מועילות מסימונים קיימים, אם יש
select set_config('app.bypass_guard', '1', false);
update public.posts p
set helpful_count = (select count(*) from public.post_likes pl where pl.post_id = p.id)
where p.helpful_count <> (select count(*) from public.post_likes pl where pl.post_id = p.id);
select set_config('app.bypass_guard', '', false);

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
  thread_id       uuid references public.threads(id) on delete cascade,
  post_id         uuid references public.posts(id) on delete cascade,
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
  thread_id   uuid references public.threads(id) on delete cascade,
  post_id     uuid references public.posts(id) on delete cascade,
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
-- פונקציות וטריגרים
-- ------------------------------------------------------------

-- הגנת שדות ניהול ומונים בדיון, כולל פעילות אחרונה
create or replace function public.guard_thread_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(current_setting('app.bypass_guard', true), '') = '1' then
    return new;
  end if;
  if not public.is_admin() then
    new.is_locked        := old.is_locked;
    new.is_pinned        := old.is_pinned;
    new.view_count       := old.view_count;
    new.reply_count      := old.reply_count;
    new.likes_count      := old.likes_count;
    new.last_activity_at := old.last_activity_at;
    new.author_id        := old.author_id;
  end if;
  return new;
end;
$$;

-- מונה תגובות ועדכון פעילות אחרונה
create or replace function public.bump_reply_count()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.bypass_guard', '1', true);
  if tg_op = 'INSERT' then
    update public.threads
    set reply_count = reply_count + 1, last_activity_at = now()
    where id = new.thread_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.threads
    set reply_count = greatest(reply_count - 1, 0)
    where id = old.thread_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_posts_count on public.posts;
create trigger trg_posts_count after insert or delete on public.posts
  for each row execute function public.bump_reply_count();

-- הגנת שדות בתגובה: מונה מועיל וזהות המחבר לא ניתנים לשינוי בידי משתמש רגיל
create or replace function public.guard_post_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(current_setting('app.bypass_guard', true), '') = '1' then
    return new;
  end if;
  if not public.is_admin() then
    new.helpful_count := old.helpful_count;
    new.author_id     := old.author_id;
    new.thread_id     := old.thread_id;
    new.parent_id     := old.parent_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_post on public.posts;
create trigger trg_guard_post before update on public.posts
  for each row execute function public.guard_post_fields();

-- מונה תשובות מועילות
create or replace function public.bump_helpful_count()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.bypass_guard', '1', true);
  if tg_op = 'INSERT' then
    update public.posts set helpful_count = helpful_count + 1 where id = new.post_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.posts set helpful_count = greatest(helpful_count - 1, 0) where id = old.post_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_post_likes_count on public.post_likes;
create trigger trg_post_likes_count after insert or delete on public.post_likes
  for each row execute function public.bump_helpful_count();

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
  if new.parent_id is not null then
    select author_id into v_parent_author from public.posts where id = new.parent_id;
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
  if public.is_blocked_user() then raise exception 'החשבון חסום משליחת הודעות'; end if;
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
-- Row Level Security לטבלאות החדשות
-- ------------------------------------------------------------

alter table public.post_likes    enable row level security;
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;
alter table public.notifications enable row level security;
alter table public.reports       enable row level security;

-- תשובה מועילה: קריאה ציבורית, סימון והסרה עצמיים
drop policy if exists post_likes_select on public.post_likes;
create policy post_likes_select on public.post_likes
  for select using (true);

drop policy if exists post_likes_insert_own on public.post_likes;
create policy post_likes_insert_own on public.post_likes
  for insert with check (auth.uid() = user_id and not public.is_blocked_user());

drop policy if exists post_likes_delete_own on public.post_likes;
create policy post_likes_delete_own on public.post_likes
  for delete using (auth.uid() = user_id);

-- שיחות: רק המשתתפים רואים
drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations
  for select using (auth.uid() in (user_a, user_b));

drop policy if exists conversations_insert on public.conversations;
create policy conversations_insert on public.conversations
  for insert with check (
    auth.uid() in (user_a, user_b) and not public.is_blocked_user()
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
    and not public.is_blocked_user()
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
  for insert with check (auth.uid() = reporter_id and not public.is_blocked_user());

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
-- שמות קטגוריות חדשים, בלי למחוק דיונים
-- ------------------------------------------------------------

-- מעבר מ-slug ישן לחדש אם נדרש, רק כשאין כבר קטגוריה ב-slug החדש
update public.categories set slug = 'cards'
  where slug = 'cards-meaning'
    and not exists (select 1 from public.categories where slug = 'cards');
update public.categories set slug = 'career'
  where slug = 'career-money'
    and not exists (select 1 from public.categories where slug = 'career');
update public.categories set slug = 'spiritual'
  where slug = 'spiritual-growth'
    and not exists (select 1 from public.categories where slug = 'spiritual');

update public.categories set name = 'טארוט למתחילים',
  description = 'צעדים ראשונים בעולם הטארוט, שאלות בסיס ותרגול מודרך', sort_order = 1
  where slug = 'beginners';
update public.categories set name = 'לימוד קלפי הטארוט',
  description = 'משמעות הקלפים, סמליות, יסודות ופירושים מעמיקים', sort_order = 2
  where slug = 'cards';
update public.categories set name = 'פריסות ופירושים',
  description = 'פריסות, שיטות קריאה ופירוש משותף של תוצאות', sort_order = 3
  where slug = 'spreads';
update public.categories set name = 'אהבה ויחסים',
  description = 'שאלות ודיונים על אהבה, זוגיות ומערכות יחסים', sort_order = 4
  where slug = 'love';
update public.categories set name = 'עבודה וקריירה',
  description = 'עבודה, פרנסה, עסקים והחלטות כלכליות', sort_order = 5
  where slug = 'career';
update public.categories set name = 'שאלות ותשובות',
  description = 'שאלות קצרות וקריאות ממוקדות, כולל שאלות של כן ולא', sort_order = 6
  where slug = 'yes-no';
update public.categories set name = 'התייעצות בין קוראי טארוט',
  description = 'התייעצות מקצועית בין קוראי טארוט על קריאות ומקרים', sort_order = 7
  where slug = 'general';
update public.categories set name = 'מיסטיקה ורוחניות',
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
    and not public.is_blocked_user()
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
-- ה-RLS שלמעלה קובע בפועל מי רואה ומי כותב מה.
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
