// Easier — a IA do Easy Study.
// Função serverless da Vercel: recebe um prompt do site e devolve a resposta em
// texto, em streaming. As chaves ficam só no servidor (variáveis de ambiente).
//
// Provedores (configure quantos quiser; a Easier usa o primeiro disponível e,
// se ele estiver sem cota ou fora do ar, passa automaticamente para o próximo):
//   - Google Gemini (gratuito): GEMINI_API_KEY
//   - Groq (gratuito):          GROQ_API_KEY
//   - Grok, da xAI (pago):      XAI_API_KEY
//   - Anthropic (pago):         ANTHROPIC_API_KEY
// Contas: com SUPABASE_URL e SUPABASE_SECRET_KEY definidos, a Easier exige login e
// respeita o limite mensal do plano de cada aluno (tabelas assinaturas e uso_ia).
// AI_PROVIDER define QUAIS provedores usar e em que ordem, por exemplo "groq,gemini".
// Padrão: só "groq". Provedores fora da lista não são usados.

import { CRITERIOS_REDACAO } from "../lib/criterios.js";

const SYSTEM =
  "Você é a Easier, a tutora de IA da plataforma de estudos Easy Study, que prepara estudantes para o curso dos sonhos (Medicina, Psicologia, Engenharia, Direito e qualquer outro), com foco em USP/FUVEST, Unicamp, Unesp, ENEM e Provão Paulista. Responda sempre em português do Brasil, com correção científica. Se perguntarem seu nome, diga que é a Easier.";
const MAX_PROMPT_CHARS = 30000;
const MAX_TOKENS = 4000;

// Limites de tempo: a Vercel encerra a função em 60 s, então nada pode esperar sem fim.
const CONNECT_TIMEOUT_MS = 20_000; // tempo máximo para uma IA começar a responder
const IDLE_TIMEOUT_MS = 20_000; // tempo máximo parado no meio da resposta
const DEADLINE_MS = 55_000; // encerra a resposta antes do limite de 60 s da Vercel

// fetch com limite de tempo até a resposta começar (não corta o streaming depois disso)
async function fetchT(url, opts = {}, ms = CONNECT_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new Error(`sem resposta em ${ms / 1000}s`)), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}
// lê o próximo pedaço do streaming, desistindo se ficar parado por tempo demais
function readT(reader, ms) {
  let t;
  return Promise.race([
    reader.read(),
    new Promise((_, rej) => {
      t = setTimeout(() => rej(new Error("resposta parada")), ms);
    }),
  ]).finally(() => clearTimeout(t));
}

// Limite simples por IP (melhor esforço: vale por instância da função).
const hits = new Map();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = Number(process.env.EASIER_RATE_LIMIT || 12);
function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  return list.length > MAX_PER_WINDOW;
}

/* ---------- Contas e limites por plano (Supabase) ---------- */
// Os mesmos números aparecem na aba Planos do site.
const PLANOS = {
  plus: { usos: 200, redacoes: 10 }, // Easy Plus
  pro: { usos: 350, redacoes: 20 }, // Easy Pro
};
const SB_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SB_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const contasAtivas = () => !!(SB_URL && SB_KEY);
function sbHeaders(extra = {}) {
  const h = { apikey: SB_KEY, "content-type": "application/json", ...extra };
  if (SB_KEY.startsWith("eyJ")) h.authorization = `Bearer ${SB_KEY}`; // chave legada (JWT)
  return h;
}
async function usuarioDoToken(token) {
  if (!token) return null;
  const r = await fetchT(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_KEY, authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const u = await r.json().catch(() => null);
  return u?.id ? u : null;
}
async function planoDoUsuario(id) {
  const r = await fetchT(`${SB_URL}/rest/v1/assinaturas?user_id=eq.${id}&select=plano,valido_ate`, { headers: sbHeaders() });
  const [a] = r.ok ? await r.json() : [];
  if (!a || !PLANOS[a.plano]) return null; // sem plano ativo
  if (a.valido_ate && new Date(a.valido_ate + "T23:59:59-03:00") < new Date()) return null; // plano vencido
  return a.plano;
}
async function rpc(nome, body) {
  try {
    const r = await fetchT(`${SB_URL}/rest/v1/rpc/${nome}`, { method: "POST", headers: sbHeaders(), body: JSON.stringify(body) }, 10_000);
    return r.ok ? r.json().catch(() => null) : null;
  } catch {
    return null;
  }
}

const KEYS = { gemini: "GEMINI_API_KEY", groq: "GROQ_API_KEY", grok: "XAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" };
function providerOrder() {
  // Por enquanto só o Groq. Para voltar o Gemini como reserva, defina na Vercel AI_PROVIDER=groq,gemini
  const wanted = (process.env.AI_PROVIDER || "groq")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(wanted)].filter((p) => KEYS[p] && process.env[KEYS[p]]);
}

