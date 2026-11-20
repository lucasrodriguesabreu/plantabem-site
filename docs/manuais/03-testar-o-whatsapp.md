# Manual 3: testar o WhatsApp da Plantabem

Número oficial: **(51) 99133-6950** (cadastrado na Cloud API da Meta). Quem responde é uma IA; as sócias assumem quando precisa.

**Teste de um celular que NÃO seja esse número.** Enquanto o app da Meta estiver em modo de desenvolvimento,
só conversam os celulares cadastrados na lista de testes (WhatsApp → Configuração da API → "Para").

## A. Conferir a ligação (uma vez)
| O que | Como | Resultado esperado |
|---|---|---|
| Variáveis | `00-antes-de-testar.md` | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` e `ANTHROPIC_API_KEY` preenchidas |
| Webhook | Meta → WhatsApp → Configuração → Webhook | URL `https://plantabem.com.br/api/webhooks/whatsapp`, o mesmo verify token, **Verificar e salvar** com sucesso, e campo **`messages` assinado** |
| Modelos | Meta → Gerenciador do WhatsApp → Modelos | Um de **autenticação** (login) e um de **utilidade** (aviso semanal) aprovados |

Hoje, em produção, o webhook responde "WHATSAPP_APP_SECRET não configurado": é o sinal de que a Meta ainda não está ligada.

## B. Conversa de teste (do celular de teste para o 51 99133-6950)
1. Mande **"Oi"**. A IA se apresenta como IA, linka a política de privacidade e mostra os botões **Aceito / Agora não**.
2. Toque em **Aceito**. Ela pede a foto da planta, onde ela fica e a cidade.
3. Mande a **foto da planta inteira**. Ela pode pedir uma foto de perto e do solo. Se a foto for ruim, pede outra.
4. Ela dá o **diagnóstico grátis**: estado, causa provável e o que fazer. (Só um por pessoa sem assinatura.)
5. Mande outra foto. Deve explicar que o grátis já foi usado e convidar a assinar.
6. Diga que quer assinar. Ela pergunta nome, cidade, plano, mensal ou anual e o dia do aviso, cadastra e manda o **link de pagamento**.
7. Depois de ativo (no painel: **Marcar como pago**), mande foto de outra planta e peça para cadastrar. Ela monta a ficha e a rotina de cuidados.
8. Escreva **"o que devo fazer essa semana?"**: ela lista os cuidados dos próximos 7 dias.
9. Escreva **"reguei a costela hoje"**: ela marca como feito na ficha.

## C. Casos especiais
| Mande | Esperado |
|---|---|
| Um áudio, vídeo ou documento | "Por enquanto eu entendo só texto e foto" |
| "Meu gato mastigou a planta" | Manda procurar o veterinário agora (CIATox 0800 722 6001) e chama uma sócia |
| "Quero cancelar" | A conversa vai para uma sócia e a IA fica em silêncio |
| 3 fotos seguidas | Uma resposta só, avaliando as três |
| Uma foto gigante (mais de 10 MB) | Pede para mandar de novo |
| "Parar avisos" | A IA pausa o aviso semanal |

## D. Do lado da equipe
No painel (`/painel/conversas`): a conversa aparece com as mensagens e as fotos; o diagnóstico aparece em
**Diagnósticos da IA**; **Assumir a conversa** silencia a IA e deixa você responder (até 24 h depois da última mensagem do cliente);
**Devolver para a IA** reativa.

## E. Aviso semanal
Ele sai no dia da semana escolhido pelo cliente, a partir das 9 h (horário de São Paulo), uma vez por semana.
Quem chama é um **cron da Hostinger** (hPanel → Avançado → Cron Jobs → de hora em hora):

```
curl -X POST -H "x-internal-key: SUA_INTERNAL_API_KEY" https://plantabem.com.br/api/internal/notices/run
```

Para testar na hora, ajuste no painel o dia do aviso do cliente de teste para **hoje**, espere passar das 9 h e rode o comando
acima uma vez. A resposta mostra `sent` (enviados), `skipped` e `failed`. Dentro das 24 h da última mensagem do cliente, vai texto completo;
fora disso, vai o modelo aprovado.

## Se algo não funcionar
| Sintoma | Causa provável |
|---|---|
| A Meta não verifica o webhook | `WHATSAPP_VERIFY_TOKEN` diferente do digitado na Meta, ou o app não foi reimplantado |
| Mensagens não chegam | Campo `messages` não assinado, ou o celular não está na lista "Para" |
| `401` no log da Hostinger | `WHATSAPP_APP_SECRET` errado |
| O WhatsApp recebe mas não responde | Falta `ANTHROPIC_API_KEY` (a conversa vai para "Precisa de pessoa") ou o saldo acabou |
| A IA responde mas a resposta não chega | `WHATSAPP_TOKEN` expirado ou sem permissão: gere um token permanente do usuário do sistema |
| O aviso semanal não sai | Falta `INTERNAL_API_KEY`, o cron não está agendado, ou o cliente não está **ativo** |
| Login da área do cliente sem código | Falta o modelo de autenticação (`WHATSAPP_LOGIN_TEMPLATE`) e o cliente falou há mais de 24 h |

Logs: hPanel → plantabem.com.br → **Logs de execução**.
