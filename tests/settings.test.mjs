/**
 * 设置按钮 · 玻璃层「设置与原理」契约测试（2026-12-08）。
 *
 * 契约：docs/superpowers/specs/2026-12-08-settings-glass-panel.md
 * - §1 DOM（按钮 / 玻璃层 / 脚本顺序）；
 * - §2 settingsContent.js 内容数据；
 * - §3 settings.js 纯函数与无 DOM 安全性；
 * - §4 styles.css 玻璃样式；
 * - §7 测试契约。
 *
 * 注意：本文件在 node 里直接跑（`node --test` 在本沙箱 spawn EPERM）。
 * 其它 agent 尚未交付 settings.js / settingsContent.js 时，相关用例会失败；
 * 这是预期内的「等待并行交付」，不要为了让它们变绿而放宽断言。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ROOT, read, loadClassic, plain } from './_helpers.mjs';

const HTML = read('index.html');
const CSS = read('src/styles.css');

/** §1 里出现的全部 id（§7.1 要求 index.html 全覆盖）。 */
const SETTINGS_IDS = [
  'open-settings',
  'settings-view',
  'settings-shell',
  'settings-title',
  'settings-eyebrow',
  'settings-desc',
  'close-settings',
  'glass-clarity-label',
  'glass-clarity',
  'glass-clarity-value',
  'glass-preset-frosted',
  'glass-preset-standard',
  'glass-preset-clear',
  'settings-nav',
  'settings-content',
];

/** §1.3 的脚本顺序（必须精确一致）。 */
const EXPECTED_SCRIPTS = [
  'src/ui/kernel.js',
  'src/ui/presets.js',
  'src/ui/format.js',
  'src/ui/canvas.js',
  'src/ui/nonconvex.js',
  'src/ui/dataView.js',
  'src/ui/paramView.js',
  'src/ui/sliceView.js',
  'src/ui/nonconvexView.js',
  'src/ui/projection.js',
  'src/ui/particleModel.js',
  'src/ui/particlePage.js',
  'src/ui/settingsContent.js',
  'src/ui/settings.js',
  'src/app.js',
];

/** 本轮新增的两个 classic 脚本。 */
const NEW_SCRIPTS = ['src/ui/settingsContent.js', 'src/ui/settings.js'];

/** §3.1 的精确映射样例（用 plain() 消掉跨 realm 原型差异）。 */
const CLARITY_VARS = {
  0: { clarity: 0, blur: 24, tint: 0.9, saturate: 1.15 },
  64: { clarity: 64, blur: 8.6, tint: 0.721, saturate: 1.37 },
  100: { clarity: 100, blur: 0, tint: 0.62, saturate: 1.5 },
};

function assertFileExists(rel) {
  assert.ok(
    fs.existsSync(path.join(ROOT, rel)),
    `缺少文件：${rel}（等待对应 agent 交付；测试不应为此放宽）`,
  );
}

/** 取含有指定 id 的第一个开标签（跨行属性也能匹配）。 */
function tagById(html, id) {
  const tags = html.match(/<[a-zA-Z][^>]*>/g) || [];
  return tags.find((tag) => new RegExp(`(?:^|\\s)id="${id}"`).test(tag)) || null;
}

