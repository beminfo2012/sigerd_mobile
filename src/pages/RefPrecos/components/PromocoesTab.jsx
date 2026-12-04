import React, { useState, useEffect } from 'react';
import { CheckCircle2, RotateCcw, ArrowRight } from 'lucide-react';
import { supabase } from '../../../services/supabase';
import { avancarEtapaPromocao, devolverPromocao, aprovarPromocao } from '../../../services/refprecos/governancaService';
import { toast } from '../../../components/ToastNotification';

export default function PromocoesTab({ userProfile, perfilEfetivo }) {
    const [promocoes, setPromocoes] = useState([]);
    const [parecer, setParecer] = useState('');
    const [loading, setLoading] = useState(true);
    const isAdminPlat = perfilEfetivo === 'admin_plataforma';

    const carregar = async () => {
        setLoading(true);
        try {
            const { data } = await supabase
                .from('refprecos_promocoes_composicao')
                .select('*')
                .order('created_at', { ascending: false });
            setPromocoes(data || []);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        carregar();
    }, []);

    const handleAcao = async (promo, acao) => {
        if (!parecer.trim()) {
            toast.warning('Parecer obrigatório', 'Informe o parecer técnico antes de concluir.');
            return;
        }
        try {
            const u = { usuarioId: userProfile?.id, usuarioNome: userProfile?.full_name || userProfile?.email };
            if (acao === 'devolver') await devolverPromocao({ promocaoId: promo.id, parecer, ...u });
            if (acao === 'avancar') await avancarEtapaPromocao({ promocaoId: promo.id, parecer, ...u });
            if (acao === 'aprovar') await aprovarPromocao({ promocaoId: promo.id, parecer, ...u });
            toast.success('Promoção atualizada', 'Registro e parecer gravados no histórico.');
            setParecer('');
            await carregar();
        } catch (err) {
            toast.error('Erro', err.message);
        }
    };

    return (
        <div className="space-y-5">
            <div>
                <h2 className="text-xl font-black text-slate-900">Promoção de composição a padrão</h2>
                <p className="text-xs text-slate-500">Fluxo em 4 etapas: Proposta do município → Análise técnica → Validação das fontes → Aprovação e publicação.</p>
            </div>

            {loading ? (
                <p className="text-xs text-slate-400">Carregando promoções...</p>
            ) : promocoes.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 text-xs text-slate-500">
                    Nenhuma proposta de promoção em andamento. Copie e adapte uma composição municipal no Catálogo para propor a promoção.
                </div>
            ) : (
                promocoes.map((p) => (
                    <div key={p.id} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <span className="text-sm font-black text-slate-900">Proposta #{p.id.slice(0, 8)}</span>
                                <span className="ml-2 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800">
                                    Etapa {p.etapa_atual}/4 · {p.status}
                                </span>
                            </div>
                        </div>

                        <p className="text-xs text-slate-600"><strong>Justificativa:</strong> {p.justificativa_proposta}</p>

                        {isAdminPlat && p.status === 'em_andamento' && (
                            <div className="space-y-2 pt-2 border-t border-slate-100">
                                <textarea
                                    rows={2}
                                    value={parecer}
                                    onChange={(e) => setParecer(e.target.value)}
                                    placeholder="Parecer da análise técnica..."
                                    className="w-full p-3 rounded-xl border border-slate-200 text-xs"
                                />
                                <div className="flex flex-wrap justify-end gap-2">
                                    <button type="button" onClick={() => handleAcao(p, 'devolver')} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1">
                                        <RotateCcw size={13} /> Devolver ao município
                                    </button>
                                    {p.etapa_atual < 4 ? (
                                        <button type="button" onClick={() => handleAcao(p, 'avancar')} className="px-4 py-2 rounded-xl bg-[#122e65] text-white text-xs font-bold flex items-center gap-1">
                                            Avançar etapa <ArrowRight size={13} />
                                        </button>
                                    ) : (
                                        <button type="button" onClick={() => handleAcao(p, 'aprovar')} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1">
                                            <CheckCircle2 size={13} /> Aprovar e publicar padrão
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                ))
            )}
        </div>
    );
}
