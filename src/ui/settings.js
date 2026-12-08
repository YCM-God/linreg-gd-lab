/**
 * 设置与原理 · 玻璃层（classic script，无构建、file:// 可用）。
 *
 * 约束：
 * - 加载时不访问 DOM：测试会在只有 window/console 的 vm 里直接加载本文件；
 * - 正文一律 createElement + textContent，不拼接 HTML 字符串；
 * - 所有 DOM 操作都先判空，元素缺失时安全 no-op；
 * - 内容数据来自 window.LG_SETTINGS_CONTENT（由 settingsContent.js 提供）。
 */
(function () {
  'use strict';

  window.LGUI = window.LGUI || {};

  var STORAGE_KEY = 'lg.glassClarity.v1';
  var DEFAULT_CLARITY = 64;
  var MAX_CLARITY = 100;

  /* 运行期状态（不读取 DOM） */
  var isOpenFlag = false;
  var clarity = DEFAULT_CLARITY;
  var lastFocused = null;
  var keyBound = false;
  var chromeBound = false;

  /* ------------------------------------------------------------------ *
   * 小工具：DOM 访问全部延迟到函数体内
   * ------------------------------------------------------------------ */

  function doc() {
    return typeof document === 'undefined' ? null : document;
  }

  function $(id) {
    var d = doc();
    if (!d || typeof d.getElementById !== 'function') return null;
    return d.getElementById(id);
  }

  function all(selector) {
    var d = doc();
    if (!d || typeof d.querySelectorAll !== 'function') return [];
    return Array.prototype.slice.call(d.querySelectorAll(selector));
  }

  function setText(id, text) {
    var node = $(id);
    if (node) node.textContent = String(text);
  }

  function make(tag, className) {
    var d = doc();
    if (!d || typeof d.createElement !== 'function') return null;
    var node = d.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function appendText(parent, tag, className, text) {
    var node = make(tag, className);
    if (!node) return null;
    node.textContent = text == null ? '' : String(text);
    parent.appendChild(node);
    return node;
  }

  function prefersReduced() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (err) {
      return false;
    }
  }

  function tierLabel(c) {
    if (c < 34) return '磨砂玻璃';
    if (c < 75) return '标准玻璃';
    return '通透玻璃';
  }

  /* ------------------------------------------------------------------ *
   * 纯函数：清晰度 → CSS 变量（测试直接调用）
   * ------------------------------------------------------------------ */

  function roundTo(value, digits) {
    var factor = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
  }

  /**
   * @param {number|string} value 0–100 的清晰度；非法/越界会被夹取。
   * @returns {{clarity:number, blur:number, tint:number, saturate:number}}
   */
  function clarityToVars(value) {
    var n;
    if (typeof value === 'number') {
      n = value;
    } else if (typeof value === 'string' && value.trim() !== '') {
      n = Number(value);
    } else {
      n = DEFAULT_CLARITY;
    }
    if (!Number.isFinite(n)) n = DEFAULT_CLARITY;
    n = Math.min(MAX_CLARITY, Math.max(0, n));
    n = Math.round(n);
    return {
      clarity: n,
      blur: roundTo((MAX_CLARITY - n) / MAX_CLARITY * 24, 1),
      tint: roundTo(0.90 - 0.28 * n / MAX_CLARITY, 3),
      saturate: roundTo(1.15 + 0.35 * n / MAX_CLARITY, 2)
    };
  }

  /* ------------------------------------------------------------------ *
   * 持久化（读写都不允许抛错）
   * ------------------------------------------------------------------ */

  function readStoredClarity() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null || raw === '') return null;
      var n = Number(raw);
      if (!Number.isFinite(n)) return null;
      return n;
    } catch (err) {
      return null;
    }
  }

  function writeStoredClarity(value) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return;
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch (err) {
      /* 隐私模式 / 配额不足：忽略，不打断交互 */
    }
  }

  /* ------------------------------------------------------------------ *
   * 清晰度应用
   * ------------------------------------------------------------------ */

  function applyToDom(vars) {
    var view = $('settings-view');
    if (view && view.style && typeof view.style.setProperty === 'function') {
      view.style.setProperty('--glass-blur', vars.blur + 'px');
      view.style.setProperty('--glass-tint', String(vars.tint));
      view.style.setProperty('--glass-saturate', String(vars.saturate));
      view.setAttribute('data-clarity', String(vars.clarity));
    }

    var slider = $('glass-clarity');
    if (slider) {
      slider.value = String(vars.clarity);
      slider.setAttribute('aria-valuetext', vars.clarity + '%，' + tierLabel(vars.clarity));
    }

    var output = $('glass-clarity-value');
    if (output) output.textContent = vars.clarity + '%';

    var presets = all('.settings-preset');
    for (var i = 0; i < presets.length; i += 1) {
      var preset = presets[i];
      var on = Number(preset.getAttribute('data-clarity')) === vars.clarity;
      preset.classList.toggle('is-on', on);
      preset.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function setClarity(value, opts) {
    var options = opts || {};
    var vars = clarityToVars(value == null ? DEFAULT_CLARITY : value);
    clarity = vars.clarity;
    applyToDom(vars);
    if (options.persist !== false) writeStoredClarity(clarity);
    return clarity;
  }

  function getClarity() {
    return clarity;
  }

  /* ------------------------------------------------------------------ *
   * 播报 / 与主应用通信
   * ------------------------------------------------------------------ */

  function announce(text) {
    var el = $('live-region');
    if (!el) return;
    el.textContent = '';
    if (typeof window.setTimeout === 'function') {
      window.setTimeout(function () { el.textContent = text; }, 30);
    } else {
      el.textContent = text;
    }
  }

  function emitModalChange(open) {
    var d = doc();
    if (!d || typeof d.dispatchEvent !== 'function') return;
    var Ctor = typeof window.CustomEvent === 'function' ? window.CustomEvent : null;
    if (!Ctor) return;
    try {
      d.dispatchEvent(new Ctor('lg:modal-change', { detail: { open: open } }));
    } catch (err) {
      /* 不支持 CustomEvent 的环境：静默降级 */
    }
  }

  /* ------------------------------------------------------------------ *
   * 焦点陷阱 / 键盘
   * ------------------------------------------------------------------ */

  function isVisible(el) {
    if (!el) return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length > 0) return true;
    return el.offsetParent !== null;
  }

  function focusables() {
    var shell = $('settings-shell');
    if (!shell || typeof shell.querySelectorAll !== 'function') return [];
    var nodes = shell.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), ' +
      'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    var list = [];
    for (var i = 0; i < nodes.length; i += 1) {
      if (isVisible(nodes[i])) list.push(nodes[i]);
    }
    return list;
  }

  function ensureKeyListener() {
    var d = doc();
    if (!d || keyBound || typeof d.addEventListener !== 'function') return;
    keyBound = true;
    d.addEventListener('keydown', onKeyDown, false);
  }

  function onKeyDown(ev) {
    if (!isOpenFlag || !ev) return;

    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
      close();
      return;
    }

    if (ev.key !== 'Tab') return;

    var list = focusables();
    if (!list.length) {
      ev.preventDefault();
      return;
    }

    var d = doc();
    var active = d ? d.activeElement : null;
    var first = list[0];
    var last = list[list.length - 1];
    var inside = list.indexOf(active) >= 0;

    if (ev.shiftKey) {
      if (!inside || active === first) {
        ev.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      ev.preventDefault();
      first.focus();
    }
  }

  /* ------------------------------------------------------------------ *
   * 打开 / 关闭
   * ------------------------------------------------------------------ */

  function open() {
    var d = doc();
    if (!d) return false;
    var view = $('settings-view');
    if (!view) return false;
    if (isOpenFlag) return true;

    lastFocused = d.activeElement || null;
    ensureKeyListener();

    view.hidden = false;
    isOpenFlag = true;

    var trigger = $('open-settings');
    if (trigger) trigger.setAttribute('aria-expanded', 'true');

    var app = typeof d.querySelector === 'function' ? d.querySelector('.app') : null;
    if (app && typeof app.setAttribute === 'function') app.setAttribute('inert', '');
    if (d.body && d.body.classList) d.body.classList.add('settings-open');

    var closeBtn = $('close-settings');
    if (closeBtn && typeof closeBtn.focus === 'function') closeBtn.focus();

    emitModalChange(true);
    announce('已打开「设置与原理」');
    return true;
  }

  function close() {
    var d = doc();
    if (!d) return false;
    var view = $('settings-view');
    if (!view) return false;

    var wasOpen = isOpenFlag;
    view.hidden = true;
    isOpenFlag = false;

    var trigger = $('open-settings');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');

    var app = typeof d.querySelector === 'function' ? d.querySelector('.app') : null;
    if (app && typeof app.removeAttribute === 'function') app.removeAttribute('inert');
    if (d.body && d.body.classList) d.body.classList.remove('settings-open');

    var target = lastFocused;
    lastFocused = null;
    var meaningful = target && target !== d.body && target !== d.documentElement;
    if (meaningful && typeof target.focus === 'function' &&
        typeof d.contains === 'function' && d.contains(target)) {
      target.focus();
    } else if (trigger && typeof trigger.focus === 'function') {
      trigger.focus();
    }

    if (wasOpen) {
      emitModalChange(false);
      announce('已关闭「设置与原理」');
    }
    return wasOpen;
  }

  function isOpen() {
    return isOpenFlag === true;
  }

  /* ------------------------------------------------------------------ *
   * 渲染（createElement / textContent only）
   * ------------------------------------------------------------------ */

  function renderSection(section, index) {
    if (!section || typeof section !== 'object') return null;

    var article = make('article', 'settings-section');
    if (!article) return null;
    if (section.id) article.id = 'settings-sec-' + section.id;

    var head = make('header', 'settings-sec-head');
    var indexSpan = make('span', 'settings-sec-index');
    var titleNode = make('h3', 'settings-sec-title');
    if (!head || !indexSpan || !titleNode) return null;
    indexSpan.textContent = section.index != null ? String(section.index) : ('0' + (index + 1));
    titleNode.textContent = section.title != null ? String(section.title) : '';
    head.appendChild(indexSpan);
    head.appendChild(titleNode);
    article.appendChild(head);

    if (section.summary) appendText(article, 'p', 'settings-summary', section.summary);

    var paragraphs = Array.isArray(section.paragraphs) ? section.paragraphs : [];
    for (var i = 0; i < paragraphs.length; i += 1) {
      if (paragraphs[i] == null) continue;
      appendText(article, 'p', 'settings-para', paragraphs[i]);
    }

    var formulas = Array.isArray(section.formulas) ? section.formulas : [];
    if (formulas.length) {
      var formulaBox = make('div', 'settings-formulas');
      for (var f = 0; f < formulas.length; f += 1) {
        var formula = formulas[f];
        if (!formula || typeof formula !== 'object') continue;
        var figure = make('figure', 'settings-formula');
        var expr = make('code', 'settings-formula-expr');
        expr.textContent = formula.expr == null ? '' : String(formula.expr);
        figure.appendChild(expr);
        if (formula.note != null) {
          var note = make('figcaption', 'settings-formula-note');
          note.textContent = String(formula.note);
          figure.appendChild(note);
        }
        formulaBox.appendChild(figure);
      }
      article.appendChild(formulaBox);
    }

    var points = Array.isArray(section.points) ? section.points : [];
    if (points.length) {
      var list = make('ul', 'settings-points');
      for (var p = 0; p < points.length; p += 1) {
        var point = points[p];
        if (!point || typeof point !== 'object') continue;
        var item = make('li', 'settings-point');
        if (point.label != null) {
          var label = make('strong', 'settings-point-label');
          label.textContent = String(point.label);
          item.appendChild(label);
        }
        if (point.text != null) {
          var text = make('span', 'settings-point-text');
          text.textContent = String(point.text);
          item.appendChild(text);
        }
        list.appendChild(item);
      }
      article.appendChild(list);
    }

    return article;
  }

  function setActiveJump(active) {
    var buttons = all('.settings-jump');
    for (var i = 0; i < buttons.length; i += 1) {
      var on = buttons[i] === active;
      buttons[i].classList.toggle('is-on', on);
      if (on) buttons[i].setAttribute('aria-current', 'true');
      else buttons[i].removeAttribute('aria-current');
    }
  }

  function jumpTo(button, sectionId) {
    var target = $('settings-sec-' + sectionId);
    if (target && typeof target.scrollIntoView === 'function') {
      try {
        target.scrollIntoView({ block: 'start', behavior: prefersReduced() ? 'auto' : 'smooth' });
      } catch (err) {
        target.scrollIntoView();
      }
    }
    setActiveJump(button);
  }

  function renderNav(sections) {
    var d = doc();
    var nav = $('settings-nav');
    if (!d || !nav || typeof d.createTextNode !== 'function') return;
    nav.textContent = '';

    for (var i = 0; i < sections.length; i += 1) {
      var section = sections[i];
      if (!section || typeof section !== 'object' || !section.id) continue;
      var button = make('button', 'settings-jump');
      if (!button) continue;
      button.type = 'button';
      button.setAttribute('data-target', 'settings-sec-' + section.id);

      var indexSpan = make('span');
      if (indexSpan) {
        indexSpan.textContent = section.index != null ? String(section.index) : ('0' + (i + 1));
        button.appendChild(indexSpan);
      }
      var label = section.shortTitle != null ? section.shortTitle : section.title;
      button.appendChild(d.createTextNode(label == null ? '' : String(label)));
      button.addEventListener('click', (function (btn, id) {
        return function () { jumpTo(btn, id); };
      })(button, section.id));

      nav.appendChild(button);
    }
  }

  function renderContent() {
    var body = $('settings-content');
    if (!body) return;

    var nav = $('settings-nav');
    if (nav) nav.textContent = '';
    body.textContent = '';

    var content = window.LG_SETTINGS_CONTENT;
    if (!content || typeof content !== 'object') {
      appendText(body, 'p', 'settings-empty', '内容载入失败');
      return;
    }

    if (content.eyebrow) setText('settings-eyebrow', content.eyebrow);
    if (content.title) setText('settings-title', content.title);
    if (content.lede) setText('settings-desc', content.lede);

    var sections = Array.isArray(content.sections) ? content.sections : [];
    renderNav(sections);

    for (var i = 0; i < sections.length; i += 1) {
      var article = renderSection(sections[i], i);
      if (article) body.appendChild(article);
    }
  }

  /* ------------------------------------------------------------------ *
   * 初始化
   * ------------------------------------------------------------------ */

  function bindChrome() {
    var d = doc();
    if (!d || typeof d.addEventListener !== 'function') return;

    var trigger = $('open-settings');
    if (trigger) {
      trigger.addEventListener('click', function () {
        if (isOpenFlag) close();
        else open();
      });
    }

    var closeBtn = $('close-settings');
    if (closeBtn) closeBtn.addEventListener('click', function () { close(); });

    var closers = all('[data-settings-close]');
    for (var c = 0; c < closers.length; c += 1) {
      (function (node) {
        node.addEventListener('click', function (ev) {
          if (ev.target === node) close();
        });
      })(closers[c]);
    }

    var slider = $('glass-clarity');
    if (slider) {
      slider.addEventListener('input', function (ev) {
        var next = ev && ev.target ? ev.target.value : slider.value;
        setClarity(next);
      });
    }

    var presets = all('.settings-preset');
    for (var p = 0; p < presets.length; p += 1) {
      (function (button) {
        button.addEventListener('click', function () {
          setClarity(button.getAttribute('data-clarity'));
        });
      })(presets[p]);
    }

    if (typeof window.addEventListener === 'function') {
      window.addEventListener('hashchange', function () {
        if (typeof location !== 'undefined' && location.hash === '#settings') open();
      });
    }
  }

  function init() {
    var d = doc();
    if (!d) return;

    if (!chromeBound) {
      bindChrome();
      chromeBound = true;
    }
    ensureKeyListener();

    var stored = readStoredClarity();
    setClarity(stored == null ? DEFAULT_CLARITY : stored, { persist: false });
    renderContent();

    if (typeof location !== 'undefined' && location.hash === '#settings') {
      // 让 app.js 先完成绑定（它会监听 lg:modal-change 以暂停播放）
      if (typeof window.setTimeout === 'function') {
        window.setTimeout(function () { open(); }, 0);
      } else {
        open();
      }
    }
  }

  function whenReady(fn) {
    if (typeof document === 'undefined') return;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn);
    } else {
      fn();
    }
  }

  /* 对外 API */
  var api = {
    DEFAULT_CLARITY: DEFAULT_CLARITY,
    STORAGE_KEY: STORAGE_KEY,
    clarityToVars: clarityToVars,
    open: open,
    close: close,
    isOpen: isOpen,
    getClarity: getClarity,
    setClarity: setClarity
  };

  window.LGUI.settings = api;

  whenReady(init);
})();
