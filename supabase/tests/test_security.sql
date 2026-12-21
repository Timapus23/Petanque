-- =====================================================================
-- ทดสอบสิทธิ์ (RLS) จำลองผู้ใช้ 3 แบบใน SQL Editor
--   1) anon = คนทั่วไปที่ไม่ได้ล็อกอิน
--   2) ผู้ใช้ที่ล็อกอินแต่ไม่อยู่ในตาราง admins
--   3) แอดมิน (ใช้แอดมินคนแรกในตาราง admins ถ้ามี)
-- ทุกอย่างทำใน transaction แล้ว rollback คะแนนจริงไม่เปลี่ยน
-- ผลที่ต้องได้: ทุกแถวเป็น PASS
-- =====================================================================

begin;

create temporary table _results (no serial, check_name text, result text, detail text) on commit drop;
grant all on _results to anon, authenticated;
grant usage, select on sequence _results_no_seq to anon, authenticated;

create or replace function pg_temp._try(p_sql text, p_name text, p_expect_rows int)
returns void language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  insert into _results (check_name, result, detail)
  values (p_name, case when n = p_expect_rows then 'PASS' else 'FAIL' end,
          format('มีผล %s แถว (ต้องเป็น %s)', n, p_expect_rows));
exception when others then
  insert into _results (check_name, result, detail)
  values (p_name, case when p_expect_rows = 0 then 'PASS' else 'FAIL' end, 'ถูกปฏิเสธ: ' || sqlerrm);
end;
$$;

-- 1) anon
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select pg_temp._try('update public.matches set score_a = 11, score_b = 0 where match_no = 1', 'anon แก้คะแนน', 0);
select pg_temp._try('delete from public.matches where match_no = 1', 'anon ลบนัด', 0);
select pg_temp._try('update public.settings set start_time = ''08:00''', 'anon แก้เวลา', 0);
select pg_temp._try('insert into public.rank_overrides values (''A'', 1, 1)', 'anon กำหนดอันดับ', 0);
select pg_temp._try('insert into public.admins (user_id) values (gen_random_uuid())', 'anon เพิ่มแอดมิน', 0);
select pg_temp._try('select * from public.admins', 'anon อ่านตาราง admins', 0);
select pg_temp._try('select * from public.matches_view', 'anon อ่านตารางแข่ง', 17);
reset role;

-- 2) ผู้ใช้ที่ล็อกอินแต่ไม่ใช่แอดมิน (uuid สุ่ม ไม่อยู่ในตาราง admins)
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('role', 'authenticated', 'sub', '00000000-0000-4000-8000-00000000abcd')::text, true);
select pg_temp._try('update public.matches set score_a = 11, score_b = 0 where match_no = 1', 'ล็อกอินแต่ไม่ใช่แอดมิน แก้คะแนน', 0);
select pg_temp._try('update public.settings set start_time = ''08:00''', 'ล็อกอินแต่ไม่ใช่แอดมิน แก้เวลา', 0);
select pg_temp._try('insert into public.rank_overrides values (''A'', 1, 1)', 'ล็อกอินแต่ไม่ใช่แอดมิน กำหนดอันดับ', 0);
select pg_temp._try('insert into public.admins (user_id) values (''00000000-0000-4000-8000-00000000abcd'')', 'ล็อกอินแต่ไม่ใช่แอดมิน เพิ่มตัวเองเป็นแอดมิน', 0);
select pg_temp._try('select * from public.admins', 'ล็อกอินแต่ไม่ใช่แอดมิน อ่านตาราง admins', 0);
reset role;

-- 3) แอดมิน (ข้ามถ้ายังไม่มีแอดมินในตาราง)
select set_config('request.jwt.claims',
  coalesce((select json_build_object('role', 'authenticated', 'sub', user_id)::text
            from public.admins order by created_at limit 1), ''), true);
set local role authenticated;
select pg_temp._try('update public.matches set score_a = score_a where match_no = 1', 'แอดมินแก้คะแนนได้', 1)
where current_setting('request.jwt.claims', true) <> '';
select pg_temp._try('delete from public.matches where match_no = 1', 'แอดมินลบนัดไม่ได้', 0)
where current_setting('request.jwt.claims', true) <> '';
select pg_temp._try('update public.matches set slot_a = ''9'' where match_no = 1', 'แอดมินแก้คู่แข่งไม่ได้ (แก้ได้เฉพาะคะแนน)', 0)
where current_setting('request.jwt.claims', true) <> '';
select pg_temp._try('update public.settings set event_name = ''x''', 'แอดมินแก้ชื่องานไม่ได้ (แก้ได้เฉพาะเวลา)', 0)
where current_setting('request.jwt.claims', true) <> '';
select pg_temp._try('update public.settings set minutes_per_round = minutes_per_round', 'แอดมินแก้นาทีต่อรอบได้', 1)
where current_setting('request.jwt.claims', true) <> '';
reset role;

select no, check_name, result, detail from _results order by no;

rollback;
