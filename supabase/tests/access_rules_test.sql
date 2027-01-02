-- Can users only reach their own data? All users, workplaces and shifts here are
-- made up. Everything is undone at the end.
--
-- Error codes: 42501 is "not allowed", 23503 is "points to a row that does not
-- exist", 23514 is "value outside the limits".

begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

-- ---------- Two users ----------

-- Both have a workplace w1 and a shift s1, because the ids can be the same.
-- Everything was changed in 2026, so a change in these tests is newer.
-- Only B has workplace w2.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@example.com'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'c@example.com');
insert into public.workplaces (user_id, id, name, colour, weekday_rate, changed_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'w1', 'Example Cafe', 'aqua', 30, '2026-01-01'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'w1', 'Example Hotel', 'coral', 40, '2026-01-01'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'w2', 'Example Bar', 'lime', 41, '2026-01-01');
insert into public.shifts (user_id, id, workplace_id, date, rostered_start, rostered_end, break_minutes, rate, changed_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 's1', 'w1', '2027-01-22', '08:00', '14:00', 30, 30, '2026-01-01'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 's1', 'w1', '2027-01-23', '22:00', '06:00', 30, 40, '2026-01-01');
insert into public.settings (user_id, limit_is_on, limit_hours, changed_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true, 48, '2026-01-01'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true, 60, '2026-01-01');
insert into public.profiles (user_id, name, changed_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Ana', '2026-01-01'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Ben', '2026-01-01');

-- A picture of all rows of B, to compare with at the end.
create function pg_temp.rows_of_b() returns setof text language sql as $$
  select 'workplace ' || to_jsonb(t)::text from public.workplaces t where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  union all
  select 'shift ' || to_jsonb(t)::text from public.shifts t where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  union all
  select 'settings ' || to_jsonb(t)::text from public.settings t where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  union all
  select 'profile ' || to_jsonb(t)::text from public.profiles t where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  order by 1
$$;
create temp table b_before as select pg_temp.rows_of_b() as line;
select is((select count(*)::int from b_before), 5, 'B starts with 5 rows');

-- ---------- Every table in the public schema ----------

create function pg_temp.tables_without_rules() returns setof text language sql as $$
  select relname::text from pg_class
  where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity
$$;
create function pg_temp.rights(role text, actions text[]) returns setof text language sql as $$
  select role || ' can ' || action || ' ' || relname
  from pg_class, unnest(actions) action
  where relnamespace = 'public'::regnamespace and relkind in ('r', 'p', 'v', 'm', 'f')
    and has_table_privilege(role, oid, action)
$$;

select is_empty('select pg_temp.tables_without_rules()', 'Every table in public has Row Level Security');
select is_empty(
  $$select pg_temp.rights('anon', '{select,insert,update,delete,truncate,references,trigger}')$$,
  'Someone who is not signed in has no rights on any table');
select is_empty(
  $$select pg_temp.rights('authenticated', '{delete,truncate,references,trigger}')$$,
  'A signed-in user has no right to delete or empty any table');

create table public.forgotten (id int);
select results_eq('select pg_temp.tables_without_rules()', array['forgotten'], 'A new table without rules is found');
drop table public.forgotten;

-- Deleting an account must reach every table. So each one needs a user id that is
-- never empty and goes away together with the account.
create function pg_temp.tables_not_deleted() returns setof text language sql as $$
  select relname::text from pg_class
  where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
    and relname <> 'deleted_accounts'
    and not exists (
      select from pg_constraint join pg_attribute on attrelid = conrelid and attnum = conkey[1]
      where conrelid = pg_class.oid and contype = 'f' and confrelid = 'auth.users'::regclass
        and confdeltype = 'c' and cardinality(conkey) = 1 and attnotnull)
$$;
-- The tables with a row that has this text anywhere, whatever the column is called.
create function pg_temp.tables_with(part text) returns setof text language plpgsql as $$
declare
  one text;
  is_there boolean;
begin
  for one in select relname from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') order by relname::text
  loop
    execute format('select exists (select from public.%I t where strpos(to_jsonb(t)::text, $1) > 0)', one) into is_there using part;
    if is_there then return next one; end if;
  end loop;
