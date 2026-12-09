/* AIFIX Qualitative Data Explorer: a port of the Streamlit app (aifix-explorer)
   to plain JavaScript + Plotly. Data comes from assets/explorer-data.json,
   exported from the CFIR extraction spreadsheet. */
(function () {
  'use strict';

  var BAR = '#E07B39';       // barrier
  var FAC = '#0E9FB5';       // facilitator
  var MIX = '#7A8C99';
  var INK = '#0B2233', MUTED = '#5E717D';
  var PALETTE = ['#0A3550', '#0E9FB5', '#F2B544', '#E07B39', '#7FD3DF', '#5B7FA6', '#9CC5A1', '#C76E8A'];
  var FONT = 'Inter, system-ui, sans-serif';

  var D, state = { countries: [], sectors: [], domains: [], tab: 'network', nQuotes: 3, maxChars: 250, labels: true, selected: null };

  // ------------------------------------------------------------ helpers
  function $(s, el) { return (el || document).querySelector(s); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function uniq(a) { return Array.from(new Set(a)); }
  function count(rows, key) { var m = new Map(); rows.forEach(function (r) { var k = key(r); if (k == null) return; m.set(k, (m.get(k) || 0) + 1); }); return m; }
  function people(rows) { return new Set(rows.filter(function (r) { return r.p != null; }).map(function (r) { return r.p; })).size; }
  function who(r) { return [r.r, r.k].filter(Boolean).join(', '); }
  function shortenText(q, max) {
    q = String(q).replace(/\s+/g, ' ').trim();
    if (q.length <= max) return q;
    var cut = q.slice(0, max - 1), sp = cut.lastIndexOf(' ');
    return (sp > 0 ? cut.slice(0, sp) : cut) + '…';
  }
  function wrapText(s, width) {
    var words = s.split(' '), lines = [], line = '';
    words.forEach(function (w) {
      if (line && (line + ' ' + w).length > width) { lines.push(line); line = w; }
      else line = line ? line + ' ' + w : w;
    });
    if (line) lines.push(line);
    return lines.map(esc).join('<br>');
  }
  function quotesHtml(sub, n, maxChars) {
    var q = sub.filter(function (r) { return r.q; }), shown = q.slice(0, n);
    if (!shown.length) return '<i>No verbatim quotes</i>';
    return shown.map(function (r) {
      return wrapText(shortenText(r.q, maxChars), 70) + '<br><i>— ' + esc(who(r)) + '</i>';
    }).join('<br><br>') + '<br><br><i>Showing ' + shown.length + ' of ' + q.length + ' quotes. Click node to read all.</i>';
  }
  function textColour(hex) {
    var h = hex.replace('#', ''), rgb = [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; });
    var lin = rgb.map(function (c) { return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] > 0.3 ? INK : '#fff';
  }
  function sectorLabel(s) { return D.sectorLabels[s] || s; }

  function filtered() {
    return D.excerpts.filter(function (r) {
      return state.countries.indexOf(r.k) > -1 && state.domains.indexOf(r.d) > -1 && state.sectors.indexOf(r.s) > -1;
    });
  }
  function domainsIn(rows) { return D.domains.filter(function (d) { return rows.some(function (r) { return r.d === d; }); }); }

  // ------------------------------------------------------------ filters
  function pills(id, options, key, label) {
    var box = document.getElementById(id);
    box.innerHTML = '';
    options.forEach(function (o) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'pill'; b.textContent = label ? label(o) : o;
      b.setAttribute('aria-pressed', 'true');
      b.addEventListener('click', function () {
        var arr = state[key], i = arr.indexOf(o);
        if (i > -1) arr.splice(i, 1); else arr.push(o);
        b.setAttribute('aria-pressed', i > -1 ? 'false' : 'true');
        state.selected = null;
        render();
        if (key === 'countries') syncPills();
      });
      box.appendChild(b);
    });
  }
  function resetFilters() {
    state.countries = D._countries.slice(); state.sectors = D._sectors.slice(); state.domains = D.domains.slice();
    state.selected = null;
    document.querySelectorAll('.fpanel .pill').forEach(function (b) { b.setAttribute('aria-pressed', 'true'); });
    render();
  }
  // keep the country pills in step when a site card toggles a country
  function syncPills() {
    document.querySelectorAll('#fCountry .pill').forEach(function (b) {
      b.setAttribute('aria-pressed', state.countries.indexOf(b.textContent) > -1 ? 'true' : 'false');
    });
  }
  function filterSummary() {
    var full = { countries: D._countries, sectors: D._sectors, domains: D.domains }, changed = false;
    document.querySelectorAll('.fgroup').forEach(function (g) {
      var key = g.dataset.key, n = state[key].length, all = full[key].length;
      if (n !== all) changed = true;
      $('.fbtn b', g).textContent = n === all ? 'All' : n === 0 ? 'None' : n + ' of ' + all;
      g.classList.toggle('narrowed', n !== all);
    });
    $('#fReset').hidden = !changed;
  }
  function closePanels(except) {
    document.querySelectorAll('.fgroup').forEach(function (g) {
      if (g === except) return;
      $('.fbtn', g).setAttribute('aria-expanded', 'false'); $('.fpanel', g).hidden = true;
    });
  }

  // ------------------------------------------------------------ summary + sites
  function renderSummary(rows) {
    $('#mParticipants').textContent = people(rows);
    $('#mCountries').textContent = uniq(rows.map(function (r) { return r.k; }).filter(Boolean)).length;
    $('#mExcerpts').textContent = rows.length;
    $('#mConstructs').textContent = uniq(rows.map(function (r) { return r.c; }).filter(Boolean)).length;
  }

  function renderSites() {
    var box = $('#siteList');
    if (!box.childNodes.length) {
      D._countries.forEach(function (c) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'site'; b.dataset.country = c;
        b.innerHTML = '<b>' + esc(c) + '</b><span>' + esc(D.countryDescriptions[c] || '') + '</span>';
        b.title = (D.countryDescriptions[c] || c) + ' (click to show or hide)';
        b.addEventListener('click', function () {
          var i = state.countries.indexOf(c);
          if (i > -1) state.countries.splice(i, 1); else state.countries.push(c);
          state.selected = null; syncPills(); render();
        });
        box.appendChild(b);
      });
    }
    box.querySelectorAll('.site').forEach(function (b) {
      b.setAttribute('aria-pressed', state.countries.indexOf(b.dataset.country) > -1 ? 'true' : 'false');
    });
  }

  // ------------------------------------------------------------ network
  function buildNetwork(rows, k) {
    var doms = domainsIn(rows), colors = {};
    doms.forEach(function (d, i) { colors[d] = PALETTE[i % PALETTE.length]; });
    var nmax = Math.max.apply(null, Array.from(count(rows, function (r) { return r.c ? r.d + '\u0000' + r.c : null; }).values()));

    var DOM_FONT = 14 * k, CON_FONT = 12 * k, DOM_CHAR_W = 0.65 * DOM_FONT, DOM_LINE_H = 1.25 * DOM_FONT, CHAR_W = 0.58 * CON_FONT;
    var DOM_SIZE = Math.max.apply(null, [64 * k].concat(doms.map(function (d) {
      var w = d.split(' '); return Math.ceil(Math.hypot(Math.max.apply(null, w.map(function (x) { return x.length; })) * DOM_CHAR_W, w.length * DOM_LINE_H)) + 10 * k;
    })));
    var GAP = 8 * k, DOM_GAP = 36 * k;
    function shortName(c, d) { return d === 'Innovation' && c.indexOf('Innovation ') === 0 ? c.slice(11) : c; }
    function nodeSize(n) { return (12 + 26 * Math.sqrt(n / nmax)) * k; }

    var groups = doms.map(function (d) {
      var sub = rows.filter(function (r) { return r.d === d; });
      var cons = Array.from(count(sub, function (r) { return r.c; }).entries())
        .sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
      var k = cons.length, slots = [];
      for (var j = 0; j < k; j++) slots.push(j);
      slots.sort(function (a, b) { return Math.abs(a - (k - 1) / 2) - Math.abs(b - (k - 1) / 2) || a - b; });
      var ordered = new Array(k);
      cons.forEach(function (c, rank) { ordered[slots[rank]] = c; });
      return { d: d, sub: sub, cons: cons, ordered: ordered };
    });

    var n = doms.length, arc = 0;
    groups.forEach(function (g) { g.ordered.forEach(function (c) { arc += nodeSize(c[1]) + GAP; }); });
    arc += DOM_GAP * (n > 1 ? n : 0);
    var Rout = Math.max(arc / (2 * Math.PI), 200 * k), pxr = arc / (2 * Math.PI);
    var theta = Math.PI / 2 + (DOM_GAP / 2) / pxr, all = [];
    groups.forEach(function (g) {
      var angs = [];
      g.ordered.forEach(function (c) { var w = (nodeSize(c[1]) + GAP) / pxr; angs.push(theta - w / 2); theta -= w; });
      theta -= DOM_GAP / pxr; all.push(angs);
    });
    var mids = all.map(function (a) { return (a[0] + a[a.length - 1]) / 2; });
    var Rin = 0;
    if (n > 1) {
      var tau = 2 * Math.PI, minSep = Infinity;
      for (var i = 0; i < n; i++) minSep = Math.min(minSep, (((mids[i] - mids[(i + 1) % n]) % tau) + tau) % tau);
      var need = (DOM_SIZE + 30 * k) / (2 * Math.sin(Math.min(minSep, Math.PI) / 2));
      Rin = Math.max(Rout * 0.45, need);
      var limit = Rout - DOM_SIZE / 2 - 60 * k;
      if (Rin > limit) Rout = Rin + DOM_SIZE / 2 + 60 * k;
    }

    var ex = [], ey = [], Dn = { x: [], y: [], size: [], color: [], text: [], tcolor: [], hover: [], cd: [] },
        Cn = { x: [], y: [], size: [], color: [], hover: [], cd: [] }, labels = [], bx = [], by = [];
    groups.forEach(function (g, gi) {
      var mid = mids[gi], hx = Rin * Math.cos(mid), hy = Rin * Math.sin(mid);
      Dn.x.push(hx); Dn.y.push(hy); Dn.size.push(DOM_SIZE); Dn.color.push(colors[g.d]);
      Dn.text.push('<b>' + esc(g.d).replace(/ /g, '<br>') + '</b>'); Dn.tcolor.push(textColour(colors[g.d]));
      Dn.hover.push('<b>' + esc(g.d) + '</b><br>' + g.sub.length + ' excerpts · ' + g.cons.length + ' constructs · ' + people(g.sub) +
        ' participants<br>Top: ' + esc(g.cons.slice(0, 3).map(function (c) { return c[0]; }).join(', ')) + '<br><br><i>Click node to read all quotes.</i>');
      Dn.cd.push(['domain', g.d, '']);
      g.ordered.forEach(function (c, ci) {
        var a = all[gi][ci], size = nodeSize(c[1]), x = Rout * Math.cos(a), y = Rout * Math.sin(a);
        var csub = g.sub.filter(function (r) { return r.c === c[0]; });
        ex.push(hx, x, null); ey.push(hy, y, null);
        Cn.x.push(x); Cn.y.push(y); Cn.size.push(size); Cn.color.push(colors[g.d]);
        bx.push((Rout + size / 2) * Math.cos(a)); by.push((Rout + size / 2) * Math.sin(a));
        Cn.hover.push('<b>' + esc(c[0]) + '</b><br>' + esc(g.d) + '<br>' + c[1] + ' excerpts · ' + people(csub) + ' participants<br><br>' +
          quotesHtml(csub, state.nQuotes, state.maxChars));
        Cn.cd.push(['construct', g.d, c[0]]);
        if (state.labels) {
          var t = shortName(c[0], g.d), w = CHAR_W * t.length, rEnd = Rout + size / 2 + 6 * k + w, rLab = Rout + size / 2 + 6 * k + w / 2;
          bx.push(rEnd * Math.cos(a)); by.push(rEnd * Math.sin(a));
          var deg = Math.atan2(Math.sin(a), Math.cos(a)) * 180 / Math.PI;
          labels.push({ x: rLab * Math.cos(a), y: rLab * Math.sin(a), xref: 'x', yref: 'y', text: esc(t), showarrow: false,
            font: { size: CON_FONT, color: INK, family: FONT }, textangle: (deg >= -90 && deg <= 90) ? -deg : 180 - deg, xanchor: 'center', yanchor: 'middle' });
        }
      });
    });
    bx = bx.concat(Dn.x); by = by.concat(Dn.y);
    var pad = 15 * k, xr = [Math.min.apply(null, bx) - pad, Math.max.apply(null, bx) + pad], yr = [Math.min.apply(null, by) - pad, Math.max.apply(null, by) + pad];
    var hl = { bgcolor: '#fff', bordercolor: '#D5DEE4', font: { color: INK, size: 12, family: FONT }, align: 'left' };
    return {
      data: [
        { x: ex, y: ey, mode: 'lines', hoverinfo: 'skip', line: { color: 'rgba(120,140,155,.35)', width: 1 } },
        { x: Cn.x, y: Cn.y, mode: 'markers', customdata: Cn.cd, hovertext: Cn.hover, hovertemplate: '%{hovertext}<extra></extra>', hoverlabel: hl,
          marker: { size: Cn.size, color: Cn.color, line: { width: 1, color: '#fff' } } },
        { x: Dn.x, y: Dn.y, mode: 'markers+text', text: Dn.text, textposition: 'middle center', textfont: { size: DOM_FONT, color: Dn.tcolor, family: FONT },
          customdata: Dn.cd, hovertext: Dn.hover, hovertemplate: '%{hovertext}<extra></extra>', hoverlabel: hl,
          marker: { size: Dn.size, color: Dn.color, line: { width: 2, color: '#fff' } } }
      ],
      layout: {
        showlegend: false, height: Math.round(yr[1] - yr[0]), width: Math.round(xr[1] - xr[0]), margin: { l: 0, r: 0, t: 0, b: 0 }, annotations: labels,
        xaxis: { visible: false, range: xr, fixedrange: false }, yaxis: { visible: false, range: yr, scaleanchor: 'x' },
        plot_bgcolor: 'rgba(0,0,0,0)', paper_bgcolor: 'rgba(0,0,0,0)', hovermode: 'closest', dragmode: 'pan', font: { family: FONT }
      }
    };
  }

  function renderNetwork(rows) {
    var el = $('#network'), W = el.parentNode.clientWidth - 2, fig = buildNetwork(rows, 1);
    var k = Math.max(0.6, Math.min(1, W / fig.layout.width));
    if (k < 1) fig = buildNetwork(rows, k);
    if (fig.layout.width < W) fig.layout.width = W;
    el.style.width = fig.layout.width + 'px';
    el._range = { x: fig.layout.xaxis.range.slice(), y: fig.layout.yaxis.range.slice() };
    Plotly.react(el, fig.data, fig.layout, { displayModeBar: false });
    if (!el._clickBound) {
      el.on('plotly_click', function (ev) {
        var p = ev.points && ev.points[0];
        if (!p || !p.customdata) return;
        state.selected = p.customdata;
        renderQuotes(filtered());
        $('#quotes').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      el._clickBound = true;
    }
  }

  function renderQuotes(rows) {
    var box = $('#quotes');
    if (!state.selected) { box.hidden = true; box.innerHTML = ''; return; }
    var kind = state.selected[0], dom = state.selected[1], con = state.selected[2];
    var sel = rows.filter(function (r) { return r.d === dom && (kind !== 'construct' || r.c === con); });
    var title = kind === 'construct' ? esc(dom) + ' <span>›</span> ' + esc(con) : esc(dom);
    sel = sel.filter(function (r) { return r.q; });
    if (!sel.length && kind === 'construct') { state.selected = null; box.hidden = true; return; }
    var interp = kind === 'construct' ? D.interpretations[con] : null;
    function col(name, cls, list) {
      return '<div class="qcol ' + cls + '"><h4>' + name + ' <small>' + list.length + ' excerpt' + (list.length === 1 ? '' : 's') + '</small></h4>' +
        (list.length ? list.map(function (r) { return '<blockquote>' + esc(r.q) + '<cite>— ' + esc(who(r)) + '</cite></blockquote>'; }).join('') : '<p class="none">No excerpts</p>') + '</div>';
    }
    var B = sel.filter(function (r) { return r.v === 'Barrier'; }), M = sel.filter(function (r) { return r.v === 'Mixed'; }),
        F = sel.filter(function (r) { return r.v === 'Facilitator'; }), U = sel.filter(function (r) { return !r.v; });
    box.innerHTML = '<div class="qhead"><h3>' + title + '</h3><button type="button" class="qclose" aria-label="Close quotes">×</button></div>' +
      (interp ? '<div class="interp"><b>Interpretation</b>' + esc(interp) + '</div>' : '') +
      '<p class="small">' + sel.length + ' verbatim excerpts. Excerpts without a barrier, facilitator or mixed label are shown separately.</p>' +
      '<div class="qgrid">' + col('Barrier', 'b', B) + col('Mixed', 'm', M) + col('Facilitator', 'f', F) + '</div>' +
      (U.length ? '<details class="unl"><summary>Unclassified excerpts (' + U.length + ')</summary>' +
        U.map(function (r) { return '<blockquote>' + esc(r.q) + '<cite>— ' + esc(who(r)) + '</cite></blockquote>'; }).join('') + '</details>' : '');
    box.hidden = false;
    $('.qclose', box).addEventListener('click', function () { state.selected = null; renderQuotes(rows); });
  }

  // ------------------------------------------------------------ barriers & facilitators
  function bfCounts(ex, keys) {
    // unique participants per (domain, construct) on each side
    var m = new Map();
    ex.forEach(function (r) {
      var k = r.d + '\u0000' + r.c;
      if (!m.has(k)) m.set(k, { d: r.d, c: r.c, B: new Set(), F: new Set() });
      m.get(k)[r.v === 'Barrier' ? 'B' : 'F'].add(r.p);
    });
    var out = keys ? keys.map(function (k) { var v = m.get(k.d + '\u0000' + k.c); return { d: k.d, c: k.c, B: v ? v.B.size : 0, F: v ? v.F.size : 0 }; })
                   : Array.from(m.values()).map(function (v) { return { d: v.d, c: v.c, B: v.B.size, F: v.F.size }; });
    return out;
  }
  function sortCounts(arr) {
    return arr.map(function (x) { x.t = x.B + x.F; return x; }).filter(function (x) { return x.t > 0; })
      .sort(function (a, b) { return D.domains.indexOf(a.d) - D.domains.indexOf(b.d) || b.t - a.t || (a.c < b.c ? -1 : 1); });
  }
  function domainShapes(order, xref, xBracket) {
    var shapes = [], ann = [], i = 0;
    while (i < order.length) {
      var j = i; while (j + 1 < order.length && order[j + 1].d === order[i].d) j++;
      if (i > 0) shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: i - 0.5, y1: i - 0.5, line: { color: '#AAB6BF', width: 0.8, dash: 'dash' } });
      shapes.push({ type: 'line', xref: 'paper', x0: xBracket, x1: xBracket, yref: 'y', y0: i - 0.35, y1: j + 0.35, line: { color: '#AAB6BF', width: 1.5 } });
      ann.push({ xref: 'paper', x: xBracket + 0.01, yref: 'y', y: (i + j) / 2, xanchor: 'left', showarrow: false, align: 'left',
        text: '<b>' + esc(order[i].d).replace(/ \(/, '<br>(') + '</b>', font: { size: 11, color: MUTED } });
      i = j + 1;
    }
    return { shapes: shapes, ann: ann };
  }
  function absTicks(lim) {
    var step = Math.max(1, Math.ceil(lim / 4)), vals = [];
    for (var v = -Math.floor(lim / step) * step; v <= lim; v += step) vals.push(v);
    return { tickvals: vals, ticktext: vals.map(function (v) { return String(Math.abs(v)); }) };
  }

  function renderBF(rows) {
    var ex = rows.filter(function (r) { return (r.v === 'Barrier' || r.v === 'Facilitator') && r.p != null && r.c; });
    var nMixed = rows.filter(function (r) { return r.v === 'Mixed'; }).length, nUnl = rows.filter(function (r) { return !r.v; }).length;
    var host = $('#bf');
    if (!ex.length) { host.innerHTML = '<p class="warn">No excerpts labelled as barrier or facilitator match the current filters.</p>'; return; }
    if (!$('#bfAll', host)) {
      host.innerHTML = '<h3>Barriers and facilitators by construct</h3><div id="bfAll" class="plot"></div><p class="cap" id="bfCap"></p>' +
        '<h3>By country</h3><div class="hscroll"><div id="bfCountry" class="plot"></div></div><p class="cap">Each panel counts the unique participants from that country (n) who raised each construct as a barrier or a facilitator.</p>' +
        '<h3>By participant sector</h3><div class="hscroll"><div id="bfSector" class="plot"></div></div><p class="cap">Each panel counts the unique participants from that sector (n) who raised each construct as a barrier or a facilitator.</p>';
    }
    var order = sortCounts(bfCounts(ex)), y = order.map(function (_, i) { return i; });
    var lim = Math.max.apply(null, order.map(function (o) { return Math.max(o.B, o.F); })) + 1, nPart = people(ex);
    var ds = domainShapes(order, 'x', 1.02), ticks = absTicks(lim), h = Math.max(380, 26 * order.length + 110);
    var hov = order.map(function (o) { return '<b>' + esc(o.c) + '</b><br>' + esc(o.d); });
    Plotly.react('bfAll', [
      { type: 'bar', orientation: 'h', y: y, x: order.map(function (o) { return -o.B; }), marker: { color: BAR }, name: 'Barrier',
        customdata: order.map(function (o, i) { return [hov[i], o.B]; }), hovertemplate: '%{customdata[0]}<br>Barrier: %{customdata[1]} participants<extra></extra>' },
      { type: 'bar', orientation: 'h', y: y, x: order.map(function (o) { return o.F; }), marker: { color: FAC }, name: 'Facilitator',
        customdata: order.map(function (o, i) { return [hov[i], o.F]; }), hovertemplate: '%{customdata[0]}<br>Facilitator: %{customdata[1]} participants<extra></extra>' }
    ], {
      barmode: 'relative', bargap: 0.3, height: h, font: { family: FONT, size: 12, color: INK }, showlegend: false,
      margin: { l: 250, r: 170, t: 40, b: 50 }, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      xaxis: { range: [-lim, lim], tickvals: ticks.tickvals, ticktext: ticks.ticktext, zeroline: true, zerolinecolor: INK, gridcolor: '#E6ECEF',
        title: { text: 'Number of participants (n = ' + nPart + ')', font: { size: 12 } }, fixedrange: true },
      yaxis: { tickvals: y, ticktext: order.map(function (o) { return o.c; }), autorange: 'reversed', fixedrange: true, automargin: true },
      shapes: ds.shapes,
      annotations: ds.ann.concat([
        { xref: 'paper', yref: 'paper', x: 0.25, y: 1.02, yanchor: 'bottom', showarrow: false, text: '<b>◄ Barrier</b>', font: { color: BAR, size: 13 } },
        { xref: 'paper', yref: 'paper', x: 0.75, y: 1.02, yanchor: 'bottom', showarrow: false, text: '<b>Facilitator ►</b>', font: { color: FAC, size: 13 } }])
    }, { displayModeBar: false, responsive: true });
    $('#bfCap').textContent = 'Bars show the number of unique participants (n = ' + nPart + ') who raised each construct as a barrier or a facilitator. ' +
      'A participant who raised the same construct as both is counted on both sides, so the two sides cannot be added together. Excluded: ' +
      nMixed + ' mixed excerpts and ' + nUnl + ' excerpts without a label.';

    renderGroups('bfCountry', ex, order, function (r) { return r.k; }, null, null);
    renderGroups('bfSector', ex, order, function (r) { return r.s; }, sectorLabel, Object.keys(D.sectorLabels));
  }

  function renderGroups(id, ex, order, key, label, prefer) {
    var present = uniq(ex.map(key).filter(Boolean)), groups;
    if (prefer) { groups = prefer.filter(function (g) { return present.indexOf(g) > -1; }); groups = groups.concat(present.filter(function (g) { return groups.indexOf(g) < 0; }).sort()); }
    else groups = present.sort();
    var keys = order.map(function (o) { return { d: o.d, c: o.c }; }), y = order.map(function (_, i) { return i; });
    var per = groups.map(function (g) { var gx = ex.filter(function (r) { return key(r) === g; }); return { g: g, rows: bfCounts(gx, keys), n: people(gx) }; });
    var lim = Math.max.apply(null, per.map(function (p) { return Math.max.apply(null, p.rows.map(function (r) { return Math.max(r.B, r.F); })); })) + 1;
    var n = groups.length, panelW = 170, left = 250, right = 150, width = left + right + n * panelW, gap = 0.02;
    var traces = [], layout = {
      barmode: 'relative', bargap: 0.3, height: Math.max(380, 26 * order.length + 150), width: Math.max(width, 700), showlegend: false,
      font: { family: FONT, size: 11, color: INK }, margin: { l: left, r: right, t: 70, b: 50 }, paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      yaxis: { tickvals: y, ticktext: order.map(function (o) { return o.c; }), autorange: 'reversed', fixedrange: true }, annotations: [], shapes: []
    };
    var ticks = absTicks(lim);
    per.forEach(function (p, i) {
      var ax = i === 0 ? '' : String(i + 1), x0 = i / n + (i ? gap / 2 : 0), x1 = (i + 1) / n - (i < n - 1 ? gap / 2 : 0);
      layout['xaxis' + ax] = { domain: [x0, x1], range: [-lim, lim], tickvals: ticks.tickvals, ticktext: ticks.ticktext, zeroline: true, zerolinecolor: INK, gridcolor: '#E6ECEF', fixedrange: true, anchor: 'y' };
      var title = label ? label(p.g) : p.g;
      layout.annotations.push({ xref: 'paper', yref: 'paper', x: (x0 + x1) / 2, y: 1.01, yanchor: 'bottom', showarrow: false,
        text: '<b>' + wrapText(title, 20) + '</b><br>(n = ' + p.n + ')', font: { size: 11 } });
      var hov = p.rows.map(function (r) { return '<b>' + esc(title) + '</b><br>' + esc(r.c); });
      traces.push({ type: 'bar', orientation: 'h', xaxis: 'x' + ax, yaxis: 'y', y: y, x: p.rows.map(function (r) { return -r.B; }), marker: { color: BAR },
        customdata: p.rows.map(function (r, j) { return [hov[j], r.B]; }), hovertemplate: '%{customdata[0]}<br>Barrier: %{customdata[1]}<extra></extra>' });
      traces.push({ type: 'bar', orientation: 'h', xaxis: 'x' + ax, yaxis: 'y', y: y, x: p.rows.map(function (r) { return r.F; }), marker: { color: FAC },
        customdata: p.rows.map(function (r, j) { return [hov[j], r.F]; }), hovertemplate: '%{customdata[0]}<br>Facilitator: %{customdata[1]}<extra></extra>' });
    });
    var ds = domainShapes(order, 'x', 1.02);
    layout.shapes = ds.shapes; layout.annotations = layout.annotations.concat(ds.ann);
    Plotly.react(id, traces, layout, { displayModeBar: false });
  }

  // ------------------------------------------------------------ render loop
  function render() {
    var rows = filtered();
    renderSummary(rows);
    renderSites();
    filterSummary();
    var empty = !rows.length;
    $('#emptyMsg').hidden = !empty;
    $('#tool').hidden = empty;
    if (empty) return;
    if (state.tab === 'network') { renderNetwork(rows); renderQuotes(rows); }
    else renderBF(rows);
  }

  function init(data) {
    D = data;
    D._countries = uniq(D.excerpts.map(function (r) { return r.k; }).filter(Boolean)).sort();
    D._sectors = uniq(D.excerpts.map(function (r) { return r.s; }).filter(Boolean)).sort();
    state.countries = D._countries.slice(); state.sectors = D._sectors.slice(); state.domains = D.domains.slice();
    pills('fCountry', D._countries, 'countries');
    pills('fSector', D._sectors, 'sectors', sectorLabel);
    pills('fDomain', D.domains, 'domains');
    $('#fReset').addEventListener('click', resetFilters);
    document.querySelectorAll('.fgroup').forEach(function (g) {
      var btn = $('.fbtn', g), panel = $('.fpanel', g);
      btn.addEventListener('click', function () {
        var open = panel.hidden;
        closePanels(g); panel.hidden = !open; btn.setAttribute('aria-expanded', open);
      });
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.fgroup')) closePanels(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePanels(); });

    // zoom buttons for the network
    document.querySelectorAll('.zoom button').forEach(function (b) {
      b.addEventListener('click', function () {
        var el = $('#network');
        if (b.dataset.z === 'reset') { Plotly.relayout(el, { 'xaxis.range': el._range.x.slice(), 'yaxis.range': el._range.y.slice() }); return; }
        var f = b.dataset.z === 'in' ? 0.75 : 1 / 0.75, xa = el.layout.xaxis.range, ya = el.layout.yaxis.range;
        function sc(r) { var c = (r[0] + r[1]) / 2, h = (r[1] - r[0]) / 2 * f; return [c - h, c + h]; }
        Plotly.relayout(el, { 'xaxis.range': sc(xa), 'yaxis.range': sc(ya) });
      });
    });

    // tool tabs
    document.querySelectorAll('.xtabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.tab = b.dataset.tab;
        document.querySelectorAll('.xtabs button').forEach(function (o) { o.setAttribute('aria-selected', o === b); });
        $('#paneNetwork').hidden = state.tab !== 'network';
        $('#paneBF').hidden = state.tab !== 'bf';
        $('#netOpts').hidden = state.tab !== 'network';
        render();
      });
    });
    // network options
    var nq = $('#oQuotes'), mc = $('#oChars'), lb = $('#oLabels');
    function opt() {
      state.nQuotes = +nq.value; state.maxChars = +mc.value; state.labels = lb.checked;
      $('#oQuotesV').textContent = nq.value; $('#oCharsV').textContent = mc.value;
      renderNetwork(filtered());
    }
    nq.addEventListener('input', opt); mc.addEventListener('input', opt); lb.addEventListener('change', opt);

    var rt;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () { if (state.tab === 'network' && filtered().length) renderNetwork(filtered()); }, 250);
    });

    $('#xLoading').hidden = true;
    $('#xApp').hidden = false;
    render();
  }

  fetch('assets/explorer-data.json')
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init)
    .catch(function () { $('#xLoading').textContent = 'The explorer data could not be loaded. Please refresh the page.'; });
})();
