function restoreSession(raw) {
  const Engine = typeof module !== 'undefined' ? require('./symbolic') : Symbolic;
  const chat = new Engine();
  const { events, draft } = JSON.parse(raw);
  if (!Array.isArray(events) || typeof draft !== 'string') throw new Error('Invalid session');
  const turns = events.map(({ text, example, removed, records }) => {
    if (records !== undefined) return { records, answer: chat.remember(records) };
    if (typeof text === 'string') return { text, example, answer: chat.respond(text) };
    const entry = chat.entries[removed];
    if (!Number.isInteger(removed) || !entry) throw new Error('Invalid removal');
    chat.forget(entry);
    return { entry };
  });
  return { chat, events, turns, draft };
}

if (typeof module !== 'undefined') module.exports = restoreSession;
