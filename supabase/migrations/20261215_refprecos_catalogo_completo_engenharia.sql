-- ============================================================================
-- SIGERD - Catálogo Completo de Composições (Engenharia & Defesa Civil)
-- Monta os insumos, coeficientes, variáveis de entrada e naturezas aplicáveis
-- para todas as 41 composições calculáveis (LIM, DES, MAQ, TRA, DRE, VIA, HUM, ALO, EST).
-- Idempotente: não duplica itens em composições que já possuam linhas.
-- ============================================================================

-- 1. Atualizar metadados e variáveis de entrada para uso imediato em campo
UPDATE public.refprecos_composicoes
SET
    variaveis_entrada = '[
        {"nome":"comprimento","label":"Comprimento da ponte","unidade":"m"},
        {"nome":"largura","label":"Largura da ponte","unidade":"m"}
    ]'::jsonb,
    naturezas_aplicaveis = ARRAY['DANO','DESP']::text[],
    fonte_tecnica = 'Engenharia / Defesa Civil — Ponte de Madeira (SINAPI / DER-ES)'
WHERE codigo = 'EST-001' AND escopo = 'central' AND versao = 1;

UPDATE public.refprecos_composicoes
SET
    variaveis_entrada = '[
        {"nome":"horas_escavadeira","label":"Horas de escavadeira hidráulica","unidade":"h"},
        {"nome":"horas_caminhao","label":"Horas de caminhão caçamba","unidade":"h"},
        {"nome":"volume_corte","label":"Volume da barreira no corte","unidade":"m³"},
        {"nome":"fator_empolamento","label":"Fator de empolamento (padrão 1,25)","unidade":"fator"}
    ]'::jsonb,
    naturezas_aplicaveis = ARRAY['RESP','DESP']::text[],
    fonte_tecnica = 'Engenharia / Defesa Civil — Queda de Barreira (SICRO / DER-ES)'
WHERE codigo = 'DES-001' AND escopo = 'central' AND versao = 1;

-- 2. Helper temporário para inserir itens apenas se a composição ainda não tiver itens
CREATE OR REPLACE FUNCTION pg_temp.seed_comp_itens(
    p_codigo text,
    p_itens jsonb
) RETURNS void AS $$
DECLARE
    v_comp_id uuid;
    v_item jsonb;
BEGIN
    SELECT id INTO v_comp_id
    FROM public.refprecos_composicoes
    WHERE codigo = p_codigo AND escopo = 'central' AND versao = 1
    LIMIT 1;

    IF v_comp_id IS NULL THEN
        RETURN;
    END IF;

    IF EXISTS (SELECT 1 FROM public.refprecos_composicao_itens WHERE composicao_id = v_comp_id) THEN
        RETURN;
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_itens)
    LOOP
        INSERT INTO public.refprecos_composicao_itens (
            composicao_id, tenant_id, escopo, ordem, insumo_codigo_ref,
            descricao_item, unidade, coeficiente, variavel_quantidade, papel,
            inclui_operador, inclui_motorista, inclui_combustivel, inclui_manutencao
        ) VALUES (
            v_comp_id,
            NULL,
            'central',
            (v_item->>'ordem')::integer,
            v_item->>'ref',
            v_item->>'desc',
            v_item->>'un',
            (v_item->>'coef')::numeric(14,6),
            COALESCE(v_item->>'var', 'quantidade'),
            COALESCE(v_item->>'papel', 'principal'),
            COALESCE((v_item->>'op')::boolean, false),
            COALESCE((v_item->>'mot')::boolean, false),
            COALESCE((v_item->>'comb')::boolean, false),
            COALESCE((v_item->>'man')::boolean, false)
        );
    END LOOP;
END;
$$ LANGUAGE plpgsql;

-- LIM — Limpeza e remoção
SELECT pg_temp.seed_comp_itens('LIM-002', '[
    {"ordem":1,"ref":"LIM-EQ-PA","desc":"Pá-carregadeira sobre rodas com operador e combustível","un":"h","coef":1.0,"var":"horas","papel":"equipamento","op":true,"comb":true,"man":true},
    {"ordem":2,"ref":"LIM-TR-CAM","desc":"Caminhão basculante com motorista e combustível","un":"h","coef":1.0,"var":"horas","papel":"transporte","mot":true,"comb":true},
    {"ordem":3,"ref":"LIM-MO-APOIO","desc":"Servente de apoio à limpeza mecanizada","un":"h","coef":2.0,"var":"horas","papel":"mao_de_obra"}
]'::jsonb);

