# Manual 1: testar como cliente (novo cadastro)

Para ver a Plantabem do jeito que o cliente vê. Leva uns 15 minutos.

**Antes:** leia o `00-antes-de-testar.md`. Sem `WHATSAPP_TOKEN`, o código de entrada na área do cliente não chega,
e sem `ANTHROPIC_API_KEY` a avaliação por fotos responde "ainda não está disponível".

**Use um celular com WhatsApp que NÃO seja o 51 99133-6950.** O número da empresa não manda mensagem para si mesmo.

## 1. Fazer o cadastro
1. Abra `https://plantabem.com.br`, role até os planos e toque em **Assinar o Vaso** (ou vá direto em `plantabem.com.br/cadastro`).
2. **Plano:** escolha *Vaso*, *Mensal* e o dia do aviso da semana. **Continuar**.
3. **Você:** nome, WhatsApp com DDD (o do seu celular de teste), e-mail (opcional) e cidade. **Continuar**.
4. **Plantas:** informe 1 planta: apelido (ex.: "Costela"), quanta luz recebe, se fica dentro ou fora, tipo de vaso e onde fica. **Continuar**.
5. **Pets:** pode pular ou colocar um pet. **Continuar**.
6. **Revisão:** confira, marque o aceite da política de privacidade e envie.

Deve aparecer a tela **"Pronto"** com os próximos passos.

## 2. Pagamento
- Se aparecer o botão **Ir para o pagamento**, é o checkout do Mercado Pago (Pix ou cartão). **Não pague de verdade no teste.**
- Se não aparecer (o pagamento on-line ainda não está ligado), ative à mão: entre no painel (manual 2),
  **Clientes → abra o cliente de teste → Marcar como pago (ativar)**.

A área do cliente e a avaliação por fotos só funcionam com a assinatura **ativa**.

## 3. Entrar na área do cliente
1. Abra `https://plantabem.com.br/minha-area`.
2. Digite o WhatsApp do cadastro e toque em **Receber código**.
3. O código de 6 dígitos chega no seu WhatsApp. Digite e toque em **Entrar**.

Deve abrir "Olá, (seu nome)" com o resumo e a lista das suas plantas.

## 4. Mandar as 3 fotos para a IA avaliar
1. Toque na planta. Role até **"Avaliar a (planta) com fotos"**.
2. Escolha as 3 fotos: **planta inteira com o vaso**, **de perto** (folha ou parte com problema) e **solo e base**.
   No celular, o botão abre a câmera ou a galeria.
3. Se quiser, conte algo na observação (ex.: "as folhas de baixo estão amarelando").
4. Toque em **Enviar para avaliação** e espere até 1 minuto.

O que deve acontecer:
- Aparece o resultado com estado da planta (Bem / Precisa de atenção / Em análise), se é tóxica para pets, o que fazer, e a espécie quando a IA identifica.
- As 3 fotos e a avaliação entram no **Histórico** da planta.

## 5. Testes que vale fazer
| Teste | Resultado esperado |
|---|---|
| Mandar uma foto bem escura ou de outra coisa (um móvel) | "Vamos refazer uma foto" com a dica do que melhorar. **Nada é guardado.** |
| Tentar enviar com menos de 3 fotos | O botão fica desligado e mostra quantas faltam |
| Fazer 6 avaliações no mesmo dia | A 6ª diz que o limite do dia (5) foi atingido |
| Tentar abrir a área com um número que não é cliente | Mostra a mesma resposta de sempre e não revela quem é cliente |

## 6. Conferir pela equipe
No painel (manual 2), abra o cliente: a planta aparece com as fotos e o histórico, e o cliente passa a existir em **Clientes**.

## 7. Limpar depois do teste
No painel, abra o cliente de teste, role até **Excluir todos os dados (pedido LGPD)** e confirme. Isso apaga o cadastro, as plantas, as fotos e as conversas.

## Se algo não funcionar
| Sintoma | Causa provável |
|---|---|
| O código não chega no WhatsApp | Faltam as variáveis do WhatsApp (manual 3) ou o modelo de autenticação não foi aprovado |
| "A avaliação automática ainda não está disponível" | Falta `ANTHROPIC_API_KEY` |
| "A avaliação por fotos é para assinaturas ativas" | Ative o cliente no painel |
| "Não consegui avaliar agora" | A IA falhou ou está sem crédito: veja o saldo no platform.claude.com e tente de novo |
| Não aparece o botão do Google | `GOOGLE_CLIENT_ID` não configurado (ou com o valor de exemplo) |
