const { createRng } = require('./prng');

const REGIONS = ['North', 'South', 'East', 'West'];
const PLANS = ['Basic', 'Standard', 'Pro', 'Enterprise'];
const CONTRACTS = ['Monthly', 'Quarterly', 'Annual'];

const PLAN_BASE_SPEND = {
  Basic: 649,
  Standard: 1299,
  Pro: 2499,
  Enterprise: 5999,
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function round(val, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

function sigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}

/**
 * Generates raw IntelliServe India dataset with realistic missingness,
 * duplicates, spend outliers, and a documented target-leakage column.
 */
function generateIntelliServeDataset(count = 1600, seed = 42) {
  const rng = createRng(seed);
  const cleanCustomers = [];

  for (let i = 0; i < count; i += 1) {
    const customerId = `ISV-${1001 + i}`;
    const region = rng.choice(REGIONS, [0.27, 0.29, 0.2, 0.24]);
    const planTier = rng.choice(PLANS, [0.3, 0.34, 0.22, 0.14]);
    const contractType = rng.choice(CONTRACTS, [0.54, 0.22, 0.24]);

    const tenureMonths = Math.round(clamp(Math.exp(rng.normal(2.55, 0.85)), 1, 60));
    const baseSpend = PLAN_BASE_SPEND[planTier];
    let monthlySpend = round(clamp(baseSpend + rng.normal(0, baseSpend * 0.16), 349, 9500), 2);
    // Inject a small number of realistic billing-spike outliers
    if (rng.next() < 0.015) {
      monthlySpend = round(monthlySpend * (2.4 + rng.next() * 1.1), 2);
    }

    const usagePrev60dAvg = round(clamp(rng.normal(17.5, 6.2), 2, 30), 1);
    const engagementDrift =
      contractType === 'Monthly' ? rng.normal(-1.4, 4.8) : rng.normal(0.4, 3.8);
    const loginDays30d = Math.round(clamp(usagePrev60dAvg + engagementDrift, 0, 30));

    const daysSinceLastLogin = Math.round(
      clamp(
        (30 - loginDays30d) * 0.9 + rng.normal(2.5, 4.0),
        0,
        45
      )
    );

    const supportTickets90d = Math.round(
      clamp(
        (planTier === 'Basic' ? 1.8 : 1.3) +
          (loginDays30d < 10 ? 1.7 : 0.2) +
          Math.abs(rng.normal(0, 1.4)),
        0,
        10
      )
    );

    const rawSatisfaction = clamp(
      4.3 - supportTickets90d * 0.34 + (tenureMonths > 18 ? 0.25 : -0.15) + rng.normal(0, 0.55),
      1.0,
      5.0
    );
    const satisfactionScore = rng.next() < 0.07 ? null : round(rawSatisfaction, 1);

    const rawSessionMin = clamp(12 + loginDays30d * 1.35 + rng.normal(0, 8), 3, 95);
    const avgSessionMinutes = rng.next() < 0.05 ? null : round(rawSessionMin, 1);

    const latePayments6m = Math.round(
      clamp((contractType === 'Monthly' ? 0.8 : 0.25) + Math.abs(rng.normal(0, 0.95)), 0, 5)
    );
    const autoPayEnabled = rng.next() < (contractType === 'Annual' ? 0.82 : 0.52) ? 1 : 0;

    // Ground-truth behavioral churn signal (includes nonlinear interactions)
    const usageDrop = Math.max(0, usagePrev60dAvg - loginDays30d);
    const effectiveSat = satisfactionScore ?? rawSatisfaction;
    let logit = -3.75;
    logit += contractType === 'Monthly' ? 0.95 : contractType === 'Quarterly' ? 0.25 : -0.95;
    logit += planTier === 'Basic' ? 0.25 : planTier === 'Enterprise' ? -0.25 : 0;
    logit += region === 'East' ? 0.15 : region === 'South' ? -0.1 : 0;
    logit += tenureMonths < 6 ? 0.95 : tenureMonths > 24 ? -0.75 : 0;
    logit += supportTickets90d >= 4 ? 1.15 : supportTickets90d * 0.16;
    logit += (3.1 - effectiveSat) * 0.65;
    logit += usageDrop * 0.18;
    logit += daysSinceLastLogin > 14 ? 0.85 : daysSinceLastLogin * 0.025;
    logit += latePayments6m * 0.38;
    logit += autoPayEnabled === 0 ? 0.3 : -0.25;
    // Nonlinear interaction: high friction + short tenure + usage collapse
    if (supportTickets90d >= 3 && effectiveSat < 3.0 && tenureMonths <= 12) {
      logit += 1.1;
    }
    if (usageDrop >= 6 && daysSinceLastLogin >= 12) {
      logit += 0.85;
    }
    logit += rng.normal(0, 0.3);

    const churn = rng.next() < sigmoid(logit) ? 1 : 0;
    // Target leakage trap column (unavailable at prediction time)
    const postChurnExitSurvey = churn === 1 ? (rng.next() < 0.94 ? 1 : 0) : rng.next() < 0.02 ? 1 : 0;

    cleanCustomers.push({
      customer_id: customerId,
      region,
      plan_tier: planTier,
      contract_type: contractType,
      tenure_months: tenureMonths,
      monthly_spend: monthlySpend,
      avg_session_minutes: avgSessionMinutes,
      login_days_30d: loginDays30d,
      usage_prev_60d_avg: usagePrev60dAvg,
      days_since_last_login: daysSinceLastLogin,
      support_tickets_90d: supportTickets90d,
      satisfaction_score: satisfactionScore,
      late_payments_6m: latePayments6m,
      auto_pay_enabled: autoPayEnabled,
      post_churn_exit_survey: postChurnExitSurvey,
      churn,
    });
  }

  // Inject deterministic duplicate records to demonstrate cleaning in EDA
  const rawRecords = [...cleanCustomers];
  const dupStep = Math.max(1, Math.floor(count / 12));
  for (let d = 0; d < 12; d += 1) {
    const src = cleanCustomers[(d * dupStep) % cleanCustomers.length];
    if (src) rawRecords.push({ ...src });
  }

  return rawRecords;
}

function pearsonCorrelation(xs, ys) {
  const n = xs.length;
  if (n < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  return den === 0 ? 0 : num / den;
}

/**
 * Deduplicates raw rows, computes EDA summary, missingness, outlier stats,
 * segment churn rates, and leakage audit.
 */
function cleanAndProfileDataset(rawRecords) {
  const seen = new Set();
  const deduped = [];
  let duplicatesRemoved = 0;

  for (const row of rawRecords) {
    if (!row || !row.customer_id) continue;
    if (seen.has(row.customer_id)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(row.customer_id);
    deduped.push({ ...row });
  }

  // Outlier audit on monthly_spend using IQR (upper bound reported; winsorization handled in train-fitted pipeline)
  const spends = deduped.map((r) => r.monthly_spend).sort((a, b) => a - b);
  const q1 = spends[Math.floor(spends.length * 0.25)];
  const q3 = spends[Math.floor(spends.length * 0.75)];
  const upperFence = q3 + 1.5 * (q3 - q1);
  const outlierCount = deduped.filter((r) => r.monthly_spend > upperFence).length;

  const missingFields = ['satisfaction_score', 'avg_session_minutes'];
  const missingSummary = missingFields.map((field) => {
    const count = deduped.filter((r) => r[field] === null || r[field] === undefined || Number.isNaN(r[field])).length;
    return {
      field,
      missingCount: count,
      missingRate: round((count / deduped.length) * 100, 2),
      strategy: 'Median imputation (fitted on training split only)',
    };
  });

  const churnCount = deduped.filter((r) => r.churn === 1).length;
  const totalRevenue = deduped.reduce((acc, r) => acc + r.monthly_spend, 0);
  const churnedRevenue = deduped
    .filter((r) => r.churn === 1)
    .reduce((acc, r) => acc + r.monthly_spend, 0);

  const segmentBreakdown = (key) => {
    const map = new Map();
    for (const row of deduped) {
      const val = row[key];
      if (!map.has(val)) map.set(val, { segment: val, total: 0, churned: 0, avgSpend: 0 });
      const entry = map.get(val);
      entry.total += 1;
      entry.churned += row.churn;
      entry.avgSpend += row.monthly_spend;
    }
    return Array.from(map.values()).map((e) => ({
      segment: e.segment,
      total: e.total,
      churned: e.churned,
      churnRate: round((e.churned / e.total) * 100, 1),
      avgSpend: round(e.avgSpend / e.total, 0),
    }));
  };

  const numericCols = [
    'tenure_months',
    'monthly_spend',
    'login_days_30d',
    'days_since_last_login',
    'support_tickets_90d',
    'satisfaction_score',
    'late_payments_6m',
    'auto_pay_enabled',
    'post_churn_exit_survey',
  ];

  const correlations = numericCols
    .map((col) => {
      const pairs = deduped
        .filter((r) => r[col] !== null && r[col] !== undefined)
        .map((r) => [r[col], r.churn]);
      const corr = pearsonCorrelation(
        pairs.map((p) => p[0]),
        pairs.map((p) => p[1])
      );
      return {
        feature: col,
        correlation: round(corr, 3),
        leakageBlocked: col === 'post_churn_exit_survey',
      };
    })
    .sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));

  const dataQuality = {
    rawRows: rawRecords.length,
    cleanRows: deduped.length,
    duplicatesRemoved,
    spendUpperFenceIqr: round(upperFence, 2),
    outliersDetected: outlierCount,
    churnCount,
    retainedCount: deduped.length - churnCount,
    churnRatePct: round((churnCount / deduped.length) * 100, 2),
    monthlyRevenueTotal: round(totalRevenue, 0),
    monthlyRevenueChurned: round(churnedRevenue, 0),
    missingSummary,
    leakageAudit: [
      {
        feature: 'post_churn_exit_survey',
        status: 'BLOCKED',
        reason: 'Captured post-cancellation; unavailable at prediction time (leakage risk).',
      },
    ],
  };

  const eda = {
    byRegion: segmentBreakdown('region'),
    byPlan: segmentBreakdown('plan_tier'),
    byContract: segmentBreakdown('contract_type'),
    correlations,
  };

  return { customers: deduped, dataQuality, eda };
}

module.exports = {
  REGIONS,
  PLANS,
  CONTRACTS,
  generateIntelliServeDataset,
  cleanAndProfileDataset,
  round,
};