SELECT pg_temp.seed_comp_itens('LIM-003', '[
    {"ordem":1,"ref":"LIM-EQ-ESC","desc":"Escavadeira hidráulica para remoção de lama/sedimentos","un":"h","coef":0.04,"var":"volume_corte","papel":"equipamento","op":true,"comb":true},
    {"ordem":2,"ref":"LIM-TR-LAMA","desc":"Transporte e destinação de lama empolada","un":"m³","coef":1.0,"var":"volume_empolado","papel":"destinacao"},
    {"ordem":3,"ref":"LIM-MO-SERV","desc":"Equipe de apoio e sinalização","un":"h","coef":0.15,"var":"volume_corte","papel":"mao_de_obra"}
]'::jsonb);

SELECT pg_temp.seed_comp_itens('LIM-004', '[
    {"ordem":1,"ref":"LIM-EQ-MOTOS","desc":"Motosserra com operador e combustível","un":"h","coef":0.5,"var":"volume","papel":"equipamento","op":true,"comb":true},
    {"ordem":2,"ref":"LIM-MO-POD","desc":"Equipe de corte e carregamento de galhos","un":"h","coef":1.2,"var":"volume","papel":"mao_de_obra"},
    {"ordem":3,"ref":"LIM-TR-GALH","desc":"Caminhão carroceria para retirada de troncos e galhos","un":"h","coef":0.4,"var":"volume","papel":"transporte","mot":true,"comb":true}
]'::jsonb);

-- DES — Desobstrução e deslizamentos (DES-001 já possui itens)
SELECT pg_temp.seed_comp_itens('DES-002', '[
    {"ordem":1,"ref":"DES-EQ-PATROL","desc":"Motoniveladora para patrolamento e desobstrução","un":"h","coef":4.0,"var":"extensao","papel":"equipamento","op":true,"comb":true,"man":true},
    {"ordem":2,"ref":"DES-EQ-RETRO","desc":"Retroescavadeira para limpeza de saídas d''água","un":"h","coef":3.0,"var":"extensao","papel":"equipamento","op":true,"comb":true},
    {"ordem":3,"ref":"DES-MO-TURMA","desc":"Equipe de apoio operacional em estrada vicinal","un":"h","coef":6.0,"var":"extensao","papel":"mao_de_obra"}
]'::jsonb);

SELECT pg_temp.seed_comp_itens('DES-003', '[
    {"ordem":1,"ref":"DES-EQ-ROMP","desc":"Escavadeira com rompedor hidráulico","un":"h","coef":0.25,"var":"volume_corte","papel":"equipamento","op":true,"comb":true},
    {"ordem":2,"ref":"DES-TR-BLOC","desc":"Caminhão fora-de-estrada / basculante pesado","un":"h","coef":0.20,"var":"volume_corte","papel":"transporte","mot":true,"comb":true}
]'::jsonb);

SELECT pg_temp.seed_comp_itens('DES-004', '[
    {"ordem":1,"ref":"DES-EQ-ESC","desc":"Escavadeira hidráulica para estabilização e retirada","un":"h","coef":0.05,"var":"volume_corte","papel":"equipamento","op":true,"comb":true},
    {"ordem":2,"ref":"DES-TR-ENC","desc":"Transporte de material de encosta (volume empolado)","un":"m³","coef":1.0,"var":"volume_empolado","papel":"destinacao"}
]'::jsonb);

