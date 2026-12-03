# Prateleira 3D

Aplicação web para organizar uma coleção de modelos 3D, visualizá-los em prateleiras e montar novas cenas com os modelos da biblioteca.

**Última revisão:** 3 de dezembro de 2026 · datas de importação e preferências individuais das bibliotecas. Referência: checkout baseado em `bf8224b`, com alterações locais.

## Funcionalidades

| Área | Implementação encontrada |
| --- | --- |
| Biblioteca | Importação múltipla por seletor ou arrastar e soltar, miniaturas renderizadas localmente, prateleiras, ordenação manual, busca por nome ou tag registrada e modos vitrine e compacto. Na grade normal, o nome e a opção de renomear aparecem ao passar o mouse ou focar um controle do cartão, permanecendo visíveis durante a edição. No modo compacto, os cartões ocultam nome, pasta e botão de tela cheia; clicar na miniatura abre o modelo. |
| Pasta local | Em Configurações globais → Armazenamento Local, é possível escolher uma pasta do computador para receber cópias dos arquivos disponíveis na biblioteca. |
| Visualização | Inspeção individual com controles de câmera, enquadramento automático, base quadrada sob o modelo e ajustes de fundo e iluminação. O painel de ambiente por pasta usa controles compactos em uma, duas ou quatro colunas conforme o espaço disponível. A base usa madeira clara, madeira arranhada ou imagem personalizada, aplicada uma vez. A imagem pode ser definida globalmente, por prateleira ou durante a inspeção. Apresentação sequencial dos modelos de uma prateleira. |
| Editor 3D | Composição com modelos da biblioteca, transformação, agrupamento, duplicação e exportação em GLB, com opção de adicionar o resultado à coleção. A cena em edição fica no estado da página e é descartada ao sair do editor. |
| Google Drive | Backup manual de modelos, miniaturas, prateleiras e preferências. A restauração completa baixa os modelos. A leve carrega metadados e capas, com download sob demanda no visualizador. A exclusão individual com o Drive conectado também remove o modelo do catálogo remoto e envia seus arquivos de backup para a lixeira. |
| Geração por IA | Hi3D, Meshy e Tripo geram um GLB com textura a partir de imagem de até 20 MB, com credenciais nas configurações e escolha do serviço no gerador. O resultado é importado na prateleira escolhida no gerador. |

## Configurações por biblioteca e datas de importação

Levantamento de 3 de dezembro de 2026. As preferências são gravadas no IndexedDB e no `config.json` da pasta local. O backup manual do Drive usa o mesmo catálogo, com restauração dessas preferências. Bibliotecas antigas herdam os padrões globais nos campos que ainda não personalizaram.

| Configuração da biblioteca | Campo no JSON | Comportamento |
| --- | --- | --- |
| Nome e criação da biblioteca | `shelves[].name`, `createdAt` | Preservados ao salvar e restaurar. |
| Modelos e ordem manual | `shelves[].modelIds` | Preservados; escolher outra ordenação não altera a ordem manual. |
| Visualização detalhada ou compacta | `shelves[].viewMode` | Salva individualmente e aplicada ao abrir a biblioteca. |
| Ordenação por nome, importação, tamanho ou ordem manual | `shelves[].sortBy` | Salva individualmente e aplicada ao abrir a biblioteca. |
| Tempo por modelo na apresentação | `shelves[].showcaseDurationMs` | Preserva a escolha de 3, 6, 10 ou 15 segundos. |
| Cor de fundo, base habilitada e imagem da base | `shelves[].settings.backgroundColor`, `showGround`, `groundType`, `groundTexture` | Preservados, incluindo imagens personalizadas embutidas; herdam os valores globais quando não definidos. |
| Iluminação, rotação e velocidade | `shelves[].settings.lighting`, `autoRotate`, `autoRotateSpeed` | Preservados, com a mesma herança dos padrões globais. |
| Quantidade por nível (campo legado, sem controle na biblioteca atual) | `shelves[].itemsPerLevel` | Mantido no catálogo para compatibilidade. |

“Todos os modelos” e “Sem biblioteca” guardam visualização, ordenação e tempo de apresentação separadamente em `globalSettings.libraryPreferences`. O ambiente 3D dessas duas listas continua usando o ambiente global. Tema e padrões gerais continuam em `globalSettings`. Busca, posição da câmera, modelo aberto, pausa da apresentação e abertura dos painéis são estados temporários.

