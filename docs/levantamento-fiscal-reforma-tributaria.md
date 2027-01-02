# Levantamento do Módulo Fiscal × Novas Regras do Governo (Reforma Tributária do Consumo)

**Data:** 02/01/2027 · **Tipo:** levantamento/auditoria (sem alteração de código nesta etapa)
**Fontes externas conferidas:** EC 132/2023, LC 214/2025, LC 227/2026, NT 2025.002-RTC (NF-e),
Atos Conjuntos RFB/CGIBS, cronograma do split payment (RFB/Ministério da Fazenda) e leiaute
EFD ICMS/IPI 2026/2027 — links ao final.

---

## 1. Resumo executivo

O módulo fiscal do KiteOS foi construído **100% sobre o modelo antigo** de tributação:
ICMS (+ST/FCP/DIFAL implícito), IPI, PIS, COFINS e ISS, com CST/CSOSN por item.
**Não existe nenhuma referência a IBS, CBS, `cClassTrib`, CST da reforma, crédito presumido
ou split payment no código ou no banco de dados** (busca integral por `IBS`, `CBS`,
`cClassTrib`, `split payment` e `LC 214` retornou zero ocorrências na camada fiscal).

O governo, por sua vez, já está no meio da transição:

- **O destaque de IBS e CBS nos documentos fiscais é obrigatório desde 3/8/2026** para o
  regime regular (NF-e/NFC-e) e desde out/2026 na NFS-e — hoje ainda sem rejeição em
  produção, mas já exigido pela legislação e com rejeição (1115) em homologação.
- **A partir de 1º/3/2027** (adiamento homologado pelo STF em 21/12/2026, ainda pendente de
  referendo do Plenário), a **CBS passa a ser cobrada de fato substituindo PIS e COFINS**,
  o IPI vai a zero (exceto Zona Franca de Manaus) e começa o Imposto Seletivo.
- **2029–2032:** transição gradual do IBS com redução escalonada de ICMS e ISS;
  **2033:** fim de ICMS e ISS.
- **Split payment** (recolhimento automático na liquidação) começa facultativo entre
  empresas em 2027, com previsão de conclusão em 2028.

**Conclusão:** o sistema precisa de uma adaptação estrutural no cadastro fiscal de
itens/serviços, no motor de cálculo, na importação de XML, no SPED e, mais adiante,
no financeiro (split payment). Detalhamento abaixo.

---

## 2. O que mudou nas regras do governo

### 2.1 Marco legal e cronograma

- **EC 132/2023** cria IBS (substitui ICMS+ISS), CBS (substitui PIS+COFINS) e IS
  (Imposto Seletivo), com transição no ADCT (arts. 125–130).
- **LC 214/2025** regulamenta incidência, base “por fora”, créditos, regimes diferenciados
  e o split payment. **LC 227/2026** institui o Comitê Gestor do IBS e altera a LC 214.
- **Alíquota de referência da CBS 2027: 10,5%** (Resolução do Senado nº 61/2026);
  em 2027 e 2028 cobra-se **10,4%** (referência − 0,1 p.p., art. 347 da LC 214).
- **STF (21/12/2026):** acordo homologado nas ADIs 8.053/8.071 adiando para **1º/3/2027**
  o início da cobrança de CBS, das novas alíquotas do IBS e do IS; até 28/2/2027 seguem
  as regras de 2026. Referendo do Plenário ainda pendente — monitorar.

| Ano | CBS | IBS | PIS/COFINS/IPI | ICMS/ISS |
|---|---|---|---|---|
| 2026 | 0,9% (teste, compensável/dispensado p/ quem cumpre obrigações acessórias) | 0,1% UF (município 0%) | Cobrados normalmente | Cobrados normalmente |
| 2027–2028 | **10,4%** (referência 10,5% − 0,1 p.p.) a partir de 1º/3/2027 | 0,05% UF + 0,05% mun. | **Extintos** (IPI zero, exceto ZFM) | Cobrados integralmente |
| 2029 | Referência cheia | Sobe | — | 9/10 das alíquotas |
| 2030 | Referência cheia | Sobe | — | 8/10 |
| 2031 | Referência cheia | Sobe | — | 7/10 |
| 2032 | Referência cheia | Sobe | — | 6/10 |
| 2033 | Referência cheia | Integral | — | **Extintos** |

