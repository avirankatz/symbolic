// Ask the same downstream question in each hypothesis's deductive closure.
// A classifier's failure to fire is never a logical negation.
const Prediction = (() => {
  const language = typeof module !== 'undefined' ? require('./language') : Language;
  const logic = typeof module !== 'undefined' ? require('./logic') : Logic;

  function respond(text,chat) {
    const command = text.match(/^predict:\s*([\s\S]+)$/i);
    if (!command) return null;
    const pending = chat.pending;
    if (pending?.kind !== 'discovery') throw new SyntaxError('Use Discover to fit candidate rules before Predict.');
    const {models,local,probe} = pending;
    if (models.length > 64) throw new RangeError('Narrow the discovery to at most 64 candidates first.');
    const turn = language.parse(command[1],null,[...chat.entries,...local]);
    if (turn.query?.type !== 'check' || turn.query.goals.length !== 1)
      throw new SyntaxError('End with one question about a named subject.');
    const goal = turn.query.goals[0];
    const context = [...chat.entries,...local,...turn.entries.map(e =>
      e.atom ? {...e,kind:'assumption'} : {...e,source:'Temporary prediction rule'})];
    let remaining = 1500000;
    function trial(rules) {
      const db = logic.saturate([...context,...rules],{maxWork:remaining,maxFacts:5000});
      remaining -= db.stats.work + db.facts.size;
      if (remaining < 0) throw new RangeError('Too many prediction steps.');
      return {db, ...logic.inspect(db,goal)};
    }
    const baseline = trial([]);
    const counts = {true:0,false:0,unknown:0,conflict:0,inconsistent:0};
    const roots = [];
    const words = {true:'yes',false:'no',unknown:'unknown',conflict:'disputed',inconsistent:'new contradiction elsewhere'};
    for (const [index,model] of models.entries()) {
      const rules = model.rules.flatMap(rule => language.parse(rule).entries)
        .map(r => ({...r,source:'Unproven discovery candidate ' + (index+1),hypothetical:true}));
      const result = trial(rules);
      let status = result.status;
      const clash = logic.newConflict(baseline.db,result.db);
      if (status !== 'conflict' && clash) {
        status = 'inconsistent';
        result.roots = clash;
      }
      if (!counts[status]++) roots.push({
        kind:'assumption', text:'Candidate ' + (index+1) + ' · ' + words[status],
        parents:[...new Set([...rules,...result.roots])]
      });
    }
    const body = ['Without a candidate rule · ' + words[baseline.status] + '.',
      ...Object.entries(counts).filter(([,n]) => n).map(([status,n]) => n + ' of ' + models.length + ' · ' + words[status]),
      'Counts show conditional results. They do not estimate probabilities. A rule that does not fire leaves the question open.'];
    if (probe) {
      const target = language.parse('If X is ready then ' + pending.target).entries[0].then;
      body.push('The earlier test is still pending. ' + language.askAbout({...target,s:probe.name}));
    }
    return {status:'hypothesis',title:'Across the candidate rules · ' + language.say(goal) + '?',
      body:body.join('\n'), temporary:true, counts, roots, pending, suggestions:probe ? ['Test: yes','Test: no'] : []};
  }
  return {respond};
})();
if (typeof module !== 'undefined') module.exports = Prediction;
