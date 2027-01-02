/**
 * Index de exportação do módulo SEFAZ
 */

export { getSefazEndpoint, getUfFromChave, getSupportedUfs, getAutorizacaoUrl, type Ambiente, type SefazEndpoint } from './endpoints'
export { buildConsultaProtocoloEnvelope, buildDownloadNfeEnvelope, buildStatusServicoEnvelope, buildAutorizacaoEnvelope } from './soap-builder'
export { encryptPassword, decryptPassword, encryptFileContent, decryptFileContent, validatePfxBasic, maskSensitiveData, getCertificateDetails } from './certificate'
export { parseConsultaProtocoloResponse, parseDownloadNfeResponse, parseStatusServicoResponse, parseAutorizacaoResponse, mapSefazErrorToFriendly, type SefazConsultaResult, type SefazDownloadResult, type SefazAutorizacaoResult } from './response-parser'
export { consultaProtocolo, downloadNfe, consultaStatusServico, autorizarNfe, type SefazClientConfig, type SefazConsultaResponse, type SefazDownloadResponse, type SefazStatusResponse, type SefazAutorizacaoResponse } from './sefaz-client'
export { checkRateLimit, applyRateLimit, type RateLimitType, type RateLimitResult } from './rate-limiter'
export { createImportJob, getImportJob, listImportJobs, startAsyncProcessing, type ImportJob, type ImportJobStatus } from './import-queue'
export { enviarManifestacao, buildManifestacaoEnvelope, parseManifestacaoResponse, mapManifestacaoErrorToFriendly, MANIFESTACAO_EVENTOS, type TipoManifestacao, type ManifestacaoConfig, type ManifestacaoResult } from './manifestacao'
export { extractPfxData, canonicalizeC14N, signXml, verifyXmlSignature, type ExtractedCertData, type SignXmlOptions, type SignXmlResult } from './xml-signer'
export { sefazSoapRequest, type SefazHttpRequestOptions, type SefazHttpResponse } from './mtls-client'
