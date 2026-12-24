// Conversation state describes what a short reply could mean. It is never
// evidence: only explicit answers become facts, via the normal inference path.
const Dialogue = (() => {
  const { parse, subject, preference, predicate, base, cap, term } = typeof module !== 'undefined' ? require('./language') : Language;
  const choices = new Intl.ListFormat('en', { type: 'disjunction' });
  const personal = 'What do you know about me?';
  const namePrompt = { kind: 'name' };
  const interestPrompt = { kind: 'interest' };
  const stripped = text => text.replace(/[?!.]+$/, '').trim();
  const reasonTopic = a => `your reason for ${a.p === 'prefers' ? 'preferring' : a.p.replace(/e?s$/, 'ing')} ${a.o}`;
  const interest = a => a?.s === 'you' && !a.neg && preference.test(a.p);
  const hasReason = (entries, a) => entries.some(e => e.atom?.s.toLowerCase() === reasonTopic(a).toLowerCase());

  function nickname(entries) {
    const names = entries.filter(e => e.atom?.s === 'your name' && e.atom.p === 'is');
    if (names.length === 1 && !names[0].atom.neg) return names[0].atom.o;
  }

  function chat(title, body, pending, suggestions = []) {
    return { reply: { status: 'chat', title, body, roots: [], suggestions, pending } };
  }
  function nextTopic(entries, title, candidates = entries) {
    const topic = candidates.find(e => interest(e.atom) && !hasReason(entries, e.atom))?.atom;
    if (topic) return chat(title, `What do you ${base(topic.p)} about ${topic.o}?`, { kind: 'reason', topic }, [personal]);
    return chat(title, 'What’s something you enjoy doing?', interestPrompt, [personal]);
  }

  function promptFor(added, entries, summary) {
    const name = nickname(entries);
    const introduced = name && added.some(e => e.atom?.s === 'your name');
    const replying = added.some(e => e.atom?.s.startsWith('your reason for '));
    const topics = replying ? entries : added;
    if (!introduced && !topics.some(e => interest(e.atom) && !hasReason(entries, e.atom))) return;
    const title = introduced ? `Nice to meet you, ${name}!` : replying ? 'Thanks for explaining.' : summary;
    return nextTopic(entries, title, topics).reply;
  }

  function askValue(query) {
    if (query.topic === 'your name') return { title: 'I don’t know your name yet.', body: 'What should I call you?', pending: namePrompt };
    if (query.topic?.startsWith('your favorite ')) return {
      title: `I don’t know ${query.topic} yet.`, body: 'What is it?',
      pending: { kind: 'property', field: query.topic.replace(/^your /, 'my ') }
    };
    const pattern = query.patterns?.[0];
    if (pattern?.o !== '?item') return;
    const place = ['lives in', 'is in'].includes(pattern.p);
    if (!place && !preference.test(pattern.p)) return;
    const placeholder = place ? 'where' : 'what';
    const phrase = predicate({ ...pattern, o: '' }).replace(/ in$/, '');
    return { title: `I don’t know ${placeholder} ${pattern.s} ${phrase} yet.`,
      body: place ? 'If you know, reply with the place or a full sentence.' : 'You can tell me with a word or a short list.',
      pending: { kind: 'value', pattern } };
  }

  function social(line, entries) {
    const name = nickname(entries);
    const address = name ? `, ${name}` : '';
    if (/^(?:hi|hey|hello|good (?:morning|afternoon|evening))(?: there| symbolic)?$/i.test(line)) {
      if (name) return nextTopic(entries, `Hi${address}!`);
      return chat('Hi! I’m Symbolic.', 'What should I call you? A nickname is fine, or we can skip that.', namePrompt, ['Skip', 'What can you do?']);
    }
    if (/^(?:how (?:are you(?: doing)?|is it going|are things)|how's (?:it going|your day)|what's up)$/i.test(line)) {
      return chat('I’m here and ready to chat.', `How are you doing${address}?`, { kind: 'mood' });
    }
    if (/^(?:thanks(?: a lot| so much)?|thank you(?: very much)?|cheers)$/i.test(line)) {
      return chat(`You’re welcome${address}!`, 'We can keep going or switch topics.', null, ['Ask me something']);
    }
    if (/^(?:bye|goodbye|see you(?: later)?|good night)$/i.test(line)) {
      return chat(`Goodbye${address}!`, 'We can pick up here next time.');
    }
    if (/^(?:ask me (?:something|a question)|let's (?:talk|chat)|can we (?:talk|chat)|skip|change the subject)$/i.test(line)) {
      return nextTopic(entries, 'Sure!');
    }
    const favorite = line.match(/^what(?:'s| is) your favou?rite ([\p{L} -]{1,35})$/iu);
    if (favorite) {
      const category = favorite[1].toLowerCase();
      return chat('I don’t have personal favorites.', `What’s your favorite ${category}?`, { kind: 'property', field: `my favorite ${category}` });
    }
    if (/^(?:what about you|how about you|and you|you|what do you (?:like|enjoy|love)(?: to do)?)$/i.test(line)) {
      return nextTopic(entries, 'I don’t have personal experiences or preferences.');
    }
    if (/^(?:help|what can you do|who are you|what(?:'s| is) your name|tell me about yourself|how do you work|how does this work)$/i.test(line)) {
      return { reply: { status: 'guide', title: 'I’m Symbolic, a rule-based assistant.', body: 'Try Choose for trade-offs, Plan for a sequence of actions, Investigate for missing evidence, or Discover for possible rules. Examples has editable prompts. I use chat memory and the evidence you provide.', roots: [], suggestions: ['Ask me something', 'What do you know?'] } };
    }
  }

  // Reuse a parsed question, never a previous answer. Change just the slot
  // occupied by the topic, preserving polarity, relation and any filters.
  function followUp(topic, { question, focus, db }) {
    const previous = question?.type === 'check' && question.goals.length === 1 ? question.goals[0] : question?.patterns?.[0];
    if (previous && preference.test(previous.p) && previous.o !== '?item' && !/^(?:me|him|her|them|it)$/i.test(topic)) {
      const known = [...db.facts.values()].map(n => n.atom);
      const matches = value => value.toLowerCase() === topic.toLowerCase();
      const object = known.some(a => a.p === previous.p && matches(a.o));
      const person = known.some(a => matches(a.s));
      if (previous.s === '?item' || (!person && (object || /^\p{Ll}/u.test(topic)))) {
        const goal = { ...previous, o: term(topic) };
        const query = goal.s === '?item' ? { type: 'find', patterns: [goal, ...question.patterns.slice(1)] } : { type: 'check', goals: [goal] };
        return { query, entries: [], focus };
      }
    }
    const name = subject(topic, focus);
    let query = { type: 'describe', topic: name };
    if (question?.type === 'check' && question.goals.every(a => a.s === question.goals[0].s)) {
      query = { ...question, goals: question.goals.map(a => ({ ...a, s: name })) };
    }
    if (question?.type === 'find' && question.topic) {
      query = { ...question, topic: name, patterns: question.patterns.map(p => ({ ...p, s: name })) };
    }
    return { query, entries: [], focus: name };
  }

  function reason(a, raw) {
    const quote = stripped(raw).replace(/^because /i, '');
    if (!/^[\p{L}\d][\p{L}\d ,’'\-]{0,120}$/u.test(quote)) throw new SyntaxError('Give one short reason beginning with “because”.');
    return { kind: 'fact', atom: { s: reasonTopic(a), p: 'is', o: `“${quote}”` } };
  }

  function confirmation(line, pending) {
    const normalized = line.replace(/\b(?:can't|cannot)$/i, 'can not').replace(/n't$/i, ' not');
    const answer = normalized.match(/^(yes|yeah|yep|no|nope)(?:,? (i|he|she|it|they) (do|does|can|am|is|are)( not)?)?$/i);
    if (!answer) return;
    if (pending?.kind !== 'confirm') return chat('What are you referring to?', 'Could you say it as a full sentence? I haven’t changed anything.');
    const [, word, who, verb, negative] = answer;
    const neg = /^no/i.test(word);
    if (who) {
      const { s, p } = pending.atom;
      const samePerson = (s === 'you') === /^i$/i.test(who);
      const expected = p === 'can' ? /^can$/i : /^is\b/.test(p) ? /^(am|is|are)$/i : /^(does|do)$/i;
      if (!samePerson || !expected.test(verb) || neg !== !!negative) throw new SyntaxError('I’m not sure which answer you mean. Try a full sentence.');
    }
    const atom = { ...pending.atom, neg };
    return { entries: [{ kind: 'fact', atom }], query: pending.query, focus: pending.query.goals[0].s, resumed: true };
  }

  function smallTalk(line, { entries, pending }) {

    if (/^(?:i (?:don't|do not) know|not sure|i'm not sure|no thanks|i'd rather not|never mind|nevermind)$/i.test(line)) {
      return chat('No problem.', 'I’ll leave that open. We can talk about something else.', null, ['Ask me something']);
    }
    if (/^(?:ok(?:ay)?|got it|cool|nice|great|interesting|makes sense|nice to meet you(?: too)?)$/i.test(line) && pending?.kind !== 'mood') {
      return chat('Sounds good.', 'What would you like to explore next?', null, ['What do you know?', 'Ask me something']);
    }
    const mood = line.match(/^(?:(?:i'm|i am|i feel|i'm feeling|i am feeling) )?(?:pretty |really |very )?(good|well|fine|great|happy|excited|okay|tired|sad|lonely|bad|stressed|anxious|not (?:great|good|bad))(?:,? (?:thanks|thank you))?(?:[.!?,] (?:and )?you)?$/i);
    if (mood && (pending?.kind === 'mood' || /^i[' ]/i.test(line))) {
      return nextTopic(entries, /^(?:tired|sad|lonely|bad|stressed|anxious|not (?:great|good))$/i.test(mood[1]) ? 'I’m sorry it’s been tough.' : 'That’s good to hear.');
    }

    return social(line, entries);
  }

  function shortReply(line, { pending, entries, focus }) {
    const confirmed = confirmation(line, pending);
    if (confirmed || !pending) return confirmed;
    if (pending.kind === 'choose') {
      const selected = pending.options.find(s => s.toLowerCase() === line.toLowerCase());
      if (selected) return parse(pending.text, selected, entries);
    }
    const startsClause = /^(?:i|my|it|he|she|they|what|who|where|how|why|when|is|can|does|do|tell|explain|all|no|if|suppose|actually|remember|and|let's|please)\b/i;
    const fragment = /^[\p{L}][\p{L}' -]{0,65}$/u.test(line) && !startsClause.test(line) &&
      !/\b(?:is|are|can|has) |^\S+ \w+s /i.test(line);
    if (pending.kind === 'name') {
      const name = line.replace(/^i(?: am|'m) /i, '');
      if ((fragment || name !== line) && /^[\p{L}][\p{L}'-]*$/u.test(name)) return parse(`My name is ${cap(name)}`, focus, entries);
    }
    if (pending.kind === 'value' && fragment) {
      const s = pending.pattern.s === 'you' ? 'I' : pending.pattern.s.replace(/^your /, 'my ');
      return parse(`${s} ${predicate({ ...pending.pattern, o: line }, s)}`, focus, entries);
    }
    if (pending.kind === 'interest' && fragment) return parse(`I like ${line}`, focus, entries);
    if (pending.kind === 'property' && fragment) return parse(`${pending.field} is ${line}`, focus, entries);
    if (pending.kind === 'reason' && (/^(?:because |it |it's )/i.test(line) || fragment)) {
      return { entries: [reason(pending.topic, line)], focus: 'you' };
    }
  }

  function unpack(text) {
    const direct = text.replace(/^(?:can|could|would) you (?:please )?(?=tell me |describe |explain |remember )/i, '')
      .replace(/^(?:let's|can we|i'd like to) talk about /i, 'Tell me about ')
      .replace(/^what did I (?:tell you|say) (my .+?) was[?!.]*$/i, 'What is $1?')
      .replace(/^what (?:have i told you|do you remember)(?: about me)?[?!.]*$/i, personal);
    const embedded = stripped(direct).match(/^(?:tell me|do you (?:know|remember)) (.+)$/i);
    if (embedded) {
      const clause = embedded[1];
      if (/^(if|whether) /i.test(clause)) return clause.replace(/^(if|whether) /i, 'Is it true that ');
      if (/^my /i.test(clause)) return `What is ${clause}?`;
      if (/^what my .+ is$/i.test(clause)) return clause.replace(/^what (.+) is$/i, 'What is $1?');
      const action = clause.match(/^(what|where) (I|he|she|they|\S+) (\w+)$/i);
      if (action) {
        const [, word, who, verb] = action;
        const plural = /^(I|they)$/i.test(who);
        return `${word} ${plural ? 'do' : 'does'} ${who} ${plural ? verb : base(verb)}?`;
      }
    }
    if (/^remember my .+\?$/i.test(direct)) return direct.replace(/^remember /i, 'What is ');
    return direct.replace(/^remember (?:that )?/i, '')
      .replace(/^(?:my name's|call me|i go by|you can call me) /i, 'My name is ')
      .replace(/^[Ii](?: am|'m) (\p{Lu}[\p{L}'-]+)(?=[.!]|,? and I\b|$)/u, 'My name is $1');
  }

  function read(input, state) {
    const { pending, entries, question, options, focus } = state;
    const greeting = /^(?:hi|hello|hey|good (?:morning|afternoon|evening))(?: there| symbolic)?(?:[,!.]+\s*|\s+|$)/i;
    let text = input.replace(/[’‘]/g, "'").trim().replace(greeting, '');
    if (!text) return social('hello', entries);
    text = text.replace(/^(?:thanks|thank you|ok(?:ay)?|well|so)[,!.]\s*(?=\w)/i, '')
      .replace(/^please,? /i, '').replace(/,? please(?=[?!.]*$)/i, '');
    const response = smallTalk(stripped(text), state) || (!text.includes('?') && shortReply(stripped(text), state));
    if (response) return response;
    text = unpack(text);
    const line = stripped(text);
    if (/^(?:tell me more|what else|go on)$/i.test(line)) {
      if (!focus) return chat('Who should we talk about?', 'Try “Tell me about …” followed by a name.');
      return { query: { type: 'describe', topic: focus }, focus, entries: [] };
    }
    if (/^(?:who|what) else$/i.test(line) && question?.type === 'check') {
      const exclude = question.goals[0].s;
      if (!question.goals.every(a => a.s === exclude)) throw new SyntaxError('Ask about one subject first.');
      const patterns = question.goals.map(a => ({ ...a, s: '?item' }));
      return { query: { type: 'find', patterns, exclude }, focus, entries: [] };
    }
    const follow = line.match(/^(?:(?:what|how) about|and) (.+)$/i);
    if (follow && !/^(?:is|does|can|what|where|why|who|how|do|am) /i.test(follow[1])) return followUp(follow[1], state);
    if (options?.length > 1 && /^(?:is|does|can|what does|where (?:does|is)|how old is|tell me about) (?:he|she|it|them|him|her)\b/i.test(line) && !/[.!;\n]/.test(line)) {
      const names = options.slice(0, 5);
      return chat('Who do you mean?', `Could you specify a name, such as ${choices.format(names)}?`, { kind: 'choose', options, text }, names.slice(0, 3));
    }
    const prefix = /^(?:actually|correction|i meant|no,? i meant)[,:]? /i;
    const correction = prefix.test(text);
    if (correction) text = text.replace(prefix, '');
    const because = !text.includes('?') && text.match(/^(I (?:like|love|enjoy|prefer|dislike|hate) [^.!?;]+?) because (.+)$/i);
    const turn = parse(because ? because[1] : text, focus, entries, options);
    if (because) {
      if (turn.entries.length !== 1 || !interest(turn.entries[0].atom)) throw new SyntaxError('Give a reason for one preference at a time.');
      turn.entries.push(reason(turn.entries[0].atom, because[2]));
    }
    if (turn.query?.type === 'check' && turn.query.goals.length === 1 && /^why /i.test(text) && interest(turn.query.goals[0])) {
      const [goal] = turn.query.goals;
      turn.query = { type: 'reason', topic: reasonTopic(goal), goal };
    }
    if (!turn.query && !turn.temporary && pending?.kind === 'confirm' && turn.entries.some(e => e.atom && e.atom.s === pending.atom.s && e.atom.p === pending.atom.p && e.atom.o.toLowerCase() === pending.atom.o.toLowerCase())) {
      turn.query = pending.query;
      turn.focus = pending.query.goals[0].s;
      turn.resumed = true;
    }
    return { ...turn, correction };
  }

  // Only replace a single, explicitly supplied value, never a rule or inference.
  function replaced(turn, entries) {
    if (!turn.correction || turn.temporary || turn.entries.length !== 1) return;
    const a = turn.entries[0].atom;
    if (!a) return;
    const single = /^your (?:name$|favorite )/.test(a.s) || a.p === 'lives in';
    const matches = entries.filter(({ atom: b }) => b && a.s.toLowerCase() === b.s.toLowerCase() && a.p === b.p &&
      (a.o.toLowerCase() === b.o.toLowerCase() ? !!a.neg !== !!b.neg : single && !a.neg && !b.neg));
    if (matches.length === 1) return matches[0];
  }

  return { read, replaced, promptFor, askValue };
})();

if (typeof module !== 'undefined') module.exports = Dialogue;
