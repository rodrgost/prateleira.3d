import { FolderOpen, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  authorizeLocalModelFolder,
  canUseDefaultModelFolder,
  getLocalModelFolder,
  selectLocalModelFolder,
  supportsLocalModelFolder,
  syncLocalModelFolder,
  unsetLocalModelFolder,
} from '../../storage/localModelFolder'

export function LocalModelFolderSettings({ disabled, onDataRestored }: { disabled: boolean; onDataRestored?: () => Promise<void> }) {
  const supported = supportsLocalModelFolder()
  const [folder, setFolder] = useState<Awaited<ReturnType<typeof getLocalModelFolder>>>()
  const [busy, setBusy] = useState(supported)
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (!supported) return
    let mounted = true
    getLocalModelFolder()
      .then((saved) => { if (mounted) setFolder(saved) })
      .catch(() => { if (mounted) setStatus('Não foi possível ler a pasta configurada.') })
      .finally(() => { if (mounted) setBusy(false) })
    return () => { mounted = false }
  }, [supported])

  async function sync(handle: NonNullable<typeof folder>) {
    const { copied, imported, failed } = await syncLocalModelFolder(handle)
    await onDataRestored?.()
    setStatus(`${imported} modelo(s) lido(s) da pasta e ${copied} arquivo(s) copiado(s) para a pasta local.${failed ? ` ${failed} com falha. Tente sincronizar novamente.` : ''}`)
  }

  async function chooseFolder() {
    setBusy(true)
    setStatus('')
    try {
      const selected = await selectLocalModelFolder()
      setFolder(selected)
      await sync(selected)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setStatus('Não foi possível selecionar a pasta ou gravar os arquivos. Confira a permissão de escrita.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function syncFolder() {
    if (!folder) return
    setBusy(true)
    setStatus('')
    try {
      if (!await authorizeLocalModelFolder(folder)) {
        setStatus('Autorize a escrita no seletor do navegador para copiar os modelos.')
        return
      }
      await sync(folder)
    } catch {
      setStatus('Não foi possível acessar a pasta. Confira a permissão ou escolha a pasta novamente.')
    } finally {
      setBusy(false)
    }
  }

  async function disconnectFolder() {
    setBusy(true)
    try {
      await unsetLocalModelFolder()
      setFolder(undefined)
      setStatus('Pasta desvinculada. Os arquivos já gravados foram mantidos.')
    } catch {
      setStatus('Não foi possível desvincular a pasta.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-section">
      <div className="section-title"><FolderOpen size={15} /> Pasta local dos modelos</div>
      <p className="settings-tab-desc">
        Os modelos e o config.json são gravados diretamente na pasta escolhida, sem criar subpastas. A sincronização também recupera cópias antigas na subpasta Prateleira 3D.
        O config.json é atualizado automaticamente com nomes, tags, prateleiras e configurações, no mesmo formato do backup do Drive.
        Ao acessar por outro endereço, selecione a mesma pasta e sincronize para recuperar o catálogo. Edições existentes são preservadas; as configurações são recuperadas quando a biblioteca está vazia.
      </p>
      {supported ? (
        <>
          <p className="settings-tab-desc">
            {folder ? `Pasta selecionada — ${folder.name}` : 'Nenhuma pasta selecionada.'}
          </p>
          {!folder && canUseDefaultModelFolder() && (
            <p className="settings-tab-desc">
              Ao baixar do Drive pelo servidor local, a pasta prateleira.3d é criada na pasta do usuário que iniciou o servidor.
            </p>
          )}
          <div className="local-folder-actions">
            <button type="button" className="action-outline-btn" onClick={() => void chooseFolder()} disabled={busy || disabled}>
              <FolderOpen size={14} /> {folder ? 'Trocar pasta' : 'Selecionar pasta'}
            </button>
            {folder && (
              <>
                <button type="button" className="action-outline-btn" onClick={() => void syncFolder()} disabled={busy || disabled}>
                  <RefreshCw size={14} /> Sincronizar pasta
                </button>
                <button type="button" className="action-outline-btn" onClick={() => void disconnectFolder()} disabled={busy || disabled}>
                  Desvincular
                </button>
              </>
            )}
          </div>
          <p className="settings-tab-desc" role="status">{busy ? 'Preparando pasta local...' : status}</p>
        </>
      ) : (
        <p className="settings-tab-desc">Use um navegador com acesso a pastas locais, como Chrome ou Edge, em HTTPS ou localhost.</p>
      )}
    </div>
  )
}
