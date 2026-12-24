const byId = id => document.getElementById(id);
const composer = byId('composer');
const input = byId('prompt');
const messages = byId('messages');
const suggestions = byId('suggestions');
const modal = byId('modal');
const dialogBody = byId('dialog-body');
const inspector = byId('inspector');
const theater = byId('theater');
const expand = byId('expand-panel');
const memory = byId('memory');
const label = n => n.atom ? Language.say(n.atom) : n.text;
let chat = new Symbolic();
const storageKey = 'symbolic.session.v1';
const warning = byId('save-warning');
let events = [];
let saved = null;

function warn(message) {
  warning.hidden = false;
  warning.textContent = message;
}
function save(reset = false) {
  try {
    if (!(reset && saved === undefined) && localStorage.getItem(storageKey) !== saved) {
      return warn('Chat changed in another tab. Changes here won’t save. Reload to see the saved chat.');
    }
    const next = JSON.stringify({ events, draft: input.value });
    localStorage.setItem(storageKey, next);
    saved = next;
    if (location.protocol === 'file:') {
      warn('This browser may not keep changes to local files. Run npm start and use http://127.0.0.1:8000 for reliable saving.');
    } else warning.hidden = true;
  } catch {
    warn('Changes couldn’t be saved in this browser.');
  }
}

