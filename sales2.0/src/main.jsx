import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import AuthScreen from './AuthScreen.jsx'
import PreviewGate from './PreviewGate.jsx'
import './styles.css'
import './preview.css'

const App = lazy(() => import('./App.jsx'))
const preview = import.meta.env.MODE === 'hosted' && !globalThis.K95_SALES_CONFIG?.url
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={<AuthScreen mode="loading" />}>
      {preview ? <PreviewGate>{(account,signOut) =>
        <App key={account.id} previewAccount={account} onPreviewSignOut={signOut} />
      }</PreviewGate> : <App />}
    </Suspense>
  </StrictMode>
)
