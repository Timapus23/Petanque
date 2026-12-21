-- =====================================================================
-- ทดสอบ: ใส่คะแนนสมมติครบ 17 นัด แล้วตรวจอันดับ การเลื่อนรอบ และผลสรุป
-- รันใน Supabase > SQL Editor   (ล้างคะแนนทีหลังด้วย reset_scores.sql)
--
-- ผลที่ต้องได้:
--   สาย A: ที่ 1 = ทีม 1, ที่ 2 = ทีม 2      สาย B: ที่ 1 = ทีม 5, ที่ 2 = ทีม 4
--   สาย C: ที่ 1 = ทีม 9, ที่ 2 = ทีม 7
--   สาย X (1, 9, 4): ที่ 1 = ทีม 1, ที่ 2 = ทีม 9
--   สาย Y (5, 2, 7): ที่ 1 = ทีม 2, ที่ 2 = ทีม 5
--   ชนะเลิศ ทีม 1, รองชนะเลิศ ทีม 2, อันดับ 3 ทีม 5, อันดับ 4 ทีม 9
-- =====================================================================

-- เริ่มจากศูนย์
update public.matches set score_a = null, score_b = null where score_a is not null;
delete from public.rank_overrides;

-- รอบแรก (ต้องบันทึกตามลำดับ เพราะนัดรอบหลังจะกรอกได้เมื่อรู้ทีมแล้วเท่านั้น)
update public.matches set score_a = 11, score_b =  7 where match_no = 1;  -- 1 ชนะ 2
update public.matches set score_a =  6, score_b = 11 where match_no = 2;  -- 5 ชนะ 4
update public.matches set score_a = 11, score_b =  3 where match_no = 3;  -- 7 ชนะ 8
update public.matches set score_a = 11, score_b =  9 where match_no = 4;  -- 2 ชนะ 3
update public.matches set score_a = 11, score_b =  8 where match_no = 5;  -- 5 ชนะ 6
update public.matches set score_a =  9, score_b = 11 where match_no = 6;  -- 9 ชนะ 8
update public.matches set score_a = 11, score_b =  4 where match_no = 7;  -- 1 ชนะ 3
update public.matches set score_a = 11, score_b = 10 where match_no = 8;  -- 4 ชนะ 6
update public.matches set score_a =  5, score_b = 11 where match_no = 9;  -- 9 ชนะ 7

-- รอบสอง
update public.matches set score_a = 11, score_b =  6 where match_no = 10; -- X: 1 ชนะ 4
update public.matches set score_a =  8, score_b = 11 where match_no = 11; -- Y: 7 ชนะ 5
update public.matches set score_a = 11, score_b = 10 where match_no = 12; -- X: 9 ชนะ 4
update public.matches set score_a = 11, score_b =  5 where match_no = 13; -- Y: 2 ชนะ 7
update public.matches set score_a = 11, score_b =  8 where match_no = 14; -- X: 1 ชนะ 9
update public.matches set score_a = 11, score_b =  9 where match_no = 15; -- Y: 5 ชนะ 2

-- รอบชิง
update public.matches set score_a = 13, score_b = 10 where match_no = 16; -- ชิงชนะเลิศ: 1 ชนะ 2
update public.matches set score_a =  9, score_b = 11 where match_no = 17; -- ชิงที่ 3: 5 ชนะ 9

-- ตรวจอัตโนมัติ: ทุกแถวต้องเป็น PASS
with expected (check_name, actual, expect) as (
  select 'A1', (select team_no from public.slot_teams_view where slot = 'A1'), 1 union all
  select 'A2', (select team_no from public.slot_teams_view where slot = 'A2'), 2 union all
  select 'B1', (select team_no from public.slot_teams_view where slot = 'B1'), 5 union all
  select 'B2', (select team_no from public.slot_teams_view where slot = 'B2'), 4 union all
  select 'C1', (select team_no from public.slot_teams_view where slot = 'C1'), 9 union all
  select 'C2', (select team_no from public.slot_teams_view where slot = 'C2'), 7 union all
  select 'X1', (select team_no from public.slot_teams_view where slot = 'X1'), 1 union all
  select 'X2', (select team_no from public.slot_teams_view where slot = 'X2'), 9 union all
  select 'Y1', (select team_no from public.slot_teams_view where slot = 'Y1'), 2 union all
  select 'Y2', (select team_no from public.slot_teams_view where slot = 'Y2'), 5 union all
  select 'ชนะเลิศ',     (select team_no from public.final_results_view where place = 1), 1 union all
  select 'รองชนะเลิศ',  (select team_no from public.final_results_view where place = 2), 2 union all
  select 'อันดับ 3',     (select team_no from public.final_results_view where place = 3), 5 union all
  select 'อันดับ 4',     (select team_no from public.final_results_view where place = 4), 9 union all
  select 'นัดที่มีผล',   (select count(*)::int from public.matches_view where status = 'done'), 17
)
select check_name, actual, expect,
       case when actual is not distinct from expect then 'PASS' else 'FAIL' end as result
from expected;
