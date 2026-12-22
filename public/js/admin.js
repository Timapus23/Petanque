import {
  isConfigured, createClient, createLiveStore, fmtTime, fmtDateTime, teamName, teamMembers,
  slotLabel, stageLabel, roundTitle, esc, icon, statusPill, teamDot, matchCard, membersHtml,
} from './common.js';

const main = document.getElementById('main');
const conn = document.getElementById('conn');
const tabbar = document.getElementById('tabbar');
const logoutSlot = document.getElementById('logout-slot');
const sheetRoot = document.getElementById('sheet-root');
const toastRoot = document.getElementById('toast-root');
document.getElementById('brand-mark').innerHTML = icon('ball');

const sb = createClient({ persistSession: true });

const ui = {
  tab: 'scores',
  filter: 'todo',
  session: null,
  store: null,
  adminEmails: new Map(),
  sheet: null, // { matchId, a, b, openedAt }
};

// ---------------------------------------------------------------------
// เครื่องมือเล็ก ๆ
// ---------------------------------------------------------------------

let toastTimer;
function toast(message, kind = 'ok') {
  clearTimeout(toastTimer);
  toastRoot.innerHTML = `<div class="toast ${kind === 'error' ? 'error' : ''}">${icon(kind === 'error' ? 'alert' : 'check')}<span>${esc(message)}</span></div>`;
  toastTimer = setTimeout(() => (toastRoot.innerHTML = ''), kind === 'error' ? 6000 : 2500);
}

const dlg = document.getElementById('confirm');
function confirmBox(title, text, yesLabel = 'ยืนยัน') {
  return new Promise((resolve) => {
    document.getElementById('confirm-title').innerHTML = `${icon('alert')}<span>${esc(title)}</span>`;
    document.getElementById('confirm-text').textContent = text;
    document.getElementById('confirm-yes').textContent = yesLabel;
    const done = (v) => {
      dlg.close();
      resolve(v);
    };
    document.getElementById('confirm-yes').onclick = () => done(true);
    document.getElementById('confirm-no').onclick = () => done(false);
    dlg.oncancel = () => resolve(false);
    dlg.showModal();
  });
}

function thaiError(error) {
  const msg = error?.message || String(error || '');
  if (/Invalid login credentials/i.test(msg)) return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
  if (/Email not confirmed/i.test(msg)) return 'บัญชียังไม่ได้ยืนยันอีเมล (ให้ติ๊ก Auto Confirm ตอนสร้างผู้ใช้)';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'เชื่อมต่อไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่';
  if (/matches_score_not_draw/.test(msg)) return 'คะแนนเท่ากันไม่ได้ ต้องมีผู้ชนะ';
  if (/matches_score_range/.test(msg)) return 'คะแนนต้องอยู่ระหว่าง 0 ถึง 13';
  if (/permission denied|row-level security/i.test(msg)) return 'ไม่มีสิทธิ์บันทึก (บัญชีนี้ไม่ใช่แอดมิน)';
  if (/JWT expired/i.test(msg)) return 'การล็อกอินหมดอายุ กรุณาเข้าสู่ระบบใหม่';
  return msg;
}

function whoEdited(m) {
  if (!m.updated_at) return '';
  const who = m.updated_by ? ui.adminEmails.get(m.updated_by) || 'แอดมินที่ถูกลบแล้ว' : 'ระบบ (SQL Editor)';
  return `แก้ล่าสุดโดย ${who} เมื่อ ${fmtDateTime(m.updated_at)}`;
}

// ---------------------------------------------------------------------
// ล็อกอิน / ตรวจสิทธิ์
// ---------------------------------------------------------------------

