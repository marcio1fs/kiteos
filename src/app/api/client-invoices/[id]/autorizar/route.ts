import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { db } from '@/lib/db';
import { requireAuth, auditLog } from '@/lib/auth';
import { buildNfeXml, documentoTemIbsCbs, type NfeItemInput } from '@/lib/nfe/xml-builder';
import { signXml } from '@/lib/sefaz/xml-signer';
import { autorizarNfe } from '@/lib/sefaz/sefaz-client';
import { decryptFileContent, decryptPassword } from '@/lib/sefaz/certificate';
import type { Ambiente } from '@/lib/sefaz/endpoints';

/**
 * POST /api/client-invoices/[id]/autorizar
 *
 * Autoriza a NF-e de saída na SEFAZ (NFeAutorizacao4):
 * monta o XML 4.00 com grupo IBSCBS/IS (NT 2025.002-RTC) a partir dos
 * valores já calculados na criação da nota, assina com o certificado
 * digital A1 da oficina e envia (indSinc=1).
 *
 * - cStat 100: grava protocolo + XML autorizado (nfeProc), status AUTORIZADA
 * - cStat 103/104: lote em processamento — consultar protocolo pela chave
 * - rejeição: retorna a mensagem amigável (ex.: 1020-1025, 1115 da RT)
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const auth = await requireAuth(request);
    if (!auth.payload) {
      return NextResponse.json({ success: false, error: auth.error.message }, { status: auth.error.status });
    }
    const { officeId, userId } = auth.payload;

    const invoice = await db.clientInvoice.findFirst({
      where: { id, officeId, deleted: false },
      include: {
        items: { where: { deleted: false }, orderBy: { createdAt: 'asc' } },
        office: true,
      },
    });

    if (!invoice) {
      return NextResponse.json({ success: false, error: 'Nota fiscal não encontrada' }, { status: 404 });
    }

    if (invoice.protocoloAutorizacao) {
      return NextResponse.json({
        success: true,
        data: {
          id: invoice.id,
          status: invoice.status,
          protocolo: invoice.protocoloAutorizacao,
          chave: invoice.chave,
          jaAutorizada: true,
        },
        message: 'NF-e já autorizada na SEFAZ',
      });
    }

    if (invoice.status === 'CANCELADA') {
      return NextResponse.json({ success: false, error: 'Nota fiscal cancelada não pode ser autorizada' }, { status: 400 });
    }

    if (!invoice.chave) {
      return NextResponse.json({ success: false, error: 'Nota fiscal sem chave de acesso — não pode ser autorizada' }, { status: 400 });
    }

    // Certificado digital ativo da oficina
    const certificado = await db.certificadoDigital.findFirst({
      where: { officeId, ativo: true, deleted: false },
      orderBy: { createdAt: 'desc' },
    });
    if (!certificado) {
      return NextResponse.json(
        { success: false, error: 'Nenhum certificado digital ativo encontrado. Cadastre o certificado A1 da oficina para autorizar NF-e na SEFAZ.' },
        { status: 400 },
      );
    }

    let pfx: string | undefined;
    let passphrase: string | undefined;
    try {
      if (certificado.arquivoContent && certificado.senhaCriptografada) {
        pfx = decryptFileContent(certificado.arquivoContent);
        passphrase = decryptPassword(certificado.senhaCriptografada);
      }
    } catch (certError) {
      logger.error('Erro ao descriptografar certificado para autorização NF-e:', {
        error: certError instanceof Error ? certError.message : String(certError),
      });
    }
    if (!pfx || !passphrase) {
      return NextResponse.json({ success: false, error: 'Não foi possível carregar o certificado digital da oficina' }, { status: 500 });
    }

    const ambiente = (['HOMOLOGACAO', 'PRODUCAO'].includes(certificado.ambiente) ? certificado.ambiente : 'HOMOLOGACAO') as Ambiente;
    const uf = (certificado.uf || invoice.office.state || 'BA').toUpperCase();

    const totais = {
      subtotal: Number(invoice.subtotal),
      desconto: Number(invoice.desconto),
      frete: 0,
      seguro: 0,
      outrasDespesas: 0,
      baseIcms: Number(invoice.baseIcms),
      valorIcms: Number(invoice.valorIcms),
      valorIpi: Number(invoice.valorIpi),
      valorPis: Number(invoice.valorPis),
      valorCofins: Number(invoice.valorCofins),
      baseIbsCbs: Number(invoice.baseIbsCbs),
      valorIbsUf: Number(invoice.valorIbsUf),
      valorIbsMun: Number(invoice.valorIbsMun),
      valorIbs: Number(invoice.valorIbs),
      valorCbs: Number(invoice.valorCbs),
      valorIs: Number(invoice.valorIs),
    };

    const items: NfeItemInput[] = invoice.items.map((item) => ({
      descricao: item.descricao,
      ncm: item.ncm,
      cfop: item.cfop,
      cst: item.cst,
      csosn: item.csosn,
      quantidade: Number(item.quantidade),
      unidade: item.unidade,
      valorUnitario: Number(item.valorUnitario),
      valorTotal: Number(item.valorTotal),
      baseIcms: Number(item.baseIcms),
      valorIcms: Number(item.valorIcms),
      valorIpi: Number(item.valorIpi),
      cstIpi: item.cstIpi,
      valorPis: Number(item.valorPis),
      cstPis: item.cstPis,
      valorCofins: Number(item.valorCofins),
      cstCofins: item.cstCofins,
      cstIbsCbs: item.cstIbsCbs,
      cClassTrib: item.cClassTrib,
      baseIbsCbs: Number(item.baseIbsCbs),
      aliqIbsUf: Number(item.aliqIbsUf),
      valorIbsUf: Number(item.valorIbsUf),
      aliqIbsMun: Number(item.aliqIbsMun),
      valorIbsMun: Number(item.valorIbsMun),
      valorIbs: Number(item.valorIbs),
      aliqCbs: Number(item.aliqCbs),
      valorCbs: Number(item.valorCbs),
      valorIs: Number(item.valorIs),
    }));

    // Grupo IBSCBS obrigatório para operações a partir da NT 2025.002
    // (regime regular desde ago/2026; Simples a partir de mar/2027) ou
    // quando há valores de IBS/CBS/IS calculados no documento.
    const competenciaIbsCbs = invoice.dataEmissao.getTime() >= Date.UTC(2026, 7, 3);
    const incluirIbsCbs = documentoTemIbsCbs(totais) || competenciaIbsCbs;

    const xml = buildNfeXml({
      chave: invoice.chave,
      numero: invoice.number,
      serie: invoice.serie,
      modelo: invoice.modelo || '55',
      naturezaOperacao: invoice.naturezaOperacao || (invoice.type === 'SERVICO' ? 'PRESTACAO DE SERVICO' : 'VENDA DE PRODUTO'),
      finalidade: invoice.finalidade || '1',
      formaPagamento: invoice.formaPagamento || '0',
      consumidorFinal: invoice.consumidorFinal || '1',
      tipoOperacao: '1',
      dhEmissao: invoice.dataEmissao,
      ambiente,
      incluirIbsCbs,
      emitente: {
        cnpj: invoice.office.cnpj,
        razaoSocial: invoice.office.name,
        regimeTributario: invoice.office.regimeTributario,
        logradouro: invoice.office.address,
        municipio: invoice.office.city,
        uf: invoice.office.state,
        cep: invoice.office.zipCode,
        telefone: invoice.office.phone,
      },
      destinatario: {
        cpfCnpj: invoice.destCpfCnpj,
        nome: invoice.destNome,
        inscricaoEstadual: invoice.destIe,
        logradouro: invoice.destEndereco,
        municipio: invoice.destCidade,
        uf: invoice.destEstado,
        cep: invoice.destCep,
        telefone: invoice.destTelefone,
      },
      items,
      totais,
      modFrete: invoice.modFrete || '9',
      observacao: invoice.observacao || undefined,
    });

    // Assinatura digital da tag infNFe (XMLDSig C14N)
    const assinatura = signXml({ xml, tagToSign: 'infNFe', pfx, passphrase });
    if (!assinatura.success) {
      logger.error('Falha ao assinar XML da NF-e:', { error: assinatura.error });
      return NextResponse.json(
        { success: false, error: 'Falha ao assinar o XML da NF-e com o certificado digital. Verifique o certificado da oficina.' },
        { status: 500 },
      );
    }

    const resultado = await autorizarNfe(assinatura.signedXml, {
      ambiente,
      uf,
      cnpjCpf: certificado.cnpjCpf || invoice.office.cnpj,
      pfx,
      passphrase,
      idLote: invoice.chave.slice(2, 17),
      indSinc: 1,
    });

    const dados = resultado.data;

    if (resultado.success && dados?.autorizada) {
      const nfeLimpo = assinatura.signedXml.replace(/^<\?xml[^>]*>\s*/, '');
      const xmlAutorizado = `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">${nfeLimpo}${dados.protNfeXml || ''}</nfeProc>`;

      const atualizada = await db.clientInvoice.update({
        where: { id: invoice.id },
        data: {
          status: 'AUTORIZADA',
          protocoloAutorizacao: dados.protocolo,
          xmlAutorizado,
        },
      });

      await auditLog({
        action: 'UPDATE',
        entity: 'ClientInvoice',
        entityId: invoice.id,
        details: JSON.stringify({
          acao: 'AUTORIZACAO_SEFAZ',
          protocolo: dados.protocolo,
          cStat: dados.cStat,
          ambiente,
          chave: invoice.chave,
        }),
        userId,
        officeId,
      });

      return NextResponse.json({
        success: true,
        data: {
          id: atualizada.id,
          status: atualizada.status,
          protocolo: dados.protocolo,
          cStat: dados.cStat,
          xMotivo: dados.xMotivo,
          chave: invoice.chave,
          ambiente,
        },
        message: 'NF-e autorizada na SEFAZ',
      });
    }

    // Lote recebido, ainda processando (indSinc=1 raramente; recibo p/ consulta)
    if (dados && ['103', '104'].includes(dados.cStat)) {
      await db.clientInvoice.update({
        where: { id: invoice.id },
        data: { status: 'PROCESSANDO_SEFAZ' },
      });
      await auditLog({
        action: 'UPDATE',
        entity: 'ClientInvoice',
        entityId: invoice.id,
        details: JSON.stringify({ acao: 'AUTORIZACAO_SEFAZ_PROCESSANDO', nRecibo: dados.nRecibo, cStat: dados.cStat, ambiente }),
        userId,
        officeId,
      });
      return NextResponse.json({
        success: true,
        data: {
          id: invoice.id,
          status: 'PROCESSANDO_SEFAZ',
          nRecibo: dados.nRecibo,
          cStat: dados.cStat,
          xMotivo: dados.xMotivo,
          chave: invoice.chave,
          ambiente,
        },
        message: 'Lote recebido pela SEFAZ — consulte o protocolo pela chave de acesso em instantes.',
      });
    }

    // Rejeição SEFAZ (não grava protocolo; documento segue editável localmente)
    await auditLog({
      action: 'UPDATE',
      entity: 'ClientInvoice',
      entityId: invoice.id,
      details: JSON.stringify({
        acao: 'AUTORIZACAO_SEFAZ_REJEITADA',
        cStat: dados?.cStat || null,
        xMotivo: dados?.xMotivo || resultado.error || null,
        ambiente,
      }),
      userId,
      officeId,
    });

    return NextResponse.json(
      {
        success: false,
        error: resultado.friendlyError || dados?.xMotivo || 'NF-e rejeitada pela SEFAZ',
        data: {
          cStat: dados?.cStat || null,
          xMotivo: dados?.xMotivo || null,
          chave: invoice.chave,
          ambiente,
        },
      },
      { status: 422 },
    );
  } catch (error) {
    logger.error('Error authorizing NF-e:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ success: false, error: 'Erro ao autorizar NF-e na SEFAZ' }, { status: 500 });
  }
}
