import React, { useState, useEffect, useMemo } from 'react';
import { FileDown, CheckCircle2, Save, AlertTriangle, Info, WifiOff, RefreshCw } from 'lucide-react';
import { supabase } from '../../../services/supabase';
import { listarComposicoes } from '../../../services/refprecos/catalogoService';
import { calcularValoracao } from '../../../services/refprecos/motorCalculo';
import {
    criarValoracaoComCalculo,
    criarEstimativaPreliminar,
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
import { toast } from '../../../components/ToastNotification';

const NATUREZAS = [
    { id: 'DANO', label: 'DANO', desc: 'Dano material (estrutura ou bem danificado)' },
    { id: 'PREJ', label: 'PREJ', desc: 'Prejuízo econômico (na v1: estimativa preliminar)' },
    { id: 'RESP', label: 'RESP — Custo de resposta', desc: 'RESP valora recursos já mobilizados e não é somado a DESP.' },
    { id: 'DESP', label: 'DESP', desc: 'Despesa efetiva (desembolso realizado)' },
];

export default function ValoracaoTab({
    tenantId,
    municipioNome,
    userProfile,
    perfilEfetivo,
    composicaoInicial = null,
    origemExterna = {},
}) {
    const [natureza, setNatureza] = useState('RESP');
    const [composicoes, setComposicoes] = useState([]);
    const [composicaoId, setComposicaoId] = useState(composicaoInicial?.id || '');
    const [quantitativos, setQuantitativos] = useState({});
    const [documento, setDocumento] = useState('');
    const [descricao, setDescricao] = useState('');
    const [recursoId, setRecursoId] = useState('');

    // Estimativa preliminar (para PREJ na v1 ou quando sem composição)
    const [modoPreliminar, setModoPreliminar] = useState(false);
    const [preliminar, setPreliminar] = useState({ metodologia: '', quantitativos_texto: '', justificativa: '', valor_estimado: '' });

    const [valoracoesSalvas, setValoracoesSalvas] = useState([]);
    const [offlineDrafts, setOfflineDrafts] = useState(listarRascunhosOffline());
    const [salvando, setSalvando] = useState(false);

    const carregarDados = async () => {
        try {
            const [comps, valsRes] = await Promise.all([
                listarComposicoes({ situacao: 'ativa' }),
                supabase
                    .from('refprecos_valoracoes')
                    .select('*, memoria:refprecos_valoracao_memorias(memoria_json)')
                    .order('created_at', { ascending: false })
                    .limit(50),
            ]);
            setComposicoes((comps || []).filter((c) => c.calculavel !== false));
            if (!composicaoId && comps?.length > 0 && !composicaoInicial) {
                const firstCalc = comps.find((c) => c.calculavel !== false);
                if (firstCalc) setComposicaoId(firstCalc.id);
            }
            setValoracoesSalvas(valsRes.data || []);
        } catch (err) {
            console.error(err);
        }
    };

    useEffect(() => {
        carregarDados();
    }, []);

    useEffect(() => {
        if (composicaoInicial?.id) {
            setComposicaoId(composicaoInicial.id);
            setModoPreliminar(false);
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

    const variaveisDaComposicao = useMemo(() => {
        if (!composicaoAtual) return [];
        if (Array.isArray(composicaoAtual.variaveis_entrada) && composicaoAtual.variaveis_entrada.length > 0) {
            return composicaoAtual.variaveis_entrada;
        }
        return [{ nome: 'quantidade', label: `Quantidade (${composicaoAtual.unidade_medicao})`, unidade: composicaoAtual.unidade_medicao }];
    }, [composicaoAtual]);

    // Preços unitários informados/vinculados para simulação ao vivo
    const [precosManuais, setPrecosManuais] = useState({});

    const calculoAoVivo = useMemo(() => {
        if (modoPreliminar || !composicaoAtual) return null;
        try {
            const itens = composicaoAtual.itens || [];
            if (itens.length === 0) return null;
            const precosPorItem = {};
            for (const it of itens) {
                const key = it.id;
                const val = precosManuais[key];
                if (val === undefined || val === '') return null;
                precosPorItem[key] = {
                    valor: val,
                    fonte: 'Referencial cadastrado',
                    competencia: new Date().toISOString().slice(0, 7),
                    unidade: it.unidade,
                };
            }
            return calcularValoracao({
                composicao: composicaoAtual,
                itens,
                quantitativos,
                precosPorItem,
                natureza,
                dataCalculo: new Date().toISOString().slice(0, 10),
            });
        } catch (err) {
            return { erro: err.message };
        }
    }, [modoPreliminar, composicaoAtual, quantitativos, precosManuais, natureza]);

    const totaisEvento = useMemo(() => totalizarPorNatureza(valoracoesSalvas), [valoracoesSalvas]);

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
                          precosPorItem: Object.fromEntries(
                              (composicaoAtual?.itens || []).map((it) => [
                                  it.id,
                                  {
                                      valor: precosManuais[it.id] || '0',
                                      fonte: 'Referencial cadastrado',
                                      competencia: new Date().toISOString().slice(0, 7),
                                      unidade: it.unidade,
                                  },
                              ])
                          ),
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
                    precosPorItem[it.id] = {
                        valor: precosManuais[it.id],
                        fonte: 'Referencial cadastrado',
                        competencia: new Date().toISOString().slice(0, 7),
                        unidade: it.unidade,
                    };
                }
                await criarValoracaoComCalculo({
                    ...basePayload,
                    composicao: composicaoAtual,
                    itens: composicaoAtual?.itens || [],
                    quantitativos,
                    precosPorItem,
                });
            }
            toast.success('Valoração salva', 'Registro salvo com snapshot e memória de cálculo.');
            await carregarDados();
        } catch (err) {
            toast.error('Erro ao salvar', err.message);
        } finally {
            setSalvando(false);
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
            toast.success('Valoração validada', 'Evento publicado no outbox e valor apto para relatórios oficiais.');
            await carregarDados();
        } catch (err) {
            toast.error('Erro ao validar', err.message);
        }
    };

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

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Coluna Esquerda: Entrada */}
                <div className="lg:col-span-5 space-y-4">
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
                                    placeholder="Quantitativos disponíveis"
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
                                <input
                                    type="number"
                                    step="0.01"
                                    placeholder="Valor estimado (R$) *"
                                    value={preliminar.valor_estimado}
                                    onChange={(e) => setPreliminar({ ...preliminar, valor_estimado: e.target.value })}
                                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs font-bold"
                                />
                            </div>
                        ) : (
                            <select
                                value={composicaoId}
                                onChange={(e) => setComposicaoId(e.target.value)}
                                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800"
                            >
                                <option value="">Selecione uma composição...</option>
                                {composicoes.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.codigo} — {c.descricao} ({c.unidade_medicao}) · v{c.versao}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    {/* 3. Quantitativos e Evidência */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                        <h3 className="text-xs font-black text-slate-900 uppercase">3. Quantitativos e Comprovação</h3>
                        {!modoPreliminar && variaveisDaComposicao.map((v) => (
                            <div key={v.nome}>
                                <label className="text-[11px] font-bold text-slate-600">{v.label || v.nome} ({v.unidade})</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={quantitativos[v.nome] ?? ''}
                                    onChange={(e) => setQuantitativos({ ...quantitativos, [v.nome]: e.target.value })}
                                    className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs mt-1"
                                />
                            </div>
                        ))}
                        {!modoPreliminar && composicaoAtual?.itens?.length > 0 && (
                            <div className="space-y-2 pt-2 border-t border-slate-100">
                                <p className="text-[11px] font-bold text-slate-500">Preços unitários dos insumos (R$)</p>
                                {composicaoAtual.itens.map((it) => (
                                    <div key={it.id} className="flex items-center gap-2">
                                        <span className="text-xs text-slate-700 flex-1 truncate">{it.descricao_item} ({it.unidade})</span>
                                        <input
                                            type="number"
                                            step="0.01"
                                            placeholder="R$"
                                            value={precosManuais[it.id] ?? ''}
                                            onChange={(e) => setPrecosManuais({ ...precosManuais, [it.id]: e.target.value })}
                                            className="w-28 h-8 px-2 rounded-lg border border-slate-200 text-xs font-mono"
                                        />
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
                        <input
                            placeholder="ID do recurso vinculado (opcional — evita soma RESP+DESP)"
                            value={recursoId}
                            onChange={(e) => setRecursoId(e.target.value)}
                            className="w-full h-9 px-3 rounded-xl border border-slate-200 text-xs"
                        />
                    </div>
                </div>

                {/* Coluna Direita: Memória ao vivo e Totais */}
                <div className="lg:col-span-7 space-y-4">
                    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-black text-slate-900">Memória de cálculo</h3>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                                Calculado automaticamente
                            </span>
                        </div>

                        {calculoAoVivo?.erro && (
                            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                                {calculoAoVivo.erro}
                            </div>
                        )}

                        {calculoAoVivo && !calculoAoVivo.erro ? (
                            <>
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase font-black">
                                        <tr>
                                            <th className="px-3 py-2">Insumo</th>
                                            <th className="px-3 py-2">Qtd.</th>
                                            <th className="px-3 py-2">Preço unit.</th>
                                            <th className="px-3 py-2 text-right">Subtotal</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {calculoAoVivo.linhas.map((l, idx) => (
                                            <tr key={idx}>
                                                <td className="px-3 py-2 font-semibold text-slate-800">{l.item}</td>
                                                <td className="px-3 py-2 text-slate-600">{l.quantidade} {l.unidade}</td>
                                                <td className="px-3 py-2 font-mono">R$ {l.preco_unitario}</td>
                                                <td className="px-3 py-2 font-mono font-bold text-right">R$ {l.subtotal}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                <div className="flex justify-between items-center pt-3 border-t border-slate-200">
                                    <span className="text-xs font-black text-slate-700">Total — {natureza}</span>
                                    <span className="text-lg font-black text-[#122e65]">R$ {calculoAoVivo.total}</span>
                                </div>
                            </>
                        ) : (
                            <p className="text-xs text-slate-400">
                                Preencha os quantitativos e preços para visualizar a memória de cálculo ao vivo.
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
                                </div>
                            ))}
                        </div>
                        <p className="text-[11px] text-slate-400">Sem total geral: as naturezas não se somam (RESP e DESP nunca se misturam).</p>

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
                                    <th className="px-3 py-2">Maturidade</th>
                                    <th className="px-3 py-2">Valor</th>
                                    <th className="px-3 py-2 text-right">Ações</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {valoracoesSalvas.map((v) => (
                                    <tr key={v.id}>
                                        <td className="px-3 py-2 font-black text-[#122e65]">{v.natureza}</td>
                                        <td className="px-3 py-2 text-slate-700">{v.descricao || v.composicao_codigo}</td>
                                        <td className="px-3 py-2">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                v.maturidade === 'validado' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                                            }`}>
                                                {v.maturidade}
                                            </span>
                                        </td>
                                        <td className="px-3 py-2 font-mono font-bold">R$ {Number(v.valor_total || 0).toFixed(2)}</td>
                                        <td className="px-3 py-2 text-right space-x-2">
                                            <button
                                                type="button"
                                                onClick={() => gerarMemoriaCalculoPDF({ valoracao: v, memoria: v.memoria?.memoria_json, municipioNome })}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 font-bold hover:bg-slate-50"
                                            >
                                                <FileDown size={12} /> PDF
                                            </button>
                                            {v.status_ciclo !== 'validada' && v.status_ciclo !== 'revogada' && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleValidar(v)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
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
