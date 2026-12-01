import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { 
    Save, ArrowLeft, User, Phone, MapPin, 
    Briefcase, Shield, CheckSquare, Plus, Trash2, Calendar
} from 'lucide-react';
import { getVoluntarioById, saveVoluntario, getAreasAtuacao, getProgramasVoluntariado } from '../../services/voluntariosService';
import { useToast } from '../../components/ToastNotification';
import { useLocalidades } from '../../hooks/useLocalidades';
import SearchableSelect from '../../components/SearchableSelect';
import AreaAtuacaoModal from './AreaAtuacaoModal';

// Helper masks
const applyCpfMask = (value) => {
    return value
        .replace(/\D/g, '')
        .replace(/(\d{3})(\d)/, '$1.$2')
        .replace(/(\d{3})(\d)/, '$1.$2')
        .replace(/(\d{3})(\d{1,2})/, '$1-$2')
        .replace(/(-\d{2})\d+?$/, '$1');
};

const applyPhoneMask = (value) => {
    let r = value.replace(/\D/g, "");
    if (r.length > 11) {
        r = r.replace(/^(\d\d)(\d{5})(\d{4}).*/, "($1) $2-$3");
    } else if (r.length > 5) {
        r = r.replace(/^(\d\d)(\d{4,5})(\d{0,4}).*/, "($1) $2-$3");
    } else if (r.length > 2) {
        r = r.replace(/^(\d\d)(\d{0,5})/, "($1) $2");
    } else {
        r = r.replace(/^(\d*)/, "($1");
    }
    return r;
};

