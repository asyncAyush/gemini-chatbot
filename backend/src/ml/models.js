const { createRng } = require('./prng');
const { round } = require('./dataset');

function sigmoid(z) {
  if (z > 35) return 1;
  if (z < -35) return 0;
  return 1 / (1 + Math.exp(-z));
}

function computeSampleWeights(y, mode = 'balanced') {
  if (mode !== 'balanced') return y.map(() => 1);
  const posCount = Math.max(1, y.filter((v) => v === 1).length);
  const negCount = Math.max(1, y.length - posCount);
  const wPos = y.length / (2 * posCount);
  const wNeg = y.length / (2 * negCount);
  return y.map((v) => (v === 1 ? wPos : wNeg));
}

/**
 * Simple interpretable business-rule baseline for benchmark comparison.
 */
function trainBaselineModel() {
  const predictRowProba = (row) => {
    let score = 0.14;
    if (row.contract_type === 'Monthly') score += 0.18;
    if (row.support_tickets_90d >= 3) score += 0.22;
    if (row.login_days_30d < 10) score += 0.18;
    if ((row.satisfaction_score ?? 3.5) < 2.8) score += 0.16;
    if (row.days_since_last_login > 15) score += 0.12;
    return Math.min(0.95, score);
  };

  return {
    id: 'rule_baseline',
    name: 'Rule Heuristic Baseline',
    family: 'Interpretable Rule Baseline',
    predictProbaBatch: (records) => records.map((r) => predictRowProba(r.customer)),
    predictProbaSingle: (record) => predictRowProba(record.customer),
    getFeatureImportance: () => [],
    explainRecord: () => [],
  };
}

/**
 * L2-Regularized Logistic Regression trained with balanced class weights.
 */
function trainLogisticRegression(trainRecords, featureNames, featureLabels, options = {}) {
  const lr = options.learningRate ?? 0.22;
  const epochs = options.epochs ?? 320;
  const l2 = options.l2 ?? 0.015;
  const classWeightMode = options.classWeightMode ?? 'balanced';

  const n = trainRecords.length;
  const d = featureNames.length;
  const weights = new Array(d).fill(0);
  let bias = 0;

  const y = trainRecords.map((r) => r.y);
  const sampleWeights = computeSampleWeights(y, classWeightMode);
  const totalWeight = sampleWeights.reduce((a, b) => a + b, 0);

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    const gradW = new Array(d).fill(0);
    let gradB = 0;

    for (let i = 0; i < n; i += 1) {
      const x = trainRecords[i].x;
      let z = bias;
      for (let j = 0; j < d; j += 1) {
        z += weights[j] * x[j];
      }
      const p = sigmoid(z);
      const err = (p - y[i]) * sampleWeights[i];
      gradB += err;
      for (let j = 0; j < d; j += 1) {
        gradW[j] += err * x[j];
      }
    }

    bias -= lr * (gradB / totalWeight);
    for (let j = 0; j < d; j += 1) {
      const g = gradW[j] / totalWeight + l2 * weights[j];
      weights[j] -= lr * g;
    }
  }

  const predictProbaSingle = (record) => {
    let z = bias;
    for (let j = 0; j < d; j += 1) {
      z += weights[j] * record.x[j];
    }
    return sigmoid(z);
  };

  const explainRecord = (record) =>
    featureNames
      .map((name, j) => ({
        feature: name,
        label: featureLabels[name] || name,
        contribution: round(weights[j] * record.x[j], 3),
        value: round(record.raw[j], 2),
      }))
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
      .slice(0, 6);

  const getFeatureImportance = () => {
    const absSum = weights.reduce((s, w) => s + Math.abs(w), 0) || 1;
    return featureNames
      .map((name, j) => ({
        feature: name,
        label: featureLabels[name] || name,
        importance: round(Math.abs(weights[j]) / absSum, 4),
        direction: weights[j] >= 0 ? 'increases_risk' : 'reduces_risk',
        coefficient: round(weights[j], 3),
      }))
      .sort((a, b) => b.importance - a.importance);
  };

  return {
    id: 'logistic_regression',
    name: 'L2 Logistic Regression',
    family: 'Interpretable Linear Classifier',
    weights,
    bias,
    predictProbaSingle,
    predictProbaBatch: (records) => records.map(predictProbaSingle),
    explainRecord,
    getFeatureImportance,
  };
}

/**
 * Class-Weighted CART Decision Tree + Random Forest Classifier.
 */
