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
