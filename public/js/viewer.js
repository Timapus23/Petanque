import {
  isConfigured, createClient, createLiveStore, fmtThaiDate, fmtTime, fmtClock, roundStartDate,
  teamName, teamMembers, slotLabel, roundTitle, esc, icon, iconPaths, statusPill, teamDot,
  matchCard, inkFor, PLACE_LABELS, membersHtml,
} from './common.js';

const main = document.getElementById('main');
const conn = document.getElementById('conn');
const tabbar = document.getElementById('tabbar');
document.getElementById('brand-mark').innerHTML = icon('ball');

const ROUTES = [
  { id: 'home', label: 'หน้าแรก', icon: 'home', title: 'หน้าแรก' },
  { id: 'schedule', label: 'ตาราง', icon: 'calendar', title: 'ตารางแข่ง' },
  { id: 'standings', label: 'อันดับ', icon: 'podium', title: 'ตารางคะแนน' },
  { id: 'bracket', label: 'ผัง', icon: 'bracket', title: 'ผังการแข่งขัน' },
  { id: 'teams', label: 'ทีม', icon: 'users', title: 'รายชื่อทีม' },
  { id: 'results', label: 'สรุปผล', icon: 'trophy', title: 'สรุปผล' },
];

tabbar.innerHTML = ROUTES.map(
  (r) => `<a href="#${r.id}" data-route="${r.id}">${icon(r.icon)}<span>${r.label}</span></a>`
).join('');

function currentRoute() {
  const id = location.hash.replace('#', '');
  return ROUTES.find((r) => r.id === id) || ROUTES[0];
}

let state = null;

function render() {
  const route = currentRoute();
  for (const a of tabbar.querySelectorAll('a')) {
    a.toggleAttribute('aria-current', a.dataset.route === route.id);
    if (a.dataset.route === route.id) a.setAttribute('aria-current', 'page');
  }
  document.title = `${route.title} · เปตองสัมพันธ์`;
  if (!state || !state.settings) return;
  const view = { home, schedule, standings, bracket, teams: teamsPage, results }[route.id];
  main.innerHTML = view(state) + footer(state);
}

function footer(s) {
  return `<p class="updated">อัปเดตล่าสุด ${fmtClock(s.loadedAt)}</p>`;
}

// ---------------------------------------------------------------------
// หน้าหลัก
// ---------------------------------------------------------------------

function hero(s) {
  const st = s.settings;
  return `
    <section class="hero">
      <p class="hero-kicker">${esc(st.organizer)}</p>
      <h1 class="hero-title">${esc(st.event_name)}</h1>
      <ul class="hero-info">
        <li>${icon('calendar')}<span>${fmtThaiDate(st.event_date)}</span></li>
        <li>${icon('clock')}<span>เริ่ม ${fmtTime(st.start_time)}</span></li>
        <li>${icon('pin')}<span>${esc(st.venue)}</span></li>
      </ul>
    </section>`;
}