function buildCartTree(records, indices, sampleWeights, featureCount, maxDepth, minLeaf, rng, importances) {
  let wPos = 0;
  let wNeg = 0;
  for (const idx of indices) {
    if (records[idx].y === 1) wPos += sampleWeights[idx];
    else wNeg += sampleWeights[idx];
  }
  const totalW = wPos + wNeg;
  const prob = totalW > 0 ? wPos / totalW : 0.5;
  const currentGini = 1 - prob * prob - (1 - prob) * (1 - prob);

  if (maxDepth <= 0 || indices.length < minLeaf * 2 || currentGini < 1e-6) {
    return { leaf: true, prob };
  }

  // Feature subsampling (~half of features so strong continuous & engineered features are well sampled)
  const mTry = Math.max(4, Math.floor(featureCount * 0.5));
  const candidates = [];
  const pool = Array.from({ length: featureCount }, (_, i) => i);
  for (let k = 0; k < mTry; k += 1) {
    const pick = k + Math.floor(rng.next() * (pool.length - k));
    [pool[k], pool[pick]] = [pool[pick], pool[k]];
    candidates.push(pool[k]);
  }

  let bestGain = 0;
  let bestFeature = -1;
  let bestThreshold = 0;

  for (const feat of candidates) {
    // Evaluate quantile thresholds for speed & precision
    const vals = indices.map((idx) => records[idx].x[feat]).sort((a, b) => a - b);
    const step = Math.max(1, Math.floor(vals.length / 16));
    const thresholds = [];
    for (let i = step; i < vals.length; i += step) {
      if (vals[i] !== vals[i - 1]) {
        thresholds.push((vals[i] + vals[i - 1]) / 2);
      }
    }

    for (const thr of thresholds) {
      let lwPos = 0;
      let lwNeg = 0;
      let lCount = 0;
      for (const idx of indices) {
        if (records[idx].x[feat] <= thr) {
          lCount += 1;
          if (records[idx].y === 1) lwPos += sampleWeights[idx];
          else lwNeg += sampleWeights[idx];
        }
      }
      const rCount = indices.length - lCount;
      if (lCount < minLeaf || rCount < minLeaf) continue;

      const lwTotal = lwPos + lwNeg;
      const rwPos = wPos - lwPos;
      const rwNeg = wNeg - lwNeg;
      const rwTotal = rwPos + rwNeg;
      if (lwTotal <= 0 || rwTotal <= 0) continue;

      const lp = lwPos / lwTotal;
      const rp = rwPos / rwTotal;
      const lGini = 1 - lp * lp - (1 - lp) * (1 - lp);
      const rGini = 1 - rp * rp - (1 - rp) * (1 - rp);
      const weightedGini = (lwTotal / totalW) * lGini + (rwTotal / totalW) * rGini;
      const gain = totalW * (currentGini - weightedGini);

      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = feat;
        bestThreshold = thr;
      }
    }
  }

  if (bestFeature === -1 || bestGain <= 1e-7) {
    return { leaf: true, prob };
  }

  importances[bestFeature] += bestGain;
  const leftIdx = [];
  const rightIdx = [];
  for (const idx of indices) {
    if (records[idx].x[bestFeature] <= bestThreshold) leftIdx.push(idx);
    else rightIdx.push(idx);
  }

  return {
    leaf: false,
    feature: bestFeature,
    threshold: bestThreshold,
    left: buildCartTree(records, leftIdx, sampleWeights, featureCount, maxDepth - 1, minLeaf, rng, importances),
    right: buildCartTree(records, rightIdx, sampleWeights, featureCount, maxDepth - 1, minLeaf, rng, importances),
  };
}

function predictTree(node, x) {
  let curr = node;
  while (!curr.leaf) {
    curr = x[curr.feature] <= curr.threshold ? curr.left : curr.right;
  }
  return curr.prob;
}

function trainRandomForest(trainRecords, featureNames, featureLabels, options = {}) {
  const nTrees = options.nTrees ?? 45;
  const maxDepth = options.maxDepth ?? 5;
  const minLeaf = options.minLeaf ?? 10;
  const seed = options.seed ?? 42;
  const classWeightMode = options.classWeightMode ?? 'balanced';

  const rng = createRng(seed + 101);
  const y = trainRecords.map((r) => r.y);
  // Prior-preserving tree probabilities (uniform sample weights for calibrated probabilities,
  // while decision threshold tuning handles class-imbalance precision-recall trade-off)
  const sampleWeights =
    classWeightMode === 'balanced'
      ? computeSampleWeights(y, 'balanced').map((w) => Math.sqrt(w))
      : computeSampleWeights(y, 'none');
  const importances = new Array(featureNames.length).fill(0);
  const trees = [];

  for (let t = 0; t < nTrees; t += 1) {
    const bootIndices = [];
    for (let i = 0; i < trainRecords.length; i += 1) {
      bootIndices.push(Math.floor(rng.next() * trainRecords.length));
    }
    trees.push(
      buildCartTree(
        trainRecords,
        bootIndices,
        sampleWeights,
        featureNames.length,
        maxDepth,
        minLeaf,
        rng,
        importances
      )
    );
  }

  const predictProbaSingle = (record) => {
    let sum = 0;
    for (let t = 0; t < trees.length; t += 1) {
      sum += predictTree(trees[t], record.x);
    }
    return sum / trees.length;
  };

  // Local feature attribution via counterfactual baseline substitution (zero-scaled mean = 0)
  const explainRecord = (record) => {
    const baseProb = predictProbaSingle(record);
    return featureNames
      .map((name, j) => {
        const maskedX = [...record.x];
        maskedX[j] = 0;
        let maskedSum = 0;
        for (let t = 0; t < trees.length; t += 1) {
          maskedSum += predictTree(trees[t], maskedX);
        }
        const maskedProb = maskedSum / trees.length;
        const delta = baseProb - maskedProb;
        return {
          feature: name,
          label: featureLabels[name] || name,
          contribution: round(delta, 3),
          value: round(record.raw[j], 2),
        };
      })
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
      .slice(0, 6);
  };

  const totalImp = importances.reduce((a, b) => a + b, 0) || 1;
  const getFeatureImportance = () =>
    featureNames
      .map((name, j) => ({
        feature: name,
        label: featureLabels[name] || name,
        importance: round(importances[j] / totalImp, 4),
      }))
      .sort((a, b) => b.importance - a.importance);

  return {
    id: 'random_forest',
    name: 'Class-Weighted Random Forest',
    family: 'Nonlinear Tree Ensemble',
    trees,
    predictProbaSingle,
    predictProbaBatch: (records) => records.map(predictProbaSingle),
    explainRecord,
    getFeatureImportance,
  };
}

module.exports = {
  trainBaselineModel,
  trainLogisticRegression,
  trainRandomForest,
};
