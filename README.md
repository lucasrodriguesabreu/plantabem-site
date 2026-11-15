# PlantaBem — Site

Site institucional em React (Vite) para a PlantaBem, seu jardineiro de bolso.

## Como rodar

Pré-requisito: [Node.js](https://nodejs.org/) instalado (não foi detectado nesta máquina).

```bash
npm install
npm run dev
```

Acesse o endereço mostrado no terminal (normalmente `http://localhost:5173`).

Para gerar a versão de produção:

```bash
npm run build
npm run preview
```

## Antes de publicar, ajuste:

- [src/data/plans.js](src/data/plans.js) — **os planos e valores são placeholders**. Não foi possível ler o
  texto do `plantabem.pdf` automaticamente (só o cabeçalho binário do arquivo chegou até a IA).
  Substitua pelos dados reais.
- [src/data/contact.js](src/data/contact.js) — troque `WHATSAPP_NUMBER` pelo número oficial da empresa.
- [src/components/Logo.jsx](src/components/Logo.jsx) — logo recriada em SVG com base na imagem enviada
  (fundo creme, vaso verde-escuro, texto "Planta" + "bem", broto com destaque). Se preferir usar o
  arquivo `logo.png` original, coloque-o em `public/logo.png` e troque o `<svg>` do componente por
  `<img src="/logo.png" alt="PlantaBem" />`.

## Estrutura

- `src/components/` — Navbar, Hero, Como Funciona, Funcionalidades, Planos, Contato, Footer, botão
  flutuante do WhatsApp.
- `src/data/` — dados editáveis (planos e contato).
