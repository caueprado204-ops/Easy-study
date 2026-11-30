// Pop-up de novidade: Calculadora TRI.
// Antes do lançamento (até 01/12/2026) avisa que ela chega dia 02/12 — uma vez por dia.
// De 02/12 até 15/12/2026 anuncia que chegou — toda vez que a plataforma abre, até o aluno abrir a calculadora.
// Usa globais do app: S, go e calcAtiva (de app/calculadora-tri.js).
(function () {
  const LANC = new Date("2026-12-02T00:00:00-03:00");
  const ATE = new Date("2026-12-16T00:00:00-03:00"); // último dia: 15/12, horário de Brasília
  const DIA_KEY = "nv-calc-teaser";
  const lancada = () => (window.calcAtiva ? window.calcAtiva() : Date.now() >= LANC.getTime());
  const usou = () => typeof S !== "undefined" && S && S.calc && Object.keys(S.calc).length > 0;
  const hoje = () => new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  let mostrado = false;
  function visto() {
    if (mostrado || Date.now() >= ATE.getTime()) return true;
    if (lancada()) return usou();
    try { return localStorage.getItem(DIA_KEY) === hoje(); } catch (e) { return false; }
  }

  const css = `
.nc-ov{position:fixed;inset:0;z-index:80;background:rgba(28,27,26,.55);display:flex;align-items:center;justify-content:center;padding:20px 14px;overflow-y:auto}
.nc-pp{position:relative;width:100%;max-width:380px;margin:auto;background:var(--cream);border:1.5px solid var(--line);border-radius:22px;overflow:hidden;font-family:var(--body);color:var(--ink);animation:nc-pop .6s cubic-bezier(.2,1.4,.4,1) both,nc-halo 2.4s ease-in-out .6s infinite}
@keyframes nc-pop{from{transform:scale(.85);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes nc-halo{0%,100%{box-shadow:0 0 0 3px rgba(223,242,75,.35),0 0 18px 2px rgba(223,242,75,.25)}50%{box-shadow:0 0 0 5px rgba(223,242,75,.7),0 0 34px 8px rgba(223,242,75,.45)}}
.nc-hd{background:var(--violet);padding:22px 20px 18px;position:relative;border-bottom:1.5px solid var(--line);overflow:hidden}
.nc-hd::after{content:"";position:absolute;top:-50%;left:-60%;width:40%;height:200%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.5),transparent);transform:rotate(12deg);animation:nc-sweep 2.6s ease-in-out infinite;pointer-events:none}
@keyframes nc-sweep{0%{left:-60%}55%,100%{left:130%}}
.nc-tg{display:inline-block;background:var(--lime);border:1.5px solid var(--line);border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;letter-spacing:.04em}
.nc-tt{font-family:var(--display);font-weight:900;text-transform:uppercase;color:#fff;font-size:30px;line-height:1.02;margin:12px 0 0}
.nc-tt em{font-style:normal;color:var(--lime);text-shadow:0 0 12px rgba(223,242,75,.9)}
.nc-dt{font-family:var(--display);font-weight:900;color:var(--lime);font-size:54px;line-height:.95;margin:10px 0 0;text-shadow:0 0 16px rgba(223,242,75,.6)}
.nc-sb{color:#DCD8FF;font-size:13.5px;margin:8px 0 0;max-width:32ch;line-height:1.4}
.nc-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.nc-sheet{display:grid;gap:5px;opacity:.95;margin-top:10px}
.nc-sheet i{display:flex;gap:4px}
.nc-sheet b{width:11px;height:11px;border-radius:50%;border:1.3px solid rgba(255,255,255,.7)}
.nc-sheet b.ok{background:#3DBE6B;border-color:#3DBE6B}.nc-sheet b.on{background:var(--lime);border-color:var(--lime)}
.nc-gr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:16px 20px 4px}
.nc-tl{border:1.5px solid var(--line);border-radius:14px;padding:10px 12px}
.nc-n{font-family:var(--display);font-weight:900;font-size:24px;line-height:1}
.nc-l{font-size:12.5px;margin-top:4px;line-height:1.3}
.nc-wide{grid-column:1/-1;display:flex;align-items:center;gap:12px;background:var(--lav)}
.nc-pct{flex:none;font-family:var(--display);font-weight:900;font-size:22px;background:var(--violet);color:var(--lime);border:1.5px solid var(--line);border-radius:12px;padding:6px 8px}
.nc-ac{display:flex;flex-direction:column;gap:8px;padding:16px 20px 20px}
.nc-b1,.nc-b3{border:1.5px solid var(--line);border-radius:999px;padding:12px;font-family:var(--display);font-weight:800;text-transform:uppercase;font-size:14px;letter-spacing:.02em;cursor:pointer}
.nc-b1{background:var(--orange);color:#fff}.nc-b3{background:#fff;color:var(--ink)}
.nc-b2{background:transparent;border:0;color:var(--muted);font-size:13.5px;font-weight:500;padding:4px;cursor:pointer}
.nc-x{position:absolute;top:12px;right:12px;width:32px;height:32px;border-radius:50%;background:#fff;border:1.5px solid var(--line);display:grid;place-items:center;font-size:18px;line-height:1;color:var(--ink);z-index:2;cursor:pointer}
@media (max-width:760px) and (max-height:780px){.nc-hd{padding:18px 18px 14px}.nc-tt{font-size:26px}.nc-dt{font-size:44px}.nc-gr{padding:12px 18px 0;gap:8px}.nc-ac{padding:14px 18px 16px}}
@media (prefers-reduced-motion:reduce){.nc-pp,.nc-hd::after{animation:none!important}.nc-hd::after{display:none}}`;

  // mini cartão-resposta decorativo
  const folha = () => {
    const linhas = [[1, "ok"], [3, "ok"], [0, "on"], [4, "ok"], [2, "ok"]];
    return `<div class="nc-sheet" aria-hidden="true">${linhas.map(([j, c]) => `<i>${[0, 1, 2, 3, 4].map((k) => `<b class="${k === j ? c : ""}"></b>`).join("")}</i>`).join("")}</div>`;
  };

  function fechar() {
    mostrado = true;
    document.getElementById("nvCalcOv")?.remove();
    document.removeEventListener("keydown", esc);
  }
  function esc(e) { if (e.key === "Escape") fechar(); }

  function abrir(forcar) {
    if ((!forcar && visto()) || document.querySelector(".nv-ov,.nc-ov")) return;
    mostrado = true;
    const novo = lancada();
    if (!novo) { try { localStorage.setItem(DIA_KEY, hoje()); } catch (e) {} }
    if (!document.getElementById("nvCalcCss")) { const st = document.createElement("style"); st.id = "nvCalcCss"; st.textContent = css; document.head.appendChild(st); }
    const ov = document.createElement("div");
    ov.id = "nvCalcOv"; ov.className = "nc-ov";
    ov.innerHTML = `<div class="nc-pp" role="dialog" aria-modal="true" aria-labelledby="nvCalcT">
      <div class="nc-hd">
        <button class="nc-x" data-nc="fechar" aria-label="Fechar">×</button>
        <span class="nc-tg">${novo ? "CHEGOU · NOVIDADE" : "EM BREVE NA EASY STUDY"}</span>
        <p class="nc-tt" id="nvCalcT">Calculadora<br><em>TRI</em> do ENEM</p>
        ${novo ? "" : `<div class="nc-row"><p class="nc-dt">02/12</p>${folha()}</div>`}
        <p class="nc-sb">${novo ? "Marque suas respostas, veja sua nota e descubra sua chance de passar no curso que você quer." : "Marque suas respostas, veja sua nota e descubra sua chance no SISU. Chega na quarta-feira, 02/12."}</p>
      </div>
      <div class="nc-gr">
        <div class="nc-tl" style="background:var(--lime)"><div class="nc-n">2020–26</div><div class="nc-l">cartão-resposta das provas reais, com o ENEM 2026</div></div>
        <div class="nc-tl" style="background:var(--rose)"><div class="nc-n">= INEP</div><div class="nc-l">nota calculada do mesmo jeito que a oficial</div></div>
        <div class="nc-tl nc-wide"><span class="nc-pct">%</span><div><div style="font-weight:700;font-size:14px">Sua chance em 6.404 cursos do SISU</div><div class="nc-l" style="margin:0">Busque a universidade, escolha o curso e veja os pesos e a nota de corte</div></div></div>
      </div>
      <div class="nc-ac">${novo
        ? `<button class="nc-b1" data-nc="abrir">Calcular minha nota</button><button class="nc-b2" data-nc="fechar">Ver depois</button>`
        : `<button class="nc-b1" data-nc="fechar">Combinado, dia 02/12!</button><button class="nc-b3" data-nc="tri">Treinar no Simulado TRI</button>`}
      </div></div>`;
    ov.addEventListener("click", (e) => {
      const b = e.target.closest("[data-nc]");
      if (!b) { if (e.target === ov) fechar(); return; }
      e.stopPropagation();
      const a = b.dataset.nc;
      fechar();
      if (a === "abrir" && typeof go === "function") go("calc");
      if (a === "tri") { if (window.abrirSimuladoTRI) window.abrirSimuladoTRI(); else if (typeof go === "function") go("simulados"); }
    });
    document.body.appendChild(ov);
    document.addEventListener("keydown", esc);
    ov.querySelector(".nc-b1")?.focus({ preventScroll: true });
  }
  window.abrirNovidadeCalc = () => abrir(true);

  // abre quando a plataforma (não a landing) estiver visível — antes do pop-up do Simulado TRI
  function talvez() {
    const app = document.getElementById("app");
    if (app && !app.hidden && !visto()) setTimeout(() => { if (!app.hidden) abrir(); }, 600);
  }
  function iniciar() {
    const app = document.getElementById("app"); if (!app) return;
    new MutationObserver(talvez).observe(app, { attributes: true, attributeFilter: ["hidden"] });
    talvez();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
