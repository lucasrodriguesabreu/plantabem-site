---
name: Plantabem
description: O jardineiro de bolso. A folhinha de parede das suas plantas, impressa em tintas de gráfica.
colors:
  parede: "#1A5F3E"
  parede-escura: "#134A30"
  domingo: "#D3261D"
  chuva: "#2C64B0"
  chuva-dia: "#EAF0F8"
  papel: "#FFFFFF"
  papel-2: "#F4F3EF"
  passado: "#E7E5DF"
  passado-fundo: "#D9D6CE"
  tinta: "#151515"
  passado-tinta: "#4B4A45"
  sobre-parede-2: "#E3EFE8"
  linha: "rgba(21, 21, 21, 0.14)"
  linha-forte: "rgba(21, 21, 21, 0.32)"
typography:
  numeral:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "clamp(44px, 4.4vw + 20px, 96px)"
    fontWeight: 900
    lineHeight: 0.8
    letterSpacing: "-0.03em"
    fontVariation: "'wdth' 62"
  numeral-sm:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 900
    lineHeight: 0.9
    letterSpacing: "-0.03em"
    fontVariation: "'wdth' 62"
  display:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "clamp(40px, 4.6vw + 6px, 84px)"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "clamp(34px, 2.2vw + 18px, 54px)"
    fontWeight: 800
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  headline-2:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "clamp(30px, 1.6vw + 20px, 48px)"
    fontWeight: 800
    lineHeight: 1.06
    letterSpacing: "-0.028em"
  title:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "clamp(20px, 0.6vw + 16px, 26px)"
    fontWeight: 750
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  lead:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "clamp(18px, 0.3vw + 16px, 20px)"
    fontWeight: 400
    lineHeight: 1.55
  body:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "'Archivo Variable', 'Archivo', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.02em"
rounded:
  none: "0px"
spacing:
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
  s-8: "64px"
  coluna: "24px"
components:
  button-primary:
    backgroundColor: "{colors.parede}"
    textColor: "{colors.papel}"
    rounded: "{rounded.none}"
    padding: "0 24px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.parede-escura}"
  button-sobre-parede:
    backgroundColor: "{colors.papel}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.none}"
    padding: "0 24px"
    height: "48px"
  button-sobre-parede-hover:
    backgroundColor: "{colors.papel-2}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.tinta}"
    rounded: "{rounded.none}"
    padding: "0 24px"
    height: "48px"
  button-xl:
    padding: "0 32px"
    height: "60px"
  folha:
    backgroundColor: "{colors.papel}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.none}"
    padding: "22px 28px 18px"
  folha-passada:
    backgroundColor: "{colors.passado}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.none}"
    padding: "9px 16px 8px"
  dia-hoje:
    textColor: "{colors.domingo}"
    typography: "{typography.numeral}"
  dia-chuva:
    backgroundColor: "{colors.chuva-dia}"
  input:
    backgroundColor: "{colors.papel}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.none}"
    padding: "12px 14px"
    height: "52px"
  plano:
    backgroundColor: "{colors.papel}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.none}"
    padding: "24px 28px"
---

# Design System: Plantabem

## Overview

**Creative North Star: "A Folhinha de Parede"**

A Plantabem é o calendário de farmácia e padaria pendurado na cozinha, refeito para as plantas de cada cliente. Uma parede verde de gráfica é o chão; sobre ela pendem folhas de papel branco com tinta preta, cada uma uma semana, com numerais enormes de dia, o tempo da cidade e a tarefa de cada planta. A folha usada é arrancada pela serrilha e vira histórico em cinza-papel. "Folhinha" é calendário e é folha pequena: o símbolo da marca é exatamente isso, um cabeçalho com dois furos, uma serrilha, e no lugar do número do dia uma folha vazada.

O sistema é impresso, não digital: duas ou três tintas chapadas por superfície, cantos retos, fronteiras feitas de serrilha tracejada e furos de pendurar em vez de bordas e cartões. A densidade é de folhinha: informação tabular em sete colunas de dia, divisórias de fio fino, rótulos curtos. O tom é de casa, caloroso e prático, sem ar de aplicativo.

O movimento conta a mesma história. O gesto da marca é arrancar a folha da semana: ela se solta pela serrilha, cai, e a pilha de folhas passadas cresce. Com `prefers-reduced-motion` a troca é direta.

