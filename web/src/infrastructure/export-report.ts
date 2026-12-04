import type { Report } from "@vigia/contracts";

export async function exportXlsx(report: Report) {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const summary = [
    { Indicador: "Atendimentos registrados", Total: report.total },
    { Indicador: "Com resultado registrado", Total: report.withResult },
    { Indicador: "Aguardando", Total: report.waiting },
    { Indicador: "Em atendimento", Total: report.inProgress },
    { Indicador: "Encaminhamentos enviados", Total: report.referrals },
  ];
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(summary),
    "Resumo",
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(
      report.units.map((u) => ({
        Unidade: u.name,
        Registrados: u.total,
        "Com resultado": u.withResult,
        Encaminhamentos: u.referrals,
      })),
    ),
    "Unidades",
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(
      report.demands.map((d) => ({ Demanda: d.name, Total: d.total })),
    ),
    "Demandas",
  );
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet(
      report.outcomes.map((d) => ({ Resultado: d.name, Total: d.total })),
    ),
    "Resultados",
  );
  XLSX.writeFile(workbook, "VigIA_SUAS_indicadores.xlsx");
}
export async function exportPdf(report: Report) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF();
  let y = 22;
  const add = (text: string, size = 11) => {
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(text, 177) as string[];
    for (const line of lines) {
      if (y > 277) {
        pdf.addPage();
        y = 22;
      }
      pdf.text(line, 16, y);
      y += size === 19 ? 10 : 7;
    }
  };
  add("VigIA SUAS", 19);
  add("Relatório de atendimentos");
  add(
    "Período de registro: " +
      (report.period.from ?? "início do histórico") +
      " até " +
      (report.period.to ?? "hoje"),
  );
  add(
    "Emitido em " +
      new Date().toLocaleString("pt-BR", { timeZone: "America/Recife" }),
  );
  y += 5;
  for (const line of [
    "Atendimentos registrados: " + report.total,
    "Com resultado: " + report.withResult,
    "Encaminhamentos enviados: " + report.referrals,
    "Aguardando: " + report.waiting,
    "Em atendimento: " + report.inProgress,
  ])
    add(line);
  y += 5;
  add("Indicadores por unidade", 14);
  for (const unit of report.units)
    add(
      unit.name +
        " — " +
        unit.total +
        " registrados, " +
        unit.withResult +
        " com resultado, " +
        unit.referrals +
        " encaminhamentos",
    );
  y += 5;
  add("Resultados", 14);
  for (const item of report.outcomes) add(item.name + ": " + item.total);
  y += 5;
  add("Demandas", 14);
  for (const item of report.demands) add(item.name + ": " + item.total);
  pdf.save("VigIA_SUAS_indicadores.pdf");
}
