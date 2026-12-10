/** 按 ID 索引的页面元素。 */
const ui = Object.fromEntries(Array.from(document.querySelectorAll('[id]'), node => [node.id, node]));
/** 修饰键代码及其显示名称。 */
const modifiers = new Map([['caps', '⇪ Caps'], ['cmd', '⌘ Cmd'], ['alt', '⌥ Opt'], ['ctrl', '⌃ Ctrl'], ['shift', '⇧ Shift']]);
/** 屏幕键盘布局：各行按键的代码、标签和可选宽度。 */
const layout = [
  [[53, 'Esc', 1.1], [122, 'F1'], [120, 'F2'], [99, 'F3'], [118, 'F4'], [96, 'F5'], [97, 'F6'], [98, 'F7'], [100, 'F8'], [101, 'F9'], [109, 'F10'], [103, 'F11'], [111, 'F12']],
  [[50, '`'], [18, '1'], [19, '2'], [20, '3'], [21, '4'], [23, '5'], [22, '6'], [26, '7'], [28, '8'], [25, '9'], [29, '0'], [27, '−'], [24, '='], [51, '⌫', 2]],
  [[48, 'Tab', 1.5], [12, 'Q'], [13, 'W'], [14, 'E'], [15, 'R'], [17, 'T'], [16, 'Y'], [32, 'U'], [34, 'I'], [31, 'O'], [35, 'P'], [33, '['], [30, ']'], [42, '\\', 1.5]],
  [['caps', '⇪ Caps', 1.75], [0, 'A'], [1, 'S'], [2, 'D'], [3, 'F'], [5, 'G'], [4, 'H'], [38, 'J'], [40, 'K'], [37, 'L'], [41, ';'], [39, "'"], [36, '↵ Return', 2.25]],
  [['shift', '⇧ Shift', 2.25], [6, 'Z'], [7, 'X'], [8, 'C'], [9, 'V'], [11, 'B'], [45, 'N'], [46, 'M'], [43, ','], [47, '.'], [44, '/'], ['shift', '⇧ Shift', 2.75]],
  [['ctrl', '⌃ Ctrl', 1.25], ['alt', '⌥ Opt', 1.25], ['cmd', '⌘ Cmd', 1.5], [49, 'Space', 5.5], ['cmd', '⌘ Cmd', 1.5], ['alt', '⌥ Opt', 1], [123, '←'], [125, '↓'], [126, '↑'], [124, '→']],
];
/** 主键盘布局中的普通键码，顺序与布局一致。 */
const visibleKeys = layout.flatMap(row => row.flatMap(([code]) => typeof code === 'number' ? [code] : []));

/** 最近接受的服务配置，也是计算本地变更的基准。 */
let server;
/** 本地有编辑时另行保留的新版服务配置。 */
let remote;
/** 进行中的读取或保存操作；空值表示空闲。 */
let busy = 'load';
/** 本机服务当前是否无法连接。 */
let offline = false;
/** 保存遇到版本冲突后是否必须先刷新。 */
let needsRefresh = false;
/** 暂存规则是否与服务配置不同。 */
let changed = false;
/** 工作区内带有页面编号的暂存规则。 */
let entries = [];
/** 最近分配的页面规则编号。 */
let nextId = 0;
/** 所选触发组合中需要先按住的键。 */
let held = [];
/** 所选触发键；null 表示轻点，undefined 表示尚未选择。 */
let target;
/** 正在编辑的规则编号；null 表示新建规则。 */
let selected = null;
/** 屏幕键盘当前可通过 Tab 进入的按钮。 */
let roving;
/** 正在编辑的触发组合及其原值和打开按钮。 */
let composer;
/** 最近删除的规则及其草稿，用于撤销。 */
let removed;
/** 按规则编号或新建触发标识保存的未暂存草稿。 */
const drafts = new Map();
/** 手动建立且不一定已有规则的触发组合索引。 */
const extraGroups = new Map();
/** 服务支持的普通键码与名称。 */
const keys = new Map();
/** 应用 Bundle ID 与其显示名称。 */
const apps = new Map();
/** 按类型索引的动作定义。 */
const actions = new Map();
/** 按普通键码索引的键帽按钮。 */
const keycaps = new Map();
/** 修饰键与呈现它的键帽节点，允许同一键重复出现。 */
const modifierCaps = [];

