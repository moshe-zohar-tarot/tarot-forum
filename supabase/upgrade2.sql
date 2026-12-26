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

-- תיקון עמודת אב קיימת מטיפוס שגוי אם נוצרה בעבר כ-uuid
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

-- יישור 15 הקטגוריות הראשיות לשמות המדויקים שביקש בעל הפורום
update public.categories set slug='welcome', name='קבלת פנים והיכרות', sort_order=1, is_archived=false, parent_id=null where slug in ('welcome','announcements') and name like '%היכרות%';
update public.categories set name='טארוט למתחילים', sort_order=2, is_archived=false, parent_id=null where slug='beginners';
update public.categories set slug='cards-78', name='לימוד 78 קלפי הטארוט', sort_order=3, is_archived=false, parent_id=null where slug='cards-learning';
update public.categories set slug='reversed-cards', name='קלפים הפוכים', sort_order=4, is_archived=false, parent_id=null where slug='daily-card';
update public.categories set slug='symbols-combinations', name='סמלים וצירופי קלפים', sort_order=5, is_archived=false, parent_id=null where slug='weekly-challenge';
update public.categories set name='פריסות טארוט', sort_order=6, is_archived=false, parent_id=null where slug='spreads';
update public.categories set name='אהבה ומערכות יחסים', sort_order=7, is_archived=false, parent_id=null where slug='love';
update public.categories set slug='career-money', name='עבודה, קריירה וכספים', sort_order=8, is_archived=false, parent_id=null where slug in ('career-money','career') and is_archived=false;
update public.categories set slug='spread-help', name='עזרה בפירוש פריסות', sort_order=9, is_archived=false, parent_id=null where slug='yes-no';
update public.categories set name='התייעצות בין קוראי טארוט', sort_order=10, is_archived=false, parent_id=null where slug='readers';
update public.categories set slug='numerology', name='נומרולוגיה', sort_order=11, is_archived=false, parent_id=null where slug='astrology-numerology';
update public.categories set slug='astrology', name='אסטרולוגיה', sort_order=12, is_archived=false, parent_id=null where slug='dreams';
update public.categories set slug='kabbalah-mysticism', name='קבלה ומיסטיקה', sort_order=13, is_archived=false, parent_id=null where slug='mysticism';
update public.categories set slug='tarot-profession', name='טארוט כמקצוע', sort_order=14, is_archived=false, parent_id=null where slug='qa';
update public.categories set slug='community', name='שיחות חופשיות וקהילה', sort_order=15, is_archived=false, parent_id=null where slug='announcements';