const examples = [
  ['Research public data without sending chat text', 'Research: FRA, DEU, JPN\nRead: wb population 2023\nRead: owid renewable electricity percent 2023'],
  ...Advisor.examples, ...Planner.examples, ...Induction.examples, ...Inquiry.examples,
  ['Compare imported estimates', 'Compare France and Canada by French share'],
  ['Rank imported estimates', 'Rank all by population'],
  ['Chain of deductions', 'Pip is a robin. All robins are birds. All birds have wings.\n\nDoes Pip have wings?'],
  ['Import population, literacy and language estimates from Unicode CLDR 47', 'Learn world facts v1'],
  ['Have a conversation', 'Hi, my name is Sasha. I enjoy drawing and hiking.'],
  ['Find a missing premise', 'Mira is a pilot. If someone is a pilot and has a badge, then they can enter. Can Mira enter?'],
  ['Prove a general rule', 'All cedars are trees. All trees are plants. Are all cedars plants?'],
  ['Join family relationships', 'Ada is a parent of Bea. Bea is a parent of Cal. If X is a parent of Y and Y is a parent of Z, then X is a grandparent of Z. Who is a grandparent of Cal?'],
  ['Trace a location', 'The coin is in the purse. The purse is in the drawer. The drawer is in the desk. Where is the coin?'],
  ['Test an assumption', 'Suppose Iris is taller than Sam. Sam is taller than Leo. Is Leo shorter than Iris?'],
  ['Spot a contradiction', 'No robots are human. Sol is a robot. Sol is human. Is Sol human?'],
  ['Calculate exactly', 'What is (3.5 + 1/2) × 2^3?']
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', `#${name}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}
function button(name, className, action, symbol) {
  const b = el('button', className);
  if (symbol) b.append(icon(symbol));
  if (className === 'icon') {
    b.title = name;
    b.setAttribute('aria-label', name);
  } else b.append(name);
  b.onclick = action;
  return b;
}
function mark() {
  const img = el('img');
  img.src = 'mark.svg';
  img.alt = '';
  return img;
}
function openDialog(title, ...content) {
  byId('dialog-title').textContent = title;
  dialogBody.replaceChildren(...content);
  modal.showModal();
  modal.scrollTop = 0;
}
byId('dismiss').onclick = () => modal.close();
byId('guide').onclick = () => openDialog('How it works', byId('guide-copy').content.cloneNode(true));
byId('open-examples').onclick = () => {
  const list = el('div', 'examples');
  for (const [title, prompt] of examples) {
    const b = button(title, 'example', () => { modal.close(); insert(prompt); });
    b.append(el('span', '', prompt));
    list.append(b);
  }
  openDialog('Try an example', el('p', '', 'Choose a prompt to add to your message. You can edit it before sending.'), list);
};
function inspect(item, heading) {
  const detail = el('div', 'detail');
  detail.append(el('h3', '', label(item)), el('code', '', Language.notation(item)));
  if (item.hypothetical) detail.append(el('p', '', 'An unproven rule used only for this prediction.'));
  if (item.reviewed) detail.append(el('p', '', 'Reviewed historical observation · ' + item.retrieved),
    el('code', '', (item.locator || 'Whole document') + ' · SHA-256 ' + item.digest));
  if (item.source) detail.append(el('p', '', `From “${item.source}”.`));
  if (item.parents) {
    detail.append(el('h3', '', 'Depends on'));
    const list = el('ul');
    for (const p of item.parents) list.append(el('li', '', label(p) + (p.kind === 'missing' ? ' (missing)' : '')));
    detail.append(list);
  } else {
    const note = { assumption: 'A temporary premise. It isn’t saved.', missing: 'Needed by this rule, but not established.', unknown: 'Neither this nor its opposite was established.', number: 'An input to the calculation.' };
    detail.append(el('p', '', item.builtin ? 'A built-in rule for ordered relationships.' : item.world ? 'Historical dataset estimate.' : item.source ? 'See source above.' : note[item.kind] ?? 'Supplied in the conversation.'));
  }
  openDialog(heading, detail);
}
const viewer = createProofViewer({ el, icon, inspect, label });
const tabs = [byId('proof-tab'), byId('memory-tab')];
function selectTab(tab) {
  viewer.stop();
  for (const t of tabs) {
    const active = t === tab;
    t.setAttribute('aria-selected', String(active));
    t.tabIndex = active ? 0 : -1;
    byId(t.getAttribute('aria-controls')).hidden = !active;
  }
}
for (const tab of tabs) {
  tab.onclick = () => selectTab(tab);
  tab.onkeydown = event => {
    const target = { Home: tabs[0], End: tabs[1], ArrowLeft: tabs.find(t => t !== tab), ArrowRight: tabs.find(t => t !== tab) }[event.key];
    if (!target) return;
    event.preventDefault();
    selectTab(target);
    target.focus();
  };
}
function expandPanel() {
  theater.append(inspector);
  expand.setAttribute('aria-label', 'Close inspector');
  expand.title = 'Close inspector';
  expand.replaceChildren(icon('close'));
  theater.showModal();
  tabs.find(t => t.tabIndex === 0).focus();
}
expand.onclick = () => theater.open ? theater.close() : expandPanel();
byId('inspect').onclick = expandPanel;
theater.onclose = () => {
  if (theater.open) return;
  viewer.stop();
  byId('dock').append(inspector);
  expand.setAttribute('aria-label', 'Expand inspector');
  expand.title = 'Expand inspector';
  expand.replaceChildren(icon('expand'));
  (byId('dock').offsetWidth ? expand : byId('inspect')).focus();
};
function showProof(roots, requested = false) {
  selectTab(tabs[0]);
  viewer.show(roots);
  if (!requested) return;
  if (!theater.open && !byId('dock').offsetWidth) expandPanel();
  else byId('canvas').focus();
}

let displayedDb;
function renderMemory() {
  if (displayedDb === chat.db) return;
  displayedDb = chat.db;
  byId('total').textContent = chat.entries.length;
  memory.replaceChildren();
  if (!chat.entries.length) memory.append(el('p', 'empty', 'Memory is empty. Send a fact or a rule to add it here.'));
  const derived = [...chat.db.facts.values()].filter(n => n.parents);
  const groups = [
    ['Preferences', chat.entries.filter(e => e.trade)],
    ['Facts', chat.entries.filter(e => e.atom && !e.world && !e.trade)],
    ['Rules', chat.db.rules], ['Inferences', derived],
    ['World estimates', chat.entries.filter(e => e.world)]
  ];
  const results = el('div');
  const search = el('input','memory-search');
  search.type = 'search';
  search.placeholder = 'Filter memory by name, property or source';
  search.setAttribute('aria-label','Search memory');
  search.oninput = () => drawMemory(results,groups,search.value);
  if (chat.entries.length || derived.length) memory.append(search,results);
  drawMemory(results,groups,'');
}
function drawMemory(results,groups,query) {
  results.replaceChildren();
  const needle = query.trim().toLowerCase();
  const matches = entry => !needle || [label(entry), Language.notation(entry), entry.source]
    .some(value => value?.toLowerCase().includes(needle));
  for (const [name, group] of groups) {
    const entries = group.filter(matches);
    if (!entries.length) continue;
    results.append(el('h3', '', `${name} (${entries.length})`));
    const rows = el('div');
    results.append(rows);
    let shown = 0;
    function more() {
      const start = shown;
      shown += 60;
      for (const entry of entries.slice(start,shown)) {
        const item = el('div', `memory-item ${entry.kind}`);
        const text = el('div');
        text.append(el('strong', '', label(entry)), el('code', '', Language.notation(entry)));
        if (entry.atom && chat.db.facts.has(Logic.key(Logic.opposite(entry.atom)))) text.append(el('span', 'warning', 'Conflicting evidence'));
        const action = entry.parents ? button(`Show proof: ${label(entry)}`, 'icon', () => showProof([entry], true), 'branch')
          : button(`Forget: ${label(entry)}`, 'icon', () => confirmForget(entry), 'trash');
        item.append(icon(entry.kind), text, action);
        rows.append(item);
      }
      if (shown < entries.length) {
        const expand = button('Show more ' + name.toLowerCase(), 'outlined', () => { expand.remove(); more(); });
        rows.append(expand);
      }
    }
    more();
  }
  if (needle && !results.childElementCount) results.append(el('p','empty','No matching entries.'));
}
function confirmForget(entry) {
  confirmAction('Forget this premise?', `“${label(entry)}” will be removed from memory. I’ll recompute the conclusions. Earlier replies will stay in the conversation.`, 'Forget', () => {
    const removed = chat.entries.indexOf(entry);
    try {
      chat.forget(entry);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return openDialog('Memory unchanged', el('p', '', 'Removing this premise exposed a longer proof that exceeds the work limit. Remove a related rule first.'));
    }
    events.push({ removed });
    save();
    renderMemory();
    viewer.show([]);
    appendRemoval(entry);
    messages.scrollTop = messages.scrollHeight;
    suggestions.replaceChildren();
    tabs[1].focus();
  });
}
function appendRemoval(entry) {
  messages.append(el('p', 'event', `Removed from memory: ${label(entry)}.`));
}
function confirmAction(title, description, verb, action) {
  const actions = el('div', 'actions');
  const cancel = button('Cancel', 'outlined', () => modal.close());
  actions.append(cancel, button(verb, 'danger', () => { modal.close(); action(); }));
  openDialog(title, el('p', '', description), actions);
  cancel.focus();
}
byId('reset').onclick = () => confirmAction('Start a new chat?', 'This clears the conversation, your draft, decision edits and everything in memory. This can’t be undone.', 'Start new chat', () => {
  chat = new Symbolic();
  document.dispatchEvent(new Event('symbolic-reset'));
  events = [];
  input.value = '';
  save(true);
  showWelcome();
  resizeInput();
  input.focus();
});
const starters = [
  ['Choose', 'Compare options', 'branch', Advisor.examples[0],
    'Change the fares or journey times. Answer the follow-up questions to narrow the choices.'],
  ['Plan', 'Find a sequence of actions', 'inference', Planner.examples[0],
    'Numbers in parentheses are costs. Raise the train cost or teach “I have a pass.” first and try again.'],
  ['Discover', 'Test competing rules', 'rule', Induction.examples[0],
    'Look for a case that separates the rules. Try “Predict: Ren is a pilot. Can Ren enter?” before simulating a test.'],
  ['Investigate', 'Find missing evidence', 'unknown', Inquiry.examples[0],
    'Try yes, no or skip. Answers stay inside this investigation. Compare the alternative proofs in the inspector.'],
  ['Explore', 'Load 884 estimates', 'database', ['World facts · CLDR 47','Learn world facts v1'],
    'Add historical estimates to memory. Then try “Rank all by population” or “What is the French share of Canada?”'],
  ['Prove', 'Trace a deduction', 'fact', ['From facts to conclusions', 'Pip is a robin. All robins are birds. All birds have wings. Does Pip have wings?'],
    'These facts and rules enter memory. Try changing a condition, inspecting the proof or removing a premise.']
];
function showWelcome() {
  const welcome = el('div','welcome');
  const choices = el('div','starters');
  welcome.append(mark(),el('h3','','What do you want to work out?'),
    el('p','','Start with a question or try an editable example.'),choices);
  messages.replaceChildren(welcome);
  suggestions.replaceChildren();
  renderMemory();
  showProof([]);
  function preview(index, selected) {
    const [, , , [name, prompt], hint] = starters[index];
    const graph = byId('graph');
    const panel = el('div','starter-preview');
    const draft = el('textarea');
    draft.value = prompt;
    draft.rows = Math.min(10, prompt.split('\n').length + Math.floor(prompt.length/45) + 1);
    draft.spellcheck = false;
    draft.setAttribute('aria-label','Editable example');
    const run = button('Run example', 'run-example', () => {
      if (!draft.value.trim()) return;
      if (modal.open) modal.close();
      send(draft.value.trim(), true);
    }, 'play');
    panel.append(el('span','eyebrow','Editable example'),el('h3','',name),draft,el('p','',hint),run);
    graph.replaceChildren(panel);
    selectTab(tabs[0]);
    for (const [i,b] of [...choices.children].entries()) b.setAttribute('aria-pressed', String(index === i));
    if (selected && !byId('dock').offsetWidth) {
      openDialog(name, panel);
      modal.addEventListener('close', () => {
        if (welcome.isConnected && !graph.firstChild) graph.append(panel);
      }, {once:true});
    }
  }
  starters.forEach(([name,hint,symbol],i) => {
    const b = button(name,'starter',() => preview(i,true),symbol);
    b.append(el('small','',hint));
    choices.append(b);
  });
  preview(0,false);
}

function audit({heading,scoreTable,vertices,loss,conditions}) {
  const details = el('details','audit');
  details.append(el('summary','','Check the trade-offs'));
  const line = text => details.append(el('p','',text));
  if (conditions.length) line('Comparisons · ' + conditions.join(' · '));
  line(heading + '. Zero is worst and one is best among eligible options.');
  scoreTable.forEach((text,i) => line(text + ' · worst loss ' + loss[i].value));
  line('I tested every extreme weighting below. A linear score difference at any other allowed weighting is a mixture of these differences.');
  details.append(el('code','',vertices.map(row => row.join('  ·  ')).join('\n')));
  return details;
}

function copyAnswer(answer) {
  const copy = button('Copy answer', 'icon', async () => {
    const text = `${answer.title}\n${answer.body}`;
    try {
      await navigator.clipboard.writeText(text);
      copy.replaceChildren(icon('tick'));
      byId('notice').textContent = 'Answer copied';
      setTimeout(() => { copy.replaceChildren(icon('copy')); byId('notice').textContent = ''; }, 1600);
    } catch {
      const field = el('textarea');
      field.readOnly = true;
      field.value = text;
      field.setAttribute('aria-label', 'Answer');
      openDialog('Copy the selected answer', field);
      field.select();
    }
  }, 'copy');
  return copy;
}
const statuses = {
  plan: ['branch', 'Plan'], open: ['unknown', 'Trade-off'], choice: ['check', 'Conditional choice'],
  proven: ['check', 'Proven'], refuted: ['check', 'Refuted'], found: ['database', 'Found'], learned: ['database', 'Learned'],
  conflict: ['alert', 'Conflict'], invalid: ['alert', 'Not parsed'], unknown: ['unknown', 'Unknown'], calculated: ['check', 'Calculated'],
  hypothesis: ['fact', 'Hypothesis'], known: ['database', 'In memory'], guide: ['book', 'Guide'], chat: ['book', 'Conversation']
};
function send(text, example = false) {
  const answer = chat.respond(text);
  events.push({ text, example });
  save();
  appendTurn({ text, answer, example }, true);
  if (!example) input.focus({ preventScroll: true });
}
function rememberEvidence(records) {
  const answer = chat.remember(records);
  events.push({ records });
  save();
  appendTurn({ records, answer }, true);
}
function appendTurn({ text, answer, example, records }, latest) {
  messages.querySelector('.welcome')?.remove();
  const turn = el('article', 'turn');
  const user = el('div', 'user');
  const meta = el('div', 'user-meta', example ? 'Example prompt' : 'You');
  if (records) text = 'Save reviewed evidence · ' + [...new Set(records.map(r => r.spec))].join(', ');
  else meta.append(button('Reuse prompt', 'icon', () => insert(text), 'edit'));
  user.append(meta, el('p', 'bubble', text));
  const reply = el('div', 'reply');
  const author = el('div', 'author', 'Symbolic');
  author.prepend(mark());
  const [symbol, status] = statuses[answer.status];
  const badge = el('span', `badge ${answer.status}`, status);
  badge.prepend(icon(symbol));
  const metaBar = el('div', 'meta');
  metaBar.append(badge);
  if (answer.roots.length) {
    const steps = Logic.walk(answer.roots).filter(n => n.kind === 'inference').length;
    const name = steps ? `${steps} inference${steps === 1 ? '' : 's'}` : 'View reasoning';
    const trace = button(name, 'plain trace', () => showProof(answer.roots, true), 'branch');
    trace.title = 'View reasoning for this answer';
    metaBar.append(trace);
  }
  if (answer.research) metaBar.append(button('Review sources', 'plain research-link',
    () => document.dispatchEvent(new CustomEvent('symbolic-research', { detail: answer.research })), 'globe'));
  metaBar.append(copyAnswer(answer));
  reply.append(author, el('h3', '', answer.title), el('p', 'explanation', answer.body));
  if (answer.certificate) reply.append(audit(answer.certificate));
  if (answer.temporary) reply.append(el('p', 'temporary', 'Temporary · Memory unchanged'));
  reply.append(metaBar);
  turn.append(user, reply);
  messages.append(turn);
  if (!latest) return;
  const actions = [...(answer.choices ?? []), ...answer.suggestions.map(text => ({label:text,text}))];
  suggestions.replaceChildren(...actions.map(a => button(a.label, 'suggestion', () => send(a.text), 'arrow')));
  suggestions.scrollLeft = suggestions.scrollTop = 0;
  renderMemory();
  showProof(answer.roots);
  const maxTop = messages.scrollHeight - messages.clientHeight;
  messages.scrollTop = Math.min(maxTop, Math.max(turn.offsetTop - 8, reply.offsetTop - messages.clientHeight / 3));
}
function resizeInput() {
  input.rows = 2;
  const line = parseFloat(getComputedStyle(input).lineHeight);
  input.rows = Math.min(6, Math.max(2, Math.round(input.scrollHeight / line)));
}
function insert(text) {
  input.setCustomValidity('');
  input.value += (input.value.trim() ? '\n' : '') + text;
  input.oninput();
  input.focus();
}
input.oninput = () => { input.setCustomValidity(''); resizeInput(); save(); };
input.onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    composer.requestSubmit();
  }
};
composer.onsubmit = event => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) {
    input.setCustomValidity('Write a question or a fact.');
    return input.reportValidity();
  }
  input.value = '';
  resizeInput();
  send(text);
};
function start() {
  let session;
  try {
    saved = localStorage.getItem(storageKey);
    if (saved !== null) session = restoreSession(saved);
  } catch {
    warn('Couldn’t load your chat. Start a new chat to replace the saved data.');
    saved = undefined;
  }
  if (!session) return showWelcome();
  chat = session.chat;
  events = session.events;
  input.value = session.draft;
  resizeInput();
  if (!events.length) return showWelcome();
  session.turns.forEach((turn, i) => {
    if (turn.entry) appendRemoval(turn.entry);
    else appendTurn(turn, i === events.length - 1);
  });
  if (session.turns.at(-1).entry) {
    renderMemory();
    showProof([]);
    messages.scrollTop = messages.scrollHeight;
  }
}
start();
