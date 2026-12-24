// Independent oracle: intersect d-1 tight constraints in RAW marginal-rate
// coordinates by integer cofactors, then convert rays to swing weights.
const assert = require('node:assert/strict');
const {solve,order} = require('../tradeoffs');
const range = n => Array.from({length:n},(_,i) => i);
const dot = (x,y) => x.reduce((s,v,i) => s+v*y[i],0);
const gcd = (a,b) => b ? gcd(b,a%b) : Math.abs(a);
function fraction(n,d) {
  assert.ok(Number.isSafeInteger(n) && Number.isSafeInteger(d) && d > 0);
  const g = gcd(n,d);
  return g === d ? String(n/g) : (n/g)+'/'+(d/g);
}
function det(a) {
  if (!a.length) return 1;
  return a[0].reduce((total,x,j) => !x ? total :
    total+(j%2 ? -x : x)*det(a.slice(1).map(r => r.filter((_,k) => k!==j))),0);
}
function enumerate(rows,answers) {
  const d = rows[0].length;
  const axes = range(d);
  const spans = axes.map(i => Math.max(...rows.map(r=>r[i]))-Math.min(...rows.map(r=>r[i])));
  const planes = axes.map(i => axes.map(j => +(i===j)));
  for (const q of answers) {
    const v = axes.map(i => i===q.i ? q.a : i===q.j ? -q.b : 0);
    if (q.answer !== 'second') planes.push(v);
    if (q.answer !== 'first') planes.push(v.map(x => -x));
  }
  const vertices = new Set(), loss = rows.map(()=>[0,1]);
  function inspect(binding) {
    let ray = axes.map(i => (i%2 ? -1 : 1)*det(binding.map(r=>r.filter((_,j)=>i!==j))));
    if (ray.some(v=>v<0)) ray = ray.map(v => -v);
    if (!ray.some(Boolean) || planes.some(p=>dot(p,ray)<0)) return;
    const mass = dot(spans,ray);
    vertices.add(axes.map(i=>fraction(spans[i]*ray[i],mass)).join(','));
    const scores = rows.map(r=>dot(ray,r)), top = Math.max(...scores);
    scores.forEach((s,i) => {
      if ((top-s)*loss[i][1]>mass*loss[i][0]) loss[i]=[top-s,mass];
    });
  }
  function subsets(start,active) {
    if (active.length === d-1) return inspect(active);
    for (let i=start; i<planes.length; i++) subsets(i+1,[...active,planes[i]]);
  }
  subsets(0,[]);
  return {vertices,loss:loss.map(([n,d])=>fraction(n,d))};
}