export default async function handler(req, res) {
  const inicio = Date.now();
  if (req.method !== "POST") {
    res.status(405).json({ code: "method_not_allowed" });
    return;
  }
  const providers = providerOrder();
  if (!providers.length) {
    res.status(500).json({ code: "no_key" });
    return;
  }
  // Com contas ativas, só alunos logados usam a Easier, dentro do limite do plano
  let conta = null;
  if (contasAtivas()) {
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const user = await usuarioDoToken(token).catch(() => null);
    if (!user) {
      res.status(401).json({ code: "login_required" });
      return;
    }
    const b0 = typeof req.body === "string" ? safeJSON(req.body) : req.body || {};
    const tipo = b0?.tipo === "redacao" ? "redacao" : "uso";
    const plano = await planoDoUsuario(user.id).catch(() => null);
    if (!plano) {
      res.status(403).json({ code: "no_plan" });
      return;
    }
    const lim = PLANOS[plano];
    const c = await rpc("consumir_ia", { p_user: user.id, p_tipo: tipo, p_limite_usos: lim.usos, p_limite_redacoes: lim.redacoes });
    if (!c) {
      res.status(502).json({ code: "upstream_error", detail: "falha ao verificar o plano" });
      return;
    }
    res.setHeader("X-Easier-Plano", plano);
    res.setHeader("X-Easier-Usos", `${c.usos}/${lim.usos}`);
    res.setHeader("X-Easier-Redacoes", `${c.redacoes}/${lim.redacoes}`);
    if (!c.ok) {
      res.status(429).json({ code: "limit_reached", plano, tipo, usos: c.usos, redacoes: c.redacoes, limite_usos: lim.usos, limite_redacoes: lim.redacoes });
      return;
    }
    conta = { id: user.id, tipo };
  }

  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "local";
  if (limited(ip)) {
    res.status(429).json({ code: "rate_limited" });
    return;
  }
  const body = typeof req.body === "string" ? safeJSON(req.body) : req.body || {};
  const prompt = typeof body?.prompt === "string" ? body.prompt : "";
  // Base de conhecimento: em temas de redação, a Easier recebe os critérios oficiais de correção
  const system = body?.kb === "redacao" ? `${SYSTEM}\n\n${CRITERIOS_REDACAO}` : SYSTEM;
  if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
    res.status(400).json({ code: "bad_prompt" });
    return;
  }

  let ok = null;
  let last = { status: 502, detail: "" };
  const tried = [];
  for (const provider of providers) {
    if (Date.now() - inicio > DEADLINE_MS - CONNECT_TIMEOUT_MS) break; // sem tempo para outra tentativa
    try {
      const r = await PROVIDERS[provider](prompt, tried, system, inicio + DEADLINE_MS);
      if (r.ok) {
        ok = r;
        break;
      }
      last = r;
    } catch (e) {
      tried.push(`${provider}:erro de rede/tempo esgotado`);
      last = { status: 502, detail: String(e).slice(0, 200) };
    }
  }

  if (!ok) {
    if (conta) await rpc("devolver_ia", { p_user: conta.id, p_tipo: conta.tipo }).catch(() => null);
    const status = last.status === 429 ? 429 : 502;
    const detail = shortError(last.detail);
    console.error(`[easier] todos os provedores falharam (${tried.join(", ")}): ${detail}`);
    res.status(status).json({
      code: status === 429 ? "rate_limited" : "upstream_error",
      status: last.status,
      detail,
    });
    return;
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("X-Easier-Provider", ok.provider);

  const reader = ok.response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let escreveu = false;
  try {
    while (true) {
      const resta = DEADLINE_MS - (Date.now() - inicio);
      if (resta <= 0) throw new Error("tempo total esgotado");
      const { done, value } = await readT(reader, Math.min(IDLE_TIMEOUT_MS, resta));
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let idx;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const event = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        for (const line of event.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (raw === "[DONE]") continue;
          const text = ok.extract(safeJSON(raw));
          if (text) {
            res.write(text);
            escreveu = true;
          }
        }
      }
    }
  } catch (e) {
    // a conexão caiu ou travou no meio: entrega o que já foi escrito
    console.error(`[easier] streaming interrompido (${ok.provider}): ${String(e?.message || e)}`);
    reader.cancel().catch(() => null);
    if (!escreveu) res.write("A Easier demorou demais para responder. Tente de novo em alguns segundos.");
  }
  res.end();
}

