-- For syncing between the devices of one user.
--
-- updated_at says when a change arrived here. changed_at says when the user made
-- it, on a phone that may have been offline. The last change the user made wins.

alter table public.workplaces add column changed_at timestamptz not null default now();
alter table public.shifts add column changed_at timestamptz not null default now();
alter table public.settings add column changed_at timestamptz not null default now();

-- Replaces the function of the first migration. The triggers stay the same.
create or replace function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Never in the future, or a phone with a wrong clock would always win. In whole
  -- milliseconds, because JavaScript has no smaller ones.
  new.changed_at := pg_catalog.date_trunc('milliseconds', least(new.changed_at, pg_catalog.now()));

  -- Not newer than what is here: keep the row as it is. So an old change that
  -- arrives late does nothing, and neither does the same change a second time.
  if tg_op = 'UPDATE' and new.changed_at <= old.changed_at then
    return null;
  end if;

  -- When the deletion arrived here, so other devices get enough time to hear of it.
  if new.deleted_at is not null then
    new.deleted_at := pg_catalog.now();
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

-- Devices ask for changes in this order.
create index workplaces_changes on public.workplaces (user_id, updated_at, id);
create index shifts_changes on public.shifts (user_id, updated_at, id);

-- The clock of the database, to correct the clock of a device.
create function public.server_time() returns timestamptz
language sql
set search_path = ''
as $$ select pg_catalog.now() $$;

revoke all on function public.server_time() from public, anon, authenticated;
grant execute on function public.server_time() to authenticated;
