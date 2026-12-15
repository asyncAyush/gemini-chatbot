const { createRng } = require('./prng');
const { REGIONS, PLANS, CONTRACTS } = require('./dataset');

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function quantile(values, q) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * q)));
  return sorted[idx];
}

/**
 * Stratified Train (60%) / Validation (20%) / Untouched Test (20%) split.
 */
function stratifiedSplit(rows, seed = 42) {
  const rng = createRng(seed);
  const positives = rows.filter((r) => r.churn === 1);
  const negatives = rows.filter((r) => r.churn === 0);

  const shuffle = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng.next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const splitClass = (items) => {
    const s = shuffle(items);
    const nTrain = Math.round(s.length * 0.6);
    const nVal = Math.round(s.length * 0.2);
    return {
      train: s.slice(0, nTrain),
      val: s.slice(nTrain, nTrain + nVal),
      test: s.slice(nTrain + nVal),
    };
  };

  const pos = splitClass(positives);
  const neg = splitClass(negatives);

  return {
    train: shuffle([...pos.train, ...neg.train]),
    val: shuffle([...pos.val, ...neg.val]),
    test: shuffle([...pos.test, ...neg.test]),
  };
}

/**
 * Stratified K-Fold split for cross-validation.
 */
function createStratifiedFolds(rows, k = 5, seed = 42) {
  const rng = createRng(seed + 17);
  const shuffle = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng.next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const pos = shuffle(rows.filter((r) => r.churn === 1));
  const neg = shuffle(rows.filter((r) => r.churn === 0));
  const folds = Array.from({ length: k }, () => []);

  pos.forEach((row, i) => folds[i % k].push(row));
  neg.forEach((row, i) => folds[i % k].push(row));
  return folds;
}

const NUMERIC_FEATURES = [
  'tenure_months',
  'monthly_spend',
  'avg_session_minutes',
  'login_days_30d',
  'usage_prev_60d_avg',
  'days_since_last_login',
  'support_tickets_90d',
  'satisfaction_score',
  'late_payments_6m',
  'auto_pay_enabled',
  // Prediction-time engineered features
  'usage_trend_ratio',
  'service_friction_score',
  'value_per_tenure',
  'payment_risk_index',
];

const CATEGORICAL_ONE_HOT = [
  { key: 'region', values: REGIONS.slice(1) }, // North as reference
  { key: 'plan_tier', values: PLANS.slice(1) }, // Basic as reference
  { key: 'contract_type', values: CONTRACTS.slice(1) }, // Monthly as reference
];

const FEATURE_LABELS = {
  tenure_months: 'Tenure (Months)',
  monthly_spend: 'Monthly Spend (INR)',
  avg_session_minutes: 'Avg Session (Min)',
  login_days_30d: 'Active Days (30d)',
  usage_prev_60d_avg: 'Prior Usage Baseline',
  days_since_last_login: 'Days Since Last Login',
  support_tickets_90d: 'Support Tickets (90d)',
  satisfaction_score: 'CSAT Score',
  late_payments_6m: 'Late Payments (6m)',
  auto_pay_enabled: 'Auto-Pay Enabled',
  usage_trend_ratio: 'Usage Trend Ratio (Eng.)',
  service_friction_score: 'Service Friction Index (Eng.)',
  value_per_tenure: 'Spend / Tenure Ratio (Eng.)',
  payment_risk_index: 'Payment Risk Index (Eng.)',
  'region=South': 'Region: South',
  'region=East': 'Region: East',
  'region=West': 'Region: West',
  'plan_tier=Standard': 'Plan: Standard',
  'plan_tier=Pro': 'Plan: Pro',
  'plan_tier=Enterprise': 'Plan: Enterprise',
  'contract_type=Quarterly': 'Contract: Quarterly',
  'contract_type=Annual': 'Contract: Annual',
};

/**
 * Builds engineered prediction-time features (zero target leakage) after applying
 * train-fitted imputers and spend winsorization.
 */
