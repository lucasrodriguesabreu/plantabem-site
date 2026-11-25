# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React + Vite + TypeScript no front (`web/`); Node + Hono + SQLite no back (`api/`). Escolhido pela usuária ("site em React, front e back").

## What it is

Plantabem (plantabem.com.br, uma palavra, só a inicial maiúscula) é o **jardineiro de bolso**: uma assinatura em que uma IA própria acompanha as plantas do cliente pelo WhatsApp. O cliente manda a foto, diz onde mora e onde a planta fica, e passa a receber **toda semana o que fazer com cada planta**, de acordo com o clima da cidade. Cada planta ganha uma **ficha** com histórico, e um **painel** mostra todas de uma vez. Não é um app: o cliente não instala nada.

O centro da marca é **cuidado com continuidade**: registro (ficha, fotos ao longo do tempo, o que foi feito) e orientação (o que fazer nesta semana, passo a passo quando a planta precisa). Toxicidade para pets é só um recurso entre outros e não entra no conceito da marca.

## Users and job

- **Público de entrada (teste):** iniciantes que moram em apartamento e têm uma planta sofrendo. A dor é imediata: "minha planta está morrendo e não sei por quê". Colecionadores, quintal/horta e empresas ficam para depois da validação.
- **Job:** "Quero que alguém acompanhe minhas plantas comigo: me diga o que fazer a cada semana, lembre do que já aconteceu com cada uma e me avise antes que dê problema."
- **Equipe:** duas sócias. Quem responde é a IA; casos incertos vão para uma das sócias.

## Position

Qualquer IA grátis identifica uma planta pela foto. A Plantabem entrega o que ela não entrega: **lembra** das plantas do cliente (a resposta de hoje leva em conta a foto do mês passado), **avisa antes** que ele pergunte, **ajusta ao clima** da cidade e mostra tudo num **painel**.

Oferta de teste (texto base): "Sua planta está sofrendo e você não sabe por quê? Mande uma foto no WhatsApp: o primeiro diagnóstico é grátis. Depois, a partir de R$ 19,90 por mês, você recebe toda semana o que fazer com cada planta, de acordo com o clima da sua cidade. Cancele quando quiser."

## Product facts

- **Como funciona:** 1. Foto (a IA identifica e diz como a planta está). 2. Cadastro (cidade, luz, vaso, dentro/fora, pets opcionais; cada planta ganha uma ficha). 3. Painel (todas as plantas, estado, próximos cuidados, histórico). 4. A semana (aviso semanal com os cuidados dos próximos 7 dias, ajustado à previsão do tempo).
- **Recursos (iguais em todos os planos):** a semana das suas plantas (todo domingo, dia a dia; rega, adubação, tirar do sol, proteger do frio; muda com chuva, calor e frio pela previsão da cidade); painel; ficha da planta (espécie, local, luz, vaso, fotos ao longo do tempo, tudo o que a IA recomendou); diagnóstico por foto; auxílios passo a passo (replantio, adubação, poda, pragas); modo pet (segura, tóxica ou em análise).
- **Planos (hipóteses a testar):**

  | Plano | Plantas | Mensal | Anual | Equivale a |
  |---|---|---|---|---|
  | Vaso | até 5 | R$ 19,90 | R$ 179,10 | R$ 14,93/mês |
  | Varanda | até 15 | R$ 34,90 | R$ 314,10 | R$ 26,18/mês |
  | Jardim | até 40 | R$ 59,90 | R$ 539,10 | R$ 44,93/mês |
  | Empresas | mais de 40 | sob consulta, só depois da validação | | |

- **Regras de venda:** primeiro diagnóstico grátis, sem cartão. Só mensal e anual no teste. Anual em até 12x no cartão ou à vista no Pix; mensal em cartão recorrente ou Pix Automático. Sem fidelidade no mensal; cancelamento por uma mensagem no WhatsApp; 7 dias para desistir. Sem plano ilimitado: quem passa do limite sobe de faixa.
- **Aviso semanal:** todo domingo (dia fixo para todos, decisão de 25/11/2026), com todas as plantas juntas e a orientação dia a dia dos 7 dias, ajustada à previsão do tempo; o cliente pode pausar com uma mensagem. Depois de cadastrar uma planta, o cliente recebe os cuidados dela no mesmo formato: no teste grátis, só os próximos 3 dias, com a oferta da semana completa (decisão de 25/11/2026: a semana é o produto pago); para assinantes, os 7 dias.
- Cobrança recorrente ainda não está contratada. O canal de WhatsApp já está pronto na API (Cloud API oficial da Meta), faltando o número oficial; até lá, testa-se com o número de teste da Meta.

