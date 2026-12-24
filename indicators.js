// Narrow, declarative mappings for annual series. The year and units are
// part of the predicate. Only the code, year and specified values can escape.
const Indicators = (() => {
  const raw = 'https://raw.githubusercontent.com/';
  const tables = {
    'wb-population': {
      url: raw + 'datasets/population/e4add90c036201a59e6d31b684386e43568c6600/data/population.csv',
      digest: '6d7c008acfdb28e920e268b10a15e64839d4308c3e24d767e84635e5a5e895f6',
      label: 'World Bank via DataHub · Population (SP.POP.TOTL)',
      fields: { Value: 'wb population' }
    },
    'wb-gdp': {
      url: raw + 'datasets/gdp/f25fd68097e2e0e7503b4395e1a3d459f3835320/data/gdp.csv',
      digest: '44a6bea0b15491552abbe08b502f007622e6be9e22fbb9122614cdee31a7074b',
      label: 'World Bank via DataHub · GDP (NY.GDP.MKTP.CD)',
      fields: { Value: 'wb gdp current usd' }
    },
    'owid-energy': {
      url: raw + 'owid/energy-data/master/owid-energy-data.csv',
      label: 'Our World in Data · Energy (live edition)',
      fields: {
        carbon_intensity_elec: 'owid electricity gco2e per kwh',
        electricity_generation: 'owid electricity generation twh',
        electricity_demand: 'owid electricity demand twh',
        energy_per_capita: 'owid primary energy kwh per person',
        renewables_share_elec: 'owid renewable electricity percent',
        low_carbon_share_elec: 'owid low carbon electricity percent',
        wind_share_elec: 'owid wind electricity percent',
        solar_share_elec: 'owid solar electricity percent'
      }
    }
  };
  const byPredicate = new Map();
  for (const [spec, table] of Object.entries(tables)) {
    for (const p of Object.values(table.fields)) byPredicate.set(p, spec);
    Object.freeze(table.fields);
    Object.freeze(table);
  }
  Object.freeze(tables);
  function match(s, p) {
    if (/^[A-Za-z]{3}$/.test(s) && / (?:19|20)\d\d$/.test(p)) return byPredicate.get(p.slice(0, -5));
  }

  // These publishers use a single line per record. Only the name in
  // column one can be quoted. Never repair or guess a column offset.
  function columns(line) {
    if (line.startsWith('"')) {
      const name = /^"((?:[^"]|"")*)",/.exec(line);
      if (!name) throw new Error('Invalid quoted CSV name.');
      return [name[1], ...unquoted(line.slice(name[0].length))];
    }
    return unquoted(line);
  }
  function unquoted(line) {
    if (line.includes('"')) throw new Error('Unexpected CSV quote.');
    return line.split(',');
  }
  function valid(spec, metric, o) {
    if (!/^(?:0|[1-9]\d{0,19})(?:\.\d{1,12})?$/.test(o)) return false;
    if (metric.endsWith(' percent')) return /^(?:\d{1,2}(?:\.\d+)?|100(?:\.0+)?)$/.test(o);
    return spec !== 'wb-population' || /^[1-9]\d*$/.test(o);
  }
  function extract(spec, body, include = () => true) {
    const table = tables[spec];
    const energy = spec === 'owid-energy';
    const lines = body.split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    if (lines.length < 2 || lines.length > 50001 || /[\x00-\x09\x0b\x0c\x0e-\x1f]|\r(?!\n)/.test(body))
      throw new Error('Invalid CSV size or encoding.');
    if (lines.some(line => line.length > 16384)) throw new Error('Oversized CSV record.');
    const header = unquoted(lines[0]);
    const identity = energy ? 'country,year,iso_code' : 'Country Name,Country Code,Year,Value';
    if ((energy ? header.slice(0, 3).join(',') : lines[0]) !== identity ||
        header.length > 256 || header.some(key => !/^[a-zA-Z_0-9 ]+$/.test(key)) ||
        new Set(header).size !== header.length) throw new Error('Unexpected or duplicate CSV header.');
    const fields = Object.entries(table.fields).map(([key, metric]) => {
      const index = header.indexOf(key);
      if (index < 0) throw new Error('Missing CSV column ' + key);
      return { key, metric, index };
    });
    const seen = new Set(), claims = [];
    for (let i = 1; i < lines.length; ++i) {
      const row = columns(lines[i]);
      if (row.length !== header.length || !row[0]) throw new Error('Invalid CSV row at line ' + (i + 1));
      const s = row[energy ? 2 : 1], year = row[energy ? 1 : 2];
      if (energy && !s) continue; // Regions without a code cannot be joined.
      if (!/^[A-Z]{3}$/.test(s) || !/^(?:18|19|20)\d\d$/.test(year) || seen.has(s + year))
        throw new Error('Invalid or duplicate code and year at line ' + (i + 1));
      seen.add(s + year);
      for (const { key, metric, index } of fields) {
        const o = row[index];
        if (energy && !o) continue;
        const p = metric + ' ' + year;
        if (!include(s, p)) continue;
        // Preserve lexical decimals for the rational evaluator.
        if (!valid(spec, metric, o))
          throw new Error('Invalid ' + key + ' at line ' + (i + 1));
        claims.push({ atom: { s, p, o }, locator: 'line ' + (i + 1) + ', column ' + (index + 1) + ' (' + key + ')' });
      }
    }
    if (!seen.size) throw new Error('No coded records in table.');
    return claims;
  }
  return { tables, match, valid, extract };
})();
if (typeof module !== 'undefined') module.exports = Indicators;
