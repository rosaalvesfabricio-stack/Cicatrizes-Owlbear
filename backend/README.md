# Ponte Discord — Cicatrizes

Backend Node.js separado da extensão estática. O token do bot existe somente em variáveis de ambiente do serviço; nunca o coloque no frontend, em `VITE_*`, no GitHub Pages ou no repositório.

## Variáveis obrigatórias

- `DISCORD_BOT_TOKEN`: token secreto do bot.
- `DISCORD_CHANNEL_ID`: ID do canal que receberá as rolagens.
- `ALLOWED_ORIGIN`: origem exata do frontend, por exemplo `https://rosaalvesfabricio-stack.github.io` (sem barra final; inclua caminho apenas se o provedor validar origens com caminho, o que não é padrão).
- `PORT`: opcional; padrão `8787`.

## Executar localmente

```bash
cd backend
DISCORD_BOT_TOKEN="..." DISCORD_CHANNEL_ID="..." ALLOWED_ORIGIN="http://localhost:5173" npm start
```

A extensão deve receber como URL base `http://localhost:8787`.

## Rotas

- `GET /health`: informa se o serviço e as credenciais Discord estão configurados.
- `POST /api/roll`: valida e encaminha uma rolagem ao canal usando a API oficial do Discord.

O servidor limita o corpo a 16 KB, valida os campos essenciais, aplica CORS por origem exata e desativa menções automáticas (`allowed_mentions`). Configure as variáveis como secrets/environment variables no provedor de hospedagem. O backend não armazena rolagens.
