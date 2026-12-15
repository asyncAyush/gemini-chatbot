/**
 * Deterministic Mulberry32 PRNG and Gaussian helper for reproducible experiments.
 */
function createRng(seed = 42) {
  let state = seed >>> 0;
  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function normal(mean = 0, std = 1) {
    const u1 = Math.max(next(), 1e-12);
    const u2 = next();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + z * std;
  }

  function choice(items, weights) {
    if (!weights) {
      return items[Math.floor(next() * items.length)];
    }
    const total = weights.reduce((acc, w) => acc + w, 0);
    let r = next() * total;
    for (let i = 0; i < items.length; i += 1) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  return { next, normal, choice };
}

module.exports = { createRng };
