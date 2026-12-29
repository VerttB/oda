import {
    Prisma,
    PrismaClient,
    Qualis,
    TipoProducao,
} from '@oda/database';
import { DefaultArgs } from '../../../../shared/database/generated/prisma/runtime/client';
import { isValidPublicationYear, linkProductionQualis, parsePublicationYear } from './enrichment';
import { classificationLockKeys, OpenAlexEvidence, saveClassification } from './saveClassification';

type TransactionClient = Omit<
    PrismaClient<Prisma.PrismaClientOptions, Prisma.LogLevel, DefaultArgs>,
    '$connect' | '$disconnect' | '$on' | '$use' | '$extends'
>;

export type ResearcherProductionInput = {
    titulo: string;
    ano: number | null;
    anoFonte?: 'LATTES' | 'OPENALEX';
    tipo: TipoProducao;
    doi: string | null;
    url: string | null;
    veiculo: string | null;
    issn: string | null;
    qualis: Qualis | null;
    resumo: string | null;
    openAlex?: OpenAlexEvidence | null;
    enriquecida?: boolean;
    enriquecimentoExistenteId?: string;
};

type ExistingProductionMatch = {
    id: string;
    tituloNormalizado: string;
    ano: number | null;
    doi: string | null;
    url: string | null;
    veiculo: string | null;
    resumo: string | null;
    issn: string | null;
    qualis: Qualis | null;
    enriquecida: boolean;
};

const tipoProducaoDbValue: Record<TipoProducao, string> = {
    [TipoProducao.ARTIGO]: 'artigo',
    [TipoProducao.LIVROCAPITULO]: 'livro_capitulo',
    [TipoProducao.OUTRA]: 'outra',
};

type TitleLookup = {
    position: number;
    item: ResearcherProductionInput;
};

type TitleMatches = {
    titleKey: string;
    candidates: ExistingProductionMatch[];
};

const productionFields = Prisma.sql`
    p.id, lower(p.titulo) AS "tituloNormalizado", p.ano,
    p.doi, p.url, p.veiculo, p.resumo, p.issn, p.qualis, p.enriquecida
`;

async function findByDois(tx: TransactionClient, items: ResearcherProductionInput[]) {
    const dois = [...new Set(items.map(item => item.doi).filter(Boolean))];
    if (!dois.length) return new Map<string, ExistingProductionMatch>();
    const rows = await tx.$queryRaw<ExistingProductionMatch[]>(Prisma.sql`
        SELECT ${productionFields} FROM public.producao p
        WHERE p.doi IN (${Prisma.join(dois)})
    `);
    return new Map(rows.map(row => [row.doi, row]));
}

async function findByTitles(tx: TransactionClient, lookups: TitleLookup[]) {
    const matches = new Map<number, TitleMatches>();
    if (!lookups.length) return matches;

    const input = lookups.map(({ position, item }) => ({
        position, titulo: item.titulo, ano: item.ano,
        tipo: tipoProducaoDbValue[item.tipo], doi: item.doi,
    }));

    // O índice (ano, lower(titulo)) é aplicável também quando o ano é nulo.
    // LIMIT 2 por entrada preserva a detecção de ambiguidade sem carregar
    // todos os registros com o mesmo título.
    const titleCondition = Prisma.sql`
        lower(p.titulo) = lower(entrada.titulo)
        AND p.tipo = entrada.tipo::tipo_producao
        AND (entrada.doi IS NULL OR p.doi IS NULL)
    `;
    const rows = await tx.$queryRaw<Array<ExistingProductionMatch & { position: number; titleKey: string }>>(Prisma.sql`
        SELECT entrada.position, lower(entrada.titulo) AS "titleKey", candidato.*
        FROM jsonb_to_recordset(${JSON.stringify(input)}::jsonb)
            AS entrada(position int, titulo text, ano int, tipo text, doi text)
        LEFT JOIN LATERAL (
            SELECT ${productionFields} FROM public.producao p
            WHERE p.ano = entrada.ano AND ${titleCondition}
            UNION ALL
            SELECT ${productionFields} FROM public.producao p
            WHERE entrada.ano IS NULL AND p.ano IS NULL AND ${titleCondition}
            LIMIT 2
        ) candidato ON true
    `);
    for (const row of rows) {
        const match = matches.get(row.position) ?? { titleKey: row.titleKey, candidates: [] };
        if (row.id) match.candidates.push(row);
        matches.set(row.position, match);
    }
    return matches;
}

