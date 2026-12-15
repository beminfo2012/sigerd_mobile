import React, { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
    Search,
    Database,
    Upload,
    CheckCircle2,
    AlertTriangle,
    XCircle,
    Plus,
    Loader2,
    Download,
    FileText,
    ShieldAlert,
} from 'lucide-react';
import {
    listarReferenciais,
    listarInsumos,
    criarImportacaoStaging,
    publicarImportacao,
} from '../../../services/refprecos/referenciaisService';
import { mapearPlanilhaGenerica } from '../../../services/refprecos/importacaoValidator';
import { podeExecutarAcaoRefprecos } from '../../../services/refprecos/governancaService';
import { toast } from '../../../components/ToastNotification';

const NEON_BANCOS = [
    { id: 'SINAPI', label: 'SINAPI (Caixa / IBGE)' },
    { id: 'DER_ES_ROD', label: 'DER-ES Rodovias' },
    { id: 'DER_ES_EDIF', label: 'DER-ES Edificações' },
    { id: 'SICRO', label: 'SICRO (DNIT)' },
    { id: 'ORSE', label: 'ORSE' },
];

async function safeParseJsonResponse(resp) {
    const raw = await resp.text();
    try {
        return { ok: true, data: JSON.parse(raw), raw };
    } catch {
        return {
            ok: false,
            data: {
                error: 'Resposta inválida do servidor (não é JSON válido).',
                error_code: 'INTERNAL_ERROR',
                detalhe: raw?.slice(0, 200) || `HTTP ${resp.status}`,
            },
            raw,
        };
    }
}

