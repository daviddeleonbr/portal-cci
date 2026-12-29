// Detalhe da nota — cliente preenche tipo de destinação, produtos
// (cod barras, cod interno, qtd, valor unit), anexa NF/boletos e
// envia pra CCI.

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowLeft, Loader2, AlertCircle, Save, Plus, Trash2, Pencil,
  Upload, File, FileText, Download, Send, CheckCircle2,
  Package, Briefcase, Building2, Calendar, Hash, ScanLine, X, Search,
  Camera, Keyboard, PackagePlus, ImagePlus, Image as ImageIcon, Undo2,
} from 'lucide-react';
import { useClienteSession } from '../../../hooks/useAuth';
import Toast from '../../../components/ui/Toast';
import * as nfService from '../../../services/notaManifestacaoService';
import * as mapService from '../../../services/mapeamentoService';
import * as qualityApi from '../../../services/qualityApiService';
import * as autosystemService from '../../../services/autosystemService';
import { formatCurrency } from '../../../utils/format';
import CampoQuantidadeNf from '../../../components/nf/CampoQuantidadeNf';
import CampoTanquesNf, { EscolhaCombustivel } from '../../../components/nf/CampoTanquesNf';
import LeitorCamera from '../../../components/nf/LeitorCamera';
import { CAMERA_OK } from '../../../components/nf/leitorCodigos';
import { listarTanques, idDoProduto } from '../../../services/tanquesService';
import {
  pareceCombustivel, litrosDaNota, tanquesDoProduto, combustiveisDaUnidade, estadoTanques, tanquesValidos,
  colunasTanques, temTanques, tanquesComLitros, fmtLitros,
} from '../../../utils/nfTanques';
import { estadoQuantidade, colunasQuantidade, quantidadeValida, textoQuantidade, nomeEmbalagem } from '../../../utils/nfQuantidade';
import { numeroNotaDaChave, serieDaChave, formatNumeroNota } from '../../../utils/nfe';
import { useAtualizacaoAutomatica } from '../../../hooks/useAtualizacaoAutomatica';
import { validadeParaData, dataParaValidade } from '../../../utils/nfManifestacao';
import ConferenciaXmlCliente from '../../../components/nf/ConferenciaXmlCliente';
import EnvioComCertificado from '../../../components/nf/EnvioComCertificado';
import { itensPendentes, quantidadeInicial, fatorDoItem, aceitaDecimal, valorDoItem } from '../../../utils/nfEnvioCertificado';

function fmtData(iso) {
  if (!iso) return '—';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '—';
}

const STATUS_INFO = {
  pendente:         { label: 'Pendente',         bg: 'bg-gray-100 dark:bg-white/[0.06]',           text: 'text-gray-700 dark:text-gray-300' },
  em_preenchimento: { label: 'Em preenchimento', bg: 'bg-amber-50 dark:bg-amber-500/15',          text: 'text-amber-700 dark:text-amber-300' },
  enviada:          { label: 'Enviada à CCI',    bg: 'bg-blue-50 dark:bg-blue-500/15',            text: 'text-blue-700 dark:text-blue-300' },
  lancada:          { label: 'Lançada',          bg: 'bg-emerald-50 dark:bg-emerald-500/15',      text: 'text-emerald-700 dark:text-emerald-300' },
  devolvida:        { label: 'Devolvida',        bg: 'bg-rose-50 dark:bg-rose-500/15',            text: 'text-rose-700 dark:text-rose-300' },
};

