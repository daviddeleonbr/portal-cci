// Ponte SEFAZ (Vercel, Node.js) — só faz a chamada SOAP com o certificado do cliente.
// Também faz GET na NFS-e Nacional (ADN: distribuição e DANFSe, migration 266):
// mesmo mTLS com o A1, mas REST (JSON ou PDF) em vez de SOAP.
//
// Por que existe: os servidores da SEFAZ (IIS) pedem o certificado do cliente no
// meio da conexão (renegociação TLS) e o de eventos só aceita cifras CBC. O Deno
// das Edge Functions do Supabase não faz nenhuma das duas; o Node (OpenSSL) faz.
// Toda a lógica (certificado no Vault, assinatura, regras) fica nas Edge Functions
// do Supabase (_shared/sefaz.ts: nf-sefaz, nf-xml, nf-manifestacao-sync); aqui só
// passa o pedido adiante. Portal CCI: migration 264, DECISIONS D33.
//
// Segurança:
//   - só aceita quem tem o segredo (SEFAZ_PONTE_SEGREDO, o mesmo nas secrets do Supabase);
//   - só fala com os endereços da SEFAZ abaixo (não é um proxy aberto);
//   - não grava nada: o certificado vive só durante a chamada.
import https from 'node:https';
import tls from 'node:tls';
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';

const PERMITIDOS = new Set(['www1.nfe.fazenda.gov.br', 'www.nfe.fazenda.gov.br']);
// NFS-e Nacional (ADN): só GET (consulta), sem corpo
const PERMITIDOS_REST = new Set(['adn.nfse.gov.br', 'adn.producaorestrita.nfse.gov.br']);

// O servidor de eventos usa a raiz nova do Let's Encrypt ("Root YR", 2025), que
// ainda não está na lista de raízes do Node. Vai junto com as padrão.
const RAIZ_LETS_ENCRYPT_YR = `-----BEGIN CERTIFICATE-----
MIIFKTCCAxGgAwIBAgIRAOxGNJNgz0sP+KmC2Tqpyj0wDQYJKoZIhvcNAQELBQAw
LjELMAkGA1UEBhMCVVMxDTALBgNVBAoTBElTUkcxEDAOBgNVBAMTB1Jvb3QgWVIw
HhcNMjUwOTAzMDAwMDAwWhcNNDUwOTAyMjM1OTU5WjAuMQswCQYDVQQGEwJVUzEN
MAsGA1UEChMESVNSRzEQMA4GA1UEAxMHUm9vdCBZUjCCAiIwDQYJKoZIhvcNAQEB
BQADggIPADCCAgoCggIBANvGJnN78CTJdWL3+eGfsLN5TrNBJs+VH9hRXqRbwxu9
sGNiB0BD1fcOxbSUQCJIM1xE13Db+5Cw1w0s0EBYsvuIP/6joF0w8cuImbgR1OGg
YbSQ4OpzI+DG8SGuTlcE873OCS+kh3srlo6vl43M5OJg4Aeo1sfHp6kTJDoIiFBN
JAY+OKfX/FUvYKuhjT+no49lmqmupSBI5PkBQiqrEGtWU5uxU/cQWHGu8jSjFBzn
ZqvbNPLMXMLFxCb3WTfrJBXXjqvWG+v4bjzxjjeAtOlU7qarRDvNOyAuQYLln904
M+faKx8hnLCpJ15ZqaEgcNlY+9MMWcC5yvL2A2j3l9+2buggZX+dOE91zYmIdawT
vSZuVvlbRrAlLxIB6pwMBjneXCjYQ8+3BCCjssbSNpZU3hTcBDdhfAlEDlYr6pEa
tnMdmDT5BqnKC92bd0EhM1fbLHioLccLCuievT8ZkPhZrq7Mii7gNXAcUEAR8+lz
Yal+9zTg7C5DALyVOeG/CqfRAMn1KSHCR0NSA6P8tn/mGRlnCct5rtVCLnVySVpU
6H1qGg3DgTOuskf8eahTMiYbI5ezPJmO5ertalskQ1utp74+eDy92PI4ftHKTbq9
IWhH4YZKh3WnJEIt+oQvlYZbY8tpEroKrFB6PFGzrJIDRyts4HqvuH52RFj2zv/B
AgMBAAGjQjBAMA4GA1UdDwEB/wQEAwIBBjAPBgNVHRMBAf8EBTADAQH/MB0GA1Ud
DgQWBBTe51tg0CJtQCh9Pw0B/qS1UrRRlDANBgkqhkiG9w0BAQsFAAOCAgEAWHnf
713Bdkq7t5yN2dNIgQakUb94X9WuyhMEHHkgx4oDpSUlnG0w4g94MoqaEUE31ZjR
LU7L5LD1g9ujFHTQu8AD215AHMVQFbm6j8hQxdXHAzDajFNQnOlDJrLjzIx176oy
AjvUtejZx2NNmdb5fd0WGVGsCdoAJ3N8ozo7ajE8t6vfxStZb4BQ9WYJGHUDrv2N
i5tJF6CNiPnlzs3BUfECRbE4JSk+jvy8+VoGiFE8qsH/j78x2fjgQhAQFV7P7Zxy
dBTZ1wEkNpZNW2qnaK1SKBLa+xf6E06YRIq5uaI+HWH8SY1y5VbRgzq40EKg3yxP
06fz+uYAUIFJoLNfhwRCc3Q6pQVuMX3yAjHAes4gk4moGcLQ5p7HAh39yeylZc1J
41sx/jKwLIkPE6Rr1Nf4pxdsxf9SA4yOEiAkDgq04DVxn8hgYFdUtBCuiuVC2heA
EiqVEa+8QZjuw8Gj0EbHXcRd1nInvGqRS1o9Is7YBdQN57X1AYveGBNNqjICSb7c
awuw1EawTDrs13VUlJVEsbQ0/O/1aaV73mCdOQ8azqL2KTv1Ewu1xbquE2S+kdQU
To9TUwat3wUA6cwXh1EfpS/3fJ0aGah5hdpRyoCLDlsSn8tkrjMfFFX0viC+GxHc
sI1ANRYvqSFC2X1VRZfDg+wD6E21BccmifG4yWc=
-----END CERTIFICATE-----
`;
const CAS = [...tls.rootCertificates, RAIZ_LETS_ENCRYPT_YR];

