// Funções do leitor de código de barras (separadas do componente LeitorCamera
// para o fast refresh do Vite).

export const CAMERA_OK = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

// Dígito verificador de EAN-8/12/13 (UPC-A é EAN-12). Outros formatos: sem checagem.
export function eanValido(v) {
  if (!/^\d{8}$|^\d{12,13}$/.test(v)) return true;
  const d = v.split('').map(Number);
  const dv = d.pop();
  const soma = d.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (soma % 10)) % 10 === dv;
}

// Chave de acesso da NF-e (código de barras do DANFE).
export const ehChaveNfe = (v) => /^\d{44}$/.test(String(v).replace(/\s/g, ''));
