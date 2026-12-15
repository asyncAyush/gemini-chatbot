export default function GovernanceTab({ governance, driftScenario, onScenarioChange }) {
  if (!governance) return null
  const { registry, fairness, validationGates, drift, globalImportance, governanceControls } = governance

  return (
    <div className="tab-stack">
      <div className="grid-2">
        <div className="panel">
          <div className="panel-head">
            <h3>Global Feature Importance ({registry.modelVersion})</h3>
          </div>
          <div className="bar-list">
            {globalImportance.slice(0, 8).map((f) => (
              <div key={f.feature} className="bar-row">
                <div className="bar-meta">
                  <span className="bar-label">{f.label}</span>
                  <span className="bar-val">
                    {Math.round(f.importance * 100)}%
                    {f.direction ? ` (${f.direction === 'increases_risk' ? '+risk' : '-risk'})` : ''}
                  </span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill fill-purple" style={{ width: `${Math.min(100, f.importance * 420)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Deployment Validation Gates</h3>
            <span className="badge badge-info">Schema {registry.schemaHash}</span>
          </div>
          <div className="gate-list">
            {validationGates.map((g) => (
              <div key={g.gate} className="gate-item">
                <div>
                  <strong>{g.gate}</strong>
                  <div className="cell-sub">{g.detail}</div>
                </div>
                <span className={`badge ${g.passed ? 'badge-pass' : 'badge-warn'}`}>
                  {g.passed ? 'PASS' : 'REVIEW'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-head">
            <h3>Subgroup Fairness & Error-Rate Parity</h3>
          </div>
          {[fairness.byRegion, fairness.byPlan].map((audit) => (
            <div key={audit.dimension} style={{ marginBottom: 14 }}>
              <div className="subhead-row">
                <h4 className="subhead">Slice: {audit.dimension}</h4>
                <span className={`badge ${audit.status === 'PASS' ? 'badge-pass' : 'badge-warn'}`}>
                  {audit.status} (Max TPR gap: {audit.maxTprGap}, FPR gap: {audit.maxFprGap})
                </span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Group</th>
                      <th>N</th>
                      <th>Actual Churn</th>
                      <th>Flagged</th>
                      <th>Recall (TPR)</th>
                      <th>FPR</th>
                      <th>AUC</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.groups.map((g) => (
                      <tr key={g.group}>
                        <td>{g.group}</td>
                        <td>{g.count}</td>
                        <td>{g.actualChurnPct}%</td>
                        <td>{g.flaggedPct}%</td>
                        <td>{g.tprRecall}</td>
                        <td>{g.fpr}</td>
                        <td>{g.rocAuc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Production Drift Monitor (PSI Simulator)</h3>
            <span
              className={`badge ${
                drift.overallStatus === 'HEALTHY'
                  ? 'badge-pass'
                  : drift.overallStatus === 'WATCH'
                    ? 'badge-warn'
                    : 'badge-danger'
              }`}
            >
              {drift.overallStatus} (Max PSI {drift.maxPsi})
            </span>
          </div>

          <div className="band-strip" style={{ marginBottom: 12 }}>
            {[
              { id: 'normal', label: 'Normal Traffic' },
              { id: 'engagement_drop', label: 'Simulate Engagement Drop' },
              { id: 'support_spike', label: 'Simulate Support Spike' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                className={`band-btn ${driftScenario === s.id ? 'band-active' : ''}`}
                onClick={() => onScenarioChange(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Train Mean</th>
                  <th>Live Mean</th>
                  <th>PSI</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {drift.features.map((f) => (
                  <tr key={f.feature}>
                    <td>{f.label}</td>
                    <td>{f.meanBaseline}</td>
                    <td>{f.meanCurrent}</td>
                    <td><strong>{f.psi}</strong></td>
                    <td>
                      <span
                        className={`badge ${
                          f.severity === 'OK' ? 'badge-pass' : f.severity === 'WATCH' ? 'badge-warn' : 'badge-danger'
                        }`}
                      >
                        {f.severity}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="cell-sub" style={{ marginTop: 10 }}>{drift.retrainingPolicy}</p>

          <h4 className="subhead" style={{ marginTop: 14 }}>Registry & Governance Controls</h4>
          <div className="exp-list">
            {governanceControls.map((c) => (
              <div key={c.control} className="exp-item">
                <strong>{c.control}</strong>
                <span>{c.detail}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
