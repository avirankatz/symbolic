// The viewer consumes the proof DAG. It never has to interpret the prompt.
function createProofViewer({ el, icon, inspect, label }) {
  const graph = document.getElementById('graph');
  const canvas = document.getElementById('canvas');
  const picker = document.getElementById('results');
  const controls = document.getElementById('transport');
  const progress = document.getElementById('progress');
  const step = document.getElementById('step');
  const replay = document.getElementById('replay');
  const previous = document.getElementById('previous');
  const next = document.getElementById('next-step');
  const svgNS = 'http://www.w3.org/2000/svg';
  const kinds = {
    fact: ['fact', 'Fact'], rule: ['rule', 'Rule'], inference: ['inference', 'Inference'],
    conclusion: ['check', 'Conclusion'], assumption: ['fact', 'Assumption'], missing: ['unknown', 'Missing fact'],
    unknown: ['unknown', 'Unproven'], conflict: ['alert', 'Conflict'], number: ['code', 'Number'], calculation: ['code', 'Calculation']
  };
  let cards = new Map();
  let edges = [];
  let roots = [];
  let current = 0;
  let timer;

  function draw() {
    if (!cards.size || !graph.offsetWidth) return;
    graph.querySelector('.edges')?.remove();
    edges = [];
    // Decide from available space, not the width of cards after stacking.
    const stack = graph.classList.contains('linear') || (graph.offsetWidth < 480 && graph.querySelector('.rank :nth-child(3).node'));
    graph.classList.toggle('stack', Boolean(stack));
    if (stack) return;
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'edges');
    svg.setAttribute('aria-hidden', 'true');
    const bounds = graph.getBoundingClientRect();
    const rects = new Map([...cards].map(([node, button]) => [node, button.getBoundingClientRect()]));

    for (const [child, end] of rects) {
      const sources = [...new Set(child.parents)].sort((a, b) => rects.get(a).left - rects.get(b).left);
      for (const [i, parent] of sources.entries()) {
        const start = rects.get(parent);
        const x = start.left - bounds.left + start.width / 2;
        const y = start.bottom - bounds.top;
        const center = end.left - bounds.left + end.width / 2;
        const tx = Math.abs(center - x) < 1 ? center : center + (i - (sources.length - 1) / 2) * 32;
        const ty = end.top - bounds.top - 2;
        const h = (ty - y) * 0.58;
        const edge = document.createElementNS(svgNS, 'path');
        edge.setAttribute('d', `M${x} ${y} C${x} ${y+h} ${tx} ${ty-h} ${tx} ${ty} m-4 -6 4 6 4 -6`);
        const port = document.createElementNS(svgNS, 'circle');
        port.setAttribute('cx', x);
        port.setAttribute('cy', y);
        port.setAttribute('r', 3);
        const group = document.createElementNS(svgNS, 'g');
        group.append(edge, port);
        group.classList.toggle('pending', cards.get(child).classList.contains('pending'));
        edges.push({ group, child });
        svg.append(group);
      }
    }
    graph.prepend(svg);
  }
  new ResizeObserver(() => requestAnimationFrame(draw)).observe(graph);

  function stop() {
    clearInterval(timer);
    timer = null;
    replay.replaceChildren(icon('play'), 'Replay');
  }
  function go(n, scroll = true) {
    current = Math.max(1, Math.min(cards.size, n));
    if (current === cards.size) stop();
    previous.disabled = current <= 1;
    next.disabled = current >= cards.size;
    step.textContent = `${current} / ${cards.size}`;
    progress.value = current;
    const buttons = [...cards.values()];
    buttons.forEach((button, i) => button.classList.toggle('pending', i >= current));
    for (const { group, child } of edges) group.classList.toggle('pending', cards.get(child).classList.contains('pending'));
    const last = buttons[current - 1];
    if (scroll && last) canvas.scrollTop = last.offsetTop + (last.offsetHeight - canvas.clientHeight) / 2;
  }
  previous.onclick = () => { stop(); go(current - 1); };
  next.onclick = () => { stop(); go(current + 1); };
  replay.onclick = () => {
    if (timer) return stop();
    if (current === cards.size) go(1);
    replay.replaceChildren(icon('pause'), 'Pause');
    timer = setInterval(() => go(current + 1), 1000);
  };

  function build(root) {
    stop();
    cards.clear();
    edges = [];
    graph.replaceChildren();
    canvas.scrollTop = 0;
    controls.hidden = true;
    if (!root) {
      graph.className = '';
      graph.append(el('p', 'empty', 'Ask a question to see the reasoning here.'));
      return;
    }
    const path = Logic.walk([root]);
    // Longest distance from the result keeps shared premises above every use.
    const ranks = new Map([[root, 0]]);
    for (const item of [...path].reverse()) {
      for (const p of item.parents ?? []) ranks.set(p, Math.max(ranks.get(p) ?? 0, ranks.get(item) + 1));
    }
    const rows = Array.from({ length: Math.max(...ranks.values()) + 1 }, () => []);
    for (const item of path) rows[ranks.get(item)].push(item);
    const skipsRow = path.some(n => n.parents?.some(p => ranks.get(p) > ranks.get(n) + 1));
    graph.className = skipsRow || rows.some(row => row.length > 3) ? 'linear' : '';
    const order = rows.reverse().flat();
    for (const row of rows) {
      const group = el('div', 'rank');
      for (const item of row) {
        const kind = item === root && ['inference', 'calculation'].includes(item.kind) ? 'conclusion' : item.kind;
        const [symbol, name] = kinds[kind];
        const card = el('button', `node ${kind}`);
        const tag = el('span', 'node-kind', item.builtin ? 'Built-in rule' : name);
        tag.prepend(icon(symbol));
        card.append(tag, el('span', 'node-label', label(item)));
        const refs = item.parents?.map(p => order.indexOf(p) + 1);
        const description = `Step ${cards.size + 1}. ${tag.textContent}. ${label(item)}${refs ? '. Uses steps ' + refs.join(', ') : ''}`;
        card.setAttribute('aria-label', description);
        card.title = 'Inspect this step';
        card.append(el('span', 'references', `Step ${cards.size + 1}${refs ? ' · Uses ' + refs.join(', ') : ''}`));
        card.onclick = () => { stop(); inspect(item, tag.textContent); };
        group.append(card);
        cards.set(item, card);
      }
      graph.append(group);
    }
    progress.max = cards.size;
    controls.hidden = cards.size < 2;
    go(cards.size, false);
    draw();
  }
  picker.onchange = () => build(roots[picker.selectedIndex]);
  function show(nodes) {
    roots = nodes;
    picker.parentElement.hidden = roots.length < 2;
    picker.replaceChildren(...roots.map((n, i) => new Option(`${i + 1}. ${label(n)}`)));
    build(roots[0]);
  }
  return { show, stop };
}
