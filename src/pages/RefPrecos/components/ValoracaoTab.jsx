import React, { useState, useEffect, useMemo } from 'react';
import {
    FileDown,
    CheckCircle2,
    Save,
    AlertTriangle,
    WifiOff,
    RefreshCw,
    Plus,
    Trash2,
    Send,
    RotateCcw,
    ArrowRightLeft,
} from 'lucide-react';
import { supabase } from '../../../services/supabase';
import { listarComposicoes, isComposicaoCalculavel } from '../../../services/refprecos/catalogoService';
import { listarInsumos } from '../../../services/refprecos/referenciaisService';
import { calcularValoracao } from '../../../services/refprecos/motorCalculo';
import {
    criarValoracaoComCalculo,
    criarEstimativaPreliminar,
    converterPreliminarEmCalculo,
    enviarParaRevisao,
    devolverValoracao,
    validarValoracao,
    totalizarPorNatureza,
} from '../../../services/refprecos/valoracoesService';
import { gerarMemoriaCalculoPDF } from '../../../services/refprecos/memoriaPdfGenerator';
import {
    gerarChaveIdempotencia,
    salvarRascunhoOffline,
    listarRascunhosOffline,
    sincronizarRascunhosOffline,
} from '../../../services/refprecos/offlineSync';
import { podeExecutarAcaoRefprecos } from '../../../services/refprecos/governancaService';
import { buscarPrecoNeonAutomatico } from '../../../services/refprecos/neonAutoLookup';
import DecimalMaskInput, { formatDecimalBR } from '../../../components/DecimalMaskInput';
import { toast } from '../../../components/ToastNotification';

const NATUREZAS = [
    { id: 'DANO', label: 'DANO', desc: 'Dano material ao patrimônio público ou infraestrutura atingida pelo evento.' },
    { id: 'PREJ', label: 'PREJ', desc: 'Prejuízo econômico decorrente da interrupção ou perda (na v1: estimativa preliminar).' },
    { id: 'RESP', label: 'RESP — Custo de resposta', desc: 'Mobilização de recursos próprios/operacionais na resposta. Não é somado a DESP quando vinculado ao mesmo recurso.' },
    { id: 'DESP', label: 'DESP', desc: 'Despesa efetiva comprovada por contratação, empenho ou nota fiscal.' },
];

const STATUS_BADGE = {
    rascunho: 'bg-amber-50 text-amber-800 border-amber-200',
    em_validacao: 'bg-blue-50 text-blue-800 border-blue-200',
    validada: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    devolvida: 'bg-red-50 text-red-800 border-red-200',
    revogada: 'bg-slate-100 text-slate-500 border-slate-200',
};

