import { createContext, useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LIGHT_LABEL, Logo, PlantMark, TOX_LABEL, ToxBadge } from '../../brand/Brand';
import {
  api,
  ApiError,
  ENV_LABEL,
  formatDate,
  formatWhatsapp,
  PET_LABEL,
  REMINDER_LABEL,
  STATUS_LABEL,
  type CustomerDetail,
  type CustomerRow,
  type Metrics,
  type Plant,
  type ReminderType,
  type StaffUser,
  type Status,
  type Toxicity,
  type WeekReminder,
} from '../../lib/api';
import './panel.css';

// ---------- sessão ----------
const AuthCtx = createContext<{ user: StaffUser | null; setUser: (u: StaffUser | null) => void }>({ user: null, setUser: () => {} });
const useAuth = () => useContext(AuthCtx);

function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setError('');
    api<T>(path)
      .then((d) => live && setData(d))
      .catch((e: ApiError) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [path, tick]);
  return { data, error, reload: useCallback(() => setTick((t) => t + 1), []) };
}

export default function Panel() {
  const [user, setUser] = useState<StaffUser | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    document.title = 'Painel · Plantabem';
    api<{ user: StaffUser }>('/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => setUser(null))
      .finally(() => setChecked(true));
  }, []);
  if (!checked) return <p className="painel-carregando">Carregando…</p>;
  return (
    <AuthCtx.Provider value={{ user, setUser }}>
      <Routes>
        <Route path="entrar" element={user ? <Navigate to="/painel" replace /> : <Login />} />
        <Route element={user ? <Shell /> : <Navigate to="/painel/entrar" replace />}>
          <Route index element={<Overview />} />
          <Route path="clientes" element={<Customers />} />
          <Route path="clientes/:id" element={<CustomerPage />} />
        </Route>
      </Routes>
    </AuthCtx.Provider>
  );
}

function Login() {
  const { setUser } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      const r = await api<{ user: StaffUser }>('/auth/login', { method: 'POST', json: { email, password } });
      setUser(r.user);
    } catch (ex) {
      setError((ex as ApiError).message);
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="login">
      <form className="login-caixa" onSubmit={submit}>
        <Logo width={170} />
        <h1 className="t3">Painel da equipe</h1>
        <div className="campo">
          <label htmlFor="email">E-mail</label>
          <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="campo">
          <label htmlFor="senha">Senha</label>
          <input id="senha" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && (
          <p className="aviso" role="alert">
            {error}
          </p>
        )}
        <button className="btn" disabled={sending}>
          {sending ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </div>
  );
}

function Shell() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    navigate('/painel/entrar');
  }
  return (
    <div className="painel">
      <header className="painel-topo">
        <Link to="/painel" aria-label="Visão geral">
          <Logo width={140} />
        </Link>
        <nav aria-label="Painel">
          <NavLink to="/painel" end>
            Visão geral
          </NavLink>
          <NavLink to="/painel/clientes">Clientes</NavLink>
        </nav>
        <div className="painel-user">
          <span>{user?.name}</span>
          <button className="link-btn" onClick={logout}>
            Sair
          </button>
        </div>
      </header>
      <main className="painel-main">
        <Outlet />
      </main>
    </div>
  );
}

// ---------- visão geral ----------
function Goal({ label, value, goal, unit = '', invert = false, note }: { label: string; value: number | null; goal: number; unit?: string; invert?: boolean; note?: ReactNode }) {
  const pct = value === null ? 0 : Math.min(100, (value / goal) * 100);
  const ok = value !== null && (invert ? value <= goal : value >= goal);
  return (
    <div className="meta">
      <p className="meta-rotulo">{label}</p>
      <p className="meta-valor num">
        {value === null ? '—' : `${value}${unit}`} <span>{invert ? 'limite' : 'meta'} {goal}{unit}</span>
      </p>
      <div className={`meta-barra ${ok ? 'ok' : ''} ${invert && !ok && value !== null ? 'passou' : ''}`} aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </div>
      {note && <p className="apoio meta-nota">{note}</p>}
    </div>
  );
}

