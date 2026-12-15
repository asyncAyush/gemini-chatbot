const test = require('node:test');
const assert = require('node:assert/strict');
const { ChurnPlatformEngine } = require('../src/ml/engine');
const { generateIntelliServeDataset, cleanAndProfileDataset } = require('../src/ml/dataset');
const { stratifiedSplit } = require('../src/ml/pipeline');

test('dataset cleaning removes duplicates and flags target leakage', () => {
  const raw = generateIntelliServeDataset(400, 42);
  const { customers, dataQuality } = cleanAndProfileDataset(raw);
  assert.equal(dataQuality.rawRows, 412);
  assert.equal(dataQuality.duplicatesRemoved, 12);
  assert.equal(customers.length, 400);
  assert.equal(dataQuality.leakageAudit[0].feature, 'post_churn_exit_survey');
  assert.equal(dataQuality.leakageAudit[0].status, 'BLOCKED');
});

test('stratified split produces disjoint train, val, and test cohorts', () => {
  const raw = generateIntelliServeDataset(400, 42);
  const { customers } = cleanAndProfileDataset(raw);
  const split = stratifiedSplit(customers, 42);

  const trainIds = new Set(split.train.map((r) => r.customer_id));
  const valIds = new Set(split.val.map((r) => r.customer_id));
  const testIds = new Set(split.test.map((r) => r.customer_id));

  assert.equal(trainIds.size + valIds.size + testIds.size, customers.length);
  for (const id of valIds) assert.equal(trainIds.has(id), false);
  for (const id of testIds) {
    assert.equal(trainIds.has(id), false);
    assert.equal(valIds.has(id), false);
  }
});

test('ML pipeline excludes leakage feature, beats baseline, and scores live customers', () => {
  const engine = new ChurnPlatformEngine();
  const state = engine.state;

  assert.equal(state.preprocessor.featureNames.includes('post_churn_exit_survey'), false);

  const baseline = state.modelSummaries.find((m) => m.id === 'rule_baseline');
  const logReg = state.modelSummaries.find((m) => m.id === 'logistic_regression');
  const rf = state.modelSummaries.find((m) => m.id === 'random_forest');

  assert.ok(logReg.test.rocAuc > baseline.test.rocAuc);
  assert.ok(rf.test.rocAuc > baseline.test.rocAuc);

  const highRiskPred = engine.scoreCustomer({
    region: 'East',
    plan_tier: 'Basic',
    contract_type: 'Monthly',
    tenure_months: 2,
    monthly_spend: 699,
    login_days_30d: 2,
    usage_prev_60d_avg: 18,
    days_since_last_login: 25,
    support_tickets_90d: 6,
    satisfaction_score: 1.5,
    late_payments_6m: 3,
    auto_pay_enabled: 0,
  });

  assert.ok(highRiskPred.churnProbability >= 0.7);
  assert.equal(highRiskPred.riskBand, 'Critical');
  assert.ok(highRiskPred.localDrivers.length > 0);
});

test('drift detector flags engagement drop and support spike scenarios', () => {
  const engine = new ChurnPlatformEngine();
  const normalDrift = engine.getGovernance('normal').drift;
  const engDrift = engine.getGovernance('engagement_drop').drift;
  const supDrift = engine.getGovernance('support_spike').drift;

  assert.equal(normalDrift.overallStatus, 'HEALTHY');
  assert.ok(engDrift.maxPsi > normalDrift.maxPsi);
  assert.equal(supDrift.overallStatus, 'RETRAIN_TRIGGERED');
});
