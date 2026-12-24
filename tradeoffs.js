// Exact minimax regret over a convex set of nonnegative swing weights.
// Gains are in the user's original units. Weights refer to a full improvement
// from the worst to the best eligible reading on one criterion.
const Tradeoffs = (() => {
  const math = typeof module !== 'undefined' ? require('./model') : DecisionModel;
  const { number, add, sub, mul, div, compare, sum } = math;
  const zero = number(0), one = number(1);
  const max = xs => xs.reduce((a,b) => compare(a,b) >= 0n ? a : b);
  const min = xs => xs.reduce((a,b) => compare(a,b) <= 0n ? a : b);
  const dot = (a,b) => sum(a.map((x,i) => mul(x,b[i])));
  const labels = xs => xs.map(x => x.label);

  function simplex(d) {
    const axes = Array.from({length:d}, (_, i) => i);
    return axes.map(i => ({
      w: axes.map(j => i === j ? one : zero),
      faces: axes.filter(j => j !== i)
    }));
  }

  // The smallest face containing two distinct vertices is the intersection
  // of the constraints tight at both. It is an edge iff it has no third
  // vertex. A half-space cut keeps old vertices and splits crossing edges.
  function split(poly, plane, id) {
    const signs = poly.map(v => dot(v.w, plane));
    const both = [], positive = [], negative = [];
    poly.forEach((v,i) => {
      if (!signs[i].n) both.push({w:v.w, faces:[...v.faces, id]});
      else (signs[i].n > 0n ? positive : negative).push(i);
    });
    for (const i of positive) for (const j of negative) {
      const common = poly[i].faces.filter(f => poly[j].faces.includes(f));
      if (poly.some((v,k) => k !== i && k !== j && common.every(f => v.faces.includes(f)))) continue;
      const t = div(signs[i], sub(signs[i], signs[j]));
      const w = poly[i].w.map((x,k) => add(x,mul(t,sub(poly[j].w[k],x))));
      both.push({w, faces:[...common,id]});
    }
    return {
      first: [...both, ...positive.map(i => poly[i])],
      second: [...both, ...negative.map(i => poly[i])],
      equal: both,
      crosses: positive.length > 0 && negative.length > 0
    };
  }

  // For a fixed option, regret is the maximum of affine differences.
  // Its maximum over the polytope is attained at a vertex.
  function judge(poly, scores, cache) {
    const loss = scores.map(() => ({value:zero}));
    for (const v of poly) {
      if (!cache.has(v)) {
        const values = scores.map(row => dot(row, v.w));
        const top = max(values);
        cache.set(v, {rival:values.indexOf(top), gaps:values.map(x => sub(top,x))});
      }
      const {rival, gaps} = cache.get(v);
      gaps.forEach((value,i) => {
        if (compare(value, loss[i].value) > 0n) loss[i] = {value, rival, w:v.w};
      });
    }
    const risk = min(loss.map(x => x.value));
    const best = loss.flatMap((x,i) => !compare(x.value,risk) ? [i] : []);
    return {loss, risk, best};
  }

  function plane(ranges, {i,j,a,b}) {
    if (!(Number.isInteger(i) && Number.isInteger(j) && i < j && i >= 0 && j < ranges.length &&
        number(a).n > 0n && number(b).n > 0n)) throw new SyntaxError('Invalid trade-off.');
    return ranges.map((r,k) => k === i ? div(number(a),r) : k === j ? div(sub(zero,number(b)),r) : zero);
  }

  function questions(values, ranges) {
    // Query realistic gains from opposing changes in observed alternatives.
    // Also consider coarse ratios when actual differences are uninformative.
    const candidates = new Map();
    for (let i = 0; i < ranges.length; i++) for (let j = i+1; j < ranges.length; j++) {
      function propose(x,y) {
        const a = x.n > 0n ? x : sub(zero,x);
        const b = y.n > 0n ? y : sub(zero,y);
        const key = [i,j,div(a,b).label].join(':');
        if (!candidates.has(key)) candidates.set(key, {i,j,a:a.label,b:b.label,key});
      }
      for (let k=0; k<values.length; k++) for (const other of values.slice(k+1)) {
        const x = sub(values[k][i],other[i]);
        const y = sub(values[k][j],other[j]);
        if (x.n*y.n < 0n) propose(x,y);
      }
      for (const n of [1,2,4]) {
        propose(ranges[i],div(ranges[j],number(n)));
        propose(div(ranges[i],number(n)),ranges[j]);
      }
    }
    return candidates.values();
  }

  function solve(rows, history = []) {
    if (!Array.isArray(rows) || rows.length < 2 || rows.length > 8 ||
        !Array.isArray(rows[0]) || rows[0].length < 1 || rows[0].length > 5 ||
        rows.some(r => !Array.isArray(r) || rows[0].length !== r.length) || history.length > 12)
      throw new RangeError('Use 2–8 options, 1–5 varying measures and at most 12 trade-offs.');
    const values = rows.map(row => row.map(number));
    const lows = values[0].map((_,i) => min(values.map(row => row[i])));
    const ranges = lows.map((x,i) => sub(max(values.map(row => row[i])),x));
    if (ranges.some(x => !x.n)) throw new SyntaxError('Remove constant measures before scoring.');
    const scores = values.map(row => row.map((x,i) => div(sub(x,lows[i]),ranges[i])));
    const d = ranges.length;
    let poly = simplex(d);
    for (const [k,q] of history.entries()) {
      if (q.answer === 'skip') continue;
      if (!['first','second','equal'].includes(q.answer)) throw new SyntaxError('Invalid trade-off response.');
      poly = split(poly, plane(ranges,q), d+k)[q.answer];
      if (!poly.length) return {status:'conflict', at:k};
      if (poly.length > 60) throw new RangeError('Too many extreme weights. Use fewer measures.');
    }
    const cache = new WeakMap();
    const base = judge(poly, scores, cache);
    const report = {
      status: base.risk.n ? 'open' : 'robust',
      best:base.best, risk:base.risk.label, scores:scores.map(labels),
      vertices:poly.map(v => labels(v.w)),
      loss:base.loss.map(x => ({value:x.value.label,rival:x.rival,weights:x.w && labels(x.w)}))
    };
    if (!base.risk.n || history.length === 12) return report;

    // One-step minimax design. In ties prefer smaller total residual regret.
    // Equality is contained in both closed halves.
    let bestWorst, bestSum;
    for (const q of questions(values,ranges)) {
      if (history.some(h => h.key === q.key)) continue;
      const halves = split(poly,plane(ranges,q),d+history.length);
      if (!halves.crosses) continue;
      const risks = [halves.first, halves.second].map(p => judge(p,scores,cache).risk);
      const worst = max(risks), total = sum(risks);
      if (!bestWorst || compare(worst,bestWorst)<0n ||
          (!compare(worst,bestWorst) && compare(total,bestSum)<0n)) {
        bestWorst = worst;
        bestSum = total;
        report.next = {...q, risks: labels(risks)};
      }
    }
    return report;
  }
  // An independent preference model over complete options. Weak preference
  // is reflexive and transitive. Every extra unit can help or leave the
  // user indifferent. There is no assumption about marginal rates.
  function order(rows, history = []) {
    if (!Array.isArray(rows) || rows.length < 2 || rows.length > 8 ||
        !Array.isArray(rows[0]) || !rows[0].length || rows[0].length > 5 ||
        rows.some(row=>!Array.isArray(row) || row.length !== rows[0].length))
      throw new RangeError('Use 2–8 options and 1–5 measures.');
    const xs = rows.map(row=>row.map(number));
    const ids = xs.map((_,i)=>i);
    const proofs = xs.map((a,i) => xs.map((b,j) =>
      a.every((v,k)=>compare(v,b[k])>=0n) ? [{i,j,kind:'dominance'}] : null));
    const skipped = new Set();
    for (const {i,j,answer} of history) {
      if (!ids.includes(i) || !ids.includes(j) || i >= j ||
          !['first','second','equal','skip'].includes(answer))
        throw new SyntaxError('Invalid option comparison.');
      if (answer === 'skip') { skipped.add(i+','+j); continue; }
      if (answer !== 'second') proofs[i][j] = [{i,j,kind:'judgment'}];
      if (answer !== 'first') proofs[j][i] = [{i:j,j:i,kind:'judgment'}];
    }
    for (const k of ids) for (const i of ids) for (const j of ids) {
      const left = proofs[i][k], right = proofs[k][j];
      if (left && right && (!proofs[i][j] || proofs[i][j].length > left.length+right.length))
        proofs[i][j] = [...left,...right];
    }
    const best = ids.filter(i => proofs[i].every(Boolean));
    if (best.length) return {status:'robust',best,proofs};
    // Compare two undominated classes. Either answer merges them or
    // removes at least one from consideration for the next question.
    const leaders = ids.filter(i => !ids.some(j => proofs[j][i] && !proofs[i][j]));
    for (const i of leaders) for (const j of leaders)
      if (i<j && !proofs[i][j] && !skipped.has(i+','+j))
        return {status:'open',best,proofs,leaders,next:{i,j}};
    return {status:'open',best,proofs,leaders};
  }
  return {solve,order};
})();
if (typeof module !== 'undefined') module.exports = Tradeoffs;