export default function ValoracaoTab({
    tenantId,
    municipioNome,
    userProfile,
    perfilEfetivo,
    composicaoInicial = null,
    origemExterna = {},
}) {
    const [natureza, setNatureza] = useState(origemExterna.natureza || 'RESP');
    const [composicoes, setComposicoes] = useState([]);
    const [insumosPublicados, setInsumosPublicados] = useState([]);
    const [composicaoId, setComposicaoId] = useState(composicaoInicial?.id || '');
    const [modoComposicao, setModoComposicao] = useState('padronizada');
    const [quantitativos, setQuantitativos] = useState(() => {
        if (origemExterna.quantidade) {
            return { area: origemExterna.quantidade, quantidade: origemExterna.quantidade };
        }
        return {};
    });
    const [recursosMedidos, setRecursosMedidos] = useState([]);
    const [justificativaAjuste, setJustificativaAjuste] = useState('');
    const [documento, setDocumento] = useState('');
    const [descricao, setDescricao] = useState(origemExterna.item_descricao || '');
    const [recursoId, setRecursoId] = useState(origemExterna.recurso_id || '');

    // Vínculo REDAP (relatório setorial e item)
    const [relatoriosSetoriais, setRelatoriosSetoriais] = useState([]);
    const [itensRelatorio, setItensRelatorio] = useState([]);
    const [relatorioId, setRelatorioId] = useState(origemExterna.relatorio_id || '');
    const [itemOrigemId, setItemOrigemId] = useState(origemExterna.item_origem_id || '');
    const [itemOrigemTipo, setItemOrigemTipo] = useState(origemExterna.item_origem_tipo || '');
    const [buscandoNeonAuto, setBuscandoNeonAuto] = useState(false);

    // Estimativa preliminar ou conversão
    const [modoPreliminar, setModoPreliminar] = useState(false);
    const [convertendoDeId, setConvertendoDeId] = useState(null);
    const [versaoAlvo, setVersaoAlvo] = useState(1);
    const [valoracaoAnteriorId, setValoracaoAnteriorId] = useState(null);
    const [preliminar, setPreliminar] = useState({
        metodologia: '',
        quantitativos_texto: '',
        justificativa: '',
        valor_estimado: '',
    });

    // Preços unitários por item (valor, fonte, competencia, regime, unidade)
    const [precosManuais, setPrecosManuais] = useState({});

    const [valoracoesSalvas, setValoracoesSalvas] = useState([]);
    const [offlineDrafts, setOfflineDrafts] = useState(listarRascunhosOffline());
    const [salvando, setSalvando] = useState(false);

    const carregarDados = async () => {
        try {
            let valQuery = supabase
                .from('refprecos_valoracoes')
                .select('*, memoria:refprecos_valoracao_memorias(memoria_json), snapshot:refprecos_valoracao_snapshots(precos_snapshot, composicao_snapshot)')
                .order('created_at', { ascending: false })
                .limit(50);

            if (origemExterna.origem_sistema === 'REDAP' && origemExterna.origem_id) {
                valQuery = valQuery.eq('origem_id', String(origemExterna.origem_id));
            }

            const promises = [
                listarComposicoes({ situacao: 'ativa' }),
                listarInsumos(),
                valQuery,
            ];

            if (origemExterna.origem_sistema === 'REDAP' && origemExterna.origem_id) {
                promises.push(
                    supabase
                        .from('redap_relatorios')
                        .select('id, secretaria_nome, secretaria_key, status, dados_complementares')
                        .eq('evento_id', origemExterna.origem_id)
                        .neq('status', 'CANCELADO')
                        .order('created_at', { ascending: false })
                );
            }

            const [comps, ins, valsRes, relsRes] = await Promise.all(promises);
            setComposicoes(comps || []);
            setInsumosPublicados(ins || []);
            if (!composicaoId && comps?.length > 0 && !composicaoInicial) {
                const firstCalc = comps.find((c) => isComposicaoCalculavel(c).elegivel);
                if (firstCalc) setComposicaoId(firstCalc.id);
            }
            setValoracoesSalvas(valsRes?.data || []);
            if (relsRes?.data) {
                setRelatoriosSetoriais(relsRes.data);
            }
        } catch (err) {
            console.error(err);
        }
    };

    useEffect(() => {
        carregarDados();
    }, []);

    // Carrega itens reais do relatório setorial selecionado (danos, prejuízos, despesas, ações)
    useEffect(() => {
        if (!relatorioId) {
            setItensRelatorio([]);
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const [danosRes, prejRes, despRes] = await Promise.all([
                    supabase.from('redap_danos').select('id, item, categoria, descricao, quantidade, quantidade_danificada, quantidade_destruida, valor_estimado').eq('relatorio_id', relatorioId),
                    supabase.from('redap_prejuizos').select('id, servico, descricao, valor_estimado').eq('relatorio_id', relatorioId),
                    supabase.from('redap_despesas').select('id, tipo_despesa, fonte, descricao, valor').eq('relatorio_id', relatorioId),
                ]);
                if (cancelled) return;
                const relObj = relatoriosSetoriais.find((r) => r.id === relatorioId);
                const acoes = relObj?.dados_complementares?.acoes_atuacao || [];
                const lista = [
                    ...(danosRes.data || []).map((d) => ({
                        id: d.id,
                        tipo: 'dano',
                        natureza: 'DANO',
                        label: `[DANO] ${d.item || d.descricao || d.categoria || 'Dano'}`,
                        descricao: d.item || d.descricao || d.categoria || '',
                        quantidade: d.quantidade_danificada || d.quantidade_destruida || d.quantidade || '',
                        valor_atual: d.valor_estimado,
                    })),
                    ...(prejRes.data || []).map((p) => ({
                        id: p.id,
                        tipo: 'prejuizo',
                        natureza: 'PREJ',
                        label: `[PREJ] ${p.servico || p.descricao || 'Prejuízo'}`,
                        descricao: p.servico || p.descricao || '',
                        quantidade: '',
                        valor_atual: p.valor_estimado,
                    })),
                    ...acoes.map((a) => ({
                        id: a.id,
                        tipo: 'recurso',
                        natureza: 'RESP',
                        label: `[RESP] ${a.titulo || 'Ação de resposta'}`,
                        descricao: a.titulo || '',
                        quantidade: '',
                    })),
                    ...(despRes.data || []).map((d) => ({
                        id: d.id,
                        tipo: 'despesa',
                        natureza: 'DESP',
                        label: `[DESP] ${d.tipo_despesa || d.descricao || 'Despesa'}`,
                        descricao: d.tipo_despesa || d.descricao || '',
                        quantidade: '',
                        valor_atual: d.valor,
                    })),
                ];
                setItensRelatorio(lista);
            } catch (err) {
                console.warn('[ValoracaoTab] Erro ao carregar itens do relatório:', err.message);
            }
        })();
        return () => { cancelled = true; };
    }, [relatorioId, relatoriosSetoriais]);

    useEffect(() => {
        if (composicaoInicial?.id) {
            setComposicaoId(composicaoInicial.id);
            const elig = isComposicaoCalculavel(composicaoInicial);
            setModoPreliminar(!elig.elegivel);
        }
    }, [composicaoInicial]);

    useEffect(() => {
        if (natureza === 'PREJ') {
            setModoPreliminar(true);
        }
    }, [natureza]);

    const composicaoAtual = useMemo(
        () => composicoes.find((c) => c.id === composicaoId) || null,
        [composicoes, composicaoId]
    );

    const elegibilidadeAtual = useMemo(
        () => isComposicaoCalculavel(composicaoAtual),
        [composicaoAtual]
    );

    // Quando trocar de composição, inicializa o modo, linhas e tenta auto-preencher preços publicados
    useEffect(() => {
        if (!composicaoAtual) return;
        const modo = composicaoAtual.modo_composicao || 'padronizada';
        setModoComposicao(modo);
        const compAtual = new Date().toISOString().slice(0, 7);

        const matchInsumoPublicado = (it) => {
            const descNorm = String(it.descricao_item || '').toLowerCase();
            return insumosPublicados.find((ins) => {
                if (it.insumo_id && ins.id === it.insumo_id) return true;
                if (it.insumo_codigo_ref && ins.codigo === it.insumo_codigo_ref) return true;
                const palavras = descNorm.split(/\s+/).filter((w) => w.length >= 4);
                return palavras.some((p) => String(ins.descricao || '').toLowerCase().includes(p));
            });
        };

        if (modo === 'recursos_medidos') {
            const baseItens = composicaoAtual.itens || [];
            if (baseItens.length > 0) {
                setRecursosMedidos(
                    baseItens.map((it, idx) => {
                        const insMatch = matchInsumoPublicado(it);
                        const precoAtivo = insMatch ? ((insMatch.precos || []).find((p) => p.situacao === 'ativo') || insMatch.precos?.[0]) : null;
                        return {
                            id: it.id || `rec-${idx}`,
                            descricao: it.descricao_item,
                            papel: it.papel || 'mao_de_obra',
                            unidade: it.unidade || 'h',
                            quantidade_unitaria: '1',
                            horas: quantitativos.horas || '4',
                            preco_unitario: precoAtivo ? String(precoAtivo.valor) : '',
                            fonte: precoAtivo ? (precoAtivo.referencial?.nome || insMatch.fonte_banco) : 'Tabela Municipal',
                            competencia: precoAtivo?.competencia || compAtual,
                            regime: precoAtivo?.regime || 'nao_aplicavel',
                        };
                    })
                );
            } else {
                setRecursosMedidos([
                    {
                        id: `rec-${Date.now()}`,
                        descricao: 'Equipe operacional (servidores)',
                        papel: 'mao_de_obra',
                        unidade: 'h',
                        quantidade_unitaria: '1',
                        horas: '4',
                        preco_unitario: '',
                        fonte: 'Tabela Municipal',
                        competencia: compAtual,
                        regime: 'nao_aplicavel',
                    },
                ]);
            }
        } else {
            const autoMap = {};
            for (const it of composicaoAtual.itens || []) {
                const insMatch = matchInsumoPublicado(it);
                const precoAtivo = insMatch ? ((insMatch.precos || []).find((p) => p.situacao === 'ativo') || insMatch.precos?.[0]) : null;
                if (precoAtivo) {
                    autoMap[it.id] = {
                        valor: String(precoAtivo.valor),
                        fonte: precoAtivo.referencial?.nome || insMatch.fonte_banco,
                        competencia: precoAtivo.competencia,
                        regime: precoAtivo.regime || 'nao_aplicavel',
                        unidade: insMatch.unidade || it.unidade,
                        insumo_id: insMatch.id,
                    };
                }
            }
            if (Object.keys(autoMap).length > 0) {
                setPrecosManuais((prev) => ({ ...autoMap, ...prev }));
            }

            // Pré-preencher fator_empolamento padrão (1,25) para composições de volume no corte
            if (composicaoAtual.tipo_volume === 'corte') {
                setQuantitativos((prev) => (prev.fator_empolamento ? prev : { ...prev, fator_empolamento: '1.25' }));
            }

            // Buscar automaticamente no Neon os preços dos insumos que ainda estiverem sem preço publicado
            const semPreco = (composicaoAtual.itens || []).filter((it) => !autoMap[it.id]);
            if (semPreco.length > 0) {
                (async () => {
                    setBuscandoNeonAuto(true);
                    try {
                        const neonMap = {};
                        await Promise.all(
                            semPreco.map(async (it) => {
                                const enc = await buscarPrecoNeonAutomatico(it.descricao_item, it.unidade);
                                if (enc) neonMap[it.id] = enc;
                            })
                        );
                        if (Object.keys(neonMap).length > 0) {
                            setPrecosManuais((prev) => {
                                const merged = { ...prev };
                                for (const [k, v] of Object.entries(neonMap)) {
                                    if (!merged[k]?.valor) merged[k] = v;
                                }
                                return merged;
                            });
                        }
                    } finally {
                        setBuscandoNeonAuto(false);
                    }
                })();
            }
        }
    }, [composicaoAtual?.id, insumosPublicados.length]);

    const handleBuscarNeonItem = async (item, isRecursoMedido = false) => {
        setBuscandoNeonAuto(true);
        try {
            const desc = isRecursoMedido ? item.descricao : item.descricao_item;
            const unid = item.unidade;
            const encontrado = await buscarPrecoNeonAutomatico(desc, unid);
            if (!encontrado) {
                toast.warning('Sem preço no Neon', `Nenhum preço > R$ 0 encontrado para "${desc}". Informe manualmente ou importe no Banco de Preços.`);
                return;
            }
            if (isRecursoMedido) {
                setRecursosMedidos((prev) =>
                    prev.map((r) => (r.id === item.id ? { ...r, preco_unitario: encontrado.valor, fonte: encontrado.fonte, competencia: encontrado.competencia, regime: encontrado.regime } : r))
                );
            } else {
                setPrecosManuais((prev) => ({
                    ...prev,
                    [item.id]: { ...prev[item.id], ...encontrado, unidade: item.unidade },
                }));
            }
            toast.success('Preço aplicado', `${desc}: R$ ${encontrado.valor} (${encontrado.fonte})`);
        } finally {
            setBuscandoNeonAuto(false);
        }
    };

    const handlePreencherTodosViaNeon = async () => {
        if (!composicaoAtual) return;
        setBuscandoNeonAuto(true);
        let preenchidos = 0;
        try {
            if (modoComposicao === 'recursos_medidos') {
                const atualizados = [...recursosMedidos];
                for (let i = 0; i < atualizados.length; i++) {
                    if (atualizados[i].preco_unitario) continue;
                    const enc = await buscarPrecoNeonAutomatico(atualizados[i].descricao, atualizados[i].unidade);
                    if (enc) {
                        atualizados[i] = { ...atualizados[i], preco_unitario: enc.valor, fonte: enc.fonte, competencia: enc.competencia, regime: enc.regime };
                        preenchidos += 1;
                    }
                }
                setRecursosMedidos(atualizados);
            } else {
                const novoMap = { ...precosManuais };
                for (const it of composicaoAtual.itens || []) {
                    if (novoMap[it.id]?.valor) continue;
                    const enc = await buscarPrecoNeonAutomatico(it.descricao_item, it.unidade);
                    if (enc) {
                        novoMap[it.id] = { ...enc, unidade: it.unidade };
                        preenchidos += 1;
                    }
                }
                setPrecosManuais(novoMap);
            }
            if (preenchidos > 0) {
                toast.success('Preenchimento automático', `${preenchidos} insumo(s) preenchido(s) com referências oficiais do Neon.`);
            } else {
                toast.info('Sem novos preços', 'Nenhum insumo pendente encontrou correspondência automática no Neon.');
            }
        } finally {
            setBuscandoNeonAuto(false);
        }
    };

    const variaveisDaComposicao = useMemo(() => {
        if (!composicaoAtual) return [];
        const raw =
            Array.isArray(composicaoAtual.variaveis_entrada) && composicaoAtual.variaveis_entrada.length > 0
                ? composicaoAtual.variaveis_entrada
                : [{ nome: 'quantidade', label: `Quantidade (${composicaoAtual.unidade_medicao})`, unidade: composicaoAtual.unidade_medicao }];

        if (composicaoAtual.unidade_medicao === 'm²' || raw.some((v) => v.nome === 'area')) {
            const extras = raw.filter((v) => !['area', 'quantidade', 'comprimento', 'largura'].includes(v.nome));
            return [
                { nome: 'comprimento', label: 'Comprimento', unidade: 'm' },
                { nome: 'largura', label: 'Largura', unidade: 'm' },
                ...extras,
            ];
        }
        return raw;
    }, [composicaoAtual]);

    const handleVincularInsumoPublicado = (itemKey, insumoId, isRecursoMedido = false) => {
        const ins = insumosPublicados.find((i) => i.id === insumoId);
        if (!ins) return;
        const precoAtivo = (ins.precos || []).find((p) => p.situacao === 'ativo') || ins.precos?.[0];
        if (!precoAtivo) {
            toast.warning('Sem preço ativo', `O insumo "${ins.descricao}" ainda aguarda publicação de preço.`);
            return;
        }
        if (isRecursoMedido) {
            setRecursosMedidos((prev) =>
                prev.map((r) =>
                    r.id === itemKey
                        ? {
                              ...r,
                              descricao: ins.descricao,
                              unidade: ins.unidade,
                              preco_unitario: String(precoAtivo.valor),
                              fonte: precoAtivo.referencial?.nome || ins.fonte_banco,
                              competencia: precoAtivo.competencia,
                              regime: precoAtivo.regime || 'nao_aplicavel',
                          }
                        : r
                )
            );
        } else {
            setPrecosManuais((prev) => ({
                ...prev,
                [itemKey]: {
                    valor: String(precoAtivo.valor),
                    fonte: precoAtivo.referencial?.nome || ins.fonte_banco,
                    competencia: precoAtivo.competencia,
                    regime: precoAtivo.regime || 'nao_aplicavel',
                    unidade: ins.unidade,
                    insumo_id: ins.id,
                },
            }));
        }
    };

    const calculoAoVivo = useMemo(() => {
        if (modoPreliminar || !composicaoAtual) return null;
        if (!elegibilidadeAtual.elegivel && modoComposicao !== 'recursos_medidos') {
            return { erro: elegibilidadeAtual.motivo };
        }
        try {
            const itens = composicaoAtual.itens || [];
            const precosPorItem = {};
            for (const it of itens) {
                const entry = precosManuais[it.id];
                if (entry && entry.valor !== undefined && entry.valor !== '') {
                    precosPorItem[it.id] = {
                        valor: entry.valor,
                        fonte: entry.fonte || 'Referência informada',
                        competencia: entry.competencia || new Date().toISOString().slice(0, 7),
                        regime: entry.regime || 'nao_aplicavel',
                        unidade: entry.unidade || it.unidade,
                    };
                }
            }
            return calcularValoracao({
                composicao: composicaoAtual,
                itens,
                quantitativos,
                precosPorItem,
                natureza,
                dataCalculo: new Date().toISOString().slice(0, 10),
                permitirPendencias: true,
                modoComposicao,
                recursosMedidos: modoComposicao === 'recursos_medidos' ? recursosMedidos : null,
                lancamentosRelacionados: valoracoesSalvas.filter((v) => v.recurso_id && v.recurso_id === recursoId),
            });
        } catch (err) {
            return { erro: err.message };
        }
    }, [modoPreliminar, composicaoAtual, elegibilidadeAtual, modoComposicao, quantitativos, precosManuais, recursosMedidos, natureza, valoracoesSalvas, recursoId]);

    const totaisEvento = useMemo(() => totalizarPorNatureza(valoracoesSalvas), [valoracoesSalvas]);

    const recursosDisponiveisParaVinculo = useMemo(
        () =>
            valoracoesSalvas.filter(
                (v) => v.status_ciclo !== 'revogada' && (v.natureza === 'RESP' || v.recurso_id)
            ),
        [valoracoesSalvas]
    );

    const handleAddRecursoMedido = () => {
        setRecursosMedidos((prev) => [
            ...prev,
            {
                id: `rec-${Date.now()}`,
                descricao: '',
                papel: 'equipamento',
                unidade: 'h',
                quantidade_unitaria: '1',
                horas: '1',
                preco_unitario: '',
                fonte: '',
                competencia: new Date().toISOString().slice(0, 7),
                regime: 'nao_aplicavel',
            },
        ]);
    };

    const handleRemoveRecursoMedido = (id) => {
        setRecursosMedidos((prev) => prev.filter((r) => r.id !== id));
    };

    const handleSalvar = async () => {
        setSalvando(true);
        const chaveIdempotencia = gerarChaveIdempotencia();
        const basePayload = {
            tenantId,
            chaveIdempotencia,
            natureza,
            origemSistema: origemExterna.origem_sistema || 'AVULSA',
            origemTipo: origemExterna.origem_tipo || null,
            origemId: origemExterna.origem_id || null,
            relatorioId: relatorioId || null,
            itemOrigemId: itemOrigemId || null,
            itemOrigemTipo: itemOrigemTipo || null,
            eventoNome: origemExterna.evento_nome || null,
            descricao: descricao || composicaoAtual?.descricao || 'Valoração',
            documentoComprobatorio: documento || null,
            recursoId: recursoId || null,
            usuarioId: userProfile?.id,
            usuarioNome: userProfile?.full_name || userProfile?.email,
        };

        if (!navigator.onLine) {
            salvarRascunhoOffline({
                ...basePayload,
                modo: modoPreliminar ? 'preliminar' : 'calculo',
                ...(modoPreliminar
                    ? {
                          metodologia: preliminar.metodologia,
                          quantitativosTexto: preliminar.quantitativos_texto,
                          justificativa: preliminar.justificativa,
                          valorEstimado: preliminar.valor_estimado,
                      }
                    : {
                          composicao: composicaoAtual,
                          itens: composicaoAtual?.itens || [],
                          quantitativos,
                          precosPorItem: precosManuais,
                      }),
            });
            setOfflineDrafts(listarRascunhosOffline());
            toast.info('Salvo offline', 'Rascunho guardado na fila offline para sincronização.');
            setSalvando(false);
            return;
        }

        try {
            if (modoPreliminar) {
                await criarEstimativaPreliminar({
                    ...basePayload,
                    metodologia: preliminar.metodologia,
                    quantitativosTexto: preliminar.quantitativos_texto,
                    justificativa: preliminar.justificativa,
                    valorEstimado: preliminar.valor_estimado,
                });
            } else {
                const precosPorItem = {};
                for (const it of composicaoAtual?.itens || []) {
                    const entry = precosManuais[it.id];
                    if (entry && entry.valor !== undefined && entry.valor !== '') {
                        precosPorItem[it.id] = {
                            valor: entry.valor,
                            fonte: entry.fonte || 'Referência informada',
                            competencia: entry.competencia || new Date().toISOString().slice(0, 7),
                            regime: entry.regime || 'nao_aplicavel',
                            unidade: entry.unidade || it.unidade,
                        };
                    }
                }
                const calcPayload = {
                    ...basePayload,
                    composicao: composicaoAtual,
                    itens: composicaoAtual?.itens || [],
                    quantitativos,
                    precosPorItem,
                    permitirPendencias: true,
                    modoComposicao,
                    recursosMedidos: modoComposicao === 'recursos_medidos' ? recursosMedidos : null,
                    justificativaAjuste: justificativaAjuste || null,
                    versao: versaoAlvo,
                    valoracaoAnteriorId,
                };
                if (convertendoDeId) {
                    await converterPreliminarEmCalculo({
                        preliminarId: convertendoDeId,
                        ...calcPayload,
                    });
                    setConvertendoDeId(null);
                } else {
                    await criarValoracaoComCalculo(calcPayload);
                }
                setVersaoAlvo(1);
                setValoracaoAnteriorId(null);
            }
            toast.success('Valoração salva', 'Registro salvo com snapshot e memória de cálculo.');
            await carregarDados();
        } catch (err) {
            toast.error('Erro ao salvar', err.message);
        } finally {
            setSalvando(false);
        }
    };

    const handleEnviarRevisao = async (val) => {
        try {
            await enviarParaRevisao({
                valoracaoId: val.id,
                usuarioId: userProfile?.id,
                usuarioNome: userProfile?.full_name || userProfile?.email || 'Técnico',
            });
            toast.success('Enviado para revisão', 'Valoração encaminhada para validação técnica.');
            await carregarDados();
        } catch (err) {
            toast.error('Envio bloqueado', err.message);
        }
    };

    const handleDevolver = async (val) => {
        if (!podeExecutarAcaoRefprecos(perfilEfetivo, 'validar_valoracao')) {
            toast.warning('Permissão insuficiente', 'Apenas perfis de validação podem devolver lançamentos.');
            return;
        }
        const motivo = window.prompt('Informe o motivo da devolução para correção:');
        if (!motivo || !motivo.trim()) return;
        try {
            await devolverValoracao({
                valoracaoId: val.id,
                devolvidoPor: userProfile?.id,
                devolvidoPorNome: userProfile?.full_name || userProfile?.email || 'Validador',
                motivoDevolucao: motivo,
            });
            toast.info('Valoração devolvida', 'O técnico poderá gerar uma nova versão corrigida.');
            await carregarDados();
        } catch (err) {
            toast.error('Erro ao devolver', err.message);
        }
    };

    const handleValidar = async (val) => {
        if (!podeExecutarAcaoRefprecos(perfilEfetivo, 'validar_valoracao')) {
            toast.warning('Permissão insuficiente', 'Apenas perfis de validação técnica podem validar lançamentos.');
            return;
        }
        try {
            await validarValoracao({
                valoracaoId: val.id,
                validadoPor: userProfile?.id,
                validadoPorNome: userProfile?.full_name || userProfile?.email || 'Validador Técnico',
            });
            toast.success('Valoração validada', 'Evento publicado no outbox e valor apto para o consolidado REDAP.');
            await carregarDados();
        } catch (err) {
            toast.error('Validação bloqueada', err.message);
        }
    };

    const handleConverterPreliminar = (val) => {
        setConvertendoDeId(val.id);
        setNatureza(val.natureza === 'PREJ' ? 'DANO' : val.natureza);
        setDescricao(val.descricao || '');
        setDocumento(val.documento_comprobatorio || '');
        setModoPreliminar(false);
        toast.info('Conversão iniciada', 'Selecione a composição e informe os quantitativos para substituir a estimativa preliminar.');
    };

    const handleReabrir = (val, comoNovaVersao = false) => {
        if (comoNovaVersao) {
            setVersaoAlvo((val.versao || 1) + 1);
            setValoracaoAnteriorId(val.id);
        } else {
            setVersaoAlvo(val.versao || 1);
            setValoracaoAnteriorId(null);
        }
        setNatureza(val.natureza);
        setDescricao(val.descricao || '');
        setDocumento(val.documento_comprobatorio || '');
        setRecursoId(val.recurso_id || '');
        setRelatorioId(val.relatorio_id || '');
        setItemOrigemId(val.item_origem_id || '');
        setItemOrigemTipo(val.item_origem_tipo || '');
        if (val.composicao_id) setComposicaoId(val.composicao_id);

        const mem = Array.isArray(val.memoria) ? val.memoria[0]?.memoria_json : val.memoria?.memoria_json;
        const snap = Array.isArray(val.snapshot) ? val.snapshot[0] : val.snapshot;
        if (val.maturidade === 'preliminar') {
            setModoPreliminar(true);
            setPreliminar({
                metodologia: mem?.estimativa_preliminar?.metodologia || '',
                quantitativos_texto: mem?.estimativa_preliminar?.quantitativos_texto || '',
                justificativa: mem?.estimativa_preliminar?.justificativa || '',
                valor_estimado: String(val.valor_total || ''),
            });
        } else {
            setModoPreliminar(false);
            if (mem?.variaveis) setQuantitativos(mem.variaveis);
            const modo = val.modo_composicao || mem?.modo_composicao || 'padronizada';
            setModoComposicao(modo);
            if (modo === 'recursos_medidos' && Array.isArray(snap?.precos_snapshot)) {
                setRecursosMedidos(
                    snap.precos_snapshot.map((r, idx) => ({
                        id: r.id || `rec-${idx}`,
                        descricao: r.descricao || r.item || '',
                        papel: r.papel || 'mao_de_obra',
                        unidade: r.unidade || 'h',
                        quantidade_unitaria: String(r.quantidade_unitaria ?? r.quantidade ?? '1'),
                        horas: String(r.horas ?? r.multiplicador ?? '1'),
                        preco_unitario: String(r.preco_unitario ?? ''),
                        fonte: r.fonte || '',
                        competencia: r.competencia || '',
                        regime: r.regime || 'nao_aplicavel',
                    }))
                );
            } else if (Array.isArray(snap?.precos_snapshot)) {
                const mapPrecos = {};
                for (const p of snap.precos_snapshot) {
                    if (p.item) {
                        mapPrecos[p.item] = {
                            valor: String(p.valor ?? ''),
                            fonte: p.fonte || '',
                            competencia: p.competencia || '',
                            regime: p.regime || 'nao_aplicavel',
                            unidade: p.unidade || '',
                        };
                    }
                }
                setPrecosManuais(mapPrecos);
            }
        }
        toast.info(
            comoNovaVersao ? 'Nova versão' : 'Rascunho reaberto',
            comoNovaVersao
                ? `Preparando versão ${(val.versao || 1) + 1} a partir da valoração devolvida.`
                : 'Dados da valoração carregados no formulário para edição.'
        );
    };

    const handleNovaVersao = (val) => handleReabrir(val, true);

    const handleSincronizarOffline = async () => {
        const res = await sincronizarRascunhosOffline();
        setOfflineDrafts(listarRascunhosOffline());
        toast.success('Sincronização', `${res.sincronizados} rascunho(s) sincronizado(s).`);
        await carregarDados();
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-black text-slate-900">Valoração do registro</h2>
                    {origemExterna.origem_id && (
                        <p className="text-xs text-blue-700 font-bold">
                            Vinculado a {origemExterna.origem_sistema} · {origemExterna.evento_nome || origemExterna.origem_id}
                        </p>
                    )}
                </div>
                {offlineDrafts.length > 0 && (
                    <button
                        type="button"
                        onClick={handleSincronizarOffline}
                        className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-2"
                    >
                        <WifiOff size={14} /> {offlineDrafts.length} rascunho(s) offline · <RefreshCw size={12} /> Sincronizar
                    </button>
                )}
            </div>

            {convertendoDeId && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800 flex items-center justify-between">
                    <span>
                        <strong>Convertendo estimativa preliminar em cálculo completo</strong> (a preliminar será revogada automaticamente ao salvar).
                    </span>
                    <button type="button" onClick={() => setConvertendoDeId(null)} className="font-bold underline">
                        Cancelar
                    </button>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Coluna Esquerda: Entrada */}
                <div className="lg:col-span-5 space-y-4">
                    {/* Vínculo setorial REDAP quando aberto pelo evento */}
                    {origemExterna.origem_sistema === 'REDAP' && (
                        <div className="bg-white border border-blue-200 rounded-2xl p-4 shadow-sm space-y-2.5">
                            <h3 className="text-xs font-black text-slate-900 uppercase">Vínculo com Relatório Setorial (REDAP)</h3>
                            <select
                                value={relatorioId}
                                onChange={(e) => {
                                    setRelatorioId(e.target.value);
                                    setItemOrigemId('');
                                    setItemOrigemTipo('');
                                }}
                                className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                            >
                                <option value="">Lançamento direto no evento (operação geral)</option>
                                {relatoriosSetoriais.map((r) => (
                                    <option key={r.id} value={r.id}>
                                        {r.secretaria_nome || r.secretaria_key} ({r.status || 'rascunho'})
                                    </option>
                                ))}
                            </select>
                            {relatorioId && (
                                <div className="space-y-2">
                                    {itensRelatorio.length > 0 && (
                                        <select
                                            value={itemOrigemId}
                                            onChange={(e) => {
                                                const selId = e.target.value;
                                                setItemOrigemId(selId);
                                                const found = itensRelatorio.find((it) => it.id === selId);
                                                if (found) {
                                                    setItemOrigemTipo(found.tipo);
                                                    setNatureza(found.natureza);
                                                    if (found.descricao) setDescricao(found.descricao);
                                                    if (found.quantidade) {
                                                        setQuantitativos((q) => ({ ...q, area: found.quantidade, quantidade: found.quantidade }));
                                                    }
                                                }
                                            }}
                                            className="w-full h-9 px-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800"
                                        >
                                            <option value="">Selecione o item do relatório setorial...</option>
                                            {itensRelatorio.map((it) => (
                                                <option key={`${it.tipo}-${it.id}`} value={it.id}>
                                                    {it.label}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                    <div className="grid grid-cols-2 gap-2">
                                        <select
                                            value={itemOrigemTipo}
                                            onChange={(e) => setItemOrigemTipo(e.target.value)}
                                            className="h-8 px-2.5 rounded-xl border border-slate-200 text-[11px]"
                                        >
                                            <option value="">Tipo do item...</option>
                                            <option value="dano">Dano material</option>
                                            <option value="prejuizo">Prejuízo econômico</option>
                                            <option value="recurso">Recurso mobilizado</option>
                                            <option value="despesa">Despesa comprovada</option>
                                        </select>
                                        <input
                                            placeholder="Ref. / ID do item"
                                            value={itemOrigemId}
                                            onChange={(e) => setItemOrigemId(e.target.value)}
                                            className="h-8 px-3 rounded-xl border border-slate-200 text-[11px]"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* 1. Natureza */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                        <h3 className="text-xs font-black text-slate-900 uppercase">1. Natureza do lançamento</h3>
                        <div className="flex flex-wrap gap-1.5">
                            {NATUREZAS.map((n) => (
                                <button
                                    key={n.id}
                                    type="button"
                                    onClick={() => setNatureza(n.id)}
                                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition ${
                                        natureza === n.id
                                            ? 'bg-[#122e65] text-white'
                                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                    }`}
                                >
                                    {n.label}
                                </button>
                            ))}
                        </div>
                        <p className="text-[11px] text-slate-500">
                            {NATUREZAS.find((n) => n.id === natureza)?.desc}
                        </p>
                    </div>

                    {/* 2. Composição ou Preliminar */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-black text-slate-900 uppercase">2. Composição</h3>
                            {natureza !== 'PREJ' && (
                                <button
                                    type="button"
                                    onClick={() => setModoPreliminar(!modoPreliminar)}
                                    className="text-[11px] font-bold text-[#122e65] underline"
                                >
                                    {modoPreliminar ? 'Usar composição do catálogo' : 'Registrar estimativa preliminar'}
                                </button>
                            )}
                        </div>

                        {modoPreliminar ? (
                            <div className="space-y-2">
                                <input
                                    placeholder="Metodologia adotada *"
                                    value={preliminar.metodologia}
                                    onChange={(e) => setPreliminar({ ...preliminar, metodologia: e.target.value })}
                                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                                />
                                <input
                                    placeholder="Quantitativos disponíveis (ex: 15 dias sem aula)"
                                    value={preliminar.quantitativos_texto}
                                    onChange={(e) => setPreliminar({ ...preliminar, quantitativos_texto: e.target.value })}
                                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                                />
                                <textarea
                                    rows={2}
                                    placeholder="Justificativa técnica *"
                                    value={preliminar.justificativa}
                                    onChange={(e) => setPreliminar({ ...preliminar, justificativa: e.target.value })}
                                    className="w-full p-3 rounded-xl border border-slate-200 text-xs"
                                />
                                <div>
                                    <label className="text-[11px] font-bold text-slate-600">Valor estimado (R$) *</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        placeholder="0.00"
                                        value={preliminar.valor_estimado}
                                        onChange={(e) => setPreliminar({ ...preliminar, valor_estimado: e.target.value })}
                                        className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs font-bold mt-1"
                                    />
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                <select
                                    value={composicaoId}
                                    onChange={(e) => setComposicaoId(e.target.value)}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800"
                                >
                                    <option value="">Selecione uma composição...</option>
                                    {composicoes.map((c) => {
                                        const elig = isComposicaoCalculavel(c);
                                        return (
                                            <option key={c.id} value={c.id}>
                                                {c.codigo} — {c.descricao} ({c.unidade_medicao}) · v{c.versao}{!elig.elegivel ? ' [Incompleta]' : ''}
                                            </option>
                                        );
                                    })}
                                </select>
                                {composicaoAtual && (
                                    <div className="flex items-center justify-between text-[11px] bg-slate-50 px-3 py-1.5 rounded-xl">
                                        <span className="text-slate-600 font-semibold">
                                            Modo: <strong>{modoComposicao === 'recursos_medidos' ? 'Recursos medidos' : 'Padronizada'}</strong>
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setModoComposicao((m) => (m === 'padronizada' ? 'recursos_medidos' : 'padronizada'))
                                            }
                                            className="text-[#122e65] font-bold underline"
                                        >
                                            Alternar modo
                                        </button>
                                    </div>
                                )}
                                {!elegibilidadeAtual.elegivel && modoComposicao !== 'recursos_medidos' && (
                                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center justify-between gap-2">
                                        <span>{elegibilidadeAtual.motivo}</span>
                                        <button
                                            type="button"
                                            onClick={() => setModoPreliminar(true)}
                                            className="font-bold underline shrink-0"
                                        >
                                            Preliminar
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* 3. Quantitativos, Preços e Evidência */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                        <h3 className="text-xs font-black text-slate-900 uppercase">3. Quantitativos e Comprovação</h3>
                        <input
                            placeholder="Descrição específica do lançamento (ex: Ponte do Córrego Fundo)"
                            value={descricao}
                            onChange={(e) => setDescricao(e.target.value)}
                            className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                        />

                        {!modoPreliminar && modoComposicao === 'padronizada' && (
                            <>
                                {variaveisDaComposicao.map((v) => {
                                    const lbl = v.label || v.nome;
                                    const suffix = v.unidade && !lbl.includes(`(${v.unidade})`) ? ` (${v.unidade})` : '';
                                    return (
                                        <div key={v.nome}>
                                            <label className="text-[11px] font-bold text-slate-600">{lbl}{suffix}</label>
                                            <DecimalMaskInput
                                                placeholder="0,00"
                                                value={quantitativos[v.nome] ?? ''}
                                                onChange={(val) => {
                                                    setQuantitativos((prev) => {
                                                        const next = { ...prev, [v.nome]: val };
                                                        if (v.nome === 'comprimento' || v.nome === 'largura') {
                                                            delete next.area;
                                                            delete next.quantidade;
                                                        }
                                                        return next;
                                                    });
                                                }}
                                                className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs font-bold font-mono mt-1"
                                            />
                                        </div>
                                    );
                                })}
                                {(composicaoAtual?.unidade_medicao === 'm²' || variaveisDaComposicao.some((v) => v.nome === 'comprimento')) &&
                                    quantitativos.comprimento &&
                                    quantitativos.largura && (
                                        <p className="text-[11px] font-bold text-[#122e65] bg-blue-50 px-3 py-1.5 rounded-xl">
                                            Área calculada: {formatDecimalBR(quantitativos.comprimento)} m × {formatDecimalBR(quantitativos.largura)} m ={' '}
                                            {formatDecimalBR(Number(quantitativos.comprimento) * Number(quantitativos.largura))} m²
                                        </p>
                                    )}

                                {composicaoAtual?.itens?.length > 0 && (
                                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="text-[11px] font-bold text-slate-500">Preços unitários dos insumos (R$)</p>
                                            <button
                                                type="button"
                                                disabled={buscandoNeonAuto}
                                                onClick={handlePreencherTodosViaNeon}
                                                className="px-2.5 py-1 rounded-lg bg-blue-50 text-[#122e65] text-[11px] font-bold hover:bg-blue-100 disabled:opacity-50"
                                            >
                                                {buscandoNeonAuto ? 'Buscando...' : 'Auto-preencher via Neon'}
                                            </button>
                                        </div>
                                        {composicaoAtual.itens.map((it) => {
                                            const entry = precosManuais[it.id] || {};
                                            return (
                                                <div key={it.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-xs font-semibold text-slate-800 truncate">
                                                            {it.descricao_item} ({it.unidade}) · coef {it.coeficiente}
                                                        </span>
                                                        <div className="flex items-center gap-1 shrink-0">
                                                            <button
                                                                type="button"
                                                                disabled={buscandoNeonAuto}
                                                                onClick={() => handleBuscarNeonItem(it, false)}
                                                                className="px-1.5 py-0.5 rounded bg-blue-100 text-[#122e65] text-[10px] font-bold hover:bg-blue-200"
                                                                title="Buscar e aplicar preço oficial do Neon para este insumo"
                                                            >
                                                                Neon
                                                            </button>
                                                            {(!entry.valor || entry.valor === '') && (
                                                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                                                    Pendente
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    {insumosPublicados.length > 0 && (
                                                        <select
                                                            value=""
                                                            onChange={(e) => handleVincularInsumoPublicado(it.id, e.target.value, false)}
                                                            className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-[11px]"
                                                        >
                                                            <option value="">Vincular insumo publicado...</option>
                                                            {insumosPublicados.map((ins) => (
                                                                <option key={ins.id} value={ins.id}>
                                                                    {ins.codigo} — {ins.descricao} ({ins.unidade})
                                                                </option>
                                                            ))}
                                                        </select>
                                                    )}
                                                    <div className="grid grid-cols-3 gap-1.5">
                                                        <input
                                                            type="number"
                                                            step="0.01"
                                                            placeholder="R$ unit."
                                                            value={entry.valor ?? ''}
                                                            onChange={(e) =>
                                                                setPrecosManuais({
                                                                    ...precosManuais,
                                                                    [it.id]: { ...entry, valor: e.target.value },
                                                                })
                                                            }
                                                            className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                                                        />
                                                        <input
                                                            placeholder="Fonte"
                                                            value={entry.fonte ?? ''}
                                                            onChange={(e) =>
                                                                setPrecosManuais({
                                                                    ...precosManuais,
                                                                    [it.id]: { ...entry, fonte: e.target.value },
                                                                })
                                                            }
                                                            className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-[11px]"
                                                        />
                                                        <input
                                                            placeholder="Comp. (AAAA-MM)"
                                                            value={entry.competencia ?? ''}
                                                            onChange={(e) =>
                                                                setPrecosManuais({
                                                                    ...precosManuais,
                                                                    [it.id]: { ...entry, competencia: e.target.value },
                                                                })
                                                            }
                                                            className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-[11px]"
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </>
                        )}

                        {!modoPreliminar && modoComposicao === 'recursos_medidos' && (
                            <div className="space-y-2.5 pt-1">
                                <div className="flex items-center justify-between">
                                    <p className="text-[11px] font-bold text-slate-600">Recursos mobilizados na operação</p>
                                    <button
                                        type="button"
                                        onClick={handleAddRecursoMedido}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-[#122e65] text-[11px] font-bold hover:bg-blue-100"
                                    >
                                        <Plus size={12} /> Adicionar linha
                                    </button>
                                </div>
                                {recursosMedidos.map((rec) => (
                                    <div key={rec.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                placeholder="Descrição (ex: Servidores, Retroescavadeira, Caminhão)"
                                                value={rec.descricao}
                                                onChange={(e) =>
                                                    setRecursosMedidos((prev) =>
                                                        prev.map((r) => (r.id === rec.id ? { ...r, descricao: e.target.value } : r))
                                                    )
                                                }
                                                className="flex-1 h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveRecursoMedido(rec.id)}
                                                className="p-1.5 text-slate-400 hover:text-red-600"
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                        {insumosPublicados.length > 0 && (
                                            <select
                                                value=""
                                                onChange={(e) => handleVincularInsumoPublicado(rec.id, e.target.value, true)}
                                                className="w-full h-8 px-2 rounded-lg border border-slate-200 bg-white text-[11px]"
                                            >
                                                <option value="">Vincular insumo publicado...</option>
                                                {insumosPublicados.map((ins) => (
                                                    <option key={ins.id} value={ins.id}>
                                                        {ins.codigo} — {ins.descricao} ({ins.unidade})
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                        <div className="grid grid-cols-4 gap-1.5">
                                            <input
                                                type="number"
                                                step="0.01"
                                                placeholder="Qtd (ex: 30)"
                                                value={rec.quantidade_unitaria}
                                                onChange={(e) =>
                                                    setRecursosMedidos((prev) =>
                                                        prev.map((r) => (r.id === rec.id ? { ...r, quantidade_unitaria: e.target.value } : r))
                                                    )
                                                }
                                                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs"
                                            />
                                            <input
                                                type="number"
                                                step="0.01"
                                                placeholder="Horas (ex: 4)"
                                                value={rec.horas}
                                                onChange={(e) =>
                                                    setRecursosMedidos((prev) =>
                                                        prev.map((r) => (r.id === rec.id ? { ...r, horas: e.target.value } : r))
                                                    )
                                                }
                                                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs"
                                            />
                                            <input
                                                placeholder="Unid."
                                                value={rec.unidade}
                                                onChange={(e) =>
                                                    setRecursosMedidos((prev) =>
                                                        prev.map((r) => (r.id === rec.id ? { ...r, unidade: e.target.value } : r))
                                                    )
                                                }
                                                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs"
                                            />
                                            <input
                                                type="number"
                                                step="0.01"
                                                placeholder="R$/unid."
                                                value={rec.preco_unitario}
                                                onChange={(e) =>
                                                    setRecursosMedidos((prev) =>
                                                        prev.map((r) => (r.id === rec.id ? { ...r, preco_unitario: e.target.value } : r))
                                                    )
                                                }
                                                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                                            />
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <input
                                                placeholder="Fonte (ex: Folha Municipal)"
                                                value={rec.fonte}
                                                onChange={(e) =>
                                                    setRecursosMedidos((prev) =>
                                                        prev.map((r) => (r.id === rec.id ? { ...r, fonte: e.target.value } : r))
                                                    )
                                                }
                                                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-[11px]"
                                            />
                                            <input
                                                placeholder="Competência (AAAA-MM)"
                                                value={rec.competencia}
                                                onChange={(e) =>
                                                    setRecursosMedidos((prev) =>
                                                        prev.map((r) => (r.id === rec.id ? { ...r, competencia: e.target.value } : r))
                                                    )
                                                }
                                                className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-[11px]"
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        <input
                            placeholder="Documento comprobatório (OS, Relatório, NF)"
                            value={documento}
                            onChange={(e) => setDocumento(e.target.value)}
                            className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                        />

                        {/* Seleção de recurso vinculado (evita soma duplicada RESP + DESP) */}
                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-slate-600">
                                Vincular a recurso / operação (evita dupla contagem RESP × DESP)
                            </label>
                            {recursosDisponiveisParaVinculo.length > 0 && (
                                <select
                                    value={recursoId}
                                    onChange={(e) => setRecursoId(e.target.value)}
                                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                                >
                                    <option value="">Nenhum vínculo / novo recurso</option>
                                    {recursosDisponiveisParaVinculo.map((r) => {
                                        const key = r.recurso_id || r.id;
                                        return (
                                            <option key={r.id} value={key}>
                                                [{r.natureza}] {r.descricao || r.composicao_codigo} · R$ {Number(r.valor_total || 0).toFixed(2)}
                                            </option>
                                        );
                                    })}
                                </select>
                            )}
                            <input
                                placeholder="Ou informe código do recurso/operação (ex: OP-LIM-01)"
                                value={recursoId}
                                onChange={(e) => setRecursoId(e.target.value)}
                                className="w-full h-8 px-3 rounded-xl border border-slate-200 text-[11px]"
                            />
                        </div>
                    </div>
                </div>

                {/* Coluna Direita: Memória ao vivo e Totais */}
                <div className="lg:col-span-7 space-y-4">
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-black text-slate-900">Memória de cálculo</h3>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                                {modoPreliminar ? 'Estimativa preliminar' : 'Calculado automaticamente'}
                            </span>
                        </div>

                        {calculoAoVivo?.erro && (
                            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                                {calculoAoVivo.erro}
                            </div>
                        )}

                        {calculoAoVivo?.pendencias_preco?.length > 0 && (
                            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                                <div>
                                    <p className="font-bold">
                                        {calculoAoVivo.pendencias_preco.length} insumo(s) sem preço vinculado
                                    </p>
                                    <p className="text-[11px]">
                                        Você pode salvar como rascunho, mas a validação do cálculo completo fica bloqueada até vincular todos os preços.
                                    </p>
                                </div>
                            </div>
                        )}

                        {calculoAoVivo && !calculoAoVivo.erro ? (
                            <>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs">
                                        <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase font-black">
                                            <tr>
                                                <th className="px-3 py-2">Insumo / Recurso</th>
                                                <th className="px-3 py-2">Fórmula / Qtd.</th>
                                                <th className="px-3 py-2">Fonte / Comp.</th>
                                                <th className="px-3 py-2">Preço unit.</th>
                                                <th className="px-3 py-2 text-right">Subtotal</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {calculoAoVivo.linhas.map((l, idx) => (
                                                <tr key={idx} className={l.preco_pendente ? 'bg-amber-50/40' : ''}>
                                                    <td className="px-3 py-2 font-semibold text-slate-800">{l.item}</td>
                                                    <td className="px-3 py-2 text-slate-600 text-[11px]">{l.formula || `${l.quantidade} ${l.unidade}`}</td>
                                                    <td className="px-3 py-2 text-slate-500 text-[11px]">
                                                        {l.fonte} · {l.competencia}
                                                    </td>
                                                    <td className="px-3 py-2 font-mono">
                                                        {l.preco_pendente ? (
                                                            <span className="text-amber-700 font-bold text-[11px]">Pendente</span>
                                                        ) : (
                                                            `R$ ${l.preco_unitario}`
                                                        )}
                                                    </td>
                                                    <td className="px-3 py-2 font-mono font-bold text-right">R$ {l.subtotal}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="flex justify-between items-center pt-3 border-t border-slate-200">
                                    <span className="text-xs font-black text-slate-700">Total — {natureza}</span>
                                    <span className="text-lg font-black text-[#122e65]">R$ {calculoAoVivo.total}</span>
                                </div>
                            </>
                        ) : modoPreliminar ? (
                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                                <p className="text-xs font-bold text-slate-700">Situação: Estimativa preliminar</p>
                                <p className="text-xs text-slate-600">Metodologia: {preliminar.metodologia || '---'}</p>
                                <p className="text-lg font-black text-[#122e65]">
                                    R$ {Number(preliminar.valor_estimado || 0).toFixed(2)}
                                </p>
                            </div>
                        ) : (
                            <p className="text-xs text-slate-400">
                                Preencha os quantitativos e vincule os preços para visualizar a memória de cálculo ao vivo.
                            </p>
                        )}
                    </div>

                    {/* Totais por natureza (sem total geral) */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
                        <h3 className="text-xs font-black text-slate-900 uppercase">Totais do evento, por natureza</h3>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {['DANO', 'PREJ', 'RESP', 'DESP'].map((nat) => (
                                <div key={nat} className={`p-3 rounded-xl border ${natureza === nat ? 'border-[#122e65] bg-blue-50/30' : 'border-slate-200'}`}>
                                    <p className="text-[10px] font-black text-slate-500">{nat}</p>
                                    <p className="text-sm font-black text-slate-900 mt-0.5">R$ {totaisEvento[nat].validado}</p>
                                    <p className="text-[10px] text-slate-400">Não validado: R$ {totaisEvento[nat].nao_validado}</p>
                                    {nat === 'RESP' && Number(totaisEvento.RESP.sobreposicao_abatida) > 0 && (
                                        <p className="text-[10px] text-blue-700 font-semibold">
                                            Abatido DESP: R$ {totaisEvento.RESP.sobreposicao_abatida}
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                        <p className="text-[11px] text-slate-400">
                            Sem total geral: as naturezas não se somam. Sobreposições RESP × DESP vinculadas ao mesmo recurso são abatidas automaticamente.
                        </p>

                        <div className="flex flex-wrap justify-end gap-2 pt-2">
                            <button
                                type="button"
                                disabled={salvando}
                                onClick={handleSalvar}
                                className="px-4 py-2.5 rounded-xl bg-[#122e65] text-white text-xs font-bold flex items-center gap-2 hover:bg-[#193d82]"
                            >
                                <Save size={14} /> {salvando ? 'Salvando...' : 'Salvar rascunho'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Lista de valorações salvas */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
                <h3 className="text-sm font-black text-slate-900">Valorações registradas</h3>
                {valoracoesSalvas.length === 0 ? (
                    <p className="text-xs text-slate-400">Nenhuma valoração registrada ainda.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase font-black">
                                <tr>
                                    <th className="px-3 py-2">Natureza</th>
                                    <th className="px-3 py-2">Descrição / Composição</th>
                                    <th className="px-3 py-2">Estado / Maturidade</th>
                                    <th className="px-3 py-2">Valor</th>
                                    <th className="px-3 py-2 text-right">Ações</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {valoracoesSalvas.map((v) => (
                                    <tr key={v.id}>
                                        <td className="px-3 py-2 font-black text-[#122e65]">
                                            {v.natureza}
                                            <span className="block text-[10px] font-normal text-slate-400">v{v.versao || 1}</span>
                                        </td>
                                        <td className="px-3 py-2 text-slate-700">
                                            {v.descricao || v.composicao_codigo}
                                            {v.status_ciclo === 'devolvida' && v.motivo_devolucao && (
                                                <p className="text-[11px] text-red-600 mt-0.5">
                                                    Devolvida por {v.devolvido_por_nome}: {v.motivo_devolucao}
                                                </p>
                                            )}
                                        </td>
                                        <td className="px-3 py-2">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_BADGE[v.status_ciclo] || STATUS_BADGE.rascunho}`}>
                                                {v.status_ciclo} · {v.maturidade}
                                            </span>
                                        </td>
                                        <td className="px-3 py-2 font-mono font-bold">R$ {Number(v.valor_total || 0).toFixed(2)}</td>
                                        <td className="px-3 py-2 text-right space-x-1.5 whitespace-nowrap">
                                            <button
                                                type="button"
                                                onClick={() => gerarMemoriaCalculoPDF({ valoracao: v, memoria: v.memoria?.memoria_json, municipioNome })}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-slate-700 font-bold hover:bg-slate-50"
                                            >
                                                <FileDown size={12} /> PDF
                                            </button>
                                            {v.maturidade === 'preliminar' && v.status_ciclo !== 'revogada' && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleConverterPreliminar(v)}
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 text-[#122e65] font-bold hover:bg-blue-100"
                                                >
                                                    <ArrowRightLeft size={12} /> Converter
                                                </button>
                                            )}
                                            {v.status_ciclo === 'rascunho' && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleReabrir(v, false)}
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold hover:bg-slate-200"
                                                >
                                                    Reabrir
                                                </button>
                                            )}
                                            {(v.status_ciclo === 'rascunho' || v.status_ciclo === 'devolvida') && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleEnviarRevisao(v)}
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 text-white font-bold hover:bg-blue-700"
                                                >
                                                    <Send size={12} /> Enviar revisão
                                                </button>
                                            )}
                                            {v.status_ciclo === 'devolvida' && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleNovaVersao(v)}
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-100 text-amber-900 font-bold hover:bg-amber-200"
                                                >
                                                    <RotateCcw size={12} /> Corrigir (v{(v.versao || 1) + 1})
                                                </button>
                                            )}
                                            {v.status_ciclo === 'em_validacao' && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleDevolver(v)}
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 text-red-700 font-bold hover:bg-red-100"
                                                >
                                                    <RotateCcw size={12} /> Devolver
                                                </button>
                                            )}
                                            {v.status_ciclo !== 'validada' && v.status_ciclo !== 'revogada' && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleValidar(v)}
                                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                                                >
                                                    <CheckCircle2 size={12} /> Validar
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}