function autorizado(req) {
  const segredo = process.env.SEFAZ_PONTE_SEGREDO || '';
  const veio = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (segredo.length < 16 || !veio) return false;
  const a = crypto.createHash('sha256').update(segredo).digest();
  const b = crypto.createHash('sha256').update(veio).digest();
  return crypto.timingSafeEqual(a, b);
}

function chamar({ url, acao, corpo, pfx, senha }) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'POST',
      pfx: Buffer.from(pfx, 'base64'),
      passphrase: senha,
      ca: CAS,
      headers: {
        'Content-Type': `application/soap+xml; charset=utf-8; action="${acao}"`,
        'Content-Length': Buffer.byteLength(corpo),
      },
      timeout: 25_000,
    }, (res) => {
      const partes = [];
      res.on('data', (d) => partes.push(d));
      res.on('end', () => resolve({ status: res.statusCode, texto: Buffer.concat(partes).toString('utf8') }));
    });
    req.on('timeout', () => req.destroy(new Error('a SEFAZ demorou mais de 25 segundos')));
    req.on('error', reject);
    req.end(corpo);
  });
}

// GET com o certificado (ADN). PDF/binário volta em base64; texto/JSON como texto.
function obter({ url, pfx, senha }) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'GET',
      pfx: Buffer.from(pfx, 'base64'),
      passphrase: senha,
      ca: CAS,
      headers: { Accept: 'application/json, application/pdf;q=0.9, */*;q=0.5' },
      timeout: 25_000,
    }, (res) => {
      const partes = [];
      res.on('data', (d) => partes.push(d));
      res.on('end', () => {
        const buf = Buffer.concat(partes);
        const tipo = String(res.headers['content-type'] || '');
        const binario = /pdf|octet-stream/i.test(tipo);
        resolve(binario
          ? { status: res.statusCode, tipo, base64: buf.toString('base64') }
          : { status: res.statusCode, tipo, texto: buf.toString('utf8') });
      });
    });
    req.on('timeout', () => req.destroy(new Error('o servidor demorou mais de 25 segundos')));
    req.on('error', reject);
    req.end();
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });
  if (!autorizado(req)) return res.status(401).json({ error: 'Não autorizado' });
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  let host = '';
  try { host = new URL(String(b.url)).host; } catch { /* inválida */ }
  if (b.metodo === 'GET') {
    if (!PERMITIDOS_REST.has(host) || !String(b.url).startsWith('https://')) return res.status(400).json({ error: 'Endereço não permitido' });
    if (!b.pfx) return res.status(400).json({ error: 'Pedido incompleto' });
    try {
      return res.status(200).json(await obter({ url: String(b.url), pfx: String(b.pfx), senha: String(b.senha ?? '') }));
    } catch (e) {
      const m = String(e?.message || e);
      const senha = /mac verify|bad decrypt|invalid password/i.test(m);
      return res.status(502).json({ error: senha ? 'Senha do certificado incorreta.' : `Falha na conexão com a NFS-e Nacional: ${m}` });
    }
  }
  if (!PERMITIDOS.has(host) || !String(b.url).startsWith('https://')) return res.status(400).json({ error: 'Endereço não permitido' });
  if (!b.pfx || typeof b.corpo !== 'string' || typeof b.acao !== 'string') return res.status(400).json({ error: 'Pedido incompleto' });
  try {
    const r = await chamar({ url: String(b.url), acao: b.acao, corpo: b.corpo, pfx: String(b.pfx), senha: String(b.senha ?? '') });
    return res.status(200).json(r);
  } catch (e) {
    const m = String(e?.message || e);
    const senha = /mac verify|bad decrypt|invalid password/i.test(m);
    return res.status(502).json({ error: senha ? 'Senha do certificado incorreta.' : `Falha na conexão com a SEFAZ: ${m}` });
  }
}
