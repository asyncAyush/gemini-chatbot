import { useState } from 'react'

const INITIAL_SIM = {
  region: 'East',
  plan_tier: 'Basic',
  contract_type: 'Monthly',
  tenure_months: 4,
  monthly_spend: 699,
  avg_session_minutes: 14,
  login_days_30d: 5,
  usage_prev_60d_avg: 16,
  days_since_last_login: 19,
  support_tickets_90d: 4,
  satisfaction_score: 2.2,
  late_payments_6m: 2,
  auto_pay_enabled: 0,
}

export default function DecisionTab({
  customersData,
  filters,
  onFilterChange,
  selectedCustomer,
  onSelectCustomer,
  onAskCopilot,
}) {
  const [simForm, setSimForm] = useState(INITIAL_SIM)
  const [simResult, setSimResult] = useState(null)
  const [scoring, setScoring] = useState(false)

  const handleSimChange = (key, value) => {
    setSimForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleScoreLive = async (e) => {
    e.preventDefault()
    setScoring(true)
    try {
      const res = await fetch('/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(simForm),
      })
      const data = await res.json()
      setSimResult(data)
    } finally {
      setScoring(false)
    }
  }

  const counts = customersData?.countsByBand || {}
  const rows = customersData?.customers || []
  const activeDetail = selectedCustomer || rows[0]

  return (
    <div className="tab-stack">
      <div className="band-strip">
        {['All', 'Critical', 'High', 'Medium', 'Low'].map((band) => (
          <button
            key={band}
            type="button"
            className={`band-btn ${filters.band === band ? 'band-active' : ''}`}
            onClick={() => onFilterChange({ ...filters, band })}
          >
            {band} {band !== 'All' && counts[band] !== undefined ? `(${counts[band]})` : ''}
          </button>
        ))}

        <select
          className="filter-select"
          value={filters.region}
          onChange={(e) => onFilterChange({ ...filters, region: e.target.value })}
        >
          <option value="All">All Regions</option>
          <option value="North">North</option>
          <option value="South">South</option>
          <option value="East">East</option>
          <option value="West">West</option>
        </select>

        <input
          type="search"
          className="filter-search"
          placeholder="Search customer ID, plan, playbook..."
          value={filters.search}
          onChange={(e) => onFilterChange({ ...filters, search: e.target.value })}
        />
      </div>

      <div className="grid-2-wide">
        <div className="panel">
          <div className="panel-head">
            <h3>Retention Priority Queue ({customersData?.totalMatching ?? 0} matching)</h3>
          </div>
          <div className="table-wrap queue-scroll">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Segment</th>
                  <th>Prob</th>
                  <th>Band</th>
                  <th>Playbook</th>
                  <th>6M Risk (INR)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr
                    key={c.customer_id}
                    className={`clickable-row ${activeDetail?.customer_id === c.customer_id ? 'row-highlight' : ''}`}
                    onClick={() => onSelectCustomer(c)}
                  >
                    <td><strong>{c.customer_id}</strong></td>
                    <td>
                      {c.plan_tier} · {c.contract_type}
                      <div className="cell-sub">{c.region} · {c.tenure_months}m tenure</div>
                    </td>
                    <td><strong>{Math.round(c.churnProbability * 100)}%</strong></td>
                    <td>
                      <span className={`band-pill band-${c.riskBand.toLowerCase()}`}>{c.riskBand}</span>
                    </td>
                    <td>{c.playbook}</td>
                    <td>{c.expectedValueAtRisk.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <h3>Customer Explanation & Decision Support</h3>
            {activeDetail && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => onAskCopilot(activeDetail)}
              >
                Ask AI Copilot
              </button>
            )}
          </div>
          {activeDetail ? (
            <div className="detail-stack">
              <div className="detail-top">
                <div>
                  <h4 style={{ margin: 0 }}>{activeDetail.customer_id}</h4>
                  <p className="cell-sub">
                    {activeDetail.region} · {activeDetail.plan_tier} ({activeDetail.contract_type}) · Spend INR {activeDetail.monthly_spend}
                  </p>
                </div>
                <div className="prob-badge">
                  <span>Churn Risk</span>
                  <strong>{Math.round(activeDetail.churnProbability * 100)}%</strong>
                </div>
              </div>

              <div className="playbook-box">
                <div className="playbook-head">
                  <span className={`band-pill band-${activeDetail.riskBand.toLowerCase()}`}>
                    {activeDetail.riskBand}
                  </span>
                  <strong>{activeDetail.playbook}</strong>
                  <span className="cell-sub">Owner: {activeDetail.actionOwner}</span>
                </div>
                <p>{activeDetail.recommendedAction}</p>
                <div className="oversight-note">{activeDetail.humanOversightNote}</div>
              </div>

              <h4 className="subhead">Local Feature Attributions (Why this score?)</h4>
              <div className="driver-list">
                {activeDetail.localDrivers.map((d) => (
                  <div key={d.feature} className="driver-row">
                    <span>
                      {d.label} <small className="cell-sub">(val: {d.value})</small>
                    </span>
                    <span className={d.contribution >= 0 ? 'contrib-pos' : 'contrib-neg'}>
                      {d.contribution >= 0 ? `+${d.contribution}` : d.contribution}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="cell-sub">Select a customer row to inspect local explanations.</p>
          )}
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3>Live What-If Customer Scorer</h3>
          <span className="cell-sub">Run real-time inference through the active preprocessing & model pipeline</span>
        </div>
        <form className="sim-grid" onSubmit={handleScoreLive}>
          <label>
            Region
            <select value={simForm.region} onChange={(e) => handleSimChange('region', e.target.value)}>
              <option>North</option>
              <option>South</option>
              <option>East</option>
              <option>West</option>
            </select>
          </label>
          <label>
            Plan Tier
            <select value={simForm.plan_tier} onChange={(e) => handleSimChange('plan_tier', e.target.value)}>
              <option>Basic</option>
              <option>Standard</option>
              <option>Pro</option>
              <option>Enterprise</option>
            </select>
          </label>
          <label>
            Contract
            <select value={simForm.contract_type} onChange={(e) => handleSimChange('contract_type', e.target.value)}>
              <option>Monthly</option>
              <option>Quarterly</option>
              <option>Annual</option>
            </select>
          </label>
          <label>
            Tenure (Months)
            <input type="number" min="1" max="60" value={simForm.tenure_months} onChange={(e) => handleSimChange('tenure_months', e.target.value)} />
          </label>
          <label>
            Monthly Spend (INR)
            <input type="number" min="300" max="10000" value={simForm.monthly_spend} onChange={(e) => handleSimChange('monthly_spend', e.target.value)} />
          </label>
          <label>
            Active Days (30d)
            <input type="number" min="0" max="30" value={simForm.login_days_30d} onChange={(e) => handleSimChange('login_days_30d', e.target.value)} />
          </label>
          <label>
            Prior 60d Avg Days
            <input type="number" min="1" max="30" value={simForm.usage_prev_60d_avg} onChange={(e) => handleSimChange('usage_prev_60d_avg', e.target.value)} />
          </label>
          <label>
            Days Since Login
            <input type="number" min="0" max="45" value={simForm.days_since_last_login} onChange={(e) => handleSimChange('days_since_last_login', e.target.value)} />
          </label>
          <label>
            Support Tickets (90d)
            <input type="number" min="0" max="15" value={simForm.support_tickets_90d} onChange={(e) => handleSimChange('support_tickets_90d', e.target.value)} />
          </label>
          <label>
            CSAT (1-5)
            <input type="number" step="0.1" min="1" max="5" value={simForm.satisfaction_score} onChange={(e) => handleSimChange('satisfaction_score', e.target.value)} />
          </label>
          <label>
            Late Payments (6m)
            <input type="number" min="0" max="10" value={simForm.late_payments_6m} onChange={(e) => handleSimChange('late_payments_6m', e.target.value)} />
          </label>
          <label>
            Auto-Pay
            <select value={simForm.auto_pay_enabled} onChange={(e) => handleSimChange('auto_pay_enabled', Number(e.target.value))}>
              <option value={1}>Enabled</option>
              <option value={0}>Disabled</option>
            </select>
          </label>
          <div className="sim-submit">
            <button type="submit" className="primary-btn" disabled={scoring}>
              {scoring ? 'Scoring...' : 'Predict Churn Risk'}
            </button>
          </div>
        </form>

        {simResult && (
          <div className="sim-result">
            <div>
              <strong>Predicted Probability: {Math.round(simResult.churnProbability * 100)}%</strong>{' '}
              <span className={`band-pill band-${simResult.riskBand.toLowerCase()}`}>{simResult.riskBand}</span>
              <span className="cell-sub" style={{ marginLeft: 10 }}>
                Playbook: {simResult.playbook} ({simResult.actionOwner})
              </span>
            </div>
            <p style={{ margin: '6px 0 0' }}>{simResult.recommendedAction}</p>
          </div>
        )}
      </div>
    </div>
  )
}