end
$$;
select is_empty('select pg_temp.tables_not_deleted()', 'Deleting an account reaches every table');
create table public.forgotten (user_id uuid not null);
select results_eq('select pg_temp.tables_not_deleted()', array['forgotten'], 'A new table without a link to the account is found');
drop table public.forgotten;
create table public.forgotten (user_id uuid not null references auth.users (id));
select results_eq('select pg_temp.tables_not_deleted()', array['forgotten'], 'A new table with a link that does not delete is found');
drop table public.forgotten;
create table public.forgotten (user_id uuid references auth.users (id) on delete cascade);
select results_eq('select pg_temp.tables_not_deleted()', array['forgotten'], 'A new table where the user can be empty is found');
drop table public.forgotten;

-- ---------- A and A's own rows ----------

set local role authenticated;
set local request.jwt.claims to '{"sub": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "role": "authenticated"}';

select results_eq('select name from public.workplaces', array['Example Cafe'], 'A reads only the workplace of A');
select results_eq('select date::text from public.shifts', array['2027-01-22'], 'A reads only the shift of A');
select results_eq('select limit_hours::int from public.settings', array[48], 'A reads only the settings of A');
select results_eq('select name from public.profiles', array['Ana'], 'A reads only the name of A');

select lives_ok(
  $$insert into public.workplaces
      (user_id, id, name, colour, weekday_rate, saturday_rate, sunday_rate, usual_break, usual_time, changed_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'w3', 'Example Kitchen', 'pink', 28.1234567, 33, 42, 30, 'evening', '2026-01-01')$$,
  'A adds a workplace');
select lives_ok(
  $$insert into public.shifts
      (user_id, id, workplace_id, date, rostered_start, rostered_end, actual_start, actual_end, break_minutes, rate)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 's2', 'w3', '2026-01-31', '18:00', '00:30', '18:05', '00:45', 15, 28.1234567)$$,
  'A adds an older shift with actual times');
select results_eq(
  $$select actual_start, actual_end, rate from public.shifts where id = 's2'$$,
  $$values ('18:05', '00:45', 28.1234567)$$,
  'Actual times and all decimals are kept');
select results_eq(
  $$update public.workplaces set name = 'Example Cafe 2', changed_at = '2026-01-02' where id = 'w1' returning name$$,
  array['Example Cafe 2'], 'A changes a workplace');
select results_eq(
  $$update public.shifts set deleted_at = now(), changed_at = '2026-01-02' where id = 's1' returning deleted_at is not null$$,
  array[true], 'A marks a shift as deleted');
select results_eq(
  $$update public.settings set limit_is_on = null, limit_hours = null, changed_at = '2026-01-02' returning limit_is_on$$,
  array[null::boolean], 'A clears the limit');

-- ---------- A and B's rows ----------

select is_empty(
  $$select id from public.workplaces where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select id from public.shifts where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select user_id::text from public.settings where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    union all select name from public.profiles where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'$$,
  'A cannot read any row of B');

select throws_ok(
  $$insert into public.workplaces (user_id, id, name, colour, weekday_rate)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'x', 'Example', 'aqua', 1)$$,
  '42501', null, 'A cannot add a workplace to B');
select throws_ok(
  $$insert into public.shifts (user_id, id, workplace_id, date, rostered_start, rostered_end, break_minutes, rate)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'x', 'w1', '2027-01-22', '08:00', '14:00', 0, 1)$$,
  '42501', null, 'A cannot add a shift to B');
select throws_ok(
  $$insert into public.settings (user_id) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc')$$,
  '42501', null, 'A cannot add settings to a user who has none');
select throws_ok(
  $$insert into public.profiles (user_id, name) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'Taken')$$,
  '42501', null, 'A cannot add a name to a user who has none');
select throws_ok(
  $$insert into public.profiles (user_id, name) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Taken')
    on conflict (user_id) do update set name = 'Taken', changed_at = now()$$,
  '42501', null, 'A cannot overwrite the name of B by adding it again');

select is_empty(
  $$update public.workplaces set name = 'Taken', changed_at = now() where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' returning id$$,
  'A cannot change a workplace of B');
select is_empty(
  $$update public.shifts set rate = 0, changed_at = now() where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' returning id$$,
  'A cannot change a shift of B');
select is_empty(
  $$update public.settings set limit_hours = 1, changed_at = now() where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' returning user_id$$,
  'A cannot change the settings of B');
