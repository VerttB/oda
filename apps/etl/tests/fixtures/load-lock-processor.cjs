// Usa os processadores reais; persistência e processamento são substituídos por
// operações sintéticas para observar a propagação do cancelamento no subprocesso.
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.ODA_LOCK_FIXTURE_ROOT;
const group = process.env.ODA_LOCK_FIXTURE_KIND === 'group';
const label = group ? 'group' : 'researcher';
const first = path.join(root, `${label}-first`);
const release = path.join(root, `${label}-release`);
const effects = path.join(root, `${label}-effects`);

function replace(name, exports) {
    const id = require.resolve(name);
    require.cache[id] = { id, filename: id, loaded: true, exports };
}
replace('../../dist/queue/database', { prisma: {} });
replace('../../dist/queue/etlRepository', { EtlQueueRepository: class {
    async begin() { return { cached: null, fence: { pipelineId: 'teste', itemId: 'teste', attempt: 1 } }; }
    async settle() { fs.appendFileSync(effects, 'settle\n'); }
} });
replace('../../dist/commom/etlFile', {
    EtlInputError: class extends Error {},
    resolveEtlFile: () => '/arquivo-sintetico.json', assertFileHash: () => {},
});
async function load(report, assertActive) {
    if (!fs.existsSync(first)) {
        fs.writeFileSync(first, 'iniciou', { flag: 'wx' });
        while (!fs.existsSync(release)) await new Promise(resolve => setTimeout(resolve, 25));
        try {
            assertActive();
        } catch (error) {
            fs.writeFileSync(path.join(root, `${label}-stale-cancelled`), 'cancelada');
            throw error;
        }
    }
    assertActive();
    await report({ etapa: 'MOVENDO_ARQUIVO', percentual: 95 });
    fs.appendFileSync(effects, 'carga\n');
    return { arquivoMovido: true };
}
replace('../../dist/dgpEtl', { processGroupEtlFile: (_file, _id, report, _scope, check) => load(report, check) });
replace('../../dist/lattesEtl', { processResearcherEtlFile: (_file, _id, report, check) => load(report, check) });
const processor = require(group ? '../../dist/queue/groups/groupProcessor' : '../../dist/queue/researchers/researcherProcessor').default;
module.exports = (job, token, signal) => processor(job, token, signal);
