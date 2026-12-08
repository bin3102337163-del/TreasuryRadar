/* 美国财政部发债与回购监控 · 前端 */
const CATS = [
  { k: 'Bills', desc: '1年及以内短券', color: '#5A82B5' },
  { k: 'CMB', desc: '现金管理票据', color: '#588A87' },
  { k: 'Notes', desc: '2–10年中期国债', color: '#A8845B' },
  { k: 'Bonds', desc: '20–30年长期国债', color: '#C66D52' },
  { k: 'TIPS/FRN', desc: '通胀保值 / 浮息债', color: '#8C919B' },
];
const CCOLOR = Object.fromEntries(CATS.map(c => [c.k, c.color]));
const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const YI = 1e8;
const ICON = {
  drop: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 3.5c3.2 4 5.5 6.9 5.5 10a5.5 5.5 0 0 1-11 0c0-3.1 2.3-6 5.5-10z"/></svg>',
  temple: '<svg class="ico" viewBox="0 0 24 24"><path d="M3 9.5 12 4l9 5.5H3zM5.5 10v8M9.8 10v8M14.2 10v8M18.5 10v8M3 20.5h18"/></svg>',
  pipe: '<svg class="ico" viewBox="0 0 24 24"><path d="M3 8h9a3 3 0 0 1 3 3v2M3 16h9a3 3 0 0 0 3-3M15 12h6M18 9l3 3-3 3"/></svg>',
};

const S = {
  data: null, mode: 'issue', weekOff: 0, focus: null,
  cat: null, dateFilter: null, upcoming: false, open: null,
  anchor: null, stale: false, pulse: false,
  tests: [], feedOpen: null,
};

