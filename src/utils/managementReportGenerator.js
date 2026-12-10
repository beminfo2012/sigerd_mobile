import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { resolveTenantLogos, resolveTenantHeaderInfo } from './reportLogos';

export const generateManagementReport = async (stats, timeframe, userProfile) => {
    console.log("Iniciando geração de relatório...", { stats, timeframe });
    try {
        const doc = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4'
        });

        const primaryColor = [30, 58, 138]; // Darker blue for higher fidelity
        const secondaryColor = [249, 115, 22]; // Orange
        const accentColor = [220, 38, 38]; // Red for interdictions
        const textColor = [30, 41, 59];

        // Helper: Header
        const drawHeader = () => {
            doc.setFillColor(...primaryColor);
            doc.rect(0, 0, 210, 45, 'F');

            const { logoDefesaCivilUrl, logoMunicipioUrl } = resolveTenantLogos();
            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            try {
                if (logoDefesaCivilUrl) {
                    doc.addImage(logoDefesaCivilUrl, 'PNG', 10, 8, 28, 28);
                } else {
                    doc.text('(Logo Defesa)', 10, 22);
                }
                if (logoMunicipioUrl) {
                    doc.addImage(logoMunicipioUrl, 'PNG', 172, 8, 28, 28);
                } else {
                    doc.text('(Logo Município)', 200, 22, { align: 'right' });
                }
            } catch (e) {
                console.error('Erro ao adicionar logo ao report:', e);
            }

            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(22);
            doc.text('BALANÇO DE GESTÃO ESTRATÉGICA', 105, 20, { align: 'center' });

            const { municipioUf, orgaoNome } = resolveTenantHeaderInfo();
            doc.setFontSize(10);
            doc.setFont('helvetica', 'normal');
            doc.text(`${orgaoNome.toUpperCase()} - ${municipioUf.toUpperCase()}`, 115, 30, { align: 'center' });
            doc.text(`SISTEMA SIGERD MOBILE - RELATÓRIO EXECUTIVO ESTRATÉGICO`, 115, 35, { align: 'center' });
        };

        // 1. Cover / Executive Summary
        drawHeader();

        doc.setTextColor(...textColor);
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text('1. SUMÁRIO EXECUTIVO', 20, 60);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        const summaryText = `Este documento consolida as atividades operacionais (Vistorias e Ocorrências), impactos sociais e medidas preventivas da Defesa Civil no período: ${timeframe.toUpperCase()}. \n\nA análise foca na severidade dos riscos mapeados, na eficácia das medidas de interdição e na ASSIST. HUMANITÁRIA prestada para garantir a segurança da população em áreas de vulnerabilidade, contabilizando danos humanos e materiais reais.`;
        const splitSummary = doc.splitTextToSize(summaryText, 170);
        doc.text(splitSummary, 20, 70);

        // 2. Main Indicators Grid
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(20, 100, 80, 45, 5, 5, 'F');
        doc.roundedRect(110, 100, 80, 45, 5, 5, 'F');

        doc.setTextColor(...primaryColor);
        doc.setFontSize(28);
        doc.setFont('helvetica', 'bold');
        doc.text(`${stats.total}`, 60, 122, { align: 'center' });
        doc.setTextColor(5, 150, 105); // Green for assist
        doc.text(`${Math.round(stats.familiesAfected)}`, 150, 122, { align: 'center' });

        doc.setTextColor(...textColor);
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.text(`DEMANDAS TOTAIS (${stats.vistoriasCount} Vit / ${stats.ocorrenciasCount} Ocor)`, 60, 132, { align: 'center' });
        doc.text('CIDADÃOS IMPACTADOS', 150, 132, { align: 'center' });

        // 3. Humanitarian & Interdictions Section
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...primaryColor);
        doc.text('2. IMPACTO E MEDIDAS RESTRITIVAS', 20, 165);

        const impactTableData = [
            ['Interdições Realizadas (Atos Legais)', stats.interdicoes, 'Medidas de proteção à vida'],
            ['Vítimas Fatais (Óbitos)', stats.mortos, stats.mortos > 0 ? 'CRÍTICO: Perda de vida' : 'Sem vítimas fatais'],
            ['Feridos / Enfermos', stats.feridos, 'Necessidade de cuidados médicos'],
            ['Desabrigados (Em Abrigos Públicos)', stats.desabrigados, 'Assistência em abrigos oficiais'],
            ['Desalojados (Casa de Parentes)', stats.desalojados, 'Remoção temporária preventiva']
        ];

        autoTable(doc, {
            startY: 175,
            head: [['Indicador Operacional', 'Total', 'Status / Contexto']],
            body: impactTableData,
            theme: 'striped',
            headStyles: { fillColor: primaryColor },
            styles: { fontSize: 10 },
            margin: { left: 20, right: 20 }
        });

        // 4. Risk Profile Table
        const lastY1 = doc.lastAutoTable.finalY || 165;
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...primaryColor);
        doc.text('3. PERFIL DE SEVERIDADE', 20, lastY1 + 15);

        const totalRisks = stats.riskChart.reduce((acc, curr) => acc + curr.value, 0);
        const riskData = stats.riskChart.map(r => [
            r.name,
            r.value,
            totalRisks > 0 ? `${Math.round((r.value / totalRisks) * 100)}%` : '0%'
        ]);

        autoTable(doc, {
            startY: lastY1 + 22,
            head: [['Nível de Risco', 'Ocorrências', 'Representatividade']],
            body: riskData,
            theme: 'grid',
            headStyles: { fillColor: [185, 28, 28] }, // Red for risks
            margin: { left: 20, right: 20 }
        });

        // 5. Tipology Breakdown
        const lastY2 = doc.lastAutoTable.finalY || 200;
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text('4. DISTRIBUIÇÃO POR TIPOLOGIA', 20, lastY2 + 15);

        const categoryData = stats.categoryChart.map(c => [
            c.name,
            c.value,
            stats.total > 0 ? `${Math.round((c.value / stats.total) * 100)}%` : '0%'
        ]);

        autoTable(doc, {
            startY: lastY2 + 22,
            head: [['Tipologia de Risco', 'Total', '%']],
            body: categoryData,
            theme: 'striped',
            headStyles: { fillColor: [79, 70, 229] }, // Indigo
            margin: { left: 20, right: 20 }
        });

        // 6. Monthly Trend
        const lastY3 = doc.lastAutoTable.finalY || 240;
        if (lastY3 > 240) doc.addPage();
        const trendY = lastY3 > 240 ? 30 : lastY3 + 15;

        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text('5. TENDÊNCIA DE ATUAÇÃO (MENSAL)', 20, trendY);

        const trendData = stats.trendChart.map(t => [t.name, t.value]);

        autoTable(doc, {
            startY: trendY + 7,
            head: [['Mês/Período', 'Volume de Demandas (Vit + Ocor)']],
            body: trendData,
            theme: 'grid',
            headStyles: { fillColor: [30, 41, 59] },
            margin: { left: 20, right: 20 }
        });

        // 7. Footnote
        const finalY = doc.lastAutoTable.finalY || 260;
        doc.setFontSize(9);
        doc.setTextColor(150, 150, 150);
        doc.text(`Gerado via SIGERD MOBILE Intelligence em ${new Date().toLocaleString('pt-BR')}`, 105, 285, { align: 'center' });
        doc.text(`Responsável Institucional: ${userProfile?.full_name || 'Usuário do Sistema'}`, 105, 290, { align: 'center' });
        doc.setFont('helvetica', 'bold');
        doc.text('Relatório para fins de Gestão e Tomada de Decisão Estratégica', 105, 290, { align: 'center' });

        // Save
        doc.save(`Relatorio_Gestao_Estrategica_${timeframe}_${new Date().getTime()}.pdf`);
    } catch (error) {
        console.error("Erro detalhado na geração do PDF:", error);
        alert("Erro ao gerar PDF: " + error.message);
    }
};
