// 檔案分析的搜尋：檔名關鍵字（可多個，用空白隔開）＋不限日期／特定日期／日期區間
window.AS = (function () {
  const U = window.SUI;
  function day(s) { const a = s.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2]).getTime(); }
  function next(s) { const a = s.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2] + 1).getTime(); }
  function fmt(s) { return s ? s.replace(/-/g, '/') : ''; }
  /** 讀取搜尋列的條件 */
  function read(box) {
    const q = box.querySelector('.as-q').value.trim(), mode = box.querySelector('.as-mode').value;
    const d1 = box.querySelector('.as-d1').value, d2 = box.querySelector('.as-d2').value;
    let from = null, to = null, label = [];
    if (mode === 'day' && d1) { from = day(d1); to = next(d1); label.push(fmt(d1)); }
    if (mode === 'range' && (d1 || d2)) {
      let a = d1, b = d2; if (a && b && a > b) { const t = a; a = b; b = t; }
      if (a) from = day(a); if (b) to = next(b);
      label.push(a && b ? fmt(a) + '～' + fmt(b) : a ? fmt(a) + ' 以後' : fmt(b) + ' 以前');
    }
    if (q) label.unshift('「' + q + '」');
    return { words: q.toLowerCase().split(/\s+/).filter(Boolean), from, to, label: label.join('｜'), mode, d1, d2, needDate: (mode === 'day' && !d1) || (mode === 'range' && !d1 && !d2) };
  }
  function empty(c) { return !c.words.length && c.from == null && c.to == null; }
  function match(name, mtime, c) {
    const n = name.toLowerCase();
    for (const w of c.words) if (n.indexOf(w) < 0) return false;
    if (c.from != null && !(mtime >= c.from)) return false;
    if (c.to != null && !(mtime < c.to)) return false;
    return true;
  }
  /** 雲端硬碟的樹（children 陣列）裡找檔案 */
  function inTree(node, c) {
    const out = [];
    (function walk(n) { (n.children || []).forEach(x => { if (x.dir) walk(x); else if (match(x.name, x.mtime || 0, c)) out.push(x); }); })(node);
    return out.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  }
  /** 搜尋列 HTML */
  function html() {
    return '<label class="ex-search as-qb">' + U.ic('search', '#7d6b5f', 18) + '<input class="as-q" type="search" placeholder="搜尋檔名，多個關鍵字用空白隔開" enterkeyhint="search"></label>' +
      '<select class="as-f as-mode"><option value="all">不限日期</option><option value="day">特定日期</option><option value="range">日期區間</option></select>' +
      '<span class="as-dates hidden"><input class="as-f as-d1" type="date"><span class="as-to">～</span><input class="as-f as-d2" type="date"></span>' +
      '<button class="btn pri as-go">' + U.ic('search', 'currentColor', 16) + '搜尋</button>';
  }
  /** 綁定搜尋列：onGo(條件) */
  function bind(box, onGo) {
    const mode = box.querySelector('.as-mode'), dates = box.querySelector('.as-dates');
    const sync = () => { const m = mode.value; dates.classList.toggle('hidden', m === 'all'); box.querySelector('.as-to').classList.toggle('hidden', m !== 'range'); box.querySelector('.as-d2').classList.toggle('hidden', m !== 'range'); };
    mode.onchange = sync; sync();
    const go = () => { const c = read(box); if (c.needDate) { U.toast('請選日期'); return; } if (empty(c)) { U.toast('請輸入檔名或選日期'); return; } onGo(c); };
    box.querySelector('.as-go').onclick = go;
    box.querySelector('.as-q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  }
  return { read, empty, match, inTree, html, bind };
})();
