-- Registros antigos não possuem comprovação de conclusão das duas fontes.
ALTER TABLE public.producao ADD COLUMN enriquecida BOOLEAN NOT NULL DEFAULT false;

-- Alterações posteriores na identidade bibliográfica invalidam a conclusão anterior,
-- inclusive quando feitas pela API administrativa ou scripts de manutenção.
CREATE FUNCTION public.invalidar_enriquecimento_producao() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.enriquecida := false;
    RETURN NEW;
END;
$$;

CREATE TRIGGER producao_invalidar_enriquecimento
BEFORE UPDATE OF doi, tipo ON public.producao
FOR EACH ROW WHEN (OLD.enriquecida AND (OLD.doi IS DISTINCT FROM NEW.doi OR OLD.tipo IS DISTINCT FROM NEW.tipo))
EXECUTE FUNCTION public.invalidar_enriquecimento_producao();