## Canal: WhatsApp com IA

O WhatsApp é o canal principal; o formulário do site (`/cadastro`) continua como alternativa e grava no mesmo banco. Usamos só a **WhatsApp Cloud API oficial da Meta** (nada de API não oficial).

**Fluxo da conversa:**
1. O cliente manda "oi" (pelo botão "Teste grátis" do site ou por anúncio). A IA se apresenta como IA e pede o aceite da política de privacidade com dois botões ("Aceito" / "Agora não"). Antes do aceite, nada vai para a IA e nenhuma foto é guardada.
2. Logo depois do aceite, a IA pede só a foto. Com ela, o cliente recebe o **diagnóstico grátis** na hora (um por pessoa): o que é a planta, como está e o que fazer hoje. Na dúvida, "em análise".
3. A IA pede só a cidade (o nome vem do perfil do WhatsApp; e-mail só depois do pagamento). O sistema manda os cuidados dos **próximos 3 dias** com a previsão do tempo e, na mesma mensagem, a oferta (Vaso mensal, R$ 19,90) com o link de pagamento. Cerca de 20 h depois, ainda na janela de 24 h, vai um lembrete único com o link. O painel mostra o funil etapa por etapa.
4. Cada planta é cadastrada a partir da foto e ganha uma ficha (espécie, lugar, luz, vaso, fotos, histórico).
5. Depois, perguntas e pedidos de ajuda consultam a ficha; o que o cliente faz (regou, adubou) entra no histórico.

**Memória:** o banco da Plantabem, não a conversa. A Meta não guarda o histórico para nós; tudo o que entra e sai é gravado, e o que vale para sempre vira registro na ficha da planta.

**Quando vai para uma sócia:** ingestão por pet ou criança (a IA orienta na hora a procurar veterinário, médico ou o CIATox e passa o caso), cancelamento, reclamação, cobrança, ou quando a IA não sabe ajudar. A IA fica em silêncio nessa conversa até a equipe devolvê-la pelo painel (lista "Precisa de pessoa", aba "Conversa" na ficha do cliente).

**Custo:** cada resposta da IA registra o consumo; o painel mostra o custo médio por assinante, com a meta de até 20% do plano.

## Voice and claims

- Português do Brasil, direto, caloroso, sem jargão. Acompanha sem cobrar: "o que fazer esta semana", "como ela está desde o mês passado". "Adubação", nunca "vitaminas". Nunca "SaaS" ou "portfólio" para o cliente.
- **Dizer com clareza que quem responde é uma IA.** Nunca prometer "uma pessoa responde".
- Na dúvida de identificação, dizer "em análise". Nunca afirmar "não é tóxica" sem certeza.
- Em caso de ingestão por pet ou criança: procurar veterinário, médico ou centro de informação toxicológica; o caso vai para uma das sócias.
- Não chamar a equipe de agrônoma, bióloga ou veterinária.
- Sem depoimentos, números de clientes ou selos que ainda não existem.

## Constraints

- Código de Defesa do Consumidor: 7 dias para desistir, cancelamento fácil.
- LGPD: as fotos mostram a casa do cliente e a IA guarda o histórico; dizer para que os dados são usados e apagar quando pedirem.
- **Risco de marca:** PlanteBem (sementes, desde 2000) é do mesmo ramo; consulta no INPI pendente (classes 44 e 42). O wordmark é gerado por script para que uma troca de nome custe só regenerar.
- Imagens: sem fotos próprias ainda; usar fotos licenciadas gratuitas, marcadas como provisórias.
- Orçamento do teste: R$ 400 (até R$ 200 em anúncio do diagnóstico grátis).

## Open decisions

- Intermediador de pagamento (cartão recorrente ou Pix Automático).
- Número oficial de WhatsApp.
- Nome (INPI).