### 2.2 NF-e/NFC-e: grupo IBSCBS (NT 2025.002-RTC)

Cada item passa a ter um grupo **IBSCBS (UB12)** com:

- **CST do IBS/CBS** (3 dígitos) — nova tabela, diferente do CST do ICMS. Principais:
  `000` integral, `010` alíquotas uniformes, `011` uniformes reduzidas, `200` redução,
  `220/221/222` alíquota fixa/redução de base, `400` isenção, `410` imunidade/não-incidência,
  `510/515` diferimento, `550` suspensão, `620` monofásico, `800` transferência de crédito.
- **`cClassTrib`** (6 dígitos, começa com o CST) — classificação detalhada do item.
- **Base de cálculo IBS/CBS “por fora”** (sobre o valor da operação), alíquotas e valores
  separados de **IBS-UF, IBS-Mun** (somados em `vIBS`) e **CBS**; grupo de **Imposto Seletivo**
  quando aplicável; **crédito presumido** (`cCredPres`) e documentos referenciados.
- Totais no rodapé: **IBSCBSTot** e o novo **vNFTot** (total com IBS/CBS/IS).
- Obrigatoriedade legal para o regime regular desde **3/8/2026** (Ato Conjunto RFB/CGIBS
  nº 4/2026); em produção a SEFAZ ainda não rejeita sem o grupo, mas a **rejeição 1115 já
  vale em homologação** e há novas rejeições previstas (1020–1025: CST/cClassTrib inválidos
  ou incompatíveis). DANFE ganhou novo leiaute com totais IBS/CBS/IS (NT 2026.010, dez/2026).

### 2.3 NFS-e (serviços de oficina — OS)

- Padrão nacional (Emissor Nacional/ADN) já é a realidade para MEI/Simples (ME/EPP desde
  1º/11/2026) e os municípios devem aceitar/compartilhar no padrão nacional desde 2026.
- Grupo IBS/CBS na NFS-e: obrigatório para o regime regular desde **1º/10/2026** e para o
  Simples a partir de **2027** (serviços em geral em jan/2027; demais hipóteses em mar/2027
  — há divergência de datas entre Atos Conjuntos nº 7 e nº 27/2026; confirmar o texto vigente).
- O enquadramento usa **NBS + CST + cClassTrib do serviço**. Quem emite pelo Emissor
  Nacional usa a **Calculadora de Tributos da RFB** (não calcula); sistema próprio precisa
  implementar o cálculo.
- ISS continua existindo ao lado de IBS/CBS até a transição 2029–2033 (LC 116 revogada ao final).

### 2.4 Simples Nacional

- Ficou **fora das alíquotas de teste de 2026** (destaque facultativo em 2026; NT 2026.005
  criou os campos em dez/2026, sem exigência imediata).
- A partir de **2027** a nota do Simples passa a **informar IBS e CBS** (1º/3/2027 nos
  documentos em geral). Por padrão, IBS/CBS **entram no DAS** (alíquota da faixa, pela
  receita do mês da emissão) e o cliente do regime regular **toma crédito limitado a esse
  valor informado na nota**.
- Alternativa: optar, **por semestre**, por recolher IBS/CBS **fora do DAS** pelo regime
  regular (janelas em setembro e março; para o 1º sem/2027 a opção foi set–out/2026).
  Aí o crédito do cliente é o valor destacado na nota.

### 2.5 Split payment (pagamento dividido)

- Separa e recolhe CBS/IBS **no momento da liquidação financeira** (Pix, TED, TEF, boleto…),
  vinculando a transação ao documento fiscal e aos valores de IBS/CBS destacados na nota.
- Cronograma oficial: gradual a partir de 2027, **facultativo e só B2B** na 1ª fase
  (sem PF/MEI/cartões); pilotos mar–jul/2027 e abertura geral ago/out/2027 previstos;
  conclusão em 2028; obrigatoriedade B2B em até 2 anos, **sem data fixada em norma**.
- Para o ERP: parcelas dividem o split proporcionalmente; antecipação de recebíveis **não**
  elimina o split (recebe-se o líquido de tributos) — impacta PDV, contas a receber e contratos.

### 2.6 SPED Fiscal (EFD ICMS/IPI)

- Leiaute **020 para 2026** (NT 2025.001) e **021 a partir de 2027** (NT 2026.001) — este
  também trata do **CNPJ alfanumérico** nas chaves/campos.
