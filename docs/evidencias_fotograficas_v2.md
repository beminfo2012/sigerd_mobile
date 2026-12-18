# Reformulação do Relatório Fotográfico Georreferenciado (SIGERD V2)

## 1. Arquitetura e Componentes Criados/Alterados

| Camada | Arquivo / Componente | Função |
| :--- | :--- | :--- |
| **Banco de Dados & RLS** | `supabase/migrations/20261218_evidencias_fotograficas_georreferenciadas.sql` | Tabelas `evidencias_fotograficas`, `evidencias_auditoria`, `relatorios_versoes`, RPC `verificar_documento_publico`, bucket privado `evidencias_privadas` e feature flags por município/módulo. |
| **Rollback Seguro** | `supabase/migrations/20261218_evidencias_fotograficas_georreferenciadas_rollback.sql` | Desativa apenas as feature flags em `tenants.configuracoes` sem apagar evidências novas. |
| **Serviços Core** | `src/services/evidencias/evidenceTypes.js` | Enums de estado, fontes de tempo/localização, validadores WGS 84, `buildDisplayCode`, `isEvidenceV2Enabled` e adaptador legado `normalizeLegacyEvidence`. |
| **EXIF & Relógio** | `src/services/evidencias/exifExtractor.js` | Leitura segura com `exifr` (`DateTimeOriginal`, `OffsetTimeOriginal`, `Orientation`, GPS, altitude, azimute); nunca converte para UTC por suposição e detecta divergência de relógio. |
| **GPS Individual** | `src/services/evidencias/gpsCapture.js` | Fix de GPS por foto (`timeout 10s`, `maximumAge 15s`, alerta `> 30m`); nunca reutiliza coordenadas gerais da vistoria como posição da foto. |
| **Processamento & Hash** | `src/services/evidencias/imageProcessor.js` | Validação por magic bytes, SHA-256 dos bytes originais e da derivada, e geração de derivada limpa **sem tarja preta** sobre/abaixo da imagem. |
| **Persistência & Sync** | `src/services/evidencias/evidenceService.js` | Fila offline IndexedDB (`sigerd_evidencias_v2`), upload idempotente, controle de concorrência otimista (`revision`) e auditoria. |
| **Manifesto & QR** | `src/services/evidencias/manifestService.js` | Geração de manifesto canônico SHA-256, código opaco `SIG-XXXX-XXXX-XXXX` (sem PII/coordenadas) e verificação pública. |
| **IA Opcional** | `src/services/evidencias/aiCaptionService.js` + `api/ai.js` | Sugestão objetiva visual (`Sugerir descrição técnica`) em rascunho editável com aprovação obrigatória do agente e fallback manual. |
| **UI Compartilhada** | `src/components/Evidencias/EvidenceGallery.jsx` e `EvidenceMap.jsx` | Galeria unificada, reordenação sem alterar `display_code`, citações cruzadas, mapa com agrupamento de pontos coincidentes e fallback offline. |
| **Relatório & PDF A4** | `src/components/Evidencias/EvidenceReportSection.jsx` e `src/utils/evidencePdfRenderer.js` | Ficha A4 no padrão wireframe (metadados externos à foto), preflight de imagens, paginação medida e exportação direta `jsPDF` sem rodapé do navegador. |
| **Verificação Pública** | `src/pages/VerificarDocumento/index.jsx` + `src/App.jsx` | Rota `/verificar` e `/verificar/:code` para conferência de autenticidade e hashes sem expor dados pessoais ou coordenadas. |
| **Módulos Integrados** | `VistoriaForm`, `VistoriaPrint`, `OcorrenciasForm`, `OcorrenciasPrint`, `InterdicaoForm`, `InterdicaoPrint`, `NoprerForm`, `RedapReportWizard` | Todos integrados via adaptadores com feature flag independente por município e módulo. |

## 2. Plano de Migração e Reversão (Legado)

1. **Antes de migrar**: Executar backup do banco e inventário das tabelas `vistorias`, `ocorrencias`, `interdicoes`, `noprer` e `redap_relatorios`.
2. **Migração aditiva**: Aplicar `20261218_evidencias_fotograficas_georreferenciadas.sql`. Registros antigos continuam abrindo e imprimindo normalmente através de `normalizeLegacyEvidence`, que marca fontes desconhecidas como `unknown` e não retroatribui hashes ou precisão GPS.
3. **Reversão (Rollback)**: Executar `20261218_evidencias_fotograficas_georreferenciadas_rollback.sql` (desliga `evidencias_v2_enabled` no tenant/módulo desejado). Nenhuma evidência nova é apagada.

