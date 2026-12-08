// Fotos são reduzidas (JPEG até 1600px) antes de subir; HEIC, GIF e não-imagens passam como estão.
export async function comprimirImagem(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/heic' || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file);
    const esc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * esc);
    canvas.height = Math.round(bmp.height * esc);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
