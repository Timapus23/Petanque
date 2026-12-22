-- =====================================================================
-- ทดสอบ: คะแนนเท่ากันทุกเกณฑ์ และการกำหนดอันดับเองโดยกรรมการ
-- รันใน Supabase > SQL Editor   (ล้างคะแนนทีหลังด้วย reset_scores.sql)
--
-- สาย A เสมอกันสามเส้า: ทุกทีมชนะ 1 แพ้ 1 ได้ 16 เสีย 16
--   -> tie_unresolved = true, ช่อง A1/A2 ยังว่าง, นัด 10/13/14/15 ยังกรอกไม่ได้
-- จากนั้นกำหนดอันดับเอง 3 > 1 > 2 -> A1 = ทีม 3, A2 = ทีม 1
-- =====================================================================

update public.matches set score_a = null, score_b = null where score_a is not null;
delete from public.rank_overrides;

update public.matches set score_a = 11, score_b =  5 where match_no = 1;  -- 1 ชนะ 2
update public.matches set score_a = 11, score_b =  5 where match_no = 4;  -- 2 ชนะ 3
update public.matches set score_a =  5, score_b = 11 where match_no = 7;  -- 3 ชนะ 1

-- ขั้นที่ 1: ต้องเห็นทั้ง 3 ทีม tie_unresolved = true และ rank_display = 1 เท่ากัน
select group_code, team_no, wins, points_for, points_against, place, rank_display, tie_unresolved
from public.standings_view where group_code = 'A';

-- ขั้นที่ 2: นัดที่ยังไม่รู้ทีม (นัด 14 ชิงอันดับ 3) ต้องกรอกไม่ได้ (ต้องได้ PASS)
do $$
begin
  begin
    update public.matches set score_a = 11, score_b = 0 where match_no = 14;
    raise notice 'FAIL: กรอกนัด 14 ได้ทั้งที่ยังไม่รู้ทีม';
  exception when others then
    raise notice 'PASS: %', sqlerrm;
  end;
end;
$$;

-- ขั้นที่ 3: กรรมการกำหนดอันดับเอง (ในเว็บทำได้จากหน้าแอดมิน)
insert into public.rank_overrides (group_code, team_no, manual_rank) values
  ('A', 3, 1), ('A', 1, 2), ('A', 2, 3)
on conflict (group_code, team_no) do update set manual_rank = excluded.manual_rank;

with expected (check_name, actual, expect) as (
  select 'A1 หลังกำหนดอันดับ', (select team_no from public.slot_teams_view where slot = 'A1'), 3 union all
  select 'A2 หลังกำหนดอันดับ', (select team_no from public.slot_teams_view where slot = 'A2'), 1 union all
  select 'ยังมีคะแนนค้างเท่ากัน',
         (select count(*)::int from public.standings_view where group_code = 'A' and tie_unresolved), 0
)
select check_name, actual, expect,
       case when actual is not distinct from expect then 'PASS' else 'FAIL' end as result
from expected;

-- ขั้นที่ 4: ยกเลิกการกำหนดอันดับ (ตั้งเป็น null) ต้องกลับไปเป็น "รอกรรมการตัดสิน"
update public.rank_overrides set manual_rank = null where group_code = 'A';
select 'ยกเลิกแล้ว ต้องเป็น 3' as check_name,
       count(*) filter (where tie_unresolved) as tied_teams
from public.standings_view where group_code = 'A';
