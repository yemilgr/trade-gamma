import { TopBar } from './components/TopBar.tsx'
import { useConnectionStatus } from './ws.ts'

function App() {
  const status = useConnectionStatus()

  return (
    <div className="app">
      <TopBar status={status} />
      <main className="chart-area" />
    </div>
  )
}

export default App
