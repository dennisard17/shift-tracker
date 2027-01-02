-- Removes the content of what a user deleted, 80 days after the deletion arrived.
-- The Privacy screen promises 90 days, so there are 10 days to fix a job that
-- failed.
--
-- The row itself stays, as an empty marker: only the ids and the times. So a device
-- that was away for a long time still learns what was deleted. Deleting the account
-- removes the markers too.

-- ---------- Empty markers ----------

-- workplace_id becomes empty too. The database does not check a link that is null.
alter table public.workplaces
  alter column name drop not null,
  alter column colour drop not null,
  alter column weekday_rate drop not null;
alter table public.shifts
  alter column workplace_id drop not null,
  alter column date drop not null,
  alter column rostered_start drop not null,
  alter column rostered_end drop not null,
  alter column break_minutes drop not null,
  alter column rate drop not null;

-- Either everything is there, or the row is deleted and nothing is there. So an
-- active row always has its content, and a marker is never half empty.
alter table public.workplaces add constraint workplaces_content check (
  num_nulls(name, colour, weekday_rate) = 0
  or (deleted_at is not null and num_nonnulls(
    name, colour, weekday_rate, saturday_rate, sunday_rate, usual_break, usual_time) = 0)
);
alter table public.shifts add constraint shifts_content check (
  num_nulls(workplace_id, date, rostered_start, rostered_end, break_minutes, rate) = 0
  or (deleted_at is not null and num_nonnulls(
    workplace_id, date, rostered_start, rostered_end, actual_start, actual_end, break_minutes, rate) = 0)
);

-- ---------- The trigger ----------

-- Replaces the function of the second migration. The triggers stay the same. It
-- works for every table, so it looks at all columns except these five.
create or replace function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  notes constant text[] := array['user_id', 'id', 'changed_at', 'updated_at', 'deleted_at'];
  is_empty constant boolean := pg_catalog.jsonb_strip_nulls(pg_catalog.to_jsonb(new) - notes) = '{}';
  was_empty boolean := false;
  sent_at timestamptz;
begin
  if tg_op = 'UPDATE' then
    was_empty := pg_catalog.jsonb_strip_nulls(pg_catalog.to_jsonb(old) - notes) = '{}';
  end if;

  -- Only the daily job may empty a row, and only if it leaves all times as they
  -- are. It runs as the owner of the table, which a user of the app never is.
  if is_empty then
    if tg_op = 'UPDATE'
      and old.deleted_at is not null
      and new.deleted_at = old.deleted_at
      and new.changed_at = old.changed_at
      and current_user = (select pg_catalog.pg_get_userbyid(relowner) from pg_catalog.pg_class where oid = tg_relid)
    then
      return new;
    end if;
    raise exception 'A row needs its content' using errcode = '23514';
  end if;

  -- Never in the future, or a phone with a wrong clock would always win. In whole
  -- milliseconds, because JavaScript has no smaller ones.
  new.changed_at := pg_catalog.date_trunc('milliseconds', least(new.changed_at, pg_catalog.now()));

  if tg_op = 'UPDATE' then
    -- Not newer than what is here: keep the row as it is. So an old change that
    -- arrives late does nothing, and neither does the same change a second time.
    if new.changed_at <= old.changed_at then
      return null;
    end if;
    -- A device that was away deletes what is already empty here. It sends the
    -- content too, but the marker stays empty.
    if was_empty and new.deleted_at is not null then
      sent_at := new.changed_at;
      new := old;
      new.changed_at := sent_at;
    end if;
  end if;

  -- When the deletion arrived here, so other devices get enough time to hear of it.
  -- Deleting again does not start the 80 days again.
  if new.deleted_at is not null then
    new.deleted_at := pg_catalog.now();
    if tg_op = 'UPDATE' then
      new.deleted_at := coalesce(old.deleted_at, new.deleted_at);
    end if;
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

-- ---------- The daily job ----------

-- The app cannot reach this schema: the API only shows public, and users have no
-- rights here.
create schema private;
revoke all on schema private from public, anon, authenticated;

-- Returns how many rows became empty. Running it again does nothing.
create function private.empty_old_deletions() returns integer
language plpgsql
set search_path = ''
as $$
declare
  long_ago constant timestamptz := pg_catalog.now() - interval '80 days';
  shifts_done integer;
  workplaces_done integer;
begin
  update public.shifts
  set workplace_id = null, date = null, rostered_start = null, rostered_end = null,
    actual_start = null, actual_end = null, break_minutes = null, rate = null
  where deleted_at < long_ago and date is not null;
  get diagnostics shifts_done = row_count;

  -- Not while an active shift still needs it. Then the app brings it back.
  update public.workplaces place
  set name = null, colour = null, weekday_rate = null, saturday_rate = null,
    sunday_rate = null, usual_break = null, usual_time = null
  where deleted_at < long_ago and name is not null
    and not exists (
      select from public.shifts shift
      where shift.user_id = place.user_id and shift.workplace_id = place.id and shift.deleted_at is null);
  get diagnostics workplaces_done = row_count;
  return shifts_done + workplaces_done;
end;
$$;
revoke all on function private.empty_old_deletions() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;
-- Every day at 16:17 UTC, which is at night in Sydney.
select cron.schedule('empty-old-deletions', '17 16 * * *', 'select private.empty_old_deletions()');

-- ---------- Did it run? ----------

-- In the SQL Editor: select * from private.deletion_status();
-- oldest_days is the age of the oldest deleted content that is still there. It is
-- at most about 81 if the job works, and never more than 90.
create function private.deletion_status()
returns table (last_run timestamptz, status text, message text, oldest_days integer)
language sql
stable
set search_path = ''
as $$
  select run.start_time, run.status, run.return_message, (
    select extract(day from pg_catalog.now() - min(deleted_at))::integer
    from (
      select deleted_at from public.shifts where date is not null
      union all
      select deleted_at from public.workplaces where name is not null
    ) hidden
  )
  from (select 1) always
  left join lateral (
    select details.start_time, details.status, details.return_message
    from cron.job_run_details details join cron.job using (jobid)
    where job.jobname = 'empty-old-deletions'
    order by details.start_time desc nulls last
    limit 1
  ) run on true
$$;
revoke all on function private.deletion_status() from public, anon, authenticated;
