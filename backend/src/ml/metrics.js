const { round } = require('./dataset');

const DEFAULT_BUSINESS = {
  retentionNetValue: 4200, // Expected saved revenue minus offer cost per retained true positive (INR)
  interventionCost: 450, // Outreach / CS intervention cost per flagged customer (INR)
};

function computeConfusion(yTrue, yProb, threshold = 0.5) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < yTrue.length; i += 1) {
    const pred = yProb[i] >= threshold ? 1 : 0;
    const actual = yTrue[i];
    if (pred === 1 && actual === 1) tp += 1;
    else if (pred === 1 && actual === 0) fp += 1;
    else if (pred === 0 && actual === 0) tn += 1;
    else fn += 1;
  }
  return { tp, fp, tn, fn };
}

function computeRocAuc(yTrue, yProb) {
  const pairs = yTrue.map((y, i) => ({ y, p: yProb[i] })).sort((a, b) => b.p - a.p);
  const totalPos = yTrue.filter((y) => y === 1).length;
  const totalNeg = yTrue.length - totalPos;
  if (totalPos === 0 || totalNeg === 0) return 0.5;

  let tp = 0;
  let fp = 0;
  let prevFpr = 0;
  let prevTpr = 0;
  let auc = 0;

  for (let i = 0; i < pairs.length; i += 1) {
    if (pairs[i].y === 1) tp += 1;
    else fp += 1;

    const isLastOrChanged = i === pairs.length - 1 || pairs[i + 1].p !== pairs[i].p;
    if (isLastOrChanged) {
      const tpr = tp / totalPos;
      const fpr = fp / totalNeg;
      auc += ((fpr - prevFpr) * (tpr + prevTpr)) / 2;
      prevFpr = fpr;
      prevTpr = tpr;
    }
  }
  return auc;
}

function computePrAuc(yTrue, yProb) {
  const pairs = yTrue.map((y, i) => ({ y, p: yProb[i] })).sort((a, b) => b.p - a.p);
  const totalPos = yTrue.filter((y) => y === 1).length;
  if (totalPos === 0) return 0;

  let tp = 0;
  let fp = 0;
  let prevRecall = 0;
  let ap = 0;

  for (let i = 0; i < pairs.length; i += 1) {
    if (pairs[i].y === 1) tp += 1;
    else fp += 1;

    const isLastOrChanged = i === pairs.length - 1 || pairs[i + 1].p !== pairs[i].p;
    if (isLastOrChanged) {
      const recall = tp / totalPos;
      const precision = tp / (tp + fp);
      ap += (recall - prevRecall) * precision;
      prevRecall = recall;
    }
  }
  return ap;
}

function computeMetrics(yTrue, yProb, threshold = 0.5, business = DEFAULT_BUSINESS) {
  const { tp, fp, tn, fn } = computeConfusion(yTrue, yProb, threshold);
  const n = Math.max(1, yTrue.length);
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const specificity = tn + fp > 0 ? tn / (tn + fp) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const accuracy = (tp + tn) / n;
  const balancedAccuracy = (recall + specificity) / 2;
  const rocAuc = computeRocAuc(yTrue, yProb);
  const prAuc = computePrAuc(yTrue, yProb);

  let brierSum = 0;
  for (let i = 0; i < yTrue.length; i += 1) {
    const diff = yProb[i] - yTrue[i];
    brierSum += diff * diff;
  }
  const brierScore = brierSum / n;

  // Expected business value assumes targeting flagged customers converts ~38% of true positives
  const saveRate = 0.38;
  const expectedNetValue = Math.round(
    tp * saveRate * business.retentionNetValue - (tp + fp) * business.interventionCost
  );

  return {
    threshold: round(threshold, 2),
    precision: round(precision, 3),
    recall: round(recall, 3),
    specificity: round(specificity, 3),
    f1: round(f1, 3),
    accuracy: round(accuracy, 3),
    balancedAccuracy: round(balancedAccuracy, 3),
    rocAuc: round(rocAuc, 3),
    prAuc: round(prAuc, 3),
    brierScore: round(brierScore, 4),
    confusionMatrix: { tp, fp, tn, fn },
    flaggedCount: tp + fp,
    flaggedPct: round(((tp + fp) / n) * 100, 1),
    expectedNetValue,
  };
}

function computeRocCurve(yTrue, yProb, steps = 20) {
  const points = [];
  for (let s = 0; s <= steps; s += 1) {
    const thr = 1 - s / steps;
    const { tp, fp, tn, fn } = computeConfusion(yTrue, yProb, thr);
    const tpr = tp + fn > 0 ? tp / (tp + fn) : 0;
    const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
    points.push({ threshold: round(thr, 2), fpr: round(fpr, 3), tpr: round(tpr, 3) });
  }
  return points;
}

function computeCalibrationCurve(yTrue, yProb, bins = 6) {
  const result = [];
  for (let b = 0; b < bins; b += 1) {
    const low = b / bins;
    const high = (b + 1) / bins;
    const indices = [];
    for (let i = 0; i < yProb.length; i += 1) {
      const inBin = b === bins - 1 ? yProb[i] >= low && yProb[i] <= high : yProb[i] >= low && yProb[i] < high;
      if (inBin) indices.push(i);
    }
    if (indices.length > 0) {
      const avgProb = indices.reduce((s, idx) => s + yProb[idx], 0) / indices.length;
      const empRate = indices.reduce((s, idx) => s + yTrue[idx], 0) / indices.length;
      result.push({
        bin: `${Math.round(low * 100)}-${Math.round(high * 100)}%`,
        count: indices.length,
        avgProb: round(avgProb, 3),
        empiricalRate: round(empRate, 3),
      });
    }
  }
  return result;
}

function computeLiftDeciles(yTrue, yProb) {
  const pairs = yTrue.map((y, i) => ({ y, p: yProb[i] })).sort((a, b) => b.p - a.p);
  const baseRate = yTrue.reduce((s, y) => s + y, 0) / Math.max(1, yTrue.length);
  const deciles = [];
  const totalPos = Math.max(1, yTrue.reduce((s, y) => s + y, 0));
  let cumPos = 0;

  for (let d = 0; d < 10; d += 1) {
    const start = Math.floor((d * pairs.length) / 10);
    const end = Math.floor(((d + 1) * pairs.length) / 10);
    const slice = pairs.slice(start, end);
    const pos = slice.reduce((s, item) => s + item.y, 0);
    cumPos += pos;
    const rate = slice.length > 0 ? pos / slice.length : 0;
    deciles.push({
      decile: d + 1,
      count: slice.length,
      churnRatePct: round(rate * 100, 1),
      lift: baseRate > 0 ? round(rate / baseRate, 2) : 1,
      cumGainPct: round((cumPos / totalPos) * 100, 1),
    });
  }
  return deciles;
}

function computeThresholdSweep(yTrue, yProb) {
  const sweep = [];
  for (let t = 15; t <= 85; t += 5) {
    const threshold = t / 100;
    sweep.push(computeMetrics(yTrue, yProb, threshold));
  }
  return sweep;
}

module.exports = {
  DEFAULT_BUSINESS,
  computeMetrics,
  computeRocCurve,
  computeCalibrationCurve,
  computeLiftDeciles,
  computeThresholdSweep,
};
