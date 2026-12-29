// ─── Asaas API client ───────────────────────────────────────
// Tudo passa pela Edge asaas-proxy, que lê a chave no servidor. NUNCA chamar o
// Asaas direto do navegador (nem por proxy do Vite/Vercel): ele detecta e
// INVALIDA a chave. Rota nova precisa entrar em supabase/functions/_shared/asaasRotas.js.
//
// `conexao` (1º parâmetro de todas): a config salva ({ id }) ou, na tela de
// configuração, a chave ainda não salva ({ ambiente, api_key }).
//
// Docs: https://docs.asaas.com/reference
import { supabase } from '../lib/supabase';

async function request(conexao, metodo, caminho, corpo = null, query = null) {
  const origem = conexao?.api_key?.trim()
    ? { ambiente: conexao.ambiente, api_key: conexao.api_key }
    : { config_id: conexao?.id };
  const { data, error } = await supabase.functions.invoke('asaas-proxy', {
    body: { ...origem, metodo, caminho, corpo, query },
  });
  if (error) {
    let msg = '';
    try { msg = (await error.context.json())?.error; } catch { /* sem corpo JSON */ }
    throw new Error(msg || 'Falha ao falar com o Asaas. Tente de novo.');
  }
  return data?.dados ?? null;
}

// ─── Connection test ────────────────────────────────────────
export async function testarConexao(conexao) {
  return request(conexao, 'GET', '/finance/balance');
}

// ─── Customers ──────────────────────────────────────────────
export async function listarCustomers(conexao, { limit = 50, offset = 0, name, cpfCnpj } = {}) {
  return request(conexao, 'GET', '/customers', null, { limit, offset, name, cpfCnpj });
}

export async function criarCustomer(conexao, { name, cpfCnpj, email, phone, mobilePhone, address, addressNumber, complement, province, postalCode, city, state, externalReference, notificationDisabled }) {
  return request(conexao, 'POST', '/customers', {
    name, cpfCnpj, email, phone, mobilePhone,
    address, addressNumber, complement, province, postalCode,
    city, state, externalReference, notificationDisabled,
  });
}

// PUT /customers/:id — atualiza apenas os campos passados.
export async function atualizarCustomer(conexao, customerId, campos) {
  return request(conexao, 'PUT', `/customers/${customerId}`, campos);
}

export async function buscarCustomer(conexao, customerId) {
  if (!customerId) return null;
  return request(conexao, 'GET', `/customers/${customerId}`);
}

export async function buscarCustomerPorCnpj(conexao, cpfCnpj) {
  const res = await listarCustomers(conexao, { cpfCnpj, limit: 1 });
  return res?.data?.[0] || null;
}

// Calcula o diff entre o que TEMOS (nosso) e o que ESTÁ no Asaas (deles).
// Regra: só sobrescreve quando temos valor preenchido. Campo vazio do
// nosso lado NÃO apaga o que está lá (evita perder dado bom).
//
// Comparação tolerante: trim em string, normaliza dígitos em CEP/CPF,
// considera null/undefined/'' como iguais entre si.
function _norm(v)   { return v == null ? '' : String(v).trim(); }
function _digits(v) { return _norm(v).replace(/\D/g, ''); }

export function diffCustomer(nosso, deles) {
  const update = {};
  const pares = [
    ['email',         _norm(nosso.email),                  _norm(deles?.email)],
    ['address',       _norm(nosso.address),                _norm(deles?.address)],
    ['addressNumber', _norm(nosso.addressNumber),          _norm(deles?.addressNumber)],
    ['complement',    _norm(nosso.complement),             _norm(deles?.complement)],
    ['province',      _norm(nosso.province),               _norm(deles?.province)],
    ['city',          _norm(nosso.city),                   _norm(deles?.city)],
    ['state',         _norm(nosso.state),                  _norm(deles?.state)],
    ['postalCode',    _digits(nosso.postalCode),           _digits(deles?.postalCode)],
    ['phone',         _digits(nosso.phone),                _digits(deles?.phone)],
    ['mobilePhone',   _digits(nosso.mobilePhone),          _digits(deles?.mobilePhone)],
  ];
  for (const [campo, novo, atual] of pares) {
    if (novo && novo !== atual) update[campo] = nosso[campo];
  }
  return update;
}

