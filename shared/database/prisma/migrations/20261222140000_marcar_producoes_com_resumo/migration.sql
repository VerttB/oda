-- Critério acordado para o acervo existente: resumo com conteúdo indica enriquecimento.
-- A atualização preserva os demais campos e as marcações já existentes.
UPDATE public.producao
SET enriquecida = true
WHERE enriquecida = false
  AND resumo IS NOT NULL
  AND resumo ~ '[^[:space:]]';
