-- =====================================================================
-- YP-MMS — modul rapat: nomor rapat yang dapat dibaca manusia (PRD 10)
-- Prasyarat: modul rapat (20261116000000 sampai 20261130000000).
--
-- Format Mode Demo (nextMeetingNumber): YP/{unit}/{departemen atau UMUM}/{urut 3 digit}/{bulan romawi}/{tahun},
-- urut per unit dan tahun. Format resmi masih keputusan terbuka (PRD 20.2 no.4).
-- Hanya rapat yang dibuat SESUDAH migrasi ini yang diberi nomor; rapat lama tidak diubah.
-- =====================================================================

begin;

create table public.meeting_number_counters (
  unit_code text not null,
  year      integer not null,
  last      integer not null check (last > 0),
  primary key (unit_code, year)
);

alter table public.meeting_number_counters enable row level security;
revoke all on public.meeting_number_counters from anon, authenticated, service_role;

create function public.meeting_assign_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unit text;
  v_dept text;
  v_at   timestamp := new.starts_at at time zone 'Asia/Jakarta';
  v_year integer := extract(year from new.starts_at at time zone 'Asia/Jakarta');
  v_seq  integer;
begin
  if new.meeting_number is not null then
    return new;
  end if;

  select coalesce(n.code, 'GRP') into v_unit from public.org_nodes n where n.id = public.org_node_unit(new.org_node_id);
  v_unit := coalesce(v_unit, 'GRP');

  with recursive up as (
    select n.id, n.parent_id, n.kind, n.code, 0 as depth from public.org_nodes n where n.id = new.org_node_id
    union all
    select p.id, p.parent_id, p.kind, p.code, up.depth + 1 from public.org_nodes p join up on p.id = up.parent_id where up.depth < 20
  )
  select u.code into v_dept from up u where u.kind = 'departemen' order by u.depth limit 1;

  -- Pencacah atomik: dua pembuatan bersamaan tidak pernah mendapat nomor yang sama.
  insert into public.meeting_number_counters as c (unit_code, year, last)
  values (v_unit, v_year, 1)
  on conflict (unit_code, year) do update set last = c.last + 1
  returning c.last into v_seq;

  new.meeting_number := 'YP/' || v_unit || '/' || coalesce(v_dept, 'UMUM') || '/'
    || case when v_seq < 1000 then lpad(v_seq::text, 3, '0') else v_seq::text end || '/'
    || (array['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'])[extract(month from v_at)::integer] || '/'
    || v_year;

  return new;
end;
$$;

revoke all on function public.meeting_assign_number() from public, anon, authenticated;

create trigger meetings_assign_number
  before insert on public.meetings
  for each row execute function public.meeting_assign_number();

commit;

-- =====================================================================
-- ROLLBACK MANUAL: drop trigger meetings_assign_number on public.meetings; drop function public.meeting_assign_number();
--   drop table public.meeting_number_counters;  -- nomor yang sudah diberikan tetap tersimpan
-- =====================================================================
