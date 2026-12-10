// Conversa de uma pendência (CCI ↔ cliente) em balões. Usada na tela do admin,
// na página do cliente e no modal de abertura do app.
//   lado: 'admin' | 'cliente' — de quem são os balões da direita (azuis).

import { fmtDataHora } from '../../services/pendenciasService';

export default function ConversaPendencia({ respostas, lado = 'cliente', vazio = null, className = '' }) {
  if (!respostas?.length) {
    return vazio ? <p className="texto-leitura-meta text-center text-gray-400 py-6">{vazio}</p> : null;
  }
  return (
    <div className={`space-y-2.5 ${className}`}>
      {respostas.map(r => {
        const meu = r.autor_tipo === lado;
        const nome = r.autor_nome || (r.autor_tipo === 'admin' ? 'CCI' : 'Cliente');
        return (
          <div key={r.id} className={`flex ${meu ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[82%] rounded-2xl px-3 py-2 ${
              meu ? 'bg-blue-600 text-white' : 'bg-white border border-gray-200 text-gray-800'
            }`}>
              <p className={`texto-leitura-meta mb-0.5 ${meu ? 'text-blue-100' : 'text-gray-500'}`}>
                {r.autor_tipo === 'admin' && lado === 'cliente' ? `${nome} · CCI` : nome} · {fmtDataHora(r.criada_em)}
              </p>
              {/* Tamanho do texto de leitura: escala com a preferência de acessibilidade */}
              <p className="texto-leitura whitespace-pre-wrap break-words">{r.texto}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