- A EFD **não apura** IBS/CBS/IS, mas os valores entram no **VL_DOC** do registro C100
  (exceto em 2026) e ficam fora do valor da operação nos analíticos (VL_OPR/C190);
  documentos só com os novos tributos não são escriturados.

### 2.7 Outros pontos de atenção

- **Imposto Seletivo:** a partir de 2027 para produtos específicos — impacto baixo em
  oficinas, mas o cadastro fiscal deve prever o campo.
- **Créditos legados:** saldos de crédito de PIS/COFINS não utilizados até 2027 poderão
  abater a CBS ou ser ressarcidos/compensados (LC 214, art. 378) — tema contábil.
- **Obrigações acessórias:** calendário atual do sistema (DIRF/DCTF anuais) precisa ser
  revisto frente a DCTFWeb/EFD-Reinf e ao novo desenho de apuração conjunta CBS/IBS.

---

## 3. Inventário do módulo fiscal atual (como está hoje)

| Área | Situação atual no KiteOS | Arquivos/modelos |
|---|---|---|
| NF-e de entrada (fornecedor) | Importação de XML (upload + fila), consulta de protocolo, download, status do serviço — funcionando no modelo antigo | `src/lib/nfe/xml-parser.ts`, `src/app/api/nfe/import`, `src/lib/sefaz/*` |
| Manifestação do destinatário | Implementada (eventos, assinatura XMLDSig, mTLS com certificado A1) | `src/lib/sefaz/manifestacao.ts` |
| Certificado digital | Upload A1 por oficina, senha criptografada (AES-256-GCM) | `CertificadoDigital`, `src/lib/sefaz/certificate.ts` |
| NF-e de saída | **Registro manual/local** (`api/nfe/manual` + gerador de chave). Não foi localizado envio de autorização à SEFAZ (o `soap-builder` só monta consulta/download/status) nem eventos de cancelamento/inutilização/CC-e perante a SEFAZ — o “cancelar” da tela é baixa local | `src/app/api/nfe/manual`, `src/lib/nfe/chave-generator.ts`, `src/lib/sefaz/soap-builder.ts` |
| DANFE | Nenhum gerador de DANFE padrão localizado | — |
| Cadastro fiscal de itens | `Part` com NCM/CFOP/CST/CSOSN; `TaxRule` por NCM+CFOP+UF com alíquotas ICMS/IPI/PIS/COFINS | `Part`, `TaxRule`, `src/app/api/tax-rules` |
| Documentos de venda/OS | `ClientInvoice`/`NfseServico` com ICMS/PIS/COFINS/ISSQN e retenções (IR/CSLL/INSS); NFS-e em padrão ABRASF municipal (sem envio a prefeitura evidenciado) | `ClientInvoice`, `NfseServico`, `src/lib/nfse/nfse-service.ts` |
| CT-e | Consulta/importação e parser (leiaute antigo) | `src/lib/cte/*`, `src/app/api/cte` |
| SPED Fiscal | Gerador EFD blocos 0/C/D/E/H/1/9, **COD_VER padrão `019` (2025)** | `src/lib/sped/sped-generator.ts` |
| Dashboard/obrigacões | Painel fiscal + calendário SPED/DAS/ISS/GIA/DIRF/DCTF | `src/lib/fiscal/*`, `src/components/modules/fiscal.tsx` |
| Simulador tributário | Simulador na tela de NF-e com alíquotas antigas | `src/components/modules/nfe.tsx` |
| Regime tributário da oficina | **Não existe campo de regime/CRT no modelo `Office`** — CST/CSOSN são usados de forma avulsa por item | `Office` (schema) |

**Busca por `IBS|CBS|cClassTrib|split payment|LC 214|reforma tributária` em todo o módulo
fiscal e no schema: zero ocorrências** (apenas FCP/DIFAL antigos no parser e o DAS do Simples
no calendário de obrigações).

---

## 4. Matriz de impactos (o que precisa mudar)