/* ───── 日期/格式化 ───── */
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monOf = d => { const x = new Date(d); const w = (x.getDay() + 6) % 7; x.setDate(x.getDate() - w); x.setHours(0, 0, 0, 0); return x; };
const md = d => `${d.getMonth() + 1}/${d.getDate()}`;
const yi = n => n == null ? '—' : (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const yiU = n => `${yi(n)} 亿美元`;
const sgn = (n, f) => (n > 0 ? '+' : n < 0 ? '−' : '') + f(Math.abs(n));
const pct1 = n => `${sgn(n, x => x.toFixed(1))}%`;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dk = r => S.mode === 'issue' ? r.issue : r.auction;

/* ───── 派生计算 ───── */
function today() { return S.data && S.data.today ? S.data.today : ymd(new Date()); }

function computeAnchor() {
  const rows = (S.data && S.data.auctions) || [];
  const tm = monOf(pd(today()));
  if (!rows.length) { S.anchor = tm; S.stale = false; return; }
  const latest = rows.reduce((m, r) => Math.max(m, pd(r.issue), pd(r.auction)), 0);
  if (latest < tm.getTime()) {
    // 官方接口数据滞后：以最近一个已有拍卖结果的交易周作为“本周”，其下一周即为“下周（已公告）”
    const done = rows.filter(r => r.accepted != null).reduce((m, r) => Math.max(m, pd(r.issue)), 0) || latest;
    S.anchor = monOf(new Date(done)); S.stale = true; S.latest = ymd(new Date(latest));
  }
  else { S.anchor = tm; S.stale = false; S.latest = ymd(new Date(latest)); }
}
const selMon = () => addD(S.anchor, S.weekOff * 7);

function sumBy(rows, keyFn) {
  const m = {};
  for (const r of rows) { const k = keyFn(r); if (!k) continue; (m[k] = m[k] || {}); m[k][r.cat] = (m[k][r.cat] || 0) + (r.offering || 0) / YI; }
  return m;
}
function weekStats() {
  const rows = S.data.auctions;
  const tot = {};
  for (const r of rows) { const k = dk(r); if (!k) continue; const w = ymd(monOf(pd(k))); tot[w] = (tot[w] || 0) + (r.offering || 0) / YI; }
  const keys = Object.keys(tot).sort();
  const weeks = [];
  if (keys.length) {
    // 剔除首周（366天窗口截断）与未来未公告完整的周，避免低值样本虚高分位 P
    const startW = keys.length > 2 ? addD(pd(keys[0]), 7) : pd(keys[0]);
    const endW = S.anchor && ymd(S.anchor) <= keys[keys.length - 1] ? S.anchor : pd(keys[keys.length - 1]);
    const limW = startW <= endW ? endW : pd(keys[keys.length - 1]);
    for (let d = startW; d <= limW; d = addD(d, 7)) weeks.push(tot[ymd(d)] || 0);
  }
  const cur = tot[ymd(selMon())] || 0;
  const prev = [];
  for (let i = 1; i <= 4; i++) { const w = ymd(addD(selMon(), -7 * i)); if (keys.length && w >= keys[0]) prev.push(tot[w] || 0); }
  const avg4 = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : null;
  const P = weeks.length ? Math.round(100 * weeks.filter(v => v <= cur).length / weeks.length) : null;
  return { cur, avg4, P, rel: avg4 ? (cur / avg4 - 1) * 100 : null };
}
function weekRows() {
  const a = ymd(selMon()), b = ymd(addD(selMon(), 4));
  return S.data.auctions.filter(r => { const k = dk(r); return k && k >= a && k <= b; });
}

/* ───── 顶部栏 ───── */
function renderTop() {
  const m = selMon(), f = addD(m, 4);
  $('topbar').innerHTML = `
  <div class="tb-left">
    <div class="brand">${ICON.drop}<span>美债发行与回购监控</span></div>
    <div class="seg" id="wkSeg">${[['-1', '上周'], ['0', '本周'], ['1', '下周']].map(([v, t]) => `<button data-w="${v}" class="${S.weekOff == v ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="wk-range"><b>${m.getFullYear()}/${md(m)}</b> 周一 – <b>${md(f)}</b> 周五</div>
    <div class="seg" id="modeSeg"><button data-m="issue" class="${S.mode === 'issue' ? 'on' : ''}">按结算日</button><button data-m="auction" class="${S.mode === 'auction' ? 'on' : ''}">按拍卖日</button></div>
  </div>
  <div class="tb-right"><span class="sim-label">桌面测试</span>
    <button class="ghost" data-t="long">测试长债满额</button><button class="ghost" data-t="cash">测试现管百亿</button><button class="ghost" data-t="tips">测试TIPS静默</button></div>`;
  $('wkSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.weekOff = +b.dataset.w; resetFilters(false); S.focus = null; renderAll(); };
  $('modeSeg').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.mode = b.dataset.m; resetFilters(false); S.focus = null; renderAll(); };
  $('topbar').querySelectorAll('[data-t]').forEach(b => b.onclick = () => runTest(b.dataset.t));
}

/* ───── 1 英雄区 ───── */
function sparkPath(vals, w = 100, h = 36) {
  if (vals.length < 2) return '';
  const mn = Math.min(...vals), mx = Math.max(...vals), rg = mx - mn || 1;
  return vals.map((v, i) => `${i ? 'L' : 'M'}${(i / (vals.length - 1) * w).toFixed(2)},${(h - 3 - (v - mn) / rg * (h - 6)).toFixed(2)}`).join(' ');
}
function renderHero() {
  const st = weekStats();
  const filled = st.P == null ? 0 : Math.max(1, Math.round(st.P / 100 * 40));
  let segs = '';
  for (let i = 0; i < 40; i++) {
    const p = (i + 1) / 40 * 100;
    const col = p <= 20 ? '#5A82B5' : p <= 50 ? '#588A87' : p <= 80 ? '#A8845B' : '#C66D52';
    segs += `<div class="gseg ${i < filled ? 'f' : ''} ${i === filled - 1 ? 'needle' : ''}" style="background:${col}"></div>`;
  }
  const P = st.P ?? 0, zone = P <= 20 ? 0 : P <= 50 ? 1 : P <= 80 ? 2 : 3;
  const zn = ['低供给 ≤P20', '偏低 P20–50', '偏高 P50–80', '高供给 ≥P80'];
  const rel = st.rel;
  const arrow = rel == null ? '→' : rel > 1 ? '↗' : rel < -1 ? '↘' : '→';
  const relC = rel == null ? 'fl-c' : rel > 1 ? 'up-c' : rel < -1 ? 'dn-c' : 'fl-c';

  /* TGA */
  const t = S.data.tga;
  let tga = `<div class="spark"><div class="sp-head"><span class="t">${ICON.drop}财政部现金池 TGA</span></div><div class="sp-sub">暂无数据</div></div>`;
  if (t) {
    const vals = t.series.map(p => p.v);
    const mn = Math.min(...vals), mx = Math.max(...vals);
    const rank = Math.round((t.latest.v - mn) / ((mx - mn) || 1) * 100);
    const d = t.delta, k = d > 5 ? ['蓄水', 'up-c', '↗', '#C66D52'] : d < -5 ? ['放水', 'dn-c', '↘', '#5A82B5'] : ['持平', 'fl-c', '→', '#8C919B'];
    tga = `<div class="spark"><div class="sp-head"><span class="t">${ICON.drop}财政部现金池</span><span class="${k[1]}">${k[2]}</span></div>
      <div class="sp-sub">TGA 收盘余额 · 近60个工作日</div>
      <div class="sp-val">${yi(t.latest.v)}<small>亿美元</small></div>
      <div class="sp-delta ${k[1]}">${sgn(d, x => yi(x))} 亿美元（${pct1(t.delta_pct)}）较上周</div>
      <svg class="line" viewBox="0 0 100 36" preserveAspectRatio="none"><path d="${sparkPath(vals)}" fill="none" stroke="${k[3]}" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>
      <div class="sp-foot"><div class="thin"><i style="width:${rank}%;background:${k[3]}"></i></div><span>${k[0]}</span><span class="pill">${md(pd(t.latest.d))}</span></div></div>`;
  }
  /* 近30日回购执行 */
  const bb = S.data.buybacks || [];
  const td = pd(today());
  const days = [];
  for (let i = 29; i >= 0; i--) days.push(ymd(addD(td, -i)));
  const byD = {}; let lim30 = 0, acc30 = 0, n30 = 0, prevAcc = 0;
  const from30 = days[0], from60 = ymd(addD(td, -59));
  for (const r of bb) {
    if (r.accepted == null) continue;
    if (r.op_date >= from30 && r.op_date <= days[29]) { byD[r.op_date] = (byD[r.op_date] || 0) + r.accepted / YI; acc30 += r.accepted / YI; lim30 += (r.limit || 0) / YI; n30++; }
    else if (r.op_date >= from60 && r.op_date < from30) prevAcc += r.accepted / YI;
  }
  const bv = days.map(d => byD[d] || 0);
  const exec = lim30 ? Math.round(acc30 / lim30 * 100) : 0;
  const dch = prevAcc ? (acc30 / prevAcc - 1) * 100 : null;
  const bc = '#A8845B';
  const rep = `<div class="spark"><div class="sp-head"><span class="t">${ICON.pipe}近30日回购执行</span><span class="fl-c">${dch == null ? '→' : dch > 1 ? '↗' : dch < -1 ? '↘' : '→'}</span></div>
    <div class="sp-sub">实际成交合计 · ${n30} 次操作</div>
    <div class="sp-val">${yi(acc30)}<small>亿美元</small></div>
    <div class="sp-delta fl-c">${dch == null ? '前30日无成交' : `${pct1(dch)} 较前30日`}</div>
    <svg class="line" viewBox="0 0 100 36" preserveAspectRatio="none"><path d="${sparkPath(bv)}" fill="none" stroke="${bc}" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>
    <div class="sp-foot"><div class="thin"><i style="width:${Math.min(exec, 100)}%;background:${bc}"></i></div><span>限额执行 ${exec}%</span></div></div>`;

  $('hero').innerHTML = `<div class="hero">
    <div>
      <div class="sec-title" style="margin-bottom:12px">${ICON.temple}<span>当周发债总规模（${S.mode === 'issue' ? '按结算日' : '按拍卖日'}）</span></div>
      <div class="hero-num"><span class="n">${yi(st.cur)}</span><span class="u">亿美元</span></div>
      <div class="hero-rel">
        <span>较近4周均值 <span class="${relC} hl">${arrow} ${rel == null ? '—' : pct1(rel)}</span></span>
        <span>近12个月周度供给分位 <span class="pill hl">${st.P == null ? '—' : 'P' + st.P}</span></span>
        ${st.avg4 != null ? `<span style="color:var(--tx3)">4周均值 ${yiU(st.avg4)}</span>` : ''}
      </div>
      <div class="gauge"><div class="gauge-bars">${segs}</div>
      <div class="gscale">${zn.map((z, i) => `<span class="${i === zone ? 'az' : ''}">${z}</span>`).join('')}</div></div>
    </div>
    <div class="sparks">${tga}${rep}</div></div>`;
}

/* ───── 2 品种卡片 ───── */
function renderCats() {
  const rows = weekRows();
  const tot = {}; const cnt = {}; let sum = 0;
  for (const r of rows) { tot[r.cat] = (tot[r.cat] || 0) + (r.offering || 0) / YI; cnt[r.cat] = (cnt[r.cat] || 0) + 1; sum += (r.offering || 0) / YI; }
  $('cats').innerHTML = `<div class="sec-head"><div class="sec-title">官方原版品种分布</div><div class="sec-meta">${rows.length} 场 · 点击品种联动下方明细</div></div>
  <div class="cats">${CATS.map(c => {
    const v = tot[c.k] || 0, sh = sum ? v / sum * 100 : 0;
    return `<button class="cat ${S.cat === c.k ? 'sel' : ''}" data-c="${c.k}">
      <div class="cat-top"><span class="nm"><i class="sw" style="background:${c.color}"></i>${c.k}</span><span class="ar">↗</span></div>
      <div class="cat-desc">${c.desc}</div>
      <div class="cat-amt">${yi(v)}<small>亿美元</small></div>
      <div class="cat-share"><div class="thin"><i style="width:${sh}%;background:${c.color}"></i></div><span>${sh.toFixed(0)}% · ${cnt[c.k] || 0}场</span></div></button>`;
  }).join('')}</div>`;
  $('cats').querySelectorAll('.cat').forEach(b => b.onclick = () => filterTo({ cat: S.cat === b.dataset.c ? null : b.dataset.c, dateFilter: null }));
}

/* ───── 3 柱状图 ───── */
function chartDays() {
  const m = selMon(), out = [];
  for (let i = -6; i <= -3; i++) out.push(addD(m, i));
  for (let i = 0; i < 5; i++) out.push(addD(m, i));
  for (let i = 7; i < 12; i++) out.push(addD(m, i));
  return out;
}
function renderChart() {
  const days = chartDays();
  const by = sumBy(S.data.auctions, dk);
  const dt = d => by[ymd(d)] || {};
  const totals = days.map(d => Object.values(dt(d)).reduce((a, b) => a + b, 0));
  const mx = Math.max(...totals, 1);
  if (!S.focus || !days.some(d => ymd(d) === S.focus)) {
    const t = today();
    const wk = days.slice(4, 9);
    let f = wk.find(d => ymd(d) === t);
    if (!f) { const i = wk.findIndex((d, j) => totals[j + 4] > 0); f = i >= 0 ? wk[i] : wk[0]; }
    S.focus = ymd(f);
  }
  const m = ymd(selMon()), f = ymd(addD(selMon(), 4));
  const H = 134;
  const cols = days.map((d, i) => {
    const k = ymd(d), c = dt(d), t = totals[i];
    const stack = CATS.map(ct => c[ct.k] ? `<div class="bseg ${S.cat && S.cat !== ct.k ? 'dim' : ''}" data-d="${k}" data-c="${ct.k}" title="${ct.k} ${yiU(c[ct.k])}" style="height:${Math.max(2, c[ct.k] / mx * H)}px;background:${ct.color}"></div>` : '').join('');
    return `<div class="bcol ${k === S.focus ? 'act' : ''} ${k >= m && k <= f ? 'inwk' : ''}" data-d="${k}"><div class="btotal">${t ? yi(t) : '—'}</div><div class="bstack">${stack}</div></div>`;
  }).join('');
  const xs = days.map(d => `<div class="xt ${ymd(d) === S.focus ? 'act' : ''}" data-d="${ymd(d)}"><div class="d">${md(d)}</div><div class="w">${WD[d.getDay()]}</div></div>`).join('');
  const fd = pd(S.focus), fm = monOf(fd), ff = addD(fm, 4), fc = by[S.focus] || {};
  const ftot = Object.values(fc).reduce((a, b) => a + b, 0);
  $('chart').innerHTML = `<div class="sec-head"><div class="sec-title">14 个连续交易日发债节奏（亿美元）</div>
    <div class="legend">${CATS.map(c => `<button class="lg ${S.cat === c.k ? 'sel' : ''}" data-c="${c.k}"><i class="sw" style="background:${c.color}"></i>${c.k}</button>`).join('')}</div></div>
    <div class="bars">${cols}</div><div class="xaxis">${xs}</div>
    <div class="focus"><div><div class="f-title"><b>${WD[fd.getDay()]}</b><span>${fd.getFullYear()}/${md(fd)}</span><span>合计 <b>${yiU(ftot)}</b></span></div>
      <div class="f-sub">所属交易周：${md(fm)} 周一 – ${md(ff)} 周五（${S.mode === 'issue' ? '按结算日' : '按拍卖日'}）</div></div>
      <div class="f-pills">${ftot ? CATS.filter(c => fc[c.k]).map(c => `<button class="fp ${S.cat === c.k && S.dateFilter === S.focus ? 'sel' : ''}" data-c="${c.k}"><i class="sw" style="background:${c.color}"></i>${c.k} ${yiU(fc[c.k])}</button>`).join('') : '<span class="sec-meta">当日无发债记录</span>'}</div></div>`;
  const chartEl = $('chart');
  chartEl.querySelectorAll('.bcol,.xt').forEach(el => el.onclick = e => { if (e.target.classList.contains('bseg')) return; S.focus = el.dataset.d; renderChart(); });
  chartEl.querySelectorAll('.bseg').forEach(el => el.onclick = e => { e.stopPropagation(); S.focus = el.dataset.d; filterTo({ cat: el.dataset.c, dateFilter: el.dataset.d }); });
  chartEl.querySelectorAll('.fp').forEach(el => el.onclick = () => filterTo({ cat: el.dataset.c, dateFilter: S.focus }));
  chartEl.querySelectorAll('.lg').forEach(el => el.onclick = () => filterTo({ cat: S.cat === el.dataset.c ? null : el.dataset.c, dateFilter: null }));
}

/* ───── 4 明细表 ───── */
function tableRows() {
  const t = today();
  let rows;
  if (S.upcoming) rows = S.data.auctions.filter(r => r.auction >= t);
  else if (S.dateFilter) rows = S.data.auctions.filter(r => dk(r) === S.dateFilter);
  else rows = weekRows();
  if (S.cat) rows = rows.filter(r => r.cat === S.cat);
  return rows.slice().sort((a, b) => (dk(a) + a.cat + a.term).localeCompare(dk(b) + b.cat + b.term) || (a.auction + a.term).localeCompare(b.auction + b.term));
}
const dayDiff = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
function statusOf(r) {
  if (r.auction > today()) return ['即将拍卖', 'up'];
  if (r.accepted != null) return ['已完成', ''];
  return ['结果待公布', ''];
}
function renderTable() {
  const rows = tableRows();
  const scope = S.upcoming ? '全部即将拍卖' : S.dateFilter ? `${md(pd(S.dateFilter))} ${WD[pd(S.dateFilter).getDay()]}` : `${md(selMon())} – ${md(addD(selMon(), 4))}`;
  const body = rows.map((r, i) => {
    const [st, cls] = statusOf(r), id = r.cusip + r.auction;
    const open = S.open === id;
    const mainI = S.mode === 'issue';
    let h = `<tr class="row ${open ? 'open' : ''} ${S.pulse ? 'pulse' : ''}" data-id="${id}" style="${S.pulse ? `animation-delay:${Math.min(i * 15, 300)}ms` : ''}">
      <td class="${mainI ? 'lo' : 'hi'}">${r.auction}</td><td class="${mainI ? 'hi' : 'lo'}">${r.issue}</td>
      <td><span class="tag"><i class="sw" style="background:${CCOLOR[r.cat]}"></i>${r.cat}</span></td>
      <td>${esc(r.term)}${r.reopening ? ' <span class="st">增发</span>' : ''}</td>
      <td class="r hi">${r.offering ? yi(r.offering / YI) : '待公布'}</td><td class="r">${r.accepted != null ? yi(r.accepted / YI) : '—'}</td>
      <td class="r">${r.btc != null ? r.btc.toFixed(2) : '—'}</td><td><span class="st ${cls}">${st}</span></td></tr>`;
    if (open) h += `<tr class="detail"><td colspan="8"><div class="tl">
      <div class="step"><div class="k">公告日</div><div class="v">${r.announce || '—'}</div><div class="v2">${r.announce ? WD[pd(r.announce).getDay()] : ''}</div></div>
      <div class="step"><div class="k">拍卖日（定价）</div><div class="v">${r.auction}</div><div class="v2">${WD[pd(r.auction).getDay()]}${r.announce ? ` · 公告后 ${dayDiff(r.announce, r.auction)} 天` : ''}</div></div>
      <div class="step"><div class="k">结算日（实际划款）</div><div class="v">${r.issue}</div><div class="v2">${WD[pd(r.issue).getDay()]} · 拍卖后 ${dayDiff(r.auction, r.issue)} 天</div></div>
      <div class="info"><div class="row"><span>CUSIP</span><b>${r.cusip || '—'}</b></div><div class="row"><span>投标倍数</span><b>${r.btc != null ? r.btc.toFixed(2) + 'x' : '待公布'}</b></div><div class="row"><span>到期日</span><b>${r.maturity || '—'}</b></div><div class="row"><span>官方类型</span><b>${esc(r.type)}${r.cmb ? ' · CMB' : ''}</b></div></div></div></td></tr>`;
    return h;
  }).join('');
  $('tableSec').innerHTML = `<div class="sec-head"><div class="sec-title">发行与结算明细</div><div class="sec-meta">${scope} · ${rows.length} 条 · 金额单位：亿美元（公告规模）</div></div>
    <div class="toolbar"><div class="chips">
      <button class="chip ${!S.cat ? 'on' : ''}" data-c="">全部</button>${CATS.map(c => `<button class="chip ${S.cat === c.k ? 'on' : ''}" data-c="${c.k}">${c.k}</button>`).join('')}
      <button class="chip ${S.upcoming ? 'on' : ''}" id="upBtn">只看即将拍卖</button></div>
      <button class="link" id="resetBtn">重置筛选</button></div>
    <div class="tscroll" id="tscroll"><table><thead><tr><th>拍卖日（定价）</th><th>结算日（划款）</th><th>品种</th><th>期限</th><th class="r">公告规模</th><th class="r">中标额</th><th class="r">投标倍数</th><th>状态</th></tr></thead>
    <tbody>${body || `<tr><td colspan="8" class="empty">当前筛选下没有记录${S.upcoming && S.stale ? `（官方接口发债数据目前截至 ${S.latest}，暂无已公告的即将拍卖记录）` : ''}</td></tr>`}</tbody></table></div>`;
  $('tableSec').querySelectorAll('.chip[data-c]').forEach(b => b.onclick = () => filterTo({ cat: b.dataset.c || null, dateFilter: null, upcoming: false }));
  $('upBtn').onclick = () => filterTo({ upcoming: !S.upcoming });
  $('resetBtn').onclick = () => { resetFilters(true); renderCats(); renderChart(); renderTable(); };
  $('tableSec').querySelectorAll('tr.row').forEach(tr => tr.onclick = () => { S.open = S.open === tr.dataset.id ? null : tr.dataset.id; S.pulse = false; renderTable(); });
  S.pulse = false;
}
function resetFilters(keepRender) { S.cat = null; S.dateFilter = null; S.upcoming = false; S.open = null; }
function filterTo(o) {
  if ('cat' in o) S.cat = o.cat;
  if ('dateFilter' in o) S.dateFilter = o.dateFilter;
  if ('upcoming' in o) S.upcoming = o.upcoming;
  S.open = null; S.pulse = true;
  renderCats(); renderChart(); renderTable();
  const el = $('tableSec');
  $('mainPane').scrollTo({ top: el.offsetTop - 12, behavior: 'smooth' });
}

/* ───── 右栏：回购电报流 ───── */
const PUR = { 'Liquidity Support': '流动性支持', 'Cash Management': '现金管理' };
const SEC = { 'Nominal Coupons': '普通债券', 'TIPS': 'TIPS' };
const LV = { heavy: '重磅', big: '大额落地', silent: '静默' };
const allBuybacks = () => [...S.tests, ...((S.data && S.data.buybacks) || [])];
function renderFeed() {
  const rows = allBuybacks().slice().sort((a, b) => (b.op_date + (b.test ? '9' : '0') + b.id).localeCompare(a.op_date + (a.test ? '9' : '0') + a.id)).slice(0, 80);
  $('feedMeta').textContent = `近12个月 ${((S.data && S.data.buybacks) || []).length} 条 · 按「回购目的 + 期限段」同组计算分位`;
  $('feed').innerHTML = rows.map(r => {
    const d = pd(r.bjt_date || r.op_date), pend = r.accepted == null;
    const tmLabel = r.bjt_start ? ` · 北京 ${r.bjt_start}` : (r.start ? ` · ${r.start} ET` : '');
    const fillW = r.fill != null ? Math.min(r.fill * 100, 100) : 0;
    const lc = r.level === 'heavy' ? '#C66D52' : r.level === 'big' ? '#A8845B' : '#8C919B';
    return `<div class="fr ${r.level} ${S.feedOpen === r.id ? 'open' : ''}" data-id="${esc(r.id)}">
      <div class="fr-top"><span>${md(d)} ${WD[d.getDay()]}${tmLabel}${r.test ? '<span class="testtag">测试</span>' : ''}</span><span class="lv ${r.level}">${LV[r.level]}</span></div>
      <div class="fr-t">${r.bucket.replace('Mo', 'M')}<small>${PUR[r.purpose] || r.purpose} · ${SEC[r.sec] || r.sec}</small></div>
      <div class="fr-amt"><span class="n">${pend ? '待操作' : yi(r.accepted / YI)}</span>${pend ? '' : '<span class="u">亿美元成交</span>'}</div>
      <div class="fr-bar"><i style="width:${fillW}%;background:${lc}"></i></div>
      <div class="fr-meta"><span>吃满率 ${r.fill != null ? (r.fill * 100).toFixed(0) + '%' : '—'}</span><span>抛压 ${r.dealer != null ? r.dealer.toFixed(2) + 'x' : '—'}</span><span>同组 ${r.pct != null ? 'P' + r.pct : '—'}</span></div>
      <div class="fr-det">
        <div class="row"><span>最高回购限额</span><b>${yiU((r.limit || 0) / YI)}</b></div>
        <div class="row"><span>实际成交额</span><b>${r.accepted != null ? yiU(r.accepted / YI) : '待公布'}</b></div>
        <div class="row"><span>交易商总报价</span><b>${r.offered != null ? yiU(r.offered / YI) : '待公布'}</b></div>
        <div class="row"><span>上限吃满率 = 成交 ÷ 限额</span><b>${r.fill != null ? (r.fill * 100).toFixed(1) + '%' : '—'}</b></div>
        <div class="row"><span>交易商抛压倍数 = 报价 ÷ 限额</span><b>${r.dealer != null ? r.dealer.toFixed(2) + 'x' : '—'}</b></div>
        <div class="row"><span>操作时间（北京）</span><b>${r.bjt_date ? `${r.bjt_date} ${r.bjt_start}${r.bjt_close ? '–' + r.bjt_close : ''}` : '—'}</b></div>
        <div class="row"><span>结算日（美东）</span><b>${r.settle || '—'}</b></div>
        <div class="why">${(r.reasons || []).map(x => esc(x.split(':').slice(1).join(':'))).join('；')}</div></div></div>`;
  }).join('') || '<div class="empty">暂无回购记录</div>';
  $('feed').querySelectorAll('.fr').forEach(el => el.onclick = () => { S.feedOpen = S.feedOpen === el.dataset.id ? null : el.dataset.id; el.classList.toggle('open', S.feedOpen === el.dataset.id); });
}

/* ───── 弹窗 ───── */
const TITLE = { policy_raise: '政策提额 · 最高限额上调', long_full: '长债回购吃满', cash_big: '现管回购大额落地' };
function showAlert(r) {
  if (r.level === 'silent') return silentHint();
  const code = (r.reasons[0] || '').split(':')[0];
  const el = document.createElement('div');
  el.className = `alert ${r.level}`;
  const body = r.accepted != null
    ? `${r.bucket.replace('Mo', 'M')} ${PUR[r.purpose] || ''}回购 · 成交 ${yiU(r.accepted / YI)} / 限额 ${yiU(r.limit / YI)} · 吃满率 ${(r.fill * 100).toFixed(0)}%${r.pct != null ? ' · 同组 P' + r.pct : ''}`
    : `${r.bucket.replace('Mo', 'M')} ${PUR[r.purpose] || ''}回购 · 本次最高限额 ${yiU(r.limit / YI)}（待操作）`;
  el.innerHTML = `<div class="al-top"><span class="lv ${r.level}">${LV[r.level]}${r.test ? ' · 测试' : ''}</span>${r.level === 'heavy' ? '<button class="al-x" title="关闭">×</button>' : ''}</div>
    <div class="al-t">${TITLE[code] || '回购提醒'}</div><div class="al-b">${esc(body)}</div>
    <button class="al-go">定位到电报明细 →</button>${r.level === 'big' ? '<div class="al-line"></div>' : ''}`;
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
  el.querySelector('.al-go').onclick = () => locate(r.id);
  const x = el.querySelector('.al-x'); if (x) x.onclick = close;
  const ln = el.querySelector('.al-line'); if (ln) ln.addEventListener('animationend', close);
  $('alerts').appendChild(el);
}
let hintT;
function silentHint(n = 1) {
  const h = $('silentHint'); h.textContent = `+${n} 静默入库`; h.classList.add('show');
  clearTimeout(hintT); hintT = setTimeout(() => h.classList.remove('show'), 2500);
}
function locate(id) {
  S.feedOpen = id; renderFeed();
  const el = [...$('feed').children].find(e => e.dataset.id === id);
  if (el) { $('sidePane').scrollTo({ top: Math.max(0, el.offsetTop - 70), behavior: 'smooth' }); el.classList.add('pulse'); setTimeout(() => el.classList.remove('pulse'), 1700); }
}
async function runTest(kind) {
  try {
    const r = await (await fetch('/api/test/' + kind)).json();
    S.tests.unshift(r); S.tests = S.tests.slice(0, 6);
    renderFeed(); showAlert(r);
  } catch (e) { /* 静默 */ }
}

/* 新记录检测：只对未见过且近 3 天的记录弹窗，其余静默入库 */
function detectNew() {
  const seen = new Set(JSON.parse(localStorage.getItem('seenBB') || '[]'));
  const lim = ymd(addD(pd(today()), -7));
  let silent = 0; const fresh = [];
  for (const r of (S.data.buybacks || [])) {
    const k = r.id + (r.accepted != null ? '|done' : '|pend');
    if (seen.has(k)) continue;
    seen.add(k);
    if (r.op_date >= lim) { if (r.level === 'silent') silent++; else fresh.push(r); }
  }
  localStorage.setItem('seenBB', JSON.stringify([...seen].slice(-2000)));
  fresh.sort((a, b) => (a.level === 'heavy' ? 0 : 1) - (b.level === 'heavy' ? 0 : 1)).slice(0, 4).forEach(showAlert);
  if (silent) silentHint(silent);
}

/* ───── 角落时间戳 ───── */
function renderStamp() {
  const d = S.data || {};
  let t = d.updated_at ? `最后更新 ${d.updated_at.replace('T', ' ').slice(0, 16)}` : '首次同步中…';
  if (d.errors && Object.keys(d.errors).length && d.updated_at) t += ' · 网络波动，显示缓存';
  if (S.stale) t += ` · 官方发债数据截至 ${S.latest}`;
  $('stamp').textContent = t;
}

/* ───── 总渲染 + 数据流 ───── */
function renderAll() {
  if (!S.data || !S.data.auctions) { renderStamp(); return; }
  computeAnchor();
  renderTop(); renderHero(); renderCats(); renderChart(); renderTable(); renderFeed(); renderStamp();
}
let firstShown = false;
async function pull() {
  try {
    const r = await fetch('/api/data'); const d = await r.json();
    const changed = !S.data || d.updated_at !== S.data.updated_at;
    S.data = d;
    if (changed || !firstShown) { renderAll(); if (!firstShown && d.auctions) { firstShown = true; detectNew(); } else if (changed && d.auctions) detectNew(); }
    else renderStamp();
    return d;
  } catch (e) { return null; }
}
async function refreshLoop() {
  try { await fetch('/api/refresh', { method: 'POST' }); } catch (e) { }
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 3000));
    const d = await pull();
    if (d && !d.refreshing && d.last_attempt) break;
  }
}
(async () => {
  await pull();            // 先秒显本地缓存
  refreshLoop();           // 后台静默刷新
  setInterval(refreshLoop, 10 * 60 * 1000);
  setInterval(pull, 60 * 1000);
})();