const VoluntarioForm = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { toast } = useToast();
    const [searchParams] = useSearchParams();
    const { bairrosRows: bairrosDataRaw } = useLocalidades();

    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [isAreaModalOpen, setIsAreaModalOpen] = useState(false);
    
    // Form States
    const [voluntario, setVoluntario] = useState({
        nome_completo: '',
        cpf: '',
        rg: '',
        data_nascimento: '',
        telefone: '',
        email: '',
        contato_emergencia: '',
        endereco: '',
        bairro: '',
        vinculo: 'Independente',
        veiculo_proprio: '',
        equipamentos_proprios: '',
        restricoes: '',
        status: 'ativo',
        programa_id: ''
    });

    const [areasDisponiveis, setAreasDisponiveis] = useState([]);
    const [programasDisponiveis, setProgramasDisponiveis] = useState([]);
    const [areasSelecionadas, setAreasSelecionadas] = useState([]); // [{ area_id, nivel_experiencia }]
    
    const [disponibilidade, setDisponibilidade] = useState({
        dias_semana: [],
        periodo: 'Integral',
        raio_atuacao: 'Município',
        status_tempo_real: 'disponível'
    });

    useEffect(() => {
        loadData();
    }, [id]);

    const loadData = async () => {
        setLoading(true);
        try {
            // Load Taxonomies
            const [areas, programas] = await Promise.all([
                getAreasAtuacao(),
                getProgramasVoluntariado()
            ]);
            setAreasDisponiveis(areas);
            setProgramasDisponiveis(programas);

            if (id) {
                // Edit mode
                const data = await getVoluntarioById(id);
                if (data) {
                    setVoluntario({
                        id: data.id,
                        nome_completo: data.nome_completo || '',
                        cpf: data.cpf || '',
                        rg: data.rg || '',
                        data_nascimento: data.data_nascimento || '',
                        telefone: data.telefone || '',
                        email: data.email || '',
                        contato_emergencia: data.contato_emergencia || '',
                        endereco: data.endereco || '',
                        bairro: data.bairro || '',
                        vinculo: data.vinculo || 'Independente',
                        veiculo_proprio: data.veiculo_proprio || '',
                        equipamentos_proprios: data.equipamentos_proprios || '',
                        restricoes: data.restricoes || '',
                        status: data.status || 'ativo',
                        programa_id: data.programa_id || ''
                    });

                    if (data.voluntario_area) {
                        setAreasSelecionadas(data.voluntario_area.map(va => ({
                            area_id: va.areas_atuacao.id,
                            nivel_experiencia: va.nivel_experiencia
                        })));
                    }

                    if (data.disponibilidade && data.disponibilidade.length > 0) {
                        const disp = data.disponibilidade[0];
                        setDisponibilidade({
                            dias_semana: disp.dias_semana || [],
                            periodo: disp.periodo || 'Integral',
                            raio_atuacao: disp.raio_atuacao || 'Município',
                            status_tempo_real: disp.status_tempo_real || 'disponível'
                        });
                    }
                }
            } else {
                const urlProg = searchParams.get('programa');
                if (urlProg && urlProg !== 'geral') {
                    setVoluntario(prev => ({ ...prev, programa_id: urlProg }));
                }
            }
        } catch (error) {
            toast.error('Erro ao carregar os dados.');
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (!voluntario.nome_completo || !voluntario.telefone) {
            toast.error('Nome e Telefone são obrigatórios.');
            return;
        }

        setSaving(true);
        try {
            await saveVoluntario(voluntario, areasSelecionadas, disponibilidade);
            toast.success('Cadastro salvo com sucesso!');
            navigate('/voluntarios/lista');
        } catch (error) {
            toast.error('Erro ao salvar cadastro. Verifique os dados e tente novamente.');
        } finally {
            setSaving(false);
        }
    };

    const handleAddAreasFromModal = (selectedAreas) => {
        const newAreas = selectedAreas.map(a => ({
            area_id: a.id,
            nivel_experiencia: ''
        }));
        setAreasSelecionadas([...areasSelecionadas, ...newAreas]);
    };

    const handleAreaCreated = (newArea) => {
        setAreasDisponiveis([...areasDisponiveis, newArea].sort((a, b) => a.nome.localeCompare(b.nome)));
    };

    const updateArea = (index, field, value) => {
        const newAreas = [...areasSelecionadas];
        newAreas[index][field] = value;
        setAreasSelecionadas(newAreas);
    };

    const removeArea = (index) => {
        setAreasSelecionadas(areasSelecionadas.filter((_, i) => i !== index));
    };

    const toggleDiaSemana = (dia) => {
        if (disponibilidade.dias_semana.includes(dia)) {
            setDisponibilidade({ ...disponibilidade, dias_semana: disponibilidade.dias_semana.filter(d => d !== dia) });
        } else {
            setDisponibilidade({ ...disponibilidade, dias_semana: [...disponibilidade.dias_semana, dia] });
        }
    };

    const marcarTodosDias = () => {
        setDisponibilidade({ ...disponibilidade, dias_semana: ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'] });
    };

    const limparTodosDias = () => {
        setDisponibilidade({ ...disponibilidade, dias_semana: [] });
    };

    if (loading) {
        return <div className="flex justify-center p-12"><div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin"></div></div>;
    }

    return (
        <div className="bg-slate-50 dark:bg-slate-950 min-h-screen pb-24 transition-colors">
            {/* Cabeçalho */}
            <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 h-16 flex items-center justify-between sticky top-0 z-20">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate(-1)} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors text-slate-600 dark:text-slate-400">
                        <ArrowLeft size={20} />
                    </button>
                    <div>
                        <h1 className="text-base font-black text-slate-800 dark:text-white leading-tight tracking-tight">
                            {id ? 'Editar Voluntário' : 'Novo Voluntário'}
                        </h1>
                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                            Ficha de Cadastro
                        </p>
                    </div>
                </div>
                
                <button
                    onClick={handleSave}
                    disabled={saving}
                    className="bg-blue-600 dark:bg-blue-500 text-white px-5 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-blue-100 dark:shadow-blue-900/20 active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50"
                >
                    <Save size={14} /> {saving ? 'Salvando...' : 'Salvar Cadastro'}
                </button>
            </header>

            <main className="p-4 max-w-7xl mx-auto space-y-6 mt-4">
                {/* Dados Pessoais */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 p-8 shadow-sm border border-slate-200 dark:border-slate-800 space-y-6">
                    <h2 className="text-sm font-black text-slate-700 dark:text-slate-300 uppercase tracking-widest flex items-center gap-2 mb-4">
                        <User size={18} className="text-blue-500" /> 1. Dados Pessoais
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <div className="space-y-1.5 md:col-span-2">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Nome Completo *</label>
                            <input 
                                type="text"
                                value={voluntario.nome_completo}
                                onChange={(e) => setVoluntario({...voluntario, nome_completo: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                                required
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">CPF</label>
                            <input 
                                type="text"
                                value={voluntario.cpf}
                                onChange={(e) => setVoluntario({...voluntario, cpf: applyCpfMask(e.target.value)})}
                                maxLength={14}
                                placeholder="000.000.000-00"
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Data de Nascimento</label>
                            <input 
                                type="date"
                                value={voluntario.data_nascimento}
                                onChange={(e) => setVoluntario({...voluntario, data_nascimento: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200 uppercase"
                            />
                        </div>
                    </div>
                </div>

                {/* Contato e Endereço */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 p-8 shadow-sm border border-slate-200 dark:border-slate-800 space-y-6">
                    <h2 className="text-sm font-black text-slate-700 dark:text-slate-300 uppercase tracking-widest flex items-center gap-2 mb-4">
                        <Phone size={18} className="text-emerald-500" /> 2. Contato e Localização
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Telefone / WhatsApp *</label>
                            <input 
                                type="text"
                                value={voluntario.telefone}
                                onChange={(e) => setVoluntario({...voluntario, telefone: applyPhoneMask(e.target.value)})}
                                maxLength={15}
                                placeholder="(00) 00000-0000"
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                                required
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">E-mail</label>
                            <input 
                                type="email"
                                value={voluntario.email}
                                onChange={(e) => setVoluntario({...voluntario, email: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            />
                        </div>
                        <div className="space-y-1.5 md:col-span-2">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Contato de Emergência</label>
                            <input 
                                type="text"
                                placeholder="Nome e Telefone de quem avisar"
                                value={voluntario.contato_emergencia}
                                onChange={(e) => setVoluntario({...voluntario, contato_emergencia: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            />
                        </div>
                        <div className="space-y-1.5 md:col-span-2">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Endereço Completo</label>
                            <input 
                                type="text"
                                value={voluntario.endereco}
                                onChange={(e) => setVoluntario({...voluntario, endereco: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Bairro</label>
                            <SearchableSelect
                                value={voluntario.bairro}
                                onChange={(val) => setVoluntario({ ...voluntario, bairro: val })}
                                options={bairrosDataRaw.map(b => b.nome).sort()}
                                placeholder="Selecione o Bairro"
                                className="w-full bg-slate-50 dark:bg-slate-950"
                            />
                        </div>
                    </div>
                </div>

                {/* Habilidades e Especialidades */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 p-8 shadow-sm border border-slate-200 dark:border-slate-800 space-y-6">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-black text-slate-700 dark:text-slate-300 uppercase tracking-widest flex items-center gap-2">
                            <Briefcase size={18} className="text-purple-500" /> 3. Áreas de Atuação
                        </h2>
                        <button 
                            type="button"
                            onClick={() => setIsAreaModalOpen(true)}
                            className="bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase flex items-center gap-1 hover:bg-purple-200 dark:hover:bg-purple-900/50 transition-colors"
                        >
                            <Plus size={12} /> Adicionar Área
                        </button>
                    </div>

                    {areasSelecionadas.length === 0 ? (
                        <div className="text-center p-6 bg-slate-50 dark:bg-slate-950 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                            <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">Nenhuma área selecionada. Clique em "Adicionar Área" para inserir especialidades.</p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {areasSelecionadas.map((area, index) => {
                                const areaInfo = areasDisponiveis.find(a => a.id === area.area_id);
                                return (
                                    <div key={index} className="flex flex-col md:flex-row gap-3 items-center bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl border border-slate-100 dark:border-slate-800">
                                        {/* Nome da área — somente leitura, não é mais um select */}
                                        <div className="flex-1 w-full flex items-center gap-2 px-3 py-2.5 bg-purple-50 dark:bg-purple-900/20 border-2 border-purple-100 dark:border-purple-800/50 rounded-xl">
                                            <Briefcase size={14} className="text-purple-500 shrink-0" />
                                            <span className="text-sm font-black text-purple-700 dark:text-purple-400 truncate">
                                                {areaInfo?.nome || 'Área desconhecida'}
                                            </span>
                                        </div>
                                        {/* Nível de experiência — opção vazia por padrão */}
                                        <div className="w-full md:w-52">
                                            <select
                                                value={area.nivel_experiencia}
                                                onChange={(e) => updateArea(index, 'nivel_experiencia', e.target.value)}
                                                required
                                                className={`w-full px-3 py-2.5 bg-white dark:bg-slate-900 border-2 rounded-xl outline-none focus:border-purple-500 font-bold text-sm transition-colors ${
                                                    !area.nivel_experiencia
                                                        ? 'border-amber-400 text-slate-400 dark:text-slate-500'
                                                        : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                                                }`}
                                            >
                                                <option value="">Selecione o nível...</option>
                                                <option value="básico">Básico</option>
                                                <option value="intermediário">Intermediário</option>
                                                <option value="avançado">Avançado</option>
                                                <option value="profissional habilitado">Profissional Habilitado</option>
                                            </select>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => removeArea(index)}
                                            className="p-2.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors shrink-0"
                                        >
                                            <Trash2 size={18} />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Disponibilidade */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 p-8 shadow-sm border border-slate-200 dark:border-slate-800 space-y-6">
                    <h2 className="text-sm font-black text-slate-700 dark:text-slate-300 uppercase tracking-widest flex items-center gap-2 mb-4">
                        <Calendar size={18} className="text-amber-500" /> 4. Disponibilidade e Escala
                    </h2>

                    <div className="space-y-4">
                        <div className="space-y-2">
                            <div className="flex items-center justify-between">
                                <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Dias da Semana Disponíveis</label>
                                <div className="flex items-center gap-2">
                                    <button type="button" onClick={marcarTodosDias} className="text-[10px] font-bold text-amber-600 hover:text-amber-700 uppercase tracking-widest transition-colors">Marcar Todos</button>
                                    <span className="text-slate-300">|</span>
                                    <button type="button" onClick={limparTodosDias} className="text-[10px] font-bold text-slate-500 hover:text-slate-700 uppercase tracking-widest transition-colors">Limpar</button>
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'].map(dia => {
                                    const isSelected = disponibilidade.dias_semana.includes(dia);
                                    return (
                                        <button
                                            key={dia}
                                            type="button"
                                            onClick={() => toggleDiaSemana(dia)}
                                            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border-2 ${
                                                isSelected 
                                                ? 'bg-amber-100 border-amber-300 text-amber-700 dark:bg-amber-900/30 dark:border-amber-700 dark:text-amber-400' 
                                                : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-400'
                                            }`}
                                        >
                                            {dia}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-4">
                            <div className="space-y-1.5">
                                <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Período Preferencial</label>
                                <select 
                                    value={disponibilidade.periodo}
                                    onChange={(e) => setDisponibilidade({...disponibilidade, periodo: e.target.value})}
                                    className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-amber-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                                >
                                    <option value="Integral">Integral</option>
                                    <option value="Manhã">Manhã</option>
                                    <option value="Tarde">Tarde</option>
                                    <option value="Noite">Noite</option>
                                </select>
                            </div>
                            <div className="space-y-1.5">
                                <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Raio de Atuação</label>
                                <select 
                                    value={disponibilidade.raio_atuacao}
                                    onChange={(e) => setDisponibilidade({...disponibilidade, raio_atuacao: e.target.value})}
                                    className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-amber-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                                >
                                    <option value="Bairro">Apenas no próprio Bairro</option>
                                    <option value="Município">Em todo o Município</option>
                                    <option value="Região">Na Região</option>
                                    <option value="Municípios Vizinhos">Em Municípios Vizinhos</option>
                                </select>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Logística e Outros */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 p-8 shadow-sm border border-slate-200 dark:border-slate-800 space-y-6">
                    <h2 className="text-sm font-black text-slate-700 dark:text-slate-300 uppercase tracking-widest flex items-center gap-2 mb-4">
                        <CheckSquare size={18} className="text-slate-500" /> 5. Informações Complementares
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <div className="space-y-1.5 md:col-span-2">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Programa de Voluntariado</label>
                            <select 
                                value={voluntario.programa_id || ''}
                                onChange={(e) => setVoluntario({...voluntario, programa_id: e.target.value || null})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            >
                                <option value="">Geral (Sem vínculo específico)</option>
                                {programasDisponiveis.map(p => (
                                    <option key={p.id} value={p.id}>{p.nome}</option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Vínculo</label>
                            <select 
                                value={voluntario.vinculo}
                                onChange={(e) => setVoluntario({...voluntario, vinculo: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            >
                                <option value="Independente">Independente</option>
                                <option value="NUPDEC">Membro de NUPDEC</option>
                                <option value="Servidor Público">Servidor Público</option>
                                <option value="Profissional Liberal">Profissional Liberal</option>
                                <option value="Entidade Parceira (ONG/Igreja)">Entidade Parceira</option>
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Status do Cadastro</label>
                            <select 
                                value={voluntario.status}
                                onChange={(e) => setVoluntario({...voluntario, status: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            >
                                <option value="ativo">Ativo (Pronto para atuar)</option>
                                <option value="em análise">Em Análise</option>
                                <option value="inativo">Inativo Temporariamente</option>
                                <option value="suspenso">Suspenso</option>
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Veículo Próprio?</label>
                            <input 
                                type="text"
                                placeholder="Ex: Sim (Moto), Sim (Caminhonete), Não"
                                value={voluntario.veiculo_proprio}
                                onChange={(e) => setVoluntario({...voluntario, veiculo_proprio: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Equipamentos Próprios?</label>
                            <input 
                                type="text"
                                placeholder="Ex: EPIs, Motosserra, Drone..."
                                value={voluntario.equipamentos_proprios}
                                onChange={(e) => setVoluntario({...voluntario, equipamentos_proprios: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-bold text-sm text-slate-800 dark:text-slate-200"
                            />
                        </div>
                        <div className="space-y-1.5 md:col-span-2">
                            <label className="text-xs font-black tracking-wider text-slate-500 dark:text-slate-400 uppercase">Restrições ou Alergias</label>
                            <textarea 
                                rows={2}
                                placeholder="Não atua em altura, alergia a picada de abelha, etc."
                                value={voluntario.restricoes}
                                onChange={(e) => setVoluntario({...voluntario, restricoes: e.target.value})}
                                className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950 border-2 border-slate-100 dark:border-slate-800 rounded-xl outline-none focus:border-blue-500 transition-colors font-medium text-sm text-slate-800 dark:text-slate-200 resize-y"
                            />
                        </div>
                    </div>
                </div>

            </main>

            {/* Modal de Áreas de Atuação */}
            <AreaAtuacaoModal
                isOpen={isAreaModalOpen}
                onClose={() => setIsAreaModalOpen(false)}
                areasDisponiveis={areasDisponiveis}
                areasSelecionadas={areasSelecionadas}
                onConfirm={handleAddAreasFromModal}
                onAreaCreated={handleAreaCreated}
            />
        </div>
    );
};

export default VoluntarioForm;
