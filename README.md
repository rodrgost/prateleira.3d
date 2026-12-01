# Prateleira 3D

Aplicação web para organizar uma coleção de modelos 3D, visualizá-los em prateleiras e montar novas cenas com os modelos da biblioteca.

**Última revisão:** 1 de dezembro de 2026 · base `43d3e12` com as alterações locais da revisão. O build web e os 15 testes passaram.

## Funcionalidades

| Área | Implementação encontrada |
| --- | --- |
| Biblioteca | Importação múltipla por seletor ou arrastar e soltar, miniaturas renderizadas localmente, prateleiras, ordenação manual, busca por nome ou tag registrada e modos vitrine e compacto. |
| Pasta local | Em Configurações globais → Armazenamento Local, é possível escolher uma pasta do computador para receber cópias dos arquivos disponíveis na biblioteca. |
| Visualização | Inspeção individual com controles de câmera, enquadramento automático e ajustes de fundo, piso e iluminação. Apresentação sequencial dos modelos de uma prateleira. |
| Editor 3D | Composição com modelos da biblioteca, transformação, agrupamento, duplicação e exportação em GLB, com opção de adicionar o resultado à coleção. A cena em edição fica no estado da página e é descartada ao sair do editor. |
| Google Drive | Backup manual de modelos, miniaturas, prateleiras e preferências. A restauração completa baixa os modelos. A leve carrega metadados e capas, com download sob demanda no visualizador. A exclusão individual com o Drive conectado também remove o modelo do catálogo remoto e envia seus arquivos de backup para a lixeira. |
| Geração por IA | A interface usa uma chave Meshy para gerar um GLB a partir de uma imagem ou uma prévia de geometria a partir de texto. |

## Execução web

Use uma versão de Node.js compatível com o Vite do projeto, como Node 20 a partir de 20.19 ou Node 22 a partir de 22.12, e npm.

```bash
npm ci
npm run dev
npm test
npm run build
```

No Windows, depois de rodar `npm ci`, abra [`iniciar-servidor.bat`](iniciar-servidor.bat) para iniciar o servidor de desenvolvimento. A janela mostra o endereço e fica aberta enquanto o servidor estiver rodando.

O endereço padrão do Vite é `http://localhost:5173`. O comando de build verifica o TypeScript e, após essa etapa, gera os arquivos em `dist/`.

Para habilitar o Google Drive, copie [`.env.example`](.env.example) para `.env` e informe `VITE_GOOGLE_CLIENT_ID` com o ID de um cliente OAuth para aplicativo web. A origem de acesso precisa estar autorizada no cliente OAuth. A biblioteca local funciona sem essa configuração.

O repositório contém [configuração para Railway](railway.json), com `npm run build` na etapa de build e `vite preview` para servir o resultado.

## Pasta local e exclusão

