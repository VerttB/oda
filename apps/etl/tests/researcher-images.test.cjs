const { test } = require('node:test');
const assert = require('node:assert/strict');
const { researcherImageReference } = require('../dist/lattes/images');
const id = '1234567890123456';

test('ETL preserva referencias duraveis e rejeita foto de outro pesquisador ou URL temporaria', () => {
  const reference = `s3://imagens/pesquisadores/${id}`;
  assert.equal(researcherImageReference({ imageUrl: reference }, id), reference);
  assert.equal(researcherImageReference({ imageUrl: `/static/${id}.png` }, id), `/static/${id}.png`);
  assert.throws(() => researcherImageReference({ imageUrl: 's3://imagens/pesquisadores/9999999999999999' }, id));
  assert.throws(() => researcherImageReference({ imageUrl: 'https://s3.test/foto?X-Amz-Signature=fixture' }, id));
  assert.equal(researcherImageReference({ imageUrl: null }, '0000000000000000'), undefined);
});