/** 取开标签上某个属性的值，没有则 null。 */
function attr(tag, name) {
  const m = tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`));
  return m ? m[1] : null;
}

/** 布尔属性（如 hidden）是否存在。 */
function hasBooleanAttr(tag, name) {
  return new RegExp(`(?:^|\\s)${name}(?=[\\s>])`).test(tag);
}

/** 只有文件存在才加载内容脚本，否则以断言失败收场（而不是 ENOENT 崩溃）。 */
function loadContent() {
  assertFileExists('src/ui/settingsContent.js');
  let content;
  assert.doesNotThrow(() => {
    content = loadClassic('src/ui/settingsContent.js', 'LG_SETTINGS_CONTENT');
  }, 'settingsContent.js 应能在无 DOM 的 vm 里加载');
  assert.ok(content && typeof content === 'object', 'window.LG_SETTINGS_CONTENT 未挂载');
  return content;
}

/** 只有文件存在才加载 UI 脚本，并取回 window.LGUI.settings。 */
function loadSettingsApi() {
  assertFileExists('src/ui/settings.js');
  let LGUI;
  assert.doesNotThrow(() => {
    LGUI = loadClassic('src/ui/settings.js', 'LGUI');
  }, 'settings.js 应能在无 DOM 的 vm 里加载并挂载 window.LGUI');
  assert.ok(LGUI && typeof LGUI === 'object', 'window.LGUI 未挂载');
  assert.ok(LGUI.settings && typeof LGUI.settings === 'object', 'window.LGUI.settings 未挂载');
  return LGUI.settings;
}

/** 递归收集一个内容节点里的所有字符串（用于整体文案断言）。 */
function collectText(node) {
  const parts = [];
  const walk = (value) => {
    if (typeof value === 'string') {
      parts.push(value);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (value && typeof value === 'object') {
      Object.values(value).forEach(walk);
    }
  };
  walk(node);
  return parts.join('\n');
}

test('index.html：设置相关 id 齐全（§7.1）', () => {
  const missing = SETTINGS_IDS.filter((id) => tagById(HTML, id) === null);
  assert.deepEqual(missing, [], `缺少设置相关 id：${missing.join(', ')}`);
});

test('index.html：设置按钮 / 玻璃层 ARIA 与滑杆属性正确（§1）', () => {
  const trigger = tagById(HTML, 'open-settings');
  assert.ok(trigger, '缺少 #open-settings 按钮');
  assert.equal(attr(trigger, 'aria-haspopup'), 'dialog', '#open-settings aria-haspopup 应为 dialog');
  assert.equal(attr(trigger, 'aria-controls'), 'settings-view', '#open-settings aria-controls 应为 settings-view');
  assert.equal(attr(trigger, 'aria-expanded'), 'false', '#open-settings aria-expanded 应为 false');

  const view = tagById(HTML, 'settings-view');
  assert.ok(view, '缺少 #settings-view 覆盖层');
  assert.equal(hasBooleanAttr(view, 'hidden'), true, '#settings-view 默认应带 hidden');

  const shell = tagById(HTML, 'settings-shell');
  assert.ok(shell, '缺少 #settings-shell 玻璃表面');
  assert.equal(attr(shell, 'role'), 'dialog', '#settings-shell role 应为 dialog');
  assert.equal(attr(shell, 'aria-modal'), 'true', '#settings-shell aria-modal 应为 true');
  assert.equal(attr(shell, 'aria-labelledby'), 'settings-title', '#settings-shell aria-labelledby 应为 settings-title');

  const slider = tagById(HTML, 'glass-clarity');
  assert.ok(slider, '缺少 #glass-clarity 滑杆');
  assert.equal(attr(slider, 'min'), '0', '#glass-clarity min 应为 0');
  assert.equal(attr(slider, 'max'), '100', '#glass-clarity max 应为 100');
  assert.equal(attr(slider, 'step'), '1', '#glass-clarity step 应为 1');
  assert.equal(attr(slider, 'value'), '64', '#glass-clarity value 应为 64');
});

test('index.html：设置 DOM 位置符合 §1（按钮在 topbar-status 后、覆盖层在 live-region 前）', () => {
  const topbar = HTML.indexOf('id="topbar-status"');
  const trigger = HTML.indexOf('id="open-settings"');
  assert.ok(topbar >= 0, '缺少 #topbar-status');
  assert.ok(trigger > topbar, '#open-settings 应位于 #topbar-status 之后');

  const view = HTML.indexOf('id="settings-view"');
  const live = HTML.indexOf('id="live-region"');
  assert.ok(view >= 0 && live >= 0, '缺少 #settings-view 或 #live-region');
  assert.ok(view < live, '#settings-view 应位于 #live-region 之前');
});

test('index.html：脚本顺序与 §1.3 完全一致，且全部为本地经典脚本', () => {
  const srcs = [...HTML.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, EXPECTED_SCRIPTS, '脚本顺序必须与 §1.3 完全一致');

  for (const rel of srcs) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `脚本不存在：${rel}`);
  }
  assert.equal(/<script[^>]*type="module"/.test(HTML), false, 'file:// 下不能用 type="module"');
  assert.equal(/<script[^>]*\b(defer|async)\b/.test(HTML), false, '脚本顺序敏感，不应 defer/async');
});

test('新脚本：无顶层 import/export、无 fetch/XHR、无外部 URL（§2）', () => {
  for (const rel of NEW_SCRIPTS) {
    assertFileExists(rel);
    const body = read(rel);
    assert.equal(/^\s*(import|export)\s/m.test(body), false, `${rel} 不应含顶层 import/export`);
    assert.equal(/\bfetch\s*\(/.test(body), false, `${rel} 不应使用 fetch`);
    assert.equal(/XMLHttpRequest/.test(body), false, `${rel} 不应使用 XHR`);
    assert.equal(/https?:\/\//.test(body), false, `${rel} 不应含外部 URL`);
  }
});

test('settingsContent.js：固定三节、id 顺序与内容结构（§2）', () => {
  const content = loadContent();

  for (const key of ['eyebrow', 'title', 'lede', 'footer']) {
    assert.equal(typeof content[key], 'string', `content.${key} 应为字符串`);
    assert.ok(content[key].length > 0, `content.${key} 不应为空`);
  }

  assert.ok(Array.isArray(content.sections), 'content.sections 应为数组');
  assert.equal(content.sections.length, 3, 'content.sections 应恰好 3 节');
  assert.deepEqual(
    Array.from(content.sections, (section) => section.id),
    ['linear-regression', 'gradient-descent', 'how-this-lab'],
    '三节 id 顺序必须是 linear-regression / gradient-descent / how-this-lab',
  );

  for (const section of content.sections) {
    assert.ok(Array.isArray(section.paragraphs), `section ${section.id}.paragraphs 应为数组`);
    assert.ok(section.paragraphs.length >= 1, `section ${section.id} 至少要有 1 段 paragraphs`);
    for (const key of ['title', 'summary', 'shortTitle']) {
      assert.equal(typeof section[key], 'string', `section ${section.id}.${key} 应为字符串`);
      assert.ok(section[key].length > 0, `section ${section.id}.${key} 不应为空`);
    }
    for (const [i, formula] of (section.formulas || []).entries()) {
      assert.ok(formula && typeof formula === 'object', `section ${section.id}.formulas[${i}] 应为对象`);
      assert.equal(typeof formula.expr, 'string', `section ${section.id}.formulas[${i}].expr 应为字符串`);
      assert.ok(formula.expr.length > 0, `section ${section.id}.formulas[${i}].expr 不应为空`);
      assert.equal(typeof formula.note, 'string', `section ${section.id}.formulas[${i}].note 应为字符串`);
      assert.ok(formula.note.length > 0, `section ${section.id}.formulas[${i}].note 不应为空`);
    }
    for (const [i, point] of (section.points || []).entries()) {
      assert.equal(typeof point.label, 'string', `section ${section.id}.points[${i}].label 应为字符串`);
      assert.ok(point.label.length > 0, `section ${section.id}.points[${i}].label 不应为空`);
      assert.equal(typeof point.text, 'string', `section ${section.id}.points[${i}].text 应为字符串`);
      assert.ok(point.text.length > 0, `section ${section.id}.points[${i}].text 不应为空`);
    }
  }
});

test('settingsContent.js：数学口径 J、1/(2n)、∂J/∂k、∂J/∂b、−α、MSE = 2J、‖∇J‖（§2）', () => {
  const text = collectText(loadContent());

  assert.ok(text.includes('J'), '整体文案应出现 J');
  assert.match(text, /1\s*\/\s*\(\s*2\s*n\s*\)/, '整体文案应出现 1/(2n)');
  assert.match(text, /∂\s*J\s*\/\s*∂\s*k/, '整体文案应出现 ∂J/∂k');
  assert.match(text, /∂\s*J\s*\/\s*∂\s*b/, '整体文案应出现 ∂J/∂b');
  assert.ok(/[−–—-]\s*α/.test(text), '整体文案应出现 −α（允许 U+2212 / 连字符等变体）');
  assert.match(text, /MSE\s*=\s*2\s*J/, '整体文案应出现 MSE = 2J');
  assert.ok(/[‖|]{1,2}\s*∇\s*J\s*[‖|]{1,2}/.test(text), '整体文案应出现 ‖∇J‖（或 ||∇J|| 变体）');
});

test('settingsContent.js：how-this-lab 至少 8 条并覆盖本演示器八项原理（§2）', () => {
  const content = loadContent();
  const section = content.sections.find((item) => item.id === 'how-this-lab');
  assert.ok(section, '缺少 how-this-lab 节');
  assert.ok(Array.isArray(section.points), 'how-this-lab.points 应为数组');
  assert.ok(section.points.length >= 8, `how-this-lab.points 至少 8 条，实际 ${section.points.length}`);

  const text = collectText(section);
  const covers = (label, alternatives) => {
    assert.ok(
      alternatives.some((needle) => text.includes(needle)),
      `how-this-lab 未覆盖「${label}」，需包含其一：${alternatives.join(' / ')}`,
    );
  };

  covers('数据空间的残差平方块', ['残差平方', '残差的平方', '平方块', '误差平方']);
  covers('L(k) 截面抛物线', ['L(k)', 'L（k）', '截面', '切片']);
  covers('参数空间等高线与梯度箭头', ['等高线', '等值线', '等高']);
  covers('下降轨迹与迭代读数', ['轨迹', '下降路径', '迭代路径', '路径']);
  covers('局部最优（局部≠全局）', ['局部最优', '局部极小', '局部最小', '局部≠全局', '局部不等于全局']);
  covers('三维粒子实验', ['三维粒子', '三维', '3D', '粒子']);
  covers('可拖动的直线 / 起点', ['拖动', '拖拽', '手动拖', '拖']);

  const alphaScenarios = [
    { label: 'α=0.002 太慢', values: ['0.002'], behaviors: ['太慢', '缓慢', '太小', '慢'] },
    { label: 'α=0.10 刚好', values: ['0.10', '0.1'], behaviors: ['刚好', '合适', '正好', '适中'] },
    { label: 'α=0.23 震荡', values: ['0.23'], behaviors: ['震荡', '振荡', '来回', '摆动'] },
    { label: 'α=0.30 发散', values: ['0.30', '0.3'], behaviors: ['发散', '爆炸', '越来越远', '爆'] },
  ];
  for (const scenario of alphaScenarios) {
    assert.ok(
      scenario.values.some((value) => text.includes(value)),
      `how-this-lab 未覆盖 ${scenario.label} 的数值（需其一：${scenario.values.join(' / ')}）`,
    );
    assert.ok(
      scenario.behaviors.some((word) => text.includes(word)),
      `how-this-lab 未覆盖 ${scenario.label} 的行为描述（需其一：${scenario.behaviors.join(' / ')}）`,
    );
  }
});

test('settings.js：DEFAULT_CLARITY 与 clarityToVars 精确映射（§3.1）', () => {
  const api = loadSettingsApi();

  for (const name of ['clarityToVars', 'open', 'close', 'isOpen', 'getClarity', 'setClarity']) {
    assert.equal(typeof api[name], 'function', `api.${name} 应为函数`);
  }
  assert.equal(api.DEFAULT_CLARITY, 64, 'DEFAULT_CLARITY 应为 64');

  assert.deepEqual(plain(api.clarityToVars(0)), CLARITY_VARS[0], 'clarityToVars(0) 不符合 §3.1');
  assert.deepEqual(plain(api.clarityToVars(64)), CLARITY_VARS[64], 'clarityToVars(64) 不符合 §3.1');
  assert.deepEqual(plain(api.clarityToVars(100)), CLARITY_VARS[100], 'clarityToVars(100) 不符合 §3.1');

  assert.deepEqual(plain(api.clarityToVars(-5)), CLARITY_VARS[0], '越界 -5 应夹到 clarity 0 的映射');
  assert.deepEqual(plain(api.clarityToVars(999)), CLARITY_VARS[100], '越界 999 应夹到 clarity 100 的映射');

  for (const bad of ['x', NaN, Infinity, -Infinity, undefined]) {
    assert.deepEqual(
      plain(api.clarityToVars(bad)),
      CLARITY_VARS[64],
      `非有限数 ${String(bad)} 应按 64 的映射处理`,
    );
  }
});

test('settings.js：无 DOM 时 open/close/isOpen 不抛错（§3.1）', () => {
  const api = loadSettingsApi();

  assert.doesNotThrow(() => api.open(), '无 DOM 时 open() 不应抛错');
  assert.doesNotThrow(() => api.close(), '无 DOM 时 close() 不应抛错');
  assert.doesNotThrow(() => api.isOpen(), '无 DOM 时 isOpen() 不应抛错');
  assert.equal(api.isOpen(), false, '无 DOM 时 isOpen() 应返回 false');
});

test('src/styles.css：玻璃层关键样式齐全（§4）', () => {
  assert.match(CSS, /\.settings-view\b/, 'styles.css 缺少 .settings-view');
  assert.match(CSS, /\.settings-shell\b/, 'styles.css 缺少 .settings-shell');
  assert.match(CSS, /backdrop-filter\s*:/, 'styles.css 缺少 backdrop-filter');
  assert.match(CSS, /var\(\s*--glass-blur/, 'styles.css 缺少 var(--glass-blur …)');
  assert.match(CSS, /body\.settings-open\b/, 'styles.css 缺少 body.settings-open');
  assert.match(
    CSS,
    /body\.settings-open[^{}]*\{[^{}]*overflow\s*:\s*hidden/,
    'body.settings-open 应设置 overflow: hidden',
  );
});