/** 创建元素，并按需设置类名和纯文本。 */
function element(tag, className, text) {
  /** 待初始化的新节点。 */
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 更新提示内容、可见状态与样式类别。 */
function showMessage(node, message, kind = '') {
  node.textContent = message;
  node.hidden = !message;
  node.dataset.kind = kind;
}

/** 按固定修饰键顺序和普通键码升序规范化组合。 */
function canonical(chord) {
  return [...modifiers.keys()].filter(mod => chord.includes(mod))
    .concat(chord.filter(key => typeof key === 'number').sort((a, b) => a - b));
}

/** 生成与按键输入顺序无关的组合标识。 */
function groupId(chord) { return JSON.stringify(canonical(chord)); }
/** 将组合与目标键编码成触发标识。 */
function triggerId(chord, key) { return JSON.stringify([groupId(chord), key]); }
/** 按触发方式和应用范围标识规则。 */
function identity({ held, key, app }) { return JSON.stringify([triggerId(held, key), app]); }

/** 计算互斥槽位：普通键单独按下与轻点同一键共用一槽。 */
function slot({ held, key, app }) {
  return key === null && typeof held[0] === 'number' ? identity({ held: [], key: held[0], app }) : identity({ held, key, app });
}

/** 生成用于比较的规范化动作标识。 */
function actionId(action) {
  return action && JSON.stringify([action.kind, action.key, action.mods ? canonical(action.mods) : [], action.value]);
}
/** 比较规则的触发方式、范围与动作，兼顾缺失规则。 */
function sameRule(a, b) {
  return (!a || !b) ? a === b : identity(a) === identity(b) && actionId(a.action) === actionId(b.action);
}
/** 按互斥槽位索引规则。 */
function bySlot(rules) { return new Map(rules.map(rule => [slot(rule), rule])); }
/** 优先显示目录名称，缺失时显示原始键码。 */
function keyName(key) { return keys.get(key) ?? `键码 ${key}`; }
/** 生成触发组合的显示名称。 */
function groupName(chord) { return canonical(chord).map(key => modifiers.get(key) ?? keyName(key)).join(' + ') || '单键（无组合）'; }
/** 返回目标键或轻点的显示名称。 */
function targetName(key) { return key === null ? '轻点' : keyName(key); }
/** 返回所选组合的标识。 */
function currentGroup() { return groupId(held); }
/** 返回所选组合与目标键构成的触发标识。 */
function currentTrigger() { return triggerId(held, target); }
/** 编辑已有规则时用规则编号索引草稿，新建时用触发标识。 */
function currentDraftId() { return selected ?? currentTrigger(); }
/** 返回应用范围名称，空范围显示为全局。 */
function scopeName(app) { return app ? apps.get(app) ?? app : '全局'; }
/** 查找当前选中的暂存规则条目。 */
function currentEntry() { return entries.find(entry => entry.id === selected); }

/** 在存在未保存更改时请求浏览器确认离开。 */
function keepOnPage(event) {
  event.preventDefault();
  event.returnValue = '';
}

/** 判断组合编辑器中的按键是否偏离打开时的组合。 */
function composerChanged() { return composer && groupId(composer.keys) !== groupId(composer.from ?? []); }

/** 同步连接、冲突和编辑状态，并更新控件与离页保护。 */
function paintStatus() {
  /** 优先用于展示服务状态的新版配置。 */
  const observed = remote ?? server;
  ui.connection.dataset.state = busy === 'load' && !server ? 'pending' : offline || !observed ? 'offline' : observed.active ? 'active' : 'inactive';
  ui.connection.textContent = busy === 'load' && !server ? '正在读取配置…' : offline ? '本机服务未连接' : !observed ? '无法读取配置' : observed.active ? '映射已启用' : '映射未启用';
  ui.connection.title = server ? `版本 ${server.revision}` : '';
  showMessage(ui.warning, observed?.warning ?? '', 'warning');
  ui.conflict.hidden = !remote;
  /** 是否还有规则草稿或未提交的组合编辑。 */
  const unfinished = drafts.size > 0 || composerChanged();
  /** 离开页面是否可能丢失暂存或未暂存的更改。 */
  const dirty = Boolean(changed || unfinished);
  ui.dirty.textContent = drafts.size ? `${drafts.size} 条规则有未暂存编辑` : unfinished ? '有未完成的触发组合' : changed ? '待应用' : '';
  ui.viewDraft.hidden = !unfinished;
  ui.viewDraft.disabled = Boolean(busy);
  ui.apply.disabled = Boolean(busy || !server?.active || !changed || unfinished || remote || needsRefresh);
  ui.apply.textContent = busy === 'save' ? '正在应用…' : '保存并应用';
  ui.refresh.disabled = Boolean(busy);
  ui.refresh.textContent = offline || !observed ? '重试连接' : '刷新状态';
  ui.merge.disabled = Boolean(busy || unfinished);
  ui.reload.disabled = Boolean(busy);
  ui.workspace.inert = !server || Boolean(busy);
  ui.workspace.setAttribute('aria-busy', String(Boolean(busy)));
  if (dirty) window.addEventListener('beforeunload', keepOnPage);
  else window.removeEventListener('beforeunload', keepOnPage);
}

/** 以服务规则为基准重算工作区的待应用状态。 */
function updateDirty() {
  /** 服务基准的规则槽位索引。 */
  const base = bySlot(server.rules);
  changed = entries.length !== base.size || entries.some(({ rule }) => !sameRule(rule, base.get(slot(rule))));
}

/** 按主键盘和扩展键分组填充下拉选项，区分同名键。 */
function optionsForKeys(control, placeholder, isDisabled = () => false) {
  /** 未选键时显示的空值选项。 */
  const placeholderOption = new Option(placeholder, '');
  /** 屏幕键盘中可见的普通键选项组。 */
  const common = element('optgroup');
  common.label = '主键盘';
  /** 未出现在屏幕键盘中的按键选项组。 */
  const extra = element('optgroup');
  extra.label = '扩展按键';
  /** 各按键名称出现的次数。 */
  const labels = new Map();
  /** 先统计目录中的同名键，以便为重名项附上键码。 */
  for (const label of keys.values()) labels.set(label, (labels.get(label) ?? 0) + 1);
  /** 按目录顺序生成键码选项。 */
  for (const [code, label] of keys) {
    /** 带键码值和必要区分信息的下拉项。 */
    const option = new Option(labels.get(label) > 1 ? `${label}（${code}）` : label, String(code));
    option.disabled = isDisabled(code);
    (visibleKeys.includes(code) ? common : extra).append(option);
  }
  control.replaceChildren(placeholderOption, common, extra);
}

/** 构建修饰键复选框，按需包含 Caps。 */
function modifierFields(container, includeCaps) {
  /** 为允许的每个修饰键生成一组标签和复选框。 */
  for (const [key, label] of modifiers) {
    if (!includeCaps && key === 'caps') continue;
    /** 包裹复选框及其文本的标签。 */
    const field = element('label');
    /** 值为修饰键代码的复选框。 */
    const box = element('input');
    box.type = 'checkbox';
    box.value = key;
    field.append(box, label);
    container.append(field);
  }
}

/** 从服务配置重建按键、应用和动作目录及其选项。 */
function paintCatalog() {
  keys.clear();
  /** 尚未放入显示目录的服务按键。 */
  const catalog = new Map(server.keys.map(({ code, label }) => [code, label]));
  /** 先按屏幕键盘的顺序加入主键盘按键。 */
  for (const code of visibleKeys) {
    if (!catalog.has(code)) continue;
    keys.set(code, catalog.get(code));
    catalog.delete(code);
  }
  /** 其余键按显示名称排序，名称中的数字按数值比较。 */
  for (const [code, label] of Array.from(catalog).sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }))) keys.set(code, label);
  apps.clear();
  ui.apps.replaceChildren();
  /** 将服务报告的应用加入名称索引和输入建议。 */
  for (const { id, name } of server.apps) {
    apps.set(id, name);
    /** 以 Bundle ID 为值、应用名称为标签的建议项。 */
    const option = new Option();
    option.value = id;
    option.label = name;
    ui.apps.append(option);
  }
  actions.clear();
  ui.actionKind.replaceChildren(new Option('选择动作', ''));
  /** 动作类别与下拉分组元素的对应关系。 */
  const kindGroups = new Map();
  /** 按类别填入各动作并建立类型索引。 */
  for (const action of server.actions) {
    actions.set(action.kind, action);
    /** 当前动作所属的选项组，必要时创建。 */
    let group = kindGroups.get(action.group);
    if (!group) {
      group = element('optgroup');
      group.label = action.group;
      kindGroups.set(action.group, group);
      ui.actionKind.append(group);
    }
    group.append(new Option(action.label, action.kind));
  }
  optionsForKeys(ui.sendKey, '选择发送按键');
}

