-- =====================================================================
-- YP-MMS — modul organisasi: riwayat penugasan pengguna (PRD 19 "simpan histori assignment")
-- Prasyarat: struktur organisasi (20261112000000) dan fungsi admin (20261114000000).
--
-- Acuan perilaku: Mode Demo (setUserAssignments): setiap penugasan punya mulai, berakhir, dan pelaku; himpunan yang
-- tidak berubah tidak menulis riwayat. Dicatat oleh pemicu sehingga semua jalur tulis tercakup.
-- Penugasan yang sudah ada dicatat sebagai data awal (pelaku kosong). Hanya Super Admin yang membaca.
-- Bentuk riwayat masih keputusan terbuka (PD-2).
-- =====================================================================

begin;

create table public.user_assignment_history (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  org_node_id uuid not null,
  position_id uuid not null,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  changed_by  uuid
);

create index user_assignment_history_user_idx on public.user_assignment_history (user_id, id);

alter table public.user_assignment_history enable row level security;

create policy "assignment_history_select_admin" on public.user_assignment_history
  for select to authenticated using ((select public.is_super_admin()));

revoke all on public.user_assignment_history from anon, authenticated;
grant select on public.user_assignment_history to authenticated;
revoke insert, update, delete, truncate on public.user_assignment_history from service_role;

create function public.user_assignments_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and (new.user_id, new.org_node_id, new.position_id) is not distinct from (old.user_id, old.org_node_id, old.position_id) then
    return new;
  end if;

  if tg_op in ('UPDATE', 'DELETE') then
    update public.user_assignment_history h
       set ended_at = now(), changed_by = (select auth.uid())
     where h.user_id = old.user_id and h.org_node_id = old.org_node_id and h.position_id = old.position_id and h.ended_at is null;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    insert into public.user_assignment_history (user_id, org_node_id, position_id, changed_by)
    values (new.user_id, new.org_node_id, new.position_id, (select auth.uid()));
  end if;

  return coalesce(new, old);
end;
$$;

revoke all on function public.user_assignments_history() from public, anon, authenticated;

create trigger user_assignments_keep_history
  after insert or update or delete on public.user_assignments
  for each row execute function public.user_assignments_history();

insert into public.user_assignment_history (user_id, org_node_id, position_id, started_at)
select ua.user_id, ua.org_node_id, ua.position_id, ua.created_at from public.user_assignments ua order by ua.created_at, ua.id;

commit;

-- =====================================================================
-- ROLLBACK MANUAL (menghapus riwayat): drop trigger user_assignments_keep_history on public.user_assignments;
--   drop function public.user_assignments_history(); drop table public.user_assignment_history;
-- =====================================================================
