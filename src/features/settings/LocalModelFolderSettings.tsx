import { FolderOpen, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isTauriEnvironment } from '../desktop-pet/desktopPetService'
import {
  authorizeLocalModelFolder,
  getNativeLocalFolder,
  selectNativeLocalFolder,
  syncNativeLocalFolder,
  localFolderChangedEvent,
  getLocalModelFolder,
  selectLocalModelFolder,
  supportsLocalModelFolder,
  syncLocalModelFolder,
  unsetLocalModelFolder,
} from '../../storage/localModelFolder'

export function LocalModelFolderSettings({ disabled, onDataRestored, onConfigured }: { disabled: boolean; onDataRestored?: () => Promise<void>; onConfigured?: () => void }) {
  const native = isTauriEnvironment()
  const supported = native || supportsLocalModelFolder()
  const [nativePath, setNativePath] = useState<string | null>(null)
  const [folder, setFolder] = useState<Awaited<ReturnType<typeof getLocalModelFolder>>>()
  const [busy, setBusy] = useState(supported)
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (!supported) return
    let mounted = true
    if (native) {
      getNativeLocalFolder().then(path => { if (mounted) setNativePath(path) })
        .catch(() => { if (mounted) setStatus('Não foi possível ler a pasta configurada.') })
        .finally(() => { if (mounted) setBusy(false) })
      return () => { mounted = false }
    }
    getLocalModelFolder()
      .then((saved) => { if (mounted) setFolder(saved) })
      .catch(() => { if (mounted) setStatus('Não foi possível ler a pasta configurada.') })
      .finally(() => { if (mounted) setBusy(false) })
    return () => { mounted = false }
  }, [supported, native])

  async function sync(handle: NonNullable<typeof folder>) {
    const { copied, imported, failed } = await syncLocalModelFolder(handle)
    await onDataRestored?.()
    setStatus(`${imported} modelo(s) lido(s) da pasta e ${copied} arquivo(s) copiado(s) para a pasta local.${failed ? ` ${failed} com falha. Tente sincronizar novamente.` : ''}`)
  }

  async function chooseFolder() {
    setBusy(true)
    setStatus('')
    try {
      if (native) {
        const path = await selectNativeLocalFolder()
        if (!path) return
        setNativePath(path)
        await syncNativeLocalFolder()
        await onDataRestored?.()
        setStatus('Catálogo e modelos gravados na pasta local.')
      } else {
        const selected = await selectLocalModelFolder()
        setFolder(selected)
        await sync(selected)
      }
      onConfigured?.()
      window.dispatchEvent(new Event(localFolderChangedEvent))
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setStatus(error instanceof Error ? error.message : 'Não foi possível selecionar a pasta ou gravar os arquivos. Confira a permissão de escrita.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function syncFolder() {
    if (!folder && !nativePath) return
    setBusy(true)
    setStatus('')
    try {
      if (nativePath) {
        await syncNativeLocalFolder()
        await onDataRestored?.()
        setStatus('Catálogo e modelos sincronizados com a pasta local.')
        onConfigured?.()
        return
      }
      if (!folder) return
      if (!await authorizeLocalModelFolder(folder)) {
        setStatus('Autorize a escrita no seletor do navegador para copiar os modelos.')
        return
      }
      await sync(folder)
      onConfigured?.()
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
        Escolha a pasta raiz da biblioteca: o config.json fica na raiz e os arquivos 3D e suas capas (.thumb.png) ficam na subpasta models. A sincronização também lê modelos antigos soltos na raiz ou na subpasta Prateleira 3D.
        O config.json é atualizado automaticamente com nomes, tags, prateleiras e configurações, no mesmo formato do backup do Drive.
        Ao acessar por outro endereço, selecione a mesma pasta e sincronize para recuperar o catálogo. Edições existentes são preservadas; as configurações são recuperadas quando a biblioteca está vazia.
      </p>
      {supported ? (
        <>
          <p className="settings-tab-desc">
            {nativePath || (folder ? `Pasta selecionada — ${folder.name}` : 'Nenhuma pasta selecionada. Selecione uma pasta para continuar.')}
          </p>
          <div className="local-folder-actions">
            <button type="button" className="action-outline-btn" onClick={() => void chooseFolder()} disabled={busy || disabled}>
              <FolderOpen size={14} /> {folder || nativePath ? 'Trocar pasta' : 'Selecionar pasta'}
            </button>
            {(folder || nativePath) && (
              <>
                <button type="button" className="action-outline-btn" onClick={() => void syncFolder()} disabled={busy || disabled}>
                  <RefreshCw size={14} /> Sincronizar pasta
                </button>
                {folder && <button type="button" className="action-outline-btn" onClick={() => void disconnectFolder()} disabled={busy || disabled}>
                  Desvincular
                </button>}
              </>
            )}
          </div>
          <p className="settings-tab-desc" role="status">{busy ? 'Preparando pasta local...' : status}</p>
        </>
      ) : (
        <p className="settings-tab-desc">Este navegador não permite selecionar uma pasta local. Para continuar, abra o aplicativo no Chrome ou Edge, em HTTPS ou localhost, ou use a versão desktop.</p>
      )}
    </div>
  )
}
