// ตรวจสิทธิ์ผ่าน API จริงของ Supabase (ไม่แก้คะแนนจริง)
//
// ใช้:
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... npm run check-security
// เพิ่มการทดสอบผู้ใช้ที่ล็อกอินแต่ไม่ใช่แอดมิน (สร้างผู้ใช้ทดสอบใน Dashboard ก่อน):
//   TEST_EMAIL=... TEST_PASSWORD=...
// เพิ่มการทดสอบแอดมิน (จะเขียนคะแนนนัดที่ 1 เป็นค่าเดิม ไม่เปลี่ยนผล):
//   ADMIN_EMAIL=... ADMIN_PASSWORD=...
// (อ่านค่าจากไฟล์ .env ได้ด้วย)

import fs from 'node:fs';

if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const key = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || '';
if (!url || !key) {
  console.error('กรุณาตั้งค่า SUPABASE_URL และ SUPABASE_ANON_KEY');
  process.exit(1);
}

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  —  ${detail}`);
}

async function rest(method, pathAndQuery, { token, body } = {}) {
  const res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token || key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data };
}

// สำเร็จก็ต่อเมื่อถูกปฏิเสธ หรือไม่มีแถวไหนถูกแก้/อ่านได้
function denied(r) {
  if (!r.ok) return { pass: true, detail: `ถูกปฏิเสธ (HTTP ${r.status}) ${r.data?.message || ''}`.trim() };
  const n = Array.isArray(r.data) ? r.data.length : 0;
  return { pass: n === 0, detail: `HTTP ${r.status}, มีผล ${n} แถว` };
}

async function signIn(email, password) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error(`ล็อกอิน ${email} ไม่สำเร็จ: ${data.error_description || data.msg || res.status}`);
  }
  return data.access_token;
}

async function attackAs(label, token) {
  let r = await rest('PATCH', 'matches?match_no=eq.1', { token, body: { score_a: 11, score_b: 0 } });
  let d = denied(r);
  record(`${label}: แก้คะแนนนัดที่ 1`, d.pass, d.detail);

  r = await rest('DELETE', 'matches?match_no=eq.1', { token });
  d = denied(r);
  record(`${label}: ลบนัดที่ 1`, d.pass, d.detail);

  r = await rest('PATCH', 'settings?id=eq.1', { token, body: { start_time: '08:00' } });
  d = denied(r);
  record(`${label}: แก้เวลาเริ่ม`, d.pass, d.detail);

  r = await rest('POST', 'rank_overrides', { token, body: { group_code: 'A', team_no: 1, manual_rank: 1 } });
  d = denied(r);
  record(`${label}: กำหนดอันดับเอง`, d.pass, d.detail);

  r = await rest('GET', 'admins?select=*', { token });
  d = denied(r);
  record(`${label}: อ่านตาราง admins`, d.pass, d.detail);

  r = await rest('POST', 'admins', { token, body: { user_id: '00000000-0000-4000-8000-000000000001' } });
  d = denied(r);
  record(`${label}: เพิ่มตัวเองเป็นแอดมิน`, d.pass, d.detail);
}

try {
  const read = await rest('GET', 'matches_view?select=match_no');
  record('ผู้ชม: อ่านตารางแข่ง', read.ok && read.data.length === 14, `HTTP ${read.status}, ${read.data?.length ?? 0} นัด`);

  await attackAs('ไม่ได้ล็อกอิน (anon key)', null);

  if (process.env.TEST_EMAIL && process.env.TEST_PASSWORD) {
    const token = await signIn(process.env.TEST_EMAIL, process.env.TEST_PASSWORD);
    await attackAs('ล็อกอินแต่ไม่ใช่แอดมิน', token);
  } else {
    console.log('ข้าม: ผู้ใช้ที่ไม่ใช่แอดมิน (ตั้ง TEST_EMAIL / TEST_PASSWORD เพื่อทดสอบ)');
  }

  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const token = await signIn(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
    const cur = await rest('GET', 'matches?select=score_a,score_b&match_no=eq.1', { token });
    const { score_a, score_b } = cur.data[0];
    const r = await rest('PATCH', 'matches?match_no=eq.1', { token, body: { score_a, score_b } });
    record('แอดมิน: บันทึกคะแนนได้ (เขียนค่าเดิม)', r.ok && r.data.length === 1, `HTTP ${r.status}`);
    const del = await rest('DELETE', 'matches?match_no=eq.1', { token });
    const d = denied(del);
    record('แอดมิน: ลบนัดไม่ได้', d.pass, d.detail);
  } else {
    console.log('ข้าม: แอดมิน (ตั้ง ADMIN_EMAIL / ADMIN_PASSWORD เพื่อทดสอบ)');
  }
} catch (err) {
  record('การเชื่อมต่อ', false, err.message);
}

const failed = results.filter((r) => !r.pass).length;
console.log(`\nสรุป: ผ่าน ${results.length - failed} / ${results.length}`);
process.exit(failed ? 1 : 0);
