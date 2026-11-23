import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HealthBadge, Icon, Logo, Symbol } from '../brand/Brand';
import { CARE, WEATHER, type Care, type IconName } from '../brand/marca';
import { ActionLink } from '../components/ActionLink';
import { Folhinha } from '../components/Folhinha';
import { COSTELA_RECORD, COSTELA_WEEKS, HOUSE } from '../lib/demo';
import { PLANS, perMonth, reais, type Cycle } from '../lib/plans';
import { useMainAction } from '../lib/useAction';
import './home.css';

export function Home() {
  useEffect(() => {
    document.title = 'Plantabem: jardineiro de IA no WhatsApp para plantas de apartamento';
  }, []);
  return (
    <>
      <Hero />
      <ComoFunciona />
      <Semana />
      <Ficha />
      <QuemResponde />
      <Planos />
      <Perguntas />
    </>
  );
}

/* ---------- 1. hero: a folhinha e o destacável ---------- */
function Hero() {
  const action = useMainAction('hero');
  return (
    <section className="hero chao--parede" data-enter aria-labelledby="hero-h" style={{ ['--h' as string]: 1, ['--hm' as string]: 1 }}>
      <div className="wrap">
        <div className="hero-text">
        <Folhinha
          className="hero__folhinha"
          head={
            <>
              <Logo width={150} className="hero__marca" />
              <h1 id="hero-h">Sua planta está sofrendo e você não sabe por quê?</h1>
              <p className="hero__lead">A Plantabem é um jardineiro de IA no WhatsApp. Mande a foto: toda semana chega o que fazer com cada planta, de acordo com a previsão do tempo da sua cidade.</p>
            </>
          }
          week={COSTELA_WEEKS[0]}
          plant="Costela"
          place="Sala, perto da janela · São Paulo"
          health="bem"
          today={0}
          pile={2}
          example
        />
        <aside className="destacavel" aria-label="Primeiro diagnóstico grátis">
          <p className="destacavel__titulo">Primeiro diagnóstico grátis</p>
          <p className="destacavel__texto">Mande uma foto da planta no WhatsApp: a IA diz o que ela tem e o que fazer.</p>
          <div className="btn-row">
            <ActionLink action={action} className="btn btn--primary" />
            <a className="btn btn--secondary" href="#planos">
              Ver os planos
            </a>
          </div>
          <p className="destacavel__preco">
            Sem cartão para o diagnóstico. Depois, a partir de <strong className="num">R$ 19,90</strong> por mês. Cancele quando quiser.
          </p>
          <ul className="tirinhas" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i}>
                <Symbol size={20} />
                <span>Diagnóstico grátis · plantabem.com.br</span>
              </li>
            ))}
          </ul>
        </aside>
        </div>
      </div>
    </section>
  );
}

/* ---------- 2. como funciona ---------- */
function ComoFunciona() {
  return (
    <section id="como-funciona" className="chao--papel passos" aria-labelledby="passos-h" style={{ ['--h' as string]: 1 }}>
      <div className="wrap">
        <div className="section-head">
          <h2 id="passos-h">Da primeira foto ao aviso da semana.</h2>
          <p className="lead">Nada para instalar. Tudo acontece no WhatsApp, e o painel abre no navegador do celular.</p>
        </div>
        <ol className="passos__lista">
          <Passo n={1} titulo="Mande a foto" texto="A IA identifica a planta e diz como ela está.">
            <div className="mini-chat">
              <img src="/fotos/photo-f145504411-500.jpg" alt="Folhas recortadas de uma costela-de-adão" width={500} height={667} loading="lazy" data-source="stand-in" data-subject="stand-in" />
              <p className="mini-chat__ia">Costela-de-adão. Folhas firmes e sem manchas: está bem. Só tire o pó com um pano úmido.</p>
            </div>
          </Passo>
          <Passo n={2} titulo="Cadastre a planta" texto="Cidade, luz, vaso, dentro ou fora de casa e se há pets.">
            <dl className="mini-ficha">
              <div><dt>Cidade</dt><dd>Recife</dd></div>
              <div><dt>Luz</dt><dd>Meia-sombra</dd></div>
              <div><dt>Vaso</dt><dd>Barro, 20 cm</dd></div>
              <div><dt>Pets</dt><dd>Um gato</dd></div>
            </dl>
          </Passo>
          <Passo n={3} titulo="Veja as plantas no painel" texto="Cada planta, como ela está e o próximo cuidado.">
            <ul className="mini-painel">
              <li><span>Costela</span><HealthBadge state="bem" /></li>
              <li><span>Jiboia</span><HealthBadge state="atencao" /></li>
              <li><span>Planta nova</span><HealthBadge state="analise" /></li>
            </ul>
          </Passo>
          <Passo n={4} titulo="Receba o aviso da semana" texto="Avisos no WhatsApp sempre que houver algo a fazer, com os próximos 7 dias.">
            <MiniSemana />
          </Passo>
        </ol>
      </div>
    </section>
  );
}

