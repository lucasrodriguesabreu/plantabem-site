import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, LIGHT_LABEL, PlantMark } from '../brand/Brand';
import { api, ApiError, type Environment, type Light, type PetSpecies } from '../lib/api';
import { PLANS, perMonth, planById, reais, type Cycle, type PlanId, type Weekday } from '../lib/plans';
import { GoogleSignup } from '../components/GoogleSignup';
import { WhatsAppAlternativa } from '../components/WhatsAppAlternativa';
import { ActionLink } from '../components/ActionLink';
import { useConfig, useMainAction, type MainAction } from '../lib/useAction';
import './signup.css';

interface PetDraft {
  species: PetSpecies;
  name: string;
}
interface PlantDraft {
  nickname: string;
  light: Light | '';
  potType: string;
  environment: Environment | '';
  notes: string;
}
interface Draft {
  plan: PlanId;
  cycle: Cycle;
  noticeDay: Weekday;
  name: string;
  whatsapp: string;
  email: string;
  city: string;
  pets: PetDraft[];
  plants: PlantDraft[];
  /** Conta Google ligada: o e-mail vem dela, já confirmado. */
  google: { email: string; ticket: string } | null;
}

const EMPTY_PLANT: PlantDraft = { nickname: '', light: '', potType: '', environment: '', notes: '' };
const EMPTY: Draft = { plan: 'vaso', cycle: 'mensal', noticeDay: 'dom', name: '', whatsapp: '', email: '', city: '', pets: [], plants: [{ ...EMPTY_PLANT }], google: null };
const STEPS = ['Plano', 'Você', 'Plantas', 'Pets', 'Confirmar'] as const;
const LIGHT_ICON = { sol_direto: 'sol', meia_sombra: 'nublado', sombra: 'olhar' } as const;
const POTS = ['Plástico', 'Barro', 'Cerâmica esmaltada', 'Cimento', 'Autoirrigável', 'Cachepô sem furo', 'Outro'];
const KEY = 'plantabem-cadastro';

function loadDraft(params: URLSearchParams): Draft {
  let d = EMPTY;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) d = { ...EMPTY, ...JSON.parse(raw) };
  } catch {
    /* sem armazenamento: começa vazio */
  }
  const plano = params.get('plano');
  const ciclo = params.get('ciclo');
  if (plano && PLANS.some((p) => p.id === plano)) d = { ...d, plan: plano as PlanId };
  if (ciclo === 'mensal' || ciclo === 'anual') d = { ...d, cycle: ciclo };
  return d;
}

