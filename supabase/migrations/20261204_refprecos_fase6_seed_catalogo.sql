-- ============================================================================
-- SIGERD - Módulo de Referenciais de Preços e Composições de Custos
-- FASE 6: Seed do Catálogo Central de Composições do Manual (SEM PREÇOS)
-- ============================================================================
-- Os preços entram exclusivamente por importação ou consulta Neon sob demanda.
-- Grupo SER (SER-001..003) entra com calculavel = false (fora da v1).
-- ============================================================================

INSERT INTO public.refprecos_composicoes (
    tenant_id, escopo, codigo, grupo, descricao, unidade_medicao,
    tipo_volume, tipo_calculo, calculavel, variaveis_entrada, versao, situacao
) VALUES
-- LIM — Limpeza e remoção
(NULL, 'central', 'LIM-001', 'LIM', 'Limpeza manual de vias públicas após inundação', 'm²', 'nao_aplicavel', 'composto_itens', true,
 '[{"nome":"area","label":"Área limpa","unidade":"m²"},{"nome":"horas","label":"Horas trabalhadas","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'LIM-002', 'LIM', 'Limpeza mecanizada de vias públicas', 'h', 'nao_aplicavel', 'composto_itens', true,
 '[{"nome":"horas","label":"Horas de operação","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'LIM-003', 'LIM', 'Remoção de lama e sedimentos', 'm³', 'corte', 'volume_empolado', true,
 '[{"nome":"volume_corte","label":"Volume no corte","unidade":"m³"},{"nome":"fator_empolamento","label":"Fator de empolamento","unidade":"fator"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'LIM-004', 'LIM', 'Remoção de árvores e galhos', 'm³', 'nao_aplicavel', 'composto_itens', true,
 '[{"nome":"volume","label":"Volume removido","unidade":"m³"}]'::jsonb, 1, 'ativa'),

-- DES — Desobstrução e deslizamentos
(NULL, 'central', 'DES-001', 'DES', 'Remoção de barreira em estrada', 'm³', 'corte', 'volume_empolado', true,
 '[{"nome":"volume_corte","label":"Volume no corte","unidade":"m³"},{"nome":"fator_empolamento","label":"Fator de empolamento","unidade":"fator"},{"nome":"horas_escavadeira","label":"Horas de escavadeira","unidade":"h"},{"nome":"horas_caminhao","label":"Horas de caminhão","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'DES-002', 'DES', 'Desobstrução de estrada vicinal', 'km', 'nao_aplicavel', 'composto_itens', true,
 '[{"nome":"extensao","label":"Extensão recuperada","unidade":"km"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'DES-003', 'DES', 'Retirada de rochas e blocos', 'm³', 'corte', 'volume_empolado', true,
 '[{"nome":"volume_corte","label":"Volume","unidade":"m³"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'DES-004', 'DES', 'Remoção de material de encosta', 'm³', 'corte', 'volume_empolado', true,
 '[{"nome":"volume_corte","label":"Volume","unidade":"m³"}]'::jsonb, 1, 'ativa'),

-- MAQ — Operação de máquinas
(NULL, 'central', 'MAQ-001', 'MAQ', 'Retroescavadeira (custo horário)', 'hora-máquina', 'nao_aplicavel', 'hora_maquina', true,
 '[{"nome":"horas_produtivas","label":"Horas produtivas","unidade":"h"},{"nome":"horas_improdutivas","label":"Horas improdutivas","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'MAQ-002', 'MAQ', 'Escavadeira hidráulica (custo horário)', 'hora-máquina', 'nao_aplicavel', 'hora_maquina', true,
 '[{"nome":"horas_produtivas","label":"Horas produtivas","unidade":"h"},{"nome":"horas_improdutivas","label":"Horas improdutivas","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'MAQ-003', 'MAQ', 'Pá-carregadeira (custo horário)', 'hora-máquina', 'nao_aplicavel', 'hora_maquina', true,
 '[{"nome":"horas_produtivas","label":"Horas produtivas","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'MAQ-004', 'MAQ', 'Motoniveladora (custo horário)', 'hora-máquina', 'nao_aplicavel', 'hora_maquina', true,
 '[{"nome":"horas_produtivas","label":"Horas produtivas","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'MAQ-005', 'MAQ', 'Caminhão caçamba (custo horário)', 'hora-veículo', 'nao_aplicavel', 'hora_maquina', true,
 '[{"nome":"horas_produtivas","label":"Horas produtivas","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'MAQ-006', 'MAQ', 'Trator de esteira (custo horário)', 'hora-máquina', 'nao_aplicavel', 'hora_maquina', true,
 '[{"nome":"horas_produtivas","label":"Horas produtivas","unidade":"h"}]'::jsonb, 1, 'ativa'),

