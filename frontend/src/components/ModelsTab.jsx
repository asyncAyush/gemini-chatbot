import { useState } from 'react'

function RocChart({ models }) {
  const colors = {
    rule_baseline: '#94a3b8',
    logistic_regression: '#38bdf8',
    random_forest: '#a78bfa',
  }

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Test ROC Curves</h3>
        <div className="legend-row">
          {models.map((m) => (
            <span key={m.id} className="legend-item">
              <i style={{ background: colors[m.id] }} />
              {m.name} ({m.test.rocAuc})
            </span>
          ))}
        </div>
      </div>
      <svg viewBox="0 0 320 220" className="chart-svg" role="img" aria-label="ROC Curves">
        <rect x="36" y="12" width="268" height="176" fill="rgba(15,23,42,0.55)" stroke="rgba(148,163,184,0.2)" />
        <line x1="36" y1="188" x2="304" y2="12" stroke="rgba(148,163,184,0.35)" strokeDasharray="4 4" />
        {models.map((m) => {
          const pts = m.rocCurve
            .map((p) => `${36 + p.fpr * 268},${188 - p.tpr * 176}`)
            .join(' ')
          return (
            <polyline
              key={m.id}
              fill="none"
              stroke={colors[m.id]}
              strokeWidth="2.4"
              points={pts}
            />
          )
        })}
        <text x="170" y="210" textAnchor="middle" className="axis-text">
          False Positive Rate (1 - Specificity)
        </text>
        <text x="14" y="100" textAnchor="middle" transform="rotate(-90 14 100)" className="axis-text">
          True Positive Rate (Recall)
        </text>
      </svg>
    </div>
  )
}

