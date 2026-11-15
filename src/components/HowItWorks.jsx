const steps = [
  {
    number: '01',
    title: 'Contrate o serviço',
    description: 'Escolha o plano ideal para a quantidade de plantas que você tem em casa.',
  },
  {
    number: '02',
    title: 'Cadastre suas plantas',
    description:
      'Dê um nome para cada planta. Se não souber a espécie, tudo bem: nós identificamos por você.',
  },
  {
    number: '03',
    title: 'Identificamos a espécie',
    description:
      'A partir de uma foto, reconhecemos a espécie e já avaliamos se ela é tóxica para pets.',
  },
  {
    number: '04',
    title: 'Você recebe lembretes no WhatsApp',
    description:
      'Avisamos quando regar e a quantidade de água recomendada para cada planta.',
  },
  {
    number: '05',
    title: 'Confirme a rega',
    description:
      'Responda que já regou. Se não confirmar, enviamos novos lembretes ao longo do dia.',
  },
]

export default function HowItWorks() {
  return (
    <section id="como-funciona" className="section">
      <div className="container">
        <h2 className="section__title">Como funciona</h2>
        <p className="section__subtitle">
          Simples assim: você cadastra, a gente cuida de lembrar.
        </p>

        <ol className="steps">
          {steps.map((step) => (
            <li key={step.number} className="steps__item">
              <span className="steps__number">{step.number}</span>
              <h3>{step.title}</h3>
              <p>{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
