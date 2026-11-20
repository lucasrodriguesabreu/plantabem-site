import fs from 'node:fs';
import path from 'node:path';

/**
 * Fotos recebidas pelo WhatsApp ficam em `<mediaDir>/<contato>/<id da mensagem>.<ext>`.
 * No banco guardamos só o caminho relativo ao `mediaDir`.
 */

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export const MIME_BY_EXT: Record<string, string> = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));

/** Foto maior que isso é recusada (o WhatsApp comprime, então uma foto normal fica bem abaixo). */
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

const safeName = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 160);

export function saveMedia(mediaDir: string, contactId: number | string, messageId: string, bytes: Uint8Array, mimeType: string): string {
  const ext = EXT[mimeType.split(';')[0]!.trim().toLowerCase()] ?? 'bin';
  const rel = path.posix.join(String(contactId), `${safeName(messageId)}.${ext}`);
  const abs = resolveMedia(mediaDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, bytes);
  return rel;
}

/** Caminho absoluto de um arquivo de mídia; recusa caminhos que saiam do diretório. */
export function resolveMedia(mediaDir: string, rel: string): string {
  const root = path.resolve(mediaDir);
  const abs = path.resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('caminho de mídia inválido');
  return abs;
}

export function mimeOf(rel: string): string {
  return MIME_BY_EXT[path.extname(rel).slice(1).toLowerCase()] ?? 'application/octet-stream';
}

/** Apaga a pasta inteira de um contato (exclusão LGPD). */
export function deleteContactMedia(mediaDir: string, contactId: number) {
  fs.rmSync(resolveMedia(mediaDir, String(contactId)), { recursive: true, force: true });
}

export function deleteMediaFile(mediaDir: string, rel: string) {
  fs.rmSync(resolveMedia(mediaDir, rel), { force: true });
}

/** Tipo real da imagem pelos primeiros bytes (não confia no tipo declarado pelo navegador). */
export function sniffImage(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return null;
}