export async function encontrarOuCriarCustomer(conexao, clienteData) {
  const limpo = (clienteData.cpfCnpj || '').replace(/\D/g, '');
  if (limpo) {
    const existente = await buscarCustomerPorCnpj(conexao, limpo);
    if (existente) {
      // Sincroniza endereço/contato se houver divergência
      const update = diffCustomer(clienteData, existente);
      if (Object.keys(update).length > 0) {
        try {
          return await atualizarCustomer(conexao, existente.id, update);
        } catch {
          // Se a atualização falhar, mantém o customer existente
          // (não bloqueia a emissão por causa de sync de endereço)
          return existente;
        }
      }
      return existente;
    }
  }
  return criarCustomer(conexao, { ...clienteData, cpfCnpj: limpo });
}

// ─── Municipal Services (servicos municipais do prefeitura) ─
export async function listarMunicipalServices(conexao, { description, limit = 50, offset = 0 } = {}) {
  return request(conexao, 'GET', '/invoices/municipalServices', null, { description, limit, offset });
}

// ─── Invoices (NFS-e) ───────────────────────────────────────
export async function listarInvoices(conexao, { status, customer, effectiveDate, limit = 20, offset = 0 } = {}) {
  return request(conexao, 'GET', '/invoices', null, { status, customer, effectiveDate, limit, offset });
}

export async function buscarInvoice(conexao, id) {
  return request(conexao, 'GET', `/invoices/${id}`);
}

// Criar NFS-e (nao emite ainda, fica como SCHEDULED ate effectiveDate).
// Suporta o NOVO formato Portal Nacional NFS-e (PNFS-e) via `nationalServiceCode`
// (ex: "17.03.03" — código NBS). Mantém compat com os campos municipais
// legados — só envia os que estiverem preenchidos.
// Campos de serviço (confirmado na API do Asaas):
//  - municipalServiceCode / municipalServiceId / municipalServiceName → RAIZ do
//    payload. É o CÓDIGO DE SERVIÇO MUNICIPAL (o que a prefeitura valida). Um de
//    Code/Id é obrigatório; Name também é obrigatório.
//  - nbsCode → DENTRO de `taxes`. É o NBS (Nomenclatura Brasileira de Serviços),
//    campo SEPARADO e opcional (exigido por algumas prefeituras / Portal Nacional).
// NÃO confundir os dois: mandar o NBS como municipalServiceCode faz o portal
// responder "Não foi possível localizar CodigoServicoMunicipal ...".
export async function criarInvoice(conexao, {
  customer,
  serviceDescription,
  observations,
  value,
  deductions = 0,
  effectiveDate,
  serie,                      // Série da NF (1-6 alfanuméricos, ex: "1" ou "NFS-E")
  // ─── Serviço municipal (raiz) ──────────────
  municipalServiceId,
  municipalServiceCode,       // ex: "17.03.03" — código municipal, NÃO o NBS
  municipalServiceName,
  municipalServiceDescription,
  // ─── NBS (vai dentro de taxes) ─────────────
  nbsCode,                    // ex: "1.1806.40.00" — opcional
  nationalServiceCode,        // legado — alguns cenários aceitam na raiz; mantido best-effort
  // impostos retidos (%)
  taxes = null,  // { retainedIss, iss, cofins, csll, inss, ir, pis }
  externalReference,
}) {
  const payload = {
    customer, serviceDescription, observations, value, deductions, effectiveDate,
    taxes, externalReference,
  };
  // NBS entra DENTRO de taxes (schema do Asaas). Mantemos também nationalServiceCode
  // na raiz por compat (cenários antigos que o aceitavam lá).
  if (nbsCode) payload.taxes = { ...(taxes || {}), nbsCode };
  if (nationalServiceCode) payload.nationalServiceCode = nationalServiceCode;
  if (serie)               payload.serie = serie;
  if (municipalServiceId)          payload.municipalServiceId          = municipalServiceId;
  if (municipalServiceCode)        payload.municipalServiceCode        = municipalServiceCode;
  if (municipalServiceName)        payload.municipalServiceName        = municipalServiceName;
  if (municipalServiceDescription) payload.municipalServiceDescription = municipalServiceDescription;
  return request(conexao, 'POST', '/invoices', payload);
}

// Cancelar uma NFS-e
export async function cancelarInvoice(conexao, id, reason = 'Cancelamento solicitado') {
  return request(conexao, 'POST', `/invoices/${id}/cancel`, {
    description: reason,
  });
}

// Autorizar/emitir uma NFS-e agendada imediatamente
export async function autorizarInvoice(conexao, id) {
  return request(conexao, 'POST', `/invoices/${id}/authorize`);
}