function renderLogin(errorText = '') {
  tabbar.hidden = true;
  logoutSlot.innerHTML = '';
  conn.innerHTML = '';
  main.innerHTML = `
    <section class="card login-card">
      <h1>เข้าสู่ระบบกรรมการ</h1>
      <p class="muted">สำหรับกรอกคะแนนการแข่งขันเปตองสัมพันธ์</p>
      <form class="form" id="login-form" novalidate>
        <div class="field">
          <label for="email">อีเมล</label>
          <input class="input" id="email" name="email" type="email" autocomplete="username" inputmode="email" required>
        </div>
        <div class="field">
          <label for="password">รหัสผ่าน</label>
          <input class="input" id="password" name="password" type="password" autocomplete="current-password" required>
        </div>
        <p class="form-error" id="login-error" role="alert">${esc(errorText)}</p>
        <button class="btn btn-accent" type="submit" id="login-btn">${icon('lock')}เข้าสู่ระบบ</button>
      </form>
      <p class="hint">ระบบจะจำการล็อกอินไว้ในเครื่องนี้ จนกว่าจะกด "ออกจากระบบ"</p>
    </section>`;
  const form = document.getElementById('login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    const password = form.password.value;
    const errEl = document.getElementById('login-error');
    if (!email || !password) {
      errEl.textContent = 'กรุณากรอกอีเมลและรหัสผ่าน';
      return;
    }
    const btn = document.getElementById('login-btn');
    btn.disabled = true;
    errEl.textContent = '';
    const { error } = await sb.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    if (error) errEl.textContent = thaiError(error);
  });
}

function logoutButton() {
  logoutSlot.innerHTML = `<button class="icon-btn" type="button" id="logout-top" aria-label="ออกจากระบบ" title="ออกจากระบบ">${icon('logout')}</button>`;
  document.getElementById('logout-top').onclick = logout;
}

async function logout() {
  const ok = await confirmBox('ออกจากระบบ', 'ต้องการออกจากระบบบนเครื่องนี้หรือไม่', 'ออกจากระบบ');
  if (!ok) return;
  // scope 'local': ออกเฉพาะเครื่องนี้ ค่าเริ่มต้นของ supabase-js ('global') จะเตะทุกเครื่องที่ใช้บัญชีเดียวกันออกด้วย
  await sb.auth.signOut({ scope: 'local' });
  location.reload();
}

let started = false;
let checking = null; // กันไม่ให้ตรวจสิทธิ์ซ้อนกันเมื่อ supabase-js ส่งหลายเหตุการณ์ติดกัน
function onSession(session) {
  ui.session = session;
  if (!session) {
    renderLogin();
    return;
  }
  if (started || checking) return;
  checking = startAdmin(session).finally(() => (checking = null));
}

async function startAdmin(session) {
  logoutButton();
  main.innerHTML = '<p class="loading">กำลังตรวจสอบสิทธิ์…</p>';

  const { data, error } = await sb.from('admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (error) {
    main.innerHTML = `
      <section class="card empty-state">
        ${icon('alert', 'icon-xl')}
        <p>ตรวจสอบสิทธิ์ไม่สำเร็จ</p>
        <p class="muted">${esc(thaiError(error))}</p>
        <button class="btn btn-accent" type="button" id="retry-check">${icon('refresh')}ลองใหม่</button>
      </section>`;
    document.getElementById('retry-check').onclick = () => location.reload();
    return;
  }
  if (!data) {
    main.innerHTML = `
      <section class="card empty-state">
        ${icon('lock', 'icon-xl')}
        <h1 class="page-title">ไม่มีสิทธิ์กรอกคะแนน</h1>
        <p class="muted">บัญชี ${esc(session.user.email)} ยังไม่ได้อยู่ในรายชื่อแอดมิน<br>ติดต่อผู้ดูแลระบบให้เพิ่มบัญชีนี้ในตาราง admins</p>
        <p><button class="btn" type="button" id="logout-deny">${icon('logout')}ออกจากระบบ</button></p>
      </section>`;
    document.getElementById('logout-deny').onclick = logout;
    return;
  }

  started = true;
  const admins = await sb.from('admins').select('user_id,email');
  for (const a of admins.data || []) ui.adminEmails.set(a.user_id, a.email || 'ไม่ทราบอีเมล');

  ui.store = createLiveStore(sb, {
    jitter: false,
    onData: () => {
      renderApp();
      refreshSheetNotice();
    },
    onStatus: (st) => (conn.innerHTML = statusPill(st)),
  });
  ui.store.start();
}

// ---------------------------------------------------------------------
// โครงหน้าแอดมิน
// ---------------------------------------------------------------------

