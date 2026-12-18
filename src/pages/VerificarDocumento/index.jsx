import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { ShieldCheck, ShieldAlert, Search, FileCheck2, AlertTriangle } from 'lucide-react';
import { verifyDocumentByCode } from '../../services/evidencias/manifestService';

const STATUS_BADGE = {
    emitido: { label: 'Válido / Emitido', color: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
    incompleto: { label: 'Emitido com ressalvas (incompleto)', color: 'bg-amber-100 text-amber-800 border-amber-300' },
    supersedido: { label: 'Supersedido por versão mais recente', color: 'bg-blue-100 text-blue-800 border-blue-300' },
    revogado: { label: 'Revogado', color: 'bg-red-100 text-red-800 border-red-300' },
};

/**
 * Página de Verificação Documental (Seção 9, CA-13).
 * Exibe apenas metadados institucionais e hashes de integridade,
 * sem expor CPF, endereço ou coordenadas restritas.
 */
export default function VerificarDocumento() {
    const { code: paramCode } = useParams();
    const [searchParams] = useSearchParams();
    const initialCode = paramCode || searchParams.get('code') || '';

    const [inputCode, setInputCode] = useState(initialCode);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);

    const handleVerify = async (codeToVerify) => {
        const trimmed = String(codeToVerify || '').trim();
        if (!trimmed) return;
        setLoading(true);
        const res = await verifyDocumentByCode(trimmed);
        setResult(res);
        setLoading(false);
    };

    useEffect(() => {
        if (initialCode) {
            handleVerify(initialCode);
        }
    }, [initialCode]);

    return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
            <div className="max-w-xl w-full bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
                <div className="bg-[#0B1F3A] text-white px-6 py-5 flex items-center gap-3">
                    <ShieldCheck size={28} className="text-emerald-400 shrink-0" />
                    <div>
                        <h1 className="text-base font-black uppercase tracking-wide">
                            SIGERD — Verificação de Integridade Documental
                        </h1>
                        <p className="text-xs text-slate-300">
                            Conferência de autenticidade e manifesto de evidências fotográficas
                        </p>
                    </div>
                </div>

                <div className="p-6 space-y-5">
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            handleVerify(inputCode);
                        }}
                        className="flex gap-2"
                    >
                        <input
                            type="text"
                            value={inputCode}
                            onChange={(e) => setInputCode(e.target.value.toUpperCase())}
                            placeholder="Ex.: SIG-ABCD-EFGH-IJKL"
                            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono uppercase focus:border-blue-600 focus:outline-none"
                        />
                        <button
                            type="submit"
                            disabled={loading}
                            className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold px-4 py-2.5 rounded-xl disabled:opacity-60"
                        >
                            <Search size={15} />
                            {loading ? 'Consultando…' : 'Verificar'}
                        </button>
                    </form>

                    {result && !result.found && (
                        <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3">
                            <ShieldAlert size={20} className="text-red-600 shrink-0 mt-0.5" />
                            <div className="text-xs text-red-800 space-y-1">
                                <div className="font-bold">Código não localizado ou inválido</div>
                                <p>
                                    {result.error ||
                                        'Nenhuma versão emitida foi encontrada para o código informado. Confira os caracteres e tente novamente.'}
                                </p>
                            </div>
                        </div>
                    )}

                    {result && result.found && (
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                            <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-200 pb-3">
                                <div className="flex items-center gap-2">
                                    <FileCheck2 size={18} className="text-blue-700" />
                                    <span className="font-mono text-sm font-bold text-slate-900">
                                        {result.verification_code}
                                    </span>
                                </div>
                                <span
                                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                                        (STATUS_BADGE[result.status] || STATUS_BADGE.emitido).color
                                    }`}
                                >
                                    {(STATUS_BADGE[result.status] || STATUS_BADGE.emitido).label}
                                </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                <div>
                                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Município / Órgão</span>
                                    <span className="font-semibold text-slate-800">
                                        {result.municipio_nome} ({result.uf})
                                    </span>
                                    <div className="text-[11px] text-slate-600">{result.orgao_nome}</div>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Documento / Versão</span>
                                    <span className="font-semibold text-slate-800 uppercase">
                                        {result.module} Nº {result.parent_codigo || '---'} • v{result.version_number}
                                    </span>
                                    <div className="text-[11px] text-slate-600">
                                        Template: {result.template_version} • {result.evidencias_count ?? 0} evidência(s)
                                    </div>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Data de Emissão</span>
                                    <span className="font-semibold text-slate-800">
                                        {result.issued_at ? new Date(result.issued_at).toLocaleString('pt-BR') : '---'}
                                    </span>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Assinatura</span>
                                    <span className="font-semibold text-slate-800">
                                        {result.signed_at ? new Date(result.signed_at).toLocaleString('pt-BR') : 'Não informada'}
                                    </span>
                                </div>
                            </div>

                            <div className="pt-2 border-t border-slate-200 space-y-1.5 text-[11px]">
                                <div>
                                    <span className="font-bold text-slate-500 uppercase block text-[10px]">
                                        SHA-256 do Manifesto
                                    </span>
                                    <code className="font-mono text-slate-800 break-all">{result.manifest_sha256}</code>
                                </div>
                                {result.pdf_sha256 && (
                                    <div>
                                        <span className="font-bold text-slate-500 uppercase block text-[10px]">
                                            SHA-256 do PDF
                                        </span>
                                        <code className="font-mono text-slate-800 break-all">{result.pdf_sha256}</code>
                                    </div>
                                )}
                            </div>

                            <div className="flex items-start gap-2 text-[11px] text-slate-500 bg-white border border-slate-200 rounded-lg p-2.5">
                                <AlertTriangle size={14} className="text-slate-400 shrink-0 mt-0.5" />
                                <span>
                                    Por privacidade, dados pessoais, arquivos originais e coordenadas detalhadas não são
                                    exibidos nesta consulta pública. O acesso ao PDF completo requer autenticação autorizada.
                                </span>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