**Key Characteristics:**
- Parede verde como chão dominante (30 a 60% da tela), alternando com seções de papel e de cinza-papel.
- Folhas de papel branco "penduradas": furos de pendurar, serrilha tracejada, sombra de parede.
- Numerais de dia em Archivo condensado (largura 62%, peso 900), texto em Archivo normal.
- Vermelho de domingo como único acento ativo: o hoje e o que precisa de atenção.
- Azul de previsão só para chuva e frio; o dia chuvoso ganha uma tinta azul clara.
- Cantos retos em tudo; o único círculo do sistema é o furo.

## Colors

Tintas de gráfica de folhinha: um verde de parede, um papel, uma tinta preta, e dois acentos com função fixa. A fonte única é `brand/scripts/marca.mjs`, gerada para `web/src/brand/marca.ts`.

### Primary
- **Verde Parede** (parede): o chão das seções de abertura, da semana, dos planos e do fechamento; o botão principal sobre papel; os furos de pendurar (a parede aparece através do papel); os ícones de cuidado; os numerais dos passos. Escurecido para levar texto branco a 7:1.
- **Verde Parede Fundo** (parede-escura): só o hover do botão principal e o tom sobre tom.

### Secondary
- **Vermelho de Domingo** (domingo): só o dia de hoje (numeral, dia da semana, fio de 3px no topo da coluna e ícone da tarefa) e o estado "Precisa de atenção". Nunca decoração, nunca erro de formulário, nunca toxicidade.

### Tertiary
- **Azul de Previsão** (chuva): só ícones de chuva e frio na previsão, e o anel de foco (`:focus-visible`) sobre papel.
- **Dia de Chuva** (chuva-dia): fundo da coluna ou linha de um dia com chuva ou frio. O clima tinge o dia.

### Neutral
- **Papel** (papel): a folha, os planos, o cabeçalho fixo, o fundo da página.
- **Papel Dois** (papel-2): seção alternativa e fundo das miniaturas dentro dos passos; hover do botão claro sobre a parede.
- **Cinza-Papel** (passado): folhas arrancadas, histórico da ficha, a seção "quem responde".
- **Fundo da Pilha** (passado-fundo): a última folha, mais escura, na base da pilha de folhas arrancadas.
- **Tinta** (tinta): texto, numerais, botão secundário. Também o ícone de calor.
- **Tinta Passada** (passado-tinta): texto de apoio, dia da semana, datas, notas.
- **Verde Claro sobre Parede** (sobre-parede-2): texto de apoio sobre a parede verde.
- **Fio** (linha) e **Fio Forte** (linha-forte): divisórias entre dias e linhas; fio forte para serrilha tracejada, contorno de campo e selos.

### Named Rules
**A Regra do Único Hoje.** O vermelho de domingo marca só o hoje e o "precisa de atenção". Se há vermelho em mais de um lugar de uma folha sem ser um desses dois, está errado.

**A Regra da Previsão.** O azul só aparece onde há chuva ou frio (ícone e tinta do dia). Calor é desenhado em tinta, sol e nublado em tinta passada.

**A Regra das Tintas Chapadas.** Cada superfície usa duas ou três tintas planas. Sem degradê de cor; gradientes CSS só como ferramenta de desenho (furos, serrilha, traço de dia sem tarefa).

**A Regra do Pet em Texto.** Toxicidade para pets é dita em texto num selo de fio, sem cor própria. "Em análise" leva fio tracejado.

## Typography

**Display Font:** Archivo Variable, eixo de largura (com Archivo, system-ui)
**Body Font:** Archivo Variable (com Archivo, system-ui)

**Character:** Uma só família, como uma gráfica com um tipo só. A largura condensada a 62% com peso 900 faz os numerais de calendário; a largura normal com peso 800 e tracking negativo faz os títulos; o texto corre em 400 a 16px.