function home(s) {
  const pending = s.matches.filter((m) => m.status !== 'done');
  let live = '';

  if (!pending.length) {
    const champ = s.finals.find((f) => f.place === 1);
    const team = champ && s.teams.get(champ.team_no);
    live = `
      <section class="card champion-banner">
        <div class="champion-icon">${icon('trophy')}</div>
        <div>
          <p class="eyebrow">จบการแข่งขันแล้ว · ชนะเลิศ</p>
          <h2>${team ? teamName(team.team_no) : ''}</h2>
          <p class="muted">${membersHtml(team)}</p>
          <a class="btn btn-accent" href="#results">ดูสรุปผลทั้งหมด</a>
        </div>
      </section>`;
  } else {
    const cur = Math.min(...pending.map((m) => m.round_no));
    const curMatches = s.matches.filter((m) => m.round_no === cur && m.status !== 'done');
    const start = roundStartDate(s.settings, curMatches[0].scheduled_time);
    const isLive = start && Date.now() >= start.getTime();
    const nextMatches = s.matches.filter((m) => m.round_no === cur + 1);

    live += `
      <section class="block">
        <h2 class="section-title">
          ${isLive ? `<span class="live-badge">${icon('live')}กำลังแข่ง</span>` : 'นัดถัดไป'}
          <span class="section-sub">${roundTitle(cur)} · ${fmtTime(curMatches[0].scheduled_time)}</span>
        </h2>
        <div class="match-list">${curMatches.map((m) => matchCard(m, s.teams)).join('')}</div>
      </section>`;
    if (isLive && nextMatches.length) {
      live += `
        <section class="block">
          <h2 class="section-title">นัดถัดไป
            <span class="section-sub">${roundTitle(cur + 1)} · ${fmtTime(nextMatches[0].scheduled_time)}</span>
          </h2>
          <div class="match-list">${nextMatches.map((m) => matchCard(m, s.teams, { compact: true })).join('')}</div>
        </section>`;
    }
  }

  const recent = s.matches
    .filter((m) => m.status === 'done')
    .sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0) || b.match_no - a.match_no)
    .slice(0, 6);

  const recentHtml = recent.length
    ? `<div class="match-list">${recent.map((m) => matchCard(m, s.teams, { compact: true, showStatus: false })).join('')}</div>`
    : `<p class="empty">ยังไม่มีผลการแข่งขัน</p>`;

  return `
    ${hero(s)}
    ${live}
    <section class="block">
      <h2 class="section-title">ผลล่าสุด</h2>
      ${recentHtml}
    </section>`;
}

// ---------------------------------------------------------------------
// ตารางแข่ง
// ---------------------------------------------------------------------

function schedule(s) {
  const rounds = [...new Set(s.matches.map((m) => m.round_no))].sort((a, b) => a - b);
  const done = s.matches.filter((m) => m.status === 'done').length;
  return `
    <h1 class="page-title">ตารางแข่ง</h1>
    <p class="page-lead">ทั้งหมด ${s.matches.length} นัด · มีผลแล้ว ${done} นัด · เกมละ 11 แต้ม (ชิงชนะเลิศ 13 แต้ม)</p>
    ${rounds
      .map((r) => {
        const ms = s.matches.filter((m) => m.round_no === r);
        return `
        <section class="block">
          <h2 class="section-title">
            <span class="round-time">${fmtTime(ms[0].scheduled_time)}</span>
            <span>รอบ ${r}</span>
            <span class="section-sub">${roundTitle(r)}</span>
          </h2>
          <div class="match-list">${ms.map((m) => matchCard(m, s.teams)).join('')}</div>
        </section>`;
      })
      .join('')}`;
}

// ---------------------------------------------------------------------
// ตารางคะแนน
// ---------------------------------------------------------------------

const GROUP_NOTES = {
  A: 'ที่ 1 ไปสาย X · ที่ 2 ไปสาย Y',
  B: 'ที่ 1 ไปสาย Y · ที่ 2 ไปสาย X',
  C: 'ที่ 1 ไปสาย X · ที่ 2 ไปสาย Y',
  X: 'ที่ 1 เข้าชิงชนะเลิศ · ที่ 2 ชิงอันดับ 3',
  Y: 'ที่ 1 เข้าชิงชนะเลิศ · ที่ 2 ชิงอันดับ 3',
};

function signed(n) {
  if (n > 0) return `+${n}`;
  if (n < 0) return `\u2212${Math.abs(n)}`;
  return '0';
}

