const Language = (() => {
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const article = s => /^[aeiou]/i.test(s) ? 'an' : 'a';
  const pronoun = /^(he|she|it|they|them|him|her|that)$/i;
  const auxiliary = /^(is|are|has|have|can|does|do) /i;
  const question = /^(who|what|which|where|how|why|tell me|list|describe|could|would)\b/i;
  const pluralForms = new Map(Object.entries({ people: 'person', children: 'child', mice: 'mouse', geese: 'goose', wolves: 'wolf', leaves: 'leaf', men: 'man', women: 'woman', fish: 'fish', sheep: 'sheep', species: 'species' }));
  function singular(phrase) {
    return phrase.toLowerCase().replace(/\S+$/, s => {
      if (pluralForms.has(s)) return pluralForms.get(s);
      if (/[^aeiou]ies$/.test(s)) return s.slice(0, -3) + 'y';
      if (/(ches|shes|xes|sses|zzes)$/.test(s)) return s.slice(0, -2);
      return /[^siu]s$/.test(s) ? s.slice(0, -1) : s;
    });
  }
  const isPlural = phrase => singular(phrase) !== phrase.toLowerCase() || pluralForms.has(phrase.toLowerCase().split(' ').at(-1));
  function third(verb) {
    if (verb === 'have') return 'has';
    if (/[^aeiou]y$/.test(verb)) return verb.slice(0, -1) + 'ies';
    return verb + (/(s|x|z|ch|sh|o)$/.test(verb) ? 'es' : 's');
  }
  const verbBases = new Map(['have', 'do', 'go', 'lie', 'die', 'tie', 'leave'].map(v => [third(v), v]));
  function base(verb) {
    return verb.replace(/^\w+/, v => verbBases.get(v) ?? singular(v));
  }
  function fail(message) {
    throw new SyntaxError(message ?? 'Try a short sentence like “Nia is a pilot” or “Can Nia fly?”');
  }
  function term(text) {
    if (!/^[\p{L}\d][\p{L}\d ’'-]{0,70}$/u.test(text) || /\b(and|or|if|then|unless|but|because|probably|maybe|always|sometimes|never|either|except|only|not|which|who|that)\b/i.test(text)) fail();
    return text;
  }
  function variable(text) {
    if (/^[xyz]$/i.test(text)) return '?' + text.toLowerCase();
    if (/^(someone|something|anyone|anything)$/i.test(text) || pronoun.test(text)) return '?x';
  }
  function subject(raw, focus, rule = false) {
    if (!raw) fail();
    if (rule && variable(raw)) return variable(raw);
    if (pronoun.test(raw)) {
      if (!focus || /^(?:you|your name|your favorite .+)$/.test(focus)) fail('Use a name first so I know who the pronoun refers to.');
      return focus;
    }
    if (/^(i|me)$/i.test(raw)) return 'you';
    if (/^my /i.test(raw)) return term(raw.toLowerCase().replace(/^my /, 'your ').replace('favourite', 'favorite').replace('colour', 'color'));
    if (/^(an|no|all|every|some|most|any|none|many|few|not|you|we|this|there|these|those|the|if|someone|something)$/i.test(raw) || question.test(raw)) fail();
    if (/^the /i.test(raw)) return term(raw.toLowerCase());
    if (raw.includes(' ') && !raw.split(' ').every(w => /^\p{Lu}/u.test(w))) fail('Use one name, a capitalized full name, or “the” before an object.');
    return cap(term(raw));
  }

  const relation = /^(in|inside|before|after|(?:[\w-]+ )?\w+ (?:than|of|to)|on|under|above|below|near|at) (.+)$/i;
  function atom(s, phrase, rule = false) {
    let text = phrase.replace(/^are /i, 'is ').replace(/^have /i, 'has ').replace(/^do /i, 'does ');
    const neg = /^(is|can|does|has) not /i.test(text);
    text = text.replace(/^(is|can|does|has) not /i, '$1 ');
    let [, p, o = ''] = text.match(/^([a-z-]+)(?: (.+))?$/i) ?? [];
    if (!p || (!o && auxiliary.test(p + ' '))) fail();
    p = p.toLowerCase();
    if (p === 'does') {
      const verb = o.split(' ')[0].toLowerCase();
      return { ...atom(s, third(verb) + o.slice(verb.length), rule), neg };
    }
    if (p === 'is') {
      const rel = o.match(relation);
      if (rel) {
        const name = rel[1].toLowerCase().replace(/^(a|an|the) /, '');
        p = 'is ' + (name === 'inside' ? 'in' : name);
        o = rel[2];
      } else if (/^an? /i.test(o)) {
        p = 'is a';
        o = o.replace(/^an? /i, '').toLowerCase();
      } else if (/^(a|an|in|the|inside|not)$/i.test(o)) fail();
      else if (/^are /i.test(phrase) && isPlural(o)) {
        p = 'is a';
        o = singular(o);
      }
    } else if (p !== 'can' && !/^[a-z-]+s$/.test(p)) fail();
    if (/^(?:lives|works|studies)$/.test(p) && /^(?:in|at) /i.test(o)) {
      const space = o.indexOf(' ');
      p += ' ' + o.slice(0, space).toLowerCase();
      o = o.slice(space + 1);
    }
    if (rule && variable(o)) o = variable(o);
    else if (o) {
      // A numeric complement can be used by comparisons. Keep its spelling
      // for ordinary signed logic, which treats numbers as literal terms.
      if (!/^-?(?:\d+(?:[.]\d+|\/\d+)?|[.]\d+)$/.test(o)) term(o);
      if (/^(the |an? )/i.test(o) || p === 'can') o = o.toLowerCase();
    }
    return { s, p, o, neg };
  }

  function splitSubject(text, inverse = false) {
    const pattern = inverse ? /^((?:the|my) \S+|\S+(?: and \S+)*) (.+)$/i : /^(.+?) ((?:is|are|can|does|has|have|do) .+)$/i;
    const m = text.match(pattern) ?? text.match(/^(the \S+|\S+) (.+)$/i);
    if (!m) fail();
    return m.slice(1);
  }

  const preference = /^(?:likes|loves|enjoys|prefers|dislikes|hates)$/;
  const conjunction = /,? (?:and|but) /i;
  const relative = /,? (?:which|that|who) /i;
  const member = (s, name) => atom(s, `is a ${name}`);
  function conjuncts(text) {
    if (/, .+ and /i.test(text)) text = text.replace(/, (?!which |who |and )/gi, ' and ');
    return text.split(conjunction);
  }

  // Prefer an explicit verb boundary. With a bare verb, agreement marks the
  // noun in “river wugs eat ...” and the verb in “river wug eats ...”.
  function classParts(text, plural) {
    const words = text.split(conjunction, 1)[0].split(' ');
    let end = words.findIndex((w, i) => i > 0 && /^(is|are|can|do|does|have|has|which|that|who)$/i.test(w));
    if (end < 0) {
      end = plural ? words.findIndex(isPlural) + 1 : words.findIndex((w, i) => i > 0 && /s$/i.test(w));
      if (end <= 0) end = words.length;
    }
    const name = words.slice(0, end).join(' ');
    return [plural ? singular(name) : name.toLowerCase(), text.slice(name.length + 1)];
  }

  // A missing verb can be inherited in “red and round”, “can sing and dance”
  // or an object list. A new finite verb starts its own predicate instead.
  function sharedVerb(prev, phrase, bare, plural) {
    if (/\b(?:is|are|can|does|do|has|have) /i.test(phrase)) fail('Use a separate sentence for a new subject.');
    const copula = /^is\b/.test(prev.p);
    const objectList = preference.test(prev.p) || prev.p === 'has';
    if (prev.neg && !/^not /i.test(phrase)) fail('Repeat the verb to make the scope of “not” clear.');
    if (!copula && !objectList && prev.p !== 'can') return;
    if (!bare) {
      if (/^[a-z-]+s(?: |$)/.test(phrase) && (!objectList || phrase.includes(' '))) return;
    } else if (prev.p !== 'can' && !/^(?:an?|the|not) /i.test(phrase)) {
      if (/^(?:like|love|enjoy|prefer|dislike|hate|live|work|study) /i.test(phrase)) return;
      if (/^\w+ (?:\p{Lu}|an? |the |\w+ly )/u.test(phrase)) return;
      if (plural && copula && phrase.includes(' ') && isPlural(phrase) && !relation.test(phrase)) {
        fail('Repeat “are” before another class, or “they” before another action.');
      }
    }
    if (copula) return plural ? 'are' : 'is';
    return prev.p;
  }

  function predicates(s, parts, plural = false, rule = false) {
    const result = [];
    const bare = plural || s === 'you';
    let relativeSubject = false, doSupport = false;
    function add(phrase, inflect = bare) {
      const verb = term(phrase.split(' ')[0]);
      if (auxiliary.test(verb + ' ')) doSupport = /^(do|does)$/i.test(verb);
      if (inflect && !auxiliary.test(verb + ' ')) phrase = third(verb.toLowerCase()) + phrase.slice(verb.length);
      result.push(atom(s, phrase, rule));
    }
    for (const part of parts) {
      let [phrase, ...tails] = part.split(relative);
      const prev = result.at(-1);
      const repeated = (relativeSubject && /^(?:which|that|who) /i.test(phrase)) ||
        (prev && s === '?x' && /^(?:it|they|he|she) /i.test(phrase));
      if (repeated) phrase = phrase.slice(phrase.indexOf(' ') + 1);
      const inflect = bare || doSupport;
      const verb = prev && !repeated && !auxiliary.test(phrase) && sharedVerb(prev, phrase, inflect, plural);
      if (verb) add(`${verb} ${phrase}`, false);
      else add(phrase, inflect);
      for (const tail of tails) {
        const head = result.at(-1);
        if (head.p !== 'is a' || head.neg) fail('Use a relative clause after a positive class name, like “a bird that can swim”.');
        relativeSubject = true;
        add(tail);
      }
    }
    return result;
  }

  function startsClause(part) {
    if (auxiliary.test(part)) return false;
    return /^(?:(?:the|my) )?\S+ (?:is|am|are|has|have|does|do|can) /i.test(part) ||
      /^(?:\p{Lu}[\p{L}\d'-]*|[xyz]|he|she|it|they|someone) \w+s\b/u.test(part) || /^I(?:'m| )/i.test(part);
  }

  function clauses(text, focus, rule = false, prior = null) {
    const result = [];
    const parts = conjuncts(text);
    while (parts.length) {
      const subjects = [];
      let part = parts.shift();
      while (parts.length && /^\p{Lu}[\p{L}\d'-]*$/u.test(part)) {
        subjects.push(subject(part, focus, rule));
        part = parts.shift();
      }
      part = part.replace(/^I(?: am|'m) /i, 'I is ');
      const implicit = rule && !/^A (?:is|has|does|can) /i.test(part) && part.match(/^(?:an?|any) (.+)$/i);
      let phrase;
      if (implicit) {
        const [name, action] = classParts(implicit[1], false);
        result.push(member('?x', name));
        subjects.push('?x');
        phrase = action;
      } else if (prior && !startsClause(part) && !subjects.length) {
        subjects.push(prior.s);
        phrase = part;
      } else {
        const [name, action] = splitSubject(part);
        subjects.push(subject(name, result.at(-1)?.s ?? focus, rule));
        phrase = action;
      }
      const phrases = [phrase];
      while (parts.length && !startsClause(parts[0])) phrases.push(parts.shift());
      for (const s of subjects) result.push(...predicates(s, phrases, subjects.length > 1, rule));
    }
    return result;
  }

  function parseRule(text) {
    const conditional = text.match(/^if (.+?)(?:,\s*(?:then )?| then )(.+)$/i);
    if (conditional) {
      const conditions = clauses(conditional[1], null, true);
      const heads = clauses(conditional[2], null, true, conditions[0]);
      return compile(text, conditions, heads);
    }
    if (/^A (?:is|has|does|can|and) /i.test(text)) return null;
    const quantified = text.match(/^(all|no|every|each|a|an) (.+)$/i);
    if (!quantified) {
      const bare = text.match(/^(.+?) (?:are|have|do) /i);
      if (!bare || !isPlural(bare[1]) || conjunction.test(bare[1])) return null;
    }
    const [, quantifier, rest] = quantified ?? [null, 'all', text];
    const plural = /^(all|no)$/i.test(quantifier);
    let [name, phrase] = classParts(rest, plural);
    const names = [name];
    while (plural && /^and /i.test(phrase)) {
      [name, phrase] = classParts(phrase.slice(4), plural);
      names.push(name);
    }

    // A relative before the main verb restricts the rule's domain, not its conclusions.
    const restrictions = [];
    if (/^(?:which|that|who) /i.test(phrase)) {
      const words = phrase.split(' ').slice(1);
      const main = words.findIndex((w, i) => i && !/^(and|but)$/i.test(words[i - 1]) && auxiliary.test(w + ' '));
      if (main < 0 || names.length > 1) fail('Use “if … then …” to clarify the conditions.');
      restrictions.push(...predicates('?x', conjuncts(words.slice(0, main).join(' ')), plural));
      phrase = words.slice(main).join(' ');
    }
    const heads = predicates('?x', conjuncts(phrase), plural);
    if (/^no$/i.test(quantifier)) {
      if (heads.length !== 1 || heads[0].neg) fail('Use one predicate and one negation per “no” rule.');
      heads[0].neg = true;
    }
    return names.flatMap(name => compile(text, [member('?x', name), ...restrictions], heads, names.length > 1));
  }

  function compile(text, conditions, heads, split = false) {
    if (conditions.length > 5) fail('Use at most five conditions per rule.');
    const terms = conditions.flatMap(a => [a.s, a.o]);
    return heads.map(then => {
      if ([then.s, then.o].some(v => v.startsWith('?') && !terms.includes(v))) fail('Use only variables introduced on the “if” side of the rule.');
      const rule = { kind: 'rule', if: conditions, then, text: cap(text) };
      if (split || heads.length > 1) {
        rule.source = rule.text;
        const name = conditions[0].o;
        const prefix = /^if /i.test(text) || conditions.length > 1
          ? `If ${conditions.map(say).join(' and ')} then ${then.s}`
          : `${article(name)} ${name}`;
        rule.text = cap(`${prefix} ${predicate(then)}`.replace(/\?([xyz])\b/g, (_, v) => v.toUpperCase()));
      }
      return rule;
    });
  }

  function check(text, focus) {
    const match = text.replace(/^am I /i, 'is I ').replace(/^do I /i, 'does I ')
      .replace(/^are they /i, 'is they ').replace(/^do they /i, 'does they ')
      .match(/^(is|are|does|do|can|has|would|could) (.+)$/i);
    if (!match) fail();
    let verb = match[1].toLowerCase();
    const [name, rest] = splitSubject(match[2], true);
    if (verb === 'would') verb = /^be /i.test(rest) ? 'is' : 'does';
    if (verb === 'could') verb = 'can';
    const phrase = rest.replace(/^be /i, '').replace(/\band (is|are|does|do|can|has) (it|they|he|she|I|\p{Lu}[\p{L}\d'-]*) /gu, 'and $2 $1 ');
    return clauses(`${name} ${verb} ${phrase}`, focus);
  }

  // In inverted questions there may be no verb between two noun phrases.
  // Match the longest class already introduced, e.g. “sea lions” before “lions”.
  function generalQuestion(text, classes) {
    const match = text.match(/^(are|do|can|does|is) (?:(all|every|each|an?) )?(.+)$/i);
    if (!match) return;
    const [, verb, quantifier, rest] = match;
    const plural = !quantifier || /^all$/i.test(quantifier);
    if (quantifier === 'A' || (!quantifier && /^(is|does)$/i.test(verb))) return;
    const words = rest.split(' ');
    let name;
    for (let i = 1; i < words.length; i++) {
      const prefix = words.slice(0, i).join(' ');
      if (prefix.length > 71) break;
      if (plural && !isPlural(prefix)) continue;
      if (classes.has(plural ? singular(prefix) : prefix.toLowerCase())) name = prefix;
    }
    if (!name) {
      if (!quantifier) return;
      const end = words.findIndex(isPlural);
      name = plural ? words.slice(0, end > 0 ? end + 1 : 1).join(' ') : rest.match(/^(.+?) (?:not |an? )/i)?.[1] ?? words[0];
    }
    const phrase = `${verb.toLowerCase()} ${rest.slice(name.length + 1)}`
      .replace(/\band (is|are|can|does|do|has) (?:it|they|he|she) /gi, 'and $1 ');
    const goals = predicates('?x', conjuncts(phrase), plural);
    return { type: 'universal', member: member('?x', plural ? singular(name) : name), goals,
      text: cap(`${quantifier ?? 'all'} ${name} ${phrase}`) };
  }

  function ask(text, focus, classes, subjects) {
    const together = subjects.length > 1 && text.match(/^(are|do|can) they (.+)$/i);
    if (together) {
      const parts = conjuncts(`${together[1]} ${together[2]}`);
      return { type: 'check', goals: subjects.flatMap(s => predicates(s, parts, true)) };
    }
    if (/^(why(?: is that| not)?|how come|how (?:do|did) you know(?: that)?|explain(?: that| why)?|what makes you say that)$/i.test(text)) return { type: 'why' };
    if (/^(what do you know|list (?:all )?facts|show (?:your )?memory)$/i.test(text)) return { type: 'summary' };
    if (/^(?:who|what) am i$/i.test(text)) return { type: 'describe', topic: 'you' };
    const general = generalQuestion(text, classes);
    if (general) return general;
    const definition = text.match(/^what (is an?|are) (.+)$/i);
    if (definition && !relation.test(definition[2]) && !relative.test(definition[2])) {
      const name = term(definition[2].toLowerCase());
      return { type: 'define', name: /^are$/i.test(definition[1]) ? singular(name) : name };
    }
    const about = text.match(/^(?:what (?:else )?do (?:you|we) (?:know|remember) about|tell me (?:more )?about|describe) (.+)$/i);
    if (about) {
      const name = about[1].replace(/^an? /i, '');
      const topic = classes.has(singular(name)) ? name : subject(about[1], focus);
      return { type: 'describe', topic };
    }
    const identity = text.match(/^(?:what|who) is (.+)$/i);
    if (identity && !/^(?:an? |not )/i.test(identity[1]) && !relation.test(identity[1]) && !identity[1].includes("'s ") && (/^\p{Lu}/u.test(identity[1]) || !/^who /i.test(text))) {
      return { type: 'describe', topic: subject(identity[1], focus) };
    }
    const place = text.match(/^where do(?:es)? (.+?) (live|work|study)$/i);
    const origin = text.match(/^where (?:is|am|are) (.+) from$/i);
    const age = text.match(/^how old (?:is|am|are) (.+)$/i);
    if (place || origin || age) {
      const topic = subject((place || origin || age)[1], focus);
      const verb = place && third(place[2].toLowerCase());
      const p = place ? `${verb} in` : 'is';
      return { type: 'find', topic, patterns: [{ s: topic, p, o: '?item' }],
        alternative: place && `${verb} at`, attribute: origin ? 'origin' : age ? 'age' : null };
    }
    const object = text.match(/^(?:who|what) (?:do(?:es)? (.+?) (\w+)|can (.+?) do)$|^where (?:is|am) (.+)$/i);
    if (object) {
      const topic = subject(object[1] ?? object[3] ?? object[4], focus);
      const p = object[2] ? third(object[2].toLowerCase()) : object[3] ? 'can' : 'is in';
      return { type: 'find', patterns: [{ s: topic, p, o: '?item' }], topic };
    }
    const possessive = text.match(/^who is (.+?)'s (\w+)$/i);
    if (possessive) return { type: 'find', patterns: [atom('?item', `is ${possessive[2]} of ${possessive[1]}`)] };
    const group = text.match(/^(how many|which|list|what) (?:all )?(.+)$/i);
    if (group && !auxiliary.test(group[2])) {
      const [name, filter] = classParts(group[2].replace(/ (?:are there|do you know)$/i, ''), true);
      if (!/^what$/i.test(group[1]) || classes.has(name)) {
        const patterns = [member('?item', name)];
        if (filter) patterns.push(...predicates('?item', conjuncts(filter.replace(/^(?:which|that|who) /i, '')), true));
        return { type: 'find', patterns, count: /^how many$/i.test(group[1]) };
      }
    }
    const who = text.match(/^(?:who|what) (.+)$/i);
    if (who) return { type: 'find', patterns: predicates('?item', conjuncts(who[1])) };
    const assertion = text.match(/^is it true that (.+)$/i);
    const goals = assertion ? clauses(assertion[1], focus) : check(text.replace(/^why /i, ''), focus);
    return { type: 'check', goals };
  }

  function parse(input, previous, memory = [], group = []) {
    const text = input.replace(/[’‘]/g, "'")
      .replace(/\b(what|who|where|how|he|she|it|that)'s /gi, '$1 is ')
      .replace(/\bthey're /gi, 'they are ').replace(/\bI've got /gi, 'I have ')
      .replace(/\b(?:cannot|can't)\b/gi, 'can not').replace(/\b(is|are|does|do)n't\b/gi, '$1 not');
    const parts = text.match(/(?:[^.!?;\n]|\.(?=\d))+[.!?;]?/g)?.filter(s => s.trim()) ?? [];
    if (!parts.length || parts.length > 32) fail('Write between one and 32 short sentences at a time.');
    let focus = previous, query, temporary = false;
    const entries = [];
    const classes = new Set();
    function trackSubjects(atoms) {
      group = [...new Set(atoms.map(a => a.s))];
      focus = group.length === 1 ? group[0] : null;
    }
    function remember(entry) {
      for (const a of entry.atom ? [entry.atom] : [...entry.if, entry.then]) {
        if (a.p === 'is a') classes.add(a.o);
      }
    }
    memory.forEach(remember);
    for (let part of parts) {
      if (query) fail('Put one question at the end, after any facts or rules.');
      const marked = part.endsWith('?');
      part = part.replace(/[.!?;]$/, '').trim().replace(/\s+/g, ' ');
      // “James can ...” is about a name unless its singular is a known class.
      const plural = part.match(/^(.+?) can /i);
      if (plural && isPlural(plural[1]) && classes.has(singular(plural[1]))) part = `All ${part}`;
      const trial = marked && part.match(/^if (.+?), (?:then )?((?:would|could|can|does|is|who|where|what) .+)$/i);
      const assume = trial || part.match(/^(?:what if|suppose|assume|imagine) (.+)$/i);
      if (assume) {
        temporary = true;
        part = assume[1].replace(/ (?:was|were) /i, ' is ');
      } else if (marked || question.test(part) || auxiliary.test(part) || /^(?:explain|am I)\b/i.test(part)) {
        query = ask(part.replace(/^(?:and |so,? )/i, ''), focus, classes, group);
        if (query.type === 'check') trackSubjects(query.goals);
        else {
          group = [];
          focus = query.topic ?? focus;
        }
        continue;
      }
      const parsed = parseRule(part) ?? clauses(part, focus).map(atom => ({ kind: 'fact', atom }));
      entries.push(...parsed);
      parsed.forEach(remember);
      if (parsed[0].atom) trackSubjects(parsed.map(e => e.atom));
      if (trial) query = ask(trial[2], focus, classes, group);
    }
    if (temporary) for (const entry of entries) if (entry.atom) entry.kind = 'assumption';
    return { entries, focus, query, temporary, group: group.length > 1 ? group : [] };
  }

  function predicate(a, who = a.s) {
    let { p, o, neg } = a;
    if (p === 'is a') p = `is ${article(o)}`;
    if (/^is (?:parent|child|sibling|friend|ancestor|grandparent|descendant|mother|father|member|owner) of$/.test(p)) p = `is ${article(p.slice(3))} ${p.slice(3)}`;
    if (neg) {
      if (/^is\b/.test(p)) p = p.replace('is', 'is not');
      else if (p === 'can') p = 'cannot';
      else p = 'does not ' + base(p);
    }
    if (who === 'you' || who === 'I') {
      if (/^is\b/.test(p)) p = p.replace('is', who === 'I' ? 'am' : 'are');
      else if (neg) p = p.replace(/^does /, 'do ');
      else p = base(p);
    }
    return o ? `${p} ${o}` : p;
  }
  function say(a) { return `${cap(a.s)} ${predicate(a)}`; }
  function askAbout(a) {
    const { s, p, o } = a;
    if (p === 'can') return `Can ${s} ${o}?`;
    if (/^is\b/.test(p)) return `${s === 'you' ? 'Are' : 'Is'} ${s} ${predicate(a).replace(/^(is|are) /, '')}?`;
    return `${s === 'you' ? 'Do' : 'Does'} ${s} ${base(p)}${o ? ' ' + o : ''}?`;
  }
  function formula(a) { return `${a.neg ? '¬' : ''}${a.p.replaceAll(' ', '_')}(${a.s}${a.o ? ', ' + a.o : ''})`; }
  function notation(node) {
    if (node.atom) return formula(node.atom);
    if (node.if) return node.if.map(formula).join(' ∧ ') + ' → ' + formula(node.then);
    return node.text;
  }
  return { parse, say, predicate, notation, cap, subject, askAbout, preference, base, term, singular };
})();

if (typeof module !== 'undefined') module.exports = Language;