| # | Regra nova | Hoje no sistema | Impacto / prazo | Severidade |
|---|---|---|---|---|
| 1 | Grupo IBSCBS por item (CST IBS/CBS + cClassTrib + bases/alíquotas/valores IBS-UF, IBS-Mun, CBS, IS) | Inexistente no schema (`Invoice`, `InvoiceItem`, `ClientInvoiceItem`, `NfseServico`, `Part`) | **Imediato** — obrigatório por lei desde ago/2026 (regular); rejeição 1115 vindo | 🔴 Alta |
| 2 | Cadastro fiscal por NCM/serviço (NBS) com CST/cClassTrib da NT 2025.002 | `TaxRule` só tem CST/CSOSN + alíquotas antigas | **Imediato** — sem isso não há como preencher o grupo IBSCBS | 🔴 Alta |
| 3 | Cálculo “por fora” e coexistência de regimes (2026–2027: ICMS/PIS/COFINS + IBS/CBS teste; mar/2027: CBS 10,4% sem PIS/COFINS, IPI zero) | Motor/simulador só com tributos antigos; sem regra por competência | **Até fev/2027** — chave é a data da operação | 🔴 Alta |
| 4 | Importação de XML de fornecedor já com IBSCBS (2026+) | `xml-parser` ignora o grupo IBS/CBS → créditos de compra perdidos | **2027** (crédito integral) / já afeta conferência | 🔴 Alta |
| 5 | Regime tributário da oficina (CRT) + regra do Simples (IBS/CBS no DAS × regular por semestre; crédito do cliente) | Sem campo de regime no `Office` | **2027** — pré-requisito dos itens 1–3 para clientes Simples | 🔴 Alta |
| 6 | NFS-e padrão nacional/AdN com grupo IBS/CBS (NBS + CST/cClassTrib) | Geração ABRASF municipal, sem IBS/CBS | **2027** | 🟠 Média-Alta |
| 7 | SPED leiaute 020 (2026) e 021 (2027), VL_DOC/VL_OPR com novos tributos, CNPJ alfanumérico | Gerador em COD_VER `019` | **2026/2027** — arquivo fora do leiaute pode ser rejeitado no PVA | 🟠 Média |
| 8 | DANFE novo leiaute (NT 2026.010) e totais IBSCBSTot/vNFTot | Sem gerador DANFE localizado | Junto com emissor de NF-e | 🟠 Média |
| 9 | Split payment (vincular DF-e ↔ liquidação Pix/boleto B2B; líquido de tributos; parcelas proporcionais) | Financeiro/PDV sem qualquer campo de split | **2027–2028** (facultativo → obrigatório B2B) | 🟠 Média |
| 10 | Calendário de obrigações (DAS com IBS/CBS dentro; DIRF/DCTFWeb; apuração conjunta) | Calendário antigo (DIRF anual, DCTF) | **2027** | 🟡 Média-Baixa |
| 11 | Simulador fiscal da tela de NF-e | Só tributos antigos | Junto com o motor de cálculo | 🟡 Média-Baixa |
| 12 | Novas rejeições SEFAZ (1020–1025, 1115) no dicionário de erros | `response-parser` com códigos antigos até ~556 | Operacional | 🟢 Baixa |
| 13 | Validadores de CNPJ só numéricos | `isValidCNPJ` rejeita alfanumérico | Futuro (CNPJ alfanumérico 2027 em diante) | 🟢 Baixa |
| 14 | Emissão/autorização NF-e na SEFAZ (lacuna pré-existente, independente da reforma) | Sem envelope de autorização/cancelamento localizado | Pré-existente — decidir se emite por outro sistema | 🟠 Média* |

\* Item 14 é anterior à reforma, mas o grupo IBSCBS só fará sentido prático se/when o
sistema passar a autorizar notas.

---

## 5. Roteiro sugerido de adequação

**Fase 0 — imediato (cadastro + importação)**
1. Schema: campos IBS/CBS/IS e CST-cClassTrib em itens de NF-e/fatura e no cadastro de
   peças (`Part`) e serviços; novo modelo de regra fiscal por NCM/NBS (CST, cClassTrib,
   alíquotas por tributo e por competência).
2. Campo de **regime tributário (CRT)** na oficina + flag “IBS/CBS fora do DAS” (Simples).
3. Parser de XML: ler grupo IBSCBS e totais das notas de fornecedores (2026+).

**Fase 1 — até fev/2027 (motor de cálculo + SPED)**
4. Motor por competência: 2026 teste (0,9%/0,1%); mar/2027 em diante CBS 10,4% e fim de
   PIS/COFINS/IPI (regras por data de emissão); cálculo “por fora” coexisting with ICMS/ISS.