function groupTable(s, code) {
  const rows = s.standings.filter((r) => r.group_code === code).sort((a, b) => a.place - b.place);
  const ms = s.matches.filter((m) => m.group_code === code);
  const played = ms.filter((m) => m.status === 'done').length;
  const complete = rows[0]?.group_complete;
  const unresolved = rows.some((r) => r.tie_unresolved);
  const judged = !unresolved && rows.some((r) => r.tied);
  const chip = complete
    ? `<span class="chip chip-done">จบสายแล้ว</span>`
    : `<span class="chip chip-muted">แข่งแล้ว ${played}/${ms.length} นัด</span>`;

  return `
    <section class="card group-card" id="group-${code}">
      <header class="card-head">
        <h3>สาย ${code}</h3>
        ${chip}
      </header>
      ${unresolved ? `<div class="banner banner-warn" role="alert">${icon('alert')}<span>คะแนนเท่ากัน รอกรรมการตัดสิน</span></div>` : ''}
      ${judged ? `<div class="banner banner-info">${icon('scale')}<span>อันดับที่คะแนนเท่ากัน กรรมการตัดสินแล้ว</span></div>` : ''}
      <div class="table-wrap">
        <table class="standings">
          <thead>
            <tr>
              <th scope="col" class="c-rank">#</th>
              <th scope="col" class="c-team">ทีม</th>
              <th scope="col">แข่ง</th>
              <th scope="col">ชนะ</th>
              <th scope="col">แพ้</th>
              <th scope="col">ได้</th>
              <th scope="col">เสีย</th>
              <th scope="col">+/−</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                const team = r.team_no ? s.teams.get(r.team_no) : null;
                const cls = [r.qualified ? 'qualified' : '', r.tie_unresolved ? 'tie' : ''].join(' ');
                return `
                <tr class="${cls}">
                  <td class="c-rank">${r.rank_display}${r.tie_unresolved ? '=' : ''}</td>
                  <th scope="row" class="c-team">
                    <span class="team-cell">${teamDot(team, 'sm')}<span>${team ? teamName(team.team_no) : `รอ: ${slotLabel(r.slot)}`}</span></span>
                  </th>
                  <td>${r.played}</td>
                  <td>${r.wins}</td>
                  <td>${r.losses}</td>
                  <td>${r.points_for}</td>
                  <td>${r.points_against}</td>
                  <td class="c-diff">${signed(r.point_diff)}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      <p class="card-note">${GROUP_NOTES[code]}</p>
    </section>`;
}

function standings(s) {
  return `
    <h1 class="page-title">ตารางคะแนน</h1>
    <p class="page-lead">เรียงตาม จำนวนชนะ › ผลต่างแต้ม › แต้มได้ · <span class="legend-q">แถบส้ม</span> = ผ่านเข้ารอบ</p>
    <section class="block">
      <h2 class="section-title">รอบแรก</h2>
      <div class="group-grid">${['A', 'B', 'C'].map((g) => groupTable(s, g)).join('')}</div>
    </section>
    <section class="block">
      <h2 class="section-title">รอบสอง</h2>
      <div class="group-grid">${['X', 'Y'].map((g) => groupTable(s, g)).join('')}</div>
    </section>`;
}

// ---------------------------------------------------------------------
// ผังการแข่งขัน (SVG)
// ---------------------------------------------------------------------

function bracket(s) {
  const slotTeam = new Map();
  for (const r of s.standings) if (r.resolved) slotTeam.set(r.group_code + r.place, r.team_no);
  const final = s.matches.find((m) => m.stage === 'final');
  const third = s.matches.find((m) => m.stage === 'third');
  const muted = 'rgba(246,241,228,.35)';
  const lineColor = (teamNo) => (teamNo ? s.teams.get(teamNo).color : muted);

  const circle = (cx, cy, r, teamNo, opts = {}) => {
    const team = teamNo ? s.teams.get(teamNo) : null;
    const fs = opts.fs || Math.round(r * 0.95);
    if (!team) {
      return `<g><circle cx="${cx}" cy="${cy}" r="${r}" class="bk-empty"/>
        <text x="${cx}" y="${cy}" class="bk-q" font-size="${Math.round(fs * 0.85)}">${opts.placeholder || '?'}</text></g>`;
    }
    return `<g><title>${esc(teamName(team.team_no))}: ${esc(teamMembers(team))}</title>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="${team.color}" class="bk-team"/>
      <text x="${cx}" y="${cy}" class="bk-num" font-size="${fs}" fill="${inkFor(team.color)}">${team.team_no}</text></g>`;
  };

  const out = [];
  const groupsTop = [
    { code: 'A', x: 66 },
    { code: 'B', x: 190 },
    { code: 'C', x: 314 },
  ];
  const qx = {};
  // แถวบน: สาย A/B/C
  for (const g of groupsTop) {
    const teamsIn = [...s.teams.values()].filter((t) => t.group_code === g.code).sort((a, b) => a.team_no - b.team_no);
    qx[g.code + '1'] = g.x - 28;
    qx[g.code + '2'] = g.x + 28;
    out.push(`
      <text x="${g.x}" y="22" class="bk-label">สาย ${g.code}</text>
      <rect x="${g.x - 61}" y="34" width="122" height="46" rx="23" class="bk-box"/>
      ${teamsIn.map((t, i) => circle(g.x - 38 + i * 38, 57, 17, t.team_no)).join('')}
      <path d="M${g.x} 80 V100 M${g.x - 28} 119 V100 H${g.x + 28} V119" class="bk-line"/>
      ${circle(g.x - 28, 138, 19, slotTeam.get(g.code + '1'))}
      ${circle(g.x + 28, 138, 19, slotTeam.get(g.code + '2'))}
      <text x="${g.x - 28}" y="176" class="bk-cap">ที่ 1</text>
      <text x="${g.x + 28}" y="176" class="bk-cap">ที่ 2</text>`);
  }

  // กลาง: สาย X/Y
  const mid = [
    { code: 'X', x: 105, slots: ['A1', 'C1', 'B2'] },
    { code: 'Y', x: 275, slots: ['B1', 'A2', 'C2'] },
  ];
  const curves = [];
  const midGroups = [];
  for (const g of mid) {
    g.slots.forEach((slot, i) => {
      const px = g.x - 38 + i * 38;
      const sx = qx[slot];
      const tn = slotTeam.get(slot);
      curves.push(`<path d="M${sx} 186 C${sx} 232 ${px} 228 ${px} 274" class="bk-curve" stroke="${lineColor(tn)}"/>`);
    });
    midGroups.push(`
      <text x="${g.x}" y="340" class="bk-label">สาย ${g.code}</text>
      <rect x="${g.x - 61}" y="274" width="122" height="46" rx="23" class="bk-box"/>
      ${g.slots.map((slot, i) => circle(g.x - 38 + i * 38, 297, 17, slotTeam.get(slot))).join('')}`);
  }
  out.push(curves.join(''), midGroups.join(''));

  // แถวที่ 4: ที่ 1/2 ของสาย X/Y
  const x1 = slotTeam.get('X1'), x2 = slotTeam.get('X2'), y1 = slotTeam.get('Y1'), y2 = slotTeam.get('Y2');
  out.push(`
    <path d="M105 354 V366 M60 381 V366 H150 V381" class="bk-line"/>
    <path d="M275 354 V366 M230 381 V366 H320 V381" class="bk-line"/>
    ${circle(60, 400, 19, x2)} ${circle(150, 400, 19, x1)}
    ${circle(230, 400, 19, y1)} ${circle(320, 400, 19, y2)}
    <text x="60" y="436" class="bk-cap">ที่ 2 X</text>
    <text x="150" y="436" class="bk-cap">ที่ 1 X</text>
    <text x="230" y="436" class="bk-cap">ที่ 1 Y</text>
    <text x="320" y="436" class="bk-cap">ที่ 2 Y</text>`);

  // ล่าง: ชิงชนะเลิศ + ชิงอันดับ 3
  const champ = final?.status === 'done' ? final.winner_team : null;
  const bronze = third?.status === 'done' ? third.winner_team : null;
  const champTeam = champ ? s.teams.get(champ) : null;
  const bronzeTeam = bronze ? s.teams.get(bronze) : null;

  const finalInner = champTeam
    ? `<text x="190" y="563" class="bk-big" style="fill:${inkFor(champTeam.color)}">${teamName(champTeam.team_no)}</text>`
    : final?.team_a && final?.team_b
      ? `<text x="190" y="563" class="bk-mid">${final.team_a} พบ ${final.team_b}</text>`
      : `<text x="190" y="563" class="bk-mid">รอผล</text>`;
  const trophyColor = champTeam ? inkFor(champTeam.color) : '#F2A65A';

  out.push(`
    <path d="M150 450 V458 L174 484" class="bk-line bk-gold"/>
    <path d="M230 450 V458 L206 484" class="bk-line bk-gold"/>
    <circle cx="190" cy="535" r="54" class="bk-final" ${champTeam ? `style="fill:${champTeam.color}"` : ''}/>
    <g transform="translate(173 496) scale(1.45)" fill="none" stroke="${trophyColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconPaths('trophy')}</g>
    ${finalInner}
    <text x="190" y="612" class="bk-label">ชิงชนะเลิศ · 13 แต้ม</text>

    <path d="M60 450 V680 H156" class="bk-dash"/>
    <path d="M320 450 V680 H224" class="bk-dash"/>
    <circle cx="190" cy="680" r="33" class="bk-third${bronzeTeam ? ' won' : ''}" ${bronzeTeam ? `style="fill:${bronzeTeam.color}"` : ''}/>
    <text x="190" y="681" class="${bronzeTeam ? 'bk-small' : 'bk-q'}" ${bronzeTeam ? `style="fill:${inkFor(bronzeTeam.color)}"` : ''}>${bronzeTeam ? teamName(bronzeTeam.team_no) : 'รอผล'}</text>
    <text x="190" y="734" class="bk-cap">ชิงอันดับ 3</text>`);

  const svg = `
    <svg class="bracket" viewBox="0 0 380 750" role="img" aria-label="ผังการแข่งขัน จากรอบแรก สาย A B C ไปรอบสอง สาย X Y และรอบชิง">
      ${out.join('')}
    </svg>`;

  const listSlots = (slots) =>
    slots.map((sl) => (slotTeam.get(sl) ? teamName(slotTeam.get(sl)) : `รอ ${slotLabel(sl)}`)).join(', ');
  const vs = (m) =>
    m.status === 'done'
      ? `${teamName(m.team_a)} ${m.score_a} – ${m.score_b} ${teamName(m.team_b)}`
      : `${m.team_a ? teamName(m.team_a) : `รอ ${slotLabel(m.slot_a)}`} พบ ${m.team_b ? teamName(m.team_b) : `รอ ${slotLabel(m.slot_b)}`}`;

  return `
    <h1 class="page-title">ผังการแข่งขัน</h1>
    <p class="page-lead">ชื่อทีมขึ้นในวงกลมเองเมื่อรู้ผล · แตะวงกลมค้างไว้เพื่อดูชื่อสมาชิก</p>
    <div class="card bracket-card">${svg}</div>
    <section class="card summary-list">
      <dl>
        <dt>สาย X</dt><dd>${listSlots(['A1', 'C1', 'B2'])}</dd>
        <dt>สาย Y</dt><dd>${listSlots(['B1', 'A2', 'C2'])}</dd>
        <dt>ชิงชนะเลิศ</dt><dd>${final ? vs(final) : ''}</dd>
        <dt>ชิงอันดับ 3</dt><dd>${third ? vs(third) : ''}</dd>
      </dl>
    </section>`;
}

// ---------------------------------------------------------------------
// รายชื่อทีม
// ---------------------------------------------------------------------

function teamsPage(s) {
  const groups = ['A', 'B', 'C'];
  return `
    <h1 class="page-title">รายชื่อทีม</h1>
    <p class="page-lead">9 ทีม ทีมละ 3 คน แบ่ง 3 สาย</p>
    ${groups
      .map(
        (g) => `
      <section class="block">
        <h2 class="section-title">สาย ${g}</h2>
        <div class="team-grid">
          ${[...s.teams.values()]
            .filter((t) => t.group_code === g)
            .map(
              (t) => `
            <article class="card team-card">
              ${teamDot(t, 'lg')}
              <div>
                <h3>${teamName(t.team_no)}</h3>
                <ul class="members">
                  <li>${esc(t.member1)}</li><li>${esc(t.member2)}</li><li>${esc(t.member3)}</li>
                </ul>
              </div>
            </article>`
            )
            .join('')}
        </div>
      </section>`
      )
      .join('')}`;
}

// ---------------------------------------------------------------------
// สรุปผล
// ---------------------------------------------------------------------

function results(s) {
  const byPlace = new Map(s.finals.map((f) => [f.place, f.team_no]));
  const final = s.matches.find((m) => m.stage === 'final');
  const third = s.matches.find((m) => m.stage === 'third');

  if (!byPlace.size) {
    const known = [final, third].filter((m) => m && m.team_a && m.team_b);
    return `
      <h1 class="page-title">สรุปผล</h1>
      <section class="card empty-state">
        ${icon('trophy', 'icon-xl')}
        <p>ผลสรุปจะแสดงเมื่อจบรอบชิง</p>
        <p class="muted">รอบชิงเริ่ม ${fmtTime(final?.scheduled_time)}</p>
      </section>
      ${known.length ? `<div class="match-list">${known.map((m) => matchCard(m, s.teams)).join('')}</div>` : ''}`;
  }

  const card = (place) => {
    const no = byPlace.get(place);
    if (!no) {
      return `<article class="card podium podium-${place} pending">
        <div class="podium-icon">${icon(place === 1 ? 'trophy' : 'medal')}</div>
        <div><p class="eyebrow">${PLACE_LABELS[place]}</p><h2>รอผล</h2></div></article>`;
    }
    const t = s.teams.get(no);
    return `
      <article class="card podium podium-${place}">
        <div class="podium-icon">${icon(place === 1 ? 'trophy' : 'medal')}</div>
        <div class="podium-body">
          <p class="eyebrow">${PLACE_LABELS[place]}</p>
          <h2><span class="team-inline">${teamDot(t)}${teamName(t.team_no)}</span></h2>
          <p class="members-line">${membersHtml(t)}</p>
        </div>
      </article>`;
  };

  return `
    <h1 class="page-title">สรุปผล</h1>
    <p class="page-lead">${esc(s.settings.event_name)} · ${fmtThaiDate(s.settings.event_date)}</p>
    <div class="podium-list">${[1, 2, 3, 4].map(card).join('')}</div>
    <section class="block">
      <h2 class="section-title">รอบชิง</h2>
      <div class="match-list">${[final, third].filter(Boolean).map((m) => matchCard(m, s.teams)).join('')}</div>
    </section>`;
}

// ---------------------------------------------------------------------
// เริ่มทำงาน
// ---------------------------------------------------------------------

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});

if (!isConfigured) {
  main.innerHTML = `
    <section class="card empty-state">
      ${icon('alert', 'icon-xl')}
      <p>ยังไม่ได้ตั้งค่าการเชื่อมต่อฐานข้อมูล</p>
      <p class="muted">ตั้งค่า SUPABASE_URL และ SUPABASE_ANON_KEY แล้ว build ใหม่ (ดู README.md)</p>
    </section>`;
  conn.innerHTML = statusPill('connecting');
} else {
  const sb = createClient({ persistSession: false });
  const store = createLiveStore(sb, {
    onData: (s) => {
      state = s;
      render();
    },
    onStatus: (st) => {
      conn.innerHTML = statusPill(st);
    },
  });
  store.start();
  render();
  // อัปเดตป้าย "กำลังแข่ง/นัดถัดไป" ตามเวลา แม้ไม่มีข้อมูลใหม่
  setInterval(() => {
    if (currentRoute().id === 'home') render();
  }, 60000);
}
