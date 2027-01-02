-- Deleting your own account, at once and for good.

-- ---------- Which accounts are deleted ----------

-- So another device of the user can find out. Only the random account number and
-- the time, never a name or an email. Nobody can read this table: it has no
-- policies and no rights. Only the two functions below use it.
create table public.deleted_accounts (
  user_id uuid primary key, -- no link to auth.users, because that row is gone
  deleted_at timestamptz not null default now()
);
alter table public.deleted_accounts enable row level security;
revoke all on public.deleted_accounts from public, anon, authenticated;

-- ---------- Deleting ----------

-- "security definer": this runs with the rights of its owner, because a user may
-- not touch auth.users. It is safe for two reasons. It takes no input: the account
-- is the one of the login that Supabase has checked. And search_path is empty, so
-- nobody can slip in another table with the same name.
--
-- Everything happens in one transaction: all of it or nothing. The rows in the
-- other tables go by themselves, through "on delete cascade".
--
-- Returns true if the account is gone, also if an earlier try deleted it.
create function public.delete_account() returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  me constant uuid := auth.uid();
begin
  if me is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from auth.users where id = me;
  if found then
    insert into public.deleted_accounts (user_id) values (me) on conflict do nothing;
    return true;
  end if;
  return exists (select from public.deleted_accounts where user_id = me);
end;
$$;
revoke all on function public.delete_account() from public, anon, authenticated;
grant execute on function public.delete_account() to authenticated;

-- ---------- Asking ----------

-- Yes or no for one exact account number. Also without a login, because the login
-- on another device may have ended long ago. The numbers are random and far too
-- long to guess, and there is no way to list them.
create function public.is_account_deleted(account uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select from public.deleted_accounts where user_id = account) $$;
revoke all on function public.is_account_deleted(uuid) from public, anon, authenticated;
grant execute on function public.is_account_deleted(uuid) to anon, authenticated;
