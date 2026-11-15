import { CameraScanIcon, DropletIcon, BellCheckIcon, PawShieldIcon } from './Icons.jsx'

const features = [
  {
    icon: CameraScanIcon,
    title: 'Identificação de espécie',
    description:
      'Não sabe o nome da sua planta? Sem problema. Identificamos a espécie automaticamente para dar o cuidado certo desde o início.',
  },
  {
    icon: DropletIcon,
    title: 'Rega na medida certa',
    description:
      'Enviamos pelo WhatsApp a orientação de rega e a quantidade recomendada de água para cada espécie cadastrada.',
  },
  {
    icon: BellCheckIcon,
    title: 'Confirmação e lembretes',
    description:
      'Depois de regar, é só confirmar por lá. Se esquecer, reforçamos o lembrete ao longo do dia até você confirmar.',
  },
  {
    icon: PawShieldIcon,
    title: 'Segurança para pets',
    description:
      'Identificamos plantas tóxicas e recomendamos mantê-las longe de animais e pets, protegendo toda a família.',
  },
]

export default function Features() {
  return (
    <section id="funcionalidades" className="section section--alt">
      <div className="container">
        <h2 className="section__title">Funcionalidades</h2>
        <p className="section__subtitle">
          Tudo que você precisa para manter o jardim (e os pets) saudáveis.
        </p>

        <div className="features">
          {features.map(({ icon: Icon, title, description }) => (
            <article key={title} className="feature-card">
              <div className="feature-card__icon">
                <Icon />
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