export default function ModelsTab({ modelsReport, onRetrain, retraining }) {
  const [selectedModelId, setSelectedModelId] = useState(modelsReport?.activeModelId || 'logistic_regression')
  const [threshold, setThreshold] = useState(modelsReport?.config?.threshold || 0.5)
  const [classWeightMode, setClassWeightMode] = useState(modelsReport?.config?.classWeightMode || 'balanced')
  const [seed, setSeed] = useState(modelsReport?.config?.seed || 42)

  if (!modelsReport) return null
  const { models, experiments } = modelsReport
  const active = models.find((m) => m.id === modelsReport.activeModelId) || models[1]
  const cm = active.test.confusionMatrix

  const handleApply = (e) => {
    e.preventDefault()
    onRetrain({
      activeModelId: selectedModelId,
      threshold: Number(threshold),
      classWeightMode,
      seed: Number(seed),
    })
  }

  return (
    <div className="tab-stack">
      <form className="panel controls-bar" onSubmit={handleApply}>
        <div className="control-group">
          <label>Active Champion Model</label>
          <select value={selectedModelId} onChange={(e) => setSelectedModelId(e.target.value)}>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="control-group">
          <label>Decision Threshold: {Number(threshold).toFixed(2)}</label>
          <input
            type="range"
            min="0.2"
            max="0.8"
            step="0.05"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          />
        </div>

        <div className="control-group">
          <label>Imbalance Handling</label>
          <select value={classWeightMode} onChange={(e) => setClassWeightMode(e.target.value)}>
            <option value="balanced">Class Weights (Balanced)</option>
            <option value="none">Uniform Weights</option>
          </select>
        </div>

        <div className="control-group">
          <label>Random Seed</label>
          <input
            type="number"
            min="1"
            max="9999"
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
          />
        </div>

        <button type="submit" className="primary-btn" disabled={retraining}>
          {retraining ? 'Training...' : 'Run Experiment & Promote'}
        </button>
      </form>

      <div className="panel">
        <div className="panel-head">
          <h3>Model Comparison (Train vs 5-Fold CV vs Validation vs Untouched Test)</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Train AUC</th>
                <th>5-Fold CV AUC</th>
                <th>Val AUC</th>
                <th>Test AUC</th>
                <th>Test PR-AUC</th>
                <th>Precision</th>
                <th>Recall</th>
                <th>F1</th>
                <th>Brier</th>
                <th>Overfit Gap</th>
                <th>Test Net Value</th>
              </tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.id} className={m.id === modelsReport.activeModelId ? 'row-highlight' : ''}>
                  <td>
                    <strong>{m.name}</strong>
                    <div className="cell-sub">{m.family}</div>
                  </td>
                  <td>{m.train.rocAuc}</td>
                  <td>
                    {m.cv5Fold.rocAucMean} ± {m.cv5Fold.rocAucStd}
                  </td>
                  <td>{m.validation.rocAuc}</td>
                  <td><strong>{m.test.rocAuc}</strong></td>
                  <td>{m.test.prAuc}</td>
                  <td>{m.test.precision}</td>
                  <td>{m.test.recall}</td>
                  <td><strong>{m.test.f1}</strong></td>
                  <td>{m.test.brierScore}</td>
                  <td>{m.overfittingGap}</td>
                  <td>INR {m.test.expectedNetValue.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid-2">
        <RocChart models={models} />

        <div className="panel">
          <div className="panel-head">
            <h3>Confusion Matrix & Calibration ({active.name})</h3>
            <span className="badge badge-info">Threshold {active.test.threshold}</span>
          </div>
          <div className="cm-grid">
            <div className="cm-cell cm-tp">
              <span>True Positive (Caught Churn)</span>
              <strong>{cm.tp}</strong>
            </div>
            <div className="cm-cell cm-fp">
              <span>False Positive (False Alarm)</span>
              <strong>{cm.fp}</strong>
            </div>
            <div className="cm-cell cm-fn">
              <span>False Negative (Missed Churn)</span>
              <strong>{cm.fn}</strong>
            </div>
            <div className="cm-cell cm-tn">
              <span>True Negative (Retained)</span>
              <strong>{cm.tn}</strong>
            </div>
          </div>

          <h4 className="subhead">Probability Calibration Bins</h4>
          <div className="cal-list">
            {active.calibrationCurve.map((b) => (
              <div key={b.bin} className="cal-row">
                <span>{b.bin} (n={b.count})</span>
                <span>Pred {Math.round(b.avgProb * 100)}% vs Actual {Math.round(b.empiricalRate * 100)}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-head">
            <h3>Threshold Trade-off & Business Cost Sweep</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Threshold</th>
                  <th>Flagged %</th>
                  <th>Precision</th>
                  <th>Recall</th>
                  <th>F1</th>
                  <th>Net Value (INR)</th>
                </tr>
              </thead>
              <tbody>
                {active.thresholdSweep
                  .filter((r) => r.threshold >= 0.25 && r.threshold <= 0.75)
                  .map((r) => (
                    <tr
                      key={r.threshold}
                      className={Math.abs(r.threshold - active.test.threshold) < 0.01 ? 'row-highlight' : ''}
                    >
                      <td>{r.threshold.toFixed(2)}</td>
                      <td>{r.flaggedPct}% ({r.flaggedCount})</td>
                      <td>{r.precision}</td>
                      <td>{r.recall}</td>
                      <td>{r.f1}</td>
                      <td>{r.expectedNetValue.toLocaleString()}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Reproducible Experiment Log & Decile Lift</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Decile</th>
                  <th>Churn Rate</th>
                  <th>Lift</th>
                  <th>Cumulative Gain</th>
                </tr>
              </thead>
              <tbody>
                {active.liftDeciles.slice(0, 5).map((d) => (
                  <tr key={d.decile}>
                    <td>Top {d.decile * 10}%</td>
                    <td>{d.churnRatePct}%</td>
                    <td><strong>{d.lift}x</strong></td>
                    <td>{d.cumGainPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4 className="subhead">Recent Experiment Runs</h4>
          <div className="exp-list">
            {experiments.slice(0, 4).map((e) => (
              <div key={e.experimentId} className="exp-item">
                <code>{e.experimentId} ({e.modelVersion})</code>
                <span>
                  {e.activeModelName} · seed {e.config.seed} · AUC {e.testRocAuc} · F1 {e.testF1}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
