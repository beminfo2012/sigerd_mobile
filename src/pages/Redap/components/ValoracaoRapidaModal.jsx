import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Calculator, CheckCircle2, Save, Loader2, ChevronDown, ChevronUp, ExternalLink, AlertTriangle } from 'lucide-react';
import { listarComposicoes, isComposicaoCalculavel, mapearItemParaComposicao } from '../../../services/refprecos/catalogoService';
import { listarInsumos } from '../../../services/refprecos/referenciaisService';
import { calcularValoracao } from '../../../services/refprecos/motorCalculo';
import { criarValoracaoComCalculo, validarValoracao } from '../../../services/refprecos/valoracoesService';
import { gerarChaveIdempotencia } from '../../../services/refprecos/offlineSync';
import { podeExecutarAcaoRefprecos, resolverPerfilRefprecos } from '../../../services/refprecos/governancaService';
import { buscarPrecoNeonAutomatico } from '../../../services/refprecos/neonAutoLookup';
import DecimalMaskInput, { formatDecimalBR } from '../../../components/DecimalMaskInput';
import { formatBRL } from '../../../utils/redapModelsConfig';
import { toast } from '../../../components/ToastNotification';

export default function ValoracaoRapidaModal({
    open,
    onClose,
    itemContext,
    user,
    onValorAplicado,
    onAbrirAvancado,
}) {
    const [loading, setLoading] = useState(true);
    const [buscandoPrecos, setBuscandoPrecos] = useState(false);
    const [salvando, setSalvando] = useState(false);
    const [mostrarMemoria, setMostrarMemoria] = useState(false);

    const [composicoes, setComposicoes] = useState([]);
    const [insumosPublicados, setInsumosPublicados] = useState([]);
    const [composicaoId, setComposicaoId] = useState('');
    const [estadoDano, setEstadoDano] = useState('danificada'); // 'danificada' | 'destruida'
    const [percentualDano, setPercentualDano] = useState('40');
    const [quantitativos, setQuantitativos] = useState({});
    const [precosPorItem, setPrecosPorItem] = useState({});
    const [recursosMedidos, setRecursosMedidos] = useState([]);
    const lookupSeqRef = useRef(0);

    const perfilEfetivo = resolverPerfilRefprecos(user);
    const podeValidar = podeExecutarAcaoRefprecos(perfilEfetivo, 'validar_valoracao');

    useEffect(() => {
        if (!open || !itemContext) return;
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const [comps, ins] = await Promise.all([
                    listarComposicoes({ situacao: 'ativa' }),
                    listarInsumos(),
                ]);
                if (cancelled) return;
                const calculaveis = (comps || []).filter((c) => isComposicaoCalculavel(c).elegivel);
                setComposicoes(calculaveis);
                setInsumosPublicados(ins || []);

                const item = itemContext.item || {};
                const textoBusca = item.item || item.descricao || item.servico || item.titulo || item.categoria || '';
                const dest = Number(item.quantidade_destruida || 0);
                setEstadoDano(dest > 0 ? 'destruida' : 'danificada');

                const autoComp = mapearItemParaComposicao(textoBusca, calculaveis) || calculaveis[0] || null;
                setComposicaoId(autoComp?.id || '');
                setQuantitativos(autoComp?.tipo_volume === 'corte' ? { fator_empolamento: '1.25' } : {});
                setPrecosPorItem({});
            } catch (err) {
                console.error(err);
                toast.error('Erro', 'Não foi possível carregar o catálogo de composições.');
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [open, itemContext]);

    const composicaoAtual = useMemo(
        () => composicoes.find((c) => c.id === composicaoId) || null,
        [composicoes, composicaoId]
    );

    const variaveis = useMemo(() => {
        if (!composicaoAtual) return [];
        const raw =
            Array.isArray(composicaoAtual.variaveis_entrada) && composicaoAtual.variaveis_entrada.length > 0
                ? composicaoAtual.variaveis_entrada
                : [{ nome: 'quantidade', label: `Quantidade (${composicaoAtual.unidade_medicao})`, unidade: composicaoAtual.unidade_medicao }];

        // Para qualquer composição em m², apresentar sempre 2 campos: Comprimento (m) x Largura (m)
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

    // Auto-preenchimento de preços (publicados + Neon) ao trocar composição
    useEffect(() => {
        if (!open || !composicaoAtual) return;
        const seq = ++lookupSeqRef.current;

        if (composicaoAtual.tipo_volume === 'corte') {
            setQuantitativos((prev) => (prev.fator_empolamento ? prev : { ...prev, fator_empolamento: '1.25' }));
        }

        const compAtual = new Date().toISOString().slice(0, 7);
        const matchInsumo = (it) => {
            const descNorm = String(it.descricao_item || '').toLowerCase();
            return insumosPublicados.find((ins) => {
                if (it.insumo_id && ins.id === it.insumo_id) return true;
                if (it.insumo_codigo_ref && ins.codigo === it.insumo_codigo_ref) return true;
                const palavras = descNorm.split(/\s+/).filter((w) => w.length >= 4);
                return palavras.some((p) => String(ins.descricao || '').toLowerCase().includes(p));
            });
        };

        if (composicaoAtual.modo_composicao === 'recursos_medidos') {
            setRecursosMedidos(
                (composicaoAtual.itens || []).map((it, idx) => ({
                    id: it.id || `rec-${idx}`,
                    descricao: it.descricao_item,
                    papel: it.papel || 'mao_de_obra',
                    unidade: it.unidade || 'h',
                    quantidade_unitaria: '1',
                    horas: quantitativos.horas || '4',
                    preco_unitario: '',
                    fonte: 'Tabela Municipal',
                    competencia: compAtual,
                }))
            );
            return;
        }

        const autoMap = {};
        const semPreco = [];
        for (const it of composicaoAtual.itens || []) {
            const ins = matchInsumo(it);
            const precoAtivo = ins ? ((ins.precos || []).find((p) => p.situacao === 'ativo') || ins.precos?.[0]) : null;
            if (precoAtivo) {
                autoMap[it.id] = {
                    valor: String(precoAtivo.valor),
                    fonte: precoAtivo.referencial?.nome || ins.fonte_banco,
                    competencia: precoAtivo.competencia,
                    regime: precoAtivo.regime || 'nao_aplicavel',
                    unidade: ins.unidade || it.unidade,
                };
            } else {
                semPreco.push(it);
            }
        }
        setPrecosPorItem(autoMap);

        if (semPreco.length > 0) {
            (async () => {
                setBuscandoPrecos(true);
                try {
                    const neonMap = {};
                    await Promise.all(
                        semPreco.map(async (it) => {
                            const enc = await buscarPrecoNeonAutomatico(it.descricao_item, it.unidade);
                            if (enc) neonMap[it.id] = enc;
                        })
                    );
                    if (lookupSeqRef.current === seq && Object.keys(neonMap).length > 0) {
                        setPrecosPorItem((prev) => ({ ...prev, ...neonMap }));
                    }
                } finally {
                    if (lookupSeqRef.current === seq) setBuscandoPrecos(false);
                }
            })();
        }
    }, [open, composicaoAtual?.id, insumosPublicados.length]);

    const fatorComprometimento = useMemo(() => {
        if (itemContext?.tipo !== 'dano') return '1';
        if (estadoDano === 'destruida') return '1';
        const num = Math.min(Math.max(Number(percentualDano) || 40, 1), 99);
        return (num / 100).toFixed(2);
    }, [itemContext?.tipo, estadoDano, percentualDano]);

    const memoria = useMemo(() => {
        if (!composicaoAtual || !itemContext) return null;
        try {
            return calcularValoracao({
                composicao: composicaoAtual,
                itens: composicaoAtual.itens || [],
                quantitativos,
                precosPorItem,
                natureza: itemContext.natureza || 'DANO',
                permitirPendencias: true,
                modoComposicao: composicaoAtual.modo_composicao || 'padronizada',
                recursosMedidos: composicaoAtual.modo_composicao === 'recursos_medidos' ? recursosMedidos : null,
                fatorComprometimento,
            });
        } catch (err) {
            return { erro: err.message };
        }
    }, [composicaoAtual, itemContext, quantitativos, precosPorItem, recursosMedidos, fatorComprometimento]);

    if (!open || !itemContext) return null;

    const item = itemContext.item || {};
    const itemTitulo = item.item || item.descricao || item.servico || item.titulo || item.categoria || 'Item do REDAP';

    const handleSalvar = async (validarDireto = false) => {
        if (!composicaoAtual) return;
        setSalvando(true);
        try {
            const payload = {
                tenantId: user?.tenant_id || itemContext.report?.tenant_id,
                chaveIdempotencia: gerarChaveIdempotencia(),
                natureza: itemContext.natureza || 'DANO',
                composicao: composicaoAtual,
                itens: composicaoAtual.itens || [],
                quantitativos,
                precosPorItem,
                modoComposicao: composicaoAtual.modo_composicao || 'padronizada',
                recursosMedidos: composicaoAtual.modo_composicao === 'recursos_medidos' ? recursosMedidos : null,
                permitirPendencias: !validarDireto,
                fatorComprometimento,
                origemSistema: 'REDAP',
                origemTipo: 'evento',
                origemId: String(itemContext.evento?.id || itemContext.report?.evento_id || ''),
                relatorioId: itemContext.report?.id || null,
                itemOrigemId: String(item.id || ''),
                itemOrigemTipo: itemContext.tipo,
                eventoNome: itemContext.evento?.nome_evento || null,
                descricao: `${itemTitulo} (${estadoDano === 'destruida' ? 'Destruída' : 'Danificada'})`,
                usuarioId: user?.id,
                usuarioNome: user?.full_name || user?.email || 'Técnico REDAP',
            };

            const res = await criarValoracaoComCalculo(payload);
            let valFinal = res.valoracao;
            if (validarDireto && podeValidar) {
                valFinal = await validarValoracao({
                    valoracaoId: res.valoracao.id,
                    validadoPor: user?.id,
                    validadoPorNome: user?.full_name || user?.email || 'Validador REDAP',
                });
            }

            const valorNum = Number(valFinal.valor_total || res.memoria?.total || 0);
            onValorAplicado?.({
                valor: valorNum,
                estadoDano,
                valoracao: valFinal,
            });
            toast.success(
                validarDireto ? 'Valoração validada e aplicada!' : 'Valoração salva e aplicada!',
                `${itemTitulo}: ${formatBRL(valorNum)}`
            );
            onClose?.();
        } catch (err) {
            toast.error('Erro ao valorar', err.message);
        } finally {
            setSalvando(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 bg-[#122e65] text-white flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <Calculator size={18} className="shrink-0" />
                        <div className="min-w-0">
                            <h3 className="text-sm font-black truncate">Valoração Automática — {itemTitulo}</h3>
                            <p className="text-[11px] text-blue-200 truncate">
                                Natureza {itemContext.natureza || 'DANO'} · Preços referenciais oficiais aplicados automaticamente
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/10">
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <div className="p-6 overflow-y-auto space-y-4 text-xs">
                    {loading ? (
                        <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
                            <Loader2 size={24} className="animate-spin text-[#122e65]" />
                            <span>Carregando composição e referências oficiais...</span>
                        </div>
                    ) : (
                        <>
                            {/* Estado do dano: Danificada ou Destruída */}
                            {itemContext.tipo === 'dano' && (
                                <div className="space-y-1.5">
                                    <label className="text-[11px] font-black uppercase text-slate-500">
                                        Situação do bem atingido
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        <button
                                            type="button"
                                            onClick={() => setEstadoDano('danificada')}
                                            className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition ${
                                                estadoDano === 'danificada'
                                                    ? 'bg-amber-50 border-amber-500 text-amber-900'
                                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                            }`}
                                        >
                                            Danificada (recuperação parcial · {percentualDano}%)
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setEstadoDano('destruida')}
                                            className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition ${
                                                estadoDano === 'destruida'
                                                    ? 'bg-rose-50 border-rose-500 text-rose-900'
                                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                            }`}
                                        >
                                            Destruída (perda total · 100%)
                                        </button>
                                    </div>
                                    {estadoDano === 'danificada' && (
                                        <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50/70 border border-amber-200 rounded-xl px-3 py-2">
                                            <span className="text-[11px] font-semibold text-amber-900">
                                                Percentual de comprometimento / recuperação parcial:
                                            </span>
                                            <div className="flex items-center gap-1.5">
                                                {['25', '40', '60', '75'].map((pct) => (
                                                    <button
                                                        key={pct}
                                                        type="button"
                                                        onClick={() => setPercentualDano(pct)}
                                                        className={`px-2 py-0.5 rounded-lg text-[11px] font-bold ${
                                                            percentualDano === pct
                                                                ? 'bg-amber-600 text-white'
                                                                : 'bg-white border border-amber-300 text-amber-900'
                                                        }`}
                                                    >
                                                        {pct}%
                                                    </button>
                                                ))}
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max="99"
                                                    value={percentualDano}
                                                    onChange={(e) => setPercentualDano(e.target.value)}
                                                    className="w-14 h-7 px-1.5 rounded-lg border border-amber-300 bg-white text-xs font-bold text-center"
                                                />
                                                <span className="text-[11px] font-bold text-amber-900">%</span>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Composição detectada */}
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <label className="text-[11px] font-black uppercase text-slate-500">
                                        Composição de engenharia aplicada
                                    </label>
                                    {buscandoPrecos && (
                                        <span className="text-[11px] text-blue-700 font-semibold flex items-center gap-1">
                                            <Loader2 size={12} className="animate-spin" /> Buscando preços no Neon...
                                        </span>
                                    )}
                                </div>
                                <select
                                    value={composicaoId}
                                    onChange={(e) => setComposicaoId(e.target.value)}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 font-semibold text-slate-800 bg-slate-50"
                                >
                                    {composicoes.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.codigo} — {c.descricao} ({c.unidade_medicao})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Entradas físicas (metragem, largura, volume, horas) */}
                            {composicaoAtual?.modo_composicao !== 'recursos_medidos' ? (
                                <div className="space-y-2">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {variaveis.map((v) => {
                                            const lbl = v.label || v.nome;
                                            const suffix = v.unidade && !lbl.includes(`(${v.unidade})`) ? ` (${v.unidade})` : '';
                                            return (
                                                <div key={v.nome}>
                                                    <label className="text-[11px] font-bold text-slate-600">
                                                        {lbl}{suffix}
                                                    </label>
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
                                                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm font-bold mt-1 font-mono"
                                                    />
                                                </div>
                                            );
                                        })}
                                    </div>
                                    {(composicaoAtual?.unidade_medicao === 'm²' || variaveis.some((v) => v.nome === 'comprimento')) &&
                                        quantitativos.comprimento &&
                                        quantitativos.largura && (
                                            <p className="text-[11px] font-bold text-[#122e65] bg-blue-50 px-3 py-1.5 rounded-xl">
                                                Área calculada: {formatDecimalBR(quantitativos.comprimento)} m × {formatDecimalBR(quantitativos.largura)} m ={' '}
                                                {formatDecimalBR(Number(quantitativos.comprimento) * Number(quantitativos.largura))} m²
                                            </p>
                                        )}
                                </div>
                            ) : (
                                <div className="space-y-2">
                                    <p className="text-[11px] font-bold text-slate-600">Recursos mobilizados (quantidade × horas × R$/h)</p>
                                    {recursosMedidos.map((r) => (
                                        <div key={r.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-12 gap-2 items-center">
                                            <span className="col-span-5 font-semibold text-slate-800 truncate">{r.descricao}</span>
                                            <input
                                                type="number"
                                                placeholder="Qtd"
                                                value={r.quantidade_unitaria}
                                                onChange={(e) => setRecursosMedidos((prev) => prev.map((x) => (x.id === r.id ? { ...x, quantidade_unitaria: e.target.value } : x)))}
                                                className="col-span-2 h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs"
                                            />
                                            <input
                                                type="number"
                                                placeholder="Horas"
                                                value={r.horas}
                                                onChange={(e) => setRecursosMedidos((prev) => prev.map((x) => (x.id === r.id ? { ...x, horas: e.target.value } : x)))}
                                                className="col-span-2 h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs"
                                            />
                                            <input
                                                type="number"
                                                step="0.01"
                                                placeholder="R$/h"
                                                value={r.preco_unitario}
                                                onChange={(e) => setRecursosMedidos((prev) => prev.map((x) => (x.id === r.id ? { ...x, preco_unitario: e.target.value } : x)))}
                                                className="col-span-3 h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                                            />
                                        </div>
                                    ))}
                                </div>
                            )}

                            {/* Resultado ao vivo + memória recolhível */}
                            {memoria?.erro ? (
                                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-center gap-2">
                                    <AlertTriangle size={15} className="shrink-0" />
                                    <span>Informe os quantitativos acima para calcular o valor automaticamente.</span>
                                </div>
                            ) : memoria ? (
                                <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200 space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-[11px] font-black uppercase text-slate-500">Valor calculado</p>
                                            <p className="text-2xl font-black text-[#122e65]">
                                                {formatBRL(Number(memoria.total || 0))}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setMostrarMemoria(!mostrarMemoria)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-700"
                                        >
                                            {mostrarMemoria ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                                            {mostrarMemoria ? 'Ocultar memória' : `Ver memória (${memoria.linhas.length} itens)`}
                                        </button>
                                    </div>

                                    {mostrarMemoria && (
                                        <div className="overflow-x-auto bg-white rounded-xl border border-slate-200 mt-2">
                                            <table className="w-full text-left text-[11px]">
                                                <thead className="bg-slate-50 text-slate-500 uppercase font-black">
                                                    <tr>
                                                        <th className="px-2.5 py-1.5">Insumo</th>
                                                        <th className="px-2.5 py-1.5">Fórmula</th>
                                                        <th className="px-2.5 py-1.5">Fonte</th>
                                                        <th className="px-2.5 py-1.5 text-right">Subtotal</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100">
                                                    {memoria.linhas.map((l, idx) => (
                                                        <tr key={idx}>
                                                            <td className="px-2.5 py-1.5 font-semibold text-slate-800">{l.item}</td>
                                                            <td className="px-2.5 py-1.5 text-slate-600">{l.formula}</td>
                                                            <td className="px-2.5 py-1.5 text-slate-500">{l.fonte}</td>
                                                            <td className="px-2.5 py-1.5 font-mono font-bold text-right">R$ {l.subtotal}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            ) : null}
                        </>
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => onAbrirAvancado?.(itemContext)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-[#122e65]"
                    >
                        <ExternalLink size={12} /> Abrir tela avançada
                    </button>
                    <div className="flex items-center gap-2 ml-auto">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            disabled={salvando || loading || !memoria || Boolean(memoria.erro)}
                            onClick={() => handleSalvar(false)}
                            className="px-4 py-2 rounded-xl bg-[#122e65] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                            <Save size={14} /> Salvar e Aplicar
                        </button>
                        {podeValidar && (
                            <button
                                type="button"
                                disabled={salvando || loading || !memoria || Boolean(memoria.erro) || !memoria.apto_para_validacao}
                                onClick={() => handleSalvar(true)}
                                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                            >
                                <CheckCircle2 size={14} /> Validar e Aplicar
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
