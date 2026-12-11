import React, { useState, useContext } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Calculator, Database, Layers, Sliders, Award, ArrowLeft } from 'lucide-react';
import { UserContext } from '../../App';
import { useTenant } from '../../contexts/TenantContext';
import { resolverPerfilRefprecos } from '../../services/refprecos/governancaService';
import ValoracaoTab from './components/ValoracaoTab';
import BancoPrecosTab from './components/BancoPrecosTab';
import CatalogoComposicoesTab from './components/CatalogoComposicoesTab';
import ParametrosTecnicosTab from './components/ParametrosTecnicosTab';
import PromocoesTab from './components/PromocoesTab';

export default function RefPrecosPage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const userProfile = useContext(UserContext);
    const { tenant, activeTenantId } = useTenant();
    const perfilEfetivo = resolverPerfilRefprecos(userProfile);

    const initialTab = searchParams.get('tab') || 'valoracao';
    const [activeTab, setActiveTab] = useState(initialTab);
    const [composicaoSelecionada, setComposicaoSelecionada] = useState(null);

    const origemExterna = {
        origem_sistema: searchParams.get('origem_sistema') || 'AVULSA',
        origem_tipo: searchParams.get('origem_tipo') || null,
        origem_id: searchParams.get('origem_id') || null,
        relatorio_id: searchParams.get('relatorio_id') || null,
        item_origem_id: searchParams.get('item_origem_id') || null,
        item_origem_tipo: searchParams.get('item_origem_tipo') || null,
        item_descricao: searchParams.get('item_descricao') || '',
        natureza: searchParams.get('natureza') || null,
        quantidade: searchParams.get('quantidade') || null,
        unidade: searchParams.get('unidade') || null,
        recurso_id: searchParams.get('recurso_id') || '',
        evento_nome: searchParams.get('evento_nome') || null,
        return_to: searchParams.get('return_to') || null,
    };

    const tabs = [
        { id: 'valoracao', label: 'Valoração', icon: Calculator },
        { id: 'banco', label: 'Banco de Preços', icon: Database },
        { id: 'catalogo', label: 'Catálogo de Composições', icon: Layers },
        { id: 'promocoes', label: 'Promoção a Padrão', icon: Award },
        { id: 'parametros', label: 'Parâmetros Técnicos', icon: Sliders },
    ];

    const handleUsarEmValoracao = (comp) => {
        setComposicaoSelecionada(comp);
        setActiveTab('valoracao');
    };

    return (
        <div className="min-h-screen bg-[#f5f7fb] text-slate-900 font-sans">
            {/* Barra superior institucional — Tema Claro */}
            <header className="bg-[#122e65] text-white px-6 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    {origemExterna.origem_sistema === 'REDAP' && (
                        <button
                            type="button"
                            onClick={() => (origemExterna.return_to ? navigate(origemExterna.return_to) : navigate(-1))}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition flex items-center gap-1 text-xs font-bold"
                            title="Voltar ao REDAP"
                        >
                            <ArrowLeft size={16} />
                            <span className="hidden sm:inline">Voltar</span>
                        </button>
                    )}
                    <div>
                        <span className="font-black text-sm tracking-wide">SIGERD</span>
                        <span className="mx-2 text-white/40">›</span>
                        <span className="text-xs font-semibold text-blue-100">
                            Módulo de Referenciais de Preços e Composições de Custos
                        </span>
                    </div>
                </div>
                <div className="text-[11px] font-semibold text-blue-200">
                    {tenant?.nome_curto || tenant?.nome || 'Município'} · Perfil: <span className="uppercase">{perfilEfetivo}</span>
                </div>
            </header>

            {/* Navegação por abas */}
            <div className="bg-white border-b border-slate-200 px-6">
                <div className="max-w-7xl mx-auto flex flex-wrap gap-1 py-2">
                    {tabs.map((t) => {
                        const Icon = t.icon;
                        const active = activeTab === t.id;
                        return (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => setActiveTab(t.id)}
                                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition ${
                                    active
                                        ? 'bg-[#122e65] text-white shadow-sm'
                                        : 'text-slate-600 hover:bg-slate-100'
                                }`}
                            >
                                <Icon size={14} />
                                {t.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Conteúdo principal */}
            <main className="max-w-7xl mx-auto p-6">
                {activeTab === 'valoracao' && (
                    <ValoracaoTab
                        tenantId={activeTenantId}
                        municipioNome={tenant?.nome_curto || tenant?.nome || 'Município'}
                        userProfile={userProfile}
                        perfilEfetivo={perfilEfetivo}
                        composicaoInicial={composicaoSelecionada}
                        origemExterna={origemExterna}
                    />
                )}
                {activeTab === 'banco' && (
                    <BancoPrecosTab
                        tenantId={activeTenantId}
                        userProfile={userProfile}
                        perfilEfetivo={perfilEfetivo}
                    />
                )}
                {activeTab === 'catalogo' && (
                    <CatalogoComposicoesTab
                        tenantId={activeTenantId}
                        userProfile={userProfile}
                        onUsarEmValoracao={handleUsarEmValoracao}
                    />
                )}
                {activeTab === 'promocoes' && (
                    <PromocoesTab
                        userProfile={userProfile}
                        perfilEfetivo={perfilEfetivo}
                    />
                )}
                {activeTab === 'parametros' && (
                    <ParametrosTecnicosTab
                        tenantId={activeTenantId}
                        userProfile={userProfile}
                        perfilEfetivo={perfilEfetivo}
                    />
                )}
            </main>
        </div>
    );
}