select is_empty(
  $$update public.profiles set name = 'Taken', changed_at = now() where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' returning name$$,
  'A cannot change the name of B');

-- Without a filter too: the update itself may only see the rows of A.
select lives_ok($$update public.workplaces set colour = 'lilac', changed_at = '2026-01-03'$$, 'A changes all workplaces A can see');
select lives_ok($$update public.shifts set break_minutes = 5, changed_at = '2026-01-03'$$, 'A changes all shifts A can see');

select is_empty(
  $$update public.workplaces set changed_at = now(), user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' returning id$$,
  'A cannot take over a workplace of B');
select is_empty(
  $$update public.shifts set changed_at = now(), user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', id = 'taken'
    where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' returning id$$,
  'A cannot take over a shift of B');
select throws_ok(
  $$insert into public.workplaces (user_id, id, name, colour, weekday_rate)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'w1', 'Taken', 'aqua', 1)
    on conflict (user_id, id) do update set name = 'Taken', changed_at = now()$$,
  '42501', null, 'A cannot overwrite a workplace of B by adding it again');

select throws_ok(
  $$update public.workplaces set changed_at = now(), user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id = 'moved' where id = 'w3'$$,
  '42501', null, 'A cannot move a workplace to B');
select throws_ok(
  $$update public.shifts set changed_at = now(), user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', id = 'moved', workplace_id = 'w1' where id = 's1'$$,
  '42501', null, 'A cannot move a shift to B');
select throws_ok(
  $$update public.settings set changed_at = now(), user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'$$,
  '42501', null, 'A cannot move settings to another user');
select throws_ok(
  $$update public.profiles set changed_at = now(), user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'$$,
  '42501', null, 'A cannot move a name to another user');

select throws_ok(
  $$insert into public.shifts (user_id, id, workplace_id, date, rostered_start, rostered_end, break_minutes, rate)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 's3', 'w2', '2027-01-22', '08:00', '14:00', 0, 30)$$,
  '23503', null, 'A new shift of A cannot point to a workplace of B');
select throws_ok(
  $$update public.shifts set workplace_id = 'w2', changed_at = now() where id = 's1'$$,
  '23503', null, 'A saved shift of A cannot point to a workplace of B');

-- ---------- Deleting ----------

select throws_ok('delete from public.workplaces', '42501', null, 'A cannot really delete a workplace');
select throws_ok('delete from public.shifts', '42501', null, 'A cannot really delete a shift');
select throws_ok('delete from public.settings', '42501', null, 'A cannot really delete settings');
select throws_ok('delete from public.profiles', '42501', null, 'A cannot really delete a name');
select throws_ok('truncate public.shifts', '42501', null, 'A cannot empty a table');

-- ---------- updated_at ----------

select results_eq(
  $$insert into public.workplaces (user_id, id, name, colour, weekday_rate, updated_at, changed_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'w4', 'Example', 'aqua', 30, '2001-01-01', '2026-01-01') returning updated_at = now()$$,
  array[true], 'Workplaces: the app cannot set updated_at when adding');
select results_eq(
  $$update public.workplaces set updated_at = '2001-01-01', changed_at = '2026-01-02' where id = 'w4' returning updated_at = now()$$,
  array[true], 'Workplaces: the app cannot set updated_at when changing');
select results_eq(
  $$insert into public.shifts
      (user_id, id, workplace_id, date, rostered_start, rostered_end, break_minutes, rate, updated_at, changed_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 's4', 'w1', '2027-01-25', '08:00', '14:00', 0, 30, '2001-01-01', '2026-01-01')
    returning updated_at = now()$$,
  array[true], 'Shifts: the app cannot set updated_at when adding');
select results_eq(
  $$update public.shifts set updated_at = '2001-01-01', changed_at = '2026-01-02' where id = 's4' returning updated_at = now()$$,
  array[true], 'Shifts: the app cannot set updated_at when changing');
select results_eq(
  $$update public.settings set updated_at = '2001-01-01', changed_at = '2026-01-03' returning updated_at = now()$$,
  array[true], 'Settings: the app cannot set updated_at when changing');

