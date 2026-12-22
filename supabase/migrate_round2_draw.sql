-- =====================================================================
--  เปลี่ยนรอบสองเป็นแบบจับสลาก (วันแข่ง 22 ธ.ค. 2569)
--  รันใน Supabase SQL Editor ครั้งเดียว (รันซ้ำได้ ผลเหมือนเดิม)
--
--  เดิม:  รอบสอง สาย X/Y พบกันหมด 6 นัด + รอบชิง 2 นัด (รวม 17 นัด)
--  ใหม่:  ที่ 1-2 ของทุกสาย 6 ทีม จับสลากแข่งคนละ 1 นัด
--           นัด 10: ทีม 2 - ทีม 7
--           นัด 11: ทีม 3 - ทีม 6
--           นัด 12: ทีม 8 - ทีม 5
--         จัดอันดับรวม 6 ทีมตาม ชนะ > ผลต่างแต้ม > แต้มได้
--         (เท่ากันทุกเกณฑ์ กรรมการกำหนดอันดับเองในแท็บ "อันดับเท่ากัน")
--           นัด 13: ชิงชนะเลิศ ที่ 1 - ที่ 2 (13 แต้ม)
--           นัด 14: ชิงอันดับ 3 ที่ 3 - ที่ 4 (11 แต้ม)
--  ผลรอบแรก (นัด 1-9) ไม่ถูกแตะ
-- =====================================================================

begin;

-- กันพลาด: ถ้านัดรอบสอง/รอบชิงเดิม (10-17) มีผลแล้ว ให้หยุด ไม่ลบอะไร
do $$
begin
  if exists (
    select 1 from public.matches
    where match_no >= 10 and score_a is not null
      and not (stage = 'group2' and slot_a ~ '^[0-9]$')
      and not (stage in ('final', 'third') and round_no = 5)
  ) then
    raise exception 'มีผลของนัดรอบสอง/รอบชิงแบบเดิมบันทึกไว้แล้ว จึงไม่เปลี่ยนรูปแบบ (ล้างผลนัดเหล่านั้นก่อน)';
  end if;
end $$;

-- ช่องรอบสองมีได้ถึงที่ 6 และกำหนดอันดับเองได้ถึงที่ 6
alter table public.matches drop constraint if exists matches_slot_a_check;
alter table public.matches drop constraint if exists matches_slot_b_check;
alter table public.matches add constraint matches_slot_a_check check (slot_a ~ '^([1-9]|[ABCXY][1-6])$');
alter table public.matches add constraint matches_slot_b_check check (slot_b ~ '^([1-9]|[ABCXY][1-6])$');
alter table public.rank_overrides drop constraint if exists rank_overrides_manual_rank_check;
alter table public.rank_overrides add constraint rank_overrides_manual_rank_check check (manual_rank between 1 and 6);

-- ลบนัดรอบสอง/รอบชิงแบบเดิม (ยังไม่มีผล) และอันดับที่กำหนดเองของสาย X/Y เดิม
delete from public.matches
where match_no >= 10
  and not (stage = 'group2' and slot_a ~ '^[0-9]$')
  and not (stage in ('final', 'third') and round_no = 5);
delete from public.matches where match_no > 14;
delete from public.rank_overrides where group_code = 'Y';

insert into public.matches (match_no, round_no, stage, group_code, slot_a, slot_b, target_points) values
  (10, 4, 'group2', 'X', '2',  '7',  11),
  (11, 4, 'group2', 'X', '3',  '6',  11),
  (12, 4, 'group2', 'X', '8',  '5',  11),
  (13, 5, 'final',  null, 'X1', 'X2', 13),
  (14, 5, 'third',  null, 'X3', 'X4', 11)
on conflict (match_no) do nothing;

-- ป้าย "ผ่านเข้ารอบ": รอบแรก ที่ 1-2 / รอบสอง ที่ 1-4
create or replace view public.standings_view
with (security_invoker = true) as
with s1 as (
  select * from public._rank_slots('group1')
),
m1 as (
  select coalesce(jsonb_object_agg(s1.group_code || s1.place, s1.team_no)
                    filter (where s1.resolved), '{}'::jsonb) as map
  from s1
),
s2 as (
  select r.* from m1 cross join lateral public._rank_slots('group2', m1.map) r
),
all_rows as (
  select * from s1
  union all
  select * from s2
)
select a.stage,
       a.group_code,
       a.slot,
       a.team_no,
       a.played,
       a.wins,
       a.losses,
       a.points_for,
       a.points_against,
       a.point_diff,
       a.manual_rank,
       a.place,
       a.rank_display,
       a.tied,
       a.tie_unresolved,
       a.group_complete,
       a.resolved,
       (a.resolved and a.place <= case when a.stage = 'group1' then 2 else 4 end) as qualified
from all_rows a
order by a.stage, a.group_code, a.place;

commit;

-- ตรวจผล: ต้องได้ 14 นัด นัด 10-12 สถานะ ready (หรือ done ถ้ากรอกแล้ว) นัด 13-14 waiting
select match_no, round_no, stage, team_a, team_b, target_points, status
from public.matches_view order by match_no;