## 3. Manual Rápido de Uso (Campo e Emissão)

- **Em campo**: Ao capturar pela câmera, o sistema solicita fix individual de GPS para aquela fotografia (até 10s). Se não houver sinal, a captura é salva normalmente como `Não disponível`, podendo ser ajustada manualmente com justificativa auditável.
- **Legendas e IA**: Digite a descrição técnica ou clique em **Sugerir descrição técnica** para obter um rascunho objetivo, revise e clique em **Aprovar sugestão**.
- **Referência cruzada**: Clique em **Citar no texto** para inserir `conforme Foto 03 (RF-...)` nas observações técnicas.
- **Emissão A4**: Na tela de impressão do relatório, utilize **PDF Evidências A4** para gerar o PDF pesquisável com preflight, mapa estático, manifesto SHA-256 e código de verificação.

## 4. Limitações Reais, Dependências e Itens de Decisão do Gestor

- **Storage privado & URLs temporárias**: As migrações criam o bucket privado `evidencias_privadas`; em ambiente de homologação/produção, é necessário aplicar o script SQL no Supabase antes de habilitar o upload direto para `evidencias_privadas`.
- **IA (Gemini)**: A ação `suggest_evidence_caption` depende da variável `GOOGLE_API_KEY` configurada na Vercel; caso ausente ou sem rede, o sistema preserva integralmente a edição manual.
- **Decisão do gestor**: Definir política municipal de retenção de originais, habilitação da IA por município (`evidencias_ia_enabled`) e se relatórios com evidência indisponível podem ser emitidos com marcação `incompleto` (`allowIncomplete`).

## 5. Tabela de Conformidade (CA-01 a CA-15)

| Requisito | Status | Arquivo / Componente | Teste / Validação |
| :--- | :--- | :--- | :--- |
| **CA-01 Legado** | Implementado | `evidenceTypes.js` (`normalizeLegacyEvidence`) | `evidencias.test.js` |
| **CA-02 Captura individual** | Implementado | `gpsCapture.js`, `VistoriaForm.jsx` | `evidencias.test.js` |
| **CA-03 Coordenadas iguais** | Implementado | `EvidenceMap.jsx` (`groupCoincidentPoints`) | `evidencias.test.js` |
| **CA-04 Sem GPS / >30m** | Implementado | `gpsCapture.js`, `EvidenceGallery.jsx` | `evidencias.test.js` |
| **CA-05 EXIF seguro** | Implementado | `exifExtractor.js` | `evidencias.test.js` |
| **CA-06 Relógio / Fuso** | Implementado | `exifExtractor.js` (`detectClockDivergence`) | `evidencias.test.js` |
| **CA-07 Offline / Idempotência** | Implementado | `evidenceService.js` (`idb` + `idempotency_key`) | Revisão de código + build |
| **CA-08 Arquivo inválido** | Implementado | `imageProcessor.js` (`validateEvidenceFile`) | `evidencias.test.js` |
| **CA-09 Integridade SHA-256** | Implementado | `imageProcessor.js` (`computeSha256Hex`) | `evidencias.test.js` |
| **CA-10 IA opcional** | Implementado | `aiCaptionService.js`, `api/ai.js` | `evidencias.test.js` |
| **CA-11 PDF A4 limpo** | Implementado | `evidencePdfRenderer.js`, `EvidenceReportSection.jsx` | Build + revisão layout |
| **CA-12 Mapa de evidências** | Implementado | `EvidenceMap.jsx` | `evidencias.test.js` |
| **CA-13 Versão / QR** | Implementado | `manifestService.js`, `VerificarDocumento/index.jsx` | `evidencias.test.js` |
| **CA-14 Acesso / Multi-tenant** | Implementado | `20261218_evidencias_fotograficas_georreferenciadas.sql` | RLS `AS RESTRICTIVE` |
| **CA-15 Regressão 5 módulos** | Implementado | `Vistoria*`, `Ocorrencias*`, `Interdicao*`, `Noprer*`, `Redap*` | `npm test` + `npm run build` |
