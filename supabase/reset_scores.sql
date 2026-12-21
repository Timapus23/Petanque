-- =====================================================================
-- ล้างคะแนนทั้งหมด (ใช้หลังทดสอบ ก่อนวันแข่งจริง)
-- รันใน Supabase > SQL Editor
-- ล้าง: คะแนนทุกนัด และอันดับที่กรรมการกำหนดเอง
-- ไม่แตะ: ทีม, คู่แข่ง, การตั้งค่าเวลา, รายชื่อแอดมิน
-- =====================================================================

update public.matches
set score_a = null,
    score_b = null
where score_a is not null or score_b is not null;

-- ล้างข้อมูลผู้แก้ไขล่าสุดด้วย (trigger จะใส่เวลาตอนล้าง จึงล้างซ้ำอีกครั้ง)
alter table public.matches disable trigger matches_before_update;
update public.matches set updated_at = null, updated_by = null;
alter table public.matches enable trigger matches_before_update;

delete from public.rank_overrides;

-- ตรวจผล: ทุกนัดต้องเป็น "ready" (รอบแรก) หรือ "waiting" (รอบถัดไป)
select match_no, round_no, slot_a, slot_b, status
from public.matches_view
order by match_no;
