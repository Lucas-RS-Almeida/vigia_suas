import { useState } from "react";
import { Link } from "react-router-dom";
import { FiPrinter } from "react-icons/fi";
export function TicketActions({ id }: { id: string }) {
  const [format, setFormat] = useState("80mm");
  return <div className="ticket-actions"><select aria-label="Formato da ficha" value={format} onChange={(e) => setFormat(e.target.value)}>
    <option value="a4">Impressora padrão · A4</option><option value="80mm">Térmica · 80 mm</option><option value="58mm">Térmica · 58 mm</option>
  </select><Link className="button" target="_blank" rel="noopener noreferrer" to={`/appointments/${id}/ficha?formato=${format}`}><FiPrinter /> Imprimir ficha</Link></div>;
}
