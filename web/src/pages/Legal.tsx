import { Link } from 'react-router-dom';
import './pages.css';

// Texto-base para o teste de validação. Revisar com um profissional antes
// de escala maior (CDC e LGPD).

export function Terms() {
  return (
    <article className="pagina">
      <div className="wrap pagina-in texto-legal">
        <h1 className="t1">Termos de uso</h1>
        <p className="apoio">Versão de 16 de novembro de 2026.</p>

        <h2 className="t3">O serviço</h2>
        <p>
          A Plantabem é uma assinatura de acompanhamento de plantas pelo WhatsApp. Quem responde é uma inteligência artificial (IA) própria, que usa a ficha e o histórico de cada planta. Você manda fotos das plantas cadastradas e recebe o diagnóstico, um aviso por semana com os cuidados dos próximos 7 dias, ajustado à previsão do tempo da sua cidade, e um painel com todas as plantas. O número de plantas depende do plano: Vaso (até 5), Varanda (até 15) ou Jardim (até 40).
        </p>

        <h2 className="t3">O que o serviço não é</h2>
        <p>
          Não somos veterinárias nem agrônomas, e a IA pode errar, sobretudo quando a foto não mostra a planta com clareza. Quando a identificação for incerta, a planta fica “em análise” e a conversa passa para uma das sócias. A IA nunca afirma que uma planta não é tóxica sem certeza. Em caso de ingestão de qualquer planta por um pet ou por uma criança, procure um veterinário, um médico ou um centro de informação toxicológica imediatamente.
        </p>

        <h2 className="t3">Preço e pagamento</h2>
        <p>
          O primeiro diagnóstico por foto é grátis e não pede cartão. Planos mensais: Vaso R$ 19,90, Varanda R$ 34,90 e Jardim R$ 59,90, por cartão recorrente ou Pix Automático. Planos anuais: Vaso R$ 179,10, Varanda R$ 314,10 e Jardim R$ 539,10, em até 12x no cartão ou à vista no Pix. A semana das plantas começa quando o primeiro pagamento for confirmado. Quem passa do limite de plantas sobe de faixa; não há plano ilimitado.
        </p>

        <h2 className="t3">Cancelamento e desistência</h2>
        <p>
          Você pode cancelar a qualquer momento mandando uma mensagem no WhatsApp. O mensal não tem multa nem fidelidade: a cobrança seguinte não acontece. O aviso semanal pode ser pausado com uma mensagem. Nos primeiros 7 dias depois da contratação, você pode desistir e receber de volta o valor pago, como prevê o Código de Defesa do Consumidor.
        </p>

        <h2 className="t3">Uso das fotos e dos dados</h2>
        <p>
          Veja <Link className="link" to="/privacidade">Privacidade e fotos</Link>.
        </p>

        <h2 className="t3">Contato</h2>
        <p>Pelo WhatsApp da Plantabem, informado depois do cadastro.</p>
      </div>
    </article>
  );
}

export function Privacy() {
  return (
    <article className="pagina">
      <div className="wrap pagina-in texto-legal">
        <h1 className="t1">Privacidade e fotos</h1>
        <p className="apoio">Versão de 16 de novembro de 2026.</p>

        <h2 className="t3">O que guardamos</h2>
        <p>
          Nome, WhatsApp, cidade e, se você informar, e-mail. Se você usar “Continuar com o Google”, recebemos do Google só o seu nome, o e-mail confirmado e um identificador da conta, nada mais (nem senha, nem contatos). O plano e o dia do aviso. Os dados das plantas: apelido, luz, tipo de vaso, se ficam dentro ou fora de casa e suas observações. Se você cadastrar, os nomes e as espécies dos seus pets. As fotos que você manda, as conversas com a IA e o histórico de cada planta (o que foi orientado e o que foi feito).
        </p>

        <h2 className="t3">Para que usamos</h2>
        <p>
          Só para identificar suas plantas, orientar o cuidado, montar a semana de cada uma, mostrar o painel e cobrar a assinatura. A IA usa o histórico para que a resposta de hoje leve em conta as fotos anteriores. Não vendemos nem emprestamos seus dados. Não usamos suas fotos em propaganda sem pedir antes, por escrito.
        </p>

        <h2 className="t3">As fotos mostram a sua casa</h2>
        <p>
          Por isso, a IA e a equipe olham só a planta. Se aparecer algo pessoal, pode pedir para apagarmos a foto na hora. Prefira enquadrar a planta de perto quando houver pessoas ou documentos por perto.
        </p>

        <h2 className="t3">Seus direitos (LGPD)</h2>
        <p>
          Você pode pedir a qualquer momento uma cópia dos seus dados, a correção ou a exclusão de tudo, pelo WhatsApp. Ao cancelar, apagamos seus dados e fotos em até 30 dias, guardando só o que a lei exige para fins fiscais.
        </p>

        <h2 className="t3">Onde ficam</h2>
        <p>Em servidores contratados pela Plantabem, no serviço de IA usado para analisar as fotos e no WhatsApp Business oficial da Plantabem. Na equipe, só as duas sócias têm acesso, e só leem conversas para conferir respostas e atender os casos encaminhados.</p>
      </div>
    </article>
  );
}

const CREDITOS = [
  { arquivo: 'Monstera deliciosa DSC02605', autor: 'Smatu', licenca: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Monstera_deliciosa_DSC02605.jpg' },
  { arquivo: 'Monstera deliciosa Monstera dziurawa 2023-10-31 02', autor: 'Agnieszka Kwiecień, Nova', licenca: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Monstera_deliciosa_Monstera_dziurawa_2023-10-31_02.jpg' },
  { arquivo: 'Potted succulents in window', autor: 'Milada Vigerova', licenca: 'CC0', url: 'https://commons.wikimedia.org/wiki/File:Potted_succulents_in_window_(Unsplash).jpg' },
];

export function Credits() {
  return (
    <article className="pagina">
      <div className="wrap pagina-in texto-legal">
        <h1 className="t1">Créditos das fotografias</h1>
        <p>Fotografias provisórias, via Wikimedia Commons, até termos fotos próprias.</p>
        <ul className="creditos">
          {CREDITOS.map((c) => (
            <li key={c.url}>
              <a className="link" href={c.url} target="_blank" rel="noopener">
                {c.arquivo}
              </a>{' '}
              · {c.autor} · {c.licenca}
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}