Cada modelo novo recebe `importedAt` em ISO 8601, além de `createdAt`, na importação comum, na geração por IA, na descoberta pela pasta local e na importação pelo pet. A ordenação por importação usa `importedAt`, com `createdAt` como alternativa para catálogos antigos. Sincronizar, restaurar, baixar do Drive ou regenerar miniaturas não redefine a data. Um arquivo descoberto sem metadados recebe a data da primeira importação, em vez da data de modificação do arquivo. Datas antigas ausentes ou inválidas permanecem desconhecidas e têm ordenação estável.

A restauração do Drive aplica também `globalSettings` antes de salvar a cópia local, recuperando as preferências das listas gerais e o ambiente global.

## Avisos do Drive e posição do menu

Correção de 3 de dezembro de 2026, no checkout baseado em `bf8224b`: os avisos de sucesso e informação do Google Drive somem após oito segundos e podem ser fechados tanto nas configurações quanto no aviso sobreposto. Fechar o aviso limpa a mesma mensagem nas duas áreas. Erros permanecem até serem dispensados; operações em andamento continuam exibindo o progresso até terminarem.

O cabeçalho mantém sua altura e o menu lateral ocupa a área disponível da aplicação, com a lista de bibliotecas rolando separadamente dos modelos. Trocar entre bibliotecas extensas, pequenas ou vazias, ou entre os modos compacto e detalhado, não deve deslocar o menu. Em telas pequenas, a navegação horizontal permanece acima da área rolável dos modelos.

Validação desta correção: `npm run build`, 76 testes e `git diff --check` passaram. A tentativa de conferir a interface no navegador foi bloqueada por falta de acesso ao servidor local; a confirmação visual no aplicativo permanece pendente.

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

## Geração com IA

Em **Configurações Globais → Geração com IA**, cadastre e salve separadamente as credenciais dos serviços desejados: **Access Key + Secret Key** para Hi3D ou **API Key** para Meshy e Tripo. As chaves da Hi3D já salvas continuam disponíveis. Os botões **Salvar credenciais** e **Esquecer credenciais** de cada serviço têm efeito imediato, independente do botão geral Salvar Alterações. As chaves ficam no armazenamento local dessa origem, sem criptografia.

Em **Gerar com IA**, selecione **Hi3D**, **Meshy** ou **Tripo**, envie a imagem e escolha a prateleira de destino. Hi3D e Meshy aceitam PNG, JPG e WebP; o upload da Tripo aceita PNG e JPG. O limite é 20 MB. Cada nova geração consome créditos do serviço selecionado. Se a consulta ou o download falhar após o envio, use **Retomar consulta** no mesmo formulário para consultar a tarefa já criada. O provedor fica bloqueado enquanto existir uma tarefa nesse formulário.

