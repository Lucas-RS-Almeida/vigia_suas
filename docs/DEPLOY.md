# Publicação: Vercel + Render

## Backend no Render

Use o repositório completo, com a raiz do monorepo como diretório de trabalho. O arquivo `render.yaml` configura o serviço `vigia-suas-api`, o build e a verificação `/api/health`. O plano declarado é gratuito; nenhum banco novo é criado.

O comando de inicialização aplica as migrations pendentes antes de iniciar a API. Use o banco PostgreSQL remoto já configurado no ambiente local. Não execute o bootstrap ou a carga de demonstração em um banco com dados existentes.

Cadastre no painel do Render:

| Variável | Origem |
| --- | --- |
| `DATABASE_URL` | Valor de `api/.env`, somente no backend |
| `JWT_SECRET` | Segredo novo e aleatório, somente no backend. Se o valor anterior foi exposto, troque-o; sessões existentes e a recuperação de convites antigos podem ser invalidadas |
| `WEB_ORIGIN` | Origem HTTPS de produção do frontend, sem barra final |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAME_SITE` | `none` para domínios Vercel/Render diferentes; `lax` para subdomínios do mesmo domínio |
| `TRUST_PROXY` | `true` |

O Render fornece a variável `PORT`. Não transporte a porta de desenvolvimento para o serviço.

## Frontend na Vercel

Selecione `web` como Root Directory e habilite o acesso a arquivos fora dessa pasta. O arquivo de configuração é `web/vercel.json`; a instalação usa o workspace da raiz. O frontend é compilado em `web/dist` e as rotas React têm fallback para `index.html`.

Depois de obter a URL HTTPS da API, cadastre em produção:

| Variável | Valor |
| --- | --- |
| `VITE_API_URL` | Vazio, para usar `/api` no domínio do frontend |
| `VITE_SOCKET_URL` | Vazio, para usar o domínio do frontend |
| `VITE_SOCKET_POLLING` | `true`, para transportar o Socket.IO por HTTP no proxy |

O arquivo `web/vercel.json` encaminha `/api/*` e `/socket.io/*` para o Render antes do fallback da SPA. Assim o navegador envia o cookie HttpOnly para o próprio domínio, sem depender de cookies de terceiros bloqueados no Safari. O Socket.IO usa polling HTTP neste proxy; em desenvolvimento, continua permitindo upgrade para WebSocket. Não coloque `DATABASE_URL` ou `JWT_SECRET` no frontend nem em variáveis `VITE_*`.

Os arquivos `.env` não devem ser incluídos no repositório nem no pacote enviado à Vercel. `.gitignore` e `.vercelignore` os excluem.

## Verificação após publicar

- `/api/health` deve retornar `{"status":"ok"}` na API.
- Teste login, atualização da página e logout no domínio definitivo.
- Confirme `Tempo real ativo` e uma notificação entre dois usuários de teste.
- Confirme que um convite válido pode ser aberto e copiado novamente.
- No iPhone, confirme login, carregamento dos dados e persistência após atualizar a página com as proteções padrão do Safari habilitadas.

Não use as contas reais para testar exclusões, bloqueios ou chamadas de senha.