function maskWhatsapp(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

type Errors = Record<string, string>;

function validate(step: number, d: Draft): Errors {
  const e: Errors = {};
  if (step === 1) {
    if (!d.name.trim()) e.name = 'Conte como podemos te chamar.';
    const digits = d.whatsapp.replace(/\D/g, '');
    if (!/^[1-9][1-9]\d{8,9}$/.test(digits)) e.whatsapp = 'Informe DDD + número, por exemplo (11) 91234-5678.';
    if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) e.email = 'Confira o e-mail, ou deixe em branco.';
    if (!d.city.trim()) e.city = 'Escreva a cidade: a semana usa a previsão do tempo dela.';
  }
  if (step === 3) {
    d.pets.forEach((p, i) => {
      if (!p.name.trim()) e[`pets.${i}.name`] = 'Qual o nome?';
    });
  }
  if (step === 2) {
    d.plants.forEach((p, i) => {
      if (!p.nickname.trim()) e[`plants.${i}.nickname`] = 'Dê um apelido, como "jiboia da sala".';
      if (!p.light) e[`plants.${i}.light`] = 'Escolha quanta luz ela recebe.';
      if (!p.environment) e[`plants.${i}.environment`] = 'Dentro ou fora de casa?';
      if (!p.potType) e[`plants.${i}.potType`] = 'Escolha o tipo de vaso.';
    });
    const max = planById(d.plan).maxPlants;
    if (d.plants.length > max) e.plantsMax = `O plano ${planById(d.plan).name} cobre até ${max} plantas. Volte ao passo 1 e escolha uma faixa maior.`;
  }
  return e;
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="campo">
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p className="dica" id={`${id}-dica`}>
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p className="erro-campo" id={`${id}-erro`}>
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Durante o teste, o cadastro começa pelo WhatsApp (foto → diagnóstico grátis → cidade):
 * com o número configurado e o formulário desligado (`SIGNUP_FORM`), /cadastro só leva até lá.
 */
export function Signup() {
  const config = useConfig();
  const action = useMainAction('hero');
  if (action.whatsapp && !config?.signupForm) return <SignupPeloWhatsApp action={action} />;
  return <SignupForm />;
}

function SignupPeloWhatsApp({ action }: { action: MainAction }) {
  return (
    <div className="pagina">
      <div className="wrap pagina-in">
        <h1 className="t1">O teste grátis começa pelo WhatsApp.</h1>
        <p className="medida grande">
          Mande uma foto da sua planta: a IA diz o que ela tem e o que fazer hoje. Depois é só dizer a sua cidade, e você recebe os
          cuidados dos próximos 3 dias com a previsão do tempo. Sem cartão.
        </p>
        <div className="btn-row">
          <ActionLink action={action} className="btn btn--primary" />
        </div>
        <p className="apoio">
          Já é cliente? <Link to="/minha-area">Entre na sua área</Link>.
        </p>
      </div>
    </div>
  );
}

function SignupForm() {
  const [params] = useSearchParams();
  const [draft, setDraft] = useState<Draft>(() => loadDraft(params));
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(draft));
    } catch {
      /* ignorado */
    }
  }, [draft]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const setPlant = (i: number, patch: Partial<PlantDraft>) =>
    setDraft((d) => ({ ...d, plants: d.plants.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  const setPet = (i: number, patch: Partial<PetDraft>) =>
    setDraft((d) => ({ ...d, pets: d.pets.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));

  const err = (k: string) => errors[k];
  const aria = (k: string, hint = false) => ({
    'aria-invalid': errors[k] ? (true as const) : undefined,
    'aria-describedby': [hint ? `${k}-dica` : '', errors[k] ? `${k}-erro` : ''].filter(Boolean).join(' ') || undefined,
  });

  function next(e?: FormEvent) {
    e?.preventDefault();
    const v = validate(step, draft);
    setErrors(v);
    if (Object.keys(v).length) {
      const first = document.getElementById(Object.keys(v)[0]);
      first?.focus();
      return;
    }
    setStep((s) => s + 1);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!consent) {
      setErrors({ consent: 'Para continuar, aceite o uso dos seus dados e fotos como descrito.' });
      document.getElementById('consent')?.focus();
      return;
    }
    setSending(true);
    setServerError('');
    try {
      const res = await api<{ id: number; status: string; paymentLink: string }>('/signup', {
        method: 'POST',
        json: {
          name: draft.name,
          whatsapp: draft.whatsapp,
          email: draft.google?.email ?? (draft.email || null),
          googleTicket: draft.google?.ticket ?? null,
          city: draft.city,
          lgpdConsent: true,
          pets: draft.pets.filter((p) => p.name.trim()),
          plants: draft.plants.map((p) => ({ ...p, notes: p.notes || null })),
          plan: draft.plan,
          cycle: draft.cycle,
          noticeDay: draft.noticeDay,
        },
      });
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        /* ignorado */
      }
      const done = { name: draft.name.split(' ')[0], paymentLink: res.paymentLink, plants: draft.plants, plan: draft.plan, cycle: draft.cycle };
      if (res.paymentLink) {
        // Cadastro concluído: leva direto para a página de pagamento (app financeiro).
        window.location.assign(res.paymentLink);
        return;
      }
      navigate('/cadastro/pronto', { state: done });
    } catch (ex) {
      const a = ex as ApiError;
      if (a.code === 'google_expirado' || a.code === 'google_ja_cadastrado') set('google', null);
      setServerError(a.details?.length ? `${a.message} ${a.details.map((d) => d.message).join(' ')}` : a.message);
      setSending(false);
    }
  }

  const progress = useMemo(() => STEPS.map((s, i) => ({ s, state: i < step ? 'feito' : i === step ? 'atual' : 'depois' })), [step]);

  const plan = planById(draft.plan);
  const price = draft.cycle === 'mensal' ? `R$ ${reais(plan.monthly)} por mês` : `R$ ${reais(plan.annual)} por ano (equivale a R$ ${perMonth(plan.annual)} por mês)`;
  /** Botão do Google (ou o aviso de conta ligada). Aparece já na 1ª tela e de novo em "Seus dados". */
  const googleBlock = (orText: string, afterLink?: () => void) =>
    draft.google ? (
      <p className="google-ligado" role="status">
        <GoogleG />
        <span>
          Conectado com o Google: <strong>{draft.google.email}</strong>
        </span>
        <button type="button" className="link-btn" onClick={() => set('google', null)}>
          Usar outro e-mail
        </button>
      </p>
    ) : (
      <GoogleSignup
        orText={orText}
        onLinked={(g) => {
          setDraft((d) => ({ ...d, name: d.name.trim() ? d.name : (g.name ?? ''), email: g.email, google: { email: g.email, ticket: g.ticket } }));
          setErrors({});
          afterLink?.();
        }}
      />
    );
  const back = (n: number) => (
    <button type="button" className="link-btn" onClick={() => setStep(n)}>
      Voltar
    </button>
  );

  return (
    <div className="cadastro">
      <div className="wrap cadastro-in">
        <ol className="etapas" aria-label="Etapas do cadastro">
          {progress.map(({ s, state }, i) => (
            <li key={s} className={state} aria-current={state === 'atual' ? 'step' : undefined}>
              <span className="num">{i + 1}</span> {s}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <form onSubmit={next} noValidate className="etapa">
            <h1 className="t2" tabIndex={-1} ref={headingRef}>
              Escolha o plano pelo número de plantas
            </h1>
            <p className="medida">Todos os planos têm os mesmos recursos. Se depois precisar de mais plantas, é só subir de faixa.</p>
            {googleBlock('ou siga sem o Google')}
            <WhatsAppAlternativa />
            <fieldset className="campo">
              <legend className="rotulo">Plano</legend>
              <div className="planos-opcoes">
                {PLANS.map((p) => (
                  <label key={p.id} className="plano-opcao">
                    <input type="radio" name="plano" checked={draft.plan === p.id} onChange={() => set('plan', p.id)} />
                    <span>
                      <strong>{p.name}</strong>
                      <span className="apoio">até {p.maxPlants} plantas</span>
                      <span className="plano-opcao__preco num">R$ {draft.cycle === 'mensal' ? reais(p.monthly) : perMonth(p.annual)}<small> por mês</small></span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="campo">
              <legend className="rotulo">Pagamento</legend>
              <div className="opcoes">
                {(['mensal', 'anual'] as Cycle[]).map((c) => (
                  <label key={c} className="opcao">
                    <input type="radio" name="ciclo" checked={draft.cycle === c} onChange={() => set('cycle', c)} />
                    <span>{c === 'mensal' ? 'Mensal, sem fidelidade' : 'Anual: 3 meses grátis, em até 12x ou Pix'}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="etapa-acoes">
              <button className="btn">Continuar</button>
            </div>
          </form>
        )}

        {step === 1 && (
          <form onSubmit={next} noValidate className="etapa">
            <h1 className="t2" tabIndex={-1} ref={headingRef}>
              Seus dados
            </h1>
            <p className="medida">A IA responde no WhatsApp que você informar aqui. A cidade serve para a previsão do tempo.</p>
            {googleBlock('ou preencha', () => document.getElementById('whatsapp')?.focus())}
            <div className="grade-campos">
              <Field id="name" label="Seu nome" error={err('name')}>
                <input id="name" autoComplete="name" value={draft.name} onChange={(e) => set('name', e.target.value)} {...aria('name')} />
              </Field>
              <Field id="whatsapp" label="WhatsApp com DDD" error={err('whatsapp')}>
                <input id="whatsapp" inputMode="tel" autoComplete="tel-national" value={draft.whatsapp} onChange={(e) => set('whatsapp', maskWhatsapp(e.target.value))} {...aria('whatsapp')} />
              </Field>
              {draft.google ? (
                <Field id="email" label="E-mail" hint="Confirmado pelo Google. Só para recibos, nada de propaganda.">
                  <input id="email" type="email" value={draft.google.email} readOnly aria-describedby="email-dica" />
                </Field>
              ) : (
                <Field id="email" label="E-mail (opcional)" error={err('email')} hint="Só para recibos. Nada de propaganda.">
                  <input id="email" type="email" autoComplete="email" value={draft.email} onChange={(e) => set('email', e.target.value)} {...aria('email', true)} />
                </Field>
              )}
              <Field id="city" label="Cidade" error={err('city')} hint="A semana de cuidados usa a previsão do tempo dela.">
                <input id="city" autoComplete="address-level2" value={draft.city} onChange={(e) => set('city', e.target.value)} {...aria('city', true)} />
              </Field>
            </div>
            <div className="etapa-acoes">
              {back(0)}
              <button className="btn">Continuar</button>
            </div>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={next} noValidate className="etapa">
            <h1 className="t2" tabIndex={-1} ref={headingRef}>
              As suas plantas
            </h1>
            <p className="medida">
              Até {plan.maxPlants} no plano {plan.name}. Não precisa saber o nome da planta: um apelido basta, e a IA identifica pela foto.
            </p>
            <div className="lista-itens">
              {draft.plants.map((p, i) => (
                <fieldset key={i} className="item planta">
                  <legend className="t3">Planta {i + 1}</legend>
                  <div className="planta-previa">
                    <PlantMark nickname={p.nickname || `Planta ${i + 1}`} />
                    <p className="apoio">Cada planta ganha uma ficha. Ela começa “em análise” e a IA completa a espécie com a primeira foto.</p>
                  </div>
                  <div className="planta-campos">
                    <Field id={`plants.${i}.nickname`} label="Apelido" error={err(`plants.${i}.nickname`)} hint="Por exemplo: jiboia da sala.">
                      <input id={`plants.${i}.nickname`} value={p.nickname} onChange={(e) => setPlant(i, { nickname: e.target.value })} {...aria(`plants.${i}.nickname`, true)} />
                    </Field>
                    <fieldset className="campo">
                      <legend className="rotulo">Quanta luz ela recebe</legend>
                      <div className="opcoes" id={`plants.${i}.light`} tabIndex={-1}>
                        {(Object.keys(LIGHT_LABEL) as Light[]).map((l) => (
                          <label key={l} className="opcao">
                            <input type="radio" name={`luz-${i}`} checked={p.light === l} onChange={() => setPlant(i, { light: l })} />
                            <span>
                              <Icon name={LIGHT_ICON[l]} size={20} />
                              {LIGHT_LABEL[l]}
                            </span>
                          </label>
                        ))}
                      </div>
                      {err(`plants.${i}.light`) && <p className="erro-campo">{err(`plants.${i}.light`)}</p>}
                    </fieldset>
                    <fieldset className="campo">
                      <legend className="rotulo">Onde ela fica</legend>
                      <div className="opcoes" id={`plants.${i}.environment`} tabIndex={-1}>
                        {(['dentro', 'fora'] as Environment[]).map((v) => (
                          <label key={v} className="opcao">
                            <input type="radio" name={`amb-${i}`} checked={p.environment === v} onChange={() => setPlant(i, { environment: v })} />
                            <span>{v === 'dentro' ? 'Dentro de casa' : 'Fora: varanda, quintal'}</span>
                          </label>
                        ))}
                      </div>
                      {err(`plants.${i}.environment`) && <p className="erro-campo">{err(`plants.${i}.environment`)}</p>}
                    </fieldset>
                    <Field id={`plants.${i}.potType`} label="Tipo de vaso" error={err(`plants.${i}.potType`)}>
                      <select id={`plants.${i}.potType`} value={p.potType} onChange={(e) => setPlant(i, { potType: e.target.value })} {...aria(`plants.${i}.potType`)}>
                        <option value="">Escolha</option>
                        {POTS.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </Field>
                    <Field id={`plants.${i}.notes`} label="O que está acontecendo com ela (opcional)" hint="Folhas amarelas, manchas, caiu do vaso…">
                      <textarea id={`plants.${i}.notes`} value={p.notes} onChange={(e) => setPlant(i, { notes: e.target.value })} aria-describedby={`plants.${i}.notes-dica`} />
                    </Field>
                    {draft.plants.length > 1 && (
                      <button type="button" className="link-btn" onClick={() => set('plants', draft.plants.filter((_, j) => j !== i))}>
                        Remover esta planta
                      </button>
                    )}
                  </div>
                </fieldset>
              ))}
            </div>
            {err('plantsMax') && <p className="aviso" role="alert">{err('plantsMax')}</p>}
            {draft.plants.length < plan.maxPlants ? (
              <button type="button" className="btn secundario pequeno" onClick={() => set('plants', [...draft.plants, { ...EMPTY_PLANT }])}>
                Adicionar outra planta ({draft.plants.length} de {plan.maxPlants})
              </button>
            ) : (
              <p className="aviso">
                Você chegou a {plan.maxPlants} plantas, o limite do plano {plan.name}.{' '}
                {plan.id !== 'jardim' && (
                  <button type="button" className="link-btn" onClick={() => setStep(0)}>
                    Trocar de plano
                  </button>
                )}
              </p>
            )}
            <div className="etapa-acoes">
              {back(1)}
              <button className="btn">Continuar</button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={next} noValidate className="etapa">
            <h1 className="t2" tabIndex={-1} ref={headingRef}>
              Pets em casa (opcional)
            </h1>
            <p className="medida">Com um gato ou cachorro cadastrado, o modo pet mostra em cada planta se ela é segura, tóxica ou ainda em análise. Sem pet, é só continuar.</p>
            <div className="lista-itens">
              {draft.pets.map((p, i) => (
                <fieldset key={i} className="item">
                  <legend className="t3">Pet {i + 1}</legend>
                  <div className="opcoes" role="radiogroup" aria-label={`Espécie do pet ${i + 1}`}>
                    {(['gato', 'cachorro', 'outro'] as PetSpecies[]).map((sp) => (
                      <label key={sp} className="opcao">
                        <input type="radio" name={`pet-${i}`} checked={p.species === sp} onChange={() => setPet(i, { species: sp })} />
                        <span>{sp === 'gato' ? 'Gato' : sp === 'cachorro' ? 'Cachorro' : 'Outro'}</span>
                      </label>
                    ))}
                  </div>
                  <Field id={`pets.${i}.name`} label="Nome" error={err(`pets.${i}.name`)}>
                    <input id={`pets.${i}.name`} value={p.name} onChange={(e) => setPet(i, { name: e.target.value })} {...aria(`pets.${i}.name`)} />
                  </Field>
                  <button type="button" className="link-btn" onClick={() => set('pets', draft.pets.filter((_, j) => j !== i))}>
                    Remover este pet
                  </button>
                </fieldset>
              ))}
            </div>
            {draft.pets.length < 10 && (
              <button type="button" className="btn secundario pequeno" onClick={() => set('pets', [...draft.pets, { species: 'gato', name: '' }])}>
                Adicionar um pet
              </button>
            )}
            <div className="etapa-acoes">
              {back(2)}
              <button className="btn">Continuar</button>
            </div>
          </form>
        )}

        {step === 4 && (
          <form onSubmit={submit} noValidate className="etapa">
            <h1 className="t2" tabIndex={-1} ref={headingRef}>
              Confira e confirme
            </h1>
            <div className="resumo">
              <section>
                <h2 className="t3">Plano</h2>
                <p>
                  {plan.name}, até {plan.maxPlants} plantas · {price}
                </p>
                <button type="button" className="link-btn" onClick={() => setStep(0)}>
                  Editar
                </button>
              </section>
              <section>
                <h2 className="t3">Você</h2>
                <p>
                  {draft.name} · {draft.whatsapp} · {draft.city}
                  {(draft.google?.email ?? draft.email) && ` · ${draft.google?.email ?? draft.email}`}
                  {draft.google && ' (Google)'}
                </p>
                <button type="button" className="link-btn" onClick={() => setStep(1)}>
                  Editar
                </button>
              </section>
              <section>
                <h2 className="t3">Plantas</h2>
                <ul className="resumo-plantas">
                  {draft.plants.map((p, i) => (
                    <li key={i}>
                      <PlantMark nickname={p.nickname} />
                      <span>
                        <strong>{p.nickname}</strong>
                        <span className="apoio">
                          {p.light && LIGHT_LABEL[p.light]} · {p.environment === 'fora' ? 'fora de casa' : 'dentro de casa'} · {p.potType}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <button type="button" className="link-btn" onClick={() => setStep(2)}>
                  Editar
                </button>
              </section>
              <section>
                <h2 className="t3">Pets</h2>
                <p>{draft.pets.filter((p) => p.name).map((p) => `${p.name} (${p.species})`).join(', ') || 'Nenhum: modo pet desligado'}</p>
                <button type="button" className="link-btn" onClick={() => setStep(3)}>
                  Editar
                </button>
              </section>
            </div>
            <div className="plano-resumo">
              <p className="t3">
                Plano {plan.name}: <span className="num">{price}</span>
              </p>
              <p className="apoio">
                Depois de confirmar, você recebe o link de pagamento. A semana das suas plantas começa quando o pagamento for confirmado. Quem responde é uma IA. {draft.cycle === 'mensal' ? 'Sem fidelidade: cancele por mensagem no WhatsApp.' : 'Anual em até 12x no cartão ou à vista no Pix.'} Nos primeiros 7 dias, você pode desistir com o valor de volta.
              </p>
            </div>
            <label className="consentimento">
              <input
                type="checkbox"
                id="consent"
                checked={consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                  setErrors({});
                }}
                aria-invalid={errors.consent ? true : undefined}
                aria-describedby={errors.consent ? 'consent-erro' : undefined}
              />
              <span>
                Concordo com os <Link to="/termos" target="_blank">termos de uso</Link> e com o uso dos meus dados, das fotos e do histórico das plantas só para identificar e cuidar delas, como explicado em{' '}
                <Link to="/privacidade" target="_blank">Privacidade e fotos</Link>. Posso pedir para apagar tudo quando quiser.
              </span>
            </label>
            {errors.consent && (
              <p className="erro-campo" id="consent-erro">
                {errors.consent}
              </p>
            )}
            {serverError && (
              <p className="aviso" role="alert">
                {serverError}
              </p>
            )}
            <div className="etapa-acoes">
              {back(3)}
              <button className="btn" disabled={sending}>
                {sending ? 'Enviando…' : 'Confirmar cadastro'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** "G" do Google em cores oficiais, só para indicar a conta ligada. */
function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