- Em **Configurações globais → Armazenamento Local → Selecionar pasta**, autorize a escrita. A aplicação cria a subpasta `Prateleira 3D` e copia os arquivos disponíveis no navegador, com nomes baseados no ID de cada modelo. A pasta também recebe arquivos importados, atualizados ou baixados do Drive depois da seleção. O IndexedDB mantém a biblioteca e suas próprias cópias.
- Ao executar o aplicativo pelo `iniciar-servidor.bat` ou por `npm run dev` em localhost, o primeiro download de um modelo do Google Drive sem pasta configurada cria `prateleira.3d` na pasta do usuário que iniciou o servidor. No Windows, o destino padrão é `%USERPROFILE%\prateleira.3d`. A restauração completa usa o mesmo destino para os arquivos que baixa. Na versão hospedada, a gravação em uma pasta do computador depende da seleção no navegador.
- A opção usa o seletor de pastas do navegador, disponível em Chrome e Edge em HTTPS ou localhost. Se a permissão expirar, use **Sincronizar pasta** para conceder acesso novamente e copiar arquivos pendentes. As cópias em disco ficam disponíveis mesmo após desvincular a pasta ou excluir um modelo da biblioteca. [File System Access API](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)
- Com uma conta do Drive conectada, a exclusão atualiza o `config.json` e envia o arquivo 3D e a miniatura correspondentes para a lixeira. Se a sessão vencer ou uma operação remota falhar, o modelo continua na biblioteca para nova tentativa. **Limpar Todos os Dados Locais** atua sobre os dados do navegador. [Exclusão no aplicativo](src/app/App.tsx#L534) · [Lixeira do Google Drive](https://developers.google.com/workspace/drive/api/guides/delete)

## Arquitetura e dados

- **Interface e renderização.** React, TypeScript e Vite. Three.js, React Three Fiber e Drei renderizam as cenas em WebGL. [`App.tsx`](src/app/App.tsx) concentra a navegação, o estado da biblioteca e as operações de importação, movimentação e exportação.
- **Biblioteca local.** Dexie usa o IndexedDB da origem para guardar modelos, arquivos, miniaturas e prateleiras. O esquema também declara uma tabela de instâncias de cena. As preferências globais ficam no `localStorage`. O vínculo de um modelo usa `shelfId`, e a ordem manual usa a lista `modelIds` da prateleira. [Esquema do banco](src/storage/db.ts) · [Preferências](src/storage/settingsStorage.ts)
- **Serviços externos.** O navegador chama as APIs de Google Drive e Meshy. O token do Drive e a chave da Meshy são armazenados em `localStorage`. O Drive recebe os arquivos da coleção durante o backup, e a Meshy recebe o texto ou a imagem usados na geração. [Serviço do Google Drive](src/features/gdrive/googleDriveService.ts) · [Serviço Meshy](src/features/generator/meshyService.ts)

## Achados priorizados

| Prioridade | Achado e impacto | Encaminhamento |
| --- | --- | --- |
| P1 | **Exportação JSON sem arquivos 3D.** A ação anunciada como backup serializa registros com `JSON.stringify`, que produz objetos vazios para os campos `Blob`. O JSON leva os metadados, mas não permite recuperar os modelos ou miniaturas. [Exportação do catálogo](src/app/App.tsx#L692) | Ajustar o rótulo para exportação de catálogo ou implementar um pacote com os binários e um fluxo de restauração. |
| P1 | **Backup do Drive pode conservar uma versão antiga.** O modo incremental e a reutilização de arquivos locais na restauração comparam tamanhos em bytes, o que deixa passar alterações de mesmo tamanho. O manifesto também é atualizado antes do envio dos binários. Se o envio falhar, o manifesto pode referenciar arquivos ausentes ou antigos. [Backup](src/features/gdrive/googleDriveService.ts#L570) · [Restauração](src/features/gdrive/googleDriveService.ts#L764) | Comparar o conteúdo por hash ou versão e publicar o manifesto após concluir o envio dos arquivos. Testar interrupção e retomada. |
| P1 | **Geração por IA pendente de validação real.** O modal e a consulta de tarefas foram alinhados à Meshy. A opção de texto usa a etapa de prévia de geometria. [Modal](src/features/generator/AiModelGeneratorModal.tsx) · [Serviço](src/features/generator/meshyService.ts) · [API de texto](https://docs.meshy.ai/en/api/text-to-3d) · [API de imagem](https://docs.meshy.ai/en/api/image-to-3d) | Validar os fluxos de texto e imagem no navegador, com uma chave Meshy, até a gravação do GLB no catálogo. |
| P2 | **glTF com dependências externas.** O seletor aceita `.gltf`, mas o fluxo guarda apenas o arquivo principal e carrega o modelo por uma URL de Blob. Arquivos com referências a `.bin` ou texturas locais podem passar na validação e falhar na miniatura ou no visualizador. O limite de importação é de 250 MiB por arquivo. [Validação](src/domain/fileValidation.ts) · [Miniaturas](src/domain/thumbnail.ts) | Documentar a preferência por GLB ou glTF autocontido e adicionar suporte a arquivos auxiliares caso o formato seja necessário. |
| P2 | **Restauração leve incompleta no editor.** O visualizador busca o arquivo no Drive quando necessário, mas o editor exige que o Blob já esteja no IndexedDB. Um modelo só na nuvem pode aparecer no seletor do editor e falhar ao ser adicionado. [Visualizador](src/app/App.tsx#L187) · [Editor](src/app/App.tsx#L916) | Reutilizar o download sob demanda no editor. |
| P2 | **Cache offline desconectado.** O manifesto está ligado ao HTML e o projeto inclui um service worker, mas a função que o registra está sem chamadas no código atual. O carregamento offline da aplicação web precisa ser verificado após ligar o registro. [HTML](index.html) · [Entrada React](src/main.tsx) · [Registro do service worker](src/pwa.ts) | Registrar o service worker e validar o cache do build e sua atualização após uma nova versão. |

## Verificação da revisão

| Verificação | Resultado |
| --- | --- |
| `npm test` | 15 testes passaram em 6 arquivos. Eles cobrem a preferência pela pasta selecionada, a criação e gravação na pasta padrão em um diretório temporário, o bloqueio de gravações de outras origens e os fluxos de exclusão simulados do Drive. |
| `npm run build` | Passou com Node 24.12.0 e npm 11.19.0. O Vite avisou que o maior chunk JavaScript tem cerca de 1,56 MB minificado. |
| Fluxos web | O build de produção abriu no Edge. O seletor nativo da pasta, a manipulação de modelos e o uso offline seguem pendentes de validação funcional no navegador. |
| Serviços externos | A revisão verificou criação, consulta e download para texto e imagem da Meshy com respostas simuladas. A exclusão, o backup e a autenticação com uma conta real do Google Drive seguem pendentes de validação. |

Ao alterar um fluxo web, atualize a descrição da funcionalidade, os achados afetados e os resultados da verificação neste arquivo. Registre a data e o commit usados como referência.

## Licença

Este projeto está disponível para uso educacional e pessoal.
