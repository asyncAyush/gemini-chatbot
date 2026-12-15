const crypto = require('crypto');
const {
  generateIntelliServeDataset,
  cleanAndProfileDataset,
  round,
} = require('./dataset');
const {
  stratifiedSplit,
  createStratifiedFolds,
  buildPreprocessor,
} = require('./pipeline');
const {
  trainBaselineModel,
  trainLogisticRegression,
  trainRandomForest,
} = require('./models');
const {
  computeMetrics,
  computeRocCurve,
  computeCalibrationCurve,
  computeLiftDeciles,
  computeThresholdSweep,
} = require('./metrics');
const {
  assignDecisionSupport,
  computeFairnessAudit,
  computeDriftReport,
  evaluateValidationGates,
} = require('./governance');

function meanStd(values) {
  const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
  const variance =
    values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / Math.max(1, values.length);
  return { mean: round(mean, 3), std: round(Math.sqrt(variance), 3) };
}

class ChurnPlatformEngine {
  constructor() {
    this.experiments = [];
    this.state = null;
    this.runExperiment({
      seed: 42,
      activeModelId: 'logistic_regression',
      threshold: 0.5,
      classWeightMode: 'balanced',
      nTrees: 45,
      maxDepth: 5,
      l2: 0.015,
    });
  }

