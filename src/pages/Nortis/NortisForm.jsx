import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
    ArrowLeft, Save, Upload, AlertTriangle, CheckCircle, FileText,
    Eye, Shield, Lock, Sparkles, Loader2
} from 'lucide-react';
import { nortisService } from '../../services/nortisService';
import { toast } from '../../components/ToastNotification';
import {
    NORTIS_CATEGORIAS,
    NORTIS_TIPOS_DOCUMENTAIS,
    NORTIS_SITUACOES,
    NORTIS_NIVEIS_CONFIANCA,
    validateNortisFile,
    computeFileSha256,
    extractTextWithPages,
    chunkPagesIntoDevices,
    classifySourceConfidence,
} from '../../utils/nortisDocumentProcessor';

export default function NortisForm() {
    const navigate = useNavigate();
    const { id } = useParams();
    const isEdit = Boolean(id);

    const [loading, setLoading] = useState(isEdit);
    const [saving, setSaving] = useState(false);
    const [extracting, setExtracting] = useState(false);

    const [file, setFile] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [extractionInfo, setExtractionInfo] = useState(null);
    const [extractedChunks, setExtractedChunks] = useState([]);
    const [duplicates, setDuplicates] = useState([]);
    const [observacaoAlteracao, setObservacaoAlteracao] = useState('');

    const [formData, setFormData] = useState({
        titulo_oficial: '',
        tipo: 'lei',
        numero: '',
        ano: new Date().getFullYear(),
        ambito: 'municipal',
        ente_federativo: '',
        orgao_emissor: '',
        area_tematica: NORTIS_CATEGORIAS[0],
        subcategoria: '',
        ementa: '',
        texto_integral: '',
        situacao: 'nao_verificado',
        nivel_confianca: 'origem_nao_confirmada',
        status_validacao: 'pendente',
        escopo_acesso: 'municipal',
        data_publicacao: '',
        data_inicio_vigencia: '',
        data_fim_vigencia: '',
        url_fonte_oficial: '',
        palavras_chave_text: '',
        restrito_direitos_autorais: false,
        licenca_info: '',
        arquivo_pdf_path: '',
        hash_arquivo: '',
        qualidade_extracao: 'media',
        status_processamento: 'concluido',
        total_paginas: null,
    });

    useEffect(() => {
        if (isEdit) {
            loadNorma();
        }
        return () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
        };
    }, [id]);

    const loadNorma = async () => {
        try {
            const data = await nortisService.getById(id);
            if (data) {
                setFormData({
                    ...data,
                    data_publicacao: data.data_publicacao || '',
                    data_inicio_vigencia: data.data_inicio_vigencia || '',
                    data_fim_vigencia: data.data_fim_vigencia || '',
                    palavras_chave_text: Array.isArray(data.palavras_chave) ? data.palavras_chave.join(', ') : '',
                    situacao: data.situacao || 'nao_verificado',
                    nivel_confianca: data.nivel_confianca || 'origem_nao_confirmada',
                    escopo_acesso: data.escopo_acesso || 'municipal',
                    area_tematica: data.area_tematica || NORTIS_CATEGORIAS[0],
                });
            }
        } catch (err) {
            toast.error('Erro', 'Não foi possível carregar o documento.');
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    const handleFileChange = async (e) => {
        const selected = e.target.files?.[0];
        if (!selected) return;

        const check = validateNortisFile(selected);
        if (!check.valid) {
            toast.error('Arquivo inválido', check.error);
            return;
        }

        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setFile(selected);
        if (check.ext === 'pdf') {
            setPreviewUrl(URL.createObjectURL(selected));
        } else {
            setPreviewUrl(null);
        }

        setExtracting(true);
        setExtractionInfo(null);
        setDuplicates([]);

        try {
            const [hash, extracted] = await Promise.all([
                computeFileSha256(selected),
                extractTextWithPages(selected),
            ]);

            const chunks = chunkPagesIntoDevices(extracted.pages);
            setExtractedChunks(chunks);
            setExtractionInfo({
                totalPages: extracted.totalPages,
                emptyPages: extracted.emptyPages,
                qualidade_extracao: extracted.qualidade_extracao,
                status_processamento: extracted.status_processamento,
                warnings: extracted.warnings,
                chunkCount: chunks.length,
            });

            setFormData((prev) => ({
                ...prev,
                hash_arquivo: hash || prev.hash_arquivo,
                total_paginas: extracted.totalPages,
                qualidade_extracao: extracted.qualidade_extracao,
                status_processamento: extracted.status_processamento,
                texto_integral: prev.texto_integral?.trim() ? prev.texto_integral : extracted.fullText,
            }));

            const dups = await nortisService.checkDuplicate({
                hash_arquivo: hash,
                tipo: formData.tipo,
                numero: formData.numero,
                ano: formData.ano,
            });
            setDuplicates(dups);
        } catch (err) {
            console.error('[NortisForm] Erro na extração:', err);
            toast.warning('Extração parcial', 'Não foi possível extrair o texto automaticamente. O arquivo original será preservado.');
        } finally {
            setExtracting(false);
        }
    };

    const handleChange = (e) => {
        const { name, value, type, checked } = e.target;
        setFormData((prev) => {
            const next = {
                ...prev,
                [name]: type === 'checkbox' ? checked : value,
            };
            if (name === 'url_fonte_oficial' && prev.nivel_confianca === 'origem_nao_confirmada') {
                next.nivel_confianca = classifySourceConfidence(value);
            }
            return next;
        });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!formData.ementa?.trim()) {
            toast.error('Campo obrigatório', 'Informe a ementa ou resumo do documento.');
            return;
        }

        setSaving(true);
        try {
            const palavras = formData.palavras_chave_text
                ? formData.palavras_chave_text.split(',').map((s) => s.trim()).filter(Boolean)
                : [];

            const payload = {
                ...formData,
                ano: formData.ano ? Number(formData.ano) : null,
                data_publicacao: formData.data_publicacao || null,
                data_inicio_vigencia: formData.data_inicio_vigencia || null,
                data_fim_vigencia: formData.data_fim_vigencia || null,
                palavras_chave: palavras,
            };
            delete payload.palavras_chave_text;

            const saved = await nortisService.save(payload, file, {
                chunks: extractedChunks,
                observacao_alteracao: observacaoAlteracao,
            });

            toast.success('Salvo', 'Documento incorporado ao NORTIS com rastreabilidade.');
            navigate(`/nortis/visualizar/${saved.id}`);
        } catch (err) {
            console.error(err);
            toast.error('Erro ao salvar', err.message || 'Falha ao incorporar documento.');
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
                <Loader2 className="animate-spin text-indigo-600" size={32} />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 pb-20">
            <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 p-4 sticky top-0 z-10 shadow-sm">
                <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            className="p-2 -ml-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                        >
                            <ArrowLeft size={20} />
                        </button>
                        <div>
                            <h1 className="text-lg font-black text-slate-900 dark:text-white">
                                {isEdit ? 'Editar Documento Normativo' : 'Incorporar Documento ao NORTIS'}
                            </h1>
                            <p className="text-xs text-slate-500">
                                Preservação do arquivo original, extração indexada por página e governança de vigência
                            </p>
                        </div>
                    </div>
                </div>
            </header>

            <form onSubmit={handleSubmit} className="max-w-5xl mx-auto p-4 md:p-6 space-y-6">
                {/* 1. Upload e Pré-visualização */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-sm">
                    <h2 className="text-sm font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                        <Upload size={16} /> 1. Arquivo Original e Extração Automática
                    </h2>

                    <div className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-xl p-5 text-center">
                        <input
                            type="file"
                            id="nortis-file-upload"
                            accept=".pdf,.txt,.md,.csv"
                            onChange={handleFileChange}
                            className="hidden"
                        />
                        <label
                            htmlFor="nortis-file-upload"
                            className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
                        >
                            <Upload size={15} /> Selecionar PDF ou Texto (máx. 25 MB)
                        </label>
                        {file && (
                            <p className="text-xs font-bold text-slate-700 dark:text-slate-200 mt-2">
                                {file.name} ({(file.size / 1024).toFixed(1)} KB)
                            </p>
                        )}
                        {extracting && (
                            <div className="mt-3 flex items-center justify-center gap-2 text-xs font-bold text-indigo-600">
                                <Loader2 size={14} className="animate-spin" /> Extraindo texto por página e verificando duplicidade...
                            </div>
                        )}
                    </div>

                    {extractionInfo && (
                        <div className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                            extractionInfo.warnings.length > 0
                                ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 text-amber-800 dark:text-amber-300'
                                : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 text-emerald-800 dark:text-emerald-300'
                        }`}>
                            <div className="font-bold flex items-center gap-1.5">
                                {extractionInfo.warnings.length > 0 ? <AlertTriangle size={14} /> : <CheckCircle size={14} />}
                                Páginas: {extractionInfo.totalPages} • Trechos indexados: {extractionInfo.chunkCount} • Qualidade: {extractionInfo.qualidade_extracao}
                            </div>
                            {extractionInfo.warnings.map((w, idx) => (
                                <p key={idx} className="text-[11px]">{w}</p>
                            ))}
                        </div>
                    )}

                    {duplicates.length > 0 && (
                        <div className="p-3.5 rounded-xl border bg-rose-50 dark:bg-rose-900/20 border-rose-200 text-rose-800 dark:text-rose-300 text-xs space-y-1">
                            <div className="font-black flex items-center gap-1.5">
                                <AlertTriangle size={14} /> Possível duplicidade detectada no acervo:
                            </div>
                            {duplicates.map((d) => (
                                <div key={d.id} className="flex items-center justify-between">
                                    <span>{d.titulo_oficial || `${d.tipo} ${d.numero}/${d.ano}`} — <em>{d.motivo}</em></span>
                                    <button
                                        type="button"
                                        onClick={() => navigate(`/nortis/visualizar/${d.id}`)}
                                        className="underline font-bold"
                                    >
                                        Abrir existente
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}

                    {previewUrl && (
                        <div className="space-y-2">
                            <div className="text-xs font-bold text-slate-500 flex items-center gap-1">
                                <Eye size={13} /> Pré-visualização do PDF Original
                            </div>
                            <iframe
                                src={previewUrl}
                                title="Pré-visualização do documento"
                                className="w-full h-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
                            />
                        </div>
                    )}
                </div>

                {/* 2. Metadados Estruturados */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-sm">
                    <h2 className="text-sm font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                        <FileText size={16} /> 2. Metadados e Classificação
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="md:col-span-2">
                            <label className="block text-xs font-bold mb-1">Título Oficial</label>
                            <input
                                type="text"
                                name="titulo_oficial"
                                value={formData.titulo_oficial}
                                onChange={handleChange}
                                placeholder="Ex: Lei Federal nº 12.608/2012 — Política Nacional de Proteção e Defesa Civil"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Tipo Documental *</label>
                            <select
                                name="tipo"
                                value={formData.tipo}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            >
                                {NORTIS_TIPOS_DOCUMENTAIS.map((t) => (
                                    <option key={t.value} value={t.value}>{t.label}</option>
                                ))}
                            </select>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="block text-xs font-bold mb-1">Número</label>
                                <input
                                    type="text"
                                    name="numero"
                                    value={formData.numero}
                                    onChange={handleChange}
                                    placeholder="Ex: 12.608"
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold mb-1">Ano</label>
                                <input
                                    type="number"
                                    name="ano"
                                    value={formData.ano}
                                    onChange={handleChange}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Área Temática</label>
                            <select
                                name="area_tematica"
                                value={formData.area_tematica}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            >
                                {NORTIS_CATEGORIAS.map((cat) => (
                                    <option key={cat} value={cat}>{cat}</option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Esfera / Abrangência</label>
                            <select
                                name="ambito"
                                value={formData.ambito}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            >
                                <option value="federal">Federal</option>
                                <option value="estadual">Estadual</option>
                                <option value="municipal">Municipal</option>
                                <option value="institucional">Institucional / Técnica</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Órgão Emissor</label>
                            <input
                                type="text"
                                name="orgao_emissor"
                                value={formData.orgao_emissor}
                                onChange={handleChange}
                                placeholder="Ex: Presidência da República / ABNT / Prefeitura"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Ente Federativo / Município</label>
                            <input
                                type="text"
                                name="ente_federativo"
                                value={formData.ente_federativo}
                                onChange={handleChange}
                                placeholder="Ex: União / ES / Santa Maria de Jetibá"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>

                        <div className="md:col-span-2">
                            <label className="block text-xs font-bold mb-1">URL da Fonte Oficial</label>
                            <input
                                type="url"
                                name="url_fonte_oficial"
                                value={formData.url_fonte_oficial}
                                onChange={handleChange}
                                placeholder="https://www.planalto.gov.br/..."
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>

                        <div className="md:col-span-2">
                            <label className="block text-xs font-bold mb-1">Ementa / Resumo *</label>
                            <textarea
                                name="ementa"
                                rows={3}
                                required
                                value={formData.ementa}
                                onChange={handleChange}
                                placeholder="Descreva o objeto principal do documento..."
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>

                        <div className="md:col-span-2">
                            <label className="block text-xs font-bold mb-1">Palavras-chave (separadas por vírgula)</label>
                            <input
                                type="text"
                                name="palavras_chave_text"
                                value={formData.palavras_chave_text}
                                onChange={handleChange}
                                placeholder="defesa civil, deslizamento, interdição, drenagem"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>
                    </div>
                </div>

                {/* 3. Governança, Vigência, Direitos Autorais e Escopo Multi-Tenant */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-sm">
                    <h2 className="text-sm font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                        <Shield size={16} /> 3. Governança, Vigência e Acesso Multi-Tenant
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label className="block text-xs font-bold mb-1">Situação de Vigência</label>
                            <select
                                name="situacao"
                                value={formData.situacao}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            >
                                {Object.entries(NORTIS_SITUACOES).map(([k, v]) => (
                                    <option key={k} value={k}>{v.label}</option>
                                ))}
                            </select>
                            <p className="text-[10px] text-slate-400 mt-1">Não inferir vigência apenas pela data.</p>
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Nível de Confiança da Fonte</label>
                            <select
                                name="nivel_confianca"
                                value={formData.nivel_confianca}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            >
                                {Object.entries(NORTIS_NIVEIS_CONFIANCA).map(([k, v]) => (
                                    <option key={k} value={k}>{v.label}</option>
                                ))}
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Escopo de Acesso (Multi-Tenant)</label>
                            <select
                                name="escopo_acesso"
                                value={formData.escopo_acesso}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            >
                                <option value="municipal">Acervo Municipal (Exclusivo do Município)</option>
                                <option value="global">Acervo Global Compartilhável</option>
                                <option value="restrito">Acesso Restrito</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Data de Publicação</label>
                            <input
                                type="date"
                                name="data_publicacao"
                                value={formData.data_publicacao}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Início de Vigência</label>
                            <input
                                type="date"
                                name="data_inicio_vigencia"
                                value={formData.data_inicio_vigencia}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">Término de Vigência (se houver)</label>
                            <input
                                type="date"
                                name="data_fim_vigencia"
                                value={formData.data_fim_vigencia}
                                onChange={handleChange}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-700 flex flex-col md:flex-row md:items-center gap-4">
                        <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                            <input
                                type="checkbox"
                                name="restrito_direitos_autorais"
                                checked={formData.restrito_direitos_autorais}
                                onChange={handleChange}
                                className="rounded"
                            />
                            <Lock size={13} className="text-amber-500" />
                            Documento protegido por direitos autorais / licença (ex: ABNT NBR) — restringir redistribuição integral
                        </label>
                        {formData.restrito_direitos_autorais && (
                            <input
                                type="text"
                                name="licenca_info"
                                value={formData.licenca_info}
                                onChange={handleChange}
                                placeholder="Informe licença ou referência de acesso autorizado..."
                                className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                            />
                        )}
                    </div>
                </div>

                {/* 4. Texto Integral Extraído / Editável */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3 shadow-sm">
                    <div className="flex items-center justify-between">
                        <h2 className="text-sm font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                            4. Texto Extraído / Conteúdo Indexado
                        </h2>
                        <span className="text-[11px] text-slate-400">
                            Camada indexada (o arquivo original permanece inalterado)
                        </span>
                    </div>
                    <textarea
                        name="texto_integral"
                        rows={8}
                        value={formData.texto_integral || ''}
                        onChange={handleChange}
                        placeholder="O texto extraído do PDF aparecerá aqui automaticamente, ou cole o texto oficial..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono"
                    />
                    {isEdit && (
                        <div>
                            <label className="block text-xs font-bold mb-1">Observação da Nova Versão</label>
                            <input
                                type="text"
                                value={observacaoAlteracao}
                                onChange={(e) => setObservacaoAlteracao(e.target.value)}
                                placeholder="Descreva o motivo desta atualização (será registrado no histórico de versões)"
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                            />
                        </div>
                    )}
                </div>

                <div className="flex justify-end gap-3">
                    <button
                        type="button"
                        onClick={() => navigate(-1)}
                        className="px-5 py-2.5 rounded-xl text-xs font-bold bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 transition-colors"
                    >
                        Cancelar
                    </button>
                    <button
                        type="submit"
                        disabled={saving}
                        className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white shadow-md transition-colors disabled:opacity-60"
                    >
                        {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                        {isEdit ? 'Salvar Nova Versão' : 'Incorporar ao Acervo'}
                    </button>
                </div>
            </form>
        </div>
    );
}
