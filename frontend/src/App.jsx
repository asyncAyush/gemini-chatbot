import { useCallback, useEffect, useState } from 'react'
import OverviewTab from './components/OverviewTab'
import ModelsTab from './components/ModelsTab'
import DecisionTab from './components/DecisionTab'
import GovernanceTab from './components/GovernanceTab'
import CopilotTab from './components/CopilotTab'
import WorkbookTab from './components/WorkbookTab'
import './App.css'

const TABS = [
  { id: 'overview', label: 'EDA & Overview' },
  { id: 'models', label: 'Models & Thresholds' },
  { id: 'decision', label: 'Decision Support' },
  { id: 'governance', label: 'Explainability & Drift' },
  { id: 'copilot', label: 'AI Copilot' },
  { id: 'workbook', label: 'Workbook Evidence' },
]

function App() {
  const [activeTab, setActiveTab] = useState('overview')
  const [overview, setOverview] = useState(null)
  const [modelsReport, setModelsReport] = useState(null)
  const [customersData, setCustomersData] = useState(null)
  const [governance, setGovernance] = useState(null)
  const [workbook, setWorkbook] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retraining, setRetraining] = useState(false)

  const [filters, setFilters] = useState({ band: 'All', region: 'All', search: '' })
  const [driftScenario, setDriftScenario] = useState('normal')
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [pendingCopilotQuestion, setPendingCopilotQuestion] = useState('')

  const fetchAll = useCallback(async (currentFilters, scenario) => {
    try {
      const qs = new URLSearchParams({
        band: currentFilters.band,
        region: currentFilters.region,
        search: currentFilters.search,
        limit: '60',
      })
      const [ovRes, modRes, custRes, govRes, wbRes] = await Promise.all([
        fetch('/api/overview'),
        fetch('/api/models'),
        fetch(`/api/customers?${qs.toString()}`),
        fetch(`/api/governance?scenario=${encodeURIComponent(scenario)}`),
        fetch('/api/workbook'),
      ])
      if (!ovRes.ok || !modRes.ok || !custRes.ok || !govRes.ok || !wbRes.ok) {
        throw new Error('Failed to load churn platform APIs')
      }
      const [ov, mod, cust, gov, wb] = await Promise.all([
        ovRes.json(),
        modRes.json(),
        custRes.json(),
        govRes.json(),
        wbRes.json(),
      ])
      setOverview(ov)
      setModelsReport(mod)
      setCustomersData(cust)
      setGovernance(gov)
      setWorkbook(wb)
      setError('')
    } catch (err) {
      setError(err.message || 'Unable to connect to backend server.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAll(filters, driftScenario)
  }, [fetchAll, filters, driftScenario])

  const handleRetrain = async (params) => {
    setRetraining(true)
    try {
      const res = await fetch('/api/retrain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      })
      if (!res.ok) throw new Error('Retraining failed')
      await fetchAll(filters, driftScenario)
    } catch (err) {
      setError(err.message || 'Retraining error')
    } finally {
      setRetraining(false)
    }
  }

  const handleAskCopilot = (customer) => {
    setSelectedCustomer(customer)
    setPendingCopilotQuestion(
      `Analyze customer ${customer.customer_id} (${customer.riskBand} risk, ${Math.round(customer.churnProbability * 100)}% churn probability) and recommend specific human-reviewed retention steps.`
    )
    setActiveTab('copilot')
  }

  return (
    <div className="platform-shell">
      <header className="platform-header">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            IS
          </div>
          <div>
            <h1>IntelliServe India — Customer Churn & Decision Support</h1>
            <p className="subtitle">
              Project ID: MCA-AIML-PREDICT-001 · Active:{' '}
              <strong>{overview?.project?.activeModelName || 'Loading...'}</strong>{' '}
              ({overview?.project?.modelVersion || 'v1.0'}) · Threshold{' '}
              {overview?.project?.threshold ?? 0.5}
            </p>
          </div>
        </div>

        <nav className="tab-nav" aria-label="Platform sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`tab-btn ${activeTab === t.id ? 'tab-active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      <main className="platform-main">
        {loading && !overview ? (
          <div className="panel loading-box">Training ML models & profiling dataset...</div>
        ) : (
          <>
            {activeTab === 'overview' && <OverviewTab overview={overview} />}
            {activeTab === 'models' && (
              <ModelsTab
                modelsReport={modelsReport}
                onRetrain={handleRetrain}
                retraining={retraining}
              />
            )}
            {activeTab === 'decision' && (
              <DecisionTab
                customersData={customersData}
                filters={filters}
                onFilterChange={setFilters}
                selectedCustomer={selectedCustomer}
                onSelectCustomer={setSelectedCustomer}
                onAskCopilot={handleAskCopilot}
              />
            )}
            {activeTab === 'governance' && (
              <GovernanceTab
                governance={governance}
                driftScenario={driftScenario}
                onScenarioChange={setDriftScenario}
              />
            )}
            {activeTab === 'copilot' && (
              <CopilotTab
                selectedCustomer={selectedCustomer}
                pendingQuestion={pendingCopilotQuestion}
                onConsumedPending={() => setPendingCopilotQuestion('')}
              />
            )}
            {activeTab === 'workbook' && <WorkbookTab workbook={workbook} />}
          </>
        )}
      </main>
    </div>
  )
}

export default App
