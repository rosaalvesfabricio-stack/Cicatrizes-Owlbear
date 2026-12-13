# Cicatrizes — extensão para Owlbear Rodeo 2

Nova implementação da extensão de fichas de Cicatrizes. O projeto é construído com TypeScript, Vite e Owlbear Rodeo SDK 3.1.0; o manual **Cicatrizes v0.9** é a autoridade para cálculos e regras, enquanto `ficha_de_personagem_cicatrizes_rpg.html` orienta a organização funcional e visual.

## Estado desta primeira entrega

- Fichas vinculadas ao metadata de cada token `IMAGE` nas camadas `CHARACTER` e `MOUNT`.
- Criação automática de ficha em branco para tokens novos.
- Item de menu de contexto **Abrir ficha Cicatrizes**.
- Fichas independentes: a extensão detecta `sheetId` repetido, situação típica de duplicação de token, e inicializa uma ficha nova no token duplicado.
- Painel superior separado para gerenciamento da mesa; ferramentas de dano/cura e limpeza do histórico são verificadas pelo papel `GM`.
- Seis abas da ficha, atributos, perícias fixas, ofícios, combate, cicatrizes, feitos, poderes, fé, pactos, inventário e montaria.
- Catálogo pesquisável importado das tabelas do manual: 156 itens, 66 armas, 15 armaduras e 5 escudos.
- Cálculos unitários cobertos por testes: bônus de atributos, perícias, iniciativa, defesa base, vida máxima, movimento, bônus de dano e classificação d100.
- Histórico de rolagens persistido nos metadados da sala e transmitido via Broadcast API.
- Campo de URL para backend Discord. O segredo do bot não fica no cliente. A ponte Node.js está em `backend/` e exige configuração de secrets no serviço de hospedagem.

## Regras aplicadas

- Bônus de atributo conforme a tabela do manual v0.9.
- Perícia final = base + pontos comprados + bônus de atributo + bônus adicional.
- Iniciativa = (DES + INT) / 2, arredondada para baixo.
- Defesa base = DES / 20, arredondada para baixo.
- Vida máxima = (CON + TAM) / divisor do porte (12 pequeno, 10 médio, 8 grande). O resultado é preservado sem arredondamento forçado, pois o manual não determina arredondamento.
- Movimento = base do porte + bônus de DES.
- Bônus de dano usa FOR + TAM e deslocamento de faixa por porte.
- Teste de perícia: 1d100; 01–05 crítico; até metade do alvo ótimo; até o alvo sucesso; acima falha.

## Limitações conhecidas / próxima etapa

- A extensão já chama `/health` e `/api/roll`, mas o backend Node/Discord ainda precisa ser criado e publicado separadamente. Configure `DISCORD_BOT_TOKEN` e `DISCORD_CHANNEL_ID` apenas como secrets do backend; nunca em `VITE_*`, `manifest.json` ou arquivos do cliente.
- A sincronização do histórico usa metadados de sala (máximo de 16 KB, limitado a 20 entradas). Atualizações simultâneas de dois jogadores podem disputar a mesma gravação; para alta concorrência, o backend deverá atuar como serviço autoritativo ou a estratégia de log deverá ser revista.
- O catálogo traz os registros tabulares (nome, categoria, preço, peso e atributos de armas/armaduras/escudos). Não transforma automaticamente cada parágrafo de efeito de item em uma regra executável.
- O manual v0.9 apresenta duas tabelas diferentes de Bônus de Dano: a seção de derivados traz faixas detalhadas (usadas nesta implementação), enquanto a seção de combate traz faixas agrupadas. Essa divergência foi preservada como pendência, não tratada como se houvesse consenso.
- A Defesa Total não é calculada automaticamente nesta fase. O manual distingue Defesa Base, Defesa de Armadura, RD e reação de escudo, mas a composição depende do estado de combate e de regras específicas; os campos são mantidos separados para evitar uma fórmula inventada.
- Não foi feito teste dentro de uma sala Owlbear real. O build e os testes automatizados devem ser executados antes de habilitar em mesa.

## Desenvolvimento

```bash
npm install
npm run typecheck
npm run test
npm run build
npm run dev
```

O GitHub Actions publica o conteúdo de `dist` no GitHub Pages após os checks. O manifest publicado ficará em `https://rosaalvesfabricio-stack.github.io/Cicatrizes-Owlbear/manifest.json` quando Pages estiver habilitado e o workflow terminar com sucesso.
