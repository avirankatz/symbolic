// Recursive descent over numbers and operators only. Keep intermediate results exact.
function calculate(input) {
  const source = input.replace(/^(?:what is|what's|calculate|compute|solve|evaluate)\s+/i, '')
    .replace(/[?=.]$/, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  if (!/^[\d.()+*/^\s-]+$/.test(source) || !/\d/.test(source)) return null;
  const tokens = source.match(/\d+\.?\d*|\.\d+|\S/g);
  if (tokens.length > 80) throw new RangeError('Try a shorter expression, with at most 80 numbers and operators.');
  let pos = 0;
  function value(n, d, parents, expression) {
    const fraction = calculate.rational(n, d);
    const { label } = fraction;
    const text = parents ? `${expression} = ${label}` : label;
    return { ...fraction, proof: { kind: parents ? 'calculation' : 'number', text, parents } };
  }
  function invalid() { throw new SyntaxError('Check the numbers, operators and parentheses. Try “(12 + 3) × 4”.'); }
  const precedence = new Map([['+', 1], ['-', 1], ['*', 2], ['/', 2], ['^', 3]]);
  function expression(min = 1) {
    const token = tokens[pos++];
    let x;
    if (token === '(') {
      x = expression();
      if (tokens[pos++] !== ')') invalid();
    } else if (token === '-' || token === '+') {
      x = expression(3);
      if (token === '-') x = value(-x.n, x.d, [x.proof], `−(${x.label})`);
    } else {
      if (!token || !/\d/.test(token)) invalid();
      const fraction = token.split('.')[1] ?? '';
      x = value(BigInt(token.replace('.', '')), 10n ** BigInt(fraction.length));
    }
    while (precedence.get(tokens[pos]) >= min) {
      const op = tokens[pos++];
      const y = expression(precedence.get(op) + (op === '^' ? 0 : 1));
      const wrap = v => /[-/]/.test(v.label) ? `(${v.label})` : v.label;
      const result = (n, d) => value(n, d, [x.proof, y.proof], `${wrap(x)} ${op} ${wrap(y)}`);
      if (op === '+') x = result(x.n * y.d + x.d * y.n, x.d * y.d);
      if (op === '-') x = result(x.n * y.d - x.d * y.n, x.d * y.d);
      if (op === '*') x = result(x.n * y.n, x.d * y.d);
      if (op === '/') x = result(x.n * y.d, x.d * y.n);
      if (op === '^') {
        if (y.d !== 1n || y.n < 0n || y.n > 32n || (!x.n && !y.n)) throw new RangeError('Use integer exponents from 0 to 32, excluding 0⁰.');
        x = result(x.n ** y.n, x.d ** y.n);
      }
    }
    return x;
  }
  const result = expression();
  if (pos !== tokens.length) invalid();
  return result;
}

// Also used by the decision evaluator. Only display strings cross the JSON boundary.
calculate.rational = function rational(n, d = 1n) {
  if (!d) throw new RangeError('Division by zero is undefined. Use a nonzero divisor.');
  if (d < 0n) { n = -n; d = -d; }
  let a = n < 0n ? -n : n, b = d;
  while (b) [a, b] = [b, a % b];
  n /= a;
  d /= a;
  const label = d === 1n ? String(n) : `${n}/${d}`;
  if (label.length > 80) throw new RangeError('The result is too large to display. Try smaller numbers.');
  return { n, d, label };
};

if (typeof module !== 'undefined') module.exports = calculate;