function pendingTies(s) {
  const groups = new Set();
  for (const r of s.standings) if (r.tie_unresolved) groups.add(r.group_code);
  return groups.size;
}

function renderTabbar(s) {
  const ties = pendingTies(s);
  const tabs = [
    { id: 'scores', label: 'คะแนน', icon: 'edit' },
    { id: 'ties', label: 'อันดับเท่ากัน', icon: 'scale', badge: ties },
    { id: 'settings', label: 'ตั้งค่า', icon: 'sliders' },
  ];
  tabbar.hidden = false;
  tabbar.innerHTML =
    tabs
      .map(
        (t) => `<button type="button" data-tab="${t.id}" ${ui.tab === t.id ? 'aria-current="page"' : ''}>
          ${icon(t.icon)}<span>${t.label}</span>${t.badge ? `<span class="tab-badge">${t.badge}</span>` : ''}</button>`
      )
      .join('') + `<a href="/" target="_blank" rel="noopener">${icon('home')}<span>หน้าผู้ชม</span></a>`;
  for (const b of tabbar.querySelectorAll('button[data-tab]')) {
    b.onclick = () => {
      ui.tab = b.dataset.tab;
      renderApp();
      window.scrollTo(0, 0);
    };
  }
}

function renderApp() {
  const s = ui.store?.state;
  if (!s || !s.settings) return;
  renderTabbar(s);
  const view = { scores: scoresView, ties: tiesView, settings: settingsView }[ui.tab];
  view(s);
}

// ---------------------------------------------------------------------
// แท็บ: กรอกคะแนน
// ---------------------------------------------------------------------

function scoresView(s) {
  const list = ui.filter === 'todo' ? s.matches.filter((m) => m.status !== 'done') : s.matches;
  const rounds = [...new Set(list.map((m) => m.round_no))].sort((a, b) => a - b);
  const ready = s.matches.filter((m) => m.status === 'ready').length;
  const done = s.matches.filter((m) => m.status === 'done').length;

  main.innerHTML = `
    <h1 class="page-title">กรอกคะแนน</h1>
    <p class="page-lead">มีผลแล้ว ${done}/${s.matches.length} นัด · พร้อมกรอก ${ready} นัด · แตะที่นัดเพื่อกรอกหรือแก้ผล</p>
    <div class="quick" role="group" aria-label="ตัวกรอง">
      <button type="button" data-filter="todo" ${ui.filter === 'todo' ? 'class="active" aria-pressed="true"' : 'aria-pressed="false"'}>ยังไม่มีผล</button>
      <button type="button" data-filter="all" ${ui.filter === 'all' ? 'class="active" aria-pressed="true"' : 'aria-pressed="false"'}>ทั้งหมด ${s.matches.length} นัด</button>
    </div>
    ${rounds.length ? '' : `<p class="empty">กรอกผลครบทุกนัดแล้ว · ดูหรือแก้ได้ที่ "ทั้งหมด ${s.matches.length} นัด"</p>`}
    ${rounds
      .map((r) => {
        const ms = list.filter((m) => m.round_no === r);
        return `
        <section class="block">
          <h2 class="section-title"><span class="round-time">${fmtTime(ms[0].scheduled_time)}</span><span>รอบ ${r}</span>
            <span class="section-sub">${roundTitle(r)}</span></h2>
          <div class="match-list">
            ${ms
              .map((m) => {
                const can = m.status !== 'waiting';
                return `
                <div class="admin-match" role="button" tabindex="${can ? 0 : -1}" aria-disabled="${!can}" data-id="${m.id}">
                  ${matchCard(m, s.teams)}
                  <p class="hint">${can ? `<span class="edit-hint">${icon('edit')}${m.status === 'done' ? 'แตะเพื่อแก้ผล' : 'แตะเพื่อกรอกคะแนน'}</span>` : 'ยังไม่รู้ทีม รอผลรอบก่อนหน้า'}
                  ${m.updated_at ? `<br>${esc(whoEdited(m))}` : ''}</p>
                </div>`;
              })
              .join('')}
          </div>
        </section>`;
      })
      .join('')}`;

  for (const b of main.querySelectorAll('[data-filter]')) {
    b.onclick = () => {
      ui.filter = b.dataset.filter;
      renderApp();
    };
  }
  for (const el of main.querySelectorAll('.admin-match')) {
    const open = () => {
      if (el.getAttribute('aria-disabled') === 'true') return;
      openSheet(Number(el.dataset.id));
    };
    el.onclick = open;
    el.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    };
  }
}

