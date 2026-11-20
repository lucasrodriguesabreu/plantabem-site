# Manual 2: acesso ao painel da equipe

Endereço: **`https://plantabem.com.br/painel`**. É só para a equipe; o cliente não tem acesso.

## Entrar
1. Abra o endereço acima (cai em `/painel/entrar`).
2. Digite o **e-mail** e a **senha** da equipe e toque em **Entrar**.
3. Para sair, use **Sair** no topo da tela.

### Ainda não tenho usuário
O primeiro usuário se cria assim:
1. hPanel → plantabem.com.br → **Variáveis de ambiente** → adicione
   `STAFF_EMAIL` (seu e-mail), `STAFF_PASSWORD` (10 ou mais caracteres) e `STAFF_NAME` (seu nome).
2. **Reimplante** o app e espere terminar.
3. Entre no painel com esse e-mail e essa senha.
4. **Apague `STAFF_PASSWORD`** das variáveis (a conta já foi criada, a senha não precisa ficar lá).

Isso só cria o usuário se ainda não existir nenhum. Para mais pessoas na equipe, peça ajuda a quem mantém o código.

## O que tem em cada tela
| Tela | Para que serve |
|---|---|
| **Visão geral** | Metas e números do teste: clientes, renovações, custo da IA por assinante |
| **Clientes** | Lista com filtro: Todos, Aguardando pagamento, Ativos, Cancelados. Toque no cliente para abrir a ficha |
| **Conversas** | Todas as conversas do WhatsApp. As que **precisam de uma pessoa** ficam no topo |

### Ficha do cliente
- **Marcar como pago (ativar):** libera o plano. Use quando o pagamento foi confirmado fora do sistema (ou no teste).
- **Registrar renovação:** registra mais um mês pago (aparece quando o cliente já está ativo).
- **Cancelar assinatura:** pede o motivo e marca o cliente como cancelado.
- **Plantas:** cada planta com fotos, estado, toxicidade e o histórico de diagnósticos e cuidados.
- **Conversa:** o que o cliente e a IA trocaram no WhatsApp.
- **Excluir todos os dados (pedido LGPD)**, no fim da ficha: apaga tudo do cliente, inclusive as fotos. **Não dá para desfazer.**

### Conversas
1. Abra uma conversa. No topo aparece o estado: *Novo, Fez o teste grátis, Cadastrado ou Cliente*.
2. **Diagnósticos da IA:** mostra cada diagnóstico (inclusive o grátis, de quem ainda não cadastrou planta) com as fotos avaliadas.
3. **Assumir a conversa:** a IA para de responder e você fala com o cliente.
4. **Resposta da equipe:** só funciona **até 24 h depois da última mensagem do cliente** (regra do WhatsApp). Depois disso, a tela avisa.
5. **Devolver para a IA:** a IA volta a responder.

Uma conversa vai sozinha para "Precisa de pessoa" quando o cliente pede cancelamento ou reclama, quando um pet ou
criança comeu uma planta, ou quando a IA não consegue responder.

## Rotina sugerida
1. Abrir **Conversas** e tratar primeiro as que precisam de pessoa.
2. Em **Clientes → Aguardando pagamento**, ativar quem já pagou.
3. Olhar a **Visão geral** uma vez por dia.

## Se não conseguir entrar
| Sintoma | O que fazer |
|---|---|
| "E-mail ou senha incorretos." | Confira e tente de novo. Se o usuário nunca foi criado, siga "Ainda não tenho usuário" |
| Muitas tentativas | Espere alguns minutos |
| A página não abre | Teste `https://plantabem.com.br/api/health` (deve mostrar `{"ok":true}`) |