  runExperiment(params = {}) {
    const config = {
      seed: Number(params.seed) || 42,
      activeModelId: params.activeModelId || 'logistic_regression',
      threshold: Math.min(0.85, Math.max(0.15, Number(params.threshold) || 0.5)),
      classWeightMode: params.classWeightMode === 'none' ? 'none' : 'balanced',
      nTrees: Math.min(70, Math.max(10, Number(params.nTrees) || 45)),
      maxDepth: Math.min(6, Math.max(2, Number(params.maxDepth) || 5)),
      l2: Math.min(0.2, Math.max(0.001, Number(params.l2) || 0.015)),
    };

    const raw = generateIntelliServeDataset(1600, config.seed);
    const { customers, dataQuality, eda } = cleanAndProfileDataset(raw);
    const split = stratifiedSplit(customers, config.seed);

    const preprocessor = buildPreprocessor(split.train);
    const trainRecords = preprocessor.transformDataset(split.train);
    const valRecords = preprocessor.transformDataset(split.val);
    const testRecords = preprocessor.transformDataset(split.test);
    const allRecords = preprocessor.transformDataset(customers);

    const yTrain = trainRecords.map((r) => r.y);
    const yVal = valRecords.map((r) => r.y);
    const yTest = testRecords.map((r) => r.y);

    // Train candidate models
    const baseline = trainBaselineModel();
    const logReg = trainLogisticRegression(
      trainRecords,
      preprocessor.featureNames,
      preprocessor.featureLabels,
      { l2: config.l2, classWeightMode: config.classWeightMode }
    );
    const randomForest = trainRandomForest(
      trainRecords,
      preprocessor.featureNames,
      preprocessor.featureLabels,
      {
        nTrees: config.nTrees,
        maxDepth: config.maxDepth,
        seed: config.seed,
        classWeightMode: config.classWeightMode,
      }
    );

    const candidates = [baseline, logReg, randomForest];

    // Stratified 5-Fold CV on Train+Val for Logistic Regression & Random Forest
    const cvRows = [...split.train, ...split.val];
    const folds = createStratifiedFolds(cvRows, 5, config.seed);
    const cvStats = {
      rule_baseline: { rocAuc: [], f1: [] },
      logistic_regression: { rocAuc: [], f1: [] },
      random_forest: { rocAuc: [], f1: [] },
    };

    for (let f = 0; f < folds.length; f += 1) {
      const valFoldRows = folds[f];
      const trainFoldRows = folds.flatMap((rows, idx) => (idx === f ? [] : rows));
      const foldPrep = buildPreprocessor(trainFoldRows);
      const foldTrain = foldPrep.transformDataset(trainFoldRows);
      const foldVal = foldPrep.transformDataset(valFoldRows);
      const yFoldVal = foldVal.map((r) => r.y);

      const mBase = trainBaselineModel();
      const mLog = trainLogisticRegression(foldTrain, foldPrep.featureNames, foldPrep.featureLabels, {
        l2: config.l2,
        classWeightMode: config.classWeightMode,
      });
      const mRf = trainRandomForest(foldTrain, foldPrep.featureNames, foldPrep.featureLabels, {
        nTrees: config.nTrees,
        maxDepth: config.maxDepth,
        seed: config.seed + f,
        classWeightMode: config.classWeightMode,
      });

      for (const m of [mBase, mLog, mRf]) {
        const probs = m.predictProbaBatch(foldVal);
        const metrics = computeMetrics(yFoldVal, probs, config.threshold);
        cvStats[m.id].rocAuc.push(metrics.rocAuc);
        cvStats[m.id].f1.push(metrics.f1);
      }
    }

    const modelSummaries = candidates.map((model) => {
      const pTrain = model.predictProbaBatch(trainRecords);
      const pVal = model.predictProbaBatch(valRecords);
      const pTest = model.predictProbaBatch(testRecords);

      const trainMetrics = computeMetrics(yTrain, pTrain, config.threshold);
      const valMetrics = computeMetrics(yVal, pVal, config.threshold);
      const testMetrics = computeMetrics(yTest, pTest, config.threshold);
      const cvRoc = meanStd(cvStats[model.id].rocAuc);
      const cvF1 = meanStd(cvStats[model.id].f1);

      return {
        id: model.id,
        name: model.name,
        family: model.family,
        train: trainMetrics,
        validation: valMetrics,
        test: testMetrics,
        cv5Fold: {
          rocAucMean: cvRoc.mean,
          rocAucStd: cvRoc.std,
          f1Mean: cvF1.mean,
          f1Std: cvF1.std,
        },
        overfittingGap: round(trainMetrics.rocAuc - testMetrics.rocAuc, 3),
        rocCurve: computeRocCurve(yTest, pTest),
        calibrationCurve: computeCalibrationCurve(yTest, pTest),
        liftDeciles: computeLiftDeciles(yTest, pTest),
        thresholdSweep: computeThresholdSweep(yTest, pTest),
        featureImportance: model.getFeatureImportance(),
      };
    });

    const activeModel =
      candidates.find((m) => m.id === config.activeModelId) || randomForest;
    const activeSummary =
      modelSummaries.find((m) => m.id === activeModel.id) || modelSummaries[2];
    const baselineSummary = modelSummaries[0];

    const pTestActive = activeModel.predictProbaBatch(testRecords);
    const fairness = computeFairnessAudit(testRecords, pTestActive, config.threshold);
    const validationGates = evaluateValidationGates({
      baselineTest: baselineSummary.test,
      bestModelTrain: activeSummary.train,
      bestModelTest: activeSummary.test,
      fairness,
    });

    // Score all customers with active model for Decision Support Queue
    const scoredCustomers = allRecords
      .map((rec) => {
        const prob = round(activeModel.predictProbaSingle(rec), 3);
        const localDrivers = activeModel.explainRecord(rec);
        const decision = assignDecisionSupport(rec.customer, prob, localDrivers, config.threshold);
        return {
          ...rec.customer,
          churnProbability: prob,
          localDrivers,
          ...decision,
        };
      })
      .sort((a, b) => b.churnProbability - a.churnProbability);

    const schemaHash = crypto
      .createHash('sha256')
      .update(preprocessor.featureNames.join(','))
      .digest('hex')
      .slice(0, 12);

    const experimentId = `EXP-${String(this.experiments.length + 1).padStart(3, '0')}`;
    const experimentRecord = {
      experimentId,
      modelVersion: `v1.${this.experiments.length}`,
      timestamp: new Date().toISOString(),
      activeModelId: activeModel.id,
      activeModelName: activeModel.name,
      config,
      schemaHash,
      testRocAuc: activeSummary.test.rocAuc,
      testF1: activeSummary.test.f1,
      testRecall: activeSummary.test.recall,
      testPrecision: activeSummary.test.precision,
      expectedNetValue: activeSummary.test.expectedNetValue,
      gatesPassed: validationGates.every((g) => g.passed),
    };
    this.experiments.unshift(experimentRecord);
    if (this.experiments.length > 10) this.experiments.pop();

    this.state = {
      config,
      dataQuality,
      eda,
      splits: {
        trainCount: split.train.length,
        valCount: split.val.length,
        testCount: split.test.length,
      },
      preprocessor,
      trainRecords,
      testRecords,
      activeModel,
      modelSummaries,
      activeSummary,
      fairness,
      validationGates,
      scoredCustomers,
      registry: {
        projectId: 'MCA-AIML-PREDICT-001',
        client: 'IntelliServe India',
        activeExperimentId: experimentId,
        modelVersion: experimentRecord.modelVersion,
        rollbackVersion: this.experiments[1]?.modelVersion || 'rule_baseline (v0.9)',
        schemaHash,
        featureCount: preprocessor.featureNames.length,
        owner: 'IntelliServe AI/ML Governance Lead',
      },
    };

    return this.state;
  }

