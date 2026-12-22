-- =====================================================================
-- ทดสอบ: ใส่คะแนนสมมติครบ 14 นัด แล้วตรวจอันดับ การเลื่อนรอบ และผลสรุป
-- รันใน Supabase > SQL Editor   (ล้างคะแนนทีหลังด้วย reset_scores.sql)
--
-- ผลที่ต้องได้:
--   สาย A: ที่ 1 = ทีม 3, ที่ 2 = ทีม 2      สาย B: ที่ 1 = ทีม 6, ที่ 2 = ทีม 5
--   สาย C: ที่ 1 = ทีม 7, ที่ 2 = ทีม 8
--   รอบสอง (จับสลาก 2–7, 3–6, 8–5) อันดับรวม: 5, 2, 6, 3, 7, 8
--   ชนะเลิศ ทีม 5, รองชนะเลิศ ทีม 2, อันดับ 3 ทีม 3, อันดับ 4 ทีม 6
-- =====================================================================

-- เริ่มจากศูนย์
update public.matches set score_a = null, score_b = null where score_a is not null;
delete from public.rank_overrides;

-- รอบแรก
update public.matches set score_a =  3, score_b = 11 where match_no = 1;  -- 2 ชนะ 1
update public.matches set score_a = 11, score_b =  8 where match_no = 2;  -- 4 ชนะ 5
update public.matches set score_a = 11, score_b =  8 where match_no = 3;  -- 7 ชนะ 8
update public.matches set score_a =  5, score_b = 11 where match_no = 4;  -- 3 ชนะ 2
update public.matches set score_a = 11, score_b =  8 where match_no = 5;  -- 5 ชนะ 6
update public.matches set score_a = 11, score_b =  5 where match_no = 6;  -- 8 ชนะ 9
update public.matches set score_a = 11, score_b =  7 where match_no = 7;  -- 1 ชนะ 3
update public.matches set score_a =  0, score_b = 11 where match_no = 8;  -- 6 ชนะ 4
update public.matches set score_a = 11, score_b =  8 where match_no = 9;  -- 7 ชนะ 9

-- รอบสอง (จับสลาก)
update public.matches set score_a = 11, score_b =  6 where match_no = 10; -- 2 ชนะ 7 (+5)
update public.matches set score_a =  9, score_b = 11 where match_no = 11; -- 6 ชนะ 3 (+2)
update public.matches set score_a =  4, score_b = 11 where match_no = 12; -- 5 ชนะ 8 (+7)

-- รอบชิง
update public.matches set score_a = 13, score_b = 10 where match_no = 13; -- ชิงชนะเลิศ: 5 ชนะ 2
update public.matches set score_a =  8, score_b = 11 where match_no = 14; -- ชิงที่ 3: 3 ชนะ 6

-- ตรวจอัตโนมัติ: ทุกแถวต้องเป็น PASS
with expected (check_name, actual, expect) as (
  select 'A1', (select team_no from public.slot_teams_view where slot = 'A1'), 3 union all
  select 'A2', (select team_no from public.slot_teams_view where slot = 'A2'), 2 union all
  select 'B1', (select team_no from public.slot_teams_view where slot = 'B1'), 6 union all
  select 'B2', (select team_no from public.slot_teams_view where slot = 'B2'), 5 union all
  select 'C1', (select team_no from public.slot_teams_view where slot = 'C1'), 7 union all
  select 'C2', (select team_no from public.slot_teams_view where slot = 'C2'), 8 union all
  select 'X1 (ที่ 1 รอบสอง)', (select team_no from public.slot_teams_view where slot = 'X1'), 5 union all
  select 'X2 (ที่ 2 รอบสอง)', (select team_no from public.slot_teams_view where slot = 'X2'), 2 union all
  select 'X3 (ที่ 3 รอบสอง)', (select team_no from public.slot_teams_view where slot = 'X3'), 6 union all
  select 'X4 (ที่ 4 รอบสอง)', (select team_no from public.slot_teams_view where slot = 'X4'), 3 union all
  select 'ชนะเลิศ',     (select team_no from public.final_results_view where place = 1), 5 union all
  select 'รองชนะเลิศ',  (select team_no from public.final_results_view where place = 2), 2 union all
  select 'อันดับ 3',     (select team_no from public.final_results_view where place = 3), 3 union all
  select 'อันดับ 4',     (select team_no from public.final_results_view where place = 4), 6 union all
  select 'นัดที่มีผล',   (select count(*)::int from public.matches_view where status = 'done'), 14
)
select check_name, actual, expect,
       case when actual is not distinct from expect then 'PASS' else 'FAIL' end as result
from expected;