### Hierarchy
- **Numeral** (900, largura 62%, até 96px, entrelinha 0,8): número do dia na folhinha principal, preço dos planos, numeral do passo (88px). Sempre tabular.
- **Numeral Pequeno** (900, largura 62%, 26 a 44px): dia na folha da semana e no histórico, contadores do almanaque.
- **Display** (800, até 84px, entrelinha 1): o título do fechamento.
- **Headline** (800, até 54px, 1,04): o h1 da abertura, no cabeçalho da folhinha; balanceado.
- **Headline 2** (800, até 48px, 1,06): títulos de seção; a semana chega a 68px com tracking -0,04em.
- **Title** (750, até 26px, 1,2): títulos de plano, de nota e de pergunta.
- **Lead** (400, 18 a 20px, 1,55): o parágrafo de abertura de seção, até 60ch.
- **Body** (400, 16px, 1,6): texto corrido, até 62ch.
- **Label** (600, 13px, +0,02em): dia da semana, datas, notas de dia.

### Named Rules
**A Regra do Numeral Condensado.** Todo número que é dia, data, passo ou preço é Archivo condensado a 62%, peso 900. Texto nunca é condensado.

## Layout

Uma seção por tela: cada seção ocupa a altura da janela (mínimo 640px) com respiro de 120px no topo e 72px na base, numa grade de 12 colunas com 24px entre colunas (12px no celular), largura máxima de 1280px e margem lateral de 80px (48px no tablet, 24px no celular). O conteúdo principal ocupa 7 colunas e o lado 5. Abaixo de 1024px tudo empilha; abaixo de 640px a folha de sete colunas vira sete linhas de dia (numeral, dia, tempo, tarefa).

Os chãos alternam por seção: parede, papel, parede, papel-dois, cinza-papel, parede, papel, e o fechamento em parede. Espaçamento interno em passos de 16, 24, 32, 48 e 64px.

## Elevation & Depth

Plano por padrão, com uma única metáfora de profundidade: papel pendurado na parede. A folha pendurada leva uma sombra longa e macia que a descola da parede; a pilha de folhas arrancadas leva uma sombra curta por folha; os furos levam uma sombra interna, como buracos de verdade. Nenhum outro elemento ganha sombra. Planos e cartões sobre papel são planos, separados por fio.

### Shadow Vocabulary
- **Folha na parede** (`box-shadow: 0 22px 40px -18px rgba(5, 30, 18, 0.55)`): folhinha da abertura, destacável, folha da semana.
- **Borda de papel** (`box-shadow: 0 2px 0 rgba(0, 0, 0, 0.08)`): somada à sombra da folhinha principal e ao almanaque, como a espessura do bloco.
- **Folha da pilha** (`box-shadow: 0 6px 10px -8px rgba(0, 0, 0, 0.5)`): cada folha arrancada empilhada.
- **Furo** (`box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.35)`): furos de pendurar.

### Named Rules
**A Regra do Papel Pendurado.** Sombra só existe para papel sobre parede. Se o elemento não é uma folha, não tem sombra.

## Shapes

Cantos retos em tudo (0px): botões, campos, folhas, planos, selos. O único círculo é o furo de pendurar. As fronteiras são de impressão: serrilha tracejada de 2px entre cabeçalho e folha, dentes de destacar recortados por máscara no topo da folha da semana, fileira vertical de furos à esquerda do destacável, fio pontilhado separando tarefa de dia. Folhas arrancadas pousam levemente tortas (−0,4 a −1,2 grau). Contornos são feitos com `inset box-shadow`, nunca com borda arredondada.

## Components

### Buttons
Impressos e diretos: um par só.
- **Shape:** retos (0px), altura 48px (60px no tamanho grande, 44px no cabeçalho), 16px peso 700.
- **Primary:** parede com texto papel sobre fundo claro; papel com texto tinta sobre a parede.
- **Hover / Focus:** escurece para parede-escura (ou papel-2 sobre a parede) em 160ms; pressão desce 1px. Foco: anel de 3px azul de previsão sobre papel, anel papel sobre a parede.
- **Secondary:** transparente com fio interno de 1,5px em tinta (papel sobre a parede); hover com 6% de tinta.

### Chips (selos)
- **Estado da planta:** selo reto com fio de 1px, ícone e texto em tinta, 14px peso 700. "Precisa de atenção" troca o fio por 1,5px vermelho de domingo; "Em análise" usa o ícone de anel tracejado.
- **Exemplo:** selo de 11px peso 800 que marca dados de exemplo na vitrine; em fio branco sobre a parede.

