// Ferramentas → Exportação Contábil (admin nível 3)
// Ferramenta para exportar os dados financeiros dos CLIENTES da CCI: busca a
// tabela `movto` do Autosystem (via túnel Cloudflare), faz o de/para das contas
// gerenciais → contas contábeis (plano importado) e gera o arquivo no layout da
// contabilidade do cliente.
//
// Abas: Plano Contábil (cadastro/import) · De/Para · Exportação.
import { useState } from 'react';
import { FolderTree, ArrowLeftRight, FileDown } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import AbasPagina from '../components/ui/AbasPagina';
import Toast from '../components/ui/Toast';
import AbaPlanoContabil from '../components/exportacaoContabil/AbaPlanoContabil';
import AbaDePara from '../components/exportacaoContabil/AbaDePara';
import AbaExportacao from '../components/exportacaoContabil/AbaExportacao';

const ABAS = [
  { key: 'plano',     label: 'Plano Contábil', icon: FolderTree },
  { key: 'de-para',   label: 'De/Para',        icon: ArrowLeftRight },
  { key: 'exportar',  label: 'Exportação',     icon: FileDown },
];

export default function AdminExportacaoContabil() {
  const [aba, setAba] = useState('plano');
  const [toast, setToast] = useState({ show: false, type: 'success', message: '' });
  const showToast = (type, message) => {
    setToast({ show: true, type, message });
    setTimeout(() => setToast(t => ({ ...t, show: false })), 3500);
  };

  return (
    <div>
      <Toast {...toast} onClose={() => setToast(t => ({ ...t, show: false }))} />
      <PageHeader
        title="Exportação Contábil"
        description="Exporte os dados financeiros dos clientes para o layout da contabilidade"
      />

      <AbasPagina rotulo="Exportação contábil" ativa={aba} onTrocar={setAba} margem="mb-5"
        abas={ABAS.map(a => ({ id: a.key, rotulo: a.label, Icon: a.icon }))}>
        {aba === 'plano' && <AbaPlanoContabil showToast={showToast} />}
        {aba === 'de-para' && <AbaDePara showToast={showToast} />}
        {aba === 'exportar' && <AbaExportacao showToast={showToast} />}
      </AbasPagina>
    </div>
  );
}