export default function ClienteNotaFiscalDetalhe() {
  const { id } = useParams();
  const navigate = useNavigate();
  const session = useClienteSession();
  const cliente = session?.cliente;
  // Memoizado: entra nas deps de `carregar` — sem isso um novo array a cada
  // render recriaria o callback e dispararia recarga em loop.
  const clientesRede = useMemo(() => session?.clientesRede || [], [session?.clientesRede]);

  // Este componente é compartilhado pelos dois portais (Webposto e Autosystem).
  // `origem` governa a fonte do catálogo de produtos (scan), os caminhos de
  // rota e os rótulos "Webposto/Autosystem".
  const origem = session?.tipoCliente === 'autosystem' ? 'autosystem' : 'webposto';
  const asRedeId = session?.asRede?.id;
  const sistemaLabel = origem === 'autosystem' ? 'Autosystem' : 'Webposto';
  const basePath = `/cliente/${origem}/financeiro/notas-fiscais`;

  const [nota, setNota] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [trazendo, setTrazendo] = useState(false);
  const [regras, setRegras] = useState({ travar_itens_incompletos: false, exigir_produto_erp: false });
  const [itensInformados, setItensInformados] = useState('');

  // Regras da rede (262): a tela avisa; quem garante é o banco.
  useEffect(() => {
    const rede = origem === 'autosystem' ? { asRedeId } : { chaveApiId: cliente?.chave_api_id };
    nfService.obterRegras(rede).then(setRegras).catch(() => {});
  }, [origem, asRedeId, cliente?.chave_api_id]);

  useEffect(() => {
    setItensInformados(nota?.itens_informados != null ? String(nota.itens_informados) : '');
  }, [nota?.itens_informados]);

  const salvarItensInformados = async () => {
    if (!nota) return;
    const n = itensInformados.trim() === '' ? null : Math.round(Number(itensInformados));
    if (n != null && !(n >= 1 && n <= 999)) {
      setToast({ tipo: 'error', mensagem: 'Informe de 1 a 999 itens' });
      return;
    }
    if (n === (nota.itens_informados ?? null)) return;
    try {
      const atualizada = await nfService.atualizar(nota.id, {
        itens_informados: n,
        ...(nota.status_portal === 'pendente' ? { status_portal: 'em_preenchimento' } : {}),
      });
      setNota(prev => ({ ...prev, ...atualizada }));
    } catch (err) {
      setToast({ tipo: 'error', mensagem: 'Erro ao salvar: ' + err.message });
    }
  };
  const [toast, setToast] = useState(null);

  // Edição em memória dos produtos (commit no banco no blur ou Enter).
  const [produtosLocal, setProdutosLocal] = useState([]);
  const [modalScan, setModalScan] = useState(false);
  const [xmlItens, setXmlItens] = useState([]);
  // Empresa com certificado A1 (277): ciência → itens da SEFAZ → produto e quantidade de cada um.
  const [certificado, setCertificado] = useState({ tem: false, sefaz: null, vinculos: new Map() });
  const [mostrarProdutos, setMostrarProdutos] = useState(false);
  const [xmlAlvo, setXmlAlvo] = useState(null);       // item do XML sendo conferido (abre a busca com o EAN dele)
  const [modalNovoProduto, setModalNovoProduto] = useState(false);
  const [modalUsoConsumo, setModalUsoConsumo] = useState(false);

  const carregar = useCallback(async ({ silencioso = false } = {}) => {
    if (!id) return;
    if (!silencioso) { setLoading(true); setError(null); }
    try {
      const n = await nfService.obter(id);
      if (!n) throw new Error('Esta nota não está mais disponível — ela pode ter sido removida ou sincronizada de novo. Volte para a lista e abra a nota outra vez.');
      // A nota pertence a uma das empresas da rede do usuário (Webposto: 1;
      // Autosystem: a empresa ativa que sincronizou). Valida por clientesRede.
      const pertence = clientesRede.some(c => c.id === n.cliente_id) || n.cliente_id === cliente?.id;
      if (!pertence) throw new Error('Você não tem acesso a esta nota');
      setNota(n);
      setProdutosLocal(n.produtos || []);
      const [itensXml, tem, sefaz, vinculos] = await Promise.all([
        nfService.listarItensXml(n.id).catch(() => []),
        nfService.temCertificado(n.id).catch(() => false),
        nfService.obterSefazNota(n.id).catch(() => null),
        nfService.vinculosDoFornecedor(n.cnpj_fornecedor).catch(() => new Map()),
      ]);
      setXmlItens(itensXml);
      setCertificado({ tem, sefaz, vinculos });
    } catch (err) {
      if (!silencioso) setError(err.message || 'Falha ao carregar nota');
    } finally { if (!silencioso) setLoading(false); }
  }, [id, cliente?.id, clientesRede]);

  useEffect(() => { carregar(); }, [carregar]);
  const atualizarSilencioso = useCallback(() => carregar({ silencioso: true }), [carregar]);

  // Tempo real (CCI devolveu/lançou, outra pessoa editou). Não atropela quem
  // está digitando: com campo em foco ou janela aberta, adia e tenta de novo.
  const ocupadoRef = useRef(false);
  const recarregarSilencioso = useCallback(() => {
    const tentar = () => {
      const el = document.activeElement;
      const digitando = el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
      if (digitando || ocupadoRef.current) { setTimeout(tentar, 1500); return; }
      carregar({ silencioso: true });
    };
    tentar();
  }, [carregar]);
  useAtualizacaoAutomatica({
    canal: `nf-cliente-det-${id}`,
    tabelas: [
      { table: 'nf_manifestacao', filter: `id=eq.${id}` },
      { table: 'nf_manifestacao_produto', filter: `nf_manifestacao_id=eq.${id}` },
      { table: 'nf_manifestacao_xml_item', filter: `nf_manifestacao_id=eq.${id}` },
      { table: 'nf_manifestacao_arquivo', filter: `nf_manifestacao_id=eq.${id}` },
      { table: 'nf_sefaz_nota', filter: `nf_manifestacao_id=eq.${id}` },
    ],
    recarregar: recarregarSilencioso,
    ativo: !!id,
  });

  // ─── Produtos ────────────────────────────────────────────
  // Insere um produto em branco ou pré-preenchido (vindo do scan/busca).
  const adicionarProduto = async (preenchimento = {}) => {
    if (!nota || readonly) return;
    try {
      const ordem = produtosLocal.length;
      const novo = await nfService.adicionarProduto(nota.id, {
        codigo_barras: '', codigo_interno: '', descricao: '',
        quantidade: 1, valor_unitario: 0, ordem,
        ...preenchimento,
      });
      setProdutosLocal(prev => [...prev, novo]);
      // A rede lembra "este código vem em caixa com N" para a próxima leitura.
      if (novo?.codigo_barras && Number(novo.unidades_por_embalagem) >= 2) {
        nfService.lembrarEmbalagem({
          clienteId: nota.cliente_id, codigoBarras: novo.codigo_barras,
          embalagemTipo: novo.embalagem_tipo, unidades: novo.unidades_por_embalagem,
        });
      }
      if (nota.status_portal === 'pendente') {
        await nfService.atualizar(nota.id, { status_portal: 'em_preenchimento' });
        setNota(prev => ({ ...prev, status_portal: 'em_preenchimento' }));
      }
      return novo;
    } catch (err) {
      setToast({ tipo: 'error', mensagem: 'Erro ao adicionar produto: ' + err.message });
    }
  };

  const [editandoIdx, setEditandoIdx] = useState(null); // item aberto na janela "Editar item"
  // janela aberta / enviando → o tempo real espera (não perde o que está sendo feito)
  useEffect(() => {
    ocupadoRef.current = !!(modalScan || modalNovoProduto || modalUsoConsumo || editandoIdx != null || enviando);
  }, [modalScan, modalNovoProduto, modalUsoConsumo, editandoIdx, enviando]);

  const vinculoDe = (x) => certificado.vinculos.get(x?.codigo_fornecedor);

  const editarProdutoLocal = (idx, campos) => {
    setProdutosLocal(prev => prev.map((p, i) => i === idx ? { ...p, ...campos } : p));
  };

  const commitProduto = async (idx, campos) => {
    const p = produtosLocal[idx];
    if (!p?.id) return;
    try {
      const atualizado = await nfService.atualizarProduto(p.id, campos);
      setProdutosLocal(prev => prev.map((x, i) => i === idx ? atualizado : x));
      // Mudou a embalagem de um item da nota: refaz o fator que a CCI compara.
      const item = 'unidades_por_embalagem' in campos ? xmlItens.find(x => x.produto_id === p.id) : null;
      if (item) await nfService.ligarItemXml(item.id, p.id, fatorDoItem(item, vinculoDe(item), atualizado));
    } catch (err) {
      setToast({ tipo: 'error', mensagem: 'Erro ao salvar produto: ' + err.message });
    }
  };

  const removerProduto = async (idx) => {
    const p = produtosLocal[idx];
    if (!p?.id) return;
    if (!confirm('Remover este produto?')) return;
    try {
      await nfService.excluirProduto(p.id);
      setProdutosLocal(prev => prev.filter((_, i) => i !== idx));
      if (xmlItens.length) await carregar({ silencioso: true });   // o item da nota volta a pendente
    } catch (err) {
      setToast({ tipo: 'error', mensagem: 'Erro ao remover: ' + err.message });
    }
  };

  // ─── Item da nota (XML) ↔ produto conferido ──────────────
  const fecharConferencia = () => { setModalScan(false); setModalNovoProduto(false); setModalUsoConsumo(false); setXmlAlvo(null); };

  // Liga o produto recém-criado ao item que estava sendo conferido. Numa troca, o
  // produto anterior sai. Se a ligação falhar, desfaz: nada de produto solto na nota.
  const ligarAoItem = async (novo) => {
    if (!xmlAlvo || !novo?.id) return true;
    try {
      await nfService.ligarItemXml(xmlAlvo.id, novo.id, fatorDoItem(xmlAlvo, vinculoDe(xmlAlvo), novo));
    } catch (err) {
      await nfService.excluirProduto(novo.id).catch(() => {});
      setToast({ tipo: 'error', mensagem: 'Não foi possível vincular ao item da nota: ' + err.message });
      await carregar({ silencioso: true });
      return false;
    }
    if (xmlAlvo.produto_id && xmlAlvo.produto_id !== novo.id) {
      await nfService.excluirProduto(xmlAlvo.produto_id)
        .catch(err => setToast({ tipo: 'error', mensagem: 'O produto anterior continua na nota: ' + err.message }));
    }
    await carregar({ silencioso: true });
    return true;
  };

  // ─── Arquivos ────────────────────────────────────────────
  const uploadArquivo = async (file, tipo) => {
    if (!file || !nota) return;
    try {
      await nfService.adicionarArquivo({ nfId: nota.id, clienteId: nota.cliente_id, tipo, file });
      setToast({ tipo: 'success', mensagem: `${tipo === 'nota_fiscal' ? 'Nota' : 'Boleto'} anexado` });
      if (nota.status_portal === 'pendente') {
        await nfService.atualizar(nota.id, { status_portal: 'em_preenchimento' });
      }
      await carregar();
    } catch (err) {
      setToast({ tipo: 'error', mensagem: 'Erro ao enviar: ' + err.message });
    }
  };

  const removerArquivo = async (arq) => {
    if (!confirm(`Remover "${arq.nome_original}"?`)) return;
    try {
      await nfService.excluirArquivo(arq);
      await carregar();
    } catch (err) {
      setToast({ tipo: 'error', mensagem: 'Erro ao remover: ' + err.message });
    }
  };

  const baixarArquivo = async (arq) => {
    try {
      const url = await nfService.urlAssinada(arq.storage_path);
      if (url) window.open(url, '_blank');
    } catch (err) {
      setToast({ tipo: 'error', mensagem: 'Erro ao gerar link: ' + err.message });
    }
  };

  // ─── Enviar pra CCI ──────────────────────────────────────
  const enviarParaCci = async () => {
    if (!nota) return;
    if (!confirm('Enviar esta nota para a CCI lançar? Após o envio, ela ficará bloqueada para edição até retorno.')) return;
    setEnviando(true);
    try {
      await nfService.enviarParaCci(nota.id);
      setToast({ tipo: 'success', mensagem: 'Nota enviada para CCI!' });
      setTimeout(() => navigate(basePath), 800);
    } catch (err) {
      setToast({ tipo: 'error', mensagem: err.message });
    } finally { setEnviando(false); }
  };

  // Desfaz o envio enquanto a CCI não lançou (ex.: anexou a foto errada).
  const trazerDeVolta = async () => {
    if (!nota) return;
    if (!confirm('Trazer esta nota de volta para corrigir? Ela sai da fila da CCI até você enviar de novo.')) return;
    setTrazendo(true);
    try {
      const atualizada = await nfService.trazerDeVolta(nota.id);
      setNota(prev => ({ ...prev, ...atualizada }));
      setToast({ tipo: 'success', mensagem: 'Nota de volta para edição. Corrija e envie de novo.' });
    } catch (err) {
      setToast({ tipo: 'error', mensagem: err.message });
    } finally { setTrazendo(false); }
  };

  if (loading) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-gray-100 dark:border-white/10 p-12 flex items-center justify-center gap-3 text-gray-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        <span className="text-sm">Carregando...</span>
      </div>
    );
  }
  if (error || !nota) {
    return (
      <div>
        <Link to={basePath} className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800 mb-4">
          <ArrowLeft className="h-4 w-4" /> Voltar para a lista
        </Link>
        <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 rounded-xl p-6 text-sm text-red-800 dark:text-red-300 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 flex-shrink-0 mt-0.5" />
          <p>{error || 'Nota não encontrada'}</p>
        </div>
      </div>
    );
  }

  const readonly = ['enviada', 'lancada'].includes(nota.status_portal);
  // Em correção (devolvida), o cliente vê SÓ o que tem motivo de devolução:
  // itens marcados + Nota Fiscal / Boletos marcados.
  const soCorrecao = nota.status_portal === 'devolvida';
  // Caminho com certificado: a lista da nota no lugar da conferência pela regra da
  // rede; os produtos ficam recolhidos (só para ajuste ou item fora da nota).
  const comCertificado = certificado.tem && !soCorrecao && (!readonly || xmlItens.length > 0);
  const recolherProdutos = comCertificado && xmlItens.length > 0 && !regras.travar_itens_incompletos && !mostrarProdutos;
  const itemVisivel = (p) => !soCorrecao || !!p.motivo_devolucao;
  const produtosVisiveis = produtosLocal.filter(itemVisivel);
  const mostrarNF = !soCorrecao || !!nota.motivo_devol_nf;
  const mostrarBoletos = !soCorrecao || !!nota.motivo_devol_boleto;
  const statusCfg = STATUS_INFO[nota.status_portal];
  const arquivosNF = (nota.arquivos || []).filter(a => a.tipo === 'nota_fiscal');
  const arquivosBol = (nota.arquivos || []).filter(a => a.tipo === 'boleto');

  // Resolve nome da empresa pelo empresa_codigo (rede pode ter várias).
  // Cai pro nome do próprio cliente se for empresa única ou se não achar match.
  const empresaNome = (() => {
    const cod = nota.empresa_codigo;
    if (cod != null) {
      const match = clientesRede.find(c => String(c.empresa_codigo) === String(cod));
      if (match?.nome) return match.nome;
    }
    return cliente?.nome || `cód ${cod || '—'}`;
  })();

  // Pendências para envio à CCI — o botão só habilita quando lista está vazia.
  const pendencias = [];
  if (produtosLocal.length === 0)         pendencias.push('Ao menos 1 produto');
  const semDestinacao = produtosLocal.filter(p => !p.tipo_destinacao).length;
  if (semDestinacao > 0)                  pendencias.push(`Definir destinação de ${semDestinacao} produto${semDestinacao === 1 ? '' : 's'}`);
  if (regras.travar_itens_incompletos) {
    if (nota.itens_informados == null) pendencias.push('Informar quantos itens tem a nota (regra da rede)');
    else if (nota.itens_informados !== produtosLocal.length) {
      pendencias.push(`Conferir todos os itens: ${produtosLocal.length} de ${nota.itens_informados} (regra da rede)`);
    }
  }
  if ((regras.conferencia_xml || comCertificado) && nota.xml_importado_em) {
    const pend = itensPendentes(xmlItens);
    if (pend > 0) pendencias.push(`Conferir ou marcar "Não veio" em ${pend} ${pend === 1 ? 'item' : 'itens'} da nota`);
  }
  if (arquivosNF.length === 0)            pendencias.push('Nota fiscal anexada');
  const motivoSemBoletoOk = !!(nota.motivo_sem_boleto && nota.motivo_sem_boleto.trim());
  if (arquivosBol.length === 0 && !motivoSemBoletoOk) {
    pendencias.push('Boleto anexado ou motivo da ausência');
  }
  const podeEnviar = pendencias.length === 0;

  return (
    <div className="space-y-4">
      {/* Voltar */}
      <Link to={basePath}
        className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800">
        <ArrowLeft className="h-4 w-4" /> Voltar para lista
      </Link>

      {/* Header da nota */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200/60 dark:border-white/10 shadow-sm p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold mb-1">Fornecedor</p>
            <h1 className="text-base sm:text-lg font-bold text-gray-900 dark:text-gray-100 truncate">{nota.razao_social_fornecedor || '—'}</h1>
            <p className="text-xs text-gray-500 dark:text-gray-400 font-mono">{nota.cnpj_fornecedor || '—'}</p>
          </div>
          <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap ${statusCfg.bg} ${statusCfg.text}`}>
            {statusCfg.label}
          </span>
        </div>

        {(() => {
          const numNF = numeroNotaDaChave(nota.chave_documento);
          const serie = serieDaChave(nota.chave_documento);
          return (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold flex items-center gap-1"><Hash className="h-3 w-3" /> Nº NF / Série</p>
                <p className="font-mono tabular-nums font-bold text-gray-900 dark:text-gray-100 mt-0.5">
                  {numNF != null ? formatNumeroNota(numNF) : '—'}
                  {serie != null && <span className="ml-1.5 text-[11px] font-normal text-gray-500 dark:text-gray-400">/ {serie}</span>}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold flex items-center gap-1"><Calendar className="h-3 w-3" /> Emissão</p>
                <p className="font-mono tabular-nums text-gray-800 dark:text-gray-200 mt-0.5">{fmtData(nota.data_emissao)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold flex items-center gap-1"><Building2 className="h-3 w-3" /> Empresa</p>
                <p className="text-gray-800 dark:text-gray-200 mt-0.5 truncate" title={empresaNome}>{empresaNome}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">Valor NF</p>
                <p className="font-mono tabular-nums font-bold text-gray-900 dark:text-gray-100 mt-0.5">{formatCurrency(nota.valor)}</p>
              </div>
            </div>
          );
        })()}

        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-white/10">
          <p className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">Chave NF-e</p>
          <p className="font-mono text-[11px] text-gray-600 dark:text-gray-400 break-all mt-0.5">{nota.chave_documento}</p>
        </div>

        {nota.status_portal === 'devolvida' && (nota.motivo_devolucao || nota.motivo_devol_nf || nota.motivo_devol_boleto || produtosLocal.some(p => p.motivo_devolucao)) && (
          <div className="mt-3 rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 p-3 text-sm text-rose-800 dark:text-rose-300">
            <p className="font-semibold mb-1">CCI devolveu para correção</p>
            {nota.motivo_devolucao
              ? <p>{nota.motivo_devolucao}</p>
              : <p>Corrija o que a CCI marcou abaixo (a observação está em cada item ou anexo) e reenvie.</p>}
          </div>
        )}

        {nota.status_portal === 'enviada' && (
          <div className="mt-3 rounded-lg bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 p-3 text-sm text-blue-800 dark:text-blue-300 flex items-center gap-3 flex-wrap">
            <p className="flex-1 min-w-[200px]">Com a CCI para lançamento. Enviou algo errado? Traga de volta, corrija e envie de novo.</p>
            <button onClick={trazerDeVolta} disabled={trazendo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-500/40 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100/60 dark:hover:bg-white/[0.06] disabled:opacity-50">
              {trazendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
              Trazer de volta
            </button>
          </div>
        )}

        {nota.status_portal === 'lancada' && nota.lancada_origem === 'erp' && (
          <div className="mt-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 p-3 text-sm text-emerald-800 dark:text-emerald-300">
            A entrada desta nota já consta no {sistemaLabel}{nota.lancada_erp_ref ? ` (nº ${nota.lancada_erp_ref})` : ''}.
          </div>
        )}
      </div>

      {/* Empresa com certificado A1: ciência, itens da SEFAZ e quantidade */}
      {comCertificado && (
        <EnvioComCertificado nota={nota} itens={xmlItens} produtos={produtosLocal}
          sefaz={certificado.sefaz}
          cego={!!regras.conferencia_xml} readonly={readonly}
          temFotoNota={arquivosNF.length > 0} temBoleto={arquivosBol.length > 0 || motivoSemBoletoOk}
          onConferir={(x) => { setXmlAlvo(x); setModalScan(true); }}
          onEditar={(x) => { const i = produtosLocal.findIndex(p => p.id === x.produto_id); if (i >= 0) setEditandoIdx(i); }}
          onAtualizar={atualizarSilencioso}
          onToast={setToast} />
      )}

      {/* Conferência pelo XML (regra da rede) */}
      {regras.conferencia_xml && !soCorrecao && !comCertificado && (
        <ConferenciaXmlCliente nota={nota} itens={xmlItens} produtos={produtosLocal}
          ehAutosystem={origem === 'autosystem'} readonly={readonly}
          onConferir={(x) => { setXmlAlvo(x); setModalScan(true); }}
          onAtualizar={() => carregar({ silencioso: true })}
          onToast={setToast} />
      )}

      {/* Produtos (em correção, só os itens marcados aparecem) */}
      {recolherProdutos && (
        <button onClick={() => setMostrarProdutos(true)}
          className="h-11 px-1 text-sm font-medium text-blue-700 dark:text-blue-300 hover:underline">
          {readonly ? 'Ver os produtos conferidos' : 'Ajustar produtos ou incluir item fora da nota'}
        </button>
      )}
      {(!soCorrecao || produtosVisiveis.length > 0) && !recolherProdutos && (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200/60 dark:border-white/10 shadow-sm overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-gray-100 dark:border-white/10 flex items-center gap-2 flex-wrap">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{soCorrecao ? 'Itens a corrigir' : 'Produtos da nota'}</p>
          <span className="text-[11px] text-gray-400 dark:text-gray-500">· {produtosVisiveis.length} {produtosVisiveis.length === 1 ? 'item' : 'itens'}</span>
          {!soCorrecao && (
            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-gray-500 dark:text-gray-400">
              de
              <input type="text" inputMode="numeric" value={itensInformados} disabled={readonly}
                onChange={e => setItensInformados(e.target.value.replace(/\D+/g, '').slice(0, 3))}
                onBlur={salvarItensInformados}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                placeholder="?" aria-label="Quantos itens tem a nota"
                title="Quantos itens (linhas de produto) a nota tem"
                className={`w-12 h-7 px-1.5 rounded-md border text-center font-mono text-[12px] bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 ${
                  regras.travar_itens_incompletos && !itensInformados ? 'border-amber-400' : 'border-gray-200 dark:border-white/10'}`} />
              na nota
            </label>
          )}
          {!readonly && !soCorrecao && (
            <div className="ml-auto flex items-center gap-1.5 flex-wrap">
              <button onClick={() => setModalScan(true)}
                title={`Estoque (revenda) — buscar no catálogo do ${sistemaLabel}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 text-white px-3 py-1.5 text-xs font-semibold hover:bg-blue-700">
                <ScanLine className="h-3.5 w-3.5" /> Escanear / buscar
              </button>
              <button onClick={() => setModalUsoConsumo(true)}
                title="Item de uso e consumo da empresa (não vai pro estoque)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 dark:border-violet-500/40 bg-violet-50 dark:bg-violet-500/10 text-violet-800 dark:text-violet-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-violet-100 dark:hover:bg-violet-500/20">
                <Briefcase className="h-3.5 w-3.5" /> Uso e consumo
              </button>
              <button onClick={() => setModalNovoProduto(true)}
                title={`Produto que ainda não está cadastrado no ${sistemaLabel}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 px-2.5 py-1.5 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-amber-500/20">
                <PackagePlus className="h-3.5 w-3.5" /> Novo produto
              </button>
            </div>
          )}
        </div>

        {produtosLocal.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500 dark:text-gray-400">
            Nenhum produto adicionado.
            {!readonly && <span className="block text-[11px] text-gray-400 dark:text-gray-500 mt-1">
              <strong>Estoque</strong> (revenda): use "Escanear / buscar" ou "Novo produto" se ainda não está no {sistemaLabel}.
              <br /><strong>Uso e consumo</strong> (interno): use o botão correspondente.
            </span>}
          </div>
        ) : (
          <>
            {/* Mobile: cards */}
            <div className="md:hidden divide-y divide-gray-100 dark:divide-white/10">
              {produtosLocal.map((p, idx) => itemVisivel(p) && (
                <ProdutoCard key={p.id} produto={p} idx={idx} readonly={readonly} sistemaLabel={sistemaLabel}
                  onAbrir={() => setEditandoIdx(idx)}
                  onCommit={(campos) => commitProduto(idx, campos)}
                  onRemove={() => removerProduto(idx)} />
              ))}
            </div>

            {/* Desktop: tabela */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs min-w-[860px]">
                <thead>
                  <tr className="text-left text-[10px] font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider border-b border-gray-200 dark:border-white/10">
                    <th className="px-3 py-2 bg-gray-50 dark:bg-white/[0.03] dark:bg-white/[0.03] w-10">#</th>
                    <th className="px-3 py-2 bg-gray-50 dark:bg-white/[0.03]">Código de barras</th>
                    <th className="px-3 py-2 bg-gray-50 dark:bg-white/[0.03]">Cód. interno</th>
                    <th className="px-3 py-2 bg-gray-50 dark:bg-white/[0.03]">Descrição</th>
                    <th className="px-3 py-2 bg-gray-50 dark:bg-white/[0.03] w-56">Quantidade</th>
                    {!readonly && <th className="px-2 py-2 bg-gray-50 dark:bg-white/[0.03] w-20" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                  {produtosLocal.map((p, idx) => itemVisivel(p) && (
                    <ProdutoRow key={p.id} produto={p} idx={idx} readonly={readonly}
                      onEdit={(campos) => editarProdutoLocal(idx, campos)}
                      onCommit={(campos) => commitProduto(idx, campos)}
                      onAbrir={() => setEditandoIdx(idx)}
                      onRemove={() => removerProduto(idx)} />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      )}

      {/* Arquivos (em correção, só os marcados aparecem) */}
      {(mostrarNF || mostrarBoletos) && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {mostrarNF && (
          <div className="space-y-2">
            <ZonaArquivos titulo="Nota Fiscal" subtitulo="PDF, XML ou imagem" tipo="nota_fiscal"
              icone={FileText} cor="blue"
              arquivos={arquivosNF} readonly={readonly}
              onUpload={(file) => uploadArquivo(file, 'nota_fiscal')}
              onRemove={removerArquivo} onBaixar={baixarArquivo} />
            {nota.motivo_devol_nf && (
              <p className="rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 px-3 py-2 text-[12px] text-rose-800 dark:text-rose-300">
                <span className="font-semibold">⚠ Corrigir: </span>{nota.motivo_devol_nf}
              </p>
            )}
          </div>
        )}
        {mostrarBoletos && (
          <div className="space-y-2">
            <ZonaArquivos titulo="Boletos" subtitulo="Pode anexar vários" tipo="boleto"
              icone={File} cor="emerald"
              arquivos={arquivosBol} readonly={readonly}
              onUpload={(file) => uploadArquivo(file, 'boleto')}
              onRemove={removerArquivo} onBaixar={baixarArquivo} />
            {nota.motivo_devol_boleto && (
              <p className="rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 px-3 py-2 text-[12px] text-rose-800 dark:text-rose-300">
                <span className="font-semibold">⚠ Corrigir: </span>{nota.motivo_devol_boleto}
              </p>
            )}
          </div>
        )}
      </div>
      )}

      {/* Motivo da ausência de boleto — alternativa ao anexo */}
      {mostrarBoletos && (
      <MotivoSemBoleto
        valor={nota.motivo_sem_boleto || ''}
        temBoletos={arquivosBol.length > 0}
        readonly={readonly}
        onSalvar={async (texto) => {
          try {
            const atualizada = await nfService.atualizar(nota.id, {
              motivo_sem_boleto: texto || null,
              status_portal: nota.status_portal === 'pendente' ? 'em_preenchimento' : nota.status_portal,
            });
            setNota(prev => ({ ...prev, ...atualizada }));
          } catch (err) {
            setToast({ tipo: 'error', mensagem: 'Erro ao salvar: ' + err.message });
          }
        }}
      />
      )}

      {/* O que falta pra enviar — no fluxo da página (não flutua) */}
      {!readonly && !podeEnviar && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/[0.12] p-4">
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Faltam itens obrigatórios para enviar:</p>
          <ul className="text-[12px] text-amber-700 dark:text-amber-300/90 mt-1 space-y-0.5">
            {pendencias.map(p => <li key={p}>· {p}</li>)}
          </ul>
        </div>
      )}

      {/* Só o botão Enviar flutua — ACIMA da barra inferior do celular (h-16 +
          área segura do iPhone, visível abaixo de lg); no desktop, 1rem do fundo.
          Celular: largura toda; desktop: à direita. */}
      {!readonly && (
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom)+0.75rem)] lg:bottom-4 z-[46] flex justify-end pointer-events-none">
          <button onClick={enviarParaCci} disabled={enviando || !podeEnviar}
            title={podeEnviar ? 'Enviar a nota para a CCI' : 'Preencha os itens obrigatórios para enviar'}
            className="pointer-events-auto inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-blue-600 text-white px-6 h-12 text-sm font-bold ring-2 ring-white/90 dark:ring-slate-900/90 shadow-[0_10px_28px_-6px_rgba(16,118,110,0.55),0_2px_6px_rgba(0,0,0,0.12)] disabled:shadow-[0_8px_22px_-6px_rgba(0,0,0,0.35),0_2px_6px_rgba(0,0,0,0.12)] hover:bg-blue-700 transition-colors disabled:bg-gray-500 dark:disabled:bg-slate-500 disabled:text-white/90 disabled:cursor-not-allowed">
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Enviar à CCI
          </button>
        </div>
      )}

      {modalScan && (
        <ModalScanProduto
          codigoInicial={xmlAlvo?.ean_trib || xmlAlvo?.ean || ''}
          itemNota={xmlAlvo}
          vinculo={vinculoDe(xmlAlvo)}
          cego={!!regras.conferencia_xml}
          cliente={cliente}
          empresaCodigo={nota?.empresa_codigo ?? cliente?.empresa_codigo}
          empresaCadastro={clientesRede.find(c => c.id === nota.cliente_id)?.empresa_codigo ?? (cliente?.id === nota.cliente_id ? cliente.empresa_codigo : null)}
          origem={origem}
          redeId={asRedeId}
          onClose={fecharConferencia}
          onProdutoNovo={() => { setModalScan(false); setModalNovoProduto(true); }}
          onUsoConsumo={() => { setModalScan(false); setModalUsoConsumo(true); }}
          onAdicionar={async (dados) => {
            // Default scan = estoque. Bonificação vem do checkbox do modal.
            const novo = await adicionarProduto({ tipo_destinacao: 'estoque', ...dados, ...(xmlAlvo ? { ordem: xmlAlvo.n_item } : {}) });
            if (novo && await ligarAoItem(novo)) fecharConferencia();
          }}
          onErro={(msg) => setToast({ tipo: 'error', mensagem: msg })}
        />
      )}

      {modalUsoConsumo && (
        <ModalUsoConsumo
          itemNota={xmlAlvo}
          vinculo={vinculoDe(xmlAlvo)}
          onClose={fecharConferencia}
          onAdicionar={async (dados) => {
            const novo = await adicionarProduto({
              ...dados, tipo_destinacao: 'uso_consumo',
              ...(xmlAlvo ? { ordem: xmlAlvo.n_item, codigo_barras: xmlAlvo.ean_trib || xmlAlvo.ean || '' } : {}),
            });
            if (!novo || !await ligarAoItem(novo)) return;
            fecharConferencia();
            setToast({ tipo: 'success', mensagem: 'Item de uso e consumo adicionado' });
          }}
          onErro={(msg) => setToast({ tipo: 'error', mensagem: msg })}
        />
      )}

      {modalNovoProduto && (
        <ModalNovoProduto
          itemNota={xmlAlvo}
          vinculo={vinculoDe(xmlAlvo)}
          sistemaLabel={sistemaLabel}
          onClose={fecharConferencia}
          onAdicionar={async (dados) => {
            try {
              const novo = await nfService.adicionarProdutoNovo({
                nfId: nota.id,
                clienteId: nota.cliente_id,
                ...dados,
                ordem: xmlAlvo ? xmlAlvo.n_item : produtosLocal.length,
              });
              if (nota.status_portal === 'pendente') {
                await nfService.atualizar(nota.id, { status_portal: 'em_preenchimento' });
              }
              if (!await ligarAoItem(novo)) return;
              await carregar({ silencioso: true });
              fecharConferencia();
              setToast({ tipo: 'success', mensagem: `Produto novo adicionado à nota — CCI cadastrará no ${sistemaLabel}` });
            } catch (err) {
              setToast({ tipo: 'error', mensagem: err.message });
            }
          }}
        />
      )}

      {editandoIdx != null && produtosLocal[editandoIdx] && (() => {
        const item = xmlItens.find(x => x.produto_id === produtosLocal[editandoIdx].id);
        return (
          <ModalEditarProduto produto={produtosLocal[editandoIdx]} numero={item?.n_item ?? editandoIdx + 1} readonly={readonly} sistemaLabel={sistemaLabel}
            itemNota={item} cego={!!regras.conferencia_xml}
            onTrocar={item && comCertificado ? () => { setEditandoIdx(null); setXmlAlvo(item); setModalScan(true); } : null}
            onClose={() => setEditandoIdx(null)}
            onSalvar={async (campos) => { await commitProduto(editandoIdx, campos); setEditandoIdx(null); }}
            onRemover={async () => { const i = editandoIdx; setEditandoIdx(null); await removerProduto(i); }} />
        );
      })()}

      {toast && <Toast tipo={toast.tipo} mensagem={toast.mensagem} onClose={() => setToast(null)} />}
    </div>
  );
}

// ─── Badges de classificação do produto (clicáveis pra alternar) ──
// Mostra: destinação (estoque/uso e consumo), bonificação, produto novo.
// Clique no chip de destinação alterna entre estoque e uso_consumo.
function BadgesProduto({ produto, readonly, onMudarDestinacao, onToggleBonificacao }) {
  const destEstoque = produto.tipo_destinacao !== 'uso_consumo';
  const cfgDest = destEstoque
    ? { label: 'Estoque',     bg: 'bg-blue-100 dark:bg-blue-500/20',     text: 'text-blue-800 dark:text-blue-300',     icon: Package }
    : { label: 'Uso/consumo', bg: 'bg-violet-100 dark:bg-violet-500/20', text: 'text-violet-800 dark:text-violet-300', icon: Briefcase };
  const Icone = cfgDest.icon;
  const proxima = destEstoque ? 'uso_consumo' : 'estoque';
  return (
    <div className="inline-flex items-center gap-1 flex-shrink-0">
      <button type="button" onClick={() => !readonly && onMudarDestinacao?.(proxima)}
        disabled={readonly}
        title={readonly ? cfgDest.label : `Clique para alternar (atual: ${cfgDest.label})`}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider ${cfgDest.bg} ${cfgDest.text} ${readonly ? '' : 'hover:opacity-80 cursor-pointer'}`}>
        <Icone className="h-2.5 w-2.5" /> {cfgDest.label}
      </button>
      <button type="button" onClick={() => !readonly && onToggleBonificacao?.()}
        disabled={readonly}
        title={produto.bonificacao ? 'Remover marca de bonificação' : 'Marcar como bonificação (informativo para CCI lançar)'}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider ${
          produto.bonificacao
            ? 'bg-pink-100 dark:bg-pink-500/20 text-pink-800 dark:text-pink-300'
            : 'bg-gray-100 dark:bg-white/[0.06] text-gray-500 dark:text-gray-400 opacity-60 hover:opacity-100'
        } ${readonly && !produto.bonificacao ? 'hidden' : ''} ${readonly ? '' : 'cursor-pointer'}`}>
        Bonif.
      </button>
      {produto.produto_novo && (
        <span title="Produto novo — CCI cadastrará no Webposto"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold uppercase tracking-wider bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
          <PackagePlus className="h-2.5 w-2.5" /> Novo
        </span>
      )}
    </div>
  );
}

// ─── Produto: linha (desktop) ────────────────────────────────
function ProdutoRow({ produto, idx, readonly, onEdit, onCommit, onAbrir, onRemove }) {
  return (
    <tr className={produto.produto_novo
      ? 'bg-amber-50/40 dark:bg-amber-500/[0.06] hover:bg-amber-50/70 dark:hover:bg-amber-500/[0.1]'
      : 'hover:bg-gray-50/40 dark:hover:bg-white/[0.04]'}>
      <td className="px-3 py-1.5 text-gray-400 font-mono">{idx + 1}</td>
      <td className="px-3 py-1.5">
        <input type="text" value={produto.codigo_barras || ''} disabled={readonly || produto.produto_novo}
          onChange={e => onEdit({ codigo_barras: e.target.value })}
          onBlur={e => onCommit({ codigo_barras: e.target.value })}
          className="w-full h-8 px-2 rounded border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-[11.5px] font-mono text-gray-900 dark:text-gray-100 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 disabled:bg-gray-50 dark:disabled:bg-slate-800/40 dark:disabled:text-gray-500" />
      </td>
      <td className="px-3 py-1.5">
        {produto.produto_novo ? (
          <span className="inline-flex items-center justify-center w-full h-8 px-2 rounded text-[10.5px] font-semibold uppercase tracking-wider bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
            a cadastrar
          </span>
        ) : (
          <input type="text" value={produto.codigo_interno || ''} disabled={readonly}
            onChange={e => onEdit({ codigo_interno: e.target.value })}
            onBlur={e => onCommit({ codigo_interno: e.target.value })}
            className="w-full h-8 px-2 rounded border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-[11.5px] font-mono text-gray-900 dark:text-gray-100 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 disabled:bg-gray-50 dark:disabled:bg-slate-800/40 dark:disabled:text-gray-500" />
        )}
      </td>
      <td className="px-3 py-1.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <input type="text" value={produto.descricao || ''} disabled={readonly}
            onChange={e => onEdit({ descricao: e.target.value })}
            onBlur={e => onCommit({ descricao: e.target.value })}
            placeholder="Descrição (opcional)"
            className="flex-1 min-w-[160px] h-8 px-2 rounded border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-[12px] text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 disabled:bg-gray-50 dark:disabled:bg-slate-800/40 dark:disabled:text-gray-500" />
          <BadgesProduto produto={produto} readonly={readonly}
            onMudarDestinacao={(novo) => onCommit({ tipo_destinacao: novo })}
            onToggleBonificacao={() => onCommit({ bonificacao: !produto.bonificacao })} />
        </div>
        {produto.motivo_devolucao && (
          <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-300 flex items-start gap-1">
            <span className="font-semibold whitespace-nowrap">⚠ Corrigir:</span>
            <span>{produto.motivo_devolucao}</span>
          </p>
        )}
      </td>
      <td className="px-3 py-1.5">
        {/* quantidade com conversão: edita na janela "Editar item" */}
        <button type="button" onClick={onAbrir}
          className="w-full text-left rounded px-2 py-1 text-[11.5px] tabular-nums text-gray-800 dark:text-gray-200 hover:bg-blue-50 dark:hover:bg-blue-500/10"
          title={readonly ? 'Ver item' : 'Alterar a quantidade'}>
          {textoQuantidade(produto)}
          {tanquesComLitros(produto).map(t => <span key={t.codigo} className="block text-[11px] text-gray-600 dark:text-gray-400">{t.nome}: {fmtLitros(t.litros)}</span>)}
        </button>
      </td>
      {!readonly && (
        <td className="px-2 py-1.5">
          <div className="flex items-center justify-end gap-0.5">
            <button onClick={onAbrir} title="Editar item"
              className="p-1.5 rounded hover:bg-blue-50 dark:hover:bg-blue-500/10 text-gray-400 hover:text-blue-600"
              aria-label="Editar item">
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button onClick={onRemove} title="Remover"
              className="p-1.5 rounded hover:bg-rose-50 text-gray-400 hover:text-rose-600"
              aria-label="Remover produto">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </td>
      )}
    </tr>
  );
}


// ─── Produto: card (mobile) — resumo; toque abre "Editar item" ──
function ProdutoCard({ produto, idx, readonly, sistemaLabel = 'Webposto', onAbrir, onCommit, onRemove }) {
  const codigos = [produto.codigo_barras, produto.produto_novo ? 'cód a cadastrar' : (produto.codigo_interno ? `cód ${produto.codigo_interno}` : null)].filter(Boolean).join(' · ');
  return (
    <div className={`p-3 ${produto.produto_novo ? 'bg-amber-50/40 dark:bg-amber-500/[0.06]' : ''}`}>
      <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
        <span className="text-[10px] font-mono text-gray-400">#{idx + 1}</span>
        <BadgesProduto produto={produto} readonly={readonly}
          onMudarDestinacao={(novo) => onCommit({ tipo_destinacao: novo })}
          onToggleBonificacao={() => onCommit({ bonificacao: !produto.bonificacao })} />
        {produto.produto_novo && (
          <span className="text-[10px] text-amber-700 dark:text-amber-300/80">CCI cadastrará no {sistemaLabel}</span>
        )}
      </div>
      <div className="flex items-start gap-2">
        <button type="button" onClick={onAbrir} className="min-w-0 flex-1 text-left">
          <p className={`text-sm font-semibold line-clamp-2 ${produto.descricao ? 'text-gray-900 dark:text-gray-100' : 'italic text-gray-400'}`}>
            {produto.descricao || 'Sem descrição'}
          </p>
          {codigos && <p className="mt-0.5 truncate text-[11px] font-mono text-gray-500 dark:text-gray-400">{codigos}</p>}
          <p className="mt-1 text-xs font-medium text-gray-800 dark:text-gray-200 tabular-nums">{textoQuantidade(produto)}</p>
          {tanquesComLitros(produto).map(t => <p key={t.codigo} className="text-[12px] text-gray-600 dark:text-gray-400 tabular-nums">{t.nome}: {fmtLitros(t.litros)}</p>)}
        </button>
        {!readonly && (
          <div className="flex flex-shrink-0 items-center gap-1">
            <button onClick={onAbrir}
              className="h-10 w-10 flex items-center justify-center rounded-lg border border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300 hover:bg-blue-50 hover:text-blue-700"
              aria-label="Editar item">
              <Pencil className="h-4 w-4" />
            </button>
            <button onClick={onRemove}
              className="h-10 w-10 flex items-center justify-center rounded-lg hover:bg-rose-50 text-gray-400 hover:text-rose-600"
              aria-label="Remover produto">
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      {produto.motivo_devolucao && (
        <div className="mt-2 rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 px-3 py-2 text-[12px] text-rose-800 dark:text-rose-300">
          <span className="font-semibold">⚠ Corrigir: </span>{produto.motivo_devolucao}
        </div>
      )}
    </div>
  );
}

// ─── Editar item (gaveta no celular, janela no computador) ────
function ModalEditarProduto({ produto, numero, readonly, sistemaLabel = 'Webposto', itemNota = null, cego = false, onTrocar = null, onClose, onSalvar, onRemover }) {
  const [f, setF] = useState(() => ({
    descricao: produto.descricao || '',
    codigo_barras: produto.codigo_barras || '',
    codigo_interno: produto.codigo_interno || '',
    bonificacao: !!produto.bonificacao,
    tipo_destinacao: produto.tipo_destinacao === 'uso_consumo' ? 'uso_consumo' : 'estoque',
    validade: dataParaValidade(produto.validade),
    observacao: produto.observacao || '',
  }));
  const [qtd, setQtd] = useState(() => estadoQuantidade(produto));
  const emTanque = temTanques(produto);   // combustível: litros por tanque
  const [litros, setLitros] = useState(() => estadoTanques(produto.tanques));
  const [salvando, setSalvando] = useState(false);
  const validadeIso = validadeParaData(f.validade);   // null = digitada errada
  const set = (campo) => (e) => setF(x => ({ ...x, [campo]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));

  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape' && !salvando) onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, salvando]);

  const salvar = async () => {
    setSalvando(true);
    try {
      await onSalvar({
        descricao: f.descricao.trim(),
        codigo_barras: f.codigo_barras.trim(),
        ...(produto.produto_novo ? {} : { codigo_interno: f.codigo_interno.trim() }),
        ...(emTanque ? colunasTanques(litros) : colunasQuantidade(qtd)),
        bonificacao: f.bonificacao,
        tipo_destinacao: f.tipo_destinacao,
        validade: validadeIso || null,
        observacao: f.observacao.trim() || null,
      });
    } finally { setSalvando(false); }
  };

  const inp = 'w-full h-11 px-3 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-base sm:text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 disabled:bg-gray-50 dark:disabled:bg-slate-800/40 disabled:text-gray-500';
  const rot = 'block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onClick={salvando ? undefined : onClose}>
      <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
        role="dialog" aria-modal="true" aria-labelledby="titulo-editar-item"
        className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-3 px-4 sm:px-5 py-4 border-b border-gray-100 dark:border-white/10 shrink-0">
          <div className="h-10 w-10 rounded-lg bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center flex-shrink-0">
            <Pencil className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 id="titulo-editar-item" className="text-base font-semibold text-gray-900 dark:text-gray-100">{readonly ? 'Item' : 'Editar item'} #{numero}</h2>
            {itemNota && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Na nota: {itemNota.descricao}</p>}
            {produto.produto_novo && <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">Produto novo — a CCI cadastrará no {sistemaLabel}</p>}
          </div>
          <button onClick={onClose} disabled={salvando} className="p-2 -mr-1 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-500 dark:text-gray-400" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-3">
          {onTrocar && !readonly && (
            <button type="button" onClick={onTrocar} disabled={salvando}
              className="w-full h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-500/40 text-sm font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-500/10">
              <ScanLine className="h-4 w-4" /> Trocar o produto
            </button>
          )}
          <div>
            <label htmlFor="ed-desc" className={rot}>Descrição</label>
            <input id="ed-desc" type="text" value={f.descricao} onChange={set('descricao')} disabled={readonly} placeholder="Descrição do produto" className={inp} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0">
              <label htmlFor="ed-cb" className={rot}>Código de barras</label>
              <input id="ed-cb" type="text" inputMode="numeric" value={f.codigo_barras} onChange={set('codigo_barras')} disabled={readonly || produto.produto_novo} className={`${inp} font-mono`} />
            </div>
            <div className="min-w-0">
              <label htmlFor="ed-ci" className={rot}>Cód. interno</label>
              {produto.produto_novo
                ? <p className="h-11 px-3 rounded-lg flex items-center text-[11px] font-semibold uppercase tracking-wider bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">a cadastrar</p>
                : <input id="ed-ci" type="text" value={f.codigo_interno} onChange={set('codigo_interno')} disabled={readonly} className={`${inp} font-mono`} />}
            </div>
          </div>
          {emTanque ? (
            <CampoTanquesNf valor={litros} onChange={setLitros} disabled={readonly} idBase="ed-tq"
              litrosNota={itemNota && !cego ? litrosDaNota(itemNota) : null} valorNota={itemNota ? valorDoItem(itemNota) : null} />
          ) : (
            <CampoQuantidadeNf valor={qtd} onChange={setQtd} disabled={readonly} idBase="ed"
              valorNota={itemNota ? valorDoItem(itemNota) : null} decimal={!!itemNota && aceitaDecimal(itemNota)} />
          )}

          <div>
            <p className={rot}>Destinação</p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Destinação">
              {[['estoque', 'Estoque (revenda)', Package], ['uso_consumo', 'Uso e consumo', Briefcase]].map(([v, r, Ic]) => (
                <button key={v} type="button" role="radio" aria-checked={f.tipo_destinacao === v} disabled={readonly}
                  onClick={() => setF(x => ({ ...x, tipo_destinacao: v }))}
                  className={`h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border text-sm font-medium transition ${f.tipo_destinacao === v
                    ? (v === 'estoque' ? 'border-blue-300 bg-blue-50 text-blue-800 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300' : 'border-violet-300 bg-violet-50 text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/10 dark:text-violet-300')
                    : 'border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-white/[0.04]'}`}>
                  <Ic className="h-4 w-4" /> {r}
                </button>
              ))}
            </div>
          </div>

          <label className={`flex items-center gap-2 h-11 px-3 rounded-lg border cursor-pointer transition-colors ${f.bonificacao
            ? 'border-pink-300 dark:border-pink-500/40 bg-pink-50 dark:bg-pink-500/10'
            : 'border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800/50'}`}>
            <input type="checkbox" checked={f.bonificacao} onChange={set('bonificacao')} disabled={readonly}
              className="h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-400" />
            <span className={`text-sm font-medium ${f.bonificacao ? 'text-pink-800 dark:text-pink-300' : 'text-gray-700 dark:text-gray-300'}`}>Produto em bonificação</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-2">
            <div>
              <label htmlFor="ed-val" className={rot}>Validade <span className="normal-case font-normal tracking-normal text-gray-400">(opcional)</span></label>
              <input id="ed-val" type="text" inputMode="numeric" value={f.validade} onChange={set('validade')} disabled={readonly}
                placeholder="MM/AA" aria-invalid={validadeIso === null}
                className={`${inp} font-mono ${validadeIso === null ? 'border-rose-300 dark:border-rose-500/50' : ''}`} />
              {validadeIso === null && <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5">Use DD/MM/AA ou MM/AA</p>}
            </div>
            <div>
              <label htmlFor="ed-obs" className={rot}>Observação <span className="normal-case font-normal tracking-normal text-gray-400">(opcional)</span></label>
              <input id="ed-obs" type="text" value={f.observacao} onChange={set('observacao')} disabled={readonly} maxLength={300}
                placeholder={produto.produto_novo ? 'Sabor, tamanho, onde fica na loja…' : 'Algo que a CCI precisa saber'} className={inp} />
            </div>
          </div>

          {produto.motivo_devolucao && (
            <div className="rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 px-3 py-2 text-[12px] text-rose-800 dark:text-rose-300">
              <span className="font-semibold">⚠ Corrigir: </span>{produto.motivo_devolucao}
            </div>
          )}
        </div>

        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3 border-t border-gray-100 dark:border-white/10 bg-gray-50/60 dark:bg-white/[0.02] flex items-center gap-2">
          {!readonly && (
            <button onClick={onRemover} disabled={salvando}
              className="inline-flex items-center gap-1.5 h-11 sm:h-auto sm:py-2 px-2 rounded-lg text-sm font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10">
              <Trash2 className="h-4 w-4" /> Remover
            </button>
          )}
          <div className="flex-1" />
          <button onClick={onClose} disabled={salvando}
            className="rounded-lg px-3 h-11 sm:h-auto sm:py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.06]">
            {readonly ? 'Fechar' : 'Cancelar'}
          </button>
          {!readonly && (
            <button onClick={salvar} disabled={salvando || !(emTanque ? tanquesValidos(litros) : quantidadeValida(qtd)) || validadeIso === null}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 text-white px-4 h-11 sm:h-auto sm:py-2 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
              {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Salvar
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}

// ─── Zona de upload de arquivos ──────────────────────────────
function ZonaArquivos({ titulo, subtitulo, tipo, icone: Icon, cor, arquivos, readonly, onUpload, onRemove, onBaixar }) {
  const inputRef = useRef(null);
  const fotoRef = useRef(null);
  const corClasses = {
    blue:    { bg: 'bg-blue-50 dark:bg-blue-500/10',       text: 'text-blue-600 dark:text-blue-400',       border: 'border-blue-200 dark:border-blue-500/20' },
    emerald: { bg: 'bg-emerald-50 dark:bg-emerald-500/10', text: 'text-emerald-600 dark:text-emerald-400', border: 'border-emerald-200 dark:border-emerald-500/20' },
  }[cor];

  const handleFiles = (files) => {
    Array.from(files || []).forEach(f => onUpload(f));
    if (inputRef.current) inputRef.current.value = '';
    if (fotoRef.current) fotoRef.current.value = '';
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200/60 dark:border-white/10 shadow-sm overflow-hidden">
      <div className={`px-4 py-3 border-b ${corClasses.border} ${corClasses.bg}/40 flex items-center gap-2`}>
        <Icon className={`h-4 w-4 ${corClasses.text}`} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{titulo}</p>
          <p className="text-[10.5px] text-gray-500 dark:text-gray-400">{subtitulo} · {arquivos.length} {arquivos.length === 1 ? 'arquivo' : 'arquivos'}</p>
        </div>
        {!readonly && (
          <>
            {/* Celular/tablet: abre direto a câmera traseira */}
            <button onClick={() => fotoRef.current?.click()}
              className="lg:hidden inline-flex items-center gap-1.5 rounded-lg px-3 h-10 text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700">
              <Camera className="h-4 w-4" /> Tirar foto
            </button>
            <input type="file" ref={fotoRef} className="hidden" accept="image/*" capture="environment"
              onChange={e => handleFiles(e.target.files)} />
            <button onClick={() => inputRef.current?.click()}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${corClasses.bg} ${corClasses.text} hover:opacity-80`}>
              <Upload className="h-3.5 w-3.5" /> Anexar
            </button>
            <input type="file" ref={inputRef} className="hidden"
              multiple accept="application/pdf,image/*,application/xml,text/xml"
              onChange={e => handleFiles(e.target.files)} />
          </>
        )}
      </div>

      {arquivos.length === 0 ? (
        <div className="p-6 text-center text-sm text-gray-400 dark:text-gray-500">Nenhum arquivo anexado</div>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-white/10">
          {arquivos.map(a => (
            <li key={a.id} className="px-4 py-2.5 flex items-center gap-2">
              <File className="h-4 w-4 text-gray-400 dark:text-gray-500 flex-shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] text-gray-800 dark:text-gray-200 truncate" title={a.nome_original}>{a.nome_original}</p>
                <p className="text-[10px] text-gray-400 dark:text-gray-500">{formatTamanho(a.tamanho_bytes)}</p>
              </div>
              <button onClick={() => onBaixar(a)} title="Baixar"
                className="p-2 rounded hover:bg-gray-100 dark:hover:bg-white/[0.05] text-gray-500 dark:text-gray-400">
                <Download className="h-3.5 w-3.5" />
              </button>
              {!readonly && (
                <button onClick={() => onRemove(a)} title="Remover"
                  className="p-2 rounded hover:bg-rose-50 dark:hover:bg-rose-500/10 text-gray-400 dark:text-gray-500 hover:text-rose-600 dark:hover:text-rose-400">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Modal de scan / busca por código de barras ───────────────
// Usa o cache de PRODUTO da Quality. Compatível com leitor USB (que digita
// rápido e dispara Enter no final) ou digitação manual.
// ─── Bloco "Sem boleto?" — alternativa ao anexo ───────────────
// Quando a nota não tem boleto (paga em dinheiro, sem cobrança formal,
// fornecedor não emitiu boleto etc) o cliente pode justificar no lugar
// de anexar. Service exige boleto OU motivo.
const SUGESTOES_SEM_BOLETO = [
  'Nota fiscal paga em dinheiro',
  'Nota fiscal veio sem boleto',
  'Pagamento via PIX direto ao fornecedor',
  'Compra à vista',
];

function MotivoSemBoleto({ valor, temBoletos, readonly, onSalvar }) {
  const [aberto, setAberto] = useState(!!valor && !temBoletos);
  const [texto, setTexto] = useState(valor || '');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => { setTexto(valor || ''); }, [valor]);

  const salvar = async (novoTexto) => {
    if (readonly) return;
    setSalvando(true);
    try { await onSalvar(novoTexto); }
    finally { setSalvando(false); }
  };

  const escolherSugestao = (s) => {
    setTexto(s);
    salvar(s);
  };

  // Se já tem boletos anexados E não há motivo preenchido, esconde o bloco
  // (a regra está satisfeita; mantém UI limpa).
  if (temBoletos && !valor && !aberto) return null;

  const corBg = valor && !temBoletos
    ? 'border-amber-300 dark:border-amber-500/30 bg-amber-50/40 dark:bg-amber-500/[0.06]'
    : 'border-gray-200/60 dark:border-white/10 bg-white dark:bg-slate-900';

  return (
    <div className={`rounded-2xl border shadow-sm overflow-hidden ${corBg}`}>
      <div className="px-4 sm:px-5 py-3 flex items-center gap-2">
        <AlertCircle className={`h-4 w-4 flex-shrink-0 ${valor && !temBoletos ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400 dark:text-gray-500'}`} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            {temBoletos ? 'Observação sobre boletos (opcional)' : 'Não há boleto pra anexar?'}
          </p>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            {temBoletos
              ? 'Caso queira complementar com alguma informação para a CCI.'
              : 'Justifique a ausência. Pode usar uma das sugestões abaixo ou descrever.'}
          </p>
        </div>
        {!readonly && !aberto && !valor && (
          <button onClick={() => setAberto(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-700 dark:text-gray-200 px-3 py-1.5 text-xs font-medium hover:bg-gray-50 dark:hover:bg-white/[0.04]">
            Informar motivo
          </button>
        )}
      </div>

      {(aberto || valor) && (
        <div className="px-4 sm:px-5 pb-4 space-y-2">
          {!readonly && !temBoletos && (
            <div className="flex flex-wrap gap-1.5">
              {SUGESTOES_SEM_BOLETO.map(s => (
                <button key={s} onClick={() => escolherSugestao(s)} disabled={salvando}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 dark:border-amber-500/30 bg-white dark:bg-amber-500/[0.08] text-amber-800 dark:text-amber-300 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-50 dark:hover:bg-amber-500/[0.15]">
                  {s}
                </button>
              ))}
            </div>
          )}
          <textarea value={texto} onChange={e => setTexto(e.target.value)}
            onBlur={e => salvar(e.target.value.trim())}
            disabled={readonly} rows={2}
            placeholder='Ex: "Nota fiscal paga em dinheiro"'
            className="w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 p-3 text-sm focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-100 dark:focus:ring-amber-900/40 disabled:opacity-60" />
          {salvando && <p className="text-[10px] text-gray-400 dark:text-gray-500">Salvando...</p>}
        </div>
      )}
    </div>
  );
}

// ─── Modal de item de uso e consumo (interno, não vai pro estoque) ──
function ModalUsoConsumo({ itemNota = null, vinculo = null, onClose, onAdicionar }) {
  const [descricao, setDescricao] = useState(itemNota?.descricao || '');
  const [qtd, setQtd] = useState(() => (itemNota ? quantidadeInicial(itemNota, vinculo) : estadoQuantidade()));
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape' && !salvando) onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, salvando]);

  const podeSalvar = descricao.trim() && quantidadeValida(qtd);

  const submit = async (e) => {
    e?.preventDefault();
    if (!podeSalvar || salvando) return;
    setSalvando(true);
    try {
      await onAdicionar({
        descricao: descricao.trim(),
        ...colunasQuantidade(qtd),
      });
    } finally { setSalvando(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={salvando ? undefined : onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-md flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-3 px-5 py-4 border-b border-gray-100 dark:border-white/10">
          <div className="h-10 w-10 rounded-lg bg-violet-50 dark:bg-violet-500/15 flex items-center justify-center flex-shrink-0">
            <Briefcase className="h-5 w-5 text-violet-600 dark:text-violet-400" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Item de uso e consumo</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Material consumido pela empresa (não entra no estoque de revenda).
            </p>
          </div>
          <button onClick={onClose} disabled={salvando}
            className="p-2 -mr-1 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-500 dark:text-gray-400 disabled:opacity-50" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={submit} className="px-4 sm:px-5 py-4 space-y-3">
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              Descrição <span className="text-rose-500">*</span>
            </span>
            <input type="text" value={descricao} onChange={e => setDescricao(e.target.value)}
              placeholder="Ex: Papel A4 — 5 resmas"
              className="w-full h-11 px-3 mt-1 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-100 dark:focus:ring-violet-900/40" />
          </label>

          <CampoQuantidadeNf valor={qtd} onChange={setQtd} idBase="uso"
            valorNota={itemNota ? valorDoItem(itemNota) : null} decimal={!!itemNota && aceitaDecimal(itemNota)} />
        </form>

        <div className="px-5 py-3 border-t border-gray-100 dark:border-white/10 bg-gray-50/60 dark:bg-white/[0.02] flex items-center gap-2">
          <button onClick={onClose} disabled={salvando}
            className="rounded-lg px-3 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.06] disabled:opacity-50">
            Cancelar
          </button>
          <div className="flex-1" />
          <button onClick={submit} disabled={!podeSalvar || salvando}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 text-white px-4 py-2 text-sm font-semibold hover:bg-violet-700 disabled:opacity-40 disabled:cursor-not-allowed">
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Briefcase className="h-3.5 w-3.5" />}
            Adicionar à nota
          </button>
        </div>
      </motion.div>
    </div>
  );
}

// ─── Modal de cadastro de produto NOVO (não existe no Webposto) ──
// Cliente preenche descrição, quantidade (ou caixas × unidades) e anexa 2 fotos (produto +
// código de barras). CCI usa as fotos pra cadastrar antes de lançar.
function ModalNovoProduto({ itemNota = null, vinculo = null, sistemaLabel = 'Webposto', onClose, onAdicionar }) {
  const [descricao, setDescricao] = useState(itemNota?.descricao || '');
  const [codigoBarras, setCodigoBarras] = useState(itemNota?.ean_trib || itemNota?.ean || '');
  const [qtd, setQtd] = useState(() => (itemNota ? quantidadeInicial(itemNota, vinculo) : estadoQuantidade()));
  const [fotoProduto, setFotoProduto] = useState(null);
  const [fotoCodigoBarras, setFotoCodigoBarras] = useState(null);
  const [lendoCodigo, setLendoCodigo] = useState(false); // leitura do código pela câmera
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape' && !salvando) onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, salvando]);

  const podeSalvar = descricao.trim() && fotoProduto && fotoCodigoBarras
    && quantidadeValida(qtd);

  const submit = async (e) => {
    e?.preventDefault();
    if (!podeSalvar || salvando) return;
    setSalvando(true);
    try {
      await onAdicionar({
        descricao: descricao.trim(),
        codigoBarras: codigoBarras.trim(),
        quantidade: colunasQuantidade(qtd).quantidade || 1,
        valorUnitario: 0,
        qtdColunas: colunasQuantidade(qtd),
        fotoProduto, fotoCodigoBarras,
      });
    } finally { setSalvando(false); }
  };

  // O que falta (mostrado no rodapé enquanto o botão está desligado)
  const faltando = [
    !descricao.trim() && 'descrição',
    !fotoProduto && 'foto do produto',
    !fotoCodigoBarras && 'foto do código',
    !quantidadeValida(qtd) && 'quantidade',
  ].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onClick={salvando ? undefined : onClose}>
      <motion.div
        initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
        role="dialog" aria-modal="true" aria-labelledby="titulo-produto-novo"
        className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>
        {/* alça da gaveta (celular) */}
        <div className="sm:hidden flex justify-center pt-2" aria-hidden="true"><span className="h-1 w-10 rounded-full bg-gray-300 dark:bg-white/20" /></div>

        {/* Header compacto */}
        <div className="flex items-center gap-3 px-4 sm:px-5 pt-2 sm:pt-4 pb-3 border-b border-gray-100 dark:border-white/10 shrink-0">
          <div className="h-10 w-10 rounded-lg bg-amber-50 dark:bg-amber-500/15 flex items-center justify-center flex-shrink-0">
            <PackagePlus className="h-5 w-5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 id="titulo-produto-novo" className="text-base font-semibold text-gray-900 dark:text-gray-100">Produto novo</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 leading-snug">
              Ainda não cadastrado no {sistemaLabel}. A CCI cadastra com as fotos antes de lançar.
            </p>
          </div>
          <button onClick={onClose} disabled={salvando}
            className="h-10 w-10 -mr-1 flex items-center justify-center rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-500 dark:text-gray-400 disabled:opacity-50" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form */}
        <form id="form-produto-novo" onSubmit={submit} className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4">
          <div>
            <label htmlFor="novo-desc" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">
              Descrição do produto <span className="text-rose-500">*</span>
            </label>
            <input id="novo-desc" type="text" value={descricao} onChange={e => setDescricao(e.target.value)}
              placeholder="Ex.: Óleo Shell Helix 5W30 1L" autoComplete="off" enterKeyHint="next"
              className="w-full h-11 px-3 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-base sm:text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-100 dark:focus:ring-amber-900/40" />
          </div>

          {/* 2 fotos lado a lado, mesma altura */}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">
              Fotos <span className="text-rose-500">*</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <UploadFoto label="Produto" file={fotoProduto} onChange={setFotoProduto} />
              <UploadFoto label="Código de barras" file={fotoCodigoBarras} onChange={setFotoCodigoBarras} />
            </div>
          </div>

          <div>
            <label htmlFor="novo-cb" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">
              Código de barras <span className="normal-case font-normal tracking-normal text-gray-400">(opcional)</span>
            </label>
            {lendoCodigo ? (
              <div className="space-y-2">
                <LeitorCamera
                  onLido={(cb) => { setCodigoBarras(cb); setLendoCodigo(false); }}
                  onErro={() => setLendoCodigo(false)} />
                <button type="button" onClick={() => setLendoCodigo(false)}
                  className="w-full h-10 rounded-lg border border-gray-200 dark:border-white/10 text-sm font-medium text-gray-700 dark:text-gray-300">
                  Digitar o código
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <input id="novo-cb" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" enterKeyHint="done"
                  value={codigoBarras} onChange={e => setCodigoBarras(e.target.value.replace(/\D+/g, ''))}
                  placeholder="789…"
                  className="flex-1 min-w-0 h-11 px-3 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-base sm:text-sm font-mono text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-100 dark:focus:ring-amber-900/40" />
                {CAMERA_DISPONIVEL && (
                  <button type="button" onClick={() => setLendoCodigo(true)}
                    className="h-11 shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-3 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50"
                    aria-label="Ler o código com a câmera">
                    <ScanLine className="h-4 w-4" /> Ler
                  </button>
                )}
              </div>
            )}
          </div>

          <CampoQuantidadeNf valor={qtd} onChange={setQtd} idBase="novo"
            valorNota={itemNota ? valorDoItem(itemNota) : null} decimal={!!itemNota && aceitaDecimal(itemNota)} />
        </form>

        {/* Footer: Cancelar à esquerda, Adicionar à direita (mesma linha) */}
        <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3 border-t border-gray-100 dark:border-white/10 bg-gray-50/60 dark:bg-white/[0.02]">
          {!podeSalvar && faltando.length > 0 && (
            <p className="mb-2 text-[11px] text-gray-500 dark:text-gray-400">Falta: {faltando.join(', ')}.</p>
          )}
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={salvando}
              className="h-11 sm:h-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-4 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.06] disabled:opacity-50">
              Cancelar
            </button>
            <button type="submit" form="form-produto-novo" disabled={!podeSalvar || salvando}
              className="h-11 sm:h-10 flex-1 sm:flex-none sm:ml-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 text-white px-4 text-sm font-semibold hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed">
              {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}
              Adicionar à nota
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// Upload de 1 foto com preview. `capture="environment"` abre câmera traseira
// direto no mobile; desktop cai pro picker normal. Rótulo DENTRO da caixa
// (as duas ficam sempre da mesma altura); com foto: trocar (toque) / remover (×).
function UploadFoto({ label, file, onChange }) {
  const inputRef = useRef(null);
  const previewUrl = useMemo(() => file ? URL.createObjectURL(file) : null, [file]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  return (
    <div className="relative">
      <button type="button" onClick={() => inputRef.current?.click()}
        aria-label={file ? `Trocar foto: ${label}` : `Tirar ou escolher foto: ${label}`}
        className={`w-full h-36 rounded-xl border-2 flex items-center justify-center overflow-hidden transition-colors ${
          file
            ? 'border-emerald-400 dark:border-emerald-500/50'
            : 'border-dashed border-gray-300 dark:border-white/15 bg-gray-50/50 dark:bg-white/[0.02] hover:border-amber-400 dark:hover:border-amber-500/40 hover:bg-amber-50/40 dark:hover:bg-amber-500/[0.06]'
        }`}>
        {previewUrl ? (
          <>
            <img src={previewUrl} alt={label} className="w-full h-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pt-5 pb-1.5 text-left">
              <span className="flex items-center gap-1 text-[11px] font-semibold text-white"><CheckCircle2 className="h-3.5 w-3.5" /> {label}</span>
              <span className="block text-[10px] text-white/80">Toque para trocar</span>
            </span>
          </>
        ) : (
          <span className="flex flex-col items-center gap-1.5 px-2 text-center">
            <ImagePlus className="h-7 w-7 text-gray-400 dark:text-gray-500" />
            <span className="text-[13px] font-semibold text-gray-700 dark:text-gray-300 leading-tight">{label}</span>
            <span className="text-[11px] text-gray-500 dark:text-gray-400">Tirar foto</span>
          </span>
        )}
      </button>
      {file && (
        <button type="button" onClick={() => onChange(null)} aria-label={`Remover foto: ${label}`}
          className="absolute top-1.5 right-1.5 h-8 w-8 flex items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/75">
          <X className="h-4 w-4" />
        </button>
      )}
      <input ref={inputRef} type="file" className="hidden"
        accept="image/*" capture="environment"
        onChange={e => { onChange(e.target.files?.[0] || null); e.target.value = ''; }} />
    </div>
  );
}

// Câmera: componente compartilhado (nativo ou ZXing/WebAssembly — funciona no iPhone).
const CAMERA_DISPONIVEL = CAMERA_OK;

function ModalScanProduto({ cliente, empresaCodigo = null, empresaCadastro = null, origem = 'webposto', redeId, onClose, onAdicionar, onErro, codigoInicial = '', itemNota = null, vinculo = null, cego = false, onProdutoNovo, onUsoConsumo }) {
  // Conferindo um item da nota: a quantidade começa em branco (o recebedor conta e digita).
  const qtdPadrao = () => (itemNota ? quantidadeInicial(itemNota, vinculo) : estadoQuantidade());
  const [salvando, setSalvando] = useState(false);
  const ehAutosystem = origem === 'autosystem';
  const sistemaLabel = ehAutosystem ? 'Autosystem' : 'Webposto';
  const [codigo, setCodigo] = useState(codigoInicial);
  const [buscando, setBuscando] = useState(false);
  const [produto, setProduto] = useState(null);  // produto encontrado
  const [resultados, setResultados] = useState([]); // múltiplos (busca por descrição)
  const [naoEncontrado, setNaoEncontrado] = useState(false);
  const [qtd, setQtd] = useState(qtdPadrao); // unidades ou caixas × unidades
  const [embLembrada, setEmbLembrada] = useState(null);       // { embalagem_tipo, unidades } da rede
  const [bonificacao, setBonificacao] = useState(false);
  const [modoCamera, setModoCamera] = useState(false);
  const inputRef = useRef(null);
  const cameraButtonRef = useRef(null);
  // Combustível (278): os tanques da unidade. A empresa é a do CADASTRO — no
  // Autosystem o empresa_codigo da nota é outro número.
  const [tanques, setTanques] = useState({ carregando: true, erro: '', lista: [] });
  const [litros, setLitros] = useState([]);  // litros por tanque do combustível escolhido
  const chaveApiId = cliente?.chave_api_id;
  const carregarTanques = useCallback(async () => {
    setTanques({ carregando: true, erro: '', lista: [] });
    try {
      const lista = await listarTanques({ origem, chaveApiId, redeId, empresaCodigo: empresaCadastro });
      setTanques({ carregando: false, erro: '', lista });
    } catch (err) {
      setTanques({ carregando: false, erro: err.message || String(err), lista: [] });
    }
  }, [origem, chaveApiId, redeId, empresaCadastro]);
  useEffect(() => { carregarTanques(); }, [carregarTanques]);

  const itemCombustivel = !!itemNota && pareceCombustivel(itemNota);
  const tanquesProduto = useMemo(() => tanquesDoProduto(tanques.lista, idDoProduto(produto, origem)), [tanques.lista, produto, origem]);
  const combustiveis = useMemo(() => combustiveisDaUnidade(tanques.lista), [tanques.lista]);
  const emTanque = tanquesProduto.length > 0;
  const ehCombustivel = emTanque || itemCombustivel || pareceCombustivel(produto);
  // Veio da lista (sem busca digitada): a tela fica só com os tanques.
  const combustivelEscolhido = emTanque && !codigo.trim();
  useEffect(() => { setLitros(estadoTanques(tanquesProduto)); }, [tanquesProduto]);

  const buscaSeq = useRef(0);       // ignora respostas de buscas antigas
  const ultimoBuscado = useRef(''); // não repete a mesma busca

  // Detecta dispositivo touch (mobile/tablet). Em touch + câmera disponível,
  // o foco vai pro botão "Escanear" — evita teclado virtual saltando ao abrir.
  // No desktop ou sem câmera, mantém foco no input (UX de leitor USB).
  useEffect(() => {
    if (modoCamera) return;
    const isTouch = typeof window !== 'undefined'
      && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    const alvo = (isTouch && CAMERA_DISPONIVEL) ? cameraButtonRef.current : inputRef.current;
    setTimeout(() => alvo?.focus(), 50);
  }, [modoCamera]);

  // Fecha ao ESC.
  useEffect(() => {
    const handler = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  // Seleciona um produto do resultado (auto quando 1 match, ou clique na lista).
  const selecionarProduto = (p) => {
    setProduto(p);
    setResultados([]);
    setNaoEncontrado(false);
    aplicarEmbalagemLembrada(p?.codigo_barra);
  };

  // A rede já recebeu este código em caixa/fardo? Já abre com "1 caixa × N".
  const aplicarEmbalagemLembrada = async (codBarra) => {
    setEmbLembrada(null);
    if (!codBarra) return;
    const e = await nfService.buscarEmbalagemLembrada(codBarra);
    if (!e) return;
    setEmbLembrada(e);
    if (itemNota) {
      setQtd(q => (q.modo === 'embalagem' && !q.unidades_por_embalagem
        ? { ...q, embalagem_tipo: e.embalagem_tipo || q.embalagem_tipo, unidades_por_embalagem: String(e.unidades) } : q));
      return;
    }
    setQtd(estadoQuantidade({ quantidade: e.unidades, embalagem_qtd: 1, embalagem_tipo: e.embalagem_tipo, unidades_por_embalagem: e.unidades }));
  };

  // Busca automática (debounce) ao digitar/escanear; Enter busca na hora.
  // Código de barras (só dígitos ≥ 6) acha 1 produto; descrição devolve lista.
  const buscar = async (codigoArg) => {
    const cb = String(codigoArg ?? codigo).trim();
    if (!cb) return;
    ultimoBuscado.current = cb;
    const seq = ++buscaSeq.current;
    const atual = () => seq === buscaSeq.current;
    setBuscando(true);
    setProduto(null);
    setResultados([]);
    setNaoEncontrado(false);
    try {
      if (ehAutosystem) {
        if (!redeId) throw new Error('Rede Autosystem não configurada');
        // Código só de dígitos (>= 6) → busca por código de barras; caso
        // contrário busca por descrição/código (retorna lista pra escolher).
        const ehCodBarra = /^\d{6,}$/.test(cb);
        const lista = await autosystemService.buscarProdutoAutosystem(
          redeId, ehCodBarra ? { codigoBarra: cb } : { termo: cb },
        );
        if (!atual()) return;
        if (!lista || lista.length === 0) setNaoEncontrado(true);
        else if (lista.length === 1) selecionarProduto(lista[0]);
        else setResultados(lista);
        return;
      }
      // Webposto: catálogo Quality (em cache) por código de barras, código ou descrição.
      if (!cliente?.chave_api_id) {
        onErro?.('Integração Webposto não configurada');
        return;
      }
      const chaves = await mapService.listarChavesApi();
      const chave = chaves.find(c => c.id === cliente.chave_api_id);
      if (!chave?.chave) throw new Error('Chave API não encontrada');
      // só produtos ativos na empresa da nota
      const lista = await qualityApi.buscarProdutosPorTermo(chave.chave, cb, { empresaCodigo });
      if (!atual()) return;
      if (!lista.length) setNaoEncontrado(true);
      else if (lista.length === 1) selecionarProduto(lista[0]);
      else setResultados(lista);
    } catch (err) {
      if (atual()) onErro?.('Erro ao buscar: ' + (err.message || err));
    } finally { if (atual()) setBuscando(false); }
  };

  // Dispara sozinha: código de barras completo quase na hora; texto a partir
  // de 3 letras, depois de uma pausa na digitação.
  useEffect(() => {
    const termo = codigo.trim();
    if (modoCamera || termo === ultimoBuscado.current) return undefined;
    const ehCodBarra = /^\d{6,}$/.test(termo);
    if (!ehCodBarra && termo.length < 3) return undefined;
    const t = setTimeout(() => buscar(termo), ehCodBarra ? 250 : 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codigo, modoCamera]);

  const termoEhCodBarra = /^\d{6,}$/.test(codigo.trim());
  // Código interno do SISTEMA: Webposto = referenciaCodigo (o `codigo` da API é
  // o ID do banco); Autosystem = codigo (o `grid` é que é o ID do banco).
  const codigoSistema = (p) => {
    if (!p) return '';
    const v = ehAutosystem ? p.codigo : (p.codigo_interno ?? p.referenciaCodigo);
    return v != null ? String(v) : '';
  };

  const podeConfirmar = emTanque ? tanquesValidos(litros)
    : !(produto && ehCombustivel && tanques.carregando) && quantidadeValida(qtd);

  const confirmar = async () => {
    if ((!produto && !naoEncontrado) || salvando || !podeConfirmar) return;
    setSalvando(true);
    try {
      // Não encontrado: o que foi digitado é código de barras (só dígitos) ou descrição
      await onAdicionar({
        codigo_barras: produto?.codigo_barra || (termoEhCodBarra ? codigo.trim() : ''),
        codigo_interno: codigoSistema(produto),
        descricao: produto?.nome || (!produto && !termoEhCodBarra ? codigo.trim() : '') || itemNota?.descricao || '',
        ...(emTanque ? colunasTanques(litros) : colunasQuantidade(qtd)),
        bonificacao,
      });
    } finally { setSalvando(false); }
  };

  const limparEResearch = () => {
    setProduto(null); setResultados([]); setNaoEncontrado(false); setCodigo(''); setQtd(qtdPadrao()); setBonificacao(false); setEmbLembrada(null);
    ultimoBuscado.current = '';
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
        className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-start gap-3 px-4 sm:px-5 py-4 border-b border-gray-100 dark:border-white/10 shrink-0">
          <div className="h-10 w-10 rounded-lg bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center flex-shrink-0">
            <ScanLine className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">{itemNota ? `Conferir item ${itemNota.n_item}` : 'Adicionar produto'}</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {itemNota ? <><strong className="text-gray-700 dark:text-gray-200">{itemNota.descricao}</strong>{!cego && <> · na nota: {Number(itemNota.quantidade).toLocaleString('pt-BR')} {itemNota.unidade}</>}</> : 'Escaneie o código de barras ou digite o código ou a descrição do produto.'}
            </p>
          </div>
          <button onClick={onClose} className="p-2 -mr-1 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-500 dark:text-gray-400" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modo câmera (mobile com BarcodeDetector) */}
        <div className="flex-1 overflow-y-auto overscroll-contain">
        {modoCamera ? (
          <div className="px-4 sm:px-5 pt-4">
            <LeitorCamera
              onLido={(cb) => {
                setCodigo(cb);
                setModoCamera(false);
                buscar(cb);
              }}
              onErro={(msg) => { onErro?.(msg); setModoCamera(false); }}
            />
            <div className="flex items-center justify-between mt-2">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">Aponte o código de barras para a câmera</p>
              <button onClick={() => setModoCamera(false)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-gray-100">
                <Keyboard className="h-3.5 w-3.5" /> Digitar
              </button>
            </div>
          </div>
        ) : !combustivelEscolhido && (
          /* Modo input manual / leitor USB */
          <div className="px-4 sm:px-5 pt-4">
            {/* Combustível não tem código de barras: escolhe entre os da unidade */}
            {itemCombustivel && !produto && (!codigo.trim() || naoEncontrado) && combustiveis.length > 0 && (
              <div className="mb-4">
                <EscolhaCombustivel combustiveis={combustiveis} titulo="Qual combustível chegou?" onEscolher={selecionarProduto} />
              </div>
            )}
            {itemCombustivel && !produto && tanques.carregando && (
              <p className="mb-4 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300" role="status">
                <Loader2 className="h-4 w-4 animate-spin" /> Buscando os combustíveis desta unidade…
              </p>
            )}
            {CAMERA_DISPONIVEL && !itemCombustivel && (
              <button ref={cameraButtonRef} onClick={() => setModoCamera(true)}
                className="w-full mb-3 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white px-4 py-3.5 text-sm font-bold shadow-lg shadow-blue-500/30 hover:shadow-xl hover:shadow-blue-500/40 transition-all ring-1 ring-blue-400/40 focus:outline-none focus:ring-2 focus:ring-blue-300 dark:focus:ring-blue-400">
                <Camera className="h-5 w-5" />
                Escanear com a câmera
              </button>
            )}
            {CAMERA_DISPONIVEL && !itemCombustivel && (
              <div className="flex items-center gap-2 my-3">
                <div className="h-px flex-1 bg-gray-200 dark:bg-white/10" />
                <span className="text-[10px] uppercase tracking-wider text-gray-400 dark:text-gray-500 font-semibold">ou digite</span>
                <div className="h-px flex-1 bg-gray-200 dark:bg-white/10" />
              </div>
            )}
            <label htmlFor="busca-produto-nf" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">
              {itemCombustivel ? 'Ou busque pelo nome ou código' : 'Código de barras, código ou descrição'}
            </label>
            {/* Busca sozinha ao digitar; Enter (leitor USB) busca na hora */}
            <form onSubmit={e => { e.preventDefault(); buscar(); }} className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
              <input id="busca-produto-nf" ref={inputRef} type="search" value={codigo} enterKeyHint="search" autoComplete="off"
                onChange={e => { setCodigo(e.target.value); setProduto(null); setResultados([]); setNaoEncontrado(false); }}
                placeholder={itemCombustivel ? 'Ex.: gasolina' : 'Ex.: 7891234567890 ou óleo 20w50'}
                className={`w-full h-11 pl-9 pr-10 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-base text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40 ${termoEhCodBarra ? 'font-mono' : ''}`} />
              {buscando && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" aria-label="Buscando" />}
            </form>
            <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">A busca é automática. Na descrição, digite pelo menos 3 letras.</p>
          </div>
        )}

        {/* Resultado */}
        <div className="px-4 sm:px-5 pb-4 pt-3 min-h-[140px]">
          {(produto || naoEncontrado || resultados.length > 0) && (
            <div className="mb-2 flex justify-end">
              <button type="button" onClick={limparEResearch}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline">
                {combustivelEscolhido ? 'Trocar o combustível' : 'Limpar e buscar outro'}
              </button>
            </div>
          )}
          {!itemNota && !produto && !codigo.trim() && combustiveis.length > 0 && (
            <EscolhaCombustivel combustiveis={combustiveis} titulo="É combustível? Escolha aqui" onEscolher={selecionarProduto} />
          )}
          {!produto && !naoEncontrado && !buscando && resultados.length === 0 && !(!codigo.trim() && (itemCombustivel || (!itemNota && combustiveis.length > 0))) && (
            <p className="text-xs text-gray-400 dark:text-gray-500 italic text-center py-8">
              {codigo.trim() && !termoEhCodBarra && codigo.trim().length < 3 ? 'Continue digitando…' : 'Aguardando código ou descrição…'}
            </p>
          )}

          {buscando && (
            <div className="flex items-center justify-center gap-2 text-sm text-gray-500 dark:text-gray-400 py-8">
              <Loader2 className="h-4 w-4 animate-spin" /> Buscando no catálogo {sistemaLabel}...
            </div>
          )}

          {/* Múltiplos resultados (busca por descrição) — escolher um */}
          {resultados.length > 1 && !produto && (
            <div className="mb-3 rounded-xl border border-gray-200 dark:border-white/10 overflow-hidden">
              <p className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-white/[0.03] border-b border-gray-100 dark:border-white/10">
                {resultados.length >= 30 ? 'Mais de 30 produtos — refine a busca ou escolha' : `${resultados.length} produtos — escolha um`}
              </p>
              <ul className="max-h-56 overflow-y-auto divide-y divide-gray-100 dark:divide-white/10">
                {resultados.map((p) => (
                  <li key={p.grid ?? `${p.codigo}-${p.codigo_barra}`}>
                    <button type="button" onClick={() => selecionarProduto(p)}
                      className="w-full text-left px-3 py-2.5 hover:bg-blue-50/50 dark:hover:bg-blue-500/10 transition-colors">
                      <p className="text-[13px] font-medium text-gray-900 dark:text-gray-100 line-clamp-2">{p.nome || '—'}</p>
                      <p className="text-[10.5px] text-gray-400 dark:text-gray-500 font-mono truncate">
                        Cód {codigoSistema(p) || '—'}
                        {p.codigo_barra && <span> · {p.codigo_barra}</span>}
                        {(p.preco_custo ?? p.precoCusto) != null && <span> · custo {formatCurrency(p.preco_custo ?? p.precoCusto)}</span>}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {naoEncontrado && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 p-3 mb-3">
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 mb-1">Produto não encontrado no catálogo</p>
              <p className="text-xs text-amber-700 dark:text-amber-300/80">
                Nada encontrado no {sistemaLabel} para <span className={termoEhCodBarra ? 'font-mono' : 'font-semibold'}>{codigo.trim()}</span>.
                Você pode adicionar mesmo assim {itemNota ? '(vai com a descrição da nota)' : termoEhCodBarra ? '(preencha a descrição na tabela)' : '(vai com essa descrição)'} ou tentar outra busca.
                {itemNota && ' Se ele não existe no sistema, use Produto novo.'}
              </p>
            </div>
          )}

          {produto && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 p-3 mb-3">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200 truncate">{produto.nome || '—'}</p>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300/80 font-mono">
                    Cód {codigoSistema(produto) || '—'}
                    {produto.grupoNome && <span> · {produto.grupoNome}</span>}
                    {produto.unidadeMedida && <span> · {produto.unidadeMedida}</span>}
                  </p>
                </div>
              </div>
            </div>
          )}

          {(produto || naoEncontrado) && (
            <>
              {/* Bonificação — informação para a CCI, NÃO altera o valor */}
              <label className={`flex items-center gap-2 h-10 px-3 rounded-lg border cursor-pointer mb-2 transition-colors ${
                bonificacao
                  ? 'border-pink-300 dark:border-pink-500/40 bg-pink-50 dark:bg-pink-500/10'
                  : 'border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800/50'
              }`}>
                <input type="checkbox" checked={bonificacao}
                  onChange={e => setBonificacao(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-pink-600 focus:ring-pink-400" />
                <span className={`text-sm font-medium ${bonificacao ? 'text-pink-800 dark:text-pink-300' : 'text-gray-700 dark:text-gray-300'}`}>
                  Produto em bonificação
                </span>
                <span className="hidden sm:inline text-[10.5px] text-gray-500 dark:text-gray-400 ml-auto">(CCI lança como bonificação)</span>
              </label>

              {/* Combustível sem os tanques: avisa, e o total em litros vai assim mesmo */}
              {produto && ehCombustivel && tanques.carregando && (
                <p className="flex items-center gap-2 py-3 text-sm text-gray-600 dark:text-gray-300" role="status">
                  <Loader2 className="h-4 w-4 animate-spin" /> Buscando os tanques deste combustível…
                </p>
              )}
              {produto && ehCombustivel && !emTanque && !tanques.carregando && (
                <div className="mb-2 rounded-lg border border-amber-200 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-500/10 p-3 text-[13px] text-amber-900 dark:text-amber-200" role="status">
                  {tanques.erro ? (
                    <>
                      <p>Não foi possível buscar os tanques no {sistemaLabel}. Tente de novo ou informe só o total de litros.</p>
                      <button type="button" onClick={carregarTanques} className="mt-1 h-10 font-semibold underline underline-offset-2">Tentar de novo</button>
                    </>
                  ) : <p>Nenhum tanque deste combustível está cadastrado no {sistemaLabel} para esta unidade. Confira o produto escolhido ou informe só o total de litros.</p>}
                </div>
              )}

              {embLembrada && !emTanque && (
                <p className="text-[11.5px] text-blue-700 dark:text-blue-300 -mb-1">
                  A rede já recebeu este produto em {nomeEmbalagem(embLembrada.embalagem_tipo, 1)} com {embLembrada.unidades} un — confira a quantidade.
                </p>
              )}
              {emTanque ? (
                <CampoTanquesNf valor={litros} onChange={setLitros} idBase="scan-tq"
                  litrosNota={itemNota && !cego ? litrosDaNota(itemNota) : null} valorNota={itemNota ? valorDoItem(itemNota) : null} />
              ) : !(produto && ehCombustivel && tanques.carregando) && (
                <CampoQuantidadeNf valor={qtd} onChange={setQtd} idBase="scan"
                  valorNota={itemNota ? valorDoItem(itemNota) : null} decimal={!!itemNota && aceitaDecimal(itemNota)} />
              )}
            </>
          )}

          {/* Item da nota que não é revenda cadastrada */}
          {itemNota && !produto && !modoCamera && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={onProdutoNovo}
                className="h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[13px] font-semibold hover:bg-amber-100 dark:hover:bg-amber-500/20">
                <PackagePlus className="h-4 w-4" /> Produto novo
              </button>
              <button type="button" onClick={onUsoConsumo}
                className="h-11 inline-flex items-center justify-center gap-1.5 rounded-lg border border-violet-300 dark:border-violet-500/40 bg-violet-50 dark:bg-violet-500/10 text-violet-800 dark:text-violet-300 text-[13px] font-semibold hover:bg-violet-100 dark:hover:bg-violet-500/20">
                <Briefcase className="h-4 w-4" /> Uso e consumo
              </button>
            </div>
          )}
        </div>

        </div>

        {/* Footer */}
        {/* Cancelar à esquerda, Adicionar à direita — sempre na mesma linha */}
        <div className="shrink-0 px-4 sm:px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3 border-t border-gray-100 dark:border-white/10 bg-gray-50/60 dark:bg-white/[0.02] flex items-center justify-between gap-2">
          <button onClick={onClose}
            className="rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 px-4 h-11 sm:h-10 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.06]">
            Cancelar
          </button>
          <button onClick={confirmar} disabled={salvando || (!produto && !naoEncontrado) || !podeConfirmar}
            className="inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-lg bg-blue-600 text-white px-4 h-11 sm:h-10 text-sm font-semibold hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed">
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : itemNota ? <CheckCircle2 className="h-4 w-4" /> : <Plus className="h-4 w-4" />} {itemNota ? 'Confirmar item' : 'Adicionar à nota'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function formatTamanho(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