/** 汇总暂存规则、草稿和空组合，生成组合列表数据。 */
function groupsInUse() {
  /** 按组合标识汇总的规则数与草稿状态。 */
  const groups = new Map();
  /** 逐条累计暂存规则。 */
  for (const { rule } of entries) {
    /** 规则所属组合的标识。 */
    const id = groupId(rule.held);
    /** 此组合已累计的条目。 */
    const group = groups.get(id);
    if (group) group.count++;
    else groups.set(id, { held: rule.held, count: 1, editing: false });
  }
  /** 标记含草稿的组合，包含尚无暂存规则的组合。 */
  for (const draft of drafts.values()) {
    /** 草稿所属组合的标识。 */
    const id = groupId(draft.held);
    /** 该组合已有的汇总条目。 */
    const group = groups.get(id);
    if (group) group.editing = true;
    else groups.set(id, { held: draft.held, count: 0, editing: true });
  }
  /** 保留额外组合、当前组合和无前置键的单键入口。 */
  for (const chord of [...extraGroups.values(), held, []]) {
    /** 待补入列表的组合标识。 */
    const id = groupId(chord);
    if (!groups.has(id)) groups.set(id, { held: chord, count: 0, editing: false });
  }
  return groups;
}

/** 绘制组合列表和草稿提示，并尽量恢复原按钮焦点。 */
function paintGroups() {
  /** 当前高亮的组合标识。 */
  const active = currentGroup();
  /** 待替换到列表中的组合行。 */
  const nodes = [];
  /** 为每个组合生成带规则数的入口。 */
  for (const [id, group] of groupsInUse()) {
    /** 当前组合的列表行。 */
    const row = element('li');
    /** 选择此组合的按钮。 */
    const button = element('button');
    button.type = 'button';
    button.dataset.group = id;
    button.setAttribute('aria-current', String(id === active));
    button.append(element('span', 'group-name', groupName(group.held)), element('span', 'group-count', String(group.count)));
    if (group.editing) {
      /** 草稿的视觉标记，读屏说明由旁边的文本提供。 */
      const indicator = element('span', 'group-draft', '·');
      indicator.setAttribute('aria-hidden', 'true');
      indicator.title = '有未暂存编辑';
      button.append(indicator, element('span', 'sr-only', '有未暂存编辑'));
    }
    row.append(button);
    nodes.push(row);
  }
  /** 重绘前拥有焦点的组合标识。 */
  const focused = ui.groups.contains(document.activeElement) ? document.activeElement.dataset.group : undefined;
  ui.groups.replaceChildren(...nodes);
  if (focused) Array.from(ui.groups.querySelectorAll('button')).find(button => button.dataset.group === focused)?.focus();
  ui.editGroup.hidden = !held.length && !entries.some(({ rule }) => groupId(rule.held) === active);
}

/** 根据布局构建屏幕键盘，索引可操作的普通键和修饰键装饰。 */
function buildKeyboard() {
  /** 按布局行生成网格，行号也用于方向键导航。 */
  for (const [index, row] of layout.entries()) {
    /** 承载本行按键的网格行。 */
    const rowNode = element('div', 'key-row');
    rowNode.setAttribute('role', 'row');
    rowNode.style.gridTemplateColumns = row.map(([, , width = 1]) => `minmax(0, ${width}fr)`).join(' ');
    /** 普通键可聚焦，修饰键仅显示按住状态。 */
    for (const [key, label] of row) {
      /** 单个键帽的网格单元格。 */
      const cell = element('div', 'key-cell');
      cell.setAttribute('role', 'gridcell');
      /** 多字符标签使用的附加样式类。 */
      const secondary = label.length > 1 ? ' secondary' : '';
      if (typeof key === 'number') {
        /** 可选为触发目标的普通键帽按钮。 */
        const cap = element('button', `keycap${secondary}`, label);
        cap.type = 'button';
        cap.dataset.key = String(key);
        cap.dataset.row = String(index);
        cap.tabIndex = -1;
        keycaps.set(key, cap);
        cell.append(cap);
      } else {
        /** 不参与焦点导航的修饰键键帽。 */
        const cap = element('span', `keycap${secondary}`, label);
        modifierCaps.push({ key, cap });
        cell.append(cap);
      }
      rowNode.append(cell);
    }
    ui.keyboard.append(rowNode);
  }
}

/** 将屏幕键盘唯一的 Tab 入口移到指定按钮。 */
function setRoving(button) {
  if (roving && roving !== button) roving.tabIndex = -1;
  roving = button;
  if (roving) roving.tabIndex = 0;
}

/** 刷新其他触发键的选单，禁用组合中已按住的键。 */
function paintKeyPicker() {
  optionsForKeys(ui.triggerKey, '选择其他按键', key => held.includes(key));
}