function Overview() {
  const metrics = useLoad<Metrics>('/metrics');
  const week = useLoad<{ items: WeekReminder[] }>('/reminders/week');
  const m = metrics.data;

  async function done(id: number) {
    await api(`/reminders/${id}/done`, { method: 'POST' });
    week.reload();
  }

  return (
    <div className="painel-pagina">
      <h1 className="t2">Visão geral</h1>
      {metrics.error && <p className="aviso">{metrics.error}</p>}
      {m && (
        <section className="metas" aria-label="Metas do teste">
          <Goal label="Pagantes ativos" value={m.customers.activePaying} goal={m.goals.payingCustomers} note={`${m.customers.awaitingPayment} aguardando pagamento · ${m.newThisWeek.signups} cadastros na semana`} />
          <Goal
            label="Renovação do 2º mês"
            value={m.secondMonthRenewal.rate === null ? null : Math.round(m.secondMonthRenewal.rate * 100)}
            goal={Math.round(m.goals.secondMonthRenewalRate * 100)}
            unit="%"
            note={m.secondMonthRenewal.eligible ? `${m.secondMonthRenewal.renewed} de ${m.secondMonthRenewal.eligible} renovaram` : 'Ninguém completou o 1º mês ainda'}
          />
          <Goal
            label="Minutos por cliente ativo no mês"
            value={m.minutesThisMonth.avgPerActiveCustomer === null ? null : Math.round(m.minutesThisMonth.avgPerActiveCustomer)}
            goal={m.minutesThisMonth.limitPerCustomer}
            unit=" min"
            invert
            note={`${m.minutesThisMonth.totalMinutes} min no total em ${m.minutesThisMonth.month}`}
          />
        </section>
      )}

      <div className="painel-colunas">
        <section aria-labelledby="sem-titulo">
          <h2 id="sem-titulo" className="t3">
            Lembretes até daqui a 7 dias
          </h2>
          {week.data && week.data.items.length === 0 && <p className="vazio">Nenhum lembrete pendente. Crie lembretes na ficha de cada cliente.</p>}
          {week.data && week.data.items.length > 0 && (
            <table className="tabela">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Lembrete</th>
                  <th>Cliente</th>
                  <th>
                    <span className="sr-only">Ação</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {week.data.items.map((r) => (
                  <tr key={r.id} className={r.overdue ? 'atrasado' : ''}>
                    <td className="num">
                      {formatDate(r.nextDate)}
                      {r.overdue && <span className="tag">atrasado</span>}
                    </td>
                    <td>
                      {REMINDER_LABEL[r.type]} · {r.plantNickname}
                    </td>
                    <td>
                      <Link to={`/painel/clientes/${r.customerId}`}>{r.customerName}</Link>
                    </td>
                    <td>
                      <button className="btn pequeno secundario" onClick={() => done(r.id)}>
                        Feito
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        {m && (
          <aside className="painel-lateral">
            <section>
              <h2 className="t3">Acima de {m.minutesThisMonth.limitPerCustomer} min no mês</h2>
              {m.minutesThisMonth.customersOverLimit.length ? (
                <ul className="lista-simples">
                  {m.minutesThisMonth.customersOverLimit.map((c) => (
                    <li key={c.customerId}>
                      <Link to={`/painel/clientes/${c.customerId}`}>{c.name}</Link> <span className="num">{c.minutes} min</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="vazio">Ninguém. O preço está se pagando.</p>
              )}
            </section>
            <section>
              <h2 className="t3">Perguntas mais frequentes</h2>
              {m.topQuestions.length ? (
                <ol className="lista-simples">
                  {m.topQuestions.slice(0, 10).map((q) => (
                    <li key={q.question}>
                      {q.question} <span className="num">{q.count}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="vazio">Registre os atendimentos para ver as perguntas que mais se repetem.</p>
              )}
            </section>
            <section>
              <h2 className="t3">Motivos de cancelamento</h2>
              {m.cancellationReasons.length ? (
                <ul className="lista-simples">
                  {m.cancellationReasons.map((r) => (
                    <li key={r.reason}>
                      {r.reason} <span className="num">{r.count}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="vazio">Nenhum cancelamento.</p>
              )}
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}

// ---------- clientes ----------
const FILTERS: { value: '' | Status; label: string }[] = [
  { value: '', label: 'Todos' },
  { value: 'aguardando_pagamento', label: 'Aguardando pagamento' },
  { value: 'ativo', label: 'Ativos' },
  { value: 'cancelado', label: 'Cancelados' },
];

function StatusTag({ status }: { status: Status }) {
  return <span className={`status status-${status}`}>{STATUS_LABEL[status]}</span>;
}

function Customers() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as '' | Status;
  const [q, setQ] = useState(params.get('q') ?? '');
  const qs = new URLSearchParams();
  if (status) qs.set('status', status);
  if (params.get('q')) qs.set('q', params.get('q')!);
  qs.set('limit', '200');
  const list = useLoad<{ items: CustomerRow[]; total: number }>(`/customers?${qs}`);

  return (
    <div className="painel-pagina">
      <h1 className="t2">Clientes</h1>
      <div className="filtros">
        <div className="abas" role="tablist" aria-label="Filtrar por situação">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              role="tab"
              aria-selected={status === f.value}
              onClick={() => {
                const p = new URLSearchParams(params);
                if (f.value) p.set('status', f.value);
                else p.delete('status');
                setParams(p);
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
        <form
          className="busca"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            const p = new URLSearchParams(params);
            if (q.trim()) p.set('q', q.trim());
            else p.delete('q');
            setParams(p);
          }}
        >
          <label htmlFor="busca" className="sr-only">
            Buscar por nome, WhatsApp, e-mail ou cidade
          </label>
          <input id="busca" type="search" placeholder="Nome, WhatsApp, cidade…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn pequeno">Buscar</button>
        </form>
      </div>
      {list.error && <p className="aviso">{list.error}</p>}
      {list.data && list.data.items.length === 0 && (
        <p className="vazio">{params.get('q') || status ? 'Nenhum cliente com esse filtro.' : 'Ainda não há cadastros. Eles chegam pelo formulário do site.'}</p>
      )}
      {list.data && list.data.items.length > 0 && (
        <div className="tabela-rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Nome</th>
                <th>WhatsApp</th>
                <th>Cidade</th>
                <th className="n">Plantas</th>
                <th className="n">Min. no mês</th>
                <th>Situação</th>
                <th>Cadastro</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link to={`/painel/clientes/${c.id}`}>{c.name}</Link>
                  </td>
                  <td className="num">{formatWhatsapp(c.whatsapp)}</td>
                  <td>{c.city}</td>
                  <td className="n num">{c.plantCount}</td>
                  <td className="n num">{c.minutesThisMonth}</td>
                  <td>
                    <StatusTag status={c.status} />
                  </td>
                  <td className="num">{formatDate(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="apoio">{list.data.total} no total</p>
        </div>
      )}
    </div>
  );
}

// ---------- ficha do cliente ----------
function CustomerPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad<CustomerDetail>(`/customers/${id}`);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  async function act(fn: () => Promise<unknown>, ok?: string) {
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ text: ok, ok: true });
      reload();
    } catch (e) {
      setMsg({ text: (e as ApiError).message, ok: false });
    }
  }

  if (error) return <div className="painel-pagina"><p className="aviso">{error}</p></div>;
  if (!data) return <div className="painel-pagina"><p>Carregando…</p></div>;
  const c = data.customer;

  return (
    <div className="painel-pagina">
      <p>
        <Link to="/painel/clientes">← Clientes</Link>
      </p>
      <div className="ficha-topo">
        <div>
          <h1 className="t2">{c.name}</h1>
          <p className="ficha-dados">
            <a href={`https://wa.me/55${c.whatsapp}`} target="_blank" rel="noopener noreferrer" className="num">
              {formatWhatsapp(c.whatsapp)}
            </a>
            <span>{c.city}</span>
            {c.email && <span>{c.email}</span>}
            <span>Cadastro em {formatDate(c.createdAt)}</span>
          </p>
        </div>
        <StatusTag status={c.status} />
      </div>
      {msg && (
        <p className={`aviso ${msg.ok ? 'ok' : ''}`} role={msg.ok ? 'status' : 'alert'}>
          {msg.text}
        </p>
      )}

      <section className="bloco" aria-labelledby="assinatura">
        <h2 id="assinatura" className="t3">
          Assinatura
        </h2>
        <dl className="pares">
          <div>
            <dt>Início</dt>
            <dd className="num">{formatDate(c.startDate)}</dd>
          </div>
          <div>
            <dt>Próxima renovação</dt>
            <dd className="num">{formatDate(c.renewalDate)}</dd>
          </div>
          <div>
            <dt>Meses pagos</dt>
            <dd className="num">{c.monthsPaid}</dd>
          </div>
          <div>
            <dt>Minutos neste mês</dt>
            <dd className="num">{data.minutesThisMonth}</dd>
          </div>
          {c.cancelReason && (
            <div>
              <dt>Motivo do cancelamento</dt>
              <dd>{c.cancelReason}</dd>
            </div>
          )}
        </dl>
        <div className="acoes">
          {c.status !== 'ativo' && (
            <button className="btn pequeno" onClick={() => act(() => api(`/customers/${c.id}/status`, { method: 'PATCH', json: { status: 'ativo' } }), 'Cliente ativado: 1º mês registrado como pago.')}>
              Marcar como pago (ativar)
            </button>
          )}
          {c.status === 'ativo' && (
            <button className="btn pequeno" onClick={() => act(() => api(`/customers/${c.id}/renew`, { method: 'POST' }), 'Renovação registrada.')}>
              Registrar renovação
            </button>
          )}
          {c.status !== 'cancelado' && <CancelForm onCancel={(reason) => act(() => api(`/customers/${c.id}/status`, { method: 'PATCH', json: { status: 'cancelado', reason } }), 'Assinatura cancelada.')} />}
        </div>
      </section>

      <section className="bloco" aria-labelledby="pets">
        <h2 id="pets" className="t3">
          Pets
        </h2>
        <p>{data.pets.length ? data.pets.map((p) => `${p.name} (${PET_LABEL[p.species].toLowerCase()})`).join(', ') : 'Nenhum pet informado.'}</p>
      </section>

      <section className="bloco" aria-labelledby="plantas">
        <h2 id="plantas" className="t3">
          Plantas ({data.plants.length} de 5)
        </h2>
        <div className="plantas-painel">
          {data.plants.map((p) => (
            <PlantEditor key={p.id} plant={p} onChange={reload} />
          ))}
        </div>
      </section>

      <section className="bloco" aria-labelledby="atend">
        <h2 id="atend" className="t3">
          Atendimentos
        </h2>
        <InteractionForm customerId={c.id} onSaved={reload} />
        {data.interactions.length ? (
          <table className="tabela">
            <thead>
              <tr>
                <th>Data</th>
                <th className="n">Min.</th>
                <th>Pergunta</th>
                <th>Assunto</th>
                <th>Quem</th>
                <th>
                  <span className="sr-only">Ação</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.interactions.map((i) => (
                <tr key={i.id}>
                  <td className="num">{formatDate(i.date)}</td>
                  <td className="n num">{i.minutes}</td>
                  <td>
                    {i.question}
                    {i.answerSummary && <span className="apoio resposta">{i.answerSummary}</span>}
                  </td>
                  <td>{i.topic ?? '—'}</td>
                  <td>{i.staffName ?? '—'}</td>
                  <td>
                    <button className="link-btn" onClick={() => act(() => api(`/interactions/${i.id}`, { method: 'DELETE' }))}>
                      Apagar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="vazio">Nenhum atendimento registrado.</p>
        )}
      </section>

      <section className="bloco perigo" aria-labelledby="lgpd">
        <h2 id="lgpd" className="t3">
          Excluir todos os dados (pedido LGPD)
        </h2>
        <p>Apaga o cliente, os pets, as plantas, os lembretes e os atendimentos. Não dá para desfazer. Apague também as fotos no WhatsApp.</p>
        <DeleteForm
          name={c.name}
          onDelete={() =>
            act(async () => {
              await api(`/customers/${c.id}`, { method: 'DELETE' });
              navigate('/painel/clientes');
            })
          }
        />
      </section>
    </div>
  );
}

function CancelForm({ onCancel }: { onCancel: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open)
    return (
      <button className="btn pequeno perigo" onClick={() => setOpen(true)}>
        Cancelar assinatura
      </button>
    );
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (reason.trim()) onCancel(reason.trim());
      }}
    >
      <div className="campo">
        <label htmlFor="motivo">Motivo do cancelamento (o que o cliente disse)</label>
        <input id="motivo" value={reason} onChange={(e) => setReason(e.target.value)} required autoFocus />
      </div>
      <button className="btn pequeno perigo">Confirmar cancelamento</button>
      <button type="button" className="link-btn" onClick={() => setOpen(false)}>
        Voltar
      </button>
    </form>
  );
}

function DeleteForm({ name, onDelete }: { name: string; onDelete: () => void }) {
  const [typed, setTyped] = useState('');
  const first = name.split(' ')[0];
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed.trim().toLowerCase() === first.toLowerCase()) onDelete();
      }}
    >
      <div className="campo">
        <label htmlFor="confirma">Para confirmar, digite “{first}”</label>
        <input id="confirma" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
      <button className="btn pequeno perigo" disabled={typed.trim().toLowerCase() !== first.toLowerCase()}>
        Excluir para sempre
      </button>
    </form>
  );
}

const TOX: Toxicity[] = ['incerta', 'segura', 'toxica'];

function PlantEditor({ plant, onChange }: { plant: Plant; onChange: () => void }) {
  const [species, setSpecies] = useState(plant.species ?? '');
  const [msg, setMsg] = useState('');
  const [rType, setRType] = useState<ReminderType>('rega');
  const [rDate, setRDate] = useState('');
  const [rFreq, setRFreq] = useState('7');

  async function patch(json: Partial<Plant>) {
    setMsg('');
    try {
      await api(`/plants/${plant.id}`, { method: 'PATCH', json });
      onChange();
    } catch (e) {
      setMsg((e as ApiError).message);
    }
  }
  async function addReminder(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    try {
      await api('/reminders', { method: 'POST', json: { plantId: plant.id, type: rType, nextDate: rDate, frequencyDays: rFreq ? Number(rFreq) : null } });
      setRDate('');
      onChange();
    } catch (ex) {
      setMsg((ex as ApiError).message);
    }
  }

  return (
    <article className="planta-ed">
      <PlantMark nickname={plant.nickname} className="planta-ed-tile" />
      <div className="planta-ed-corpo">
        <h3 className="t3">{plant.nickname}</h3>
        <p className="apoio">
          {LIGHT_LABEL[plant.light]} · {ENV_LABEL[plant.environment]} · vaso {plant.potType.toLowerCase()}
        </p>
        {plant.notes && <p className="nota">“{plant.notes}”</p>}

        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            patch({ species: species.trim() || null });
          }}
        >
          <div className="campo">
            <label htmlFor={`esp-${plant.id}`}>Espécie identificada</label>
            <input id={`esp-${plant.id}`} value={species} onChange={(e) => setSpecies(e.target.value)} placeholder="Ex.: Jiboia (Epipremnum aureum)" />
          </div>
          <button className="btn pequeno secundario">Salvar</button>
        </form>

        <fieldset className="campo">
          <legend className="rotulo">Toxicidade para pets</legend>
          <div className="tox-opcoes">
            {TOX.map((t) => (
              <label key={t} className="opcao">
                <input type="radio" name={`tox-${plant.id}`} checked={plant.toxicity === t} onChange={() => patch({ toxicity: t })} />
                <span>
                  <ToxBadge toxicity={t} short />
                </span>
              </label>
            ))}
          </div>
          {plant.toxicity === 'segura' && !plant.species && <p className="erro-campo">Marcou “segura” sem espécie identificada. Na dúvida, deixe em análise.</p>}
        </fieldset>

        <div className="lembretes">
          <p className="rotulo">Lembretes</p>
          {plant.reminders.length ? (
            <ul className="lista-simples">
              {plant.reminders.map((r) => (
                <li key={r.id}>
                  <span>
                    {REMINDER_LABEL[r.type]} · próximo <span className="num">{formatDate(r.nextDate)}</span>
                    {r.frequencyDays ? ` · a cada ${r.frequencyDays} dias` : ''}
                  </span>
                  <button
                    className="link-btn"
                    onClick={async () => {
                      await api(`/reminders/${r.id}`, { method: 'DELETE' });
                      onChange();
                    }}
                  >
                    Remover
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="vazio">Sem lembretes.</p>
          )}
          <form className="lembrete-form" onSubmit={addReminder}>
            <label className="sr-only" htmlFor={`rt-${plant.id}`}>
              Tipo
            </label>
            <select id={`rt-${plant.id}`} value={rType} onChange={(e) => setRType(e.target.value as ReminderType)}>
              {(Object.keys(REMINDER_LABEL) as ReminderType[]).map((t) => (
                <option key={t} value={t}>
                  {REMINDER_LABEL[t]}
                </option>
              ))}
            </select>
            <label className="sr-only" htmlFor={`rd-${plant.id}`}>
              Próxima data
            </label>
            <input id={`rd-${plant.id}`} type="date" value={rDate} onChange={(e) => setRDate(e.target.value)} required />
            <label className="sr-only" htmlFor={`rf-${plant.id}`}>
              Repetir a cada quantos dias
            </label>
            <input id={`rf-${plant.id}`} type="number" min={1} max={365} value={rFreq} onChange={(e) => setRFreq(e.target.value)} placeholder="dias" />
            <button className="btn pequeno secundario">Adicionar</button>
          </form>
        </div>
        {msg && <p className="aviso">{msg}</p>}
        <p className="apoio">Estado atual: {TOX_LABEL[plant.toxicity]}</p>
      </div>
    </article>
  );
}

function InteractionForm({ customerId, onSaved }: { customerId: number; onSaved: () => void }) {
  const [minutes, setMinutes] = useState('');
  const [question, setQuestion] = useState('');
  const [topic, setTopic] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api(`/customers/${customerId}/interactions`, {
        method: 'POST',
        json: { minutes: Number(minutes), question, topic: topic || null, answerSummary: answer || null },
      });
      setMinutes('');
      setQuestion('');
      setTopic('');
      setAnswer('');
      onSaved();
    } catch (ex) {
      setError((ex as ApiError).message);
    }
  }
  return (
    <form className="atend-form" onSubmit={submit}>
      <div className="campo">
        <label htmlFor="min">Minutos gastos</label>
        <input id="min" type="number" inputMode="numeric" min={0} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} required />
      </div>
      <div className="campo">
        <label htmlFor="assunto">Assunto</label>
        <input id="assunto" list="assuntos" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="toxicidade, rega…" />
        <datalist id="assuntos">
          <option value="toxicidade" />
          <option value="identificação" />
          <option value="rega" />
          <option value="folha amarela" />
          <option value="praga" />
          <option value="adubação" />
          <option value="mudança de vaso" />
        </datalist>
      </div>
      <div className="campo atend-largo">
        <label htmlFor="perg">Pergunta do cliente</label>
        <input id="perg" value={question} onChange={(e) => setQuestion(e.target.value)} required />
      </div>
      <div className="campo atend-largo">
        <label htmlFor="resp">Resumo da resposta (opcional)</label>
        <textarea id="resp" value={answer} onChange={(e) => setAnswer(e.target.value)} />
      </div>
      {error && <p className="aviso atend-largo">{error}</p>}
      <button className="btn pequeno">Registrar atendimento</button>
    </form>
  );
}