-- C has no settings yet.
set local request.jwt.claims to '{"sub": "cccccccc-cccc-4ccc-8ccc-cccccccccccc", "role": "authenticated"}';
select results_eq(
  $$insert into public.settings (user_id, updated_at)
    values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '2001-01-01') returning updated_at = now()$$,
  array[true], 'Settings: the app cannot set updated_at when adding');

-- An old time really changes: the same test without the trigger's help before it.
reset role;
alter table public.shifts disable trigger set_updated_at;
update public.shifts set updated_at = '2001-01-01' where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and id = 's4';
alter table public.shifts enable trigger set_updated_at;
set local role authenticated;
set local request.jwt.claims to '{"sub": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "role": "authenticated"}';
select results_eq(
  $$update public.shifts set rate = 31, changed_at = '2026-01-03' where id = 's4' returning updated_at = now()$$,
  array[true], 'A change gives the row a new updated_at');

-- ---------- changed_at: the last change the user made wins ----------

select is_empty(
  $$update public.shifts set rate = 99, changed_at = '2026-01-02' where id = 's4' returning id$$,
  'An older change is ignored');
select is_empty(
  $$update public.shifts set rate = 99, changed_at = '2026-01-03' where id = 's4' returning id$$,
  'The same time again is ignored');
select is_empty(
  $$update public.shifts set rate = 99 where id = 's4' returning id$$,
  'A change without a time is ignored');
-- As the app sends it: add, or change if the row is there.
create function pg_temp.send(new_rate numeric, at timestamptz, is_deleted boolean default false) returns void language sql as $$
  insert into public.shifts
    (user_id, id, workplace_id, date, rostered_start, rostered_end, break_minutes, rate, changed_at, deleted_at)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 's5', 'w1', '2027-01-26', '08:00', '14:00', 0, new_rate, at,
    case when is_deleted then at end)
  on conflict (user_id, id) do update set
    rate = excluded.rate, changed_at = excluded.changed_at, deleted_at = excluded.deleted_at
$$;
create function pg_temp.s5() returns text language sql as $$
  select rate || ' ' || (deleted_at is not null) || ' ' || to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD')
  from public.shifts where id = 's5'
$$;
select pg_temp.send(30, '2026-02-01');
select pg_temp.send(31, '2026-02-03');
select is(pg_temp.s5(), '31 false 2026-02-03', 'Sending a newer change');
select pg_temp.send(32, '2026-02-02');
select pg_temp.send(33, '2026-02-03');
select is(pg_temp.s5(), '31 false 2026-02-03', 'Sending an older change, or the same time again, does nothing');
select pg_temp.send(31, '2026-02-02', true);
select is(pg_temp.s5(), '31 false 2026-02-03', 'Deleted first, edited later: it stays');
select pg_temp.send(31, '2026-02-04', true);
select is(pg_temp.s5(), '31 true 2026-02-04', 'Edited first, deleted later: it is deleted');
select results_eq(
  $$select deleted_at = now() from public.shifts where id = 's5'$$,
  array[true], 'deleted_at is the time of the database');
select pg_temp.send(34, '2026-02-05');
select is(pg_temp.s5(), '34 false 2026-02-05', 'Edited after it was deleted: it is back');
select pg_temp.send(35, now() + interval '1 day');
select results_eq(
  $$select rate::int, changed_at = date_trunc('milliseconds', now()) from public.shifts where id = 's5'$$,
  $$values (35, true)$$, 'Changing: a time in the future becomes the time of the database');
select results_eq(
  $$insert into public.workplaces (user_id, id, name, colour, weekday_rate, changed_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'w5', 'Example', 'aqua', 30, 'infinity')
    returning changed_at = date_trunc('milliseconds', now())$$,
  array[true], 'Adding: a time in the future becomes the time of the database');
select results_eq('select public.server_time() = now()', array[true], 'A signed-in user can read the clock');

-- The same rules for the name
select results_eq(
  $$update public.profiles set name = 'Ana B', changed_at = '2026-02-02', updated_at = '2001-01-01' returning name, updated_at = now()$$,
  $$values ('Ana B', true)$$, 'A changes the name of A');
select is_empty(
  $$update public.profiles set name = 'Older', changed_at = '2026-02-01' returning name$$, 'An older name is ignored');
