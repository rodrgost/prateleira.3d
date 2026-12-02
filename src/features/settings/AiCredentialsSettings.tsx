import { useState } from 'react'
import { AI_PROVIDERS, forgetAiCredentials, getAiCredentials, saveAiCredentials, type AiProvider } from '../generator/aiCredentials'

const consoles = {
  hi3d: 'https://platform.hi3d.ai/console/resource/index',
  meshy: 'https://www.meshy.ai/settings/api',
  tripo: 'https://platform.tripo3d.ai/',
}

function ProviderCredentials({ provider }: { provider: AiProvider }) {
  const [credentials, setCredentials] = useState(() => getAiCredentials(provider) ?? { accessKey: '', secretKey: '' })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  return <section className="ai-config-box">
    <div className="ai-config-header">
      <h3>{AI_PROVIDERS[provider]}</h3>
      <a href={consoles[provider]} target="_blank" rel="noreferrer" className="ai-api-link">Abrir console</a>
    </div>
    <div className="ai-options-grid">
      <div className="ai-option-field">
        <label htmlFor={`${provider}-key`} className="ai-field-label">{provider === 'hi3d' ? 'Access Key' : 'API Key'}</label>
        <input id={`${provider}-key`} type="password" autoComplete="off" className="ai-input" value={credentials.accessKey} onChange={e => { setCredentials({ ...credentials, accessKey: e.target.value }); setMessage('') }} />
      </div>
      {provider === 'hi3d' && <div className="ai-option-field">
        <label htmlFor="hi3d-secret" className="ai-field-label">Secret Key</label>
        <input id="hi3d-secret" type="password" autoComplete="off" className="ai-input" value={credentials.secretKey} onChange={e => { setCredentials({ ...credentials, secretKey: e.target.value }); setMessage('') }} />
      </div>}
    </div>
    <div className="ai-credential-actions">
      <button type="button" className="action-outline-btn" onClick={() => {
        try { saveAiCredentials(provider, credentials); setMessage('Credenciais salvas.'); setError('') }
        catch (err) { setError(err instanceof Error ? err.message : 'Não foi possível salvar as credenciais.') }
      }}>Salvar credenciais {AI_PROVIDERS[provider]}</button>
      <button type="button" className="action-outline-btn" onClick={() => {
        try { forgetAiCredentials(provider); setCredentials({ accessKey: '', secretKey: '' }); setMessage('Credenciais removidas.'); setError('') }
        catch { setError('Não foi possível remover as credenciais.') }
      }}>Esquecer credenciais</button>
    </div>
    {message && <p className="ai-helper-text" role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}

export function AiCredentialsSettings() {
  return <div className="ai-generator-body">
    <p>Cadastre as credenciais dos serviços que deseja usar em Gerar com IA. Cada serviço é salvo pelo seu próprio botão.</p>
    <p className="ai-helper-text">As chaves ficam no armazenamento local deste app/navegador, sem criptografia. Cada geração usa os créditos do serviço escolhido.</p>
    {(Object.keys(AI_PROVIDERS) as AiProvider[]).map(provider => <ProviderCredentials key={provider} provider={provider} />)}
  </div>
}