export function chunkArray<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let index = 0; index < items.length; index += size) {
        chunks.push(items.slice(index, index + size));
    }
    return chunks;
}

export async function buildResearcherProductions(
    artigos: any[],
    livrosCapitulos: any[],
): Promise<ResearcherProductionInput[]> {
    const producoes: ResearcherProductionInput[] = [];

    for (const artigo of artigos) {
        if (!artigo.titulo) continue;

        const ano = parsePublicationYear(artigo.ano);
        const cleanDoi = artigo.doi ? artigo.doi.trim() : null;
        const issn = artigo.issn || artigo.ISSN || null;
        const qualis = issn ? await linkProductionQualis(issn) : null;

        producoes.push({
            titulo: artigo.titulo.trim(),
            ano,
            anoFonte: artigo.anoFonte,
            tipo: TipoProducao.ARTIGO,
            doi: cleanDoi || null,
            url: artigo.url || null,
            veiculo: artigo.veiculo || null,
            issn: issn || null,
            qualis: qualis || null,
            resumo: artigo.resumo || null,
            openAlex: artigo.openAlex ?? null,
        });
    }

    for (const livro of livrosCapitulos) {
        if (!livro.titulo) continue;

        const anoOpenAlex = livro.openAlex?.publicationYear;
        const ano = isValidPublicationYear(anoOpenAlex) ? anoOpenAlex : parsePublicationYear(livro.ano);
        const cleanDoi = livro.doi ? livro.doi.trim() : null;
        producoes.push({
            titulo: livro.titulo.trim(),
            ano,
            anoFonte: isValidPublicationYear(anoOpenAlex) ? 'OPENALEX' : 'LATTES',
            tipo: TipoProducao.LIVROCAPITULO,
            doi: cleanDoi || null,
            url: livro.url || null,
            veiculo: livro.editora || livro.veiculo || null,
            issn: livro.openAlex?.issn || null,
            qualis: null,
            resumo: livro.openAlex?.abstract || null,
            openAlex: livro.openAlex ?? null,
        });
    }

    return producoes;
}