5. SPED: COD_VER 020 (2026) → 021 (2027), tratamento VL_DOC/VL_OPR.

**Fase 2 — 2027 (serviços e financeiro)**
6. NFS-e padrão nacional com grupo IBS/CBS (avaliar integração ao Emissor Nacional/AdN
   e à Calculadora da RFB vs. cálculo próprio).
7. DANFE novo leiaute; split payment nos recebimentos B2B (Pix/boleto) e líquido de tributos.
8. Atualizar calendário de obrigações (DAS-Simples com IBS/CBS, DCTFWeb) e o simulador.

**Fase 3 — 2029–2033 (transição)**
9. Percentuais anuais IBS × ICMS/ISS (90%→60%→extinção) parametrizados por competência;
   convivência de regimes no mesmo documento.

---

## 6. Incertezas a confirmar (antes de implementar)

- Referendo do STF sobre o adiamento para 1º/3/2027 e atos conjuntos vigentes
  (datas exatas do Simples: jan/2027 serviços × mar/2027 demais documentos).
- Momento em que a rejeição 1115 (sem grupo IBSCBS) entra em produção por UF.
- Alíquota de referência do IBS a partir de 2029 (Comitê Gestor/Senado) e alíquotas do IS.
- Ato conjunto que tornará o split obrigatório no B2B e seus campos obrigatórios na liquidação.
- Com contador: créditos legados de PIS/COFINS (art. 378 da LC 214) e escrituração de
  documentos só com IBS/CBS no SPED.

## 7. Fontes

- EC 132/2023 e LC 214/2025 (Planalto); LC 227/2026 (Comitê Gestor do IBS).
- Reforma Tributária do consumo: normas e calendário até 2033 — GB Law (situação em 25/12/2026): https://www.gblaws.com.br/reforma-tributaria-no-brasil-marcos-e-principais-efeitos/
- Reforma Tributária: o que muda para empresas até 2033 — Vilas Boas: https://www.escritoriovilasboas.com/reforma-tributaria/
- IBS e CBS em 2026/2027: cronograma — SAAM Auditoria: https://saamauditoria.com.br/blog/ibs-cbs-cronograma-2026-2027
- Destaque de IBS e CBS na NF-e, NFC-e e NFS-e: datas e campos — SAAM: https://saamauditoria.com.br/blog/destaque-ibs-cbs-nota-fiscal
- O que muda na NF-e com a reforma tributária: IBS e CBS no XML (NT 2025.002-RTC) — FazNota: https://faznota.com.br/blog/o-que-muda-na-nfe-reforma-tributaria.php
- CST IBS/CBS: tabela completa (NT 2025.002 v1.61) — Conta Bil Descomplica: https://www.contabildescomplica.com.br/blog/cst-ibs-cbs-tabela-completa
- CBS e IBS na NFS-e: o que muda em 2027 — Emitiva: https://www.emitiva.com.br/blog/cbs-ibs-nfse-2027/
- IBS e CBS no Simples Nacional: datas e o que muda — CNOTAS: https://cnotas.com.br/ajuda/ibs-e-cbs-no-simples-nacional
- Reforma tributária para prestadores de serviços — Branê Contábil: https://branecontabil.com/reforma-tributaria
- Split payment: comunicado oficial RFB/CGIBS (30/12/2026) — Ministério da Fazenda: https://www.gov.br/fazenda/pt-br/assuntos/noticias/2026/dezembro/receita-federal-e-comite-gestor-do-ibs-anunciam-implementacao-gradual-do-split-payment-a-partir-de-2027
- Split payment: saiba quando começa — Administradores: https://www.administradores.com.br/noticias/split-payment-saiba-quando-comeca
- Leiaute do SPED Fiscal: blocos, registros e versões (020/2026, 021/2027) — NFE.io: https://nfe.io/blog/fiscal/leiaute-do-sped-fiscal-blocos-registros-e-versoes-da-efd-icms-ipi/
- SPED Fiscal na Reforma Tributária — Thomson Reuters: https://www.thomsonreuters.com.br/pt/reforma-tributaria/sped-fiscal.html

---

## 8. Status de implementação

### Fase 0 — ✅ Implementada (02/01/2027, branch `arena/90e142d9-kiteos`)

