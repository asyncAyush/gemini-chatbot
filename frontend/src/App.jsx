import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import './App.css'

const STARTER_PROMPTS = [
  'Explain how WebSockets work in simple terms',
  'Write a clean JavaScript debounce function',
  'Give me 5 quick study tips for exams',
]

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function App() {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState('connecting')
  const [copiedId, setCopiedId] = useState(null)

  const socketRef = useRef(null)
  const messagesEndRef = useRef(null)
  const textareaRef = useRef(null)

  useEffect(() => {
    const backendUrl = import.meta.env.VITE_BACKEND_URL || undefined
    const socket = io(backendUrl, {
      transports: ['websocket', 'polling'],
    })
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

  const sendMessage = (textToSend) => {
    const trimmed = textToSend.trim()
    if (!trimmed || isLoading || connectionStatus !== 'connected' || !socketRef.current) {
      return
    }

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
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
    setIsLoading(true)
    socketRef.current.emit('ai-message', trimmed)
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    sendMessage(input)
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      sendMessage(input)
    }
  }

  const handleInputChange = (event) => {
    setInput(event.target.value)
    const el = event.target
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }

  const handleClearChat = () => {
    setMessages([])
    setIsLoading(false)
    socketRef.current?.emit('clear-chat')
  }

  const handleCopy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 1500)
    } catch {
      // Ignore clipboard failures
    }
  }

  const statusLabel =
    connectionStatus === 'connected'
      ? 'Connected'
      : connectionStatus === 'connecting'
        ? 'Connecting...'
        : 'Disconnected'

  return (
    <div className="chat-shell">
      <header className="chat-header">
        <div className="chat-brand">
          <div className="brand-badge" aria-hidden="true">
            AI
          </div>
          <div>
            <h1>Gemini AI Chatbot</h1>
            <p className="subtitle">Fast real-time chat assistant</p>
          </div>
        </div>

        <div className="header-actions">
          <span className={`status-pill status-${connectionStatus}`}>
            <span className="status-dot" />
            {statusLabel}
          </span>
          <button
            type="button"
            className="clear-btn"
            onClick={handleClearChat}
            disabled={messages.length === 0 && !isLoading}
          >
            New Chat
          </button>
        </div>
      </header>

      <main className="chat-messages">
        {messages.length === 0 ? (
          <div className="empty-state">
            <h2>Ask anything to get started</h2>
            <p>
              Chat in real time over Socket.IO powered by Google Gemini.
            </p>
            <div className="starter-grid">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="starter-chip"
                  onClick={() => sendMessage(prompt)}
                  disabled={connectionStatus !== 'connected'}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="message-list">
            {messages.map((msg) => (
              <div key={msg.id} className={`message-row message-${msg.role}`}>
                <div className="message-bubble">
                  <div className="message-meta">
                    <span className="message-author">
                      {msg.role === 'user' ? 'You' : 'Gemini'}
                    </span>
                    <div className="meta-right">
                      <span className="message-time">{msg.time}</span>
                      {msg.role === 'assistant' && (
                        <button
                          type="button"
                          className="copy-btn"
                          onClick={() => handleCopy(msg.id, msg.text)}
                        >
                          {copiedId === msg.id ? 'Copied' : 'Copy'}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="message-text">{msg.text}</div>
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="message-row message-assistant">
                <div className="message-bubble typing-bubble">
                  <div className="message-meta">
                    <span className="message-author">Gemini</span>
                  </div>
                  <div className="typing-dots" aria-label="Generating response">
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
      </main>

      <form className="chat-composer" onSubmit={handleSubmit}>
        <textarea
          ref={textareaRef}
          rows={1}
          value={input}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          placeholder={
            connectionStatus === 'connected'
              ? 'Type a message... (Enter to send, Shift+Enter for newline)'
              : 'Waiting for backend connection...'
          }
          disabled={connectionStatus !== 'connected'}
        />
        <button
          type="submit"
          className="send-btn"
          disabled={!input.trim() || isLoading || connectionStatus !== 'connected'}
        >
          {isLoading ? 'Sending...' : 'Send'}
        </button>
      </form>
    </div>
  )
}

export default App