select results_eq(
  $$insert into public.profiles (user_id, name, changed_at) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Ana C', 'infinity')
    on conflict (user_id) do update set name = excluded.name, changed_at = excluded.changed_at
    returning name, changed_at = date_trunc('milliseconds', now())$$,
  $$values ('Ana C', true)$$, 'A name with a time in the future gets the time of the database');

-- ---------- Limits on values ----------

select throws_ok($$update public.shifts set changed_at = now(), rostered_start = '24:00' where id = 's4'$$, '23514', null, '24:00 is not a time');
select throws_ok($$update public.shifts set changed_at = now(), rostered_end = '8:00' where id = 's4'$$, '23514', null, '8:00 is not HH:MM');
select throws_ok($$update public.shifts set changed_at = now(), break_minutes = -1 where id = 's4'$$, '23514', null, 'A break is not negative');
select throws_ok($$update public.shifts set changed_at = now(), rate = -1 where id = 's4'$$, '23514', null, 'A rate is not negative');
select throws_ok($$update public.shifts set changed_at = now(), rate = 'NaN' where id = 's4'$$, '23514', null, 'A rate is a number');
select throws_ok($$update public.settings set changed_at = now(), limit_hours = -1$$, '23514', null, 'The limit is not negative');
select throws_ok($$update public.settings set changed_at = now(), limit_ranges = '{}'$$, '23514', null, 'The limit dates are a list');
select throws_ok($$update public.workplaces set changed_at = now(), name = repeat('x', 201)$$, '23514', null, 'A name has a maximum length');
-- A new time each time, because now() stays the same in a transaction.
reset role;
alter table public.profiles disable trigger set_updated_at;
update public.profiles set changed_at = '2026-01-01' where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
alter table public.profiles enable trigger set_updated_at;
set local role authenticated;
select throws_ok($$update public.profiles set changed_at = '2026-01-02', name = ''$$, '23514', null, 'A user name is not empty');
select throws_ok($$update public.profiles set changed_at = '2026-01-02', name = repeat('x', 2001)$$, '23514', null, 'A user name has a maximum length');
-- A family: 4 people and 3 invisible joiners
select lives_ok(
  $$update public.profiles set changed_at = '2026-01-02',
    name = repeat(U&'\+01F468\200D\+01F469\200D\+01F467\200D\+01F466', 40)$$,
  'A user name of 40 family emoji is fine');
select results_eq('select char_length(name) from public.profiles', array[280], 'The 40 family emoji are all there');

-- ---------- Emptying old deletions ----------

-- As if these were deleted long ago. Only without the trigger can a test do that.
reset role;
alter table public.workplaces disable trigger set_updated_at;
alter table public.shifts disable trigger set_updated_at;
insert into public.workplaces (user_id, id, name, colour, weekday_rate, saturday_rate, usual_break, usual_time, changed_at, updated_at, deleted_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old', 'Example Old', 'aqua', 30, 36, 30, 'day', '2026-02-01', now() - interval '81 days', now() - interval '81 days'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'used', 'Example Used', 'aqua', 30, 36, 30, 'day', '2026-02-01', now() - interval '81 days', now() - interval '81 days'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'recent', 'Example Recent', 'aqua', 30, 36, 30, 'day', '2026-02-01', now() - interval '79 days', now() - interval '79 days'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'old', 'Example Old', 'aqua', 30, null, null, null, '2026-02-01', now() - interval '200 days', now() - interval '200 days');
insert into public.shifts (user_id, id, workplace_id, date, rostered_start, rostered_end, actual_start, break_minutes, rate, changed_at, updated_at, deleted_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old', 'old', '2026-09-01', '09:00', '15:00', '09:05', 30, 30, '2026-02-01', now() - interval '81 days', now() - interval '81 days'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'recent', 'old', '2026-09-02', '09:00', '15:00', null, 30, 30, '2026-02-01', now() - interval '79 days', now() - interval '79 days'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'active', 'used', '2026-09-03', '09:00', '15:00', null, 30, 30, '2026-02-01', now() - interval '300 days', null),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'old', 'old', '2026-09-01', '09:00', '15:00', null, 30, 30, '2026-02-01', now() - interval '200 days', now() - interval '200 days');

-- Also the database itself refuses these, without the trigger.
select throws_ok($$update public.shifts set date = null where id = 'active'$$, '23514', null, 'An active shift needs its date');
select throws_ok($$update public.shifts set workplace_id = null, date = null, rostered_start = null, rostered_end = null, actual_start = null, actual_end = null, break_minutes = null, rate = null where id = 'active'$$, '23514', null, 'An active shift is never empty');
select throws_ok($$update public.workplaces set name = null where id = 'w1'$$, '23514', null, 'An active workplace needs its name');
select throws_ok($$update public.shifts set date = null where id = 'recent'$$, '23514', null, 'A marker is never half empty');
alter table public.workplaces enable trigger set_updated_at;
alter table public.shifts enable trigger set_updated_at;

create temp table others_before as
  select to_jsonb(t) as line from public.shifts t where (user_id, id) not in (('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old'), ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'old'))
  union all
  select to_jsonb(t) from public.workplaces t where (user_id, id) not in (('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old'), ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'old'));