/** 同步键帽、轻点按钮和触发键下拉框的选择及映射状态。 */
function paintKeyboard(preferSelected = false) {
  /** 当前组合的索引标识。 */
  const active = currentGroup();
  /** 当前组合中已有暂存规则的触发目标。 */
  const mapped = new Set(entries.filter(({ rule }) => groupId(rule.held) === active).map(({ rule }) => rule.key));
  /** 当前组合中有未暂存草稿的触发目标。 */
  const editing = new Set(Array.from(drafts.values()).filter(draft => groupId(draft.held) === active).map(draft => draft.key));
  /** 逐个更新普通键帽的样式、可用性和无障碍描述。 */
  for (const [key, cap] of keycaps) {
    /** 此键是否已作为前置键按住。 */
    const isHeld = held.includes(key);
    /** 此键是否已有暂存映射。 */
    const isMapped = mapped.has(key);
    /** 此键是否有未暂存草稿。 */
    const isEditing = editing.has(key);
    cap.disabled = !keys.has(key) || isHeld;
    cap.classList.toggle('is-held', isHeld);
    cap.classList.toggle('is-mapped', isMapped);
    cap.classList.toggle('is-selected', target === key);
    cap.classList.toggle('is-draft', isEditing);
    cap.setAttribute('aria-pressed', String(target === key));
    cap.title = `${keyName(key)}${isHeld ? ' · 先按住' : ''}${isMapped ? ' · 有映射' : ''}${isEditing ? ' · 有未暂存编辑' : ''}`;
    cap.setAttribute('aria-label', cap.title);
  }
  /** 同步所有重复出现的修饰键键帽。 */
  for (const { key, cap } of modifierCaps) cap.classList.toggle('is-held', held.includes(key));
  /** 所选触发目标对应的普通键帽（如存在）。 */
  const focused = keycaps.get(target);
  if (preferSelected && focused && !focused.disabled) setRoving(focused);
  else if (!roving || roving.disabled) setRoving(Array.from(keycaps.values()).find(cap => !cap.disabled));
  ui.tap.hidden = held.length !== 1;
  ui.tap.setAttribute('aria-pressed', String(target === null));
  ui.tap.textContent = mapped.has(null) ? '轻点 · 有映射' : '轻点';
  ui.tap.setAttribute('aria-label', `${ui.tap.textContent}${editing.has(null) ? ' · 有未暂存编辑' : ''}`);
  ui.triggerKey.value = typeof target === 'number' ? String(target) : '';
}

/** 筛选当前触发目标的规则，并将全局规则排在前面。 */
function entriesForTarget() {
  /** 要筛选的触发标识。 */
  const trigger = currentTrigger();
  return entries.filter(({ rule }) => triggerId(rule.held, rule.key) === trigger)
    .sort((a, b) => Number(Boolean(a.rule.app)) - Number(Boolean(b.rule.app)));
}

/** 生成作用范围列表中显示的动作摘要。 */
function actionSummary(action) {
  /** 动作标签，目录缺项时回退到类型代码。 */
  const label = actions.get(action.kind)?.label ?? action.kind;
  if (action.kind === 'key') return `发送 ${[...action.mods.map(key => modifiers.get(key)), keyName(action.key)].join(' + ')}`;
  if (action.kind === 'app') return `${label}：${scopeName(action.value)}`;
  return label;
}

/** 绘制当前触发目标的作用范围列表和新建入口。 */
function paintScopes() {
  if (target === undefined) return;
  /** 当前可见的全局和应用规则条目。 */
  const visible = entriesForTarget();
  /** 待渲染的范围列表行。 */
  const nodes = [];
  /** 为每条规则生成范围入口和动作说明。 */
  for (const { id, rule } of visible) {
    /** 当前范围的列表行。 */
    const row = element('li');
    /** 选择此范围规则的按钮。 */
    const button = element('button', 'scope-choice');
    button.type = 'button';
    button.dataset.scope = String(id);
    button.setAttribute('aria-current', String(id === selected));
    /** 依次显示标识、回退、动作和草稿信息。 */
    const notes = [];
    if (rule.app && apps.has(rule.app) && apps.get(rule.app) !== rule.app) notes.push(rule.app);
    if (!rule.app && visible.length > 1) notes.push('全局回退');
    notes.push(actionSummary(rule.action));
    if (drafts.has(id)) notes.push('有未暂存编辑');
    button.append(element('span', '', scopeName(rule.app)), element('span', 'scope-meta', notes.join(' · ')));
    row.append(button);
    nodes.push(row);
  }
  if (!nodes.length) nodes.push(element('li', 'help', '此触发方式暂无规则。'));
  /** 重绘前拥有焦点的规则编号。 */
  const focusedScope = ui.scopeList.contains(document.activeElement) ? document.activeElement.dataset.scope : undefined;
  ui.scopeList.replaceChildren(...nodes);
  if (focusedScope) ui.scopeList.querySelector(`[data-scope="${focusedScope}"]`)?.focus();
  ui.newRule.setAttribute('aria-pressed', String(selected === null));
  ui.newRule.textContent = drafts.has(currentTrigger()) ? '＋ 添加规则（未暂存）' : '＋ 添加规则';
}

/** 将规则转换成表单字段；新建时返回空字段。 */
function fieldValues(rule) {
  /** 现有规则的动作参数类型。 */
  const parameter = actions.get(rule?.action.kind)?.parameter;
  return {
    app: rule?.app ?? '', kind: rule?.action.kind ?? '', key: String(rule?.action.key ?? ''),
    mods: canonical(rule?.action.mods ?? []),
    appValue: parameter === 'app' ? rule.action.value ?? '' : '',
    textValue: parameter === 'text' ? rule.action.value ?? '' : '',
  };
}

/** 读取容器内所有选中的修饰键代码。 */
function checkedModifiers(container) {
  return Array.from(container.querySelectorAll('input:checked'), input => input.value);
}

/** 读取规则表单当前的字段值。 */
function readFields() {
  return {
    app: ui.scopeApp.value, kind: ui.actionKind.value, key: ui.sendKey.value,
    mods: checkedModifiers(ui.sendModifiers), appValue: ui.sendApp.value, textValue: ui.sendText.value,
  };
}

/** 按动作参数类型切换表单字段的可见、可用和必填状态。 */
function paintActionFields() {
  /** 当前所选动作要求的参数类型。 */
  const parameter = actions.get(ui.actionKind.value)?.parameter;
  /** 当前动作是否需要选择要发送的按键。 */
  const sendsKey = parameter === 'key';
  ui.sendKeyFields.hidden = ui.sendKey.disabled = !sendsKey;
  ui.sendKey.required = sendsKey;
  /** 不会发送按键时禁用发送侧修饰键。 */
  for (const checkbox of ui.sendModifiers.querySelectorAll('input')) checkbox.disabled = !sendsKey;
  ui.sendAppFields.hidden = ui.sendApp.disabled = parameter !== 'app';
  ui.sendApp.required = parameter === 'app';
  ui.sendTextFields.hidden = ui.sendText.disabled = parameter !== 'text';
  ui.sendText.required = parameter === 'text';
}

/** 更新未暂存提示以及放弃草稿入口。 */
function paintDraftState() {
  /** 当前表单是否已有待暂存的草稿。 */
  const editing = drafts.has(currentDraftId());
  ui.stageRule.classList.toggle('stage-pending', editing);
  ui.discardDraft.hidden = !editing;
  ui.draftState.textContent = editing ? '未暂存；切换规则后仍会保留。' : '';
}

