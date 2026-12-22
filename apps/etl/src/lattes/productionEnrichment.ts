import { PrismaClient, TipoProducao } from '@oda/database';
import { isValidPublicationYear, linkProductionDoi, linkProductionQualis } from './enrichment';
import { createOpenAlexLookup } from './openAlexLookup';
import { chunkArray, ResearcherProductionInput } from './productions';
import { stripHtml } from '../commom/normalize';

export async function enrichResearcherProductions(
    db: PrismaClient,
    items: ResearcherProductionInput[],
    report: (processed: number, total: number) => Promise<void>,
    assertActive: () => void,
    signal?: AbortSignal,
): Promise<ResearcherProductionInput[]> {
    const dois = [...new Set(items.map(item => item.doi).filter(Boolean))];
    const enriched = new Map<string, string>();
    // A identidade por DOI permanece exata até a correção das colisões legadas.
    for (const lote of chunkArray(dois, 500)) {
        assertActive();
        const rows = await db.producao.findMany({
            where: { doi: { in: lote }, enriquecida: true },
            select: { doi: true, id: true },
        });
        for (const row of rows) if (row.doi) enriched.set(row.doi, row.id);
    }
    const lookupOpenAlex = createOpenAlexLookup(db, signal);
    const doiRequests = new Map<string, ReturnType<typeof linkProductionDoi>>();
    const result: ResearcherProductionInput[] = [];

    for (const [index, item] of items.entries()) {
        assertActive();
        const existingId = item.doi ? enriched.get(item.doi) : undefined;
        if (existingId) {
            result.push({ ...item, openAlex: null, enriquecimentoExistenteId: existingId });
        } else if (!item.doi) {
            result.push({ ...item, openAlex: null, enriquecida: false });
        } else {
            const article = item.tipo === TipoProducao.ARTIGO;
            let doiData: Awaited<ReturnType<typeof linkProductionDoi>>;
            if (article) {
                let request = doiRequests.get(item.doi);
                if (!request) {
                    request = linkProductionDoi(item.doi, signal);
                    doiRequests.set(item.doi, request);
                }
                doiData = await request;
                assertActive();
            }
            const openAlex = await lookupOpenAlex(item.doi);
            assertActive();
            const anoOpenAlex = openAlex?.publicationYear;
            const issn = article ? item.issn || doiData?.issn || openAlex?.issn : openAlex?.issn || item.issn;
            const abstract = doiData?.abstract || openAlex?.abstract || item.resumo;
            result.push({
                ...item,
                ano: isValidPublicationYear(anoOpenAlex) ? anoOpenAlex : item.ano,
                anoFonte: isValidPublicationYear(anoOpenAlex) ? 'OPENALEX' : item.anoFonte,
                issn: issn || null,
                qualis: article && issn ? await linkProductionQualis(issn) : item.qualis,
                resumo: abstract ? stripHtml(abstract) : null,
                veiculo: doiData?.publisher || item.veiculo,
                url: doiData?.licenseUrl || item.url,
                openAlex: openAlex ?? null,
                // Artigos usam as duas fontes; livros preservam a regra existente de OpenAlex.
                enriquecida: Boolean(openAlex && (!article || doiData)),
            });
        }
        await report(index + 1, items.length);
    }
    return result;
}
