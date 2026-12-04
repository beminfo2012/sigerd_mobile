import React, { useState, useEffect } from 'react';
import { Plus, Save } from 'lucide-react';
import { supabase } from '../../../services/supabase';
import { carregarParametrosTecnicos } from '../../../services/refprecos/catalogoService';
import { toast } from '../../../components/ToastNotification';

export default function ParametrosTecnicosTab({ tenantId, userProfile, perfilEfetivo }) {
    const [params, setParams] = useState({ empolamento: [], encargosBdi: [], indicesReajuste: [], custoHoraServidor: [] });
    const [subTab, setSubTab] = useState('empolamento');
    const [loading, setLoading] = useState(true);

    // Form states (sem valores hardcoded; usuário cadastra)
    const [novoEmp, setNovoEmp] = useState({ material: '', fator: '', fonte: '', documento_origem: '' });
    const [novoBdi, setNovoBdi] = useState({ regime_encargos: 'nao_desonerado', bdi_percentual: '', fonte: '', justificativa: '' });
    const [novoIndice, setNovoIndice] = useState({ nome: '', periodo_inicio: '', periodo_fim: '', variacao_percentual: '', fonte: '' });
    const [novoServ, setNovoServ] = useState({ criterio: 'Custo real da hora trabalhada', documento_referencia: '', tratamento_horas_extras_diarias: 'Registradas como DESP', valor_hora_base: '' });

    const escopo = perfilEfetivo === 'admin_plataforma' ? 'central' : 'municipal';

    const carregar = async () => {
        setLoading(true);
        try {
            const data = await carregarParametrosTecnicos();
            setParams(data);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        carregar();
    }, []);

    const salvarEmpolamento = async (e) => {
        e.preventDefault();
        try {
            const { error } = await supabase.from('refprecos_parametros_empolamento').insert({
                tenant_id: escopo === 'central' ? null : tenantId,
                escopo,
                material: novoEmp.material,
                fator: novoEmp.fator,
                fonte: novoEmp.fonte,
                documento_origem: novoEmp.documento_origem || null,
                created_by: userProfile?.id,
            });
            if (error) throw error;
            toast.success('Empolamento salvo', 'Fator cadastrado com fonte e escopo.');
            setNovoEmp({ material: '', fator: '', fonte: '', documento_origem: '' });
            await carregar();
        } catch (err) {
            toast.error('Erro', err.message);
        }
    };

    const salvarBdi = async (e) => {
        e.preventDefault();
        try {
            const { error } = await supabase.from('refprecos_parametros_encargos_bdi').insert({
                tenant_id: escopo === 'central' ? null : tenantId,
                escopo,
                regime_encargos: novoBdi.regime_encargos,
                bdi_percentual: novoBdi.bdi_percentual || 0,
                fonte: novoBdi.fonte,
                justificativa: novoBdi.justificativa,
                created_by: userProfile?.id,
            });
            if (error) throw error;
            toast.success('Encargos e BDI salvos', 'Parâmetro registrado.');
            setNovoBdi({ regime_encargos: 'nao_desonerado', bdi_percentual: '', fonte: '', justificativa: '' });
            await carregar();
        } catch (err) {
            toast.error('Erro', err.message);
        }
    };

    const salvarIndice = async (e) => {
        e.preventDefault();
        try {
            const { error } = await supabase.from('refprecos_indices_reajuste').insert({
                tenant_id: escopo === 'central' ? null : tenantId,
                escopo,
                nome: novoIndice.nome,
                periodo_inicio: novoIndice.periodo_inicio,
                periodo_fim: novoIndice.periodo_fim,
                variacao_percentual: novoIndice.variacao_percentual,
                fonte: novoIndice.fonte,
                created_by: userProfile?.id,
            });
            if (error) throw error;
            toast.success('Índice cadastrado', 'Disponível para seleção explícita na valoração.');
            setNovoIndice({ nome: '', periodo_inicio: '', periodo_fim: '', variacao_percentual: '', fonte: '' });
            await carregar();
        } catch (err) {
            toast.error('Erro', err.message);
        }
    };

    const salvarServidor = async (e) => {
        e.preventDefault();
        try {
            const { error } = await supabase.from('refprecos_parametros_custo_hora_servidor').insert({
                tenant_id: escopo === 'central' ? null : tenantId,
                escopo,
                criterio: novoServ.criterio,
                documento_referencia: novoServ.documento_referencia,
                tratamento_horas_extras_diarias: novoServ.tratamento_horas_extras_diarias,
                valor_hora_base: novoServ.valor_hora_base || null,
                created_by: userProfile?.id,
            });
            if (error) throw error;
            toast.success('Critério salvo', 'Custo-hora de servidores atualizado.');
            await carregar();
        } catch (err) {
            toast.error('Erro', err.message);
        }
    };

    const subTabs = [
        { id: 'empolamento', label: 'Empolamento' },
        { id: 'bdi', label: 'Encargos e BDI' },
        { id: 'indices', label: 'Índices de reajuste' },
        { id: 'servidor', label: 'Custo-hora de servidores' },
    ];

    return (
        <div className="space-y-5">
            <div>
                <h2 className="text-xl font-black text-slate-900">Parâmetros técnicos</h2>
                <p className="text-xs text-slate-500">Aplicados às composições e registrados na memória de cálculo.</p>
            </div>

            <div className="flex flex-wrap gap-2">
                {subTabs.map((t) => (
                    <button
                        key={t.id}
                        type="button"
                        onClick={() => setSubTab(t.id)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                            subTab === t.id ? 'bg-[#122e65] text-white' : 'bg-white border border-slate-200 text-slate-600'
                        }`}
                    >
                        {t.label}
                    </button>
                ))}
            </div>

            {loading ? (
                <p className="text-xs text-slate-400">Carregando parâmetros...</p>
            ) : (
                <>
                    {subTab === 'empolamento' && (
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                            <h3 className="text-sm font-black text-slate-900">Fatores de empolamento</h3>
                            <form onSubmit={salvarEmpolamento} className="grid grid-cols-1 md:grid-cols-5 gap-2">
                                <input required placeholder="Material (ex: Terra)" value={novoEmp.material} onChange={(e) => setNovoEmp({ ...novoEmp, material: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required type="number" step="0.01" placeholder="Fator (ex: 1.25)" value={novoEmp.fator} onChange={(e) => setNovoEmp({ ...novoEmp, fator: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required placeholder="Fonte técnica" value={novoEmp.fonte} onChange={(e) => setNovoEmp({ ...novoEmp, fonte: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input placeholder="Documento anexo" value={novoEmp.documento_origem} onChange={(e) => setNovoEmp({ ...novoEmp, documento_origem: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <button type="submit" className="h-9 px-3 rounded-xl bg-[#122e65] text-white text-xs font-bold flex items-center justify-center gap-1">
                                    <Plus size={14} /> Novo fator
                                </button>
                            </form>
                            <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 text-slate-500 text-[10px] uppercase font-black">
                                    <tr><th className="px-3 py-2">Material</th><th className="px-3 py-2">Fator</th><th className="px-3 py-2">Fonte</th><th className="px-3 py-2">Escopo</th></tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {params.empolamento.map((e) => (
                                        <tr key={e.id}><td className="px-3 py-2 font-bold">{e.material}</td><td className="px-3 py-2">{e.fator}</td><td className="px-3 py-2 text-slate-600">{e.fonte}</td><td className="px-3 py-2 capitalize">{e.escopo}</td></tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {subTab === 'bdi' && (
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                            <h3 className="text-sm font-black text-slate-900">Encargos sociais e BDI</h3>
                            <form onSubmit={salvarBdi} className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <select value={novoBdi.regime_encargos} onChange={(e) => setNovoBdi({ ...novoBdi, regime_encargos: e.target.value })} className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold">
                                    <option value="nao_desonerado">Não desonerado</option>
                                    <option value="desonerado">Desonerado</option>
                                </select>
                                <input required type="number" step="0.01" placeholder="BDI (%)" value={novoBdi.bdi_percentual} onChange={(e) => setNovoBdi({ ...novoBdi, bdi_percentual: e.target.value })} className="h-10 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required placeholder="Fonte do BDI" value={novoBdi.fonte} onChange={(e) => setNovoBdi({ ...novoBdi, fonte: e.target.value })} className="h-10 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input placeholder="Justificativa do BDI" value={novoBdi.justificativa} onChange={(e) => setNovoBdi({ ...novoBdi, justificativa: e.target.value })} className="h-10 px-3 rounded-xl border border-slate-200 text-xs" />
                                <button type="submit" className="md:col-span-2 h-10 rounded-xl bg-[#122e65] text-white text-xs font-bold flex items-center justify-center gap-2">
                                    <Save size={14} /> Salvar Encargos e BDI
                                </button>
                            </form>
                            <ul className="text-[11px] text-slate-500 list-disc list-inside space-y-0.5">
                                <li>O BDI só incide em serviços contratados (DESP).</li>
                                <li>Recurso próprio (RESP) não recebe BDI sem justificativa explícita.</li>
                                <li>Preço que já inclui encargos ou BDI não recebe nova incidência.</li>
                            </ul>
                        </div>
                    )}

                    {subTab === 'indices' && (
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                            <h3 className="text-sm font-black text-slate-900">Índices de reajuste</h3>
                            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                                O reajuste nunca é aplicado de forma automática: o usuário escolhe o índice na valoração, e ele aparece na memória de cálculo.
                            </div>
                            <form onSubmit={salvarIndice} className="grid grid-cols-1 md:grid-cols-5 gap-2">
                                <input required placeholder="Índice (ex: INCC / IPCA)" value={novoIndice.nome} onChange={(e) => setNovoIndice({ ...novoIndice, nome: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required placeholder="Início (MM/YYYY)" value={novoIndice.periodo_inicio} onChange={(e) => setNovoIndice({ ...novoIndice, periodo_inicio: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required placeholder="Fim (MM/YYYY)" value={novoIndice.periodo_fim} onChange={(e) => setNovoIndice({ ...novoIndice, periodo_fim: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required type="number" step="0.01" placeholder="Variação (%)" value={novoIndice.variacao_percentual} onChange={(e) => setNovoIndice({ ...novoIndice, variacao_percentual: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required placeholder="Fonte" value={novoIndice.fonte} onChange={(e) => setNovoIndice({ ...novoIndice, fonte: e.target.value })} className="h-9 px-3 rounded-xl border border-slate-200 text-xs" />
                                <button type="submit" className="md:col-span-5 h-9 rounded-xl bg-[#122e65] text-white text-xs font-bold">Cadastrar índice</button>
                            </form>
                        </div>
                    )}

                    {subTab === 'servidor' && (
                        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                            <h3 className="text-sm font-black text-slate-900">Custo-hora de servidores (RESP)</h3>
                            <form onSubmit={salvarServidor} className="grid grid-cols-1 md:grid-cols-4 gap-3">
                                <input required value={novoServ.criterio} onChange={(e) => setNovoServ({ ...novoServ, criterio: e.target.value })} className="h-10 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required placeholder="Documento de referência (Portaria)" value={novoServ.documento_referencia} onChange={(e) => setNovoServ({ ...novoServ, documento_referencia: e.target.value })} className="h-10 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input required value={novoServ.tratamento_horas_extras_diarias} onChange={(e) => setNovoServ({ ...novoServ, tratamento_horas_extras_diarias: e.target.value })} className="h-10 px-3 rounded-xl border border-slate-200 text-xs" />
                                <input type="number" step="0.01" placeholder="Valor/hora base (opcional)" value={novoServ.valor_hora_base} onChange={(e) => setNovoServ({ ...novoServ, valor_hora_base: e.target.value })} className="h-10 px-3 rounded-xl border border-slate-200 text-xs" />
                                <button type="submit" className="md:col-span-4 h-10 rounded-xl bg-[#122e65] text-white text-xs font-bold">Salvar critério de servidores</button>
                            </form>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
