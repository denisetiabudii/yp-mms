-- =====================================================================
-- Penyetuju per unit (keputusan #12 rancangan, 2026-12-12). Perubahan di dalam sebuah unit disetujui Direktur/Mudir unit itu (M62), tetapi unit yang tidak punya
-- Direktur/Mudir, atau yang pimpinannya sedang berhalangan, harus menunggu CEO yang sering sibuk. Di sini sebuah unit dapat menunjuk WAKIL PENYETUJU UNIT:
--  * Siapa yang menunjuk: Direktur/Mudir unit itu (cakupan role-nya meliputi unit), atau CEO/wakil CEO untuk unit mana pun. Bukan Super Admin.
--  * Siapa yang ditunjuk: pengguna aktif, bukan Super Admin, berole Direktur/Mudir, Manager, atau Kepala Divisi, yang bertugas di unit itu atau di bawahnya.
--  * Wewenang wakil: menyetujui permintaan yang SELURUH node terdampaknya berada di dalam unit itu dan yang tidak khusus CEO (tidak menyentuh grup, tidak terhadap
--    Super Admin, bukan pengaturan global). Tidak pernah menyetujui permintaannya sendiri. Berhenti otomatis bila akunnya nonaktif, rolenya berubah, atau tidak lagi bertugas di unit itu.
--  * Penunjukan dan pencabutan dicatat di audit dan diberitahukan kepada yang bersangkutan. Penunjukan ini sendiri tidak digerbang (ia pendelegasian oleh pihak berwenang,
--    sama seperti penunjukan wakil CEO).
-- =====================================================================

begin;

create table public.approval_unit_delegates (
  user_id      uuid not null references public.profiles (id) on delete cascade,
  org_node_id  uuid not null references public.org_nodes (id) on delete cascade,
  designated_by uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (user_id, org_node_id)
);

alter table public.approval_unit_delegates enable row level security;

create policy "approval_unit_delegates_select_own" on public.approval_unit_delegates
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.approval_unit_delegates from anon, authenticated;
grant select on public.approval_unit_delegates to authenticated;

comment on table public.approval_unit_delegates is 'Wakil penyetuju per unit (keputusan #12). Ditulis hanya lewat admin_set_unit_approver().';

-- CEO aktif atau wakil CEO.
create function public.is_approval_chief()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_session_valid()
     and exists (select 1 from public.profiles pr
                  where pr.id = (select auth.uid()) and pr.is_active
                    and (pr.role = 'ceo' or exists (select 1 from public.approval_delegates d where d.user_id = pr.id)));
$$;

revoke all on function public.is_approval_chief() from public, anon;
grant execute on function public.is_approval_chief() to authenticated;

-- Pengguna yang boleh menjadi wakil penyetuju sebuah unit.
create function public.unit_approver_eligible(p_user uuid, p_unit uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles pr
                  where pr.id = p_user and pr.is_active and pr.role in ('direktur_unit', 'manager', 'kepala_divisi'))
     and exists (select 1 from public.user_assignments ua where ua.user_id = p_user and public.org_within(ua.org_node_id, p_unit));
$$;

revoke all on function public.unit_approver_eligible(uuid, uuid) from public, anon, authenticated;

-- Unit yang boleh diatur wakil penyetujunya oleh pemanggil.
create function public.unit_approver_units()
returns table (unit_id uuid, unit_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.name
    from public.org_nodes n
   where n.kind = 'unit' and n.is_active and public.is_session_valid()
     and (public.is_approval_chief()
          or (exists (select 1 from public.profiles pr where pr.id = (select auth.uid()) and pr.is_active and pr.role = 'direktur_unit')
              and n.id in (select public.user_role_scope((select auth.uid()), array['direktur_unit']))))
   order by n.name;
$$;

revoke all on function public.unit_approver_units() from public, anon;
grant execute on function public.unit_approver_units() to authenticated;

-- Calon dan wakil yang sudah ditunjuk, per unit yang boleh diatur pemanggil.
create function public.unit_approver_candidates()
returns table (unit_id uuid, unit_name text, user_id uuid, full_name text, role_label text, position_name text, is_approver boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select u.unit_id, u.unit_name, pr.id, pr.full_name, public.role_label(pr.role),
         (select string_agg(distinct po.name, ', ') from public.user_assignments ua join public.positions po on po.id = ua.position_id
           where ua.user_id = pr.id and public.org_within(ua.org_node_id, u.unit_id)),
         exists (select 1 from public.approval_unit_delegates d where d.user_id = pr.id and d.org_node_id = u.unit_id)
    from public.unit_approver_units() u
    join public.profiles pr on pr.id <> (select auth.uid()) and public.unit_approver_eligible(pr.id, u.unit_id)
   order by u.unit_name, pr.full_name;
$$;

revoke all on function public.unit_approver_candidates() from public, anon;
grant execute on function public.unit_approver_candidates() to authenticated;

-- Menunjuk atau mencabut wakil penyetuju sebuah unit.
create function public.admin_set_unit_approver(p_unit uuid, p_user uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_unit text;
  v_name text;
begin
  if not public.is_session_valid() or p_unit is null or not exists (select 1 from public.unit_approver_units() u where u.unit_id = p_unit) then
    raise exception 'Tidak berwenang.' using errcode = '42501';
  end if;

  select n.name into v_unit from public.org_nodes n where n.id = p_unit;
  select pr.full_name into v_name from public.profiles pr where pr.id = p_user;

  if p_on is null then
    raise exception 'Data tidak valid.' using errcode = '22023';
  end if;
  if p_user is null or p_user = v_uid or v_name is null then
    raise exception 'Pengguna tidak valid.' using errcode = '22023';
  end if;

  if p_on then
    if not public.unit_approver_eligible(p_user, p_unit) then
      raise exception 'Wakil penyetuju harus pengguna aktif berole Direktur/Mudir, Manager, atau Kepala Divisi yang bertugas di unit ini atau di bawahnya.' using errcode = '22023';
    end if;

    insert into public.approval_unit_delegates (user_id, org_node_id, designated_by) values (p_user, p_unit, v_uid)
    on conflict (user_id, org_node_id) do nothing;
  else
    delete from public.approval_unit_delegates where user_id = p_user and org_node_id = p_unit;
  end if;

  if found then
    perform set_config('yp.audit_entity', p_user::text, true);
    perform public.write_audit(case when p_on then 'Tunjuk penyetuju unit' else 'Cabut penyetuju unit' end, 'Persetujuan', v_name,
      case when p_on then 'Ditunjuk sebagai wakil penyetuju perubahan di ' else 'Penunjukan wakil penyetuju perubahan dicabut di ' end || v_unit || '.');
    perform public.notify_request(array[p_user],
      case when p_on then 'Anda ditunjuk sebagai wakil penyetuju perubahan administrasi di ' || v_unit || ' (menu Persetujuan Admin).'
           else 'Penunjukan Anda sebagai wakil penyetuju di ' || v_unit || ' dicabut.' end);
  end if;
end;
$$;

revoke all on function public.admin_set_unit_approver(uuid, uuid, boolean) from public, anon;
grant execute on function public.admin_set_unit_approver(uuid, uuid, boolean) to authenticated;

-- Unit yang pemanggil menjadi wakil penyetujunya (masih sah: aktif, role pengelola, masih bertugas di unit itu).
create function public.unit_approver_nodes()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.org_node_id
    from public.approval_unit_delegates d
   where d.user_id = (select auth.uid()) and public.is_session_valid() and public.unit_approver_eligible(d.user_id, d.org_node_id);
$$;

revoke all on function public.unit_approver_nodes() from public, anon;
grant execute on function public.unit_approver_nodes() to authenticated;

create function public.is_unit_approver()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.unit_approver_nodes());
$$;

revoke all on function public.is_unit_approver() from public, anon;
grant execute on function public.is_unit_approver() to authenticated;

-- Kelayakan penyetuju: ditambah wakil penyetuju unit (seluruh node terdampak harus berada di dalam unit yang ia wakili).
create or replace function public.admin_approver_eligible(p_user uuid, p_requester uuid, p_scope uuid[], p_ceo_only boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is distinct from p_requester
     and exists (select 1 from public.profiles pr where pr.id = p_user and pr.is_active)
     and (
       exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'ceo')
       or exists (select 1 from public.approval_delegates d where d.user_id = p_user)
       or (not p_ceo_only and cardinality(p_scope) > 0
           and exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'direktur_unit')
           and not exists (select 1 from unnest(p_scope) n where n not in (select public.user_role_scope(p_user, array['direktur_unit']))))
       or (not p_ceo_only and cardinality(p_scope) > 0
           and exists (select 1 from public.approval_unit_delegates d
                        where d.user_id = p_user and public.unit_approver_eligible(d.user_id, d.org_node_id)
                          and not exists (select 1 from unnest(p_scope) n where not public.org_within(n, d.org_node_id))))
       or (
         not exists (select 1 from public.profiles c where c.is_active and (c.role = 'ceo' or c.id in (select d.user_id from public.approval_delegates d)))
         and exists (select 1 from public.profiles pr where pr.id = p_user and pr.role = 'super_admin'
                      and not exists (select 1 from public.admin_scopes s where s.user_id = pr.id))
       )
     );
$$;

commit;

-- =====================================================================
-- ROLLBACK (manual): begin; jalankan ulang admin_approver_eligible dari 20270109000000 (tanpa klausa wakil unit); drop function public.is_unit_approver(), public.unit_approver_nodes(),
--   public.admin_set_unit_approver(uuid, uuid, boolean), public.unit_approver_candidates(), public.unit_approver_units(), public.unit_approver_eligible(uuid, uuid), public.is_approval_chief();
--   drop table public.approval_unit_delegates; commit;
-- =====================================================================