  getOverview() {
    const s = this.state;
    const criticalOrHigh = s.scoredCustomers.filter(
      (c) => c.riskBand === 'Critical' || c.riskBand === 'High'
    );
    const totalValueAtRisk = criticalOrHigh.reduce((acc, c) => acc + c.expectedValueAtRisk, 0);

    return {
      project: {
        id: 'MCA-AIML-PREDICT-001',
        title: 'AI-Powered Customer Churn Prediction and Intelligent Decision Support Platform',
        client: 'IntelliServe India',
        activeModelName: s.activeSummary.name,
        modelVersion: s.registry.modelVersion,
        threshold: s.config.threshold,
      },
      kpis: {
        cleanCustomers: s.dataQuality.cleanRows,
        churnRatePct: s.dataQuality.churnRatePct,
        bestTestRocAuc: s.activeSummary.test.rocAuc,
        bestTestF1: s.activeSummary.test.f1,
        bestTestRecall: s.activeSummary.test.recall,
        highRiskCount: criticalOrHigh.length,
        expectedValueAtRisk: totalValueAtRisk,
        expectedNetValueTest: s.activeSummary.test.expectedNetValue,
      },
      dataQuality: s.dataQuality,
      eda: s.eda,
      splits: s.splits,
      engineeredFeatures: [
        {
          name: 'usage_trend_ratio',
          formula: 'login_days_30d / max(1, usage_prev_60d_avg)',
          purpose: 'Captures recent engagement decay relative to customer historical baseline.',
        },
        {
          name: 'service_friction_score',
          formula: '(support_tickets_90d * (5.5 - satisfaction_score)) / log1p(tenure_months)',
          purpose: 'Combines ticket volume, dissatisfaction, and early-tenure fragility.',
        },
        {
          name: 'value_per_tenure',
          formula: 'monthly_spend / log1p(tenure_months)',
          purpose: 'Measures spend intensity relative to customer lifecycle maturity.',
        },
        {
          name: 'payment_risk_index',
          formula: 'late_payments_6m / max(1, tenure_months / 6)',
          purpose: 'Normalizes payment delinquency frequency by account age.',
        },
      ],
    };
  }

  getModelsReport() {
    const s = this.state;
    return {
      config: s.config,
      splits: s.splits,
      models: s.modelSummaries,
      activeModelId: s.activeSummary.id,
      experiments: this.experiments,
    };
  }

  getCustomers({ band, region, search, limit = 50 } = {}) {
    let rows = this.state.scoredCustomers;
    if (band && band !== 'All') {
      rows = rows.filter((r) => r.riskBand === band);
    }
    if (region && region !== 'All') {
      rows = rows.filter((r) => r.region === region);
    }
    if (search) {
      const q = String(search).toLowerCase().trim();
      rows = rows.filter(
        (r) =>
          r.customer_id.toLowerCase().includes(q) ||
          r.plan_tier.toLowerCase().includes(q) ||
          r.playbook.toLowerCase().includes(q)
      );
    }

    const countsByBand = {
      Critical: this.state.scoredCustomers.filter((r) => r.riskBand === 'Critical').length,
      High: this.state.scoredCustomers.filter((r) => r.riskBand === 'High').length,
      Medium: this.state.scoredCustomers.filter((r) => r.riskBand === 'Medium').length,
      Low: this.state.scoredCustomers.filter((r) => r.riskBand === 'Low').length,
    };

    return {
      totalMatching: rows.length,
      countsByBand,
      customers: rows.slice(0, Math.min(200, Number(limit) || 50)),
    };
  }