export default function BancoPrecosTab({ tenantId, userProfile, perfilEfetivo }) {
    const [referenciais, setReferenciais] = useState([]);
    const [insumosPublicados, setInsumosPublicados] = useState([]);
    const [buscaInsumos, setBuscaInsumos] = useState('');
    const [loading, setLoading] = useState(true);

    // Fontes Neon configuradas/disponíveis
    const [fontesNeon, setFontesNeon] = useState(
        NEON_BANCOS.map((b) => ({ ...b, configured: null }))
    );

    // Consulta Neon sob demanda + filtros
    const [bancoNeon, setBancoNeon] = useState('SINAPI');
    const [buscaNeon, setBuscaNeon] = useState('');
    const [codigoNeon, setCodigoNeon] = useState('');
    const [ufNeon, setUfNeon] = useState('ES');
    const [competenciaNeon, setCompetenciaNeon] = useState('');
    const [regimeNeon, setRegimeNeon] = useState('');
    const [resultadosNeon, setResultadosNeon] = useState([]);
    const [neonStatus, setNeonStatus] = useState(null); // null | { tipo: 'empty'|'missing_config'|'unavailable'|'error', mensagem, correlationId }
    const [buscandoNeon, setBuscandoNeon] = useState(false);

    // Staging / Importação
    const [staging, setStaging] = useState(null);
    const [publicando, setPublicando] = useState(false);

    // Referência Municipal Documentada
    const [mostrarModalMunicipal, setMostrarModalMunicipal] = useState(false);
    const [refMunicipal, setRefMunicipal] = useState({
        codigo: '',
        descricao: '',
        unidade: 'h',
        tipo_insumo: 'mao_de_obra',
        valor: '',
        fonte: '',
        competencia: new Date().toISOString().slice(0, 7),
        documento_origem: '',
        justificativa: '',
    });

    const podePublicar = podeExecutarAcaoRefprecos(perfilEfetivo, 'publicar_referencial');

    const carregar = async () => {
        setLoading(true);
        try {
            const [refs, ins] = await Promise.all([
                listarReferenciais(),
                listarInsumos({ busca: buscaInsumos }),
            ]);
            setReferenciais(refs);
            setInsumosPublicados(ins);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    const carregarFontesNeon = async () => {
        try {
            const resp = await fetch('/api/refprecos/v1/neon-fontes');
            const parsed = await safeParseJsonResponse(resp);
            if (parsed.ok && resp.ok && Array.isArray(parsed.data?.fontes)) {
                setFontesNeon(parsed.data.fontes);
            }
        } catch {
            // Silencioso; mantém estado desconhecido
        }
    };

    useEffect(() => {
        carregar();
        carregarFontesNeon();
    }, []);

    const handleConsultarNeon = async (e) => {
        e?.preventDefault();
        setBuscandoNeon(true);
        setNeonStatus(null);
        setResultadosNeon([]);
        try {
            const params = new URLSearchParams({
                banco: bancoNeon,
                limit: '30',
            });
            if (buscaNeon.trim()) params.set('busca', buscaNeon.trim());
            if (codigoNeon.trim()) params.set('codigo', codigoNeon.trim());
            if (ufNeon.trim()) params.set('uf', ufNeon.trim());
            if (competenciaNeon.trim()) params.set('competencia', competenciaNeon.trim());
            if (regimeNeon) params.set('regime', regimeNeon);

            const resp = await fetch(`/api/refprecos/v1/neon-consulta?${params.toString()}`);
            const parsed = await safeParseJsonResponse(resp);
            const json = parsed.data || {};

            if (Array.isArray(json.fontes)) {
                setFontesNeon(json.fontes);
            }

            if (!parsed.ok || !resp.ok) {
                const code = json.error_code || (resp.status >= 500 ? 'INTERNAL_ERROR' : 'SOURCE_UNAVAILABLE');
                const tipo =
                    code === 'MISSING_CONFIG'
                        ? 'missing_config'
                        : code === 'SOURCE_UNAVAILABLE'
                        ? 'unavailable'
                        : 'error';
                setNeonStatus({
                    tipo,
                    mensagem: json.error || `Erro ao consultar ${bancoNeon}.`,
                    detalhe: json.detalhe || null,
                    correlationId: json.correlation_id || null,
                });
                return;
            }

            const itens = json.itens || [];
            setResultadosNeon(itens);
            if (itens.length === 0) {
                setNeonStatus({
                    tipo: 'empty',
                    mensagem: `Nenhum resultado encontrado em ${json.label || bancoNeon} para os filtros informados.`,
                });
            }
        } catch (err) {
            setNeonStatus({
                tipo: 'unavailable',
                mensagem: `Falha de comunicação ao consultar ${bancoNeon}: ${err.message}`,
            });
        } finally {
            setBuscandoNeon(false);
        }
    };

    const handleImportarItemNeon = async (item) => {
        try {
            const competencia = item.current_base_date ? String(item.current_base_date).slice(0, 7) : new Date().toISOString().slice(0, 7);
            const res = await criarImportacaoStaging({
                tenantId,
                escopo: perfilEfetivo === 'admin_plataforma' ? 'central' : 'municipal',
                fonteTipo: `neon_${bancoNeon.toLowerCase().replace('der_es_rod', 'der_rodovias').replace('der_es_edif', 'der_edificacoes')}`,
                nomeReferencial: `${bancoNeon} (${item.bank_name || bancoNeon})`,
                orgaoResponsavel: bancoNeon,
                uf: ufNeon || 'ES',
                competencia,
                regime: item.current_is_desonerado ? 'desonerado' : 'nao_desonerado',
                justificativa: 'Importação pontual de insumo necessário para composição (consulta Neon)',
                documentoOrigem: `Banco Neon ${bancoNeon} · ID ${item.id || item.code} · Código ${item.code}`,
                itens: [
                    {
                        linha_numero: 1,
                        codigo: item.code,
                        descricao: item.description,
                        unidade: item.unit || 'un',
                        tipo_insumo: item.type === 'equipment' ? 'equipamento' : item.type === 'labor' ? 'mao_de_obra' : 'material',
                        valor: item.current_price || '0',
                        competencia,
                        fonte: bancoNeon,
                        documento_origem: `Neon ${bancoNeon} · ID ${item.id || item.code} · ${item.code}`,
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

    const handleBaixarModeloPlanilha = () => {
        const exemplo = [
            {
                codigo: 'MUN-MO-001',
                descricao: 'Servidor operacional mobilizado (custo-hora)',
                unidade: 'h',
                tipo_insumo: 'mao_de_obra',
                valor: '25.00',
                competencia: new Date().toISOString().slice(0, 7),
                fonte: 'Folha Municipal',
                documento_origem: 'Portaria/Tabela Salarial vigente',
                justificativa: 'Custo horário médio para operações de resposta',
            },
            {
                codigo: 'MUN-EQ-001',
                descricao: 'Retroescavadeira com operador e combustível',
                unidade: 'h',
                tipo_insumo: 'equipamento',
                valor: '180.00',
                competencia: new Date().toISOString().slice(0, 7),
                fonte: 'Contrato Municipal 012/2026',
                documento_origem: 'Ata de Registro de Preços 012/2026',
                justificativa: 'Locação horária de máquina pesada',
            },
        ];
        const ws = XLSX.utils.json_to_sheet(exemplo);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Referenciais');
        XLSX.writeFile(wb, 'modelo_importacao_referenciais_sigerd.xlsx');
    };

    const handleUploadPlanilha = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const buf = await file.arrayBuffer();
            const wb = XLSX.read(buf, { type: 'array' });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const rawRows = XLSX.utils.sheet_to_json(ws);
            if (!rawRows || rawRows.length === 0) {
                toast.warning('Planilha vazia', 'Nenhuma linha encontrada na primeira aba do arquivo.');
                return;
            }
            const mapped = mapearPlanilhaGenerica(rawRows);
            const competencia = new Date().toISOString().slice(0, 7);

            const res = await criarImportacaoStaging({
                tenantId,
                escopo: perfilEfetivo === 'admin_plataforma' ? 'central' : 'municipal',
                fonteTipo: 'planilha',
                nomeReferencial: file.name.replace(/\.(xlsx|xls|csv)$/i, ''),
                orgaoResponsavel: 'Município',
                uf: ufNeon || 'ES',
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
            toast.success('Planilha processada', 'Confira os resultados por linha antes de publicar.');
        } catch (err) {
            toast.error('Erro ao ler planilha', err.message);
        } finally {
            e.target.value = '';
        }
    };

    const handlePublicar = async () => {
        if (!staging?.importacao?.id) return;
        if (!podePublicar) {
            toast.warning('Permissão insuficiente', 'Seu perfil não tem autorização para publicar referenciais.');
            return;
        }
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

    const handleSalvarReferenciaMunicipal = async (e) => {
        e.preventDefault();
        if (!refMunicipal.codigo || !refMunicipal.descricao || !refMunicipal.valor || !refMunicipal.fonte || !refMunicipal.competencia || !refMunicipal.documento_origem) {
            toast.warning('Campos obrigatórios', 'Informe código, descrição, valor, fonte, vigência/competência e documento de referência.');
            return;
        }
        try {
            const res = await criarImportacaoStaging({
                tenantId,
                escopo: 'municipal',
                fonteTipo: 'municipal_documentado',
                nomeReferencial: refMunicipal.fonte,
                orgaoResponsavel: 'Prefeitura Municipal',
                uf: ufNeon || 'ES',
                competencia: refMunicipal.competencia,
                regime: 'nao_aplicavel',
                justificativa: refMunicipal.justificativa || 'Referência municipal documentada',
                documentoOrigem: refMunicipal.documento_origem,
                itens: [
                    {
                        linha_numero: 1,
                        codigo: refMunicipal.codigo.trim(),
                        descricao: refMunicipal.descricao.trim(),
                        unidade: refMunicipal.unidade.trim() || 'un',
                        tipo_insumo: refMunicipal.tipo_insumo,
                        valor: refMunicipal.valor,
                        competencia: refMunicipal.competencia,
                        fonte: refMunicipal.fonte.trim(),
                        documento_origem: refMunicipal.documento_origem.trim(),
                        justificativa: refMunicipal.justificativa.trim() || 'Referência municipal documentada',
                    },
                ],
                usuarioId: userProfile?.id,
                usuarioNome: userProfile?.full_name || userProfile?.email,
            });
            setStaging(res);
            setMostrarModalMunicipal(false);
            toast.success('Conferência pronta', 'Referência municipal enviada para conferência e publicação.');
        } catch (err) {
            toast.error('Erro ao registrar referência', err.message);
        }
    };

    return (
        <div className="space-y-6">
            {/* Cabeçalho + Importação + Referência Municipal */}
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-black text-slate-900">Banco de Preços Referenciais</h2>
                    <p className="text-xs text-slate-500">
                        Consulte os bancos oficiais no Neon sob demanda, importe planilhas XLSX/CSV ou registre referências municipais documentadas.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setMostrarModalMunicipal(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
                    >
                        <FileText size={14} />
                        Referência Municipal
                    </button>
                    <button
                        type="button"
                        onClick={handleBaixarModeloPlanilha}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
                    >
                        <Download size={14} />
                        Modelo XLSX
                    </button>
                    <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#122e65] text-white text-xs font-bold cursor-pointer hover:bg-[#193d82] transition">
                        <Upload size={15} />
                        Importar Planilha (XLSX/CSV)
                        <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleUploadPlanilha} />
                    </label>
                </div>
            </div>

            {/* Modal Referência Municipal Documentada */}
            {mostrarModalMunicipal && (
                <div className="bg-white border border-blue-200 rounded-2xl p-5 shadow-sm space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-sm font-black text-slate-900">Registrar Referência Municipal Documentada</h3>
                            <p className="text-xs text-slate-500">
                                Para itens sem valor oficial aplicável (custo-hora de servidores, frota própria ou serviço contratado).
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setMostrarModalMunicipal(false)}
                            className="text-xs font-bold text-slate-500 hover:text-slate-700"
                        >
                            Fechar
                        </button>
                    </div>
                    <form onSubmit={handleSalvarReferenciaMunicipal} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <input
                            placeholder="Código (ex: MUN-SRV-001) *"
                            value={refMunicipal.codigo}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, codigo: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200"
                            required
                        />
                        <input
                            placeholder="Descrição do insumo/serviço *"
                            value={refMunicipal.descricao}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, descricao: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200 sm:col-span-2"
                            required
                        />
                        <select
                            value={refMunicipal.tipo_insumo}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, tipo_insumo: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200"
                        >
                            <option value="mao_de_obra">Mão de obra (Servidor / Equipe)</option>
                            <option value="equipamento">Equipamento / Máquina</option>
                            <option value="veiculo">Frota própria / Veículo</option>
                            <option value="servico">Serviço contratado</option>
                            <option value="material">Material</option>
                            <option value="transporte">Transporte</option>
                            <option value="destinacao">Destinação</option>
                        </select>
                        <input
                            placeholder="Unidade (ex: h, m², un) *"
                            value={refMunicipal.unidade}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, unidade: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200"
                            required
                        />
                        <input
                            type="number"
                            step="0.01"
                            placeholder="Valor unitário (R$) *"
                            value={refMunicipal.valor}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, valor: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200 font-mono"
                            required
                        />
                        <input
                            placeholder="Fonte (ex: Folha Municipal / Contrato 01/2026) *"
                            value={refMunicipal.fonte}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, fonte: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200"
                            required
                        />
                        <input
                            placeholder="Vigência / Competência (AAAA-MM) *"
                            value={refMunicipal.competencia}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, competencia: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200"
                            required
                        />
                        <input
                            placeholder="Documento de referência (Portaria, NF, ARP) *"
                            value={refMunicipal.documento_origem}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, documento_origem: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200"
                            required
                        />
                        <input
                            placeholder="Justificativa técnica"
                            value={refMunicipal.justificativa}
                            onChange={(e) => setRefMunicipal({ ...refMunicipal, justificativa: e.target.value })}
                            className="h-9 px-3 rounded-xl border border-slate-200 sm:col-span-2"
                        />
                        <div className="flex justify-end">
                            <button
                                type="submit"
                                className="h-9 px-4 rounded-xl bg-[#122e65] text-white font-bold hover:bg-[#193d82]"
                            >
                                Enviar para conferência
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Conferência da Importação (Staging) */}
            {staging && (
                <div className="bg-white border border-blue-200 rounded-2xl p-5 shadow-sm space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-sm font-black text-slate-900">
                                Conferência da Importação — {staging.importacao.nome_referencial}
                            </h3>
                            <p className="text-xs text-slate-500">
                                Nada é publicado antes da conferência por linha e aprovação por usuário autorizado.
                            </p>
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

                    <div className="max-h-64 overflow-y-auto border border-slate-100 rounded-xl divide-y divide-slate-100">
                        {staging.itens.slice(0, 100).map((it, idx) => (
                            <div key={idx} className="px-3 py-2 flex items-start justify-between text-xs gap-3">
                                <div className="min-w-0">
                                    <div>
                                        <span className="font-bold text-slate-800">L{it.linha_numero || idx + 1} · {it.codigo || 'SEM CÓD'}</span>
                                        <span className="text-slate-600 ml-2">{it.descricao || 'Sem descrição'}</span>
                                    </div>
                                    {Array.isArray(it.mensagens_validacao) && it.mensagens_validacao.length > 0 && (
                                        <p className={`text-[11px] mt-0.5 ${it.status_conferencia === 'erro' ? 'text-red-600 font-semibold' : 'text-amber-700'}`}>
                                            {it.mensagens_validacao.join(' · ')}
                                        </p>
                                    )}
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

                    <div className="flex flex-wrap items-center justify-between gap-2">
                        {!podePublicar && (
                            <span className="text-[11px] text-amber-700 font-semibold flex items-center gap-1">
                                <ShieldAlert size={13} /> Apenas usuário autorizado pode publicar referenciais.
                            </span>
                        )}
                        <div className="flex justify-end gap-2 ml-auto">
                            <button
                                type="button"
                                onClick={() => setStaging(null)}
                                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                            >
                                Descartar
                            </button>
                            <button
                                type="button"
                                disabled={!staging.resumo.apto_para_publicar || !podePublicar || publicando}
                                onClick={handlePublicar}
                                className="px-4 py-2 rounded-xl bg-[#122e65] text-white text-xs font-bold disabled:opacity-50"
                            >
                                {publicando ? 'Publicando...' : 'Publicar preços'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Consulta sob demanda nos 5 bancos Neon */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <Database size={18} className="text-[#122e65]" />
                        <h3 className="text-sm font-black text-slate-900">Consulta Sob Demanda — Bancos Oficiais (Neon)</h3>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                        {fontesNeon.map((f) => (
                            <span
                                key={f.id}
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    f.configured === true
                                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                        : f.configured === false
                                        ? 'bg-slate-50 border-slate-200 text-slate-400'
                                        : 'bg-blue-50 border-blue-100 text-blue-700'
                                }`}
                            >
                                {f.id}: {f.configured === true ? 'Configurada' : f.configured === false ? 'Não config.' : 'Verificar'}
                            </span>
                        ))}
                    </div>
                </div>

                <form onSubmit={handleConsultarNeon} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select
                        value={bancoNeon}
                        onChange={(e) => setBancoNeon(e.target.value)}
                        className="sm:col-span-3 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
                    >
                        {NEON_BANCOS.map((b) => (
                            <option key={b.id} value={b.id}>{b.label}</option>
                        ))}
                    </select>
                    <input
                        type="text"
                        value={codigoNeon}
                        onChange={(e) => setCodigoNeon(e.target.value)}
                        placeholder="Código exato..."
                        className="sm:col-span-2 h-10 px-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                    />
                    <div className="relative sm:col-span-4">
                        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={buscaNeon}
                            onChange={(e) => setBuscaNeon(e.target.value)}
                            placeholder="Descrição (ex: cimento, escavadeira)..."
                            className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                        />
                    </div>
                    <input
                        type="text"
                        value={ufNeon}
                        onChange={(e) => setUfNeon(e.target.value.toUpperCase())}
                        placeholder="UF (ES)"
                        maxLength={2}
                        className="sm:col-span-1 h-10 px-2 rounded-xl border border-slate-200 text-xs text-center font-bold text-slate-800"
                    />
                    <input
                        type="text"
                        value={competenciaNeon}
                        onChange={(e) => setCompetenciaNeon(e.target.value)}
                        placeholder="Comp. (AAAA-MM)"
                        className="sm:col-span-2 h-10 px-3 rounded-xl border border-slate-200 text-xs text-slate-800"
                    />
                    <select
                        value={regimeNeon}
                        onChange={(e) => setRegimeNeon(e.target.value)}
                        className="sm:col-span-3 h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-700"
                    >
                        <option value="">Todos os regimes</option>
                        <option value="nao_desonerado">Não desonerado</option>
                        <option value="desonerado">Desonerado</option>
                    </select>
                    <div className="sm:col-span-9 flex justify-end">
                        <button
                            type="submit"
                            disabled={buscandoNeon}
                            className="h-10 px-5 rounded-xl bg-[#122e65] text-white text-xs font-bold flex items-center gap-2 hover:bg-[#193d82]"
                        >
                            {buscandoNeon ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                            Consultar Neon
                        </button>
                    </div>
                </form>

                {neonStatus && (
                    <div
                        className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                            neonStatus.tipo === 'empty'
                                ? 'bg-slate-50 border-slate-200 text-slate-600'
                                : neonStatus.tipo === 'missing_config'
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : 'bg-red-50 border-red-200 text-red-700'
                        }`}
                    >
                        <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                        <div>
                            <p className="font-bold">{neonStatus.mensagem}</p>
                            {neonStatus.detalhe && <p className="text-[11px] mt-0.5 opacity-80">{neonStatus.detalhe}</p>}
                            {neonStatus.correlationId && (
                                <p className="text-[10px] mt-0.5 font-mono opacity-75">Correlação: {neonStatus.correlationId}</p>
                            )}
                        </div>
                    </div>
                )}

                {resultadosNeon.length > 0 && (
                    <div className="overflow-x-auto border border-slate-100 rounded-xl">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-black">
                                <tr>
                                    <th className="px-3 py-2">Código</th>
                                    <th className="px-3 py-2">Descrição</th>
                                    <th className="px-3 py-2">Unid.</th>
                                    <th className="px-3 py-2">Competência / Regime</th>
                                    <th className="px-3 py-2">Preço</th>
                                    <th className="px-3 py-2 text-right">Ação</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {resultadosNeon.map((item) => (
                                    <tr key={item.id || item.code} className="hover:bg-slate-50">
                                        <td className="px-3 py-2 font-bold text-slate-800">
                                            {item.code}
                                            <span className="block text-[10px] font-normal text-slate-400">
                                                {item.bank_name || bancoNeon} · ID {String(item.id || '').slice(0, 8)}
                                            </span>
                                        </td>
                                        <td className="px-3 py-2 text-slate-600">{item.description}</td>
                                        <td className="px-3 py-2 text-slate-500">{item.unit}</td>
                                        <td className="px-3 py-2 text-slate-500">
                                            {item.current_base_date ? String(item.current_base_date).slice(0, 7) : '---'}
                                            <span className="block text-[10px]">
                                                {item.current_is_desonerado ? 'Desonerado' : 'Não desonerado'}
                                            </span>
                                        </td>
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

            {/* Insumos Publicados */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-slate-900">Insumos com Preço Publicado</h3>
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={buscaInsumos}
                            onChange={(e) => setBuscaInsumos(e.target.value)}
                            placeholder="Filtrar insumos..."
                            className="h-8 px-3 rounded-lg border border-slate-200 text-xs"
                        />
                        <button
                            type="button"
                            onClick={carregar}
                            className="h-8 px-3 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
                        >
                            Filtrar
                        </button>
                    </div>
                </div>
                {insumosPublicados.length === 0 ? (
                    <p className="text-xs text-slate-500">
                        Nenhum insumo publicado ainda. Importe da consulta Neon, de planilha XLSX/CSV ou registre uma referência municipal.
                    </p>
                ) : (
                    <div className="overflow-x-auto max-h-60 overflow-y-auto">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-black">
                                <tr>
                                    <th className="px-3 py-2">Código</th>
                                    <th className="px-3 py-2">Descrição</th>
                                    <th className="px-3 py-2">Unid.</th>
                                    <th className="px-3 py-2">Fonte / Comp.</th>
                                    <th className="px-3 py-2 text-right">Preço ativo</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {insumosPublicados.map((ins) => {
                                    const precoAtivo = (ins.precos || []).find((p) => p.situacao === 'ativo') || ins.precos?.[0];
                                    return (
                                        <tr key={ins.id}>
                                            <td className="px-3 py-2 font-bold text-slate-800">{ins.codigo}</td>
                                            <td className="px-3 py-2 text-slate-600">{ins.descricao}</td>
                                            <td className="px-3 py-2 text-slate-500">{ins.unidade}</td>
                                            <td className="px-3 py-2 text-slate-500">
                                                {ins.fonte_banco} · {precoAtivo?.competencia || 'Aguardando'}
                                            </td>
                                            <td className="px-3 py-2 font-mono font-bold text-right">
                                                {precoAtivo ? `R$ ${Number(precoAtivo.valor).toFixed(2)}` : 'Aguardando publicação'}
                                            </td>
                                        </tr>
                                    );
                                })}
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