- **Schema** (`prisma/schema.prisma`): campos IBS/CBS/IS em `Invoice`, `InvoiceItem`,
  `ClientInvoice`, `ClientInvoiceItem` e `NfseServico` (CST, `cClassTrib`, bases,
  alíquotas e valores IBS-UF/Mun, CBS, IS, crédito presumido, `vNFTot`);
  `Part` com CST IBS/CBS + `cClassTrib`; `TaxRule` estendida (CST/`cClassTrib`,
  alíquotas IBS-UF/Mun/CBS/IS, NBS e vigência por competência).
- **Regime tributário da oficina**: campo `regimeTributario` (CRT 1/2/3) e flag
  `ibsCbsForaDoDas` (Simples optante pelo regime regular) em `Office`, com edição
  no Perfil da Oficina.
- **Importação de XML** (`src/lib/nfe/xml-parser.ts` + rotas `nfe/import` e
  `sefaz/importar`): leitura do grupo IBSCBS por item, do grupo IS e dos totais
  `IBSCBSTot`/`vNFTot`; valores persistidos e exibidos no detalhe financeiro da NF-e.
- **Cadastro**: campos CST IBS/CBS + `cClassTrib` no formulário de peças (com cópia
  automática na criação de peça pela conferência de recebimento) e na tela de
  Regras Fiscais (com colunas IBS/CBS na listagem).
- **Biblioteca** `src/lib/fiscal/reforma-tributaria.ts`: tabela de CSTs da NT
  2025.002, validadores de CST/`cClassTrib`, alíquotas de referência por
  competência (2026 teste → mar/2027 cobrança) e cálculo "por fora" por item
  (normal × Simples dentro/fora do DAS). Testes em
  `src/__tests__/fiscal/reforma-tributaria.test.ts` (19 casos).

### Próximas fases (pendentes)

- **Fase 1:** motor de cálculo por competência na emissão/simulador e SPED
  leiautes 020 (2026) / 021 (2027).
- **Fase 2:** autorização de NF-e à SEFAZ com grupo IBSCBS (hoje a emissão é
  registro local), DANFE novo leiaute, NFS-e padrão nacional e split payment.
- **Fase 3 (2029–2033):** percentuais anuais IBS × ICMS/ISS parametrizados.

### Fase 1 — ✅ Implementada (02/01/2027, branch `arena/c296e645-kiteos`)

- **Parâmetros por competência** (`parametrosPorCompetencia` em
  `src/lib/fiscal/reforma-tributaria.ts`): alíquotas de referência CBS/IBS,
  PIS/COFINS ativos até fev/2027, IPI zerado a partir de mar/2027 (exceto ZFM)
  e fator de transição de ICMS/ISS (100% até 2028; 90/80/70/60% em 2029–2032;
  0% em 2033). As alíquotas do IBS a partir de 2029 ficam parametrizáveis
  (dependem de lei do Comitê Gestor — Fase 3).
- **Motor completo do item** (`calcularTributosItem`): produto/serviço com
  ICMS, IPI, PIS, COFINS, ISSQN + IBS-UF/Mun, CBS e IS, separados em
  "por dentro" (reduzem o líquido) e "por fora" (só destacam), respeitando o
  regime da oficina (Simples dentro do DAS zera IBS/CBS na nota).
- **Simulador fiscal** (tela de NF-e): ganhou campo de **data da operação**;
  as alíquotas exibidas são as aplicadas pela competência (PIS/COFINS aparecem
  como extintos e o IPI zerado a partir de mar/2027) e nova seção
  "Reforma Tributária — IBS/CBS/IS (por fora)" com a fase vigente.
- **NF-e manual**: IBS/CBS/IS dos itens calculados automaticamente pelo motor
  (alíquotas da regra fiscal quando existe; CST/`cClassTrib` da peça vinculada
  ou da regra) e totais + `vNFTot` gravados — na importação de XML continuam
  prevalecendo os valores do documento do fornecedor.
- **SPED Fiscal**: `COD_VER` por competência — `019` (2025), `020` (2026) e
  `021` (2027+, com CNPJ alfanumérico no registro 0000); VL_DOC (C100/D100)
  inclui IBS/CBS/IS a partir de 2027 (em 2026 permanece o vNF), usando o
  `vNFTot` do documento quando presente; IBS/CBS/IS ficam fora do valor da
  operação (VL_OPR/C190), conforme a NT do leiaute. A rota do SPED deixou de
  forçar a versão `019` e devolve a versão efetivamente usada.