/** 用草稿或暂存规则填充编辑器，并同步标题与操作按钮。 */
function paintEditor() {
  ui.mapping.hidden = target === undefined;
  ui.pickTarget.hidden = target !== undefined;
  ui.selectedTrigger.hidden = target === undefined;
  ui.selectedTrigger.textContent = target === undefined ? '' : `${held.length ? `${groupName(held)} → ` : ''}${targetName(target)}`;
  ui.undo.hidden = !removed;
  if (target === undefined) return;
  /** 正在编辑的规则；新建时为空。 */
  const rule = currentEntry()?.rule;
  /** 优先从草稿还原的表单状态。 */
  const fields = drafts.get(currentDraftId())?.fields ?? fieldValues(rule);
  ui.ruleTitle.textContent = rule ? '编辑规则' : '添加规则';
  ui.stageRule.textContent = rule ? '暂存修改' : '暂存新规则';
  ui.deleteRule.hidden = !rule;
  ui.scopeApp.value = fields.app;
  ui.actionKind.value = fields.kind;
  ui.sendKey.value = fields.key;
  ui.sendApp.value = fields.appValue;
  ui.sendText.value = fields.textValue;
  /** 按表单状态还原各发送修饰键。 */
  for (const box of ui.sendModifiers.querySelectorAll('input')) box.checked = fields.mods.includes(box.value);
  paintActionFields();
  paintDraftState();
  showMessage(ui.ruleError, '');
}

/** 刷新与当前选择关联的各个界面区域。 */
function paintSelection(preferSelected = false) {
  paintGroups();
  paintKeyPicker();
  paintKeyboard(preferSelected);
  paintScopes();
  paintEditor();
  paintStatus();
}

/** 切换触发组合，并尽量保留指定的目标键与规则。 */
function pickGroup(chord, preferredKey, preferredIdentity) {
  held = canonical(chord);
  /** 新组合中的首条规则，用于回退选择。 */
  const match = entries.find(({ rule }) => groupId(rule.held) === currentGroup());
  /** 首选触发方式在新组合中是否可用。 */
  const validKey = preferredKey === null ? held.length === 1 : keys.has(preferredKey) && !held.includes(preferredKey);
  target = validKey ? preferredKey : match ? match.rule.key : held.length === 1 ? null : undefined;
  /** 最终选定的触发目标下可供选择的规则。 */
  const visible = entriesForTarget();
  selected = (visible.find(({ rule }) => identity(rule) === preferredIdentity) ?? visible[0])?.id ?? null;
  paintSelection(true);
}

/** 切换触发目标，默认选中它的第一条规则。 */
function pickTarget(key) {
  if (key === target) return;
  target = key;
  selected = entriesForTarget()[0]?.id ?? null;
  paintKeyboard(true);
  paintScopes();
  paintEditor();
}

/** 切换规则作用范围，或进入新建表单。 */
function pickScope(id) {
  if (id === selected) return;
  selected = id;
  paintScopes();
  paintEditor();
}

/** 将表单差异记录为草稿，还原到原值时移除草稿。 */
function trackDraft() {
  /** 此表单对应的草稿索引键。 */
  const id = currentDraftId();
  /** 表单的当前快照。 */
  const fields = readFields();
  /** 本次输入前是否已有草稿。 */
  const wasEditing = drafts.has(id);
  /** 当前表单值是否偏离暂存值。 */
  const isEditing = JSON.stringify(fields) !== JSON.stringify(fieldValues(currentEntry()?.rule));
  if (isEditing) drafts.set(id, { held, key: target, selected, fields });
  else drafts.delete(id);
  showMessage(ui.ruleError, '');
  if (wasEditing === isEditing) return;
  paintGroups();
  paintKeyboard();
  paintScopes();
  paintDraftState();
  paintStatus();
}

/** 拦截规则提交，校验动作与槽位后暂存新增或修改。 */
function stageRule(event) {
  event.preventDefault();
  /** 待暂存的表单字段。 */
  const fields = readFields();
  /** 所选动作定义的参数类型。 */
  const parameter = actions.get(fields.kind).parameter;
  /** 按参数类型逐步填入的动作。 */
  const action = { kind: fields.kind };
  if (parameter === 'key') {
    action.key = Number(fields.key);
    action.mods = fields.mods;
  } else if (parameter === 'app') {
    action.value = fields.appValue.trim();
    if (!action.value) {
      showMessage(ui.ruleError, '请输入目标应用的 Bundle ID。');
      ui.sendApp.focus();
      return;
    }
  } else if (parameter === 'text') action.value = fields.textValue;
  /** 由当前触发方式与表单值构成的候选规则。 */
  const rule = { held, key: target, app: fields.app.trim(), action };
  /** 占用同一槽位的其他规则（如存在）。 */
  const conflict = entries.find(entry => entry.id !== selected && slot(entry.rule) === slot(rule));
  if (conflict) {
    showMessage(ui.ruleError, identity(conflict.rule) === identity(rule)
      ? '此按键在该作用范围已有规则，请在左侧选择它进行编辑。'
      : `同一范围不能同时映射普通键按下和轻点。请先修改「${groupName(conflict.rule.held)}」中的规则。`);
    ui.scopeApp.focus();
    return;
  }
  /** 修改时原地更新的规则条目。 */
  const existing = currentEntry();
  drafts.delete(currentDraftId());
  if (existing) existing.rule = rule;
  else {
    selected = ++nextId;
    entries.push({ id: selected, rule });
  }
  updateDirty();
  paintSelection();
  ui.draftState.textContent = '规则已暂存。';
}

/** 放弃当前草稿，恢复表单并聚焦暂存按钮。 */
function discardDraft() {
  drafts.delete(currentDraftId());
  paintSelection();
  ui.stageRule.focus();
}

/** 从工作区删除所选规则，并保留撤销所需的内容。 */
function deleteRule() {
  /** 待删除的规则条目。 */
  const entry = currentEntry();
  if (!entry) return;
  /** 随规则删除、撤销时一并恢复的草稿。 */
  const draft = drafts.get(entry.id);
  drafts.delete(entry.id);
  removed = { entry, draft };
  entries = entries.filter(({ id }) => id !== entry.id);
  selected = entriesForTarget()[0]?.id ?? null;
  updateDirty();
  paintSelection();
  ui.undo.focus();
}

