import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

const COPILOT_PROMPTS = [
  'Which top 3 churn drivers should IntelliServe management act on first?',
  'Explain the trade-off between L2 Logistic Regression and Random Forest in our results.',
  'How should we set the decision threshold and prevent inappropriate automation?',
]

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export default function CopilotTab({ selectedCustomer, pendingQuestion, onConsumedPending }) {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState('connecting')

  const socketRef = useRef(null)
  const messagesEndRef = useRef(null)

  useEffect(() => {
    const socket = io({ transports: ['websocket', 'polling'] })
    socketRef.current = socket

    socket.on('connect', () => setConnectionStatus('connected'))
    socket.on('disconnect', () => {
      setConnectionStatus('disconnected')
      setIsLoading(false)
    })
    socket.on('connect_error', () => {
      setConnectionStatus('disconnected')
      setIsLoading(false)
    })
    socket.on('ai-message-response', (responseText) => {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: responseText,
          time: formatTime(new Date()),
        },
      ])
      setIsLoading(false)
    })

    return () => {
      socket.disconnect()
      socketRef.current = null
    }
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isLoading])

  const sendMessage = (text) => {
    const trimmed = text.trim()
    if (!trimmed || isLoading || connectionStatus !== 'connected' || !socketRef.current) return

    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: 'user',
        text: trimmed,
        time: formatTime(new Date()),
      },
    ])
    setInput('')
    setIsLoading(true)
    socketRef.current.emit('ai-message', {
      message: trimmed,
      customerId: selectedCustomer?.customer_id,
    })
  }

  useEffect(() => {
    if (pendingQuestion && connectionStatus === 'connected' && !isLoading) {
      sendMessage(pendingQuestion)
      onConsumedPending()
    }
  })

  const handleClear = () => {
    setMessages([])
    setIsLoading(false)
    socketRef.current?.emit('clear-chat')
  }

  return (
    <div className="panel copilot-shell">
      <div className="panel-head">
        <div>
          <h3>Gemini Retention Decision-Support Copilot</h3>
          <span className="cell-sub">
            Grounded in live model metrics{selectedCustomer ? ` · Context: ${selectedCustomer.customer_id}` : ''}
          </span>
        </div>
        <div className="header-actions">
          <span className={`status-pill status-${connectionStatus}`}>
            <span className="status-dot" />
            {connectionStatus}
          </span>
          <button
            type="button"
            className="secondary-btn"
            onClick={handleClear}
            disabled={messages.length === 0 && !isLoading}
          >
            New Chat
          </button>
        </div>
      </div>

      <div className="copilot-messages">
        {messages.length === 0 ? (
          <div className="empty-state">
            <h4>Ask about churn drivers, customer playbooks, or model governance</h4>
            <div className="starter-grid">
              {COPILOT_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="starter-chip"
                  onClick={() => sendMessage(p)}
                  disabled={connectionStatus !== 'connected'}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="message-list">
            {messages.map((m) => (
              <div key={m.id} className={`message-row message-${m.role}`}>
                <div className="message-bubble">
                  <div className="message-meta">
                    <span>{m.role === 'user' ? 'Analyst' : 'Gemini Copilot'}</span>
                    <span>{m.time}</span>
                  </div>
                  <div className="message-text">{m.text}</div>
                </div>
              </div>
            ))}
            {isLoading && (
              <div className="message-row message-assistant">
                <div className="message-bubble">
                  <div className="typing-dots">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      <form
        className="copilot-composer"
        onSubmit={(e) => {
          e.preventDefault()
          sendMessage(input)
        }}
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            connectionStatus === 'connected'
              ? 'Ask for retention recommendations, threshold advice, or customer risk explanation...'
              : 'Connecting to backend Socket.IO...'
          }
          disabled={connectionStatus !== 'connected'}
        />
        <button
          type="submit"
          className="primary-btn"
          disabled={!input.trim() || isLoading || connectionStatus !== 'connected'}
        >
          {isLoading ? 'Thinking...' : 'Send'}
        </button>
      </form>
    </div>
  )
}