- **Testes**: 14 novos casos (parâmetros, motor 2026 × mar/2027 × 2030 × ZFM ×
  Simples, COD_VER e VL_DOC) — suíte fiscal+parser com 57/57 passando.
  Sem alteração de schema nesta fase (campos já criados na Fase 0).

### Fase 2 — ✅ Implementada (02/01/2027, branch `arena/bd0b7961-kiteos`)

- **Autorização de NF-e na SEFAZ** (`src/lib/nfe/xml-builder.ts`,
  `src/app/api/client-invoices/[id]/autorizar/route.ts`): monta o XML 4.00
  pré-assinatura a partir da nota de cliente persistida — grupo `IBSCBS` por
  item (CST, `cClassTrib`, `gIBSCBSBase` com créditos presumidos, `gIBSUF`,
  `gIBSMun`, `gCBS`), grupo `IS`, `ICMSTot` + `IBSCBSTot` e `vNF` com
  IBS/CBS/IS — assina via `signXml` (certificado A1 da oficina) e envia no
  serviço `NFeAutorizacao4` (indSinc=1, com a URL derivada da consulta por
  UF em `getAutorizacaoUrl`). Sucesso grava protocolo + XML autorizado
  (`nfeProc`) e status `AUTORIZADA`; lote 103/104 vira `PROCESSANDO_SEFAZ`
  (consulta de protocolo pela chave); rejeições (incl. códigos RT
  1020–1025/1115 adicionados ao dicionário) retornam mensagem amigável.
  Botão "Autorizar na SEFAZ" na lista de Notas Emitidas.
- **Cálculo na emissão local**: a criação da nota de cliente (venda PDV e OS)
  passou a usar o motor por competência por item — PIS/COFINS extintos e IPI
  zerado a partir de mar/2027, IBS/CBS/IS "por fora" (Simples dentro do DAS
  zera), classificação da peça (`Part`) complementada pela regra fiscal
  (`TaxRule`, com NBS) e totais IBSCBSTot persistidos.
- **DANFE novo leiaute** (`client-invoice-doc.tsx`): seção de impostos com
  base/valores IBS-UF, IBS-Mun, IBS, CBS e IS, total com IBS/CBS/IS
  (`vNF`), coluna CST IBS/CBS por item e protocolo/chave da SEFAZ quando
  autorizada.
- **NFS-e com IBS/CBS + DPS padrão nacional**: `calculateIssqn` ganhou
  IBS/CBS por fora (ISS com fator de transição, PIS/COFINS extintos em
  mar/2027); rotas `POST /api/nfse` e `/from-os` aceitam `nbs`, `cstIbsCbs`,
  `cClassTrib` e `padraoNacional` — o XML ABRASF municipal passa a incluir o
  bloco IBSCBS e, com `padraoNacional=true`, é gerada a DPS leiaute 1.02
  (NT 009/2026: `finNFSe` na raiz, CST/`cClassTrib` em `IBSCBS/valores/trib`)
  via `generateDpsXml`. A transmissão à Sefin Nacional/ADN ainda depende de
  homologação + dados cadastrais completos (IBGE, cIndOp, assinatura).
- **Split payment** (`src/lib/fiscal/split-payment.ts` +
  `venda-fiscal.ts`): cálculo facultativo B2B Pix/boleto a partir de
  mar/2027 (fora PF, cartões e dinheiro); PDV e pagamento posterior persistem
  `valorSplit`/`valorLiquido` na venda e no lançamento financeiro, exibidos
  no recibo do PDV. Sem execução de repasse (registro/simulação estruturada).
- **Calendário de obrigações**: DAS passa a indicar IBS/CBS a partir de 2027
  e nova obrigação mensal DCTFWeb (dia 15).
- **Schema**: `ClientInvoice.xmlAutorizado`, `NfseServico.padraoNacional`,
  `Sale`/`FinancialEntry.valorSplit` + `valorLiquido` (defaults seguros).
- **Testes**: 21 novos casos (split ×7, NFS-e/DPS ×4, XML/envelope/parser de
  autorização ×10) — suíte executável local com 114/114 passando (2 suítes
  antigas exigem deps não instaladas no sandbox: `jose`/`node-forge`).
