import React, { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { Search, Database, Upload, CheckCircle2, AlertTriangle, XCircle, Plus, Loader2 } from 'lucide-react';
import {
    listarReferenciais,
    criarImportacaoStaging,
    publicarImportacao,
} from '../../../services/refprecos/referenciaisService';
import { mapearPlanilhaGenerica } from '../../../services/refprecos/importacaoValidator';
import { toast } from '../../../components/ToastNotification';

const NEON_BANCOS = [
    { id: 'SINAPI', label: 'SINAPI (Caixa / IBGE)' },
    { id: 'DER_ES_ROD', label: 'DER-ES Rodovias' },
    { id: 'DER_ES_EDIF', label: 'DER-ES Edificações' },
    { id: 'SICRO', label: 'SICRO (DNIT)' },
    { id: 'ORSE', label: 'ORSE' },
];

export default function BancoPrecosTab({ tenantId, userProfile, perfilEfetivo }) {
    const [referenciais, setReferenciais] = useState([]);
    const [loading, setLoading] = useState(true);

    // Consulta Neon sob demanda
    const [bancoNeon, setBancoNeon] = useState('SINAPI');
    const [buscaNeon, setBuscaNeon] = useState('');
    const [resultadosNeon, setResultadosNeon] = useState([]);
    const [buscandoNeon, setBuscandoNeon] = useState(false);

    // Staging / Importação
    const [staging, setStaging] = useState(null);
    const [publicando, setPublicando] = useState(false);

    const carregar = async () => {
        setLoading(true);
        try {
            const refs = await listarReferenciais();
            setReferenciais(refs);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        carregar();
    }, []);

    const handleConsultarNeon = async (e) => {
        e?.preventDefault();
        setBuscandoNeon(true);
        try {
            const params = new URLSearchParams({
                banco: bancoNeon,
                busca: buscaNeon,
                limit: '30',
            });
            const resp = await fetch(`/api/refprecos/v1/neon-consulta?${params.toString()}`);
            const json = await resp.json();
            if (!resp.ok) throw new Error(json.error || 'Erro ao consultar Neon');
            setResultadosNeon(json.itens || []);
        } catch (err) {
            toast.error('Consulta Neon', err.message);
        } finally {
            setBuscandoNeon(false);
        }
    };

    const handleImportarItemNeon = async (item) => {
        try {
            const competencia = item.current_base_date ? String(item.current_base_date).slice(0, 7) : '2026-12';
            const res = await criarImportacaoStaging({
                tenantId,
                escopo: perfilEfetivo === 'admin_plataforma' ? 'central' : 'municipal',
                fonteTipo: `neon_${bancoNeon.toLowerCase().replace('der_es_rod', 'der_rodovias').replace('der_es_edif', 'der_edificacoes')}`,
                nomeReferencial: `${bancoNeon} (${item.bank_name || bancoNeon})`,
                orgaoResponsavel: bancoNeon,
                uf: 'ES',
                competencia,
                regime: item.current_is_desonerado ? 'desonerado' : 'nao_desonerado',
                justificativa: 'Importação pontual de insumo necessário para composição (consulta Neon)',
                documentoOrigem: `Banco Neon ${bancoNeon} · Código ${item.code}`,
                itens: [
                    {
                        linha_numero: 1,
                        codigo: item.code,
                        descricao: item.description,
                        unidade: item.unit || 'un',
                        tipo_insumo: 'material',
                        valor: item.current_price || '0',
                        competencia,
                        fonte: bancoNeon,
                        documento_origem: `Neon ${bancoNeon} · ${item.code}`,
                        justificativa: 'Importação sob demanda para composição',
                    },
                ],
                usuarioId: userProfile?.id,
                usuarioNome: userProfile?.full_name || userProfile?.email,
            });
            setStaging(res);
            toast.success('Conferência pronta', 'Item enviado para conferência antes da publicação.');
        } catch (err) {
            toast.error('Erro ao importar item', err.message);
        }
    };

    const handleUploadPlanilha = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: 'array' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const rawRows = XLSX.utils.sheet_to_json(ws);
            const mapped = mapearPlanilhaGenerica(rawRows);
            const competencia = new Date().toISOString().slice(0, 7);

            const res = await criarImportacaoStaging({
                tenantId,
                escopo: perfilEfetivo === 'admin_plataforma' ? 'central' : 'municipal',
                fonteTipo: 'planilha',
                nomeReferencial: file.name.replace(/\.(xlsx|csv)$/i, ''),
                orgaoResponsavel: 'Município',
                uf: 'ES',
                competencia,
                arquivoNome: file.name,
                justificativa: 'Importação via planilha estruturada',
                documentoOrigem: file.name,
                itens: mapped.map((m) => ({
                    ...m,
                    documento_origem: m.documento_origem || file.name,
                    justificativa: m.justificativa || 'Importação de planilha',
                })),
                usuarioId: userProfile?.id,
                usuarioNome: userProfile?.full_name || userProfile?.email,
            });
            setStaging(res);
            toast.success('Planilha processada', 'Confira os itens abaixo antes de publicar.');
        } catch (err) {
            toast.error('Erro ao ler planilha', err.message);
        }
    };

    const handlePublicar = async () => {
        if (!staging?.importacao?.id) return;
        setPublicando(true);
        try {
            const res = await publicarImportacao({
                importacaoId: staging.importacao.id,
                usuarioId: userProfile?.id,
                usuarioNome: userProfile?.full_name || userProfile?.email,
            });
            toast.success('Publicado', `${res.publicados} preço(s) publicado(s) com histórico preservado.`);
            setStaging(null);
            await carregar();
        } catch (err) {
            toast.error('Publicação bloqueada', err.message);
        } finally {
            setPublicando(false);
        }
    };

    return (
        <div className="space-y-6">
            {/* Cabeçalho + Importação */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-black text-slate-900">Banco de Preços Referenciais</h2>
                    <p className="text-xs text-slate-500">
                        Consulte os bancos oficiais no Neon sob demanda ou importe planilhas com conferência obrigatória.
                    </p>
                </div>
                <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#122e65] text-white text-xs font-bold cursor-pointer hover:bg-[#193d82] transition">
                    <Upload size={15} />
                    Importar Planilha (XLSX/CSV)
                    <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleUploadPlanilha} />
                </label>
            </div>

            {/* Conferência da Importação (Staging) */}
            {staging && (
                <div className="bg-white border border-blue-200 rounded-2xl p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-sm font-black text-slate-900">
                                Conferência da Importação — {staging.importacao.nome_referencial}
                            </h3>
                            <p className="text-xs text-slate-500">Nada é publicado antes da conferência.</p>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700">
                                {staging.resumo.itens_ok} OK
                            </span>
                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700">
                                {staging.resumo.itens_revisar} a revisar
                            </span>
                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700">
                                {staging.resumo.itens_erro} erro(s)
                            </span>
                        </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto border border-slate-100 rounded-xl divide-y divide-slate-100">
                        {staging.itens.slice(0, 50).map((it, idx) => (
                            <div key={idx} className="px-3 py-2 flex items-center justify-between text-xs gap-3">
                                <div className="min-w-0">
                                    <span className="font-bold text-slate-800">{it.codigo || 'SEM CÓD'}</span>
                                    <span className="text-slate-500 ml-2">{it.descricao}</span>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                    <span className="font-mono font-bold text-slate-700">
                                        {it.valor ? `R$ ${it.valor}` : '---'} / {it.unidade || '-'}
                                    </span>
                                    {it.status_conferencia === 'ok' && <CheckCircle2 size={15} className="text-emerald-600" />}
                                    {it.status_conferencia === 'revisar' && <AlertTriangle size={15} className="text-amber-500" />}
                                    {it.status_conferencia === 'erro' && <XCircle size={15} className="text-red-500" />}
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setStaging(null)}
                            className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                        >
                            Descartar
                        </button>
                        <button
                            type="button"
                            disabled={!staging.resumo.apto_para_publicar || publicando}
                            onClick={handlePublicar}
                            className="px-4 py-2 rounded-xl bg-[#122e65] text-white text-xs font-bold disabled:opacity-50"
                        >
                            {publicando ? 'Publicando...' : 'Publicar preços'}
                        </button>
                    </div>
                </div>
            )}

            {/* Consulta sob demanda nos 5 bancos Neon */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="flex items-center gap-2">
                    <Database size={18} className="text-[#122e65]" />
                    <h3 className="text-sm font-black text-slate-900">Consulta Sob Demanda — Bancos Oficiais (Neon)</h3>
                </div>
                <form onSubmit={handleConsultarNeon} className="flex flex-wrap gap-2">
                    <select
                        value={bancoNeon}
                        onChange={(e) => setBancoNeon(e.target.value)}
                        className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
                    >
                        {NEON_BANCOS.map((b) => (
                            <option key={b.id} value={b.id}>{b.label}</option>
                        ))}
                    </select>
                    <div className="relative flex-1 min-w-[220px]">
                        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={buscaNeon}
                            onChange={(e) => setBuscaNeon(e.target.value)}
                            placeholder="Buscar por código ou descrição (ex: escavadeira, cimento, bueiro)..."
                            className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={buscandoNeon}
                        className="h-10 px-4 rounded-xl bg-[#122e65] text-white text-xs font-bold flex items-center gap-2"
                    >
                        {buscandoNeon ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                        Consultar Neon
                    </button>
                </form>

                {resultadosNeon.length > 0 && (
                    <div className="overflow-x-auto border border-slate-100 rounded-xl">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-black">
                                <tr>
                                    <th className="px-3 py-2">Código</th>
                                    <th className="px-3 py-2">Descrição</th>
                                    <th className="px-3 py-2">Unid.</th>
                                    <th className="px-3 py-2">Preço</th>
                                    <th className="px-3 py-2 text-right">Ação</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {resultadosNeon.map((item) => (
                                    <tr key={item.id || item.code} className="hover:bg-slate-50">
                                        <td className="px-3 py-2 font-bold text-slate-800">{item.code}</td>
                                        <td className="px-3 py-2 text-slate-600">{item.description}</td>
                                        <td className="px-3 py-2 text-slate-500">{item.unit}</td>
                                        <td className="px-3 py-2 font-mono font-bold text-slate-900">
                                            R$ {Number(item.current_price || 0).toFixed(2)}
                                        </td>
                                        <td className="px-3 py-2 text-right">
                                            <button
                                                type="button"
                                                onClick={() => handleImportarItemNeon(item)}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-[#122e65] font-bold hover:bg-blue-100"
                                            >
                                                <Plus size={12} /> Importar
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Referenciais Cadastrados no Banco Principal */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
                <h3 className="text-sm font-black text-slate-900">Referenciais Registrados (Ativos e Histórico)</h3>
                {loading ? (
                    <p className="text-xs text-slate-400">Carregando referenciais...</p>
                ) : referenciais.length === 0 ? (
                    <p className="text-xs text-slate-500">
                        Nenhum referencial publicado ainda. Utilize a consulta Neon ou importe uma planilha acima.
                    </p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-black">
                                <tr>
                                    <th className="px-3 py-2">Nome</th>
                                    <th className="px-3 py-2">Órgão</th>
                                    <th className="px-3 py-2">UF</th>
                                    <th className="px-3 py-2">Competência</th>
                                    <th className="px-3 py-2">Regime</th>
                                    <th className="px-3 py-2">Escopo</th>
                                    <th className="px-3 py-2">Situação</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {referenciais.map((r) => (
                                    <tr key={r.id}>
                                        <td className="px-3 py-2 font-bold text-slate-800">{r.nome}</td>
                                        <td className="px-3 py-2 text-slate-600">{r.orgao_responsavel}</td>
                                        <td className="px-3 py-2 text-slate-600">{r.uf}</td>
                                        <td className="px-3 py-2 text-slate-600">{r.competencia}</td>
                                        <td className="px-3 py-2 text-slate-500">{r.regime}</td>
                                        <td className="px-3 py-2">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                                                {r.escopo}
                                            </span>
                                        </td>
                                        <td className="px-3 py-2">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.situacao === 'ativo' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                                {r.situacao}
                                            </span>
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
