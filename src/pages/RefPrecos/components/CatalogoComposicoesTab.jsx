import React, { useState, useEffect } from 'react';
import { Search, Copy, ArrowRight, Plus } from 'lucide-react';
import { listarComposicoes, isComposicaoCalculavel } from '../../../services/refprecos/catalogoService';
import { copiarEAdaptarComposicao } from '../../../services/refprecos/governancaService';
import { toast } from '../../../components/ToastNotification';

const GRUPOS = [
    { id: '', label: 'Todos' },
    { id: 'LIM', label: 'LIM Limpeza' },
    { id: 'DES', label: 'DES Desobstrução' },
    { id: 'MAQ', label: 'MAQ Máquinas' },
    { id: 'TRA', label: 'TRA Transporte' },
    { id: 'DRE', label: 'DRE Drenagem' },
    { id: 'VIA', label: 'VIA Vias' },
    { id: 'HUM', label: 'HUM' },
    { id: 'ALO', label: 'ALO' },
    { id: 'EST', label: 'EST' },
    { id: 'SER', label: 'SER' },
];

export default function CatalogoComposicoesTab({ tenantId, userProfile, onUsarEmValoracao }) {
    const [composicoes, setComposicoes] = useState([]);
    const [grupo, setGrupo] = useState('');
    const [busca, setBusca] = useState('');
    const [escopo, setEscopo] = useState('');
    const [selecionada, setSelecionada] = useState(null);
    const [loading, setLoading] = useState(true);
    const [copiando, setCopiando] = useState(false);

    const carregar = async () => {
        setLoading(true);
        try {
            const lista = await listarComposicoes({ grupo, escopo, busca, situacao: '' });
            setComposicoes(lista);
            if (lista.length > 0 && !selecionada) setSelecionada(lista[0]);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        carregar();
    }, [grupo, escopo]);

    const filtradas = composicoes.filter((c) => {
        if (!busca) return true;
        const q = busca.toLowerCase();
        return c.codigo?.toLowerCase().includes(q) || c.descricao?.toLowerCase().includes(q);
    });

    const handleCopiarAdaptar = async (comp) => {
        setCopiando(true);
        try {
            const nova = await copiarEAdaptarComposicao({
                composicaoCentralId: comp.id,
                tenantId,
                justificativa: `Adaptação municipal a partir de ${comp.codigo} v${comp.versao}`,
                situacao: 'rascunho',
                usuarioId: userProfile?.id,
                usuarioNome: userProfile?.full_name || userProfile?.email,
            });
            toast.success('Composição copiada', `Criada ${nova.codigo} como rascunho municipal.`);
            await carregar();
            setSelecionada(nova);
        } catch (err) {
            toast.error('Erro ao copiar', err.message);
        } finally {
            setCopiando(false);
        }
    };

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-black text-slate-900">Catálogo de composições</h2>
            </div>

            {/* Pills de Grupos */}
            <div className="flex flex-wrap gap-1.5">
                {GRUPOS.map((g) => (
                    <button
                        key={g.id || 'all'}
                        type="button"
                        onClick={() => setGrupo(g.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold transition ${
                            grupo === g.id
                                ? 'bg-[#122e65] text-white'
                                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                    >
                        {g.label}
                    </button>
                ))}
            </div>

            {/* Filtros */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="relative">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        value={busca}
                        onChange={(e) => setBusca(e.target.value)}
                        placeholder="Buscar por código ou descrição..."
                        className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800"
                    />
                </div>
                <select
                    value={escopo}
                    onChange={(e) => setEscopo(e.target.value)}
                    className="h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                >
                    <option value="">Central e municipal</option>
                    <option value="central">Somente Central</option>
                    <option value="municipal">Somente Municipal</option>
                </select>
            </div>

            {/* Tabela + Detalhe */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                    {loading ? (
                        <p className="p-6 text-xs text-slate-400">Carregando catálogo...</p>
                    ) : filtradas.length === 0 ? (
                        <p className="p-6 text-xs text-slate-500">Nenhuma composição encontrada.</p>
                    ) : (
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-black">
                                <tr>
                                    <th className="px-4 py-2.5">Código</th>
                                    <th className="px-4 py-2.5">Descrição</th>
                                    <th className="px-4 py-2.5">Unidade</th>
                                    <th className="px-4 py-2.5">Origem</th>
                                    <th className="px-4 py-2.5">Versão</th>
                                    <th className="px-4 py-2.5">Situação</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {filtradas.map((c) => (
                                    <tr
                                        key={c.id}
                                        onClick={() => setSelecionada(c)}
                                        className={`cursor-pointer transition ${
                                            selecionada?.id === c.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                                        }`}
                                    >
                                        <td className="px-4 py-2.5 font-black text-slate-800">{c.codigo}</td>
                                        <td className="px-4 py-2.5 text-slate-700">{c.descricao}</td>
                                        <td className="px-4 py-2.5 text-slate-500">{c.unidade_medicao}</td>
                                        <td className="px-4 py-2.5">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 capitalize">
                                                {c.escopo}
                                            </span>
                                        </td>
                                        <td className="px-4 py-2.5 text-slate-600">{c.versao}</td>
                                        <td className="px-4 py-2.5">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                                                {c.situacao}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>

                {/* Painel lateral de detalhe */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4 h-fit">
                    {selecionada ? (
                        <>
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    <span className="text-lg font-black text-slate-900">{selecionada.codigo}</span>
                                    <p className="text-xs font-bold text-slate-700 mt-0.5">
                                        {selecionada.descricao} ({selecionada.unidade_medicao})
                                    </p>
                                </div>
                                <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 capitalize shrink-0">
                                    {selecionada.escopo} · v{selecionada.versao}
                                </span>
                            </div>

                            <div>
                                <p className="text-[11px] font-black text-slate-500 uppercase mb-1.5">Insumos</p>
                                {selecionada.itens && selecionada.itens.length > 0 ? (
                                    <ul className="text-xs text-slate-600 space-y-1 list-disc list-inside">
                                        {selecionada.itens.map((it) => (
                                            <li key={it.id}>{it.descricao_item} ({it.unidade})</li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p className="text-xs text-slate-400">Estrutura de catálogo (insumos configuráveis).</p>
                                )}
                            </div>

                            {selecionada.escopo === 'central' && (
                                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                                    Composição do catálogo central: não pode ser editada pelo município, apenas copiada e adaptada.
                                </div>
                            )}

                            {!isComposicaoCalculavel(selecionada).elegivel && (
                                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 space-y-1">
                                    <p className="font-bold">Pendência de elegibilidade</p>
                                    <p>{isComposicaoCalculavel(selecionada).motivo}</p>
                                </div>
                            )}

                            <div className="flex flex-wrap gap-2 pt-2">
                                {selecionada.escopo === 'central' && (
                                    <button
                                        type="button"
                                        disabled={copiando}
                                        onClick={() => handleCopiarAdaptar(selecionada)}
                                        className="flex-1 h-10 px-3 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 flex items-center justify-center gap-1.5"
                                    >
                                        <Copy size={14} /> Copiar e adaptar
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => onUsarEmValoracao?.(selecionada)}
                                    className="flex-1 h-10 px-3 rounded-xl bg-[#122e65] text-white text-xs font-bold hover:bg-[#193d82] flex items-center justify-center gap-1.5"
                                >
                                    {isComposicaoCalculavel(selecionada).elegivel ? 'Usar em valoração' : 'Abrir como preliminar'} <ArrowRight size={14} />
                                </button>
                            </div>
                        </>
                    ) : (
                        <p className="text-xs text-slate-400">Selecione uma composição ao lado para ver os detalhes.</p>
                    )}
                </div>
            </div>
        </div>
    );
}