function buildPreprocessor(trainRows) {
  const numericMedians = {};
  const baseNumericCols = [
    'tenure_months',
    'monthly_spend',
    'avg_session_minutes',
    'login_days_30d',
    'usage_prev_60d_avg',
    'days_since_last_login',
    'support_tickets_90d',
    'satisfaction_score',
    'late_payments_6m',
    'auto_pay_enabled',
  ];

  for (const col of baseNumericCols) {
    const vals = trainRows
      .map((r) => r[col])
      .filter((v) => v !== null && v !== undefined && !Number.isNaN(Number(v)))
      .map(Number);
    numericMedians[col] = median(vals);
  }

  // Winsorize extreme monthly_spend at train 99th percentile
  const spendCap = quantile(
    trainRows.map((r) => Number(r.monthly_spend ?? numericMedians.monthly_spend)),
    0.99
  );

  const extractRawVector = (row) => {
    const getNum = (col) => {
      const raw = row[col];
      const val = raw === null || raw === undefined || raw === '' || Number.isNaN(Number(raw))
        ? numericMedians[col]
        : Number(raw);
      return col === 'monthly_spend' ? Math.min(val, spendCap) : val;
    };

    const tenure = Math.max(1, getNum('tenure_months'));
    const spend = getNum('monthly_spend');
    const session = getNum('avg_session_minutes');
    const login30 = getNum('login_days_30d');
    const prev60 = Math.max(1, getNum('usage_prev_60d_avg'));
    const recency = getNum('days_since_last_login');
    const tickets = getNum('support_tickets_90d');
    const csat = getNum('satisfaction_score');
    const late = getNum('late_payments_6m');
    const autoPay = getNum('auto_pay_enabled') ? 1 : 0;

    // Engineered prediction-time features
    const usageTrendRatio = login30 / prev60;
    const serviceFrictionScore = (tickets * (5.5 - csat)) / Math.log1p(tenure);
    const valuePerTenure = spend / Math.log1p(tenure);
    const paymentRiskIndex = late / Math.max(1, tenure / 6);

    const values = [
      tenure,
      spend,
      session,
      login30,
      prev60,
      recency,
      tickets,
      csat,
      late,
      autoPay,
      usageTrendRatio,
      serviceFrictionScore,
      valuePerTenure,
      paymentRiskIndex,
    ];

    for (const group of CATEGORICAL_ONE_HOT) {
      for (const targetVal of group.values) {
        values.push(row[group.key] === targetVal ? 1 : 0);
      }
    }
    return values;
  };

  const featureNames = [
    ...NUMERIC_FEATURES,
    ...CATEGORICAL_ONE_HOT.flatMap((g) => g.values.map((v) => `${g.key}=${v}`)),
  ];

  const trainRaw = trainRows.map(extractRawVector);
  const means = new Array(featureNames.length).fill(0);
  const stds = new Array(featureNames.length).fill(1);

  for (let j = 0; j < featureNames.length; j += 1) {
    let sum = 0;
    for (let i = 0; i < trainRaw.length; i += 1) {
      sum += trainRaw[i][j];
    }
    const mean = sum / Math.max(1, trainRaw.length);
    means[j] = mean;

    // Leave binary one-hot/flag columns unscaled or standardize numeric columns only
    if (j < NUMERIC_FEATURES.length && featureNames[j] !== 'auto_pay_enabled') {
      let sq = 0;
      for (let i = 0; i < trainRaw.length; i += 1) {
        const d = trainRaw[i][j] - mean;
        sq += d * d;
      }
      const std = Math.sqrt(sq / Math.max(1, trainRaw.length));
      stds[j] = std > 1e-8 ? std : 1;
    } else {
      means[j] = 0;
      stds[j] = 1;
    }
  }

  const transformRow = (row) => {
    const raw = extractRawVector(row);
    const scaled = raw.map((val, j) => (val - means[j]) / stds[j]);
    return { raw, scaled };
  };

  const transformDataset = (rows) =>
    rows.map((row) => {
      const { raw, scaled } = transformRow(row);
      return {
        customer: row,
        raw,
        x: scaled,
        y: row.churn ?? 0,
      };
    });

  return {
    featureNames,
    featureLabels: FEATURE_LABELS,
    numericMedians,
    spendCap,
    means,
    stds,
    transformRow,
    transformDataset,
  };
}

module.exports = {
  stratifiedSplit,
  createStratifiedFolds,
  buildPreprocessor,
  NUMERIC_FEATURES,
  FEATURE_LABELS,
};