set local role authenticated;
set local request.jwt.claims to '{"sub": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "role": "authenticated"}';
select is(has_schema_privilege('private', 'usage') or has_schema_privilege('cron', 'usage'), false, 'A cannot reach the job or the schedule');
select throws_ok('select private.empty_old_deletions()', '42501', null, 'A cannot run the job');
select throws_ok('select * from private.deletion_status()', '42501', null, 'A cannot see how the job went');
select throws_ok(
  $$update public.shifts set workplace_id = null, date = null, rostered_start = null, rostered_end = null, actual_start = null, actual_end = null, break_minutes = null, rate = null where id = 'old'$$,
  '23514', null, 'A cannot empty a row the way the job does');
select throws_ok(
  $$update public.shifts set changed_at = now(), workplace_id = null, date = null, rostered_start = null, rostered_end = null, actual_start = null, actual_end = null, break_minutes = null, rate = null where id = 'old'$$,
  '23514', null, 'A cannot empty a row with a newer change either');
select throws_ok(
  $$insert into public.shifts (user_id, id, changed_at, deleted_at) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'empty', now(), now())$$,
  '23514', null, 'A cannot add an empty row');
set local role anon;
select throws_ok('select private.empty_old_deletions()', '42501', null, 'Not signed in: no running the job');

reset role;
select is((select oldest_days from private.deletion_status()), 200, 'The status shows deleted content that is too old');
select is(private.empty_old_deletions(), 4, 'The job empties what A and C deleted more than 80 days ago');
select results_eq(
  $$select jsonb_strip_nulls(to_jsonb(t)) from public.shifts t where id = 'old' and user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  $$select jsonb_build_object('user_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'id', 'old', 'changed_at', '2026-02-01'::timestamptz,
    'updated_at', now() - interval '81 days', 'deleted_at', now() - interval '81 days')$$,
  'Of the shift only the ids and the times are left, and the times are the same');
select results_eq(
  $$select jsonb_strip_nulls(to_jsonb(t)) from public.workplaces t where id = 'old' and user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  $$select jsonb_build_object('user_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'id', 'old', 'changed_at', '2026-02-01'::timestamptz,
    'updated_at', now() - interval '81 days', 'deleted_at', now() - interval '81 days')$$,
  'Of the workplace only the ids and the times are left, and the times are the same');
select is_empty(
  $$select line from others_before except (select to_jsonb(t) from public.shifts t union all select to_jsonb(t) from public.workplaces t)$$,
  'Everything else is the same: active, deleted 79 days ago, and a workplace with an active shift');
select is(private.empty_old_deletions(), 0, 'Running the job again does nothing');
select is((select oldest_days from private.deletion_status()), 81, 'What is left is the workplace that is still needed');
select results_eq(
  $$select schedule, command from cron.job where jobname = 'empty-old-deletions' and active$$,
  $$values ('17 16 * * *', 'select private.empty_old_deletions()')$$, 'The job runs every day');