  scoreCustomer(payload = {}) {
    const s = this.state;
    const input = {
      customer_id: payload.customer_id || 'SIM-LIVE-001',
      region: payload.region || 'North',
      plan_tier: payload.plan_tier || 'Standard',
      contract_type: payload.contract_type || 'Monthly',
      tenure_months: Number(payload.tenure_months ?? 5),
      monthly_spend: Number(payload.monthly_spend ?? 1299),
      avg_session_minutes:
        payload.avg_session_minutes === '' || payload.avg_session_minutes === null
          ? null
          : Number(payload.avg_session_minutes ?? 22),
      login_days_30d: Number(payload.login_days_30d ?? 6),
      usage_prev_60d_avg: Number(payload.usage_prev_60d_avg ?? 16),
      days_since_last_login: Number(payload.days_since_last_login ?? 18),
      support_tickets_90d: Number(payload.support_tickets_90d ?? 4),
      satisfaction_score:
        payload.satisfaction_score === '' || payload.satisfaction_score === null
          ? null
          : Number(payload.satisfaction_score ?? 2.3),
      late_payments_6m: Number(payload.late_payments_6m ?? 2),
      auto_pay_enabled: Number(payload.auto_pay_enabled ?? 0),
    };

    const { raw, scaled } = s.preprocessor.transformRow(input);
    const record = { customer: input, raw, x: scaled, y: 0 };
    const prob = round(s.activeModel.predictProbaSingle(record), 3);
    const localDrivers = s.activeModel.explainRecord(record);
    const decision = assignDecisionSupport(input, prob, localDrivers, s.config.threshold);

    return {
      customer: input,
      modelUsed: s.activeSummary.name,
      modelVersion: s.registry.modelVersion,
      threshold: s.config.threshold,
      churnProbability: prob,
      localDrivers,
      ...decision,
    };
  }

  getGovernance(scenario = 'normal') {
    const s = this.state;
    const validScenario = ['normal', 'engagement_drop', 'support_spike'].includes(scenario)
      ? scenario
      : 'normal';

    return {
      registry: s.registry,
      fairness: s.fairness,
      validationGates: s.validationGates,
      drift: computeDriftReport(s.trainRecords, s.testRecords, validScenario),
      globalImportance: s.activeSummary.featureImportance,
      governanceControls: [
        { control: 'Model Ownership & Approval', detail: 'Data Science + Retention Ops dual sign-off before threshold/model promotion.' },
        { control: 'Access & Privacy Controls', detail: 'PII excluded; customer IDs pseudonymized; role-based access to retention CRM actions.' },
        { control: 'Human-in-the-Loop Oversight', detail: 'Model prioritizes accounts for specialist review; zero automated service cancellation or price hikes.' },
        { control: 'Rollback & Incident Plan', detail: `Instant fallback to ${s.registry.rollbackVersion} if PSI >= 0.25 or precision degrades.` },
      ],
    };
  }

  getWorkbookSummary() {
    const s = this.state;
    const baseline = s.modelSummaries[0];
    const logReg = s.modelSummaries[1];
    const rf = s.modelSummaries[2];
    const topDrivers = s.activeSummary.featureImportance.slice(0, 5);

    return {
      projectOverview: {
        title: 'AI-Powered Customer Churn Prediction and Intelligent Decision Support Platform',
        client: 'IntelliServe India',
        projectId: 'MCA-AIML-PREDICT-001',
        targetVariable: 'Binary churn (1 = customer cancels/non-renews within 30-day prediction horizon, 0 = retained)',
        measurableOutcomes: [
          `Predictive: Test ROC-AUC ${s.activeSummary.test.rocAuc} and Recall ${s.activeSummary.test.recall} (beating baseline ROC-AUC ${baseline.test.rocAuc}).`,
          `Calibration & Generalization: Test Brier ${s.activeSummary.test.brierScore}; Train-Test AUC gap ${s.activeSummary.overfittingGap}.`,
          `Business Utility: Projected Net Retention Value INR ${s.activeSummary.test.expectedNetValue.toLocaleString()} on test cohort.`,
        ],
      },
      modelComparisonSummary: {
        baseline: baseline.test,
        logisticRegression: logReg.test,
        randomForest: rf.test,
      },
      topDrivers,
      finalRecommendations: [
        {
          priority: 1,
          finding: `${topDrivers[0]?.label || 'Service friction'} and ${topDrivers[1]?.label || 'engagement decay'} are top predictors of churn.`,
          recommendation: 'Deploy Priority CS Escalation for Critical-risk (>= 0.70) customers within 24 hours.',
          expectedKpiImpact: `Targets top-decile lift ${s.activeSummary.liftDeciles[0]?.lift}x over baseline churn rate.`,
        },
        {
          priority: 2,
          finding: 'Monthly contract and early-tenure accounts show elevated churn compared to Annual contracts.',
          recommendation: 'Offer loyalty lock-in incentives & guided onboarding calls during first 90 days.',
          expectedKpiImpact: `Supports net test cohort value of INR ${s.activeSummary.test.expectedNetValue.toLocaleString()}.`,
        },
        {
          priority: 3,
          finding: 'Post-launch behavioral shifts can degrade static models over time.',
          recommendation: 'Monitor feature PSI continuously and trigger retraining + shadow validation when PSI >= 0.25.',
          expectedKpiImpact: 'Maintains recall stability and prevents silent calibration decay.',
        },
      ],
    };
  }

