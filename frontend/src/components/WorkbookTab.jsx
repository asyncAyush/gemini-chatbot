export default function WorkbookTab({ workbook }) {
  if (!workbook) return null
  const { projectOverview, modelComparisonSummary, topDrivers, finalRecommendations } = workbook

  return (
    <div className="tab-stack">
      <div className="panel">
        <div className="panel-head">
          <h3>Workbook Alignment Summary ({projectOverview.projectId})</h3>
          <span className="badge badge-pass">Live Computed Evidence</span>
        </div>
        <p>
          <strong>Project:</strong> {projectOverview.title} · <strong>Client:</strong> {projectOverview.client}
        </p>
        <p>
          <strong>Target Variable:</strong> {projectOverview.targetVariable}
        </p>
        <ul className="outcome-list">
          {projectOverview.measurableOutcomes.map((o) => (
            <li key={o}>{o}</li>
          ))}
        </ul>
      </div>

      <div className="grid-2">
        <div className="panel">
          <div className="panel-head">
            <h3>Evaluated Test Benchmarks</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Classifier</th>
                  <th>ROC-AUC</th>
                  <th>Precision</th>
                  <th>Recall</th>
                  <th>F1</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Rule Heuristic Baseline</td>
                  <td>{modelComparisonSummary.baseline.rocAuc}</td>
                  <td>{modelComparisonSummary.baseline.precision}</td>
                  <td>{modelComparisonSummary.baseline.recall}</td>
                  <td>{modelComparisonSummary.baseline.f1}</td>
                </tr>
                <tr>
                  <td>L2 Logistic Regression</td>
                  <td>{modelComparisonSummary.logisticRegression.rocAuc}</td>
                  <td>{modelComparisonSummary.logisticRegression.precision}</td>
                  <td>{modelComparisonSummary.logisticRegression.recall}</td>
                  <td>{modelComparisonSummary.logisticRegression.f1}</td>
                </tr>
                <tr>
                  <td>Class-Weighted Random Forest</td>
                  <td>{modelComparisonSummary.randomForest.rocAuc}</td>
                  <td>{modelComparisonSummary.randomForest.precision}</td>
                  <td>{modelComparisonSummary.randomForest.recall}</td>
                  <td>{modelComparisonSummary.randomForest.f1}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Top Behavioural Churn Drivers</h3>
          </div>
          <ol className="outcome-list">
            {topDrivers.map((d) => (
              <li key={d.feature}>
                <strong>{d.label}</strong> — relative importance {Math.round(d.importance * 100)}%
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3>Final Findings and Recommendations</h3>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Priority</th>
                <th>Finding</th>
                <th>Recommendation</th>
                <th>Expected KPI Impact</th>
              </tr>
            </thead>
            <tbody>
              {finalRecommendations.map((r) => (
                <tr key={r.priority}>
                  <td><strong>#{r.priority}</strong></td>
                  <td>{r.finding}</td>
                  <td>{r.recommendation}</td>
                  <td>{r.expectedKpiImpact}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
