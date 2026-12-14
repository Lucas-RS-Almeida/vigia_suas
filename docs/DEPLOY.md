# Publica��o: Vercel + Render

## Backend no Render

Use o reposit�rio completo, com a raiz do monorepo como diret�rio de trabalho. O arquivo `render.yaml` configura o servi�o `vigia-suas-api`, o build e a verifica��o `/api/health`. O plano declarado � gratuito; nenhum banco novo � criado.

O comando de inicializa��o aplica as migrations pendentes antes de iniciar a API. Use o banco PostgreSQL remoto j� configurado no ambiente local. N�o execute o bootstrap ou a carga de demonstra��o em um banco com dados existentes.

Cadastre no painel do Render:

| Vari�vel | Origem |
| --- | --- |
| `DATABASE_URL` | Valor de `api/.env`, somente no backend |
| `JWT_SECRET` | Segredo novo e aleat�rio, somente no backend. Se o valor anterior foi exposto, troque-o; sess�es existentes e a recupera��o de convites antigos podem ser invalidadas |
| `WEB_ORIGIN` | Origem HTTPS de produ��o do frontend, sem barra final |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAME_SITE` | `none` para dom�nios Vercel/Render diferentes; `lax` para subdom�nios do mesmo dom�nio |
| `TRUST_PROXY` | `true` |

O Render fornece a vari�vel `PORT`. N�o transporte a porta de desenvolvimento para o servi�o.

## Frontend na Vercel

Selecione `web` como Root Directory e habilite o acesso a arquivos fora dessa pasta. O arquivo de configura��o � `web/vercel.json`; a instala��o usa o workspace da raiz. O frontend � compilado em `web/dist` e as rotas React t�m fallback para `index.html`.

Depois de obter a URL HTTPS da API, cadastre em produ��o:

| Vari�vel | Valor |
| --- | --- |
| `VITE_API_URL` | Vazio, para usar `/api` no dom�nio do frontend |
| `VITE_SOCKET_URL` | Vazio, para usar o dom�nio do frontend |
| `VITE_SOCKET_POLLING` | `true`, para transportar o Socket.IO por HTTP no proxy |

O arquivo `web/vercel.json` encaminha `/api/*` e `/socket.io/*` para o Render antes do fallback da SPA. Assim o navegador envia o cookie HttpOnly para o pr�prio dom�nio, sem depender de cookies de terceiros bloqueados no Safari. O Socket.IO usa polling HTTP neste proxy; em desenvolvimento, continua permitindo upgrade para WebSocket. N�o coloque `DATABASE_URL` ou `JWT_SECRET` no frontend nem em vari�veis `VITE_*`.

Os arquivos `.env` n�o devem ser inclu�dos no reposit�rio nem no pacote enviado � Vercel. `.gitignore` e `.vercelignore` os excluem.

## Verifica��o ap�s publicar

- `/api/health` deve retornar `{"status":"ok"}` na API.
- Teste login, atualiza��o da p�gina e logout no dom�nio definitivo.
- Confirme `Tempo real ativo` e uma notifica��o entre dois usu�rios de teste.
- Confirme que um convite v�lido pode ser aberto e copiado novamente.
- No iPhone, confirme login, carregamento dos dados e persist�ncia ap�s atualizar a p�gina com as prote��es padr�o do Safari habilitadas.

N�o use as contas reais para testar exclus�es, bloqueios ou chamadas de senha.
