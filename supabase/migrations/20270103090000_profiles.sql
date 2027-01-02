-- What the app calls a user. One row per user, and only that user can see it.

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- The app allows 40 characters as people see them. One of those can be many
  -- characters here: a family emoji is 7. The app also keeps to this limit.
  name text not null check (char_length(name) between 1 and 2000),
  changed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- The same times as the other tables: the last change the user made wins.
create trigger set_updated_at before insert or update on public.profiles
  for each row execute function public.set_updated_at();

-- The same access rules as the other tables. No right to delete.
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update on public.profiles to authenticated;

create policy "Read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Add own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Change own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
