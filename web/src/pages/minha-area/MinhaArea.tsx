import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { HealthBadge, Icon, LIGHT_LABEL, Logo, PlantMark, ToxBadge } from '../../brand/Brand';
import type { Health } from '../../brand/marca';
import { loadGsi } from '../../components/GoogleSignup';
import {
  api,
  ApiError,
  ENV_LABEL,
  formatDate,
  PET_LABEL,
  REMINDER_LABEL,
  STATUS_LABEL,
  type Config,
  type Environment,
  type Light,
  type PetSpecies,
  type ReminderType,
  type Status,
  type Toxicity,
} from '../../lib/api';
import './minha-area.css';

// ---------- tipos da API /api/me ----------
interface Me {
  id: number;
  name: string;
  city: string;
  status: Status;
  plan: string;
  planName: string;
  maxPlants: number;
  cycle: 'mensal' | 'anual';
  noticeDay: string;
  renewalDate: string | null;
}
interface MyPlant {
  id: number;
  nickname: string;
  species: string | null;
  light: Light;
  potType: string;
  environment: Environment;
  toxicity: Toxicity;
  health: Health | null;
  location: string | null;
  notes: string | null;
  photoId?: number | null;
  lastRecordTitle?: string | null;
  lastRecordAt?: string | null;
}
interface MyReminder {
  id: number;
  plantId: number;
  type: ReminderType;
  nextDate: string;
  frequencyDays: number | null;
  overdue?: boolean;
  plantNickname?: string;
}
interface PlantRecord {
  id: number;
  plantId?: number;
  plantNickname?: string;
  kind: 'cadastro' | 'foto' | 'diagnostico' | 'feito' | 'orientacao';
  title: string;
  text: string | null;
  health: Health | null;
  photoId: number | null;
  source: 'ia' | 'equipe' | 'cliente';
  createdAt: string;
}
interface Dashboard {
  user: Me;
  summary: {
    plants: number;
    maxPlants: number;
    toxica: number;
    segura: number;
    incerta: number;
    bem: number;
    atencao: number;
    analise: number;
    overdue: number;
    thisWeek: number;
  };
  plants: MyPlant[];
  pets: { id: number; species: PetSpecies; name: string }[];
  reminders: MyReminder[];
  recent: PlantRecord[];
}
interface PlantDetail {
  plant: MyPlant;
  records: PlantRecord[];
  photos: { id: number; createdAt: string }[];
  reminders: MyReminder[];
}

const POTS = ['Plástico', 'Barro', 'Cerâmica esmaltada', 'Cimento', 'Autoirrigável', 'Cachepô sem furo', 'Outro'];
const CYCLE_LABEL = { mensal: 'mensal', anual: 'anual' } as const;
const SOURCE_LABEL = { ia: 'Plantabem', equipe: 'Equipe Plantabem', cliente: 'Você' } as const;
const photoSrc = (id: number) => `${import.meta.env.VITE_API_URL ?? ''}/api/me/photos/${id}`;

