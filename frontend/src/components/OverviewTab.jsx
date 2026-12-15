function SegmentBars({ title, rows }) {
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>{title}</h3>
      </div>
      <div className="bar-list">
        {rows.map((row) => (
          <div key={row.segment} className="bar-row">
            <div className="bar-meta">
              <span className="bar-label">{row.segment}</span>
              <span className="bar-val">
                {row.churnRate}% churn ({row.churned}/{row.total})
              </span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{ width: `${Math.min(100, row.churnRate * 1.8)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function OverviewTab({ overview }) {
  if (!overview) return null
  const { kpis, dataQuality, eda, splits, engineeredFeatures } = overview

  return (
    <div className="tab-stack">
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Clean Customers</span>
          <strong className="kpi-value">{kpis.cleanCustomers.toLocaleString()}</strong>
          <span className="kpi-sub">
            {dataQuality.duplicatesRemoved} duplicates removed · {splits.trainCount}/{splits.valCount}/{splits.testCount} split
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Observed Churn Rate</span>
          <strong className="kpi-value">{kpis.churnRatePct}%</strong>
          <span className="kpi-sub">
            {dataQuality.churnCount} churned · {dataQuality.retainedCount} retained
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Champion Test ROC-AUC</span>
          <strong className="kpi-value accent-green">{kpis.bestTestRocAuc}</strong>
          <span className="kpi-sub">
            Test F1: {kpis.bestTestF1} · Recall: {kpis.bestTestRecall}
          </span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">6M Value at Risk (High/Crit)</span>
          <strong className="kpi-value accent-amber">
            INR {kpis.expectedValueAtRisk.toLocaleString()}
          </strong>
          <span className="kpi-sub">
            {kpis.highRiskCount} priority accounts · Test Net Value INR {kpis.expectedNetValueTest.toLocaleString()}
          </span>
        </div>
      </div>

      <div className="grid-3">
        <SegmentBars title="Churn Rate by Contract Type" rows={eda.byContract} />
        <SegmentBars title="Churn Rate by Plan Tier" rows={eda.byPlan} />
        <SegmentBars title="Churn Rate by Region" rows={eda.byRegion} />
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-head">
            <h3>Data Quality, Missingness & Leakage Audit</h3>
            <span className="badge badge-pass">Leakage Guard Active</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Issue / Count</th>
                  <th>Pipeline Action</th>
                </tr>
              </thead>
              <tbody>
                {dataQuality.missingSummary.map((m) => (
                  <tr key={m.field}>
                    <td><code>{m.field}</code></td>
                    <td>{m.missingCount} missing ({m.missingRate}%)</td>
                    <td>{m.strategy}</td>
                  </tr>
                ))}
                <tr>
                  <td><code>monthly_spend</code></td>
                  <td>{dataQuality.outliersDetected} outliers (&gt; INR {dataQuality.spendUpperFenceIqr})</td>
                  <td>Winsorized at training 99th percentile</td>
                </tr>
                {dataQuality.leakageAudit.map((l) => (
                  <tr key={l.feature} className="row-danger">
                    <td><code>{l.feature}</code></td>
                    <td><span className="badge badge-danger">{l.status}</span></td>
                    <td>{l.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Engineered Features & Target Correlations</h3>
          </div>
          <div className="feature-cards">
            {engineeredFeatures.map((f) => (
              <div key={f.name} className="mini-card">
                <div className="mini-title">
                  <code>{f.name}</code>
                </div>
                <div className="mini-formula">{f.formula}</div>
                <p className="mini-desc">{f.purpose}</p>
              </div>
            ))}
          </div>
          <div className="corr-strip">
            {eda.correlations.slice(0, 6).map((c) => (
              <span key={c.feature} className={`corr-pill ${c.leakageBlocked ? 'corr-blocked' : ''}`}>
                {c.feature}: <strong>{c.correlation > 0 ? `+${c.correlation}` : c.correlation}</strong>
                {c.leakageBlocked ? ' (Blocked)' : ''}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
