/* DAS LABS workstation layer: command palette (Ctrl or Cmd + K), keyboard shortcuts (?), presentation mode (Shift + P)
   and chart export, shared by the three consoles and bundled into the 3D viewers. It reads what is on the page (tabs,
   sections, charts) rather than keeping its own list, and never touches a solver input or result. */
(function () {
  'use strict';
  if (window.DASWorkstation) return;
  var providers = [];
  var shortcuts = [['Ctrl K', 'Command palette'], ['?', 'Keyboard shortcuts'], ['Shift P', 'Presentation mode']];
  var LABS = [
    ['PropulsionLab console', '/lab/'], ['PistonLab console', '/piston/'], ['ThrustLab console', '/thrust/'],
    ['Jet engines in 3D', '/jet/3d/'], ['Piston engines in 3D', '/piston/3d/'], ['Rocket engines in 3D', '/thrust/3d/'],
    ['Solid, hybrid and electric in 3D', '/thrust/3d/motors/'], ['Validation', '/validation/'], ['DAS LABS home', '/'],
  ];
  var css = '\
.ws-back{position:fixed;inset:0;z-index:9600;background:rgba(4,5,7,.62);display:flex;justify-content:center;align-items:flex-start;padding:12vh 16px 16px}\
.ws-back[hidden]{display:none}\
.ws-box{width:min(600px,100%);max-height:68vh;display:flex;flex-direction:column;background:#101216;color:#f4f4f5;border:1px solid rgba(255,255,255,.12);border-radius:10px;box-shadow:0 24px 70px rgba(0,0,0,.55);overflow:hidden;font:14px/1.45 Inter,-apple-system,"Segoe UI",system-ui,sans-serif}\
.ws-box input{width:100%;box-sizing:border-box;border:0;outline:0;border-bottom:1px solid rgba(255,255,255,.1);background:transparent;color:inherit;font:inherit;font-size:15px;padding:14px 16px}\
.ws-list{overflow:auto;padding:6px;margin:0;scrollbar-width:thin}\
.ws-group{font:500 10px/1.3 "JetBrains Mono",ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;color:rgba(244,244,245,.55);padding:10px 10px 5px}\
.ws-item{display:flex;justify-content:space-between;gap:16px;padding:8px 10px;border-radius:6px;cursor:pointer;color:rgba(244,244,245,.86)}\
.ws-item[aria-selected="true"]{background:rgba(255,255,255,.08);color:#fff;box-shadow:inset 2px 0 0 var(--accent,#7ba7eb)}\
.ws-item kbd,.ws-keys kbd{font:500 11px/1.6 "JetBrains Mono",ui-monospace,monospace;color:rgba(244,244,245,.7);white-space:nowrap}\
.ws-none{padding:18px 12px;color:rgba(244,244,245,.6)}\
.ws-keys{display:grid;grid-template-columns:auto 1fr;gap:9px 20px;margin:0;padding:16px 18px 20px;overflow:auto}\
.ws-keys dt{margin:0}.ws-keys dd{margin:0;color:rgba(244,244,245,.8)}\
.ws-head{padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.1);font-weight:600;display:flex;justify-content:space-between;align-items:center}\
.ws-head button{border:0;background:none;color:inherit;font:inherit;font-weight:400;cursor:pointer;padding:4px 8px;border-radius:5px}\
.ws-back :focus-visible{outline:2px solid var(--accent,#7ba7eb);outline-offset:-2px}.ws-back input:focus-visible{outline:0}\
.ws-note{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:9601;background:#101216;color:#f4f4f5;border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:9px 14px;font:13px Inter,system-ui,sans-serif}\
body.present .mission-bar,body.present .mission-footer,body.present .controls,body.present .hero-band,body.present #creator{display:none!important}\
body.present .workspace,body.present .console-grid,body.present .layout{grid-template-columns:1fr!important}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var back = document.createElement('div');
  back.className = 'ws-back';
  back.hidden = true;
  document.body.appendChild(back);
  var opener = null;
  var close = function () {
    if (back.hidden) return;
    back.hidden = true;
    back.innerHTML = '';
    if (opener && opener.isConnected) opener.focus({preventScroll: true});
  };
  back.addEventListener('pointerdown', function (e) {
    if (e.target === back) close();
  });
  // a dialog keeps the keyboard until it is closed
  back.addEventListener('keydown', function (e) {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') {
      var f = back.querySelectorAll('input,button');
      e.preventDefault();
      if (f.length > 1) f[document.activeElement === f[0] ? 1 : 0].focus();
    }
  });
  var note = function (text) {
    var n = document.createElement('div');
    n.className = 'ws-note';
    n.setAttribute('role', 'status');
    n.textContent = text;
    document.body.appendChild(n);
    setTimeout(function () {
      n.remove();
    }, 2600);
  };

  // ---------------------------------------------------------------- what this page offers
  var shown = function (e) {
    return e.getClientRects().length > 0;
  };
  var clean = function (s) {
    return (s || '').replace(/\s+/g, ' ').trim();
  };
  var chartName = function (c) {
    var fig = c.closest('figure,.graph-card,.card,.panel,section');
    var h = fig && fig.querySelector('figcaption,h2,h3,h4,.card-title');
    return clean(c.dataset.title || (h && h.textContent) || c.getAttribute('aria-label') || c.id || 'Chart').slice(0, 70);
  };
  var savePNG = function (c) {
    // on the page's own background, since the charts are drawn with light ink on a transparent canvas
    var o = document.createElement('canvas');
    o.width = c.width;
    o.height = c.height;
    var g = o.getContext('2d');
    g.fillStyle = getComputedStyle(document.body).backgroundColor;
    g.fillRect(0, 0, o.width, o.height);
    g.drawImage(c, 0, 0);
    o.toBlob(function (b) {
      save(b, chartName(c) + '.png', o.width + ' x ' + o.height);
    });
  };
  // a vector copy of a chart: the page's styles are written onto the shapes so the file stands on its own
  var INK = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'letter-spacing', 'text-anchor', 'dominant-baseline', 'display', 'visibility'];
  var saveSVG = function (v) {
    var r = v.getBoundingClientRect();
    var c = v.cloneNode(true);
    var from = v.querySelectorAll('*');
    c.querySelectorAll('*').forEach(function (e, i) {
      var cs = getComputedStyle(from[i]);
      e.setAttribute('style', INK.map(function (k) {
        return k + ':' + cs.getPropertyValue(k);
      }).join(';'));
    });
    c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    c.setAttribute('width', r.width);
    c.setAttribute('height', r.height);
    var vb = v.viewBox.baseVal;
    var b = vb && vb.width ? [vb.x, vb.y, vb.width, vb.height] : [0, 0, r.width, r.height];
    c.setAttribute('viewBox', b.join(' '));
    var bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('x', b[0]);
    bg.setAttribute('y', b[1]);
    bg.setAttribute('width', b[2]);
    bg.setAttribute('height', b[3]);
    bg.setAttribute('fill', getComputedStyle(document.body).backgroundColor);
    c.insertBefore(bg, c.firstChild);
    save(new Blob([new XMLSerializer().serializeToString(c)], {type: 'image/svg+xml'}), chartName(v) + '.svg', 'vector');
  };
  var save = function (blob, name, what) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name.replace(/\.\w+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + name.slice(name.lastIndexOf('.'));
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
    }, 4000);
    note('Saved ' + a.download + ' (' + what + ')');
  };
  // a button made of a name and a note reads as two words, not one
  var label = function (b) {
    var parts = [];
    var w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) if (clean(w.currentNode.data)) parts.push(clean(w.currentNode.data));
    return parts.length > 1 ? parts[0] + ': ' + parts.slice(1).join(' ') : parts[0] || '';
  };
  var present = function () {
    var on = document.body.classList.toggle('present');
    if (on && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(function () {});
    note(on ? 'Presentation mode. Shift P or Escape to leave.' : 'Presentation mode off');
    window.dispatchEvent(new Event('resize'));
  };
  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && document.body.classList.contains('present')) {
      document.body.classList.remove('present');
      window.dispatchEvent(new Event('resize'));
    }
  });
  var pageCommands = function () {
    var out = [];
    document.querySelectorAll('.console-tabs button,.console-tabs a,.mode-opt,.etype,[data-ws-command]').forEach(function (b) {
      if (shown(b)) out.push({group: 'Go to', name: b.dataset.wsCommand || label(b), run: function () {
        b.click();
        b.scrollIntoView({block: 'nearest'});
      }});
    });
    document.querySelectorAll('main h2,main h3').forEach(function (h) {
      var t = clean(h.textContent);
      if (t && shown(h)) out.push({group: 'Section', name: t.slice(0, 80), run: function () {
        var calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
        h.scrollIntoView({block: 'start', behavior: calm ? 'auto' : 'smooth'});
      }});
    });
    document.querySelectorAll('main canvas').forEach(function (c) {
      var gl = c.id === 'cfd' || c.id === 'engineViewerCanvas';
      if (shown(c) && !gl && c.width > 40) out.push({group: 'Export chart (PNG)', name: chartName(c), run: function () {
        savePNG(c);
      }});
    });
    document.querySelectorAll('main svg').forEach(function (v) {
      if (shown(v) && v.getBoundingClientRect().width > 200 && v.querySelector('text')) out.push({group: 'Export chart (SVG)', name: chartName(v), run: function () {
        saveSVG(v);
      }});
    });
    return out;
  };
  var commands = function () {
    var list = [];
    providers.forEach(function (p) {
      list = list.concat(p() || []);
    });
    list = list.concat(pageCommands());
    list.push({group: 'Workspace', name: 'Presentation mode', keys: 'Shift P', run: present});
    list.push({group: 'Workspace', name: 'Keyboard shortcuts', keys: '?', run: help});
    LABS.forEach(function (l) {
      if (l[1] !== location.pathname) list.push({group: 'Open', name: l[0], run: function () {
        location.href = l[1];
      }});
    });
    return list;
  };

  // ---------------------------------------------------------------- the palette
  var open = function () {
    if (!back.hidden) return close();
    opener = document.activeElement;
    var all = commands();
    back.innerHTML = '<div class="ws-box" role="dialog" aria-modal="true" aria-label="Command palette"><input type="text" role="combobox" aria-expanded="true" aria-controls="ws-list" aria-label="Type a command" placeholder="Type a command" autocomplete="off" spellcheck="false"><div class="ws-list" id="ws-list" role="listbox" aria-label="Commands"></div></div>';
    back.hidden = false;
    var inp = back.querySelector('input');
    var box = back.querySelector('.ws-list');
    var hits = [];
    var at = 0;
    var mark = function () {
      box.querySelectorAll('.ws-item').forEach(function (e, i) {
        e.setAttribute('aria-selected', String(i === at));
        if (i === at) {
          e.scrollIntoView({block: 'nearest'});
          inp.setAttribute('aria-activedescendant', e.id);
        }
      });
    };
    var run = function (i) {
      var c = hits[i];
      if (!c) return;
      close();
      c.run();
    };
    var draw = function () {
      var words = inp.value.toLowerCase().split(/\s+/).filter(Boolean);
      hits = all.filter(function (c) {
        var s = (c.group + ' ' + c.name).toLowerCase();
        return words.every(function (w) {
          return s.indexOf(w) >= 0;
        });
      });
      at = 0;
      box.innerHTML = '';
      var last = '';
      hits.forEach(function (c, i) {
        if (c.group !== last) {
          last = c.group;
          var g = document.createElement('div');
          g.className = 'ws-group';
          g.setAttribute('role', 'presentation');
          g.textContent = last;
          box.appendChild(g);
        }
        var e = document.createElement('div');
        e.className = 'ws-item';
        e.id = 'ws-i' + i;
        e.setAttribute('role', 'option');
        var s = document.createElement('span');
        s.textContent = c.name;
        e.appendChild(s);
        if (c.keys) {
          var k = document.createElement('kbd');
          k.textContent = c.keys;
          e.appendChild(k);
        }
        e.onclick = function () {
          run(i);
        };
        e.onpointermove = function () {
          if (at !== i) {
            at = i;
            mark();
          }
        };
        box.appendChild(e);
      });
      if (!hits.length) box.innerHTML = '<div class="ws-none">No command matches that.</div>';
      mark();
    };
    inp.oninput = draw;
    inp.onkeydown = function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (hits.length) at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
        mark();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        run(at);
      }
    };
    draw();
    inp.focus();
  };
  var help = function () {
    opener = document.activeElement;
    back.innerHTML = '<div class="ws-box" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts"><div class="ws-head"><span>Keyboard shortcuts</span><button type="button">Close</button></div><dl class="ws-keys"></dl></div>';
    back.querySelector('.ws-keys').innerHTML = shortcuts.map(function (s) {
      return '<dt><kbd>' + s[0] + '</kbd></dt><dd>' + s[1] + '</dd>';
    }).join('');
    back.hidden = false;
    var b = back.querySelector('button');
    b.onclick = close;
    b.focus();
  };
  var typing = function (e) {
    return e.target.closest && e.target.closest('input:not([type=range]):not([type=checkbox]),select,textarea,[contenteditable=true]');
  };
  addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      open();
    } else if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    else if (e.key === '?') {
      e.preventDefault();
      help();
    } else if (e.shiftKey && e.key.toLowerCase() === 'p') present();
    else if (e.key === 'Escape' && document.body.classList.contains('present')) present();
  });
  window.DASWorkstation = {
    /** fn returns [{group, name, keys?, run}] each time the palette opens */
    provide: function (fn) {
      providers.push(fn);
    },
    shortcut: function (keys, what) {
      shortcuts.push([keys, what]);
    },
    open: open, help: help, present: present, note: note, typing: typing,
  };
})();
