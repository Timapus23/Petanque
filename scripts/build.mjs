// สร้างไฟล์ที่เว็บต้องใช้ก่อน deploy
//   1) public/js/config.js  จาก env SUPABASE_URL และ SUPABASE_ANON_KEY
//   2) public/vendor/supabase.js  คัดลอกจาก node_modules (ไม่ต้องพึ่ง CDN)
//
// ใช้: npm run build
// ถ้ามีไฟล์ .env ในโฟลเดอร์โปรเจกต์ จะอ่านค่าจากไฟล์นั้นด้วย (สำหรับทดสอบในเครื่อง)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');

function loadDotEnv() {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

function fail(message) {
  console.error('\n[build] ผิดพลาด: ' + message + '\n');
  process.exit(1);
}

function decodeJwtRole(key) {
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload.role || null;
  } catch {
    return null;
  }
}

loadDotEnv();

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const key = (
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();
const onHost = Boolean(process.env.VERCEL || process.env.NETLIFY || process.env.CI);
const configFile = path.join(publicDir, 'js', 'config.js');

if (!url || !key) {
  if (onHost) {
    fail('ยังไม่ได้ตั้งค่า SUPABASE_URL และ SUPABASE_ANON_KEY ใน Environment Variables ของโฮสต์');
  }
  if (fs.existsSync(configFile)) {
    console.warn('[build] ไม่พบ env ใช้ public/js/config.js ที่มีอยู่แล้ว');
  } else {
    console.warn('[build] ไม่พบ SUPABASE_URL / SUPABASE_ANON_KEY เว็บจะขึ้นข้อความ "ยังไม่ได้ตั้งค่า"');
    fs.writeFileSync(configFile, 'window.PETANQUE_CONFIG = { supabaseUrl: "", supabaseKey: "" };\n');
  }
} else {
  // กันพลาด: ห้ามใช้ service_role / secret key ในเว็บเด็ดขาด
  if (/^sb_secret_/i.test(key) || decodeJwtRole(key) === 'service_role') {
    fail('คีย์ที่ใส่เป็น service_role / secret key ซึ่งห้ามใส่ในเว็บ ให้ใช้ anon หรือ publishable key แทน');
  }
  if (!/^https?:\/\//.test(url)) {
    fail('SUPABASE_URL ต้องขึ้นต้นด้วย https:// เช่น https://xxxx.supabase.co');
  }
  fs.writeFileSync(
    configFile,
    '// สร้างอัตโนมัติโดย scripts/build.mjs — ข้อมูลนี้เปิดเผยได้ (anon/publishable key)\n' +
      'window.PETANQUE_CONFIG = ' +
      JSON.stringify({ supabaseUrl: url, supabaseKey: key }, null, 2) +
      ';\n'
  );
  console.log('[build] เขียน public/js/config.js แล้ว (' + url + ')');
}

const vendorSrc = path.join(root, 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js');
if (!fs.existsSync(vendorSrc)) {
  fail('ไม่พบ @supabase/supabase-js กรุณารัน npm install ก่อน');
}
fs.mkdirSync(path.join(publicDir, 'vendor'), { recursive: true });
fs.copyFileSync(vendorSrc, path.join(publicDir, 'vendor', 'supabase.js'));
console.log('[build] คัดลอก supabase-js ไปที่ public/vendor/supabase.js แล้ว');
