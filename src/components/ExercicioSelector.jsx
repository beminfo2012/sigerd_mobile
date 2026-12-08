import React, { useState, useRef, useEffect } from 'react';
import { Calendar, ChevronDown, Check, Layers } from 'lucide-react';
import { useExercicio } from '../contexts/ExercicioContext';

const ExercicioSelector = ({ compact = false, allowAll = true, className = '' }) => {
    const { exercicio, setExercicio, availableExercicios, currentDefaultExercicio } = useExercicio();
    const [open, setOpen] = useState(false);
    const containerRef = useRef(null);

    useEffect(() => {
        const handleOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, []);

    const isTodos = exercicio === 'todos';
    const isHistorical = !isTodos && Number(exercicio) !== Number(currentDefaultExercicio);

    const label = isTodos ? 'Todos os anos' : `${exercicio}`;
    const prefix = compact ? '' : 'Exercício: ';

    const handleSelect = (val) => {
        setExercicio(val);
        setOpen(false);
    };

    return (
        <div ref={containerRef} className={`relative ${className}`}>
            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                title="Selecionar exercício anual de referência"
                className={`flex items-center gap-1.5 rounded-lg border transition-all active:scale-95 ${
                    compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-2.5 py-1 text-[11px]'
                } font-bold ${
                    isTodos
                        ? 'bg-sky-500/25 border-sky-300/40 text-sky-100 hover:bg-sky-500/35'
                        : isHistorical
                            ? 'bg-amber-500/25 border-amber-300/40 text-amber-100 hover:bg-amber-500/35'
                            : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                }`}
            >
                {isTodos ? <Layers size={13} className="shrink-0" /> : <Calendar size={13} className="shrink-0" />}
                <span className="whitespace-nowrap">
                    {prefix}
                    <strong className="font-black">{label}</strong>
                </span>
                <ChevronDown size={12} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>

            {open && (
                <div
                    className="absolute right-0 mt-1.5 w-48 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-[6000] animate-in fade-in zoom-in-95 duration-150"
                    role="listbox"
                    aria-label="Exercício Anual"
                >
                    <div className="px-3 py-1 text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Exercício de Referência
                    </div>
                    {availableExercicios.map((year) => {
                        const selected = Number(exercicio) === Number(year);
                        const isCurrent = Number(year) === Number(currentDefaultExercicio);
                        return (
                            <button
                                key={year}
                                type="button"
                                onClick={() => handleSelect(year)}
                                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                                    selected
                                        ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-black'
                                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold'
                                }`}
                            >
                                <span className="flex items-center gap-2">
                                    <Calendar size={13} className={selected ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'} />
                                    <span>{year}</span>
                                    {isCurrent && (
                                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                                            Atual
                                        </span>
                                    )}
                                </span>
                                {selected && <Check size={14} className="text-blue-600 dark:text-blue-400" />}
                            </button>
                        );
                    })}

                    {allowAll && (
                        <>
                            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                            <button
                                type="button"
                                onClick={() => handleSelect('todos')}
                                className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between transition-colors ${
                                    isTodos
                                        ? 'bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 font-black'
                                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold'
                                }`}
                            >
                                <span className="flex items-center gap-2">
                                    <Layers size={13} className={isTodos ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'} />
                                    <span>Todos os anos</span>
                                </span>
                                {isTodos && <Check size={14} className="text-sky-600 dark:text-sky-400" />}
                            </button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

export default ExercicioSelector;
