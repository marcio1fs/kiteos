/**
 * Tributos IBS/CBS/IS de uma venda (PDV) para o split payment (Fase 2).
 *
 * Resolve a classificação fiscal por item na mesma ordem da emissão de
 * NF-e de cliente: cadastro fiscal da peça (Part.cstIbsCbs/cClassTrib)
 * → regra fiscal (TaxRule por NCM/CFOP/UF) → alíquotas de referência da
 * competência. Retorna a soma IBS+CBS+IS dos itens (valores "por fora").
 */

import { db } from '@/lib/db';
import { calcularTributosItem, round2 } from './reforma-tributaria';

export interface ItemVendaFiscal {
  partId: string | null;
  valorTotal: number;
}

export async function calcularIbsCbsIsItens(
  officeId: string,
  items: ItemVendaFiscal[],
  competencia: Date = new Date(),
): Promise<number> {
  if (!items.length) return 0;

  const office = await db.office.findUnique({
    where: { id: officeId },
    select: { regimeTributario: true, ibsCbsForaDoDas: true, state: true },
  });
  const officeState = office?.state || 'BA';

  let total = 0;
  for (const item of items) {
    const part = item.partId
      ? await db.part.findUnique({
          where: { id: item.partId },
          select: { ncm: true, cfop: true, cstIbsCbs: true, cClassTrib: true },
        })
      : null;

    let cstIbsCbs: string | null = part?.cstIbsCbs || null;
    let aliqIbsUf: number | undefined;
    let aliqIbsMun: number | undefined;
    let aliqCbs: number | undefined;
    let aliqIs: number | undefined;

    if (part?.ncm && part?.cfop) {
      const taxRule = await db.taxRule.findFirst({
        where: { ncm: part.ncm, cfop: part.cfop, state: officeState, active: true, officeId },
      });
      if (taxRule) {
        if (taxRule.cstIbsCbs) cstIbsCbs = taxRule.cstIbsCbs;
        aliqIbsUf = Number(taxRule.aliqIbsUf) || undefined;
        aliqIbsMun = Number(taxRule.aliqIbsMun) || undefined;
        aliqCbs = Number(taxRule.aliqCbs) || undefined;
        aliqIs = Number(taxRule.aliqIs) || undefined;
      }
    }

    const tributos = calcularTributosItem({
      tipo: 'PRODUTO',
      valor: item.valorTotal,
      competencia,
      regimeTributario: office?.regimeTributario,
      ibsCbsForaDoDas: office?.ibsCbsForaDoDas,
      aliqIbsUf,
      aliqIbsMun,
      aliqCbs,
      aliqIs,
      cstIbsCbs,
    });
    total = round2(total + tributos.totalIbsCbsIs);
  }

  return total;
}
