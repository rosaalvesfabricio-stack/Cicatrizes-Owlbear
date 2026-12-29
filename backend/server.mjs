import http from "node:http";

const PORT = Number(process.env.PORT || 8787);
const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || "";
const CHANNEL_ID = process.env.DISCORD_CHANNEL_ID || "";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "";
const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT = new Map();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;

function sendJson(response, status, payload, origin) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...(origin ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" } : {}),
  });
  response.end(JSON.stringify(payload));
}

function checkOrigin(request, response) {
  const origin = request.headers.origin || "";
  if (!ALLOWED_ORIGIN) {
    sendJson(response, 503, { error: "ALLOWED_ORIGIN não foi configurada no backend." });
    return null;
  }
  if (origin !== ALLOWED_ORIGIN) {
    sendJson(response, 403, { error: "Origem não autorizada." });
    return null;
  }
  return origin;
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error("Payload excede 16 KB."), { statusCode: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("JSON inválido."), { statusCode: 400 }); }
}

function validRoll(value) {
  return value && typeof value === "object"
    && typeof value.player === "string" && value.player.length <= 100
    && typeof value.character === "string" && value.character.length <= 100
    && typeof value.kind === "string" && value.kind.length <= 80
    && typeof value.total === "number" && Number.isFinite(value.total)
    && typeof value.formula === "string" && value.formula.length <= 40
    && typeof value.createdAt === "string" && !Number.isNaN(Date.parse(value.createdAt));
}

function discordMessage(roll) {
  const result = String(roll.outcome || "ROLAGEM").slice(0, 40);
  const detail = String(roll.detail || "").slice(0, 600);
  const time = new Date(roll.createdAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return [
    `**CICATRIZES · ${String(roll.kind).toUpperCase()}**`,
    `**Personagem:** ${roll.character}`,
    `**Jogador:** ${roll.player}`,
    `**Rolagem:** ${roll.formula} → **${roll.total}**`,
    `**Resultado:** ${result}`,
    detail ? `*${detail}*` : "",
    `*${time}*`,
  ].filter(Boolean).join("\n").slice(0, 1900);
}

const server = http.createServer(async (request, response) => {
  const path = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`).pathname;
  if (request.method === "OPTIONS") {
    const origin = checkOrigin(request, response);
    if (!origin) return;
    response.writeHead(204, {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
      "Vary": "Origin",
    });
    response.end();
    return;
  }

  if (path === "/health" && request.method === "GET") {
    const origin = checkOrigin(request, response);
    if (!origin) return;
    sendJson(response, 200, { status: "ok", discordConfigured: Boolean(BOT_TOKEN && CHANNEL_ID) }, origin);
    return;
  }

  if (path !== "/api/roll" || request.method !== "POST") {
    sendJson(response, 404, { error: "Rota não encontrada." });
    return;
  }

  const origin = checkOrigin(request, response);
  if (!origin) return;
  if (!BOT_TOKEN || !CHANNEL_ID) {
    sendJson(response, 503, { error: "Discord não configurado no backend." }, origin);
    return;
  }

  const clientIp = request.socket.remoteAddress || "unknown";
  const now = Date.now();
  const limit = RATE_LIMIT.get(clientIp);
  if (limit && limit.resetAt > now && limit.count >= RATE_MAX) {
    sendJson(response, 429, { error: "Limite de rolagens excedido. Aguarde um minuto." }, origin);
    return;
  }
  RATE_LIMIT.set(clientIp, !limit || limit.resetAt <= now ? { count: 1, resetAt: now + RATE_WINDOW_MS } : { count: limit.count + 1, resetAt: limit.resetAt });

  try {
    const roll = await readJson(request);
    if (!validRoll(roll)) {
      sendJson(response, 400, { error: "Dados de rolagem incompletos ou inválidos." }, origin);
      return;
    }
    const discordResponse = await fetch(`https://discord.com/api/v10/channels/${encodeURIComponent(CHANNEL_ID)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${BOT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ content: discordMessage(roll), allowed_mentions: { parse: [] } }),
    });
    if (!discordResponse.ok) {
      const detail = await discordResponse.text().catch(() => "");
      console.error("Discord API respondeu", discordResponse.status, detail.slice(0, 500));
      sendJson(response, 502, { error: "Discord recusou o envio da rolagem." }, origin);
      return;
    }
    sendJson(response, 200, { sent: true }, origin);
  } catch (error) {
    const status = Number(error?.statusCode) || 500;
    sendJson(response, status, { error: status === 500 ? "Falha interna ao processar a rolagem." : error.message }, origin);
  }
});

server.listen(PORT, "0.0.0.0", () => console.log(`Cicatrizes Discord bridge ouvindo na porta ${PORT}`));