/** 槽位空闲时恢复最近删除的规则与草稿。 */
function restoreRule() {
  /** 撤销快照中的规则条目及其可选草稿。 */
  const { entry, draft } = removed;
  if (entries.some(({ rule }) => slot(rule) === slot(entry.rule))) {
    showMessage(ui.feedback, '同一触发方式和范围已有规则，无法撤销此删除。', 'error');
    return;
  }
  entries.push(entry);
  if (draft) drafts.set(entry.id, draft);
  removed = undefined;
  updateDirty();
  pickGroup(entry.rule.held, entry.rule.key, identity(entry.rule));
  ui.scopeList.querySelector('[aria-current="true"]')?.focus();
}

/** 同步组合编辑器中的修饰键、普通键选项和移除入口。 */
function paintComposer(focusKey) {
  /** 草稿组合中已按住的普通键。 */
  const ordinary = composer.keys.filter(key => typeof key === 'number');
  /** 从组合草稿还原修饰键复选框。 */
  for (const box of ui.groupModifiers.querySelectorAll('input')) box.checked = composer.keys.includes(box.value);
  /** 重建选项前尚未加入组合的下拉值。 */
  const pendingKey = ui.heldKey.value;
  optionsForKeys(ui.heldKey, '选择按键', key => ordinary.includes(key));
  /** 重建后仍可用的原下拉选项。 */
  const option = Array.from(ui.heldKey.options).find(option => option.value === pendingKey && !option.disabled);
  ui.heldKey.value = option?.value ?? '';
  ui.addHeld.disabled = !ui.heldKey.value;
  ui.heldKeys.replaceChildren(...ordinary.map(key => {
    /** 已加入组合的普通键列表项。 */
    const item = element('li');
    /** 移除此普通键的按钮。 */
    const remove = element('button', 'button ghost', `${keyName(key)} ×`);
    remove.type = 'button';
    remove.dataset.remove = String(key);
    remove.setAttribute('aria-label', `移除 ${keyName(key)}`);
    item.append(remove);
    return item;
  }));
  showMessage(ui.composerError, '');
  if (focusKey) ui.heldKey.focus();
  paintStatus();
}

/** 打开组合编辑器并保存初始组合和焦点返回位置。 */
function openComposer(from, opener) {
  if (composer) {
    ui.groupModifiers.querySelector('input')?.focus();
    return;
  }
  composer = { from, keys: [...(from ?? [])], opener };
  ui.composer.hidden = false;
  ui.composerTitle.textContent = from ? `编辑 · ${groupName(from)}` : '新建触发组合';
  ui.commitGroup.textContent = from ? '暂存组合' : '使用组合';
  opener.setAttribute('aria-expanded', 'true');
  ui.heldKey.value = '';
  paintComposer();
  ui.groupModifiers.querySelector('input')?.focus();
}

/** 关闭组合编辑器，并按需将焦点还给原按钮。 */
function closeComposer(restoreFocus = false) {
  if (!composer) return;
  /** 打开编辑器的按钮，用于更新展开状态及恢复焦点。 */
  const { opener } = composer;
  ui.composer.hidden = true;
  opener.setAttribute('aria-expanded', 'false');
  composer = undefined;
  if (restoreFocus) opener.focus();
  paintStatus();
}

/** 提交触发组合；修改既有组合前检查草稿、按键和槽位冲突。 */
function commitGroup(event) {
  event.preventDefault();
  /** 编辑前的组合及当前拟提交的按键。 */
  const { from, keys } = composer;
  /** 规范化后的目标组合。 */
  const chord = canonical(keys);
  if (from && groupId(from) !== groupId(chord)) {
    /** 原组合标识。 */
    const source = groupId(from);
    /** 新组合标识。 */
    const destination = groupId(chord);
    if (Array.from(drafts.values()).some(draft => [source, destination].includes(groupId(draft.held)))) {
      showMessage(ui.composerError, '请先暂存或放弃相关组合中的规则编辑。');
      return;
    }
    /** 需要迁移到新组合的暂存规则。 */
    const affected = entries.filter(({ rule }) => groupId(rule.held) === source);
    if (affected.some(({ rule }) => rule.key === null ? chord.length !== 1 : chord.includes(rule.key))) {
      showMessage(ui.composerError, '新组合与现有触发键不兼容。轻点只支持一个触发键，且同一按键不能既按住又作为触发键。');
      return;
    }
    /** 不迁移的规则占用的槽位。 */
    const staying = new Set(entries.filter(({ rule }) => groupId(rule.held) !== source).map(({ rule }) => slot(rule)));
    if (affected.some(({ rule }) => staying.has(slot({ ...rule, held: chord })))) {
      showMessage(ui.composerError, '新组合的触发键和作用范围与现有规则冲突。');
      return;
    }
    /** 校验通过后迁移受影响的规则。 */
    for (const entry of affected) entry.rule = { ...entry.rule, held: chord };
    extraGroups.delete(source);
    updateDirty();
  }
  if (chord.length) extraGroups.set(groupId(chord), chord);
  closeComposer();
  pickGroup(chord);
  ui.groups.querySelector('[aria-current="true"]')?.focus();
}

/** 跳转到当前或首个草稿；没有规则草稿时聚焦组合编辑器。 */
function viewDraft() {
  if (drafts.size) {
    /** 优先展示当前表单草稿，否则使用首个草稿。 */
    const draft = drafts.get(currentDraftId()) ?? drafts.values().next().value;
    pickGroup(draft.held, draft.key);
    pickScope(draft.selected);
    ui.scopeApp.focus();
  } else if (composer) ui.groupModifiers.querySelector('input')?.focus();
}

