import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { resolveTenantLogos } from '../../utils/reportLogos.js';

function formatBRL(val) {
    const num = Number(val || 0);
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDateBR(iso) {
    if (!iso) return '---';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('pt-BR');
}

/**
 * Gera a Memória de Cálculo obrigatória em PDF para uma valoração.
 * Reaproveita jsPDF + jspdf-autotable e os logos institucionais do SIGERD.
 */
export function gerarMemoriaCalculoPDF({ valoracao, memoria, municipioNome = 'Município', download = true }) {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Cabeçalho institucional
    doc.setFillColor(18, 46, 101);
    doc.rect(0, 0, pageWidth, 26, 'F');

    const { logoDefesaCivilUrl, logoMunicipioUrl } = resolveTenantLogos();
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(7);
    doc.setFont('helvetica', 'bold');
    try {
        if (logoDefesaCivilUrl) {
            doc.addImage(logoDefesaCivilUrl, 'PNG', 12, 4, 18, 18);
        } else {
            doc.text('(Logo Defesa)', 12, 14);
        }
        if (logoMunicipioUrl) {
            doc.addImage(logoMunicipioUrl, 'PNG', pageWidth - 30, 4, 18, 18);
        } else {
            doc.text('(Logo Município)', pageWidth - 12, 14, { align: 'right' });
        }
    } catch {
        // Ignora erro de imagem em ambiente headless/teste
    }

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('MEMÓRIA DE CÁLCULO — VALORAÇÃO DE CUSTOS E DANOS', pageWidth / 2, 11, { align: 'center' });
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`${municipioNome} · Módulo de Referenciais de Preços (SIGERD)`, pageWidth / 2, 18, { align: 'center' });

    let y = 34;

    // Aviso de maturidade (preliminar / estimado vs validado)
    if (valoracao.maturidade !== 'validado') {
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(217, 119, 6);
        doc.rect(14, y, pageWidth - 28, 10, 'FD');
        doc.setTextColor(146, 64, 14);
        doc.setFontSize(8.5);
        doc.setFont('helvetica', 'bold');
        const labelMat =
            valoracao.maturidade === 'preliminar'
                ? 'ESTIMATIVA PRELIMINAR (SEM COMPOSIÇÃO DO CATÁLOGO) — NÃO COMPÕE RELATÓRIO OFICIAL'
                : 'ESTIMADO (AGUARDANDO VALIDAÇÃO TÉCNICA) — NÃO COMPÕE RELATÓRIO OFICIAL';
        doc.text(labelMat, pageWidth / 2, y + 6.5, { align: 'center' });
        y += 14;
    }

    // Metadados da Valoração
    doc.setTextColor(15, 23, 42);
    autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
        head: [['Identificação do Registro', 'Detalhes']],
        body: [
            ['Natureza do Lançamento', `${valoracao.natureza} (${valoracao.maturidade?.toUpperCase() || 'ESTIMADO'})`],
            ['Evento / Descrição', valoracao.evento_nome || valoracao.descricao || '---'],
            ['Referência Externa', `${valoracao.origem_sistema || 'AVULSA'} · ${valoracao.origem_tipo || '-'} · ${valoracao.origem_id || '-'}`],
            ['Composição / Versão', valoracao.composicao_codigo ? `${valoracao.composicao_codigo} (v${valoracao.composicao_versao || 1})` : 'Estimativa preliminar (sem composição)'],
            ['Documento Comprobatório', valoracao.documento_comprobatorio || '---'],
            ['Responsável Lançamento', `${valoracao.criado_por_nome || '---'} em ${formatDateBR(valoracao.created_at)}`],
            ['Validação Técnica', valoracao.validado_por_nome ? `${valoracao.validado_por_nome} em ${formatDateBR(valoracao.validado_em)}` : 'Pendente de validação humana'],
        ],
    });

    y = doc.lastAutoTable.finalY + 6;

    // Caso Estimativa Preliminar
    if (memoria?.estimativa_preliminar) {
        autoTable(doc, {
            startY: y,
            theme: 'grid',
            styles: { fontSize: 8.5, cellPadding: 2.5 },
            headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255] },
            head: [['Estimativa Preliminar — Metodologia e Justificativa']],
            body: [
                [`Metodologia: ${memoria.estimativa_preliminar.metodologia}`],
                [`Quantitativos informados: ${memoria.estimativa_preliminar.quantitativos_texto || '---'}`],
                [`Justificativa: ${memoria.estimativa_preliminar.justificativa}`],
            ],
        });
        y = doc.lastAutoTable.finalY + 6;
    }

    // Tabela de Insumos e Cálculos
    if (memoria?.linhas && memoria.linhas.length > 0) {
        autoTable(doc, {
            startY: y,
            theme: 'striped',
            styles: { fontSize: 8, cellPadding: 2.2 },
            headStyles: { fillColor: [18, 46, 101], textColor: [255, 255, 255] },
            head: [['Insumo / Item', 'Fonte / Comp.', 'Qtd.', 'Unid.', 'Preço Unit.', 'BDI %', 'Subtotal']],
            body: memoria.linhas.map((l) => [
                l.item + (l.vinculado_nao_somado ? ' [VINCULADO]' : ''),
                `${l.fonte} (${l.competencia})`,
                l.quantidade,
                l.unidade,
                formatBRL(l.preco_unitario),
                `${l.bdi_aplicado || '0.00'}%`,
                formatBRL(l.subtotal),
            ]),
        });
        y = doc.lastAutoTable.finalY + 6;
    }

    // Parâmetros Aplicados + Total
    const params = memoria?.parametros_aplicados || {};
    autoTable(doc, {
        startY: y,
        theme: 'grid',
        styles: { fontSize: 8.5, cellPadding: 2.5 },
        body: [
            ['Empolamento aplicado', params.empolamento || 'Não aplicável'],
            ['Regime de encargos / BDI', `${params.regime_encargos || 'Não informado'} · BDI ${params.bdi_percentual || '0.00'}%`],
            ['Reajuste explícito', params.reajuste ? `${params.reajuste.nome} (${params.reajuste.periodo}) · ${params.reajuste.variacao_percentual}% · Fonte: ${params.reajuste.fonte}` : 'Nenhum reajuste aplicado'],
            ['TOTAL DA VALORAÇÃO (' + valoracao.natureza + ')', formatBRL(memoria?.total ?? valoracao.valor_total)],
        ],
    });

    if (download) {
        const fileName = `Memoria_Calculo_${valoracao.natureza}_${valoracao.composicao_codigo || 'PRELIMINAR'}.pdf`;
        doc.save(fileName);
    }

    return doc;
}
