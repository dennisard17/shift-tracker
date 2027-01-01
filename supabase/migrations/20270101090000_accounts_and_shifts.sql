-- Accounts are optional. These tables keep the data of users who have one: data
-- version 5 of the app, see hours.js and limit.js.
--
-- The limits on values are loose on purpose. The app has stricter checks, and a
-- shift that an older version of the app saved must never be refused.

-- ---------- Tables ----------

-- The app makes the ids, so two users can have the same one. That is why
-- user_id is part of every primary key.

create table public.workplaces (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  name text not null check (char_length(name) between 1 and 200),
  colour text not null check (char_length(colour) between 1 and 30),
  -- numeric keeps every decimal, so pay does not change
  weekday_rate numeric not null check (weekday_rate between 0 and 100000),
  saturday_rate numeric check (saturday_rate between 0 and 100000), -- null follows the weekday rate
  sunday_rate numeric check (sunday_rate between 0 and 100000),
  usual_break integer check (usual_break between 0 and 1440), -- minutes
  usual_time text check (usual_time in ('day', 'evening')),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id)
);

create table public.shifts (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  workplace_id text not null,
  date date not null check (date between '2000-01-01' and '2099-12-31'), -- the day it starts
  -- Times are text, as in the app. They have no time zone.
  rostered_start text not null check (rostered_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  rostered_end text not null check (rostered_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- Only older shifts have these. The app keeps them but does not count them.
  actual_start text check (actual_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  actual_end text check (actual_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  break_minutes integer not null check (break_minutes between 0 and 1440),
  rate numeric not null check (rate between 0 and 100000),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (user_id, id),
  -- With user_id in it, a shift can only point to a workplace of the same user.
  foreign key (user_id, workplace_id) references public.workplaces (user_id, id)
);

-- One row per user: the work hour limit.
create table public.settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  limit_is_on boolean, -- null: never set up, which is not the same as off
  limit_hours numeric check (limit_hours between 0 and 336), -- per 2 weeks
  -- [{ "from": "2027-01-01", "to": "2027-06-30" }]
  limit_ranges jsonb not null default '[]'
    check (jsonb_typeof(limit_ranges) = 'array' and char_length(limit_ranges::text) <= 10000),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ---------- updated_at ----------

-- The clock of a phone can be wrong, so the database sets this and ignores what
-- the app sends.
create function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

create trigger set_updated_at before insert or update on public.workplaces
  for each row execute function public.set_updated_at();
create trigger set_updated_at before insert or update on public.shifts
  for each row execute function public.set_updated_at();
create trigger set_updated_at before insert or update on public.settings
  for each row execute function public.set_updated_at();

-- ---------- Access rules ----------

-- Two locks. Rights: what a role may do with a table. Policies: with which rows.
-- There is no right to delete: the app sets deleted_at, so other devices learn
-- about it.

alter table public.workplaces enable row level security;
alter table public.shifts enable row level security;
alter table public.settings enable row level security;

revoke all on public.workplaces, public.shifts, public.settings from public, anon, authenticated;
grant select, insert, update on public.workplaces, public.shifts, public.settings to authenticated;

create policy "Read own workplaces" on public.workplaces
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Add own workplaces" on public.workplaces
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Change own workplaces" on public.workplaces
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Read own shifts" on public.shifts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Add own shifts" on public.shifts
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Change own shifts" on public.shifts
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Read own settings" on public.settings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Add own settings" on public.settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Change own settings" on public.settings
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
