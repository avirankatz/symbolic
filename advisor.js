// Elicit local trade-offs without treating a preference as a fact about the world.
const Advisor = (() => {
  const node = typeof module !== 'undefined';
  const engine = node ? require('./tradeoffs') : Tradeoffs;
  const readings = node ? require('./readings') : Readings;
  const logic = node ? require('./logic') : Logic;
  const language = node ? require('./language') : Language;
  const inquiry = node ? require('./inquiry') : Inquiry;
  const {number,compare,sub} = node ? require('./model') : DecisionModel;
  const examples = [
    ['Learn what matters on a commute', [
      'Choose: Train, Bus, Taxi',
      'Minimize dollars: 8, 3, 13',
      'Minimize minutes: 30, 55, 20',
      'Profile: commute'
    ].join('\n')],
    ['Weigh three competing goals', [
      'Choose: Pine, River, Hill, Lake',
      'Minimize rent: 980, 1050, 920, 1400',
      'Minimize minutes: 25, 12, 40, 7',
      'Maximize area: 52, 45, 75, 70',
      'Require: rent <= 1200'
    ].join('\n')],
    ['Compare using a requirement from memory', [
      'Choose: Rail, Ferry',
      'Minimize costs: 6, 4',
      'Require: can board',
      'Require: costs <= my budget'
    ].join('\n')],
    ['Challenge constant returns', [
      'Choose: A, B, C, D',
      'Maximize speed: 0, 9, 2, 7',
      'Maximize quality: 7, 6, 0, 5'
    ].join('\n')]
  ];
  const low = x => x.toLowerCase();
  const gain = (d,a) => (d.min ? 'Reduce ' : 'Increase ') + d.name + ' by ' + a;
  const entry = (text, parents = []) => ({kind:'calculation', text, parents});
  function check(ok, message) { if (!ok) throw new SyntaxError(message); }
  function parse(text) {
    const [header,...lines] = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const names = readings.parseNames(header.replace(/^choose(?:\s*:| between)\s*/i,''));
    check(names.length >= 2 && names.length <= 8, 'Choose 2–8 options separated by commas.');
    const measures = [], requirements = [];
    let profile, wholeOnly = false;
    for (const line of lines) {
      const m = line.match(/^(minimize|maximize) +([\p{L}][\p{L}\d _-]{0,39})(?::(.+))?$/iu);
      const hard = line.match(/^require:\s*(.+)$/i);
      const save = line.match(/^profile:\s*([\p{L}][\p{L}\d -]{0,30})$/iu);
      if (m) {
        const name = low(m[2].trim());
        check(!measures.some(d => d.name === name), 'Use each measure once.');
        const values = m[3]?.split(',').map(x => x.trim());
        check(!values || values.length === names.length, 'Provide one value per option for ' + name + '. Use ? for a memory lookup.');
        measures.push({name, min:low(m[1]) === 'minimize', values});
      } else if (hard) requirements.push(hard[1]);
      else if (save && !profile) profile = low(save[1]);
      else if (/^mode:\s*whole$/i.test(line) && !wholeOnly) wholeOnly = true;
      else throw new SyntaxError('Use one line per Minimize, Maximize, Require:, Mode: whole or Profile: clause.');
    }
    check(measures.length && measures.length <= 5, 'Supply 1–5 measures, like “Minimize minutes: 30, 55, 20”.');
    check(requirements.length <= 8,'Use at most eight requirements.');
    return {names,measures,requirements,profile,wholeOnly};
  }

  function constraint(line, measures, source, supplied, names) {
    const match = line.match(/^(.+?)\s*(<=|>=|<|>|=)\s*(.+)$/);
    if (match) {
      const field = low(match[1].trim());
      check(/^[\p{L}][\p{L}\d _-]{0,79}$/u.test(field), 'Use a measure name before a numeric limit.');
      const index = measures.findIndex(d => d.name === field);
      check(index >= 0 || source.names(field).length || readings.research(names.map(s => [s,field])), 'A limit must name one of your measures or a recorded field.');
      const test = match[2], right = match[3];
      const id = JSON.stringify(['threshold',low(right),null]);
      const raw = supplied.get(id);
      const threshold = raw ? {value:number(raw),roots:[{kind:'assumption',text:right + ' = ' + raw}]}
        : /^my /i.test(right) ? source.lookup('your ' + right.slice(3),'is')
        : {value:number(right),roots:[]};
      return (name, cells) => {
        // A field can constrain feasibility without entering the utility.
        const actual = cells[index] ?? measurement(name, field, '?', source, supplied);
        const roots = [...actual.roots, ...threshold.roots];
        if (!threshold.value) return {status:threshold.status,roots,
          gap:threshold.status === 'unknown' ? {id,what:right} : null};
        if (!actual.value) return {status:actual.status, roots,
          gap:index < 0 && actual.status === 'unknown' ? {id:actual.id,what:name + ' · ' + field,slot:[name,field]} : null};
        const c = compare(actual.value,threshold.value);
        return {status:String({'<':c<0n,'>':c>0n,'=':!c,'<=':c<=0n,'>=':c>=0n}[test]),roots};
      };
    }
    check(!/[.!?;]|\bthen\b/i.test(line), 'Use a single property such as “Require: can enter”.');
    const rule = language.parse('If X ' + line + ' then X is eligible').entries[0];
    const goal = rule?.if?.[0];
    check(rule?.if?.length === 1 && goal.s === '?x' && !goal.o.startsWith('?'),
      'Use one property per requirement, such as “Require: has a pass”.');
    return (s, _, db) => {
      const atom = {...goal,s};
      return {...logic.inspect(db,atom),goal:atom};
    };
  }

  function measurement(name, field, original, source, supplied) {
    const id = JSON.stringify([name,field]);
    const raw = supplied.get(id) ?? original;
    if (raw === '?') return {...source.lookup(name,field),id};
    return {id, value:number(raw),roots:[{kind:'number',text:name + ' · ' + field + ' = ' + raw}]};
  }

  function prepare(text, chat, supplied) {
    const {names,measures,requirements,profile,wholeOnly} = parse(text);
    const source = readings.index(chat.db);
    const constraints = requirements.map(line => constraint(line,measures,source,supplied,names));
    const viable = [], issues = [], roots = [], excluded = [], gaps = [];
    for (const [i,name] of names.entries()) {
      const cells = measures.map(d => measurement(name,d.name,d.values?.[i] ?? '?',source,supplied));
      const tests = constraints.map(c => c(name,cells,chat.db));
      const failed = tests.findIndex(t => t.status === 'false');
      if (failed >= 0) excluded.push(name + ' fails “' + requirements[failed] + '”.');
      else {
        for (const [j,cell] of cells.entries()) {
          if (cell.value) continue;
          const what = name + ' · ' + measures[j].name;
          issues.push({what,status:cell.status});
          if (cell.status === 'unknown') gaps.push({id:cell.id,what,slot:[name,measures[j].name]});
        }
        tests.forEach((t,k) => {
          if (t.status !== 'true') issues.push({what:name + ' · ' + requirements[k],status:t.status,goal:t.goal});
          if (t.gap) gaps.unshift(t.gap);
        });
        viable.push({name,cells});
      }
      const data = cells.map((c,j) => entry(measures[j].name + ' = ' + (c.value?.label ?? c.status), c.roots));
      const checks = tests.map((t,k) => entry(requirements[k] + ' · ' + t.status,t.roots));
      roots.push(entry(name + (failed >= 0 ? ' · excluded' : ' · inputs'),[...data,...checks]));
    }
    return {measures,viable,profile,issues,gaps,roots,excluded,wholeOnly};
  }

  function preference(measures,q,profile) {
    const left = measures[q.i], right = measures[q.j];
    const op = {first:'≥',second:'≤',equal:'='}[q.answer];
    const text = gain(left,q.a) + ' ' + op + ' ' + gain(right,q.b);
    return {kind:'fact', atom:{s:'your ' + profile + ' profile',p:'values',o:text},
      trade:{profile,left:left.name,right:right.name,minLeft:left.min,minRight:right.min,
        a:q.a,b:q.b,answer:q.answer}, source:'Explicit trade-off saved for ' + profile};
  }
  function recalled(entries,profile,measures) {
    const prior = [];
    if (!profile) return prior;
    for (const e of entries) {
      const p = e.trade;
      if (p?.profile !== profile) continue;
      const i = measures.findIndex(d => d.name === p.left && d.min === p.minLeft);
      const j = measures.findIndex(d => d.name === p.right && d.min === p.minRight);
      if (i < 0 || j < 0) continue;
      const reverse = {first:'second',second:'first',equal:'equal'};
      const q = i < j ? {i,j,a:p.a,b:p.b,answer:p.answer}
        : {i:j,j:i,a:p.b,b:p.a,answer:reverse[p.answer]};
      prior.push({...q,evidence:e});
    }
    return prior;
  }
  function save(text,chat) {
    if (!/^keep tradeoffs[.!]?$/i.test(text)) return null;
    const p = chat.pending;
    check(p?.kind === 'choice' && p.save?.length,'Answer a trade-off in a named profile first.');
    return {entries:p.save};
  }

  function whole(state,base,lines,viable,measures,rows) {
    const {next,best,leaders,proofs} = engine.order(rows,state.pairs);
    const name = i => viable[i].name;
    const originals = state.linear?.map(name) ?? [];
    const show = i => name(i) + ' · ' + viable[i].cells.map((c,j)=>
      measures[j].name + ' ' + c.value.label).join(' · ');
    const {suggestions} = base;
    lines.push('Comparing complete options. I assume consistent rankings and that improving a measure never hurts. I set aside all linear weights and profiles.');
    if (originals.length) lines.push('Earlier linear choice · ' + originals.join(', ') + '.');
    const roots = [];
    const inputs = entry('Eligibility and measurements',base.roots);
    const conclusions = best.length ? best : leaders;
    for (const i of conclusions) {
      const edges = new Set(proofs[i].flatMap(path=>path ?? []));
      const steps = [...edges].filter(e=>e.i !== e.j).map(e=>{
        const judgment = e.kind === 'judgment';
        return {kind:judgment ? 'assumption' : 'calculation',
          text:name(e.i) + ' ≥ ' + name(e.j) + (judgment ? ' · your comparison' : ' · no worse on any measure'),
          parents:[inputs]};
      });
      roots.push(entry(name(i) + (best.length ? ' · at least as good as every option' :
        ' · still in contention'),steps.length ? steps : [inputs]));
    }
    let title;
    if (best.length) {
      title = best.map(name).join(', ') + (best.length === 1 ? ' is a top choice.' : ' tie at the top.');
      if (originals.length && !best.some(i=>state.linear.includes(i)))
        lines.push('This gives a different top choice. Review the linear assumption and your earlier comparisons. A tie may also explain the difference.');
      lines.push('The proof chains your comparisons with the measured differences. Other options may tie.');
    } else {
      title = 'Which complete option do you prefer?';
      lines.push('Still in contention · ' + leaders.map(name).join(', ') + '.');
      if (next) {
        lines.push('First · ' + show(next.i), 'Second · ' + show(next.j),
          'First or second allows a tie. Equal requires one.');
        suggestions.unshift('First','Second','Equal','Skip');
      } else lines.push('The remaining comparisons were skipped. No common winner established.');
    }
    if (state.pairs.length) suggestions.push('Undo choice');
    if (state.linear) suggestions.push('Back to tradeoffs');
    return {...base,status:best.length ? 'choice' : 'open',title,roots,
      body:lines.join('\n'),pending:{...state,next,save:null}};
  }

  function analyze(state,chat) {
    // Run the original comparison again under local evidence. A new
    // contradiction anywhere disqualifies this branch, even if its affected
    // option would have failed an independent requirement.
    const entries = [...chat.entries,...state.assumptions];
    if (state.assumptions.length) {
      const db = logic.saturate(entries,{maxFacts:5000,maxWork:500000});
      const clash = logic.newConflict(chat.db,db);
      if (clash) return {status:'conflict', title:'That answer creates a contradiction.',
        body:clash.map(n => language.say(n.atom)).join(' / ') + '. Undo the answer or review the premises.',
        pending:state, temporary:true, roots:clash, suggestions:['Undo answer']};
      chat = {entries,db};
    }
    const data = prepare(state.text,chat,state.supplied);
    const {viable,issues,gaps,roots,excluded,profile} = data;
    const base = {roots,suggestions:[],temporary:true};
    const lines = [...excluded];
    if (logic.walk(roots).some(r => r.reviewed)) lines.push('Includes historical observations saved from research.');
    if (state.assumptions.length) {
      lines.push('Assumed here · ' + state.assumptions.map(e => language.say(e.atom)).join('. ') + '.');
      base.pending = state;
      base.suggestions.push('Undo answer');
    }
    if (state.supplied.size) lines.push('Extra readings apply to this comparison only.');
    if (issues.length) {
      const request = readings.research(gaps.filter(g => g.slot).map(g => g.slot));
      if (request) base.research = request;
      lines.push(...issues.map(t => t.what + ' · ' + t.status));
      const missing = issues.find(t => t.goal && t.status === 'unknown');
      if (missing && state.assumptions.length < 12) {
        // Use the same question game as Investigate. If no grounded route is
        // available, ask for the requirement itself instead of inferring it.
        let question;
        try {
          const report = inquiry.analyze(entries,missing.goal);
          if (report.next) {
            question = report.next.atom;
            roots.unshift(...report.routes.slice(0,3).map(r => r.proof));
            lines.push('Checking a premise for ' + missing.what + '. The possible proofs rely on assumptions.');
          }
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
          lines.push('The search for a supporting rule reached its limit.');
        }
        question ??= {...missing.goal,neg:false};
        lines.push(language.askAbout(question) + ' Answer yes or no for this comparison only.');
        base.pending = {...state,question};
        base.suggestions.unshift('Yes','No');
      } else if (gaps.length) {
        lines.push('What is the value for ' + gaps[0].what + '? Reply with a number, or “Value: 3/2”.');
        base.pending = {...state,gap:gaps[0]};
      } else if (missing) lines.push('Reached 12 temporary answers. Check your premises in memory before trying again.');
      return {...base,status:issues.some(t => t.status === 'conflict') ? 'conflict' : 'unknown',
        title:'The evidence is incomplete.',body:lines.join('\n')};
    }
    if (viable.length <= 1) return {...base,status:viable.length ? 'choice' : 'unknown',
      title:viable.length ? 'Only ' + viable[0].name + ' meets the requirements.' : 'No option meets every requirement.',
      body:lines.join('\n')};
    const active = data.measures.flatMap((d,j) => viable.some(r =>
      compare(r.cells[j].value,viable[0].cells[j].value)) ? [j] : []);
    if (!active.length) return {...base,status:'choice',title:'Every eligible option ties.',
      body:[...lines,'All recorded measures are identical.'].join('\n')};
    const measures = active.map(j => data.measures[j]);
    const rows = viable.map(r => active.map(j => {
      const x = r.cells[j].value;
      return (data.measures[j].min ? sub(number(0),x) : x).label;
    }));
    if (data.wholeOnly && !state.pairs) state = {...state,pairs:[]};
    if (state.pairs) return whole(state,base,lines,viable,data.measures,rows);
    const prior = recalled(chat.entries,profile,measures);
    for (const q of prior) {
      const proof = logic.inspect(chat.db,q.evidence.atom);
      if (proof.status !== 'true') return {...base, status:'conflict', roots:proof.roots,
        title:'A saved trade-off is disputed.', body:'Review the conflicting evidence for “' + q.evidence.atom.o + '” in Memory.'};
    }
    const history = [...prior,...state.answers];
    const applied = history.filter(q => q.answer !== 'skip');
    const conditions = applied.map(q => q.evidence ?? {kind:'assumption',text:preference(measures,q,profile).atom.o});
    const report = engine.solve(rows,history);
    if (report.status === 'conflict') return {...base,roots:conditions,status:'conflict',title:'The trade-offs rule out every weighting.',
      body:'Review saved comparisons in Memory or undo the last answer.',
      pending:state, suggestions:state.answers.length ? ['Undo choice'] : []};
    const {risk,best,loss,next,vertices} = report;
    const names = best.map(i => viable[i].name).join(', ');
    const robust = report.status === 'robust';
    const title = robust ? names + (best.length > 1 ? ' tie across all allowed weights.' : ' is optimal across all allowed weights.')
      : 'Your priorities could change the choice.';
    if (prior.length) lines.push('Applied ' + prior.length + ' saved trade-off' + (prior.length === 1 ? '' : 's') +
      ' from “' + profile + '”.');
    const scoreTable = viable.map((r,i) => r.name + ' · ' + report.scores[i].join(', '));
    const heading = 'Normalized gains in order · ' + measures.map(d => d.name).join(', ');
    const matrix = entry(heading,[...roots, ...conditions]);
    const options = viable.map((r,i) => {
      const x = loss[i];
      const detail = x.weights ? 'Behind ' + viable[x.rival].name + ' by ' + x.value + ' at weights ' + x.weights.join(', ') :
        'No rival scores higher at any extreme weighting.';
      return entry(r.name + ' · worst loss ' + x.value,[matrix,
        entry(scoreTable[i]),entry(detail)]);
    });
    const certificate = {heading,scoreTable,vertices,loss,conditions:conditions.map(e => e.atom?.o ?? e.text)};
    const explanation = [heading, 'Each weight values a full improvement from worst to best. I checked every extreme weighting consistent with your comparisons.'];
    for (const [i,x] of loss.entries()) {
      const label = viable[i].name;
      explanation.push(x.weights
        ? label + ' can trail ' + viable[x.rival].name + ' by ' + x.value + ' at weights ' + x.weights.join(', ') + '.'
        : label + ' is never outscored. No mixture of the checked weights can reverse that.');
    }
    if (!robust) explanation.push('Every option can lose under some allowed weights. The smallest worst loss is ' + risk + '.');
    if (!robust) lines.push('Smallest worst-case loss · ' + names + ' (' + risk + ' on a 0–1 scale).');
    lines.push('This assumes a constant value per unit of each measure. Ties count as optimal. If gains lose value as you get more, try “Compare whole options”.');
    const pending = {...state,next,linear:robust ? best : []};
    if (next) {
      lines.push('', 'Which improvement matters more, all else equal?',
        'First · ' + gain(measures[next.i], next.a), 'Second · ' + gain(measures[next.j], next.b),
        'First or second allows a tie. Equal requires one.');
      base.suggestions.unshift('First','Second','Equal','Skip');
    } else if (!robust) lines.push('No further question in the current search. No common winner established.');
    base.suggestions.push('Compare whole options');
    if (state.answers.length) base.suggestions.push('Undo choice');
    if (profile) {
      pending.save = state.answers.filter(q => q.answer !== 'skip').map(q => preference(measures,q,profile));
      if (pending.save.length) {
        base.suggestions.push('Keep tradeoffs');
        lines.push('Use “Keep tradeoffs” to save these comparisons to “' + profile + '” in Memory.');
      }
    }
    return {...base,roots:options,pending,status:robust ? 'choice' : 'open',title,body:lines.join('\n'),certificate,explanation:explanation.join('\n')};
  }

  function respond(text,chat) {
    if (/^choose(?:\s*:| between )/i.test(text))
      return analyze({kind:'choice',text,supplied:new Map(),answers:[],assumptions:[]},chat);
    const p = chat.pending;
    if (p?.kind !== 'choice') return null;
    const response = low(text.replace(/[.!]$/,''));
    if (response === 'undo answer' && p.assumptions.length)
      return analyze({kind:'choice',text:p.text,supplied:p.supplied,answers:[],assumptions:p.assumptions.slice(0,-1)},chat);
    if (p.question && (response === 'yes' || response === 'no')) {
      const fact = {kind:'assumption',atom:{...p.question,neg:response === 'no'}};
      return analyze({...p,question:null,assumptions:[...p.assumptions,fact]},chat);
    }
    if (p.gap && /^(?:value:\s*)?-?[.\d/]+$/.test(response)) {
      const supplied = new Map(p.supplied);
      supplied.set(p.gap.id,number(response.replace(/^value:\s*/, '')).label);
      return analyze({...p,supplied,gap:null},chat);
    }
    if (response === 'compare whole options' && p.linear && !p.pairs)
      return analyze({...p,pairs:[],save:null,next:null},chat);
    if (p.pairs) {
      if (p.linear && response === 'back to tradeoffs') return analyze({...p,pairs:null,next:null},chat);
      if (response === 'undo choice' && p.pairs.length)
        return analyze({...p,pairs:p.pairs.slice(0,-1)},chat);
      if (!p.next || !['first','second','equal','skip'].includes(response)) return null;
      return analyze({...p,pairs:[...p.pairs,{...p.next,answer:response}]},chat);
    }
    if (response === 'undo choice' && p.answers.length)
      return analyze({...p,answers:p.answers.slice(0,-1),next:null,save:null},chat);
    if (!p.next || !['first','second','equal','skip'].includes(response)) return null;
    return analyze({...p,next:null,save:null,answers:[...p.answers,{...p.next,answer:response}]},chat);
  }
  return {respond,save,examples};
})();
if (typeof module !== 'undefined') module.exports = Advisor;