Referências: [Console Hi3D](https://platform.hi3d.ai/console/resource/index) · [Meshy Image to 3D](https://docs.meshy.ai/en/api/image-to-3d) · [Tripo Image to Model](https://developers.tripo3d.ai/en/docs/generation-image-to-model/standard) · [Upload Tripo](https://developers.tripo3d.ai/en/docs/files)

O gerador web usa rotas `/api/hi3d/`, `/api/meshy/` e `/api/tripo/` atendidas pelo Vite em desenvolvimento e no servidor de preview usado pelo Railway. Uma hospedagem que sirva apenas `dist/` precisa configurar as mesmas rotas. [Configuração do proxy](scripts/hi3d-proxy.mjs)

## Pasta local e exclusão

- Em **Configurações globais → Armazenamento Local → Selecionar pasta**, autorize a escrita. A aplicação cria a subpasta `Prateleira 3D` e copia os arquivos disponíveis no navegador, com nomes baseados no ID de cada modelo. A pasta também recebe arquivos importados, atualizados ou baixados do Drive depois da seleção. O IndexedDB mantém a biblioteca e suas próprias cópias.
- Ao executar o aplicativo pelo `iniciar-servidor.bat` ou por `npm run dev` em localhost, o primeiro download de um modelo do Google Drive sem pasta configurada cria `prateleira.3d` na pasta do usuário que iniciou o servidor. No Windows, o destino padrão é `%USERPROFILE%\prateleira.3d`. A restauração completa usa o mesmo destino para os arquivos que baixa. Na versão hospedada, a gravação em uma pasta do computador depende da seleção no navegador.
- A opção usa o seletor de pastas do navegador, disponível em Chrome e Edge em HTTPS ou localhost. Se a permissão expirar, use **Sincronizar pasta** para conceder acesso novamente e copiar arquivos pendentes. Excluir um modelo também remove suas cópias na pasta vinculada e na pasta padrão do servidor local. Se essa remoção falhar, o registro permanece na biblioteca para permitir uma nova tentativa; a cópia do Drive pode já ter sido enviada à lixeira. Desvincular a pasta mantém os arquivos em disco e impede que o aplicativo os exclua até que a pasta seja vinculada novamente. [File System Access API](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)
- No desktop, as novas importações que movem ou salvam o arquivo na pasta do aplicativo também registram o caminho para exclusão futura. Arquivos de origem mantidos em outras pastas não são excluídos. Importações antigas do desktop não possuem esse vínculo e exigem remoção manual da cópia nativa.
- Na exclusão de um modelo com conta do Drive vinculada, o aplicativo atualiza o `config.json` e envia o arquivo 3D e a miniatura para a lixeira. Se a sessão vencer, começa uma tentativa automática de reconexão e retoma a exclusão se o acesso voltar. Se a reconexão falhar ou a janela for bloqueada, o modelo fica na biblioteca e o aplicativo abre a aba do Drive para tentar reconectar manualmente. **Limpar Todos os Dados Locais** atua sobre os dados do navegador. [Exclusão no aplicativo](src/app/App.tsx#L539) · [Lixeira do Google Drive](https://developers.google.com/workspace/drive/api/guides/delete)

## Arquitetura e dados

- **Interface e renderização.** React, TypeScript e Vite. Three.js, React Three Fiber e Drei renderizam as cenas em WebGL. [`App.tsx`](src/app/App.tsx) concentra a navegação, o estado da biblioteca e as operações de importação, movimentação e exportação.
- **Biblioteca local.** Dexie usa o IndexedDB da origem para guardar modelos, arquivos, miniaturas e prateleiras. O esquema também declara uma tabela de instâncias de cena. As preferências globais ficam no `localStorage`. O vínculo de um modelo usa `shelfId`, e a ordem manual usa a lista `modelIds` da prateleira. [Esquema do banco](src/storage/db.ts) · [Preferências](src/storage/settingsStorage.ts)
- **Serviços externos.** O navegador chama o Google Drive para backup e restauração. O token do Drive fica no `localStorage`. O serviço de IA selecionado (Hi3D, Meshy ou Tripo) recebe a imagem para geração através do proxy do aplicativo. [Serviço do Google Drive](src/features/gdrive/googleDriveService.ts) · [Serviço Hi3D](src/features/generator/hi3dService.ts)

## Achados priorizados

| Prioridade | Achado e impacto | Encaminhamento |
| --- | --- | --- |
| P1 | **Exportação JSON sem arquivos 3D.** A ação anunciada como backup serializa registros com `JSON.stringify`, que produz objetos vazios para os campos `Blob`. O JSON leva os metadados, mas não permite recuperar os modelos ou miniaturas. [Exportação do catálogo](src/app/App.tsx#L691) | Ajustar o rótulo para exportação de catálogo ou implementar um pacote com os binários e um fluxo de restauração. |
| P1 | **Backup do Drive pode conservar uma versão antiga.** O modo incremental e a reutilização de arquivos locais na restauração comparam tamanhos em bytes, o que deixa passar alterações de mesmo tamanho. O manifesto também é atualizado antes do envio dos binários. Se o envio falhar, o manifesto pode referenciar arquivos ausentes ou antigos. [Backup](src/features/gdrive/googleDriveService.ts#L570) · [Restauração](src/features/gdrive/googleDriveService.ts#L764) | Comparar o conteúdo por hash ou versão e publicar o manifesto após concluir o envio dos arquivos. Testar interrupção e retomada. |
| P1 | **Geração por IA pendente de validação real.** Hi3D, Meshy e Tripo foram integrados para geração a partir de imagem. [Modal](src/features/generator/AiModelGeneratorModal.tsx) · [Consulta de tarefas Hi3D](https://docs.hi3d.ai/en/api/api-reference/list/query-task) | Validar a geração e a importação com contas autorizadas em cada serviço. |
| P2 | **glTF com dependências externas.** O seletor aceita `.gltf`, mas o fluxo guarda apenas o arquivo principal e carrega o modelo por uma URL de Blob. Arquivos com referências a `.bin` ou texturas locais podem passar na validação e falhar na miniatura ou no visualizador. O limite de importação é de 250 MiB por arquivo. [Validação](src/domain/fileValidation.ts) · [Miniaturas](src/domain/thumbnail.ts) | Documentar a preferência por GLB ou glTF autocontido e adicionar suporte a arquivos auxiliares caso o formato seja necessário. |
| P2 | **Restauração leve incompleta no editor.** O visualizador busca o arquivo no Drive quando necessário, mas o editor exige que o Blob já esteja no IndexedDB. Um modelo só na nuvem pode aparecer no seletor do editor e falhar ao ser adicionado. [Visualizador](src/app/App.tsx#L187) · [Editor](src/app/App.tsx#L917) | Reutilizar o download sob demanda no editor. |
| P2 | **Cache offline desconectado.** O manifesto está ligado ao HTML e o projeto inclui um service worker, mas a função que o registra está sem chamadas no código atual. O carregamento offline da aplicação web precisa ser verificado após ligar o registro. [HTML](index.html) · [Entrada React](src/main.tsx) · [Registro do service worker](src/pwa.ts) | Registrar o service worker e validar o cache do build e sua atualização após uma nova versão. |

## Contraste dos dropdowns

Levantamento de 2 de dezembro de 2026, com base em `0fd0aec` e nas alterações locais de estilos:

| Área | Campos revisados | Quantidade |
| --- | --- | --- |
| Barra da biblioteca | Ordenação dos modelos | 1 |
| Cartões dos modelos | Biblioteca de destino | 1 |
| Configurações globais | Ordenação padrão e preferência de localização na importação | 2 |
| Gerador por IA | Serviço, prateleira de destino e rotação | 3 |
| Editor 3D | Passo da grade com Snap ativo | 1 |

Os oito campos usam cinco variantes de estilo. Antes da correção, apenas a ordenação definia cores para as opções abertas; as demais podiam combinar o texto claro do tema escuro com o fundo claro do menu nativo. O gerador também referenciava `--bg-body`, uma variável inexistente.

O CSS compartilhado agora define fundo opaco e texto para `option` e `optgroup`, informa o `color-scheme` do tema ao navegador e padroniza foco visível e campos desabilitados. O gerador usa `--bg-input`. O seletor do editor mantém sua paleta escura, inclusive quando a biblioteca está no tema claro. O realce de seleção continua sob controle do navegador.

A conferência das cores calculadas no Edge headless cobriu as cinco variantes nos dois temas, com opções normais, selecionadas e desabilitadas: 30 combinações, todas com contraste mínimo de 5,81:1. Também foi conferida a cor final dos dez campos desabilitados. Essa conferência mede os estilos CSS; o popup nativo na aplicação Tauri não foi inspecionado visualmente.

## Verificação da revisão

| Verificação | Resultado |
| --- | --- |
| `npm test` | 76 testes passaram em 12 arquivos em 3 de dezembro de 2026. Inclui datas de importação, preferências independentes por biblioteca, serialização e recuperação do JSON local e restauração das preferências pelo Drive, além de armazenamento, geração por IA, formatos e disposição das prateleiras. |
| `npm run build` | Passou com Node 24.12.0 e npm 11.19.0. O Vite avisou que o maior chunk JavaScript tem cerca de 1,56 MB minificado. |
| Fluxos web | O proxy da Hi3D foi conferido na configuração de desenvolvimento e preview do Vite. O seletor nativo da pasta, a manipulação de modelos e o uso offline seguem pendentes de validação funcional no navegador. |
| Serviços externos | Os testes da Hi3D usam respostas simuladas para autenticação, envio da imagem, consulta e download. A geração com uma conta Hi3D e os fluxos com uma conta real do Google Drive seguem pendentes de validação. |

Ao alterar um fluxo web, atualize a descrição da funcionalidade, os achados afetados e os resultados da verificação neste arquivo. Registre a data e o commit usados como referência.

## Páginas legais

Adicionadas em 3 de dezembro de 2026, com base nos fluxos de armazenamento e integrações presentes no checkout:

- Política de Privacidade: `/politica-de-privacidade.html`.
- Termos de Serviço: `/termos-de-servico.html`.

As páginas são HTML estático em `public/`, com estilos compartilhados em `public/legal.css`, e são copiadas pelo Vite para o build. Podem ser abertas diretamente, sem login ou execução do aplicativo. O rodapé da biblioteca e do editor contém os links, que abrem em uma nova aba para preservar o trabalho em andamento. As páginas incluem navegação entre os documentos, retorno ao aplicativo, layout responsivo e aparência conforme o tema do sistema.

O responsável informado é Rodrigo Soares Teixeira, com contato em `rodrgost@gmail.com`. A política descreve os dados locais, permissões do Google Drive, envio de imagens aos serviços de IA, armazenamento de credenciais e opções de exclusão. Atualize o conteúdo quando esses fluxos ou os dados de contato mudarem.

Validação desta alteração: `npm run build` e os 38 testes existentes passaram; os títulos, dados de contato e destinos dos links internos das duas páginas foram conferidos. O build mantém o aviso de chunk JavaScript acima de 500 kB. A aparência no navegador e em dispositivo físico não foi validada.

## Licença

Este projeto está disponível para uso educacional e pessoal.