function maskWhatsapp(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function whenLabel(r: MyReminder) {
  if (r.overdue) return `Atrasado desde ${formatDate(r.nextDate)}`;
  const today = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (r.nextDate === iso(today)) return 'Hoje';
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (r.nextDate === iso(tomorrow)) return 'Amanhã';
  return formatDate(r.nextDate);
}

// =====================================================================
export default function MinhaArea() {
  const [state, setState] = useState<'carregando' | 'login' | 'pronto'>('carregando');
  const [data, setData] = useState<Dashboard | null>(null);
  const [view, setView] = useState<{ kind: 'painel' } | { kind: 'planta'; id: number } | { kind: 'nova' }>({ kind: 'painel' });
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api<Dashboard>('/me/dashboard');
      setData(d);
      setLoadError('');
      setState('pronto');
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 401) setState('login');
      else {
        setLoadError(err.message);
        setState((s) => (s === 'carregando' ? 'login' : s));
      }
    }
  }, []);

  useEffect(() => {
    document.title = 'Minha área | Plantabem';
    load();
  }, [load]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  async function logout() {
    await api('/me/logout', { method: 'POST' }).catch(() => undefined);
    setData(null);
    setView({ kind: 'painel' });
    setState('login');
  }

  if (state === 'carregando') {
    return (
      <div className="ma">
        <p className="wrap ma__carregando" role="status">
          Carregando sua área…
        </p>
      </div>
    );
  }

  if (state === 'login' || !data) {
    return (
      <div className="ma ma--login">
        <Login
          error={loadError}
          onDone={async () => {
            setNotice('');
            await load();
          }}
        />
      </div>
    );
  }

  return (
    <div className="ma">
      <header className="ma__topo">
        <div className="wrap ma__topo-in">
          <Link to="/" aria-label="Plantabem, página inicial">
            <Logo width={150} />
          </Link>
          <nav className="ma__nav" aria-label="Minha área">
            <button type="button" className="ma__nav-link" aria-current={view.kind === 'painel' ? 'page' : undefined} onClick={() => setView({ kind: 'painel' })}>
              Painel
            </button>
            <button type="button" className="ma__nav-link" onClick={logout}>
              Sair
            </button>
          </nav>
        </div>
      </header>

      <main className="wrap ma__main" id="conteudo">
        {notice && (
          <p className="aviso ma__aviso" role="status">
            {notice}
          </p>
        )}
        {view.kind === 'painel' && (
          <Painel
            data={data}
            onOpen={(id) => {
              setNotice('');
              setView({ kind: 'planta', id });
            }}
            onNew={() => {
              setNotice('');
              setView({ kind: 'nova' });
            }}
            onChanged={load}
          />
        )}
        {view.kind === 'planta' && (
          <PlantaDetalhe
            id={view.id}
            onBack={() => setView({ kind: 'painel' })}
            onChanged={load}
          />
        )}
        {view.kind === 'nova' && (
          <NovaPlanta
            count={data.summary.plants}
            max={data.summary.maxPlants}
            planName={data.user.planName}
            onCancel={() => setView({ kind: 'painel' })}
            onCreated={async (nickname) => {
              await load();
              setNotice(`${nickname} foi cadastrada. Mande uma foto dela no WhatsApp para a gente identificar.`);
              setView({ kind: 'painel' });
            }}
          />
        )}
      </main>
    </div>
  );
}