-- A device that was away
set local role authenticated;
set local request.jwt.claims to '{"sub": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "role": "authenticated"}';
select lives_ok(
  $$insert into public.shifts (user_id, id, workplace_id, date, rostered_start, rostered_end, actual_start, break_minutes, rate, changed_at, deleted_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old', 'w1', '2026-09-01', '09:00', '15:00', '09:05', 30, 30, '2026-01-15', null)
    on conflict (user_id, id) do update set workplace_id = excluded.workplace_id, date = excluded.date,
      rostered_start = excluded.rostered_start, rostered_end = excluded.rostered_end, actual_start = excluded.actual_start,
      break_minutes = excluded.break_minutes, rate = excluded.rate, changed_at = excluded.changed_at, deleted_at = excluded.deleted_at$$,
  'An edit from before the deletion arrives late');
select is((select deleted_at is not null and date is null from public.shifts where id = 'old'), true, 'It does not bring the shift back');
select lives_ok(
  $$insert into public.shifts (user_id, id, workplace_id, date, rostered_start, rostered_end, actual_start, break_minutes, rate, changed_at, deleted_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old', 'w1', '2026-09-01', '09:00', '15:00', '09:05', 30, 30, '2026-03-01', now())
    on conflict (user_id, id) do update set workplace_id = excluded.workplace_id, date = excluded.date,
      rostered_start = excluded.rostered_start, rostered_end = excluded.rostered_end, actual_start = excluded.actual_start,
      break_minutes = excluded.break_minutes, rate = excluded.rate, changed_at = excluded.changed_at, deleted_at = excluded.deleted_at$$,
  'A deletion with the content arrives late');
select results_eq(
  $$select jsonb_strip_nulls(to_jsonb(t)) from public.shifts t where id = 'old'$$,
  $$select jsonb_build_object('user_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'id', 'old', 'changed_at', '2026-03-01'::timestamptz,
    'updated_at', now(), 'deleted_at', now() - interval '81 days')$$,
  'The marker stays empty and keeps the time of the first deletion');
select lives_ok(
  $$insert into public.shifts (user_id, id, workplace_id, date, rostered_start, rostered_end, actual_start, break_minutes, rate, changed_at, deleted_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'recent', 'old', '2026-09-01', '09:00', '15:00', '09:05', 30, 30, '2026-03-01', now())
    on conflict (user_id, id) do update set workplace_id = excluded.workplace_id, date = excluded.date,
      rostered_start = excluded.rostered_start, rostered_end = excluded.rostered_end, actual_start = excluded.actual_start,
      break_minutes = excluded.break_minutes, rate = excluded.rate, changed_at = excluded.changed_at, deleted_at = excluded.deleted_at$$,
  'A shift is deleted on a second device');
select is((select deleted_at from public.shifts where id = 'recent'), now() - interval '79 days', 'That does not start the 80 days again');
select lives_ok(
  $$insert into public.shifts (user_id, id, workplace_id, date, rostered_start, rostered_end, actual_start, break_minutes, rate, changed_at, deleted_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old', 'w1', '2026-09-01', '09:00', '15:00', '09:05', 30, 31, '2026-04-01', null)
    on conflict (user_id, id) do update set workplace_id = excluded.workplace_id, date = excluded.date,
      rostered_start = excluded.rostered_start, rostered_end = excluded.rostered_end, actual_start = excluded.actual_start,
      break_minutes = excluded.break_minutes, rate = excluded.rate, changed_at = excluded.changed_at, deleted_at = excluded.deleted_at$$,
  'A newer edit arrives late');
select results_eq(
  $$select jsonb_strip_nulls(to_jsonb(t)) from public.shifts t where id = 'old'$$,
  $$select jsonb_build_object('user_id', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'id', 'old', 'workplace_id', 'w1', 'date', '2026-09-01',
    'rostered_start', '09:00', 'rostered_end', '15:00', 'actual_start', '09:05', 'break_minutes', 30, 'rate', 31,
    'changed_at', '2026-04-01'::timestamptz, 'updated_at', now())$$,
  'The shift is back with all its content');
select throws_ok(
  $$update public.workplaces set changed_at = '2026-04-01', deleted_at = null where id = 'old'$$,
  '23514', null, 'A workplace does not come back without its content');
select lives_ok(
  $$update public.workplaces set changed_at = '2026-04-01', deleted_at = null, name = 'Example Back', colour = 'aqua', weekday_rate = 32 where id = 'old'$$,
  'A workplace comes back with its content');

-- ---------- Not signed in ----------

-- Signed in, but without a user id
set local request.jwt.claims to '{"role": "authenticated"}';
select is_empty(
  'select user_id from public.workplaces union all select user_id from public.shifts union all select user_id from public.settings union all select user_id from public.profiles',
  'Without a user id there is nothing to read');

set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select throws_ok('select * from public.workplaces', '42501', null, 'Not signed in: no reading workplaces');
select throws_ok('select * from public.shifts', '42501', null, 'Not signed in: no reading shifts');
select throws_ok('select * from public.settings', '42501', null, 'Not signed in: no reading settings');
select throws_ok('select * from public.profiles', '42501', null, 'Not signed in: no reading names');
select throws_ok(
  $$insert into public.settings (user_id) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc')$$,
  '42501', null, 'Not signed in: no adding');
select throws_ok('update public.shifts set rate = 0', '42501', null, 'Not signed in: no changing');
select throws_ok('delete from public.shifts', '42501', null, 'Not signed in: no deleting');
select throws_ok('select public.server_time()', '42501', null, 'Not signed in: not even the clock');
select throws_ok('select public.delete_account()', '42501', null, 'Not signed in: no deleting an account');
select throws_ok('select * from public.deleted_accounts', '42501', null, 'Not signed in: no list of deleted accounts');
select is(public.is_account_deleted('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), false, 'Not signed in: A is not deleted yet');

-- Signed in, but without a user id
set local role authenticated;
set local request.jwt.claims to '{"role": "authenticated"}';
select throws_ok('select public.delete_account()', '42501', null, 'Without a user id there is no account to delete');

-- ---------- Afterwards ----------

reset role;
select results_eq(
  'select pg_temp.rows_of_b()', 'select line from b_before order by 1',
  'All rows of B are exactly as before');

-- ---------- Deleting an account ----------

-- A new table has to get a row of A above, or this fails.
select results_eq(
  $$select pg_temp.tables_with('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$,
  $$select relname::text collate "default" from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
    and relname <> 'deleted_accounts' order by relname::text$$,
  'Before deleting, A has rows in every table');

set local role authenticated;
set local request.jwt.claims to '{"sub": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "role": "authenticated"}';
select throws_ok('select * from public.deleted_accounts', '42501', null, 'A cannot list deleted accounts');
select throws_ok($$insert into public.deleted_accounts (user_id) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc')$$, '42501', null, 'A cannot mark another account as deleted');
select throws_ok($$delete from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$, '42501', null, 'A cannot delete an account without the function');
select is(public.delete_account(), true, 'A deletes the account of A');
select is(public.delete_account(), true, 'A second try also says that it is gone');
select is(public.is_account_deleted('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), true, 'A is deleted');
select is(public.is_account_deleted('cccccccc-cccc-4ccc-8ccc-cccccccccccc'), false, 'C is not deleted');
select is(public.is_account_deleted(null), false, 'No account number: no');
-- The login of A is still good for a while
select throws_ok(
  $$insert into public.profiles (user_id, name) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Ana')$$,
  '23503', null, 'With the old login nothing can be saved any more');

reset role;
select is_empty(
  $$select id::text from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select pg_temp.tables_with('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') except select 'deleted_accounts'$$,
  'No row of A is left in any table');
select results_eq(
  $$select to_jsonb(t) - 'deleted_at' from public.deleted_accounts t$$,
  $$values ('{"user_id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}'::jsonb)$$,
  'Only the account number and the time of A are kept');
select is((select count(*)::int from auth.users), 2, 'B and C still have their accounts');

-- The same email again is a new account. The old login cannot delete it.
insert into auth.users (id, email) values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'a@example.com');
insert into public.profiles (user_id, name) values ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'Ana');
set local role authenticated;
set local request.jwt.claims to '{"sub": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "role": "authenticated"}';
select is(public.delete_account(), true, 'Another try with the old login says that the old account is gone');
set local role anon;
set local request.jwt.claims to '{"role": "anon"}';
select is(public.is_account_deleted('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), true, 'Anyone who knows the number can ask, also without a login');
select is(public.is_account_deleted('dddddddd-dddd-4ddd-8ddd-dddddddddddd'), false, 'The new account with the same email is not deleted');
reset role;
select results_eq(
  $$select pg_temp.tables_with('dddddddd-dddd-4ddd-8ddd-dddddddddddd')$$, array['profiles'], 'The new account keeps its rows');
select results_eq(
  'select pg_temp.rows_of_b()', 'select line from b_before order by 1',
  'Deleting user A leaves the rows of B');

select * from finish();
rollback;