### Cards / Containers
- **Corner Style:** retos (0px).
- **Background:** papel sobre a parede; papel-2 para miniaturas dentro de seção de papel.
- **Shadow Strategy:** só a sombra de folha na parede (ver Elevation & Depth); planos sobre parede são planos.
- **Border:** nenhuma; fio interno quando a folha está sobre papel.
- **Internal Padding:** 22 a 40px na folha, 24 a 28px nos planos.

### Inputs / Fields
- **Style:** campo reto, papel, fio de 2px em fio-forte, 17px, altura mínima 52px; rótulo em 16px peso 700 acima.
- **Focus:** fio vira tinta e ganha anel azul de previsão de 3px.
- **Opções em bloco:** blocos retos com fio interno; selecionado vira tinta com texto papel.

### Navigation
Cabeçalho fixo de papel com 72px (56px no celular) e fio na base. Logo à esquerda, links de 15px peso 600 à direita, botão principal de 44px. Abaixo de 900px os links abrem numa folha de papel de tela cheia com itens de 28px peso 800 separados por fio.

### A Folhinha (componente assinatura)
Papel branco pendurado: cabeçalho com dois furos verdes a 28% e 72% da largura (a mesma geometria do símbolo), serrilha tracejada, e a semana em sete colunas separadas por fio. Cada coluna: dia da semana em label, numeral condensado, tempo (ícone e temperatura), fio pontilhado, tarefa com ícone verde. O dia sem tarefa é sempre desenhado, com um traço. Hoje fica em vermelho de domingo com fio de 3px no topo da coluna; dia de chuva ou frio ganha a tinta azul clara.

### A Pilha (folhas arrancadas)
O histórico são folhas de cinza-papel com serrilha tracejada no topo, levemente tortas, empilhadas sob a folha da semana; a última, mais escura, é o fundo do bloco. Ao arrancar (620ms, `cubic-bezier(0.55, 0, 0.75, 0.3)`) a folha gira, cai e se achata; a nova folha cai na pilha (520ms) e a semana seguinte assenta (380ms).

### O Destacável
Folha de papel com uma fileira vertical de furos à esquerda, onde a parede aparece. Leva o título curto em largura 80%, a ação principal e a secundária em coluna, os passos com numerais verdes e o preço na base.

## Do's and Don'ts

### Do:
- **Do** usar a parede verde como chão dominante, em cerca de metade das seções (abertura e fechamento incluídos), com texto papel.
- **Do** escrever todo dia, data, passo e preço em Archivo condensado (largura 62%, peso 900), tabular.
- **Do** reservar o vermelho de domingo para o hoje e o "precisa de atenção", e nada mais.
- **Do** usar o azul de previsão só em ícones de chuva e frio e na tinta clara do dia chuvoso; o calor fica em tinta.
- **Do** separar conteúdo com serrilha tracejada, furos e fios finos, em cantos retos.
- **Do** desenhar o dia sem tarefa com um traço, para a semana ter sempre sete dias.
- **Do** dizer a toxicidade para pets em texto, num selo de fio, sem cor.
- **Do** desligar o arrancar e a queda com `prefers-reduced-motion` e trocar a folha diretamente.

### Don't:
- **Don't** arredondar cantos; o único círculo é o furo.
- **Don't** usar degradê de cor ou mais de três tintas numa superfície.
- **Don't** dar sombra a algo que não seja papel sobre a parede.
- **Don't** usar o vermelho para erro de formulário, decoração ou toxicidade.
- **Don't** usar o azul para links, estados ou erros; além da previsão, ele só faz o anel de foco.
- **Don't** condensar texto corrido ou títulos; a largura 62% é dos numerais.

## Teste grátis pelo WhatsApp

A ação principal do site é o teste grátis pelo WhatsApp: botão "Teste grátis" no topo (também no celular, ao lado do menu), no destacável do hero e no cupom do fechamento, com a mesma redação nos três. O botão usa o padrão de `.btn--primary` (parede verde, texto branco, cantos retos) com o glifo oficial do WhatsApp em `web/src/brand/WhatsAppGlyph.tsx`. O glifo é marca da Meta: fica fora do conjunto de ícones da Plantabem, sempre em uma cor (a do texto) e sem redesenho. No computador, o clique abre um destacável com QR code para continuar no celular; no celular, abre a conversa com a mensagem pronta. Sem `WHATSAPP_NUMBER` configurado na API, os três botões voltam para "Cadastrar minhas plantas" e levam ao cadastro.