/** 处理屏幕键盘的方向键，在可用键帽间移动焦点。 */
function moveOnKeyboard(event) {
  /** 方向键对应的水平和垂直步进。 */
  const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  /** 本次按键对应的导航方向。 */
  const direction = directions[event.key];
  /** 当前焦点所在的普通键帽。 */
  const origin = event.target.closest('button[data-key]');
  if (!direction || !origin || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  /** 水平和垂直方向的步进分量。 */
  const [xStep, yStep] = direction;
  /** 起点键帽的布局行号。 */
  const originRow = Number(origin.dataset.row);
  /** 起点键帽在视口中的边界。 */
  const originBox = origin.getBoundingClientRect();
  /** 起点键帽的水平中心坐标。 */
  const centerX = originBox.left + originBox.width / 2;
  /** 迄今最合适的目标键帽。 */
  let best;
  /** 当前最佳候选与起点的行距。 */
  let bestRowDistance = Infinity;
  /** 当前最佳候选与起点的水平中心间距。 */
  let bestXDistance = Infinity;
  /** 仅比较所选方向内的可用键帽，先比行距再比水平距离。 */
  for (const cap of keycaps.values()) {
    if (cap.disabled || cap === origin) continue;
    /** 候选行相对起点行的有符号偏移。 */
    const rowDistance = Number(cap.dataset.row) - originRow;
    if (yStep ? rowDistance * yStep <= 0 : rowDistance !== 0) continue;
    /** 候选键帽在视口中的边界。 */
    const box = cap.getBoundingClientRect();
    /** 候选键帽中心相对起点的水平偏移。 */
    const distance = box.left + box.width / 2 - centerX;
    if (xStep && distance * xStep <= 0) continue;
    /** 与起点的绝对行距。 */
    const rows = Math.abs(rowDistance);
    /** 与起点的绝对水平距离。 */
    const columns = Math.abs(distance);
    if (rows > bestRowDistance || (rows === bestRowDistance && columns >= bestXDistance)) continue;
    best = cap;
    bestRowDistance = rows;
    bestXDistance = columns;
  }
  if (best) {
    event.preventDefault();
    best.focus();
  }
}

/** 服务响应异常，附带 HTTP 状态以区分处理分支。 */
class ConfigError extends Error {
  /** 用服务错误说明和 HTTP 状态构造异常。 */
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** 请求本机配置接口，校验响应结构并返回配置。 */
async function requestConfig(settings) {
  /** 禁用缓存并受超时限制的 HTTP 响应。 */
  const response = await fetch('/api/config', { cache: 'no-store', signal: AbortSignal.timeout(10000), ...settings });
  /** 解析出的响应正文；不是有效 JSON 时为空。 */
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) throw new ConfigError(data?.error ?? `本机服务返回 HTTP ${response.status}。`, response.status);
  if (!data || typeof data.revision !== 'string' || !Array.isArray(data.rules) || !Array.isArray(data.keys) || !Array.isArray(data.apps) || !Array.isArray(data.actions)) {
    throw new ConfigError('本机服务返回的配置不完整。', response.status);
  }
  return data;
}

/** 接受新的服务基准和可选合并规则，重置草稿并尽量保留选择。 */
function acceptConfig(data, rules = data.rules) {
  /** 此前是否已载入配置。 */
  const hadConfig = Boolean(server);
  /** 更新前选中的规则，用于匹配新条目。 */
  const preferred = currentEntry()?.rule;
  /** 更新前选中的触发目标。 */
  const preferredKey = target;
  server = data;
  remote = undefined;
  needsRefresh = false;
  drafts.clear();
  removed = undefined;
  closeComposer();
  entries = rules.map(rule => ({ id: ++nextId, rule }));
  updateDirty();
  paintCatalog();
  pickGroup(hadConfig ? held : data.rules[0]?.held ?? [], preferredKey, preferred && identity(preferred));
}

/** 区分服务响应错误与连接错误，并显示相应提示。 */
function requestFailed(error, prefix) {
  offline = !(error instanceof ConfigError);
  /** 根据超时、连接或服务响应选出的用户提示。 */
  const reason = error.name === 'TimeoutError' ? '请求超时。' : offline ? '无法连接本机 Hammerspoon 服务。' : error.message;
  showMessage(ui.feedback, `${prefix}：${reason}`, 'error');
}

/** 刷新服务状态；检测到远端版本变化时保留本页编辑。 */
async function refreshConfig() {
  busy = 'load';
  paintStatus();
  try {
    /** 服务当前返回的配置。 */
    const data = await requestConfig();
    offline = false;
    showMessage(ui.feedback, '');
    if (server && data.revision !== server.revision && (changed || drafts.size || composerChanged())) {
      remote = data;
    } else if (server && data.revision === server.revision) {
      server = data;
      remote = undefined;
      needsRefresh = false;
      paintCatalog();
      paintSelection();
      if (composer) paintComposer();
    } else acceptConfig(data);
  } catch (error) {
    // 读取错误统一反馈，并由 finally 恢复操作状态。
    requestFailed(error, '读取失败');
  } finally {
    busy = undefined;
    paintStatus();
  }
}

/** 提交暂存规则与基准版本，保留发生冲突或请求失败时的本地编辑。 */
async function applyConfig(event) {
  event.preventDefault();
  if (ui.apply.disabled) return;
  busy = 'save';
  showMessage(ui.feedback, '');
  paintStatus();
  try {
    /** 保存成功后服务返回的新配置。 */
    const data = await requestConfig({
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: server.revision, rules: entries.map(({ rule }) => rule) }),
    });
    offline = false;
    acceptConfig(data);
    showMessage(ui.feedback, data.active ? '键位配置已保存并应用。' : '键位配置已保存，但映射尚未启用。');
  } catch (error) {
    // 服务版本冲突要求先刷新；其余错误按连接或响应失败处理。
    if (error.status === 409 || error.status === 412) {
      needsRefresh = true;
      showMessage(ui.feedback, '配置版本已变更。请刷新状态以合并最新配置；本页更改已保留。', 'error');
    } else {
      if (error.status === 503) server = { ...server, active: false };
      requestFailed(error, '保存并应用失败，本页更改已保留');
    }
  } finally {
    busy = undefined;
    paintStatus();
  }
}