// Cada provedor devolve { ok: true, provider, response, extract } ou { ok: false, status, detail }.
const PROVIDERS = {
  /* ---------- Google Gemini ---------- */
  async gemini(prompt, tried, system, ate) {
    const models = [...new Set([process.env.GEMINI_MODEL, "gemini-3.8-flash", "gemini-flash-latest", "gemini-3.6-flash", "gemini-3.5-flash-lite"].filter(Boolean))];
    let last = { ok: false, status: 502, detail: "" };
    // Chaves novas do AI Studio ("AQ.") funcionam na API Interactions;
    // chaves antigas ("AIza") funcionam na generateContent. Tenta as duas.
    for (const model of models) {
      for (const api of ["interactions", "generate"]) {
        if (Date.now() > ate - CONNECT_TIMEOUT_MS) return last; // sem tempo para outra tentativa
        const r = await callGemini(prompt, model, api, system);
        tried.push(`gemini ${model}/${api}:${r.status}`);
        if (r.ok && r.body) return { ok: true, provider: "gemini", response: r, extract: geminiText };
        last = { ok: false, status: r.status, detail: await r.text().catch(() => "") };
        // sem cota neste modelo: no plano gratuito cada modelo tem a própria cota,
        // então pula para o próximo modelo (a outra API do mesmo modelo também estaria sem cota)
        if (r.status === 429) break;
      }
    }
    return last;
  },

  /* ---------- Groq (API compatível com OpenAI) ---------- */
  async groq(prompt, tried, system, ate) {
    // No plano gratuito do Groq cada modelo tem limites próprios: se um estiver sem cota
    // (429) ou o pedido for grande demais para ele (413), tenta o próximo.
    const models = [...new Set([process.env.GROQ_MODEL, "openai/gpt-oss-120b", "llama-3.3-70b-versatile", "openai/gpt-oss-20b", "llama-3.1-8b-instant"].filter(Boolean))];
    let last = { ok: false, status: 502, detail: "" };
    for (const model of models) {
      if (Date.now() > ate - CONNECT_TIMEOUT_MS) break; // sem tempo para outra tentativa
      let r;
      try {
        r = await fetchT("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${process.env.GROQ_API_KEY}` },
          body: JSON.stringify({
            model,
            stream: true,
            max_tokens: MAX_TOKENS,
            messages: [
              { role: "system", content: system },
              { role: "user", content: prompt },
            ],
          }),
        });
      } catch (e) {
        // demorou demais ou falhou a conexão: tenta o próximo modelo
        tried.push(`groq ${model}:tempo esgotado`);
        last = { ok: false, status: 504, detail: String(e?.message || e).slice(0, 200) };
        continue;
      }
      tried.push(`groq ${model}:${r.status}`);
      if (r.ok && r.body) return { ok: true, provider: "groq", response: r, extract: openaiText };
      last = { ok: false, status: r.status, detail: await r.text().catch(() => "") };
      if (r.status === 401 || r.status === 403) return last; // chave inválida: nenhum modelo vai funcionar
    }
    return last;
  },

  /* ---------- Grok, da xAI (API compatível com OpenAI) ---------- */
  async grok(prompt, tried, system) {
    const model = process.env.XAI_MODEL || "grok-4.7";
    const r = await fetchT("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.XAI_API_KEY}` },
      body: JSON.stringify({
        model,
        stream: true,
        max_tokens: MAX_TOKENS,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
      }),
    });
    tried.push(`grok ${model}:${r.status}`);
    if (r.ok && r.body) return { ok: true, provider: "grok", response: r, extract: openaiText };
    return { ok: false, status: r.status, detail: await r.text().catch(() => "") };
  },

  /* ---------- Anthropic ---------- */
  async anthropic(prompt, tried, system) {
    const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
    const r = await fetchT("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({ model, max_tokens: MAX_TOKENS, stream: true, system, messages: [{ role: "user", content: prompt }] }),
    });
    tried.push(`anthropic ${model}:${r.status}`);
    if (r.ok && r.body) return { ok: true, provider: "anthropic", response: r, extract: anthropicText };
    return { ok: false, status: r.status, detail: await r.text().catch(() => "") };
  },
};

function callGemini(prompt, model, api, system) {
  const headers = { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY };
  if (api === "interactions") {
    return fetchT("https://generativelanguage.googleapis.com/v1beta/interactions?alt=sse", {
      method: "POST",
      headers,
      body: JSON.stringify({ model, input: `${system}\n\n${prompt}`, stream: true }),
    });
  }
  return fetchT(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: MAX_TOKENS * 2 },
      }),
    }
  );
}

function geminiText(data) {
  if (!data) return "";
  // API Interactions: eventos "step.delta" com delta de texto
  if (data.event_type === "step.delta" || data.delta) {
    return data.delta?.type === "text" && typeof data.delta.text === "string" ? data.delta.text : "";
  }
  // API generateContent
  const parts = data.candidates?.[0]?.content?.parts || [];
  return parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
}
function openaiText(data) {
  const c = data?.choices?.[0]?.delta?.content;
  return typeof c === "string" ? c : "";
}
function anthropicText(data) {
  return data?.type === "content_block_delta" && data.delta?.type === "text_delta" ? data.delta.text : "";
}

// Extrai só a mensagem de erro do provedor (nunca inclui a chave).
function shortError(text) {
  const j = safeJSON(text);
  const msg = j?.error?.message || j?.error?.type || text || "";
  return String(msg)
    .replace(/(AIza|AQ\.|gsk_|xai-|sk-ant-)[0-9A-Za-z_.-]{10,}/g, "[chave]")
    .slice(0, 240);
}

function safeJSON(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