-- MAQ — Operação de máquinas
SELECT pg_temp.seed_comp_itens('MAQ-001', '[
    {"ordem":1,"ref":"MAQ-RETRO","desc":"Retroescavadeira sobre rodas (custo horário)","un":"h","coef":1.0,"var":"horas_produtivas","papel":"equipamento","op":true,"comb":true,"man":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('MAQ-002', '[
    {"ordem":1,"ref":"MAQ-ESCAV","desc":"Escavadeira hidráulica sobre esteiras (custo horário)","un":"h","coef":1.0,"var":"horas_produtivas","papel":"equipamento","op":true,"comb":true,"man":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('MAQ-003', '[
    {"ordem":1,"ref":"MAQ-PA","desc":"Pá-carregadeira sobre rodas (custo horário)","un":"h","coef":1.0,"var":"horas_produtivas","papel":"equipamento","op":true,"comb":true,"man":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('MAQ-004', '[
    {"ordem":1,"ref":"MAQ-PATROL","desc":"Motoniveladora (custo horário)","un":"h","coef":1.0,"var":"horas_produtivas","papel":"equipamento","op":true,"comb":true,"man":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('MAQ-005', '[
    {"ordem":1,"ref":"MAQ-CAM","desc":"Caminhão caçamba basculante (custo horário)","un":"h","coef":1.0,"var":"horas_produtivas","papel":"transporte","mot":true,"comb":true,"man":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('MAQ-006', '[
    {"ordem":1,"ref":"MAQ-TRATOR","desc":"Trator de esteiras com lâmina (custo horário)","un":"h","coef":1.0,"var":"horas_produtivas","papel":"equipamento","op":true,"comb":true,"man":true}
]'::jsonb);

-- TRA — Transporte e destinação
SELECT pg_temp.seed_comp_itens('TRA-001', '[
    {"ordem":1,"ref":"TRA-ENTULHO","desc":"Transporte comercial de entulho em caminhão basculante (m³.km)","un":"m³.km","coef":1.0,"var":"volume_empolado","papel":"transporte","mot":true,"comb":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('TRA-002', '[
    {"ordem":1,"ref":"TRA-TERRA","desc":"Transporte de terra e sedimentos (m³.km)","un":"m³.km","coef":1.0,"var":"volume_empolado","papel":"transporte","mot":true,"comb":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('TRA-003', '[
    {"ordem":1,"ref":"TRA-PRANCHA","desc":"Prancha / caminhão-guincho para mobilização de equipamento","un":"viagem","coef":1.0,"var":"quantidade","papel":"transporte","mot":true,"comb":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('TRA-004', '[
    {"ordem":1,"ref":"TRA-ATERRO","desc":"Taxa de destinação final / bota-fora licenciado","un":"m³","coef":1.0,"var":"quantidade","papel":"destinacao"}
]'::jsonb);

-- DRE — Drenagem e bombeamento
SELECT pg_temp.seed_comp_itens('DRE-001', '[
    {"ordem":1,"ref":"DRE-BOMBA","desc":"Motobomba de drenagem de alta vazão (custo horário)","un":"h","coef":1.0,"var":"quantidade","papel":"equipamento","comb":true},
    {"ordem":2,"ref":"DRE-MO-OP","desc":"Operador de bombeamento e vigilância","un":"h","coef":1.0,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('DRE-002', '[
    {"ordem":1,"ref":"DRE-MO-BUEIRO","desc":"Equipe de limpeza manual de bueiro / boca de lobo","un":"h","coef":1.5,"var":"quantidade","papel":"mao_de_obra"},
    {"ordem":2,"ref":"DRE-MAT-GRELHA","desc":"Reposição eventual de tampa/grelha e argamassa","un":"un","coef":0.25,"var":"quantidade","papel":"secundario"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('DRE-003', '[
    {"ordem":1,"ref":"DRE-EQ-HIDRO","desc":"Caminhão hidrojato / sucção a vácuo","un":"h","coef":0.20,"var":"quantidade","papel":"equipamento","op":true,"comb":true},
    {"ordem":2,"ref":"DRE-MO-GAL","desc":"Equipe de apoio e desobstrução","un":"h","coef":0.40,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('DRE-004', '[
    {"ordem":1,"ref":"DRE-EQ-RETRO","desc":"Retroescavadeira para limpeza de valas e canais","un":"h","coef":0.05,"var":"quantidade","papel":"equipamento","op":true,"comb":true},
    {"ordem":2,"ref":"DRE-MO-VALA","desc":"Ajudante de serviços gerais","un":"h","coef":0.15,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('DRE-005', '[
    {"ordem":1,"ref":"DRE-EQ-ESC-LC","desc":"Escavadeira hidráulica para desassoreamento","un":"h","coef":0.06,"var":"quantidade","papel":"equipamento","op":true,"comb":true},
    {"ordem":2,"ref":"DRE-TR-ASSOR","desc":"Caminhão basculante para retirada de material assoreado","un":"h","coef":0.08,"var":"quantidade","papel":"transporte","mot":true,"comb":true}
]'::jsonb);

-- VIA — Recuperação emergencial de vias
SELECT pg_temp.seed_comp_itens('VIA-001', '[
    {"ordem":1,"ref":"VIA-MAT-REV","desc":"Cascalho / revestimento primário compactado","un":"m³","coef":0.15,"var":"quantidade","papel":"principal"},
    {"ordem":2,"ref":"VIA-EQ-PATROL","desc":"Motoniveladora e rolo compactador","un":"h","coef":0.02,"var":"quantidade","papel":"equipamento","op":true,"comb":true},
    {"ordem":3,"ref":"VIA-MO-VIA","desc":"Equipe de recomposição de via não pavimentada","un":"h","coef":0.05,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('VIA-002', '[
    {"ordem":1,"ref":"VIA-MAT-BRITA","desc":"Brita graduada / material granular","un":"m³","coef":1.10,"var":"quantidade","papel":"principal"},
    {"ordem":2,"ref":"VIA-EQ-COMP","desc":"Compactação e espalhamento mecanizado","un":"h","coef":0.08,"var":"quantidade","papel":"equipamento","op":true,"comb":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('VIA-003', '[
    {"ordem":1,"ref":"VIA-MAT-CBUQ","desc":"Concreto betuminoso usinado a quente (CBUQ) / bloquete","un":"m²","coef":1.05,"var":"quantidade","papel":"principal"},
    {"ordem":2,"ref":"VIA-MAT-BASE","desc":"Base de brita graduada simples (e=15cm)","un":"m³","coef":0.15,"var":"quantidade","papel":"secundario"},
    {"ordem":3,"ref":"VIA-MO-PAV","desc":"Equipe de pavimentação e compactação","un":"h","coef":0.35,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('VIA-004', '[
    {"ordem":1,"ref":"VIA-EQ-PAT","desc":"Motoniveladora para reconformação de plataforma","un":"h","coef":0.015,"var":"quantidade","papel":"equipamento","op":true,"comb":true},
    {"ordem":2,"ref":"VIA-EQ-ROLO","desc":"Rolo compactador vibratório","un":"h","coef":0.015,"var":"quantidade","papel":"equipamento","op":true,"comb":true}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('VIA-005', '[
    {"ordem":1,"ref":"VIA-MAT-TUBO","desc":"Tubo de concreto / canaleta pré-moldada","un":"m","coef":1.05,"var":"quantidade","papel":"principal"},
    {"ordem":2,"ref":"VIA-EQ-RET","desc":"Retroescavadeira para abertura e reaterro de vala","un":"h","coef":0.25,"var":"quantidade","papel":"equipamento","op":true,"comb":true},
    {"ordem":3,"ref":"VIA-MO-DREN","desc":"Pedreiro e servente de drenagem","un":"h","coef":1.20,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);

-- HUM — Assistência humanitária
SELECT pg_temp.seed_comp_itens('HUM-001', '[
    {"ordem":1,"ref":"HUM-CESTA","desc":"Cesta básica padrão Defesa Civil (alimentos)","un":"un","coef":1.0,"var":"quantidade","papel":"principal"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('HUM-002', '[
    {"ordem":1,"ref":"HUM-AGUA","desc":"Água potável mineral / caminhão-pipa certificado","un":"l","coef":1.0,"var":"quantidade","papel":"principal"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('HUM-003', '[
    {"ordem":1,"ref":"HUM-HIGIENE","desc":"Kit de higiene pessoal e limpeza familiar","un":"un","coef":1.0,"var":"quantidade","papel":"principal"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('HUM-004', '[
    {"ordem":1,"ref":"HUM-TRANSP","desc":"Van / micro-ônibus para transporte de pessoas desalojadas","un":"viagem","coef":1.0,"var":"quantidade","papel":"transporte","mot":true,"comb":true}
]'::jsonb);

-- ALO — Abrigamento
SELECT pg_temp.seed_comp_itens('ALO-001', '[
    {"ordem":1,"ref":"ALO-DIARIA","desc":"Custeio operacional diário de abrigo (energia, água, insumos)","un":"pessoa/dia","coef":1.0,"var":"quantidade","papel":"principal"},
    {"ordem":2,"ref":"ALO-EQUIPE","desc":"Equipe de plantão e coordenação do abrigo","un":"h","coef":0.5,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('ALO-002', '[
    {"ordem":1,"ref":"ALO-REFEICAO","desc":"Refeição pronta (almoço/jantar/café)","un":"refeição","coef":1.0,"var":"quantidade","papel":"principal"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('ALO-003', '[
    {"ordem":1,"ref":"ALO-COLCHAO","desc":"Colchão de espuma solteiro D28","un":"un","coef":1.0,"var":"quantidade","papel":"principal"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('ALO-004', '[
    {"ordem":1,"ref":"ALO-COBERTOR","desc":"Cobertor / manta térmica","un":"un","coef":1.0,"var":"quantidade","papel":"principal"}
]'::jsonb);
SELECT pg_temp.seed_comp_itens('ALO-005', '[
    {"ordem":1,"ref":"ALO-MAT-LIMP","desc":"Produtos de higienização e desinfecção de abrigo","un":"operação","coef":1.0,"var":"quantidade","papel":"principal"},
    {"ordem":2,"ref":"ALO-MO-LIMP","desc":"Equipe de limpeza e sanitização","un":"h","coef":4.0,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);

-- EST — Estruturas danificadas (EST-001 já possui itens)
SELECT pg_temp.seed_comp_itens('EST-002', '[
    {"ordem":1,"ref":"EST-CONC-FCK","desc":"Concreto estrutural usinado FCK 30 MPa","un":"m³","coef":0.35,"var":"area","papel":"principal"},
    {"ordem":2,"ref":"EST-ACO-CA50","desc":"Aço CA-50 cortado e dobrado","un":"kg","coef":42.0,"var":"area","papel":"principal"},
    {"ordem":3,"ref":"EST-FORMA","desc":"Fôrma e escoramento metálico/madeira","un":"m²","coef":1.40,"var":"area","papel":"secundario"},
    {"ordem":4,"ref":"EST-MO-CONC","desc":"Equipe (armador, carpinteiro, pedreiro, servente)","un":"h","coef":3.50,"var":"area","papel":"mao_de_obra"}
]'::jsonb);

SELECT pg_temp.seed_comp_itens('EST-003', '[
    {"ordem":1,"ref":"EST-PEDRA-GAB","desc":"Pedra de mão / gabião caixa zincado","un":"m³","coef":1.05,"var":"quantidade","papel":"principal"},
    {"ordem":2,"ref":"EST-MANTA-GEO","desc":"Manta geotêxtil não tecido (bidim)","un":"m²","coef":1.50,"var":"quantidade","papel":"secundario"},
    {"ordem":3,"ref":"EST-EQ-ESC-M","desc":"Escavadeira hidráulica para escavação e assentamento","un":"h","coef":0.40,"var":"quantidade","papel":"equipamento","op":true,"comb":true},
    {"ordem":4,"ref":"EST-MO-CONT","desc":"Equipe de montagem de contenção","un":"h","coef":2.50,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);

SELECT pg_temp.seed_comp_itens('EST-004', '[
    {"ordem":1,"ref":"EST-ADUELA","desc":"Tubo armado PA-2 / aduela pré-moldada de concreto","un":"m","coef":1.05,"var":"quantidade","papel":"principal"},
    {"ordem":2,"ref":"EST-BERCO","desc":"Lastro de brita e concreto magro de assentamento","un":"m³","coef":0.30,"var":"quantidade","papel":"secundario"},
    {"ordem":3,"ref":"EST-EQ-RET-B","desc":"Retroescavadeira / guindauto para assentamento","un":"h","coef":0.80,"var":"quantidade","papel":"equipamento","op":true,"comb":true},
    {"ordem":4,"ref":"EST-MO-GAL","desc":"Equipe de assentamento e rejunte","un":"h","coef":2.00,"var":"quantidade","papel":"mao_de_obra"}
]'::jsonb);

SELECT pg_temp.seed_comp_itens('EST-005', '[
    {"ordem":1,"ref":"EST-ALV-COBERT","desc":"Materiais de recuperação (alvenaria, telhado, esquadrias, pintura)","un":"m²","coef":1.00,"var":"area","papel":"principal"},
    {"ordem":2,"ref":"EST-INST-ELHID","desc":"Reparo de instalações elétricas e hidrossanitárias","un":"m²","coef":0.30,"var":"area","papel":"secundario"},
    {"ordem":3,"ref":"EST-MO-EDIF","desc":"Equipe civil (pedreiro, eletricista, pintor, servente)","un":"h","coef":4.00,"var":"area","papel":"mao_de_obra"}
]'::jsonb);

SELECT pg_temp.seed_comp_itens('EST-006', '[
    {"ordem":1,"ref":"EST-PAV-REV","desc":"Revestimento asfáltico CBUQ / pavimento intertravado","un":"m²","coef":1.05,"var":"area","papel":"principal"},
    {"ordem":2,"ref":"EST-PAV-BASE","desc":"Recomposição de sub-base e base granular","un":"m³","coef":0.20,"var":"area","papel":"secundario"},
    {"ordem":3,"ref":"EST-MO-PAV","desc":"Equipe de execução e sinalização","un":"h","coef":0.40,"var":"area","papel":"mao_de_obra"}
]'::jsonb);
