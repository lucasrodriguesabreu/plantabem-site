import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';

export class HttpError extends Error {
  status: ContentfulStatusCode;
  code: string;
  details?: unknown;
  constructor(status: ContentfulStatusCode, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const notFound = (what = 'Registro') => new HttpError(404, 'nao_encontrado', `${what} não encontrado.`);

/** Formato único de erro: { error: { code, message, details? } } */
export function errorBody(code: string, message: string, details?: unknown) {
  return { error: details === undefined ? { code, message } : { code, message, details } };
}

export function onError(err: Error, c: Context) {
  if (err instanceof HttpError) {
    return c.json(errorBody(err.code, err.message, err.details), err.status);
  }
  console.error('[erro]', err);
  return c.json(errorBody('erro_interno', 'Erro interno. Tente novamente em instantes.'), 500);
}

/** Traduz problemas do zod para mensagens em português, campo a campo. */
function issueMessage(issue: z.core.$ZodIssue): string {
  // Mensagens definidas explicitamente nos esquemas têm prioridade.
  if (issue.message && !/^(Invalid|Too|Expected|Unrecognized)/.test(issue.message)) return issue.message;
  switch (issue.code) {
    case 'invalid_type':
      return issue.input === undefined ? 'Campo obrigatório.' : 'Tipo de valor inválido.';
    case 'too_small':
      return issue.origin === 'array'
        ? `Informe pelo menos ${issue.minimum} item(ns).`
        : issue.origin === 'string'
          ? `Precisa ter pelo menos ${issue.minimum} caractere(s).`
          : `Valor mínimo: ${issue.minimum}.`;
    case 'too_big':
      return issue.origin === 'array'
        ? `Máximo de ${issue.maximum} item(ns).`
        : issue.origin === 'string'
          ? `Máximo de ${issue.maximum} caracteres.`
          : `Valor máximo: ${issue.maximum}.`;
    case 'invalid_value':
      return `Valor inválido. Opções: ${issue.values.join(', ')}.`;
    case 'invalid_format':
      return issue.format === 'email' ? 'E-mail inválido.' : 'Formato inválido.';
    case 'unrecognized_keys':
      return `Campo(s) não reconhecido(s): ${issue.keys.join(', ')}.`;
    default:
      return 'Valor inválido.';
  }
}

export function validationError(error: z.ZodError) {
  const details = error.issues.map((i) => ({ field: i.path.join('.') || null, message: issueMessage(i) }));
  return new HttpError(400, 'dados_invalidos', 'Alguns dados estão inválidos. Confira os campos.', details);
}

/** Lê e valida o corpo JSON. Exige Content-Type JSON (protege contra POST de formulário cross-site). */
export async function parseJson<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const ct = c.req.header('content-type') ?? '';
  if (!ct.toLowerCase().includes('application/json')) {
    throw new HttpError(415, 'tipo_nao_suportado', 'Envie os dados como JSON (Content-Type: application/json).');
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new HttpError(400, 'json_invalido', 'O corpo da requisição não é um JSON válido.');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

export function parseQuery<T extends z.ZodType>(c: Context, schema: T): z.infer<T> {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

export function parseId(c: Context, name = 'id'): number {
  const n = Number(c.req.param(name));
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'id_invalido', 'Identificador inválido.');
  return n;
}