// =====================================================================
// Login: WhatsApp + código de 6 dígitos (ou Google, se o cadastro foi feito com ele)
function Login({ onDone, error }: { onDone: () => Promise<void>; error?: string }) {
  const [step, setStep] = useState<'numero' | 'codigo'>('numero');
  const [whatsapp, setWhatsapp] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [fail, setFail] = useState(error ?? '');
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === 'codigo') codeRef.current?.focus();
  }, [step]);

  async function askCode(e?: FormEvent) {
    e?.preventDefault();
    const digits = whatsapp.replace(/\D/g, '');
    if (!/^[1-9][1-9]\d{8,9}$/.test(digits)) {
      setFail('Informe o WhatsApp do cadastro com DDD, por exemplo (11) 91234-5678.');
      return;
    }
    setBusy(true);
    setFail('');
    try {
      const r = await api<{ message: string }>('/me/login/code', { method: 'POST', json: { whatsapp } });
      setMessage(r.message);
      setStep('codigo');
    } catch (ex) {
      setFail((ex as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (code.replace(/\D/g, '').length !== 6) {
      setFail('O código tem 6 números.');
      codeRef.current?.focus();
      return;
    }
    setBusy(true);
    setFail('');
    try {
      await api('/me/login/verify', { method: 'POST', json: { whatsapp, code } });
      await onDone();
    } catch (ex) {
      setFail((ex as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap ma__login">
      <Link to="/" aria-label="Plantabem, página inicial" className="ma__login-logo">
        <Logo width={168} />
      </Link>
      <div className="ma__login-card">
        <h1 className="t2">Sua área</h1>
        <p className="apoio">Veja suas plantas, os cuidados da semana e o histórico de cada uma.</p>

        {step === 'numero' ? (
          <form onSubmit={askCode} noValidate className="ma__form">
            <div className="campo">
              <label htmlFor="ma-whatsapp">WhatsApp do cadastro</label>
              <input
                id="ma-whatsapp"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="(11) 91234-5678"
                value={whatsapp}
                onChange={(e) => setWhatsapp(maskWhatsapp(e.target.value))}
                aria-invalid={fail ? true : undefined}
                aria-describedby={fail ? 'ma-erro' : undefined}
              />
              <p className="dica">Mandamos um código de 6 números para esse WhatsApp. Sem senha.</p>
            </div>
            <button className="btn" type="submit" disabled={busy}>
              {busy ? 'Enviando…' : 'Receber código'}
            </button>
          </form>
        ) : (
          <form onSubmit={verify} noValidate className="ma__form">
            <p className="ma__info" role="status">
              {message}
            </p>
            <div className="campo">
              <label htmlFor="ma-codigo">Código</label>
              <input
                id="ma-codigo"
                ref={codeRef}
                className="ma__codigo"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                aria-invalid={fail ? true : undefined}
                aria-describedby={fail ? 'ma-erro' : undefined}
              />
            </div>
            <button className="btn" type="submit" disabled={busy}>
              {busy ? 'Conferindo…' : 'Entrar'}
            </button>
            <p className="ma__outras">
              <button type="button" className="link-btn" onClick={() => askCode()} disabled={busy}>
                Mandar outro código
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setStep('numero');
                  setCode('');
                  setFail('');
                }}
              >
                Trocar número
              </button>
            </p>
          </form>
        )}

        {fail && (
          <p className="erro-campo" id="ma-erro" role="alert">
            {fail}
          </p>
        )}

        <GoogleLogin onDone={onDone} onError={setFail} />

        <p className="ma__rodape-login apoio">
          Ainda não é cliente? <Link to="/cadastro">Faça seu cadastro</Link>.
        </p>
      </div>
    </div>
  );
}

function GoogleLogin({ onDone, onError }: { onDone: () => Promise<void>; onError: (m: string) => void }) {
  const [clientId, setClientId] = useState('');
  const holder = useRef<HTMLDivElement>(null);
  const cbRef = useRef({ onDone, onError });
  cbRef.current = { onDone, onError };

  useEffect(() => {
    api<Config>('/config')
      .then((c) => setClientId(c.googleClientId ?? ''))
      .catch(() => setClientId(''));
  }, []);

  useEffect(() => {
    if (!clientId || !holder.current) return;
    let live = true;
    loadGsi()
      .then((g) => {
        if (!live || !holder.current) return;
        g.accounts.id.initialize({
          client_id: clientId,
          context: 'signin',
          ux_mode: 'popup',
          itp_support: true,
          callback: async ({ credential }) => {
            try {
              await api('/me/login/google', { method: 'POST', json: { credential } });
              await cbRef.current.onDone();
            } catch (e) {
              cbRef.current.onError((e as ApiError).message);
            }
          },
        });
        g.accounts.id.renderButton(holder.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'center',
          locale: 'pt-BR',
          width: Math.min(360, holder.current.clientWidth || 360),
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [clientId]);

  if (!clientId) return null;
  return (
    <div className="ma__google">
      <p className="ma__ou" aria-hidden="true">
        <span>ou, se você se cadastrou com o Google</span>
      </p>
      <div ref={holder} />
    </div>
  );
}

// =====================================================================
// Painel: resumo, plantas, cuidados da semana e últimos registros
function Painel({ data, onOpen, onNew, onChanged }: { data: Dashboard; onOpen: (id: number) => void; onNew: () => void; onChanged: () => Promise<void> }) {
  const { user, summary, plants, pets, reminders, recent } = data;
  const first = user.name.split(' ')[0];
  const full = summary.plants >= summary.maxPlants;

  return (
    <>
      <section className="ma__ola" aria-labelledby="ma-ola">
        <h1 className="t1" id="ma-ola">
          Olá, {first}.
        </h1>
        <p className="apoio">
          Plano {user.planName} {CYCLE_LABEL[user.cycle]} · {STATUS_LABEL[user.status]}
          {user.renewalDate ? ` · renova em ${formatDate(user.renewalDate)}` : ''}
        </p>
        {user.status === 'aguardando_pagamento' && (
          <p className="aviso">Sua assinatura está aguardando o pagamento. O atendimento completo começa quando ele for confirmado.</p>
        )}
      </section>

      <section className="ma__resumo" aria-label="Resumo">
        <div className="ma__numero">
          <span className="ma__numero-rot">Plantas</span>
          <span className="ma__numero-val num">
            {summary.plants}
            <small> de {summary.maxPlants}</small>
          </span>
        </div>
        <div className="ma__numero">
          <span className="ma__numero-rot">Cuidados nesta semana</span>
          <span className="ma__numero-val num">{summary.thisWeek}</span>
          {summary.overdue > 0 && <span className="ma__numero-nota ma__numero-nota--alerta">{summary.overdue} atrasado{summary.overdue > 1 ? 's' : ''}</span>}
        </div>
        <div className="ma__numero">
          <span className="ma__numero-rot">Precisam de atenção</span>
          <span className="ma__numero-val num">{summary.atencao}</span>
        </div>
        <div className="ma__numero">
          <span className="ma__numero-rot">Tóxicas para pets</span>
          <span className="ma__numero-val num">{summary.toxica}</span>
          {summary.incerta > 0 && <span className="ma__numero-nota">{summary.incerta} em análise</span>}
        </div>
      </section>

      {summary.toxica > 0 && pets.length > 0 && (
        <p className="ma__alerta" role="note">
          <Icon name="atencao" size={20} /> {summary.toxica === 1 ? 'Uma planta é tóxica' : `${summary.toxica} plantas são tóxicas`} para{' '}
          {pets.map((p) => p.name).join(' e ')}. Deixe fora do alcance. Se algum pet comer, procure um veterinário.
        </p>
      )}

      <section className="ma__secao" aria-labelledby="ma-plantas">
        <div className="ma__secao-topo">
          <h2 className="t2" id="ma-plantas">
            Suas plantas
          </h2>
          {!full && (
            <button type="button" className="btn pequeno" onClick={onNew}>
              Cadastrar planta
            </button>
          )}
        </div>
        <ul className="ma__plantas">
          {plants.map((p) => (
            <li key={p.id}>
              <button type="button" className="ma__planta" onClick={() => onOpen(p.id)}>
                <span className="ma__planta-foto">
                  {p.photoId ? <img src={photoSrc(p.photoId)} alt="" loading="lazy" /> : <PlantMark nickname={p.nickname} />}
                </span>
                <span className="ma__planta-txt">
                  <strong className="ma__planta-nome">{p.nickname}</strong>
                  <span className="ma__planta-meta">
                    {[p.species, p.location, LIGHT_LABEL[p.light]].filter(Boolean).join(' · ')}
                  </span>
                  <span className="ma__planta-selos">
                    {p.health && <HealthBadge state={p.health} />}
                    <ToxBadge toxicity={p.toxicity} />
                  </span>
                  {p.lastRecordTitle && (
                    <span className="ma__planta-ultimo">
                      {p.lastRecordTitle} · {formatDate(p.lastRecordAt ?? null)}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
          {!full ? (
            <li>
              <button type="button" className="ma__planta ma__planta--nova" onClick={onNew}>
                <span className="ma__mais" aria-hidden="true">
                  +
                </span>
                <span className="ma__planta-txt">
                  <strong className="ma__planta-nome">Cadastrar planta</strong>
                  <span className="ma__planta-meta">
                    Você ainda pode cadastrar {summary.maxPlants - summary.plants} no plano {user.planName}.
                  </span>
                </span>
              </button>
            </li>
          ) : (
            <li className="ma__cheio apoio">Seu plano {user.planName} está completo. Para cadastrar mais plantas, fale com a gente pelo WhatsApp.</li>
          )}
        </ul>
      </section>

      <div className="ma__duas">
        <section className="ma__secao" aria-labelledby="ma-semana">
          <h2 className="t3" id="ma-semana">
            Cuidados desta semana
          </h2>
          {reminders.length === 0 ? (
            <p className="apoio ma__vazio">Nenhum cuidado marcado para os próximos 7 dias.</p>
          ) : (
            <ul className="ma__lista">
              {reminders.map((r) => (
                <ReminderRow key={r.id} r={r} onChanged={onChanged} />
              ))}
            </ul>
          )}
        </section>

        <section className="ma__secao" aria-labelledby="ma-recentes">
          <h2 className="t3" id="ma-recentes">
            Últimos registros
          </h2>
          {recent.length === 0 ? (
            <p className="apoio ma__vazio">Quando você mandar fotos ou marcar cuidados, o histórico aparece aqui.</p>
          ) : (
            <ol className="ma__linha">
              {recent.map((r) => (
                <li key={r.id}>
                  <span className="ma__linha-data">{formatDate(r.createdAt)}</span>
                  <span>
                    <strong>{r.plantNickname}</strong>: {r.title}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {pets.length > 0 && (
        <section className="ma__secao" aria-labelledby="ma-pets">
          <h2 className="t3" id="ma-pets">
            Seus pets
          </h2>
          <p className="ma__pets">
            {pets.map((p) => (
              <span key={p.id} className="ma__pet">
                {p.name} <small>{PET_LABEL[p.species]}</small>
              </span>
            ))}
          </p>
        </section>
      )}
    </>
  );
}

function ReminderRow({ r, onChanged }: { r: MyReminder; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const icon = r.type === 'rega' ? 'rega' : r.type === 'adubacao' ? 'adubacao' : 'olhar';
  return (
    <li className={`ma__cuidado${r.overdue ? ' ma__cuidado--atrasado' : ''}`}>
      <Icon name={icon} size={22} />
      <span className="ma__cuidado-txt">
        <strong>
          {REMINDER_LABEL[r.type]}
          {r.plantNickname ? ` · ${r.plantNickname}` : ''}
        </strong>
        <span>{whenLabel(r)}</span>
        {err && (
          <span className="erro-campo" role="alert">
            {err}
          </span>
        )}
      </span>
      <button
        type="button"
        className="btn pequeno secundario"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr('');
          try {
            await api(`/me/reminders/${r.id}/done`, { method: 'POST' });
            await onChanged();
          } catch (e) {
            setErr((e as ApiError).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Salvando…' : 'Feito'}
      </button>
    </li>
  );
}

// =====================================================================
// Ficha da planta: fotos, histórico, cuidados e edição dos dados básicos
function PlantaDetalhe({ id, onBack, onChanged }: { id: number; onBack: () => void; onChanged: () => Promise<void> }) {
  const [detail, setDetail] = useState<PlantDetail | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try {
      setDetail(await api<PlantDetail>(`/me/plants/${id}`));
    } catch (e) {
      setError((e as ApiError).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <div className="ma__secao">
        <button type="button" className="link-btn" onClick={onBack}>
          Voltar ao painel
        </button>
        <p className="erro-campo" role="alert">
          {error}
        </p>
      </div>
    );
  }
  if (!detail) return <p role="status">Carregando a planta…</p>;
  const { plant, records, photos, reminders } = detail;

  return (
    <article className="ma__ficha" aria-labelledby="ma-ficha-nome">
      <button type="button" className="link-btn ma__voltar" onClick={onBack}>
        ← Voltar ao painel
      </button>
      <header className="ma__ficha-topo">
        <span className="ma__planta-foto ma__planta-foto--grande">
          {photos[0] ? <img src={photoSrc(photos[0].id)} alt={`Foto da ${plant.nickname}`} /> : <PlantMark nickname={plant.nickname} />}
        </span>
        <div>
          <h1 className="t1" id="ma-ficha-nome">
            {plant.nickname}
          </h1>
          <p className="apoio">{[plant.species ?? 'Espécie ainda não identificada', plant.location].filter(Boolean).join(' · ')}</p>
          <p className="ma__planta-selos">
            {plant.health && <HealthBadge state={plant.health} />}
            <ToxBadge toxicity={plant.toxicity} />
          </p>
        </div>
      </header>

      {plant.toxicity === 'incerta' && (
        <p className="aviso">Ainda não identificamos esta planta. Envie as 3 fotos dela logo abaixo (ou mande no WhatsApp) e a gente diz se é segura para o seu pet.</p>
      )}

      <dl className="ma__dados">
        <div>
          <dt>Luz</dt>
          <dd>{LIGHT_LABEL[plant.light]}</dd>
        </div>
        <div>
          <dt>Onde fica</dt>
          <dd>{ENV_LABEL[plant.environment]}</dd>
        </div>
        <div>
          <dt>Vaso</dt>
          <dd>{plant.potType}</dd>
        </div>
        {plant.notes && (
          <div>
            <dt>Observações</dt>
            <dd>{plant.notes}</dd>
          </div>
        )}
      </dl>
      {!editing ? (
        <button type="button" className="btn pequeno secundario" onClick={() => setEditing(true)}>
          Editar dados
        </button>
      ) : (
        <PlantForm
          initial={plant}
          submitLabel="Salvar"
          onCancel={() => setEditing(false)}
          onSubmit={async (values) => {
            await api(`/me/plants/${id}`, { method: 'PATCH', json: values });
            setEditing(false);
            await Promise.all([load(), onChanged()]);
          }}
        />
      )}

      <PhotoEvaluation plantId={id} nickname={plant.nickname} onDone={() => Promise.all([load(), onChanged()]).then(() => undefined)} />

      {photos.length > 1 && (
        <section className="ma__secao" aria-labelledby="ma-fotos">
          <h2 className="t3" id="ma-fotos">
            Fotos
          </h2>
          <ul className="ma__fotos">
            {photos.map((ph) => (
              <li key={ph.id}>
                <img src={photoSrc(ph.id)} alt={`Foto de ${formatDate(ph.createdAt)}`} loading="lazy" />
                <span>{formatDate(ph.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {reminders.length > 0 && (
        <section className="ma__secao" aria-labelledby="ma-cuidados">
          <h2 className="t3" id="ma-cuidados">
            Cuidados
          </h2>
          <ul className="ma__lista">
            {reminders.map((r) => (
              <li key={r.id} className="ma__cuidado">
                <Icon name={r.type === 'rega' ? 'rega' : r.type === 'adubacao' ? 'adubacao' : 'olhar'} size={22} />
                <span className="ma__cuidado-txt">
                  <strong>{REMINDER_LABEL[r.type]}</strong>
                  <span>
                    Próximo: {formatDate(r.nextDate)}
                    {r.frequencyDays ? ` · a cada ${r.frequencyDays} dias` : ''}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="ma__secao" aria-labelledby="ma-historico">
        <h2 className="t3" id="ma-historico">
          Histórico
        </h2>
        {records.length === 0 ? (
          <p className="apoio ma__vazio">Nenhum registro ainda.</p>
        ) : (
          <ol className="ma__historico">
            {records.map((r) => (
              <li key={r.id}>
                <span className="ma__linha-data">{formatDate(r.createdAt)}</span>
                <div>
                  <strong>{r.title}</strong>
                  {r.health && <HealthBadge state={r.health} className="ma__historico-selo" />}
                  {r.text && <p>{r.text}</p>}
                  <span className="ma__historico-fonte">{SOURCE_LABEL[r.source]}</span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </article>
  );
}

// =====================================================================
// Avaliação por fotos: 3 fotos da planta, avaliadas pela IA (as mesmas regras do WhatsApp)
type SlotKey = 'inteira' | 'perto' | 'solo';
const SLOTS: { key: SlotKey; title: string; hint: string }[] = [
  { key: 'inteira', title: 'Planta inteira', hint: 'De pé, com o vaso aparecendo, a uns 1 ou 2 passos de distância.' },
  { key: 'perto', title: 'De perto', hint: 'A folha ou a parte com problema, bem de perto e em foco.' },
  { key: 'solo', title: 'Solo e base', hint: 'A terra e a base do caule, de cima ou de lado.' },
];

interface EvaluationOk {
  ok: true;
  diagnosis: { health: Health; toxicity: Toxicity; title: string; guidance: string | null; species: string | null };
}
interface EvaluationRetake {
  ok: false;
  needsRetake: true;
  feedback: string;
}

/** Reduz a foto do celular (JPEG de até ~1600 px) antes de enviar: sobe mais rápido e a IA enxerga igual. */
async function shrinkPhoto(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? new File([blob], `${file.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' }) : file;
  } catch {
    return file; // formato que o navegador não abre aqui: o servidor confere
  }
}

function PhotoEvaluation({ plantId, nickname, onDone }: { plantId: number; nickname: string; onDone: () => Promise<void> }) {
  const [files, setFiles] = useState<Record<SlotKey, File | null>>({ inteira: null, perto: null, solo: null });
  const [previews, setPreviews] = useState<Record<SlotKey, string>>({ inteira: '', perto: '', solo: '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retake, setRetake] = useState('');
  const [result, setResult] = useState<EvaluationOk['diagnosis'] | null>(null);

  useEffect(() => () => Object.values(previews).forEach((u) => u && URL.revokeObjectURL(u)), [previews]);

  const ready = SLOTS.every((sl) => files[sl.key]);
  const reset = () => {
    setFiles({ inteira: null, perto: null, solo: null });
    setPreviews({ inteira: '', perto: '', solo: '' });
    setNote('');
  };

  function pick(key: SlotKey, file: File | undefined) {
    if (!file) return;
    setError('');
    setRetake('');
    setResult(null);
    setFiles((f) => ({ ...f, [key]: file }));
    setPreviews((p) => ({ ...p, [key]: URL.createObjectURL(file) }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    setRetake('');
    setResult(null);
    try {
      const form = new FormData();
      for (const sl of SLOTS) {
        const small = await shrinkPhoto(files[sl.key]!);
        form.set(sl.key, small, small.name);
      }
      if (note.trim()) form.set('observacao', note.trim());
      const r = await api<EvaluationOk | EvaluationRetake>(`/me/plants/${plantId}/diagnose`, { method: 'POST', body: form });
      if (r.ok) {
        setResult(r.diagnosis);
        reset();
        await onDone();
      } else {
        setRetake(r.feedback);
      }
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ma__secao ma__avaliar" aria-labelledby="ma-avaliar">
      <h2 className="t3" id="ma-avaliar">
        Avaliar a {nickname} com fotos
      </h2>
      <p className="apoio">Mande 3 fotos e a nossa IA diz como a planta está e o que fazer. Tudo fica guardado na ficha dela.</p>

      <form onSubmit={submit} className="ma__avaliar-form">
        <ol className="ma__slots">
          {SLOTS.map((sl, i) => (
            <li key={sl.key} className="ma__slot">
              <label className="ma__slot-area">
                <span className="ma__slot-img">
                  {previews[sl.key] ? <img src={previews[sl.key]} alt={`Foto escolhida: ${sl.title}`} /> : <span aria-hidden="true">{i + 1}</span>}
                </span>
                <span className="ma__slot-txt">
                  <strong>{sl.title}</strong>
                  <span className="apoio">{sl.hint}</span>
                  <span className="ma__slot-acao">{files[sl.key] ? 'Trocar foto' : 'Tirar ou escolher foto'}</span>
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  aria-label={`${sl.title}: tirar ou escolher foto`}
                  onChange={(e) => {
                    pick(sl.key, e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            </li>
          ))}
        </ol>
        <p className="apoio">Dica: luz natural, sem flash e o celular parado.</p>

        <label className="ma__avaliar-obs">
          <span>Quer contar algo? (opcional)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Ex.: as folhas de baixo estão amarelando há uma semana" />
        </label>

        <div className="ma__avaliar-acoes">
          <button className="btn" type="submit" disabled={!ready || busy}>
            {busy ? 'Avaliando… pode levar até um minuto' : 'Enviar para avaliação'}
          </button>
          {!ready && <span className="apoio">Faltam {SLOTS.filter((sl) => !files[sl.key]).length} foto(s).</span>}
        </div>
      </form>

      {busy && <p role="status" className="apoio">Estamos olhando as suas fotos com cuidado. Não feche esta página.</p>}
      {retake && (
        <div className="aviso" role="alert">
          <strong>Vamos refazer uma foto.</strong> {retake} Troque a foto que precisa de ajuste e envie de novo. Nada foi guardado e isso não conta no seu limite do dia.
        </div>
      )}
      {error && (
        <p className="erro-campo" role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="ma__resultado" role="status">
          <p className="ma__resultado-topo">
            <HealthBadge state={result.health} />
            {result.toxicity !== 'incerta' && <ToxBadge toxicity={result.toxicity} />}
          </p>
          <h3 className="t3">{result.title}</h3>
          {result.guidance && <p className="ma__resultado-txt">{result.guidance}</p>}
          {result.species && <p className="apoio">Identificamos: {result.species}.</p>}
          <p className="apoio">As 3 fotos e esta avaliação já estão no histórico da ficha.</p>
        </div>
      )}
    </section>
  );
}

// =====================================================================
// Cadastro e edição de planta
interface PlantValues {
  nickname: string;
  light: Light | '';
  environment: Environment | '';
  potType: string;
  location: string;
  notes: string;
}

function PlantForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Partial<MyPlant>;
  submitLabel: string;
  onSubmit: (v: Omit<PlantValues, 'light' | 'environment' | 'location' | 'notes'> & { light: Light; environment: Environment; location: string | null; notes: string | null }) => Promise<void>;
  onCancel: () => void;
}) {
  const [v, setV] = useState<PlantValues>({
    nickname: initial?.nickname ?? '',
    light: initial?.light ?? '',
    environment: initial?.environment ?? '',
    potType: initial?.potType ?? '',
    location: initial?.location ?? '',
    notes: initial?.notes ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof PlantValues>(k: K, val: PlantValues[K]) => setV((o) => ({ ...o, [k]: val }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!v.nickname.trim()) errs.nickname = 'Dê um apelido, como "jiboia da sala".';
    if (!v.light) errs.light = 'Escolha quanta luz ela recebe.';
    if (!v.environment) errs.environment = 'Dentro ou fora de casa?';
    if (!v.potType) errs.potType = 'Escolha o tipo de vaso.';
    setErrors(errs);
    if (Object.keys(errs).length) {
      document.getElementById(`pf-${Object.keys(errs)[0]}`)?.focus();
      return;
    }
    setBusy(true);
    setServerError('');
    try {
      await onSubmit({
        nickname: v.nickname.trim(),
        light: v.light as Light,
        environment: v.environment as Environment,
        potType: v.potType,
        location: v.location.trim() || null,
        notes: v.notes.trim() || null,
      });
    } catch (ex) {
      setServerError((ex as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const aria = (k: string) => ({
    'aria-invalid': errors[k] ? (true as const) : undefined,
    'aria-describedby': errors[k] ? `pf-${k}-erro` : undefined,
  });
  const Err = ({ k }: { k: string }) =>
    errors[k] ? (
      <p className="erro-campo" id={`pf-${k}-erro`}>
        {errors[k]}
      </p>
    ) : null;

  return (
    <form className="ma__plant-form" onSubmit={submit} noValidate>
      <div className="campo">
        <label htmlFor="pf-nickname">Apelido</label>
        <input id="pf-nickname" value={v.nickname} maxLength={60} placeholder="Costela-de-adão da sala" onChange={(e) => set('nickname', e.target.value)} {...aria('nickname')} />
        <Err k="nickname" />
      </div>

      <fieldset className="campo">
        <legend className="rotulo">Quanta luz ela recebe?</legend>
        <div className="opcoes">
          {(Object.keys(LIGHT_LABEL) as Light[]).map((l, i) => (
            <label className="opcao" key={l}>
              <input type="radio" name="pf-light" id={i === 0 ? 'pf-light' : undefined} checked={v.light === l} onChange={() => set('light', l)} {...(i === 0 ? aria('light') : {})} />
              <span>{LIGHT_LABEL[l]}</span>
            </label>
          ))}
        </div>
        <Err k="light" />
      </fieldset>

      <fieldset className="campo">
        <legend className="rotulo">Onde ela fica?</legend>
        <div className="opcoes">
          {(['dentro', 'fora'] as Environment[]).map((env, i) => (
            <label className="opcao" key={env}>
              <input type="radio" name="pf-env" id={i === 0 ? 'pf-environment' : undefined} checked={v.environment === env} onChange={() => set('environment', env)} {...(i === 0 ? aria('environment') : {})} />
              <span>{ENV_LABEL[env]}</span>
            </label>
          ))}
        </div>
        <Err k="environment" />
      </fieldset>

      <div className="campo">
        <label htmlFor="pf-potType">Tipo de vaso</label>
        <select id="pf-potType" value={v.potType} onChange={(e) => set('potType', e.target.value)} {...aria('potType')}>
          <option value="">Escolha</option>
          {[...new Set([...POTS, ...(v.potType && !POTS.includes(v.potType) ? [v.potType] : [])])].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <Err k="potType" />
      </div>

      <div className="campo">
        <label htmlFor="pf-location">Cômodo (opcional)</label>
        <input id="pf-location" value={v.location} maxLength={80} placeholder="Sala, varanda, quarto…" onChange={(e) => set('location', e.target.value)} />
      </div>

      <div className="campo">
        <label htmlFor="pf-notes">Observações (opcional)</label>
        <textarea id="pf-notes" value={v.notes} maxLength={1000} rows={3} placeholder="Folhas amarelando, comprei há um mês…" onChange={(e) => set('notes', e.target.value)} />
      </div>

      {serverError && (
        <p className="erro-campo" role="alert">
          {serverError}
        </p>
      )}
      <div className="ma__acoes">
        <button className="btn" type="submit" disabled={busy}>
          {busy ? 'Salvando…' : submitLabel}
        </button>
        <button className="btn secundario" type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function NovaPlanta({
  count,
  max,
  planName,
  onCancel,
  onCreated,
}: {
  count: number;
  max: number;
  planName: string;
  onCancel: () => void;
  onCreated: (nickname: string) => Promise<void>;
}) {
  return (
    <section className="ma__nova" aria-labelledby="ma-nova">
      <button type="button" className="link-btn ma__voltar" onClick={onCancel}>
        ← Voltar ao painel
      </button>
      <h1 className="t1" id="ma-nova">
        Cadastrar planta
      </h1>
      <p className="apoio">
        {count} de {max} plantas no plano {planName}. Ela entra como "em análise" até a gente identificar pela foto.
      </p>
      <PlantForm
        submitLabel="Cadastrar"
        onCancel={onCancel}
        onSubmit={async (values) => {
          await api('/me/plants', { method: 'POST', json: values });
          await onCreated(values.nickname);
        }}
      />
    </section>
  );
}
