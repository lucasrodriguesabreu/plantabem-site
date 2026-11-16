// Semanas e ficha de demonstração usadas na página de venda: mostram o que o
// assinante recebe. Datas reais do calendário de novembro de 2026.
import type { Care, Health, Weather } from '../brand/marca';

export interface Day {
  weekday: string; // seg, ter...
  date: number;
  weather: Weather;
  temp: number;
  care?: Care;
  note?: string; // detalhe curto da tarefa
}

export interface Week {
  label: string; // "16 a 22 de novembro"
  month: string;
  days: Day[];
}

const WD = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const week = (start: number, label: string, rows: [Weather, number, Care?, string?][]): Week => ({
  label,
  month: 'novembro',
  days: rows.map(([weather, temp, care, note], i) => ({ weekday: WD[i], date: start + i, weather, temp, care, note })),
});

/** A semana da costela-de-adão do exemplo, em São Paulo. A segunda muda com a chuva. */
export const COSTELA_WEEKS: Week[] = [
  week(16, '16 a 22 de novembro', [
    ['sol', 29, 'rega', 'Até a água sair pelo furo do vaso'],
    ['sol', 31],
    ['calor', 33, 'mudar', 'Afastar do vidro depois das 14 h'],
    ['nublado', 27],
    ['chuva', 22],
    ['nublado', 24, 'adubacao', 'Meia colher de adubo, terra úmida'],
    ['sol', 28],
  ]),
  week(23, '23 a 29 de novembro', [
    ['chuva', 21],
    ['chuva', 20],
    ['nublado', 23, 'foto', 'Foto da folha nova, de perto'],
    ['sol', 27, 'rega', 'Rega de segunda, adiada pela chuva'],
    ['sol', 29],
    ['calor', 32, 'olhar', 'Ver se as pontas secaram'],
    ['sol', 30],
  ]),
];

/** Três plantas de um apartamento: a semana com todas juntas, como chega no WhatsApp. */
export interface PlantWeek {
  nickname: string;
  place: string;
  tasks: (Care | null)[][]; // por semana, por dia
}
export const HOUSE: PlantWeek[] = [
  {
    nickname: 'Costela',
    place: 'Sala, perto da janela',
    tasks: [
      ['rega', null, 'mudar', null, null, 'adubacao', null],
      [null, null, 'foto', 'rega', null, 'olhar', null],
    ],
  },
  {
    nickname: 'Jiboia',
    place: 'Estante do quarto',
    tasks: [
      [null, null, 'rega', null, null, null, null],
      [null, null, null, null, 'rega', null, null],
    ],
  },
  {
    nickname: 'Manjericão',
    place: 'Janela da cozinha',
    tasks: [
      ['rega', null, 'rega', null, null, 'poda', 'rega'],
      [null, null, 'rega', null, 'rega', null, 'rega'],
    ],
  },
];

export interface RecordEntry {
  date: string; // "16 nov"
  kind: 'foto' | 'feito' | 'orientacao' | 'cadastro';
  title: string;
  text?: string;
  health?: Health;
  photo?: { src: string; srcSet: string; alt: string; w: number; h: number };
}

export const COSTELA_RECORD = {
  nickname: 'Costela',
  species: 'Costela-de-adão (Monstera deliciosa)',
  facts: [
    ['Lugar', 'Sala, perto da janela'],
    ['Luz', 'Meia-sombra, sol só de manhã'],
    ['Vaso', 'Plástico, 25 cm, com furo'],
    ['Cidade', 'São Paulo'],
  ] as [string, string][],
  health: 'bem' as Health,
  entries: [
    {
      date: '16 nov',
      kind: 'foto',
      title: 'A folha nova abriu sem manchas',
      text: 'Comparando com a foto de 19 de outubro, as folhas de baixo pararam de amarelar. Com o calor da semana, regar uma vez por semana.',
      health: 'bem',
      photo: { src: '/fotos/photo-f112213721-960.jpg', srcSet: '/fotos/photo-f112213721-500.jpg 500w, /fotos/photo-f112213721-960.jpg 960w', alt: 'Folha grande e recortada da costela-de-adão diante de uma parede azul', w: 960, h: 722 },
    },
    { date: '2 nov', kind: 'feito', title: 'Adubação feita', text: 'Você marcou como feito no WhatsApp.' },
    { date: '20 out', kind: 'feito', title: 'Troca para um vaso com furo', text: 'Passo a passo do replantio enviado no dia 19.' },
    {
      date: '19 out',
      kind: 'foto',
      title: 'Folhas amarelas na base',
      text: 'Excesso de água: o vaso não tinha furo. Trocar de vaso e esperar a terra secar 3 cm antes de regar de novo.',
      health: 'atencao',
    },
    { date: '5 out', kind: 'cadastro', title: 'Primeira foto e cadastro', text: 'Identificada como costela-de-adão. Cidade, luz e vaso anotados na ficha.' },
  ] as RecordEntry[],
};