function generator(seed) {
  let state = seed;
  return n => {
    state = (Math.imul(1664525,state)+1013904223)>>>0;
    return Math.floor(n*state/4294967296);
  };
}
function data(d,draw) {
  const rows = range(4).map(()=>range(d).map(()=>draw(12)-4));
  for(const i of range(d)) if (rows.every(r=>r[i]===rows[0][i])) rows[0][i]++;
  return rows;
}
function validate(seed=42071,trials=400) {
  const draw = generator(seed);
  const results = {seed,trials,conflict:0,robust:0,open:0};
  for (let t=0; t<trials; t++) {
    const d = 2+draw(4), rows = data(d,draw);
    const answers = range(draw(7)).map(() => {
      const i=draw(d-1), j=i+1+draw(d-1-i);
      return {i,j,a:1+draw(6),b:1+draw(6),answer:['first','second','equal'][draw(3)]};
    });
    const ref = enumerate(rows,answers);
    const actual = solve(rows,answers);
    const status = !ref.vertices.size ? 'conflict' : ref.loss.includes('0') ? 'robust' : 'open';
    const context = JSON.stringify({t,rows,answers});
    assert.equal(actual.status,status,context);
    if (status!=='conflict') {
      assert.deepEqual(new Set(actual.vertices.map(v=>v.join(','))),ref.vertices,context);
      assert.deepEqual(actual.loss.map(v=>v.value),ref.loss,context);
    }
    results[status]++;
  }
  return results;
}
const ratio = x => {
  const [n,d=1] = x.split('/').map(Number);
  return n/d;
};
// An independent simulated respondent. Improvements are measured from
// the least favorable observed value of each criterion. Both families use
// the same worlds and rates. In the second, f(t) = t/(1+t) saturates.
function respondent(rows, rates, diminishing) {
  const lows = rates.map((_,j) => Math.min(...rows.map(r => r[j])));
  function gain(text, j) {
    const [n,d=1] = String(text).split('/').map(Number);
    return [rates[j]*n, diminishing ? n+d : d];
  }
  // Exact small-integer arithmetic, independent of the solver's rationals.
  const scores = rows.map(row => row.reduce(([n,d], x, j) => {
    const [a,b] = gain(x-lows[j],j);
    return [n*b+a*d, d*b];
  }, [0,1]));
  function optimal(i) {
    const [n,d] = scores[i];
    return scores.every(([a,b]) => {
      assert.ok(Number.isSafeInteger(n*b) && Number.isSafeInteger(a*d));
      return n*b >= a*d;
    });
  }
  function answer(q) {
    const [a,b] = gain(q.a,q.i), [c,d] = gain(q.b,q.j);
    return a*d > b*c ? 'first' : a*d < b*c ? 'second' : 'equal';
  }
  function compare(i,j) {
    const [a,b] = scores[i], [c,d] = scores[j];
    return a*d > b*c ? 'first' : a*d < b*c ? 'second' : 'equal';
  }
  return {optimal,answer,compare};
}

function interviews(d,trials=80,seed=12450,diminishing=false) {
  const draw = generator(seed+d);
  const whole = {trials,questions:0,most:0};
  let firstError;
  const totals = range(7).map(round=>({round,certified:0,withSuboptimal:0,allSuboptimal:0,meanRisk:0}));
  for (let t=0;t<trials;t++) {
    const rows=data(d,draw);
    const rates=range(d).map(()=>1+draw(9));
    const user=respondent(rows,rates,diminishing);
    // These comparisons explicitly supply judgments about the actual
    // options. They are a different source of evidence from marginal gains.
    const pairs = [];
    let direct = order(rows);
    while (direct.next) {
      const {i,j} = direct.next;
      pairs.push({i,j,answer:user.compare(i,j)});
      assert.ok(pairs.length < rows.length);
      direct = order(rows,pairs);
    }
    whole.questions += pairs.length;
    whole.most = Math.max(whole.most,pairs.length);
    assert.ok(direct.best.length && direct.best.every(user.optimal));
    const history=[];
    let r=solve(rows), previous=Infinity;
    for (const summary of totals) {
      assert.ok(ratio(r.risk)<=previous);
      previous=ratio(r.risk);
      summary.meanRisk+=previous/trials;
      if (r.status==='robust') {
        summary.certified++;
        const good = r.best.filter(user.optimal).length;
        if (!diminishing) assert.equal(good,r.best.length);
        if (good < r.best.length) summary.withSuboptimal++;
        if (!good) {
          summary.allSuboptimal++;
          firstError ??= {trial:t,rows,rates,answers:history.map(q=>q.answer),
            certified:r.best,optimal:range(rows.length).filter(user.optimal),direct:pairs.map(q=>q.answer)};
        }
      }
      if (summary.round === 6 || !r.next) continue;
      history.push({...r.next,answer:user.answer(r.next)});
      r=solve(rows,history);
    }
  }
  return {d,trials,seed:seed+d,diminishing,whole,firstError,totals};
}
module.exports = {validate,interviews};
if (require.main===module) console.log(JSON.stringify({
  comparison:validate(), hidden:[2,3,4].map(d=>interviews(d)),
  misspecified:[2,3,4].map(d=>interviews(d,80,12450,true))
}, null, 2));