/** 按槽位三方合并服务基准、本页规则和新版配置，冲突时请求确认。 */
function mergeConfig() {
  if (!remote || drafts.size || composerChanged()) return;
  /** 开始本页编辑时的规则索引。 */
  const base = bySlot(server.rules);
  /** 本页已暂存的规则索引。 */
  const local = bySlot(entries.map(({ rule }) => rule));
  /** 新版服务规则索引，也是合并结果的初始内容。 */
  const latest = bySlot(remote.rules);
  /** 本地与服务均有不同改动的冲突规则。 */
  const conflicts = [];
  /** 按基准与本页的槽位并集识别新增、修改和删除。 */
  for (const id of new Set([...base.keys(), ...local.keys()])) {
    /** 此槽位原有的服务规则。 */
    const before = base.get(id);
    /** 此槽位当前的本页规则。 */
    const ours = local.get(id);
    if (sameRule(before, ours)) continue;
    /** 此槽位当前的服务规则。 */
    const theirs = latest.get(id);
    if (!sameRule(before, theirs) && !sameRule(ours, theirs)) conflicts.push(ours ?? before);
    if (ours) latest.set(id, ours);
    else latest.delete(id);
  }
  if (conflicts.length) {
    /** 确认对话框中列出的前六条冲突。 */
    const items = conflicts.slice(0, 6).map(rule => `${groupName(rule.held)} → ${targetName(rule.key)} · ${scopeName(rule.app)}`).join('\n');
    /** 未逐条显示的其余冲突数。 */
    const more = conflicts.length > 6 ? `\n另有 ${conflicts.length - 6} 条` : '';
    if (!window.confirm(`以下规则也在本机被修改：\n${items}${more}\n\n是否保留本页对这些规则的修改？取消则不合并。`)) return;
  }
  acceptConfig(remote, Array.from(latest.values()));
  showMessage(ui.feedback, changed ? '本页修改已与最新配置合并。保存并应用后生效。' : '已载入最新配置，没有待应用的更改。');
  ui.refresh.focus();
}

/** 委托处理组合列表点击，只在点到其他组合时切换。 */
ui.groups.addEventListener('click', event => {
  /** 实际被点击的组合按钮。 */
  const button = event.target.closest('button[data-group]');
  if (button && button.dataset.group !== currentGroup()) pickGroup(JSON.parse(button.dataset.group));
});
/** 点击普通键帽时更新键盘 Tab 入口并选中触发键。 */
ui.keyboard.addEventListener('click', event => {
  /** 点击命中的普通键帽按钮。 */
  const button = event.target.closest('button[data-key]');
  if (button) {
    setRoving(button);
    pickTarget(Number(button.dataset.key));
  }
});
/** 普通键帽获得焦点时同步键盘的 Tab 入口。 */
ui.keyboard.addEventListener('focusin', event => {
  if (event.target.matches('button[data-key]')) setRoving(event.target);
});
/** 将屏幕键盘按键事件交给方向导航处理。 */
ui.keyboard.addEventListener('keydown', moveOnKeyboard);
/** 从下拉框选择扩展触发键，或清除目标选择。 */
ui.triggerKey.addEventListener('change', () => pickTarget(ui.triggerKey.value ? Number(ui.triggerKey.value) : undefined));
/** 选择当前组合的轻点方式。 */
ui.tap.addEventListener('click', () => pickTarget(null));
/** 委托处理范围列表点击，选中对应规则。 */
ui.scopeList.addEventListener('click', event => {
  /** 点击命中的规则范围按钮。 */
  const button = event.target.closest('button[data-scope]');
  if (button) pickScope(Number(button.dataset.scope));
});
/** 切换到新建规则表单并聚焦作用范围字段。 */
ui.newRule.addEventListener('click', () => {
  pickScope(null);
  ui.scopeApp.focus();
});
/** 输入规则字段时实时追踪未暂存差异。 */
ui.ruleForm.addEventListener('input', trackDraft);
/** 更改动作类型时刷新关联字段，再记录草稿。 */
ui.ruleForm.addEventListener('change', event => {
  if (event.target === ui.actionKind) paintActionFields();
  trackDraft();
});
/** 通过规则表单提交来暂存规则。 */
ui.ruleForm.addEventListener('submit', stageRule);
/** 点击时放弃当前表单草稿。 */
ui.discardDraft.addEventListener('click', discardDraft);
/** 点击时删除当前规则。 */
ui.deleteRule.addEventListener('click', deleteRule);
/** 点击时撤销最近一次规则删除。 */
ui.undo.addEventListener('click', restoreRule);
/** 打开空白组合编辑器。 */
ui.addGroup.addEventListener('click', () => openComposer(undefined, ui.addGroup));
/** 用当前组合打开编辑器。 */
ui.editGroup.addEventListener('click', () => openComposer(held, ui.editGroup));
/** 取消组合编辑并将焦点还给打开按钮。 */
ui.cancelGroup.addEventListener('click', () => closeComposer(true));
/** 提交组合编辑表单。 */
ui.composer.addEventListener('submit', commitGroup);
/** 用所选修饰键更新组合草稿，保留其中的普通键。 */
ui.groupModifiers.addEventListener('change', () => {
  composer.keys = [...checkedModifiers(ui.groupModifiers), ...composer.keys.filter(key => typeof key === 'number')];
  paintComposer();
});
/** 只有选中普通键后才启用添加按钮。 */
ui.heldKey.addEventListener('change', () => { ui.addHeld.disabled = !ui.heldKey.value; });
/** 将下拉框选中的普通键加入组合草稿并恢复下拉焦点。 */
ui.addHeld.addEventListener('click', () => {
  if (!ui.heldKey.value) return;
  composer.keys.push(Number(ui.heldKey.value));
  paintComposer(true);
});
/** 从组合草稿移除指定普通键并恢复下拉焦点。 */
ui.heldKeys.addEventListener('click', event => {
  /** 点击命中的移除按钮。 */
  const button = event.target.closest('button[data-remove]');
  if (!button) return;
  composer.keys = composer.keys.filter(key => key !== Number(button.dataset.remove));
  paintComposer(true);
});
/** 点击时跳转到未完成的编辑。 */
ui.viewDraft.addEventListener('click', viewDraft);
/** 提交保存表单时请求应用配置。 */
ui.applyForm.addEventListener('submit', applyConfig);
/** 点击时刷新配置或重试连接。 */
ui.refresh.addEventListener('click', refreshConfig);
/** 点击时尝试将本页变更合并到新版配置。 */
ui.merge.addEventListener('click', mergeConfig);
/** 确认放弃本页更改后载入新版服务配置。 */
ui.reload.addEventListener('click', () => {
  if (!remote || !window.confirm('要放弃本页尚未应用的更改并载入最新配置吗？')) return;
  extraGroups.clear();
  acceptConfig(remote);
  showMessage(ui.feedback, '已放弃本页更改并载入最新配置。');
  ui.refresh.focus();
});
/** 浏览器离线时更新连接状态及相关控件。 */
window.addEventListener('offline', () => { offline = true; paintStatus(); });
/** 网络重新可用时，若页面空闲且处于离线状态则重试连接。 */
window.addEventListener('online', () => { if (!busy && offline) refreshConfig(); });

modifierFields(ui.groupModifiers, true);
modifierFields(ui.sendModifiers, false);
buildKeyboard();
refreshConfig();