function Passo({ n, titulo, texto, children }: { n: number; titulo: string; texto: string; children: ReactNode }) {
  return (
    <li className="passo">
      <span className="passo__n num" aria-hidden="true">{n}</span>
      <h3 className="h3">{titulo}</h3>
      <p>{texto}</p>
      <div className="passo__visual" data-ui>{children}</div>
    </li>
  );
}

function MiniSemana() {
  const w = COSTELA_WEEKS[0];
  return (
    <ol className="mini-semana" aria-label="Semana de exemplo">
      {w.days.map((d, i) => (
        <li key={d.date} className={i === 0 ? 'is-hoje' : undefined}>
          <span className="num">{d.date}</span>
          {d.care ? <Icon name={d.care} size={16} label={CARE[d.care]} /> : <span className="mini-semana__traco" aria-label="Nada a fazer" />}
        </li>
      ))}
    </ol>
  );
}

/* ---------- 3. a semana: arrancar a folha ---------- */
function Semana() {
  const [w, setW] = useState(0);
  const [tearing, setTearing] = useState(false);
  const [torn, setTorn] = useState<number[]>([]);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const arrancar = () => {
    if (tearing) return;
    const next = (w + 1) % COSTELA_WEEKS.length;
    const go = () => {
      setTorn((t) => (next === 0 ? [] : [...t, w]));
      setW(next);
      setTearing(false);
    };
    if (reduced()) return go();
    setTearing(true);
    timer.current = window.setTimeout(go, 560);
  };

  const week = COSTELA_WEEKS[w];
  const label = w === 0 ? 'Arrancar a folha' : 'Voltar para esta semana';
  return (
    <section id="semana" className="chao--parede semana" aria-labelledby="semana-h" style={{ ['--h' as string]: 1 }}>
      <div className="wrap">
        <h2 id="semana-h" className="semana__titulo mo-lt__type" data-moment="liquid-type">
          A semana muda com o tempo.
        </h2>
        <div className="semana__linha">
          <p className="lead">O aviso chega no dia que você escolher, com todas as plantas juntas. Se a previsão mudar, a semana muda: a chuva adia a rega, o calor adianta.</p>
          <div className="semana__lado">
            <button type="button" className="btn btn--primary" onClick={arrancar} disabled={tearing}>
              {label}
            </button>
            <p className="semana__nota">
              {w === 0
                ? 'Veja a semana seguinte: com chuva na segunda e na terça, a rega da Costela passa para quinta.'
                : 'A folha arrancada vai para o histórico de cada planta, com o que foi feito.'}
            </p>
          </div>
        </div>
        <div className={`quadro${tearing ? ' is-tearing' : ''}`} aria-live="polite" data-ui>
          <div className="quadro__cab">
            <span className="quadro__furo quadro__furo--e" aria-hidden="true" />
            <span className="quadro__furo quadro__furo--d" aria-hidden="true" />
            <p>
              <span className="exemplo">Exemplo</span> <strong>A semana das suas plantas</strong> · <span className="nowrap">São Paulo</span>
            </p>
            <p className="num quadro__datas">{week.label}</p>
          </div>
          <div className="quadro__folha" key={w}>
            <table className="quadro__tabela">
              <caption className="sr-only">Cuidados de cada planta na semana de {week.label}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Planta</span>
                  </th>
                  {week.days.map((d, i) => (
                    <th scope="col" key={d.date} className={`tempo--${d.weather}${w === 0 && i === 0 ? ' is-hoje' : ''}`}>
                      <span className="quadro__dia">{w === 0 && i === 0 ? 'hoje' : d.weekday}</span>
                      <span className="quadro__num num">{d.date}</span>
                      <span className="quadro__tempo">
                        <Icon name={d.weather} size={18} label={WEATHER[d.weather]} />
                        <span className="num">{d.temp}°</span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {HOUSE.map((p) => (
                  <tr key={p.nickname}>
                    <th scope="row">
                      <strong>{p.nickname}</strong>
                      <span>{p.place}</span>
                    </th>
                    {p.tasks[w].map((c, i) => (
                      <td key={i} className={`tempo--${week.days[i].weather}`}>
                        {c ? <CareCell care={c} /> : <span className="quadro__nada" aria-label="Nada a fazer" />}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <ol className="quadro__lista">
              {week.days.map((d, i) => {
                const tarefas = HOUSE.flatMap((p) => (p.tasks[w][i] ? [`${p.nickname}: ${CARE[p.tasks[w][i]!].toLowerCase()}`] : []));
                return (
                  <li key={d.date} className={`tempo--${d.weather}${w === 0 && i === 0 ? ' is-hoje' : ''}`}>
                    <span className="quadro__num num">{d.date}</span>
                    <span className="quadro__dia">{w === 0 && i === 0 ? 'hoje' : d.weekday}</span>
                    <span className="quadro__tempo">
                      <Icon name={d.weather} size={18} label={WEATHER[d.weather]} />
                      <span className="num">{d.temp}°</span>
                    </span>
                    <span className={tarefas.length ? 'quadro__tarefas' : 'quadro__tarefas is-nada'}>{tarefas.length ? tarefas.join(' · ') : 'Nada a fazer'}</span>
                  </li>
                );
              })}
            </ol>
          </div>
          <ol className="quadro__pilha" aria-label="Folhas arrancadas, no histórico">
            {[...torn].reverse().map((t) => (
              <li key={t} className="is-nova">
                <span className="num">{COSTELA_WEEKS[t].label}</span>
                <span>3 plantas · arrancada hoje</span>
              </li>
            ))}
            <li>
              <span className="num">9 a 15 de novembro</span>
              <span>3 plantas · 6 cuidados feitos</span>
            </li>
            <li aria-hidden="true" className="is-fundo" />
          </ol>
        </div>
      </div>
    </section>
  );
}

function CareCell({ care }: { care: Care }) {
  return (
    <span className="quadro__cuidado">
      <Icon name={care as IconName} size={20} />
      <span>{CARE[care]}</span>
    </span>
  );
}

/* ---------- 4. a ficha ---------- */
function Ficha() {
  const r = COSTELA_RECORD;
  return (
    <section id="ficha" className="chao--papel2 ficha" aria-labelledby="ficha-h" style={{ ['--h' as string]: 1 }}>
      <div className="wrap">
        <div className="section-head">
          <h2 id="ficha-h">
            Cada planta tem uma ficha. <span className="muted">A IA lê a ficha antes de responder.</span>
          </h2>
        </div>
        <div className="ficha__grade">
          <ol className="linha-do-tempo" data-ui aria-label="Histórico da Costela, exemplo">
            {r.entries.map((e) => (
              <li key={e.date + e.title} className={`registro registro--${e.kind}${e.photo ? ' registro--foto' : ''}`}>
                <span className="registro__data num">
                  {e.date.split(' ')[0]}
                  <small>{e.date.split(' ')[1]}</small>
                </span>
                <div className="registro__corpo">
                  <p className="registro__titulo">
                    {e.kind === 'feito' && <Icon name="check" size={18} />}
                    {e.title}
                  </p>
                  {e.text && <p className="registro__texto">{e.text}</p>}
                  {e.health && <HealthBadge state={e.health} />}
                </div>
                {e.photo && (
                  <img className="registro__img" src={e.photo.src} srcSet={e.photo.srcSet} sizes="(max-width: 639px) 300px, 150px" alt={e.photo.alt} width={e.photo.w} height={e.photo.h} loading="lazy" data-source="stand-in" data-subject="stand-in" />
                )}
              </li>
            ))}
          </ol>
          <div className="ficha__cartao" data-ui>
            <div className="ficha__cabeca">
              <p className="ficha__nome">
                <span className="exemplo exemplo--claro">Exemplo</span> {r.nickname}
              </p>
              <p className="ficha__especie">{r.species}</p>
              <HealthBadge state={r.health} />
            </div>
            <dl className="ficha__fatos">
              {r.facts.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="ficha__lembra">A resposta de hoje leva em conta a foto do mês passado.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 5. quem responde ---------- */
const DIFERENCAS: { icon: IconName; dia: string; mes: string; titulo: string; texto: string }[] = [
  { icon: 'foto', dia: '5', mes: 'out', titulo: 'Lembra de cada planta', texto: 'Guardou a primeira foto da Costela e anotou luz, vaso e cidade na ficha.' },
  { icon: 'olhar', dia: '19', mes: 'out', titulo: 'Mostra tudo no painel', texto: 'Marcou a Costela como “precisa de atenção” até a folha nova abrir.' },
  { icon: 'sol', dia: '15', mes: 'nov', titulo: 'Avisa antes de você perguntar', texto: 'Mandou no domingo a semana de 16 a 22, com as três plantas juntas.' },
  { icon: 'chuva', dia: '16', mes: 'nov', titulo: 'Usa a previsão da sua cidade', texto: 'Viu chuva prevista para sexta em São Paulo e tirou a rega do dia.' },
];

function QuemResponde() {
  return (
    <section id="ia" className="chao--passado ia" aria-labelledby="ia-h" style={{ ['--h' as string]: 1 }}>
      <div className="wrap">
        <div className="section-head">
          <h2 id="ia-h">
            Quem responde é uma IA. <span className="muted">Uma IA que conhece as suas plantas.</span>
          </h2>
          <p className="lead">Qualquer IA grátis identifica uma planta pela foto. A Plantabem guarda a história de cada planta e avisa o que fazer antes de você perguntar.</p>
        </div>
        <div className="almanaque" data-ui>
          <div className="almanaque__cab">
            <span className="quadro__furo quadro__furo--e" aria-hidden="true" />
            <span className="quadro__furo quadro__furo--d" aria-hidden="true" />
            <p>
              <span className="exemplo">Exemplo</span> <strong>Almanaque da Costela</strong> · o que a IA fez e uma IA grátis não faz
            </p>
          </div>
          <ul className="almanaque__notas">
            {DIFERENCAS.map((d) => (
              <li key={d.titulo}>
                <p className="almanaque__n">
                  <span className="num">{d.dia}</span>
                  <small>{d.mes}</small>
                </p>
                <h3 className="h3">
                  <Icon name={d.icon} size={22} />
                  {d.titulo}
                </h3>
                <p>{d.texto}</p>
              </li>
            ))}
          </ul>
          <div className="almanaque__margem">
            <p>
              <Icon name="analise" size={22} /> Na dúvida, a IA diz “em análise” e passa a conversa para uma das sócias.
            </p>
            <p>
              <Icon name="check" size={22} /> Tem gato ou cachorro? O modo pet mostra em cada planta se ela é segura, tóxica ou ainda em análise.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 6. planos ---------- */
const RECURSOS = [
  'A semana das suas plantas, no dia que você escolher',
  'Painel com todas as plantas',
  'Ficha de cada planta, com histórico e fotos',
  'Diagnóstico por foto, na hora',
  'Passo a passo de replantio, poda, adubação e pragas',
  'Modo pet para quem tem gato ou cachorro',
];

function Planos() {
  const [cycle, setCycle] = useState<Cycle>('mensal');
  return (
    <section id="planos" className="chao--parede planos" aria-labelledby="planos-h" style={{ ['--h' as string]: 1 }}>
      <div className="wrap">
        <div className="section-head planos__head">
          <h2 id="planos-h">Planos pelo número de plantas.</h2>
          <div className="ciclo" role="radiogroup" aria-label="Forma de pagamento">
            {(['mensal', 'anual'] as Cycle[]).map((c) => (
              <button key={c} type="button" role="radio" aria-checked={cycle === c} className="ciclo__opcao" onClick={() => setCycle(c)}>
                {c === 'mensal' ? 'Mensal' : 'Anual, 2 meses grátis'}
              </button>
            ))}
          </div>
        </div>
        <ul className="planos__lista" data-ui>
          {PLANS.map((p) => (
            <li key={p.id} className="plano">
              <p className="plano__nome">{p.name}</p>
              <p className="plano__limite">até {p.maxPlants} plantas</p>
              {cycle === 'mensal' ? (
                <p className="plano__preco">
                  <span className="plano__rs">R$</span>
                  <span className="num">{reais(p.monthly)}</span>
                  <span className="plano__por">por mês</span>
                </p>
              ) : (
                <p className="plano__preco">
                  <span className="plano__rs">R$</span>
                  <span className="num">{perMonth(p.annual)}</span>
                  <span className="plano__por">por mês</span>
                </p>
              )}
              <p className="plano__detalhe">
                {cycle === 'mensal' ? 'Cartão recorrente ou Pix Automático. Sem fidelidade.' : <>R$ {reais(p.annual)} por ano, em até 12x no cartão ou à vista no Pix.</>}
              </p>
              <Link className="btn btn--secondary" to={`/cadastro?plano=${p.id}&ciclo=${cycle}`}>
                Assinar o {p.name}
              </Link>
            </li>
          ))}
        </ul>
        <ul className="planos__recursos" aria-label="Incluído em todos os planos">
          {RECURSOS.map((r) => (
            <li key={r}>
              <Icon name="check" size={20} />
              {r}
            </li>
          ))}
        </ul>
        <p className="planos__regras">O primeiro diagnóstico é grátis e não pede cartão. Mais de 40 plantas, como em escritórios: sob consulta, depois do período de teste.</p>
      </div>
    </section>
  );
}

/* ---------- 7. perguntas ---------- */
const FAQ: { q: string; a: ReactNode }[] = [
  { q: 'Quem responde é uma pessoa?', a: 'Não. Quem responde é uma IA, que lê a ficha e o histórico da planta. Na dúvida, ela diz “em análise” e uma das sócias assume.' },
  { q: 'Como eu cancelo?', a: 'Com uma mensagem no WhatsApp. O mensal não tem fidelidade, e há 7 dias para desistir de qualquer plano com o dinheiro de volta.' },
  { q: 'Tenho mais plantas que o meu plano cobre.', a: 'Não há plano ilimitado: você passa para a faixa seguinte pelo WhatsApp, e o valor muda na cobrança seguinte.' },
  {
    q: 'O que vocês fazem com as fotos?',
    a: (
      <>
        Usamos só para identificar a planta e montar o histórico dela, e apagamos tudo quando você pedir. Detalhes em <Link className="link" to="/privacidade">Privacidade e fotos</Link>.
      </>
    ),
  },
  { q: 'Meu pet ou meu filho comeu uma planta. E agora?', a: 'Não espere a resposta da IA: procure agora um veterinário, um médico ou o centro de informação toxicológica da sua cidade.' },
];

function Perguntas() {
  return (
    <section id="perguntas" className="chao--papel perguntas" aria-labelledby="perguntas-h" style={{ ['--h' as string]: 1 }}>
      <div className="wrap">
        <h2 id="perguntas-h">Perguntas sobre a assinatura</h2>
        <div className="perguntas__grade">
        <div className="perguntas__lista">
          {FAQ.map((f) => (
            <details key={f.q} className="pergunta" open>
              <summary>
                <h3>{f.q}</h3>
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
        <img className="perguntas__foto" src="/fotos/photo-f61823176-500.jpg" alt="Cactos e suculentas em vasos diante de uma janela clara" width={500} height={769} loading="lazy" data-source="stand-in" data-subject="stand-in" />
        </div>
      </div>
    </section>
  );
}
