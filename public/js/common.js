// ส่วนที่ใช้ร่วมกันระหว่างหน้าผู้ชมและหน้าแอดมิน
// - สร้าง Supabase client (ใช้แค่ URL + anon/publishable key)
// - โหลดข้อมูล + subscribe Realtime + ดึงข้อมูลใหม่ทุก 30 วินาทีเมื่อการเชื่อมต่อหลุด
// - ฟังก์ชันจัดรูปแบบภาษาไทย และไอคอน SVG แบบเส้น

const cfg = window.PETANQUE_CONFIG || {};
export const isConfigured = Boolean(cfg.supabaseUrl && cfg.supabaseKey && window.supabase);

export function createClient({ persistSession }) {
  if (!isConfigured) return null;
  return window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: {
      persistSession,
      autoRefreshToken: persistSession,
      detectSessionInUrl: false,
      storageKey: 'petanque-admin-auth',
    },
    realtime: { params: { eventsPerSecond: 5 } },
  });
}

// ---------------------------------------------------------------------
// ข้อมูลสด
// ---------------------------------------------------------------------

const POLL_MS = 30000;

export function createLiveStore(sb, { onData, onStatus, jitter = true }) {
  const state = {
    settings: null,
    teams: new Map(),
    matches: [],
    standings: [],
    finals: [],
    overrides: [],
    loadedAt: null,
  };
  let status = 'connecting';
  let pollTimer = null;
  let refreshTimer = null;
  let loading = null;
  let channel = null;

  function setStatus(next) {
    if (next === status) return;
    status = next;
    onStatus?.(status);
  }

  async function load() {
    if (loading) return loading;
    loading = (async () => {
      try {
        const [settings, teams, matches, standings, finals, overrides] = await Promise.all([
          sb.from('settings').select('*').eq('id', 1).single(),
          sb.from('teams').select('*').order('team_no'),
          sb.from('matches_view').select('*').order('match_no'),
          sb.from('standings_view').select('*'),
          sb.from('final_results_view').select('*'),
          sb.from('rank_overrides').select('*'),
        ]);
        const err = [settings, teams, matches, standings, finals, overrides].find((r) => r.error);
        if (err) throw err.error;
        state.settings = settings.data;
        state.teams = new Map(teams.data.map((t) => [t.team_no, t]));
        state.matches = matches.data;
        state.standings = standings.data;
        state.finals = finals.data;
        state.overrides = overrides.data;
        state.loadedAt = new Date();
        onData?.(state);
        return true;
      } catch (e) {
        console.warn('โหลดข้อมูลไม่สำเร็จ', e);
        setStatus('connecting');
        startPolling();
        return false;
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  // ผู้ชมจำนวนมากได้รับเหตุการณ์พร้อมกัน จึงหน่วงเวลาแบบสุ่มเล็กน้อยเพื่อไม่ให้ยิงฐานข้อมูลพร้อมกัน
  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    const delay = jitter ? 150 + Math.random() * 900 : 100;
    refreshTimer = setTimeout(load, delay);
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(load, POLL_MS);
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  function subscribe() {
    channel = sb
      .channel(`petanque-live-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rank_overrides' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, scheduleRefresh)
      .subscribe((s) => {
        if (s === 'SUBSCRIBED') {
          setStatus('online');
          stopPolling();
          load(); // ดึงสิ่งที่อาจพลาดไประหว่างหลุด
        } else {
          // CHANNEL_ERROR / TIMED_OUT / CLOSED -> ใช้การดึงข้อมูลทุก 30 วินาทีแทน
          setStatus('connecting');
          startPolling();
        }
      });
  }

  function start() {
    onStatus?.(status);
    startPolling();
    load();
    subscribe();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') load();
    });
    window.addEventListener('online', load);
    window.addEventListener('offline', () => {
      setStatus('connecting');
      startPolling();
    });
  }

  return { state, start, load, get status() { return status; } };
}

// ---------------------------------------------------------------------
// จัดรูปแบบภาษาไทย
// ---------------------------------------------------------------------

const TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const TH_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
];

export function fmtThaiDate(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `วัน${TH_DAYS[dow]}ที่ ${d} ${TH_MONTHS[m - 1]} ${y + 543}`;
}

// '16:30:00' -> '16.30 น.'
export function fmtTime(t, suffix = true) {
  if (!t) return '';
  const [h, m] = t.split(':');
  return `${Number(h)}.${m}${suffix ? ' น.' : ''}`;
}

// เวลาแบบ 24 ชม. ตามเวลาไทย จาก timestamp
export function fmtClock(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const s = d.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Bangkok',
  });
  return s.replace(':', '.') + ' น.';
}

export function fmtDateTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const day = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' });
  return `${day} ${fmtClock(ts)}`;
}

// เวลาเริ่มของรอบ (ตามเวลาไทย) เป็น Date
export function roundStartDate(settings, timeStr) {
  if (!settings || !timeStr) return null;
  return new Date(`${settings.event_date}T${timeStr.slice(0, 5)}:00+07:00`);
}

export function teamName(no) {
  return `ทีม ${no}`;
}

export function teamMembers(team) {
  if (!team) return '';
  return [team.member1, team.member2, team.member3].join(' · ');
}

// รายชื่อสมาชิกแบบ HTML ที่ไม่ตัดกลางชื่อ
export function membersHtml(team) {
  if (!team) return '';
  return [team.member1, team.member2, team.member3]
    .map((n) => `<span class="nb">${esc(n)}</span>`)
    .join(' · ');
}

export function slotLabel(slot) {
  if (/^\d+$/.test(slot)) return teamName(slot);
  if (slot[0] === 'X') return `ที่ ${slot[1]} รอบสอง`;
  return `ที่ ${slot[1]} สาย ${slot[0]}`;
}

export function stageLabel(m) {
  switch (m.stage) {
    case 'group1':
      return `รอบแรก · สาย ${m.group_code}`;
    case 'group2':
      return 'รอบสอง · จับสลาก';
    case 'final':
      return 'ชิงชนะเลิศ';
    case 'third':
      return 'ชิงอันดับ 3';
    default:
      return '';
  }
}

export function roundTitle(roundNo) {
  if (roundNo <= 3) return `รอบแรก · นัดชุดที่ ${roundNo}`;
  if (roundNo === 4) return 'รอบสอง · จับสลาก';
  return 'รอบชิง';
}

export const PLACE_LABELS = { 1: 'ชนะเลิศ', 2: 'รองชนะเลิศ', 3: 'อันดับ 3', 4: 'อันดับ 4' };

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// สีตัวอักษรบนวงกลมสีทีม: เลือกเขียวเข้มหรือครีม ตัวที่ตัดกับสีทีมมากกว่า (WCAG contrast ratio)
const INK_DARK = '#10261B';
const INK_LIGHT = '#F6F1E4';
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export function inkFor(hex) {
  if (!hex) return INK_LIGHT;
  return contrast(hex, INK_DARK) >= contrast(hex, INK_LIGHT) ? INK_DARK : INK_LIGHT;
}

// ---------------------------------------------------------------------
// ไอคอน SVG แบบเส้น
// ---------------------------------------------------------------------

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  podium: '<path d="M2.5 21h19"/><path d="M9 21V8h6v13"/><path d="M3 21v-8h6M15 15h6v6"/>',
  bracket: '<circle cx="5" cy="6" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="12" r="2.5"/><path d="M7.5 6H12v12H7.5M12 12h4.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M15.5 4.7a3.5 3.5 0 0 1 0 6.6M17.5 14.8c2 .8 3.3 2.5 3.8 5.2"/>',
  trophy: '<path d="M8 3.5h8V9a4 4 0 0 1-8 0V3.5z"/><path d="M8 5.5H4.5a3.5 3.5 0 0 0 3.8 5M16 5.5h3.5a3.5 3.5 0 0 1-3.8 5"/><path d="M12 13v4M8.5 21h7M9.5 17h5v4h-5z"/>',
  medal: '<circle cx="12" cy="15" r="5.5"/><path d="M8.5 10.7 5.5 3h4l2.5 6M15.5 10.7 18.5 3h-4L12 9"/><path d="M12 12.8v4.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="M4.2 8.5c4.2 1.6 11.4 1.6 15.6 0M4.2 15.5c4.2-1.6 11.4-1.6 15.6 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  scale: '<path d="M12 4v16M7 20h10"/><path d="M5 7h14"/><path d="M5 7l-3 7a3.5 3.5 0 0 0 6 0L5 7zM19 7l-3 7a3.5 3.5 0 0 0 6 0l-3-7z"/>',
  alert: '<path d="M12 3.5 2.5 20h19L12 3.5z"/><path d="M12 10v4.5M12 17.5v.01"/>',
  check: '<path d="M4.5 12.5l5 5L19.5 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>',
  live: '<circle cx="12" cy="12" r="2.5"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16"/><path d="M20 20v-4h-4"/>',
};

export function icon(name, cls = '') {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

export function iconPaths(name) {
  return ICONS[name] || '';
}

// ---------------------------------------------------------------------
// องค์ประกอบที่ใช้ซ้ำ
// ---------------------------------------------------------------------

export function statusPill(status) {
  return status === 'online'
    ? `<span class="pill pill-online" role="status"><span class="dot"></span>ออนไลน์</span>`
    : `<span class="pill pill-connecting" role="status"><span class="dot"></span>กำลังเชื่อมต่อ</span>`;
}

export function teamDot(team, size = '') {
  if (!team) return `<span class="team-dot empty ${size}" aria-hidden="true"></span>`;
  return `<span class="team-dot ${size}" style="--c:${team.color};--ink:${inkFor(team.color)}" aria-hidden="true">${team.team_no}</span>`;
}

// การ์ดแสดงหนึ่งนัด
export function matchCard(m, teams, { compact = false, showStatus = true } = {}) {
  const side = (slot, teamNo, score, isWinner, hasResult) => {
    const team = teamNo ? teams.get(teamNo) : null;
    const name = team ? teamName(team.team_no) : `รอ: ${slotLabel(slot)}`;
    const cls = ['side', isWinner ? 'win' : '', hasResult && !isWinner ? 'lose' : '', team ? '' : 'pending']
      .filter(Boolean)
      .join(' ');
    return `
      <div class="${cls}">
        ${teamDot(team)}
        <div class="side-name">
          <div class="side-title">${esc(name)}${isWinner ? ` <span class="win-tag">${icon('check')}ชนะ</span>` : ''}</div>
          ${team && !compact ? `<div class="side-members">${membersHtml(team)}</div>` : ''}
        </div>
        <div class="side-score">${hasResult ? score : ''}</div>
      </div>`;
  };
  const done = m.status === 'done';
  const chip = done
    ? `<span class="chip chip-done">จบแล้ว</span>`
    : m.status === 'ready'
      ? `<span class="chip chip-wait">รอแข่ง</span>`
      : `<span class="chip chip-muted">รอทีม</span>`;
  const special = m.stage === 'final' ? ' match-final' : '';
  return `
    <article class="match${special}" data-match="${m.id}">
      <header class="match-head">
        <span class="match-meta">นัด ${m.match_no} · ${esc(stageLabel(m))} · ${fmtTime(m.scheduled_time)}</span>
        ${showStatus ? chip : ''}
      </header>
      ${side(m.slot_a, m.team_a, m.score_a, done && m.winner_team === m.team_a, done)}
      ${side(m.slot_b, m.team_b, m.score_b, done && m.winner_team === m.team_b, done)}
      ${!done ? `<div class="match-foot">${m.status === 'ready' ? 'รอแข่ง' : 'รอผลรอบก่อนหน้า'} · ${m.target_points} แต้ม</div>` : ''}
    </article>`;
}