// ---------------------------------------------------------------------
// หน้าต่างกรอกคะแนน
// ---------------------------------------------------------------------

function findMatch(id) {
  return ui.store.state.matches.find((m) => m.id === id);
}

function openSheet(id) {
  const m = findMatch(id);
  if (!m || m.status === 'waiting') return;
  ui.sheet = {
    matchId: id,
    a: m.score_a ?? 0,
    b: m.score_b ?? 0,
    openedUpdatedAt: m.updated_at,
    hadResult: m.status === 'done',
  };
  renderSheet();
  document.body.style.overflow = 'hidden';
}

function closeSheet() {
  ui.sheet = null;
  sheetRoot.innerHTML = '';
  document.body.style.overflow = '';
}

function clamp(n) {
  n = Math.round(Number(n));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(13, n));
}

function renderSheet() {
  const sh = ui.sheet;
  if (!sh) return;
  const s = ui.store.state;
  const m = findMatch(sh.matchId);
  const ta = s.teams.get(m.team_a);
  const tb = s.teams.get(m.team_b);

  const side = (key, team) => `
    <section class="card score-team">
      <div class="score-team-head">
        ${teamDot(team, 'lg')}
        <div><h3>${teamName(team.team_no)}</h3><div class="side-members">${membersHtml(team)}</div></div>
      </div>
      <div class="score-row">
        <button type="button" class="score-btn minus" data-key="${key}" data-step="-1" aria-label="ลดคะแนน ${teamName(team.team_no)}">${icon('minus')}</button>
        <input class="score-input" id="score-${key}" type="number" inputmode="numeric" min="0" max="13" value="${sh[key]}" aria-label="คะแนน ${teamName(team.team_no)}">
        <button type="button" class="score-btn plus" data-key="${key}" data-step="1" aria-label="เพิ่มคะแนน ${teamName(team.team_no)}">${icon('plus')}</button>
      </div>
      <div class="quick">
        <button type="button" data-key="${key}" data-set="0">0</button>
        <button type="button" data-key="${key}" data-set="${m.target_points}">${m.target_points} (ชนะ)</button>
      </div>
    </section>`;

  sheetRoot.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-inner">
        <div class="sheet-head">
          <button type="button" class="icon-btn" id="sheet-close" aria-label="ปิด">${icon('back')}</button>
          <h2 id="sheet-title">นัด ${m.match_no} · ${esc(stageLabel(m))}</h2>
        </div>
        <p class="sheet-meta">${roundTitle(m.round_no)} · ${fmtTime(m.scheduled_time)} · เกม ${m.target_points} แต้ม</p>
        <div id="sheet-notice"></div>
        ${side('a', ta)}
        ${side('b', tb)}
        <p class="form-error" id="sheet-error" role="alert"></p>
        <div class="sheet-actions">
          <button type="button" class="btn btn-accent" id="sheet-save">${icon('check')}บันทึกผล</button>
          ${sh.hadResult ? `<button type="button" class="btn btn-danger" id="sheet-clear">ล้างผลนัดนี้ (กลับเป็นรอแข่ง)</button>` : ''}
          <button type="button" class="btn" id="sheet-cancel">ยกเลิก</button>
        </div>
        <p class="audit" id="sheet-audit">${m.updated_at ? esc(whoEdited(m)) : 'ยังไม่เคยบันทึกผล'}</p>
      </div>
    </div>`;

  const sync = () => {
    document.getElementById('score-a').value = sh.a;
    document.getElementById('score-b').value = sh.b;
    document.getElementById('sheet-error').textContent = '';
  };
  for (const b of sheetRoot.querySelectorAll('[data-step]')) {
    b.onclick = () => {
      sh[b.dataset.key] = clamp(sh[b.dataset.key] + Number(b.dataset.step));
      sync();
    };
  }
  for (const b of sheetRoot.querySelectorAll('[data-set]')) {
    b.onclick = () => {
      sh[b.dataset.key] = clamp(b.dataset.set);
      sync();
    };
  }
  for (const key of ['a', 'b']) {
    const input = document.getElementById(`score-${key}`);
    input.oninput = () => {
      if (input.value === '') return;
      sh[key] = clamp(input.value);
    };
    input.onblur = sync;
    input.onfocus = () => input.select();
  }
  document.getElementById('sheet-close').onclick = closeSheet;
  document.getElementById('sheet-cancel').onclick = closeSheet;
  document.getElementById('sheet-save').onclick = saveScore;
  const clearBtn = document.getElementById('sheet-clear');
  if (clearBtn) clearBtn.onclick = clearScore;
  refreshSheetNotice();
}

// แจ้งเตือนถ้ามีแอดมินอีกคนแก้นัดนี้ระหว่างที่เปิดหน้าต่างอยู่
function refreshSheetNotice() {
  const sh = ui.sheet;
  const box = document.getElementById('sheet-notice');
  if (!sh || !box) return;
  const m = findMatch(sh.matchId);
  if (m && m.updated_at !== sh.openedUpdatedAt) {
    box.innerHTML = `<div class="banner banner-warn">${icon('alert')}<span>นัดนี้เพิ่งถูกแก้: ${m.status === 'done' ? `${m.score_a} – ${m.score_b}` : 'ล้างผลแล้ว'} (${esc(whoEdited(m))})</span></div>`;
    document.getElementById('sheet-audit').textContent = whoEdited(m);
  }
}

// นัดรอบถัดไปที่ได้รับผลกระทบถ้าแก้ผลนัดนี้
function dependentResults(m) {
  const s = ui.store.state;
  if (m.stage === 'group1') return s.matches.filter((x) => x.stage !== 'group1' && x.status === 'done');
  if (m.stage === 'group2') return s.matches.filter((x) => (x.stage === 'final' || x.stage === 'third') && x.status === 'done');
  return [];
}

async function saveScore() {
  const sh = ui.sheet;
  const m = findMatch(sh.matchId);
  const errEl = document.getElementById('sheet-error');
  const a = clamp(document.getElementById('score-a').value);
  const b = clamp(document.getElementById('score-b').value);
  sh.a = a;
  sh.b = b;

  if (a === b) {
    errEl.textContent = 'คะแนนเท่ากันไม่ได้ ต้องมีผู้ชนะ';
    return;
  }
  const win = Math.max(a, b);
  const winner = a > b ? m.team_a : m.team_b;
  if (win < m.target_points) {
    const ok = await confirmBox(
      'ผู้ชนะยังไม่ถึงแต้มเป้าหมาย',
      `${teamName(winner)} ได้ ${win} แต้ม ยังไม่ถึง ${m.target_points} แต้ม (เช่น หมดเวลา) ต้องการบันทึกผล ${a} – ${b} หรือไม่`,
      'บันทึก'
    );
    if (!ok) return;
  }
  if (sh.hadResult && (m.score_a > m.score_b) !== (a > b) && dependentResults(m).length) {
    const ok = await confirmBox(
      'ผู้ชนะเปลี่ยน',
      'นัดรอบถัดไปมีผลแล้ว การเปลี่ยนผู้ชนะอาจทำให้ทีมที่เข้ารอบเปลี่ยน และผลรอบถัดไปจะถูกนับให้ทีมใหม่ ต้องการบันทึกหรือไม่',
      'บันทึก'
    );
    if (!ok) return;
  }

  const btn = document.getElementById('sheet-save');
  btn.disabled = true;
  const { data, error } = await sb.from('matches').update({ score_a: a, score_b: b }).eq('id', m.id).select('id');
  btn.disabled = false;
  if (error || !data?.length) {
    errEl.textContent = error ? thaiError(error) : 'บันทึกไม่สำเร็จ: ไม่มีสิทธิ์แก้นัดนี้';
    return;
  }
  closeSheet();
  toast(`บันทึกนัด ${m.match_no}: ${a} – ${b} แล้ว`);
  ui.store.load();
}

async function clearScore() {
  const m = findMatch(ui.sheet.matchId);
  const extra = dependentResults(m).length ? ' นัดรอบถัดไปที่มีผลแล้วอาจได้รับผลกระทบ' : '';
  const ok = await confirmBox('ล้างผลนัดนี้', `ผลนัด ${m.match_no} จะกลับเป็น "รอแข่ง"${extra}`, 'ล้างผล');
  if (!ok) return;
  const { data, error } = await sb.from('matches').update({ score_a: null, score_b: null }).eq('id', m.id).select('id');
  if (error || !data?.length) {
    document.getElementById('sheet-error').textContent = error ? thaiError(error) : 'ล้างผลไม่สำเร็จ';
    return;
  }
  closeSheet();
  toast(`ล้างผลนัด ${m.match_no} แล้ว`);
  ui.store.load();
}

// ---------------------------------------------------------------------
// แท็บ: กำหนดอันดับเมื่อคะแนนเท่ากัน
// ---------------------------------------------------------------------

function tieSets(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!r.group_complete || !r.team_no) continue;
    const k = `${r.wins}|${r.points_for}|${r.points_against}`;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  return [...by.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => a.place - b.place));
}

function tiesView(s) {
  const groups = ['A', 'B', 'C', 'X'];
  const cards = [];

  for (const g of groups) {
    const rows = s.standings.filter((r) => r.group_code === g);
    for (const set of tieSets(rows)) {
      const places = set.map((r) => r.place);
      const lo = Math.min(...places), hi = Math.max(...places);
      const options = [];
      for (let p = lo; p <= hi; p++) options.push(p);
      const unresolved = set.some((r) => r.tie_unresolved);
      const slots = new Set(set.map((r) => r.slot));
      const h2h = s.matches.filter(
        (m) => m.group_code === g && m.status === 'done' && slots.has(m.slot_a) && slots.has(m.slot_b)
      );
      const key = `${g}-${set.map((r) => r.team_no).join('-')}`;
      cards.push(`
        <section class="card tie-card" data-group="${g}" data-key="${key}">
          <header class="card-head"><h3>${g === 'X' ? 'อันดับรวมรอบสอง' : `สาย ${g}`}</h3>
            ${unresolved ? '<span class="chip chip-wait">รอกรรมการตัดสิน</span>' : '<span class="chip chip-done">ตัดสินแล้ว</span>'}</header>
          <p class="muted">${set.length} ทีมคะแนนเท่ากันทุกเกณฑ์ (ชนะ ${set[0].wins} · ผลต่าง ${set[0].point_diff} · แต้มได้ ${set[0].points_for}) แย่งอันดับ ${lo}–${hi}</p>
          <div class="h2h">
            <h4>ผลที่ทีมเหล่านี้เจอกัน</h4>
            <ul>${h2h
              .map((m) => `<li>${teamName(m.winner_team)} ชนะ ${teamName(m.loser_team)} ${Math.max(m.score_a, m.score_b)}–${Math.min(m.score_a, m.score_b)}</li>`)
              .join('') || '<li>ไม่มี</li>'}</ul>
          </div>
          ${set
            .map(
              (r) => `
            <div class="tie-row">
              <div>
                <div class="team-cell">${teamDot(s.teams.get(r.team_no))}<strong>${teamName(r.team_no)}</strong></div>
                <div class="tie-stats">ได้ ${r.points_for} · เสีย ${r.points_against}</div>
              </div>
              <select class="select" data-team="${r.team_no}" aria-label="อันดับของ ${teamName(r.team_no)}">
                <option value="">เลือก</option>
                ${options.map((p) => `<option value="${p}" ${r.manual_rank === p ? 'selected' : ''}>ที่ ${p}</option>`).join('')}
              </select>
            </div>`
            )
            .join('')}
          <p class="form-error" data-error></p>
          <div class="sheet-actions">
            <button type="button" class="btn btn-accent" data-save>${icon('check')}บันทึกอันดับ</button>
            ${set.some((r) => r.manual_rank != null) ? '<button type="button" class="btn btn-danger" data-clear>ยกเลิกการกำหนดอันดับ</button>' : ''}
          </div>
        </section>`);
    }
  }

  // อันดับที่กำหนดไว้แต่ตอนนี้ไม่มีคะแนนเท่ากันแล้ว (ไม่มีผล แต่ล้างได้)
  const inTie = new Set();
  for (const g of groups) for (const set of tieSets(s.standings.filter((r) => r.group_code === g))) for (const r of set) inTie.add(`${g}-${r.team_no}`);
  const stale = s.overrides.filter((o) => o.manual_rank != null && !inTie.has(`${o.group_code}-${o.team_no}`));

  main.innerHTML = `
    <h1 class="page-title">อันดับเท่ากัน</h1>
    <p class="page-lead">ใช้เมื่อทีมในสายเดียวกัน ชนะ ผลต่างแต้ม และแต้มได้ เท่ากันทุกอย่าง ให้กรรมการดูผลที่ทีมเหล่านั้นเจอกันแล้วกำหนดอันดับ</p>
    ${cards.join('') || `<section class="card empty-state">${icon('scale', 'icon-xl')}<p>ยังไม่มีกรณีคะแนนเท่ากัน</p><p class="muted">ระบบจะแจ้งที่แท็บนี้เมื่อสายใดแข่งครบแล้วมีคะแนนเท่ากัน</p></section>`}
    ${stale.length
      ? `<section class="card tie-card"><h3>อันดับที่กำหนดค้างไว้</h3>
          <p class="muted">ตอนนี้คะแนนไม่เท่ากันแล้ว จึงไม่มีผลต่ออันดับ ล้างทิ้งได้</p>
          <ul>${stale.map((o) => `<li>สาย ${o.group_code} · ${teamName(o.team_no)} → ที่ ${o.manual_rank}</li>`).join('')}</ul>
          <button type="button" class="btn btn-danger" id="clear-stale">ล้างทั้งหมด</button></section>`
      : ''}`;

  for (const card of main.querySelectorAll('.tie-card[data-group]')) {
    const g = card.dataset.group;
    const selects = [...card.querySelectorAll('select')];
    const err = card.querySelector('[data-error]');
    card.querySelector('[data-save]').onclick = async () => {
      const values = selects.map((sel) => Number(sel.value));
      if (values.some((v) => !v)) {
        err.textContent = 'กรุณาเลือกอันดับให้ครบทุกทีม';
        return;
      }
      if (new Set(values).size !== values.length) {
        err.textContent = 'อันดับซ้ำกัน กรุณาเลือกอันดับไม่ซ้ำ';
        return;
      }
      const rows = selects.map((sel) => ({ group_code: g, team_no: Number(sel.dataset.team), manual_rank: Number(sel.value) }));
      const { error } = await sb.from('rank_overrides').upsert(rows, { onConflict: 'group_code,team_no' });
      if (error) {
        err.textContent = thaiError(error);
        return;
      }
      toast(`บันทึกอันดับสาย ${g} แล้ว`);
      ui.store.load();
    };
    const clear = card.querySelector('[data-clear]');
    if (clear) {
      clear.onclick = async () => {
        const teamsIn = selects.map((sel) => Number(sel.dataset.team));
        const { error } = await sb.from('rank_overrides').update({ manual_rank: null }).eq('group_code', g).in('team_no', teamsIn);
        if (error) {
          err.textContent = thaiError(error);
          return;
        }
        toast(`ยกเลิกการกำหนดอันดับสาย ${g} แล้ว`);
        ui.store.load();
      };
    }
  }
  const clearStale = document.getElementById('clear-stale');
  if (clearStale) {
    clearStale.onclick = async () => {
      for (const o of stale) {
        const { error } = await sb.from('rank_overrides').update({ manual_rank: null }).eq('group_code', o.group_code).eq('team_no', o.team_no);
        if (error) return toast(thaiError(error), 'error');
      }
      toast('ล้างแล้ว');
      ui.store.load();
    };
  }
}

// ---------------------------------------------------------------------
// แท็บ: ตั้งค่าเวลา
// ---------------------------------------------------------------------

function settingsView(s) {
  const st = s.settings;
  // คงค่าที่กำลังพิมพ์ไว้ ถ้าข้อมูลรีเฟรชระหว่างแก้
  const draftStart = document.getElementById('start-time')?.value || st.start_time.slice(0, 5);
  const draftMins = document.getElementById('minutes')?.value || st.minutes_per_round;

  main.innerHTML = `
    <h1 class="page-title">ตั้งค่า</h1>
    <section class="card">
      <h2 class="section-title">เวลาแข่ง</h2>
      <form class="form" id="settings-form">
        <div class="field">
          <label for="start-time">เวลาเริ่มนัดแรก</label>
          <input class="input" id="start-time" type="time" required value="${esc(draftStart)}">
        </div>
        <div class="field">
          <label for="minutes">นาทีต่อรอบ</label>
          <input class="input" id="minutes" type="number" inputmode="numeric" min="5" max="180" required value="${esc(draftMins)}">
        </div>
        <ul class="round-preview" id="round-preview"></ul>
        <p class="form-error" id="settings-error" role="alert"></p>
        <button class="btn btn-accent" type="submit">${icon('check')}บันทึกเวลา</button>
      </form>
      <p class="audit">${st.updated_by ? `แก้ล่าสุดโดย ${esc(ui.adminEmails.get(st.updated_by) || '')} เมื่อ ${fmtDateTime(st.updated_at)}` : ''}</p>
    </section>

    <section class="card" style="margin-top:16px">
      <h2 class="section-title">บัญชี</h2>
      <p>ล็อกอินเป็น <strong>${esc(ui.session.user.email)}</strong></p>
      <button class="btn" type="button" id="logout-bottom">${icon('logout')}ออกจากระบบ</button>
    </section>`;

  const preview = () => {
    const t = document.getElementById('start-time').value || '16:30';
    const mins = Number(document.getElementById('minutes').value) || 30;
    const [h, m] = t.split(':').map(Number);
    const rows = [];
    const lastRound = Math.max(5, ...ui.store.state.matches.map((x) => x.round_no));
    for (let r = 1; r <= lastRound; r++) {
      const total = h * 60 + m + (r - 1) * mins;
      const hh = Math.floor(total / 60) % 24;
      const mm = String(total % 60).padStart(2, '0');
      rows.push(`<li><span>รอบ ${r} · ${roundTitle(r)}</span><strong>${hh}.${mm} น.</strong></li>`);
    }
    document.getElementById('round-preview').innerHTML = rows.join('');
  };
  preview();
  document.getElementById('start-time').oninput = preview;
  document.getElementById('minutes').oninput = preview;
  document.getElementById('logout-bottom').onclick = logout;

  document.getElementById('settings-form').onsubmit = async (e) => {
    e.preventDefault();
    const err = document.getElementById('settings-error');
    const start = document.getElementById('start-time').value;
    const mins = Number(document.getElementById('minutes').value);
    if (!start) {
      err.textContent = 'กรุณาใส่เวลาเริ่ม';
      return;
    }
    if (!Number.isInteger(mins) || mins < 5 || mins > 180) {
      err.textContent = 'นาทีต่อรอบต้องเป็นจำนวนเต็ม 5–180';
      return;
    }
    const { data, error } = await sb
      .from('settings')
      .update({ start_time: start, minutes_per_round: mins })
      .eq('id', 1)
      .select('id');
    if (error || !data?.length) {
      err.textContent = error ? thaiError(error) : 'บันทึกไม่สำเร็จ';
      return;
    }
    toast('บันทึกเวลาแล้ว เวลาทุกนัดเปลี่ยนตาม');
    ui.store.load();
  };
}

// ---------------------------------------------------------------------
// เริ่มทำงาน
// ---------------------------------------------------------------------

if (!isConfigured) {
  main.innerHTML = `
    <section class="card empty-state">
      ${icon('alert', 'icon-xl')}
      <p>ยังไม่ได้ตั้งค่าการเชื่อมต่อฐานข้อมูล</p>
      <p class="muted">ตั้งค่า SUPABASE_URL และ SUPABASE_ANON_KEY แล้ว build ใหม่ (ดู README.md)</p>
    </section>`;
} else {
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      started = false;
      renderLogin();
      return;
    }
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
      // เรียกนอก callback เพื่อไม่ให้ค้าง (ข้อแนะนำของ supabase-js)
      setTimeout(() => onSession(session), 0);
    }
  });
}