  getCopilotContext(selectedCustomerId) {
    const s = this.state;
    const top3Drivers = s.activeSummary.featureImportance
      .slice(0, 4)
      .map((d) => `${d.label} (${Math.round(d.importance * 100)}%)`)
      .join(', ');

    const baseline = s.modelSummaries[0];
    const logReg = s.modelSummaries[1];
    const rf = s.modelSummaries[2];

    let customerNote = '';
    if (selectedCustomerId) {
      const found = s.scoredCustomers.find((c) => c.customer_id === selectedCustomerId);
      if (found) {
        customerNote = `\nSelected Customer (${found.customer_id}): Region=${found.region}, Plan=${found.plan_tier}, Contract=${found.contract_type}, Tenure=${found.tenure_months}m, Spend=INR ${found.monthly_spend}, ChurnProb=${Math.round(found.churnProbability * 100)}%, RiskBand=${found.riskBand}, Playbook="${found.playbook}", TopDrivers=${found.localDrivers.slice(0, 3).map((d) => `${d.label} (${d.contribution >= 0 ? '+' : ''}${d.contribution})`).join('; ')}.`;
      }
    }

    return `You are the Intelligent Decision-Support Copilot for IntelliServe India's Customer Churn Prediction Platform (Project ID: MCA-AIML-PREDICT-001).
Use ONLY these live platform metrics when referencing project results:
- Dataset: ${s.dataQuality.cleanRows} clean customers (${s.dataQuality.duplicatesRemoved} duplicates removed, ${s.dataQuality.churnRatePct}% churn rate, leakage column post_churn_exit_survey blocked).
- Split: Train ${s.splits.trainCount} / Val ${s.splits.valCount} / Untouched Test ${s.splits.testCount}; 5-Fold Stratified CV.
- Baseline Test: ROC-AUC=${baseline.test.rocAuc}, F1=${baseline.test.f1}, Recall=${baseline.test.recall}.
- L2 Logistic Regression Test: ROC-AUC=${logReg.test.rocAuc}, F1=${logReg.test.f1}, Recall=${logReg.test.recall}, Precision=${logReg.test.precision}.
- Class-Weighted Random Forest Test: ROC-AUC=${rf.test.rocAuc}, F1=${rf.test.f1}, Recall=${rf.test.recall}, Precision=${rf.test.precision}.
- Active Model: ${s.activeSummary.name} (${s.registry.modelVersion}) at threshold ${s.config.threshold}, Test Net Value=INR ${s.activeSummary.test.expectedNetValue}.
- Top Global Drivers: ${top3Drivers}.
- Fairness Parity: Region=${s.fairness.byRegion.status} (TPR gap ${s.fairness.byRegion.maxTprGap}), Plan=${s.fairness.byPlan.status} (TPR gap ${s.fairness.byPlan.maxTprGap}).${customerNote}
Keep advice actionable, non-punitive (human-in-the-loop retention outreach), and concise.`;
  }
}

const churnEngine = new ChurnPlatformEngine();

module.exports = { churnEngine, ChurnPlatformEngine };