export async function saveResearcherProductionsBatch(
    tx: TransactionClient,
    pesquisadorId: string,
    producoes: ResearcherProductionInput[],
) {
    // Lotes de autores distintos podem conter as mesmas produções.
    // Ordenação global dos locks evita deadlocks entre lotes com ordem diferente.
    const keys=[...new Set(producoes.filter(p=>p.titulo).flatMap(p=>[
        'titulo:'+p.titulo.toLocaleLowerCase('pt-BR')+':'+p.ano+':'+p.tipo,
        ...(p.doi?['doi:'+p.doi.toLocaleLowerCase('en-US')]:[]),
        ...(p.doi && p.openAlex ? classificationLockKeys(p.doi, p.openAlex) : []),
    ]))];
    if(keys.length) await tx.$queryRaw`
        SELECT pg_advisory_xact_lock(k)::text FROM (
          SELECT DISTINCT hashtextextended(value,0) k FROM unnest(${keys}::text[]) value ORDER BY k
        ) locks
    `;
    const items = producoes.filter(item => item.titulo);
    const byDoi = await findByDois(tx, items);
    const unresolved = items.flatMap((item, position) =>
        !item.doi || !byDoi.has(item.doi) ? [{ position, item }] : []);
    const byTitle = await findByTitles(tx, unresolved);
    const modifiedTitles = new Set<string>();
    const productionIds = new Set<string>();

    for (const [position, item] of items.entries()) {
        let producao = byDoi.get(item.doi) ?? null;
        let titleKey = producao?.tituloNormalizado;
        if (!producao) {
            let match = byTitle.get(position)!;
            // Uma obra criada ou atualizada anteriormente no mesmo lote pode
            // alterar os candidatos de um título repetido. Releia só esse caso.
            if (modifiedTitles.has(match.titleKey)) {
                match = (await findByTitles(tx, [{ position, item }])).get(position)!;
            }
            titleKey = match.titleKey;
            const producoesEncontradas = match.candidates;

            if (producoesEncontradas.length > 1 && !item.doi) {
                throw new Error(
                    `Correspondência ambígua para produção sem DOI (ano: ${item.ano ?? 'ausente'}, tipo: ${item.tipo}); ` +
                    'mais de um registro possui o mesmo título, ano e tipo.',
                );
            }

            if (producoesEncontradas.length > 1 && item.doi) {
                console.warn(
                    '[ETL] Correspondência ambígua com DOI; será criado um registro identificado pelo DOI.',
                    { ano: item.ano, candidatosSemDoi: producoesEncontradas.length },
                );
            } else {
                producao = producoesEncontradas[0] ?? null;
            }
        }

        if (item.enriquecimentoExistenteId && (producao?.id !== item.enriquecimentoExistenteId || !producao.enriquecida)) {
            throw new Error('A produção enriquecida mudou durante a carga; tente novamente.');
        }

        // Uma obra legada com resumo pode ter sido marcada mesmo sem DOI.
        // Se um DOI aparecer posteriormente, a identidade precisa ser completada.
        const novoDoi = Boolean(producao && !producao.doi && item.doi);
        const jaEnriquecida = producao?.enriquecida === true && !novoDoi;
        const novaProducao = !producao;
        const enriquecida = Boolean(item.enriquecida && item.doi && item.openAlex);
        if (!producao) {
            const saved = await tx.producao.create({
                data: {
                    titulo: item.titulo,
                    ano: item.ano,
                    tipo: item.tipo,
                    doi: item.doi,
                    url: item.url,
                    veiculo: item.veiculo,
                    issn: item.issn,
                    qualis: item.qualis,
                    resumo: item.resumo,
                    enriquecida,
                },
            });
            producao = { ...saved, tituloNormalizado: titleKey };
            modifiedTitles.add(titleKey);
        } else if (!jaEnriquecida) {
            const deveAtualizarAno = isValidPublicationYear(item.ano)
                && (item.anoFonte === 'OPENALEX' || !isValidPublicationYear(producao.ano));
            const changes = {
                ano: deveAtualizarAno ? item.ano : producao.ano,
                doi: item.doi || producao.doi,
                veiculo: item.veiculo || producao.veiculo,
                url: item.url || producao.url,
                resumo: item.resumo || producao.resumo,
                issn: item.issn || producao.issn,
                qualis: item.qualis || producao.qualis,
                enriquecida,
            };
            if (Object.entries(changes).some(([field, value]) => producao[field] !== value)) {
                const saved = await tx.producao.update({ where: { id: producao.id }, data: changes });
                modifiedTitles.add(producao.tituloNormalizado);
                producao = { ...saved, tituloNormalizado: producao.tituloNormalizado };
            }
        }

        if (producao.doi) byDoi.set(producao.doi, producao);

        productionIds.add(producao.id);
        if (!jaEnriquecida && item.doi && item.openAlex) {
            await saveClassification(tx, producao.id, item.doi, item.openAlex, !novaProducao);
            // O trigger invalida o enriquecimento anterior ao alterar o DOI.
            // Após confirmar todas as fontes nesta transação, publica a nova marcação.
            if (novoDoi && enriquecida && !producao.enriquecida) {
                await tx.producao.update({ where: { id: producao.id }, data: { enriquecida: true } });
                producao.enriquecida = true;
            }
        }
    }

    // A chave composta garante idempotência e preserva a ordem de autoria existente.
    // A carga dos vínculos continua na mesma transação das produções.
    if (productionIds.size) {
        await tx.producaoPesquisador.createMany({
            data: [...productionIds].map(producaoId => ({ producaoId, pesquisadorId })),
            skipDuplicates: true,
        });
    }
}
