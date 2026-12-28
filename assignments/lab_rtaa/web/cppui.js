/* The C++ Benchmark tab. The page cannot run native code, so tools/serve.py
   runs cpp/rtaa_bench for it and keeps every finished execution in results/.
   This tab starts runs, lists executions, and shows one (A) the way the
   browser Benchmark tab does -- Table 1, Figure 9, the time budget, the
   findings -- plus every individual run, one maze at a time, and a
   comparison against a second execution (B), C++ or browser. */

(function () {
  'use strict';
  var B = window.RTAABench, R = window.RTAA, V = window.RTAAViews, INF = Infinity;
  var $ = function (id) { return document.getElementById(id); };
  var fmt = B.fmt, la = B.la, NAME = V.NAME;
  var PAGE = 100;

  var S = { list: [], cache: {}, aId: null, bId: null, A: null, Asum: null, Bres: null, Bsum: null,
            page: 0, maze: null, polling: null, server: true, verify: null };

  function api(path, body) {
    var opts = { headers: { 'X-RTAA': '1' } };
    if (body !== undefined) { opts.method = 'POST'; opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    return fetch(path, opts).then(function (r) {
      return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || r.statusText); return d; });
    });
  }
  function laOf(res, j) { var c = res.configs[j]; return c.method === 'astar' ? INF : B.fromJsonLa(c.lookahead); }
  function cfgLabel(res, j) { var c = res.configs[j]; return NAME[c.method] + (c.method === 'astar' ? '' : ', lookahead ' + la(laOf(res, j))); }
  function usps(r) { return r[3] ? r[5] / r[3] : NaN; }       // microseconds per search
  // "C++ (clang 17.0.0 (clang-1700.6.4.2), -O2)" -> "C++ -O2"; "JavaScript (Chrome/152…)" -> "JavaScript, Chrome"
  function short(e) {
    if (/^C\+\+/.test(e)) return 'C++' + (/-O\d/.test(e) ? ' ' + e.match(/-O\d/)[0] : '');
    var b = String(e).match(/(Chrome|Firefox|Safari|Node)/);
    return /^JavaScript/.test(e) ? 'JavaScript' + (b ? ', ' + b[0] : '') : e;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // ---- settings and running ----------------------------------------------------------
  function settings() {
    var size = Math.max(5, Math.min(301, Math.round(+$('cSize').value) || 151));
    if (size % 2 === 0) size++;
    $('cSize').value = size;
    var mazes = Math.max(1, Math.min(10000, Math.round(+$('cMazes').value) || 1));
    $('cMazes').value = mazes;
    var methods = ['rtaa', 'lrta', 'astar'].filter(function (m) { return $('c' + m[0].toUpperCase() + m.slice(1)).checked; });
    var las = B.parseLookaheads($('cLas').value);
    return { size: size, mazes: mazes, seed: Math.max(1, Math.round(+$('cSeed').value) || 1),
             lookaheads: las.map(function (v) { return v === INF ? null : v; }), methods: methods, nLa: las.length,
             ties: $('cTies').value };
  }
  function estimate() {
    var z = settings();
    var n = z.nLa * ((z.methods.indexOf('rtaa') >= 0) + (z.methods.indexOf('lrta') >= 0)) + (z.methods.indexOf('astar') >= 0);
    // measured on 151x151: about 0.016 s per configuration per maze, scaling with the cell count
    var secs = n * z.mazes * 0.016 * Math.pow(z.size / 151, 2.6);
    $('cEstimate').textContent = n + ' configurations × ' + z.mazes.toLocaleString('en-US') + ' mazes = ' +
      (n * z.mazes).toLocaleString('en-US') + ' runs, roughly ' + clock(secs * 1000) + ' on this machine.';
  }
  ['cSize', 'cMazes', 'cSeed', 'cLas', 'cRtaa', 'cLrta', 'cAstar'].forEach(function (id) { $(id).addEventListener('input', estimate); });
  $('cPaper').onclick = function () {
    $('cSize').value = B.PAPER.size; $('cMazes').value = B.PAPER.mazes; $('cLas').value = B.PAPER.lookaheads;
    $('cRtaa').checked = $('cLrta').checked = $('cAstar').checked = true; estimate();
  };
  $('cQuick').onclick = function () { $('cSize').value = 151; $('cMazes').value = 20; $('cLas').value = B.PAPER.lookaheads; estimate(); };

  function clock(ms) {
    var s = Math.round(ms / 1000), m = Math.floor(s / 60);
    return m >= 60 ? Math.floor(m / 60) + ':' + ('0' + m % 60).slice(-2) + ':' + ('0' + s % 60).slice(-2) : m + ':' + ('0' + s % 60).slice(-2);
  }
  function lock(on) {
    ['cSize', 'cMazes', 'cSeed', 'cLas', 'cTies', 'cRtaa', 'cLrta', 'cAstar', 'cRun', 'cPaper', 'cQuick'].forEach(function (id) { $(id).disabled = on; });
    $('cStop').disabled = !on;
  }

  $('cRun').onclick = function () {
    var z = settings();
    if (!z.methods.length || !z.lookaheads.length) { $('cProgress').textContent = 'Pick at least one method and one lookahead.'; return; }
    $('cProgress').textContent = 'Starting… (the first run builds the C++ program)';
    api('/api/cpp/run', { size: z.size, mazes: z.mazes, seed: z.seed, lookaheads: z.lookaheads, methods: z.methods, ties: z.ties })
      .then(function () { lock(true); poll(); })
      .catch(function (e) { $('cProgress').textContent = 'Could not start: ' + e.message; });
  };
  $('cStop').onclick = function () { api('/api/cpp/stop', {}).catch(function () {}); };

  function poll() {
    clearTimeout(S.polling);
    api('/api/cpp/status').then(function (st) {
      var frac = st.total ? st.done / st.total : 0;
      $('cBar').style.width = (100 * frac).toFixed(1) + '%';
      if (st.running) {
        lock(true);
        var txt = 'Running ' + st.id + ' · ' + st.done.toLocaleString('en-US') + ' of ' + (st.total || '?').toLocaleString('en-US') +
          ' runs · ' + clock(st.elapsed * 1000) + ' elapsed';
        if (frac > 0.01) txt += ' · about ' + clock(st.elapsed * 1000 / frac - st.elapsed * 1000) + ' left';
        $('cProgress').textContent = txt;
        S.polling = setTimeout(poll, 500);
      } else {
        lock(false);
        if (st.finished && st.finished !== S.lastFinished) {
          S.lastFinished = st.finished;
          $('cProgress').textContent = 'Finished: ' + st.finished + ' (' + clock(st.elapsed * 1000) + ').';
          refreshList(st.finished);
        } else if (st.error) {
          $('cProgress').textContent = 'Last run ' + st.error + '.';
        }
      }
    }).catch(function () { S.server = false; lock(false); });
  }

  // ---- the list of executions ----------------------------------------------------------
  function refreshList(selectA) {
    return api('/api/cpp/runs').then(function (d) {
      S.server = true;
      var local = S.list.filter(function (m) { return m.local; });
      S.list = local.concat(d.runs);
      if (selectA) { S.aId = selectA; S.page = 0; S.maze = null; }
      if (!S.aId && S.list.length) {
        var cpp = S.list.filter(function (m) { return /^C\+\+/.test(m.engine); })[0];
        S.aId = (cpp || S.list[0]).id;
      }
      $('cListNote').textContent = d.binary ? '' : 'The C++ program is not built yet; the first Run builds it (make in cpp/).';
      drawList();
      return select();
    }).catch(function () {
      S.server = false;
      $('cListNote').innerHTML = 'No server: start the page with <code>python3 assignments/lab_rtaa/tools/serve.py</code> ' +
        'to run C++ from here. You can still open a results file.';
      ['cRun', 'cRefresh'].forEach(function (id) { $(id).disabled = true; });
      drawList();
      return select();
    });
  }
  function drawList() {
    var head = '<thead><tr><th>A</th><th>B</th><th>engine</th><th class="n">size</th><th class="n">mazes</th><th class="n">configs</th>' +
               '<th class="n">runs</th><th>ties</th><th class="n">took</th><th>file</th></tr></thead><tbody>';
    if (!S.list.length) head += '<tr><td class="empty" colspan="10">No executions yet. Press Run.</td></tr>';
    S.list.forEach(function (m) {
      var st = m.settings || {};
      var nCfg = (st.lookaheads || []).length * ((st.methods || []).filter(function (x) { return x !== 'astar'; }).length) +
                 ((st.methods || []).indexOf('astar') >= 0 ? 1 : 0);
      head += '<tr class="' + (m.id === S.aId ? 'sel' : '') + '" data-id="' + esc(m.id) + '">' +
        '<td class="radio"><input type="radio" name="cA" ' + (m.id === S.aId ? 'checked' : '') + '></td>' +
        '<td class="radio"><input type="radio" name="cB" ' + (m.id === S.bId ? 'checked' : '') + '></td>' +
        '<td title="' + esc(m.engine) + '">' + esc(short(String(m.engine))) + '</td><td class="n">' + (st.size || '') + '</td>' +
        '<td class="n">' + (st.mazes || '') + '</td><td class="n">' + nCfg + '</td><td class="n">' + (m.runs || 0).toLocaleString('en-US') + '</td><td>' + (st.ties || 'fixed') + '</td>' +
        '<td class="n">' + (m.elapsedSec != null ? clock(m.elapsedSec * 1000) : '') + '</td><td>' + esc(m.id) + '</td></tr>';
    });
    $('cRuns').innerHTML = head + '</tbody>';
  }
  $('cRuns').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    var id = tr.dataset.id;
    if (e.target.name === 'cB') S.bId = S.bId === id ? null : id;
    else { S.aId = id; S.page = 0; S.maze = null; if (S.bId === id) S.bId = null; }
    drawList();
    select();
  });
  $('cRefresh').onclick = function () { refreshList(); };
  $('cOpen').onclick = function () { $('cFile').click(); };
  $('cFile').onchange = function () {
    var f = this.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var d = JSON.parse(rd.result);
        if (d.format !== 'rtaa-bench-1') throw new Error('not an rtaa-bench-1 results file');
        var id = 'file: ' + f.name;
        S.cache[id] = d;
        S.list = S.list.filter(function (m) { return m.id !== id; });
        S.list.unshift({ id: id, local: true, engine: d.engine, settings: d.settings, runs: d.runs.length, elapsedSec: d.elapsedSec });
        S.aId = id; S.page = 0; S.maze = null;
        drawList(); select();
      } catch (err) { $('cListNote').textContent = 'Could not open ' + f.name + ': ' + err.message; }
    };
    rd.readAsText(f);
    this.value = '';
  };

  function load(id) {
    if (!id) return Promise.resolve(null);
    if (S.cache[id]) return Promise.resolve(S.cache[id]);
    return fetch('/results/' + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) throw new Error('could not load ' + id);
      return r.json();
    }).then(function (d) { S.cache[id] = d; return d; });
  }
  function select() {
    return Promise.all([load(S.aId), load(S.bId)]).then(function (ab) {
      S.A = ab[0]; S.Asum = S.A ? B.summarize(S.A) : null;
      S.Bres = ab[1]; S.Bsum = S.Bres ? B.summarize(S.Bres) : null;
      buildCfgSelect();
      paint();
    }).catch(function (e) { $('cListNote').textContent = e.message; });
  }

  // ---- painting ---------------------------------------------------------------------------
  function paint() {
    if ($('page-cpp').hidden) return;
    var rows = S.Asum ? S.Asum.rows : [];
    var tag = S.A ? ' — ' + short(S.A.engine) + ', ' + S.A.settings.size + ' × ' + S.A.settings.size + ', ' +
              S.A.settings.mazes + ' mazes' : '';
    $('cFigLegend').textContent = 'Figure 9 — execution A' + tag;
    var picked = V.drawBudget(rows, { per: 'cPer', slider: 'cBudget', val: 'cBudgetVal', out: 'cBudgetOut' });
    V.drawTable(rows, { table: 'cT1', legend: 'cT1Legend' }, picked, 'No execution selected. Run one, or open a results file.');
    $('cT1Legend').textContent = $('cT1Legend').textContent.replace('Table 1', 'Table 1, execution A');
    V.drawKey('cKey');
    V.drawChart('cFigExp', 'exp', rows);
    V.drawChart('cFigCost', 'cost', rows);
    V.drawChart('cFigTime', 'timeUs', rows);
    V.drawFindings(S.Asum, 'cFindings');
    drawCompare();
    drawRuns();
    drawMaze();
    drawHist();
  }
  $('cPer').onchange = paint;
  $('cBudget').oninput = paint;

  // ---- A against B ---------------------------------------------------------------------------
  function drawCompare() {
    var t = $('cCompare');
    if (!S.A || !S.Bres) {
      $('cCmpNote').textContent = S.A ? 'Pick a second execution as B (the B column above) to compare it with A.' : '';
      t.innerHTML = '';
      return;
    }
    var sa = S.A.settings, sb = S.Bres.settings;
    var sameMazes = sa.size === sb.size && sa.seed === sb.seed;
    var sameTies = B.tiesOf(S.A) === B.tiesOf(S.Bres);
    // run-by-run agreement, where the two executions share a maze and a configuration
    var key = function (res, r) { var c = res.configs[r[1]]; return r[0] + '|' + c.method + '|' + la(laOf(res, r[1])); };
    var bIndex = {};
    if (sameMazes) S.Bres.runs.forEach(function (r) { bIndex[key(S.Bres, r)] = r; });
    var agree = {}, shared = {};
    if (sameMazes) S.A.runs.forEach(function (r) {
      var o = bIndex[key(S.A, r)];
      if (!o) return;
      var k = S.A.configs[r[1]].method + '|' + laOf(S.A, r[1]);
      shared[k] = (shared[k] || 0) + 1;
      if (r[2] === o[2] && r[3] === o[3] && r[4] === o[4] && r[6] === o[6] && r[7] === o[7]) agree[k] = (agree[k] || 0) + 1;
    });
    var bRows = {};
    S.Bsum.rows.forEach(function (r) { bRows[r.method + '|' + r.lookahead] = r; });
    var ratios = [], totShared = 0, totAgree = 0;
    var html = '<thead><tr><th>method</th><th class="n">lookahead</th><th class="n">expansions A</th><th class="n">expansions B</th>' +
      '<th class="n">cost A</th><th class="n">cost B</th><th class="n">µs / search A</th><th class="n">µs / search B</th>' +
      '<th class="n">B ÷ A time</th><th class="n">identical runs</th></tr></thead><tbody>';
    S.Asum.rows.forEach(function (a) {
      var k = a.method + '|' + a.lookahead, b = bRows[k];
      if (!b) return;
      var ratio = b.usPerSearch / a.usPerSearch;
      if (isFinite(ratio)) ratios.push(ratio);
      var sh = shared[k] || 0, ag = agree[k] || 0;
      totShared += sh; totAgree += ag;
      html += '<tr><td>' + NAME[a.method] + '</td><td class="n">' + la(a.lookahead) + '</td><td class="n">' + fmt(a.exp) + '</td><td class="n">' + fmt(b.exp) +
        '</td><td class="n">' + fmt(a.cost) + '</td><td class="n">' + fmt(b.cost) + '</td><td class="n">' + fmt(a.usPerSearch) + '</td><td class="n">' +
        fmt(b.usPerSearch) + '</td><td class="n">' + (isFinite(ratio) ? ratio.toFixed(2) + '×' : '—') + '</td>' +
        (sameMazes ? '<td class="n' + (sameTies ? (ag === sh ? ' good' : ' bad') : '') + '">' + ag + ' of ' + sh + '</td>' : '<td class="n">—</td>') + '</tr>';
    });
    t.innerHTML = html + '</tbody>';
    ratios.sort(function (x, y) { return x - y; });
    var med = ratios.length ? ratios[Math.floor(ratios.length / 2)] : NaN;
    var note = 'A: ' + short(S.A.engine) + ' · B: ' + short(S.Bres.engine) + '. ';
    if (sameMazes && !sameTies) {
      note += 'Same mazes, different tie-breaking (A: ' + B.tiesOf(S.A) + ', B: ' + B.tiesOf(S.Bres) + '): runs are expected to differ, ' +
              'and the difference is what tie-breaking alone does. ';
    } else if (sameMazes) {
      note += totAgree === totShared
        ? 'Same mazes (size ' + sa.size + ', seed ' + sa.seed + '): all ' + totShared.toLocaleString('en-US') +
          ' shared runs are identical, cell for cell, so the time columns compare equal work. '
        : totAgree + ' of ' + totShared + ' shared runs are identical: the engines disagree somewhere, so treat the timings with care. ';
    } else note += 'Different mazes (size or seed differ): averages compare, individual runs do not. ';
    if (isFinite(med)) note += 'Median over configurations: B takes ' + med.toFixed(2) + '× as long per search as A.';
    if (/Chrome|Firefox|Safari/.test(S.A.engine + S.Bres.engine))
      note += ' Careful with that ratio: a browser blurs its clock (to between 5 and 100 µs) on purpose, and a search at a small ' +
              'lookahead takes well under a microsecond, so browser times there are mostly blur. The counts compare exactly; ' +
              'for time, compare C++ against C++.';
    $('cCmpNote').textContent = note;
    $('cCmpLegend').textContent = 'A against B';
  }

  // ---- every run ------------------------------------------------------------------------------
  function buildCfgSelect() {
    var sel = $('cRunCfg'), keep = sel.value;
    var html = '<option value="all">all configurations</option>';
    if (S.A) S.A.configs.forEach(function (c, j) { html += '<option value="' + j + '">' + cfgLabel(S.A, j) + '</option>'; });
    sel.innerHTML = html;
    if (keep && sel.querySelector('option[value="' + keep + '"]')) sel.value = keep;
  }
  function filteredRuns() {
    if (!S.A) return [];
    var cfg = $('cRunCfg').value, sort = $('cRunSort').value;
    var runs = S.A.runs.filter(function (r) { return cfg === 'all' || r[1] === +cfg; });
    if (sort !== 'maze') {
      var f = sort === 'usps' ? usps : function (r) { return r[+sort]; };
      runs = runs.slice().sort(function (x, y) { return f(y) - f(x); });
    }
    return runs;
  }
  function drawRuns() {
    var runs = filteredRuns(), pages = Math.max(1, Math.ceil(runs.length / PAGE));
    S.page = Math.min(S.page, pages - 1);
    var slice = runs.slice(S.page * PAGE, S.page * PAGE + PAGE);
    var html = '<thead><tr><th class="n">maze</th><th>method</th><th class="n">lookahead</th><th class="n">expansions</th><th class="n">searches</th>' +
      '<th class="n">cost</th><th class="n">search µs</th><th class="n">µs / search</th><th class="n">h raised / update</th><th>goal</th></tr></thead><tbody>';
    if (!slice.length) html += '<tr><td class="empty" colspan="10">No runs.</td></tr>';
    slice.forEach(function (r) {
      var c = S.A.configs[r[1]];
      html += '<tr class="click' + (r[0] === S.maze ? ' sel' : '') + '" data-maze="' + r[0] + '"><td class="n">' + r[0] + '</td><td>' + NAME[c.method] +
        '</td><td class="n">' + (c.method === 'astar' ? '—' : la(laOf(S.A, r[1]))) + '</td><td class="n">' + fmt(r[2]) + '</td><td class="n">' + fmt(r[3]) +
        '</td><td class="n">' + fmt(r[4]) + '</td><td class="n">' + fmt(r[5]) + '</td><td class="n">' + fmt(usps(r)) + '</td><td class="n">' +
        (c.method === 'astar' || !r[6] ? '—' : fmt(r[7] / r[6])) + '</td><td>' + (r[8] ? 'yes' : '<b>no</b>') + '</td></tr>';
    });
    $('cRunTable').innerHTML = html + '</tbody>';
    $('cPage').textContent = runs.length ? 'runs ' + (S.page * PAGE + 1).toLocaleString('en-US') + '–' +
      Math.min(runs.length, S.page * PAGE + PAGE).toLocaleString('en-US') + ' of ' + runs.length.toLocaleString('en-US') : '';
    $('cRunLegend').textContent = 'Every run of A — one row per maze and configuration; click a row to see that maze';
  }
  $('cRunCfg').onchange = function () { S.page = 0; drawRuns(); drawHist(); };
  $('cRunSort').onchange = function () { S.page = 0; drawRuns(); };
  $('cPrev').onclick = function () { S.page = Math.max(0, S.page - 1); drawRuns(); };
  $('cNext').onclick = function () { S.page++; drawRuns(); };
  $('cRunTable').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-maze]');
    if (!tr) return;
    S.maze = +tr.dataset.maze;
    drawRuns(); drawMaze();
  });

  // ---- one maze -------------------------------------------------------------------------------
  function drawMaze() {
    var t = $('cMazeTable');
    $('cInspect').disabled = true;
    if (!S.A || S.maze === null) {
      $('cMazeLegend').textContent = 'One maze';
      t.innerHTML = '<tbody><tr><td class="empty">Click a run to see every configuration on its maze.</td></tr></tbody>';
      $('cMazeNote').textContent = '';
      return;
    }
    var runs = S.A.runs.filter(function (r) { return r[0] === S.maze; });
    var maze = B.mazeAt(S.maze, S.A.settings.size, S.A.settings.seed);
    var hstar = R.goalDistances(maze, maze.wall, 4)[maze.start];
    $('cMazeLegend').textContent = 'Maze ' + S.maze + ' — shortest route ' + fmt(hstar);
    var html = '<thead><tr><th>method</th><th class="n">lookahead</th><th class="n">expansions</th><th class="n">searches</th>' +
      '<th class="n">cost</th><th class="n">cost ÷ shortest</th><th class="n">µs / search</th></tr></thead><tbody>';
    runs.forEach(function (r) {
      var c = S.A.configs[r[1]];
      html += '<tr><td>' + NAME[c.method] + '</td><td class="n">' + (c.method === 'astar' ? '—' : la(laOf(S.A, r[1]))) + '</td><td class="n">' +
        fmt(r[2]) + '</td><td class="n">' + fmt(r[3]) + '</td><td class="n">' + fmt(r[4]) + '</td><td class="n">' + (r[4] / hstar).toFixed(2) +
        '</td><td class="n">' + fmt(usps(r)) + '</td></tr>';
    });
    t.innerHTML = html + '</tbody>';
    var small = S.A.settings.size <= 41;
    $('cInspect').disabled = !small;
    $('cMazeNote').textContent = small ? 'The inspector rebuilds this maze from its seed and replays it step by step: the same run, cell for cell.'
      : 'Mazes up to 41 × 41 open in the inspector (this one is ' + S.A.settings.size + '): a step-by-step replay of a bigger one is too long to scrub.';
  }
  $('cInspect').onclick = function () {
    if (!S.A || S.maze === null || !window.RTAAInspector) return;
    var cfg = $('cRunCfg').value, c = cfg === 'all' ? S.A.configs[0] : S.A.configs[+cfg];
    window.RTAAInspector.openMaze(B.mazeAt(S.maze, S.A.settings.size, S.A.settings.seed), c.method,
                                  c.method === 'astar' ? INF : B.fromJsonLa(c.lookahead),
                                  B.tiesOf(S.A), B.tieSeedAt(S.maze, S.A.settings.seed));
    document.querySelector('.tabs button[data-tab="inspector"]').click();
  };

  // ---- spread across mazes: a histogram of one measure, one configuration ----------------------
  function drawHist() {
    var box = $('cHist');
    box.innerHTML = '';
    if (!S.A) return;
    var cfg = $('cRunCfg').value, j = cfg === 'all' ? 0 : +cfg;
    var metric = $('cHistMetric').value, f = metric === 'usps' ? usps : function (r) { return r[+metric]; };
    var vals = S.A.runs.filter(function (r) { return r[1] === j && r[8]; }).map(f).filter(isFinite);
    $('cHistLegend').textContent = 'Spread across mazes — ' + cfgLabel(S.A, j) + (cfg === 'all' ? ' (pick one under Show)' : '');
    if (vals.length < 2) { box.innerHTML = '<div class="empty">Not enough runs.</div>'; return; }
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var bins = Math.min(24, Math.max(5, Math.ceil(Math.sqrt(vals.length)))), w = (hi - lo) / bins || 1;
    var counts = new Array(bins).fill(0);
    vals.forEach(function (v) { counts[Math.min(bins - 1, Math.floor((v - lo) / w))]++; });
    var W = Math.max(220, box.clientWidth), H = Math.max(140, box.clientHeight), pl = 34, pr = 10, pt = 10, pb = 26;
    var top = V.niceMax(Math.max.apply(null, counts));
    var el = V.el, svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H });
    var bw = (W - pl - pr) / bins;
    [0, top / 2, top].forEach(function (v) {
      var y = pt + (H - pt - pb) * (1 - v / top);
      svg.appendChild(el('line', { x1: pl, x2: W - pr, y1: y, y2: y, stroke: v ? '#ececec' : '#808080' }));
      svg.appendChild(el('text', { x: pl - 4, y: y + 3, 'text-anchor': 'end' }, String(Math.round(v))));
    });
    var tip = document.createElement('div');
    tip.className = 'tip';
    counts.forEach(function (n, k) {
      var x = pl + k * bw, h = (H - pt - pb) * n / top;
      var bar = el('rect', { x: x + 1, y: H - pb - h, width: Math.max(1, bw - 2), height: h, fill: V.COLOR.rtaa });
      svg.appendChild(bar);
      var hit = el('rect', { x: x, y: pt, width: bw, height: H - pt - pb, fill: 'transparent' });
      hit.addEventListener('mousemove', function () {
        tip.innerHTML = fmt(lo + k * w) + ' – ' + fmt(lo + (k + 1) * w) + '<br><b>' + n + '</b> maze' + (n === 1 ? '' : 's');
        tip.style.display = 'block';
        tip.style.left = Math.min((x + bw) * box.clientWidth / W + 4, box.clientWidth - tip.offsetWidth - 4) + 'px';
        tip.style.top = '6px';
      });
      hit.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
      svg.appendChild(hit);
    });
    svg.appendChild(el('text', { x: pl, y: H - 8 }, fmt(lo)));
    svg.appendChild(el('text', { x: W - pr, y: H - 8, 'text-anchor': 'end' }, fmt(hi)));
    svg.appendChild(el('text', { x: (pl + W - pr) / 2, y: H - 8, 'text-anchor': 'middle' },
                       { 4: 'trajectory cost', 2: 'expansions', usps: 'µs per search' }[metric] + ' (n = ' + vals.length + ')'));
    box.appendChild(svg);
    box.appendChild(tip);
  }
  $('cHistMetric').onchange = drawHist;

  // ---- verify A against the browser engine -------------------------------------------------------
  $('cVerify').onclick = function () {
    if (!S.A) return;
    if (S.verify) { S.verify.stop = true; return; }
    var n = Math.max(1, Math.round(+$('cVerifyN').value) || 10), st = S.A.settings;
    var runs = S.A.runs.filter(function (r) { return r[0] < n; });
    var v = S.verify = { stop: false, i: 0, bad: 0, mazes: {} };
    $('cVerify').textContent = 'Stop verifying';
    (function chunk() {
      var until = performance.now() + 40;
      while (v.i < runs.length && performance.now() < until && !v.stop) {
        var r = runs[v.i++], c = S.A.configs[r[1]];
        var m = v.mazes[r[0]] || (v.mazes = {}, v.mazes[r[0]] = B.mazeAt(r[0], st.size, st.seed));
        var js = R.run(m, { method: c.method, lookahead: c.method === 'astar' ? INF : B.fromJsonLa(c.lookahead), record: false,
                            ties: B.tiesOf(S.A), tieSeed: B.tieSeedAt(r[0], st.seed) }).stats;
        if (js.expansions !== r[2] || js.episodes !== r[3] || js.cost !== r[4] || js.updates !== r[6] || js.hIncrease !== r[7]) v.bad++;
      }
      $('cCmpNote').textContent = 'Verifying A against the browser engine: ' + v.i + ' of ' + runs.length + ' runs checked, ' + v.bad + ' mismatched.';
      if (v.i < runs.length && !v.stop) return setTimeout(chunk, 0);
      $('cCmpNote').textContent = (v.stop ? 'Stopped after ' + v.i + ' runs: ' : '') +
        (v.bad ? v.bad + ' of ' + v.i + ' runs differ from the browser engine.'
               : 'All ' + v.i + ' runs of mazes 0–' + (n - 1) + ' match the browser engine exactly: same expansions, searches, cost, updates and h increase.');
      $('cVerify').textContent = 'Verify A against JavaScript';
      S.verify = null;
    })();
  };

  window.RTAATabs = window.RTAATabs || {};
  window.RTAATabs.cpp = function () {
    if (!S.listed) { S.listed = true; refreshList().then(poll); } else paint();
  };
  var rt = null;
  window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(paint, 120); });
  estimate();
})();
