// Requisições à API Quality por minuto, hora, dia, semana ou mês (migration 284, D49).
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { serieUsoQuality } from '../../services/qualityUsoService';
import { GRAOS, rotuloPeriodo } from '../../utils/qualityGraos';

// Cores conferidas nos temas claro e escuro (contraste e daltonismo)
const SERIES = [
  { campo: 'aceitas', nome: 'Aceitas', cor: '#00917f' },
  { campo: 'erros', nome: 'Outros erros', cor: '#c98500' },
  { campo: 'recusadas', nome: 'Recusadas (403)', cor: '#d03b3b' },
];
const num = (v) => Number(v || 0).toLocaleString('pt-BR');

export default function GraficoUsoQuality({ redeId, versao }) {
  const [grao, setGrao] = useState('hora');
  const [serie, setSerie] = useState(null); // { chave, pontos }
  const [erro, setErro] = useState('');
  const chave = `${grao}|${redeId}|${versao}`;
  const carregando = serie?.chave !== chave && !erro;

  useEffect(() => {
    let vivo = true;
    serieUsoQuality({ grao, redeId })
      .then((linhas) => {
        if (!vivo) return;
        setErro('');
        setSerie({ chave, grao, pontos: linhas.map((l) => ({ ...l, aceitas: l.consultas - l.recusadas - l.erros })) });
      })
      .catch((e) => { if (vivo) setErro(e.message || 'Falha ao carregar o gráfico.'); });
    return () => { vivo = false; };
  }, [grao, redeId, chave]);

  const pontos = serie?.pontos || [];
  const total = pontos.reduce((t, p) => t + p.consultas, 0);
  const visto = GRAOS.find((g) => g.id === (serie?.grao || grao));

  return (
    <section className="rounded-xl border border-gray-200/60 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="min-w-[200px] flex-1">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            Requisições por {visto.nome} {carregando && <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" />}
          </h3>
          <p className="text-[11.5px] text-gray-500">{visto.alcance}{serie && ` · ${num(total)} no total`}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-gray-100 p-1">
          {GRAOS.map((g) => (
            <button key={g.id} type="button" aria-pressed={grao === g.id} onClick={() => { setErro(''); setGrao(g.id); }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${grao === g.id ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>
              {g.rotulo}
            </button>
          ))}
        </div>
      </div>

      {erro ? <p className="py-10 text-center text-sm text-red-600">{erro}</p> : (
        <>
          <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-gray-600">
            {SERIES.map((s) => (
              <li key={s.campo} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.cor }} /> {s.nome}
              </li>
            ))}
          </ul>
          <div className="relative h-[260px]">
            {serie && total === 0 && (
              <p className="absolute inset-0 z-10 flex items-center justify-center text-sm text-gray-400">Nenhuma requisição registrada no período.</p>
            )}
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={pontos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap={2}>
                <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.25} />
                <XAxis dataKey="inicio" tickFormatter={(v) => rotuloPeriodo(v, visto.id)} tick={{ fontSize: 11, fill: '#7c8798' }}
                  tickLine={false} axisLine={false} minTickGap={16} />
                <YAxis allowDecimals={false} tickFormatter={num} tick={{ fontSize: 11, fill: '#7c8798' }} tickLine={false} axisLine={false} width={48} />
                <Tooltip cursor={{ fill: '#94a3b8', fillOpacity: 0.12 }} content={<Dica grao={visto.id} />} />
                {SERIES.map((s) => <Bar key={s.campo} dataKey={s.campo} stackId="a" fill={s.cor} maxBarSize={24} shape={<Segmento />} isAnimationActive={false} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-2 text-[12px] text-gray-600">
            <summary className="cursor-pointer text-gray-500 hover:text-gray-800">Ver os números</summary>
            <div className="mt-2 max-h-[260px] overflow-auto">
              <table className="w-full tabular-nums">
                <thead className="text-[11px] text-gray-500">
                  <tr>{['Início', 'Total', ...SERIES.map((s) => s.nome)].map((t, i) => <th key={t} className={`px-2 py-1 font-medium ${i ? 'text-right' : 'text-left'}`}>{t}</th>)}</tr>
                </thead>
                <tbody>
                  {[...pontos].reverse().map((p) => (
                    <tr key={p.inicio} className="border-t border-gray-100">
                      <td className="px-2 py-1">{rotuloPeriodo(p.inicio, visto.id, true)}</td>
                      <td className="px-2 py-1 text-right font-medium">{num(p.consultas)}</td>
                      {SERIES.map((s) => <td key={s.campo} className="px-2 py-1 text-right">{num(p[s.campo])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

// 2px de respiro entre os segmentos empilhados
function Segmento({ x, y, width, height, fill }) {
  return height > 0 ? <rect x={x} y={y} width={width} height={Math.max(1, height - 2)} fill={fill} /> : null;
}

function Dica({ active, payload, grao }) {
  const p = active && payload?.[0]?.payload;
  if (!p) return null;
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-[12px] text-gray-700 shadow-md">
      <p className="mb-1 font-medium text-gray-900">{rotuloPeriodo(p.inicio, grao, true)}</p>
      <p className="font-semibold tabular-nums">{num(p.consultas)} requisições</p>
      {SERIES.map((s) => (
        <p key={s.campo} className="flex items-center gap-1.5 tabular-nums">
          <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: s.cor }} /> {s.nome}: {num(p[s.campo])}
        </p>
      ))}
    </div>
  );
}