-- TRA — Transporte e destinação
(NULL, 'central', 'TRA-001', 'TRA', 'Transporte de entulho', 'm³.km', 'empolado', 'distancia_viagem', true,
 '[{"nome":"volume_empolado","label":"Volume transportado","unidade":"m³"},{"nome":"distancia_km","label":"DMT (km)","unidade":"km"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'TRA-002', 'TRA', 'Transporte de terra e sedimentos', 'm³.km', 'empolado', 'distancia_viagem', true,
 '[{"nome":"volume_empolado","label":"Volume transportado","unidade":"m³"},{"nome":"distancia_km","label":"DMT (km)","unidade":"km"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'TRA-003', 'TRA', 'Transporte de equipamentos', 'viagem', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Número de viagens","unidade":"viagem"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'TRA-004', 'TRA', 'Destinação de resíduos', 'm³', 'empolado', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Volume destinado","unidade":"m³"}]'::jsonb, 1, 'ativa'),

-- DRE — Drenagem e bombeamento
(NULL, 'central', 'DRE-001', 'DRE', 'Bombeamento de água acumulada', 'hora', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Horas de bombeamento","unidade":"h"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'DRE-002', 'DRE', 'Limpeza de bueiros', 'unidade', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Quantidade de bueiros","unidade":"un"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'DRE-003', 'DRE', 'Desobstrução de galerias', 'm', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Extensão (m)","unidade":"m"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'DRE-004', 'DRE', 'Limpeza de valas e canais', 'm³', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Volume (m³)","unidade":"m³"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'DRE-005', 'DRE', 'Desassoreamento emergencial', 'm³', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Volume (m³)","unidade":"m³"}]'::jsonb, 1, 'ativa'),

-- VIA — Recuperação emergencial de vias
(NULL, 'central', 'VIA-001', 'VIA', 'Recomposição emergencial de estrada de terra', 'm²', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Área (m²)","unidade":"m²"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'VIA-002', 'VIA', 'Reposição de material granular', 'm³', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Volume (m³)","unidade":"m³"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'VIA-003', 'VIA', 'Recomposição de pavimento', 'm²', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Área (m²)","unidade":"m²"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'VIA-004', 'VIA', 'Reconformação de plataforma', 'm²', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Área (m²)","unidade":"m²"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'VIA-005', 'VIA', 'Recuperação de drenagem', 'm', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Extensão (m)","unidade":"m"}]'::jsonb, 1, 'ativa'),

-- HUM — Assistência humanitária
(NULL, 'central', 'HUM-001', 'HUM', 'Distribuição de cesta básica', 'unidade', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Quantidade","unidade":"un"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'HUM-002', 'HUM', 'Fornecimento de água potável', 'litro', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Volume (litros)","unidade":"l"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'HUM-003', 'HUM', 'Fornecimento de kit de higiene', 'unidade', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Quantidade","unidade":"un"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'HUM-004', 'HUM', 'Transporte de pessoas desalojadas', 'viagem', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Viagens","unidade":"viagem"}]'::jsonb, 1, 'ativa'),

-- ALO — Abrigamento
(NULL, 'central', 'ALO-001', 'ALO', 'Manutenção de abrigo temporário', 'pessoa/dia', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Pessoa/dia","unidade":"pessoa/dia"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'ALO-002', 'ALO', 'Alimentação em abrigo', 'refeição', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Refeições","unidade":"refeição"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'ALO-003', 'ALO', 'Fornecimento de colchões', 'unidade', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Quantidade","unidade":"un"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'ALO-004', 'ALO', 'Fornecimento de cobertores', 'unidade', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Quantidade","unidade":"un"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'ALO-005', 'ALO', 'Limpeza e higienização de abrigo', 'operação', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Operações","unidade":"operação"}]'::jsonb, 1, 'ativa'),

-- EST — Estruturas danificadas (apoio a projetos/levantamentos)
(NULL, 'central', 'EST-001', 'EST', 'Recuperação de ponte de madeira', 'm²', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Área do tabuleiro (m²)","unidade":"m²"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'EST-002', 'EST', 'Recuperação de ponte de concreto', 'm²', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Área (m²)","unidade":"m²"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'EST-003', 'EST', 'Recuperação de muro de contenção', 'm³', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Volume (m³)","unidade":"m³"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'EST-004', 'EST', 'Recuperação de bueiro ou galeria', 'm', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Extensão (m)","unidade":"m"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'EST-005', 'EST', 'Recuperação de edificação pública', 'm²', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Área (m²)","unidade":"m²"}]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'EST-006', 'EST', 'Recuperação de pavimentação', 'm²', 'nao_aplicavel', 'unitario_simples', true,
 '[{"nome":"quantidade","label":"Área (m²)","unidade":"m²"}]'::jsonb, 1, 'ativa'),

-- SER — Interrupção de serviços (estrutura de catálogo; fora da v1 calculável)
(NULL, 'central', 'SER-001', 'SER', 'Interrupção de serviço público', 'dia', 'nao_aplicavel', 'nao_calculavel', false, '[]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'SER-002', 'SER', 'Suspensão de atividade escolar', 'dia', 'nao_aplicavel', 'nao_calculavel', false, '[]'::jsonb, 1, 'ativa'),
(NULL, 'central', 'SER-003', 'SER', 'Interrupção de transporte público', 'dia', 'nao_aplicavel', 'nao_calculavel', false, '[]'::jsonb, 1, 'ativa')
ON CONFLICT DO NOTHING;

-- Inserir itens estruturais da composição piloto DES-001 (sem preços)
INSERT INTO public.refprecos_composicao_itens (
    composicao_id, tenant_id, escopo, ordem, descricao_item, unidade, coeficiente, variavel_quantidade, papel,
    inclui_operador, inclui_motorista, inclui_combustivel, inclui_manutencao
)
SELECT c.id, NULL, 'central', x.ordem, x.descricao_item, x.unidade, x.coeficiente, x.variavel_quantidade, x.papel,
       x.inclui_operador, x.inclui_motorista, x.inclui_combustivel, x.inclui_manutencao
FROM public.refprecos_composicoes c
CROSS JOIN (VALUES
    (1, 'Escavadeira hidráulica (h)', 'h', 1.000000, 'horas_escavadeira', 'equipamento', true, false, true, true),
    (2, 'Caminhão caçamba (h)', 'h', 1.000000, 'horas_caminhao', 'equipamento', false, true, true, false),
    (3, 'Destinação de resíduos (m³)', 'm³', 1.000000, 'volume_empolado', 'destinacao', false, false, false, false)
) AS x(ordem, descricao_item, unidade, coeficiente, variavel_quantidade, papel, inclui_operador, inclui_motorista, inclui_combustivel, inclui_manutencao)
WHERE c.codigo = 'DES-001' AND c.escopo = 'central' AND c.versao = 1
  AND NOT EXISTS (SELECT 1 FROM public.refprecos_composicao_itens i WHERE i.composicao_id = c.id);
