-- Menyelaraskan penempatan akun uji lama dengan struktur PRD (lanjutan 20261219_struktur_prd.sql, keputusan pemilik 2026-12-19):
-- "Unit A" (akun Direktur Unit A, Admin Unit A, Manager A1) = LAZ Yuk Peduli; "Unit B" (Direktur Unit B, Admin Unit B) = Badan Wakaf Yuk Peduli.
-- Hanya memindahkan 3 penugasan dan 2 cakupan admin unit. Satu transaksi.
do $do$
declare v_n int;
begin
  update user_assignments set org_node_id = '001f3984-5890-480a-ab05-70162693fcfb' where id = '6e311e8b-b6e8-4388-9b2b-81249091399c'; -- Direktur Unit A (uji): Wakaf -> LAZ
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'Direktur Unit A tidak ditemukan'; end if;
  update user_assignments set org_node_id = '4a2bd7c1-d868-4928-b3a1-af69d6574aa1' where id = '661c2178-2f2b-401c-8f92-332e5c3f344e'; -- Direktur Unit B (uji): TKQ -> Wakaf
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'Direktur Unit B tidak ditemukan'; end if;
  update user_assignments set org_node_id = '1a3d3ed6-7a14-4cb9-9cd1-b223dab9759a' where id = '889b9add-3a3e-4bf0-b47a-9928c82bbda3'; -- Manager A1 (uji): TKQ -> LAZ Fundraising
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'Manager A1 tidak ditemukan'; end if;
  update admin_scopes set org_node_id = '001f3984-5890-480a-ab05-70162693fcfb' where user_id = '20b01559-795a-4fd6-ad2f-5257be5ab5ae'; -- Admin Unit A (uji): Wakaf -> LAZ
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'Admin Unit A tidak ditemukan'; end if;
  update admin_scopes set org_node_id = '4a2bd7c1-d868-4928-b3a1-af69d6574aa1' where user_id = '6bb73ad5-d67f-474d-8685-adf89d5d57e4'; -- Admin Unit B (uji): TKQ -> Wakaf
  get diagnostics v_n = row_count; if v_n <> 1 then raise exception 'Admin Unit B tidak ditemukan'; end if;
  set constraints all immediate;
end
$do$;
