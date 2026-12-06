/* =========================================================
   PENITENTIA · Venta en curso
   Un panel que se arma de a una pizza o varias (una venta = un cliente):
     - por código (se escribe o se escanea), desde el botón «Vender» de
       arriba o desde Inicio;
     - con «Vendida» en cada pizza del Stock o eligiendo varias.
   Muestra el precio publicado en la web de cada una y el total, y se
   confirma con a quién se vendió y por qué canal.
   No es una ventana que bloquea: se puede cerrar, seguir mirando el
   stock y volver; la venta queda armada hasta confirmarla o vaciarla.
   ========================================================= */

(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const S = window.STOCK;
  const { esc, pesos, avisar } = S;

  let items = [];          // ids de pizzas
  let precios = {};        // precio publicado por variedad (se lee al abrir)
  let preciosEditados = {}; // precio editado a mano para alguna pizza en esta venta
  let leyendoPrecios = null;
  const CLAVE_CANAL = "penitentia.venta.canal";

  const pizza = id => S.pizzas().find(p => p.id === id);
  const vendible = p => p && (p.estado === "stock" || p.estado === "revision");
  const precioDe = p => (Object.prototype.hasOwnProperty.call(preciosEditados, p.id) ? preciosEditados[p.id] : (precios[p.variedad] || null));

  async function leerPrecios() {
    if (!leyendoPrecios) leyendoPrecios = S.preciosPublicados().then(r => { precios = r; }).catch(() => { precios = {}; }).finally(() => { leyendoPrecios = null; pintar(); });
    return leyendoPrecios;
  }

  function abrir({ foco = "codigo" } = {}) {
    const panel = $("#venta");
    if (panel.hidden) { panel.hidden = false; document.body.classList.add("con-venta"); leerPrecios(); }
    pintar();
    (foco === "cliente" && items.length ? $("#venta-cliente") : $("#venta-cod")).focus();
  }
  function cerrar() {
    $("#venta").hidden = true;
    document.body.classList.remove("con-venta");
    $("#btn-vender").focus();
  }

  /* Suma pizzas a la venta; devuelve cuántas entraron */
  function agregar(ids, { abrirPanel = true } = {}) {
    let n = 0, motivo = "";
    for (const id of ids) {
      const p = pizza(id);
      if (!vendible(p)) { motivo = p ? `${p.codigo} está ${p.estado === "vendida" ? "vendida" : "dada de baja"}.` : ""; continue; }
      if (items.includes(id)) { motivo = `${p.codigo} ya está en la venta.`; continue; }
      items.push(id); n++;
    }
    if (motivo && !n) avisar(motivo);
    if (abrirPanel) abrir({ foco: n ? "cliente" : "codigo" });
    else pintar();
    return n;
  }

  function agregarCodigo(texto) {
    const cod = String(texto || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!cod) return false;
    const p = S.pizzas().find(x => x.codigo === cod);
    if (!p) { avisar(`No existe el código ${cod}.`); return false; }
    if (p.estado === "vendida") { avisar(`${cod} ya figura vendida${p.vendida_el ? " el " + S.fechaAR(S.fechaLocal(p.vendida_el)) : ""}${p.cliente ? " a " + p.cliente : ""}.`); return false; }
    if (p.estado === "baja") { avisar(`${cod} está dada de baja.`); return false; }
    return agregar([p.id], { abrirPanel: true }) > 0;
  }

  function pintarTotal() {
    const lista = items.map(pizza).filter(Boolean);
    const total = lista.reduce((a, p) => a + (precioDe(p) || 0), 0);
    const inp = $("#venta-total");
    inp.disabled = !lista.length;
    if (document.activeElement !== inp) inp.value = lista.length && total ? total : "";
  }

  function pintar() {
    items = items.filter(id => vendible(pizza(id)));   // si algo cambió mientras tanto (otra pestaña, deshacer)
    const lista = items.map(pizza);
    const n = lista.length;
    const num = $("#num-venta");
    num.textContent = n; num.hidden = !n;
    $("#venta-cuenta").textContent = n ? `${n} unidad${n > 1 ? "es" : ""}` : "";
    $("#venta-vacia").hidden = n > 0;
    $("#venta-items").innerHTML = lista.map(p => {
      const v = S.porId[p.variedad];
      const pr = precioDe(p);
      return `<li data-id="${p.id}">
        <span class="venta__nombre">${esc(v?.nombre ?? p.variedad)}</span>
        <span class="venta__cod">${p.codigo}${p.estado === "revision" ? " · en revisión" : ""}</span>
        <label class="venta__precio" title="Precio unitario (editable para esta venta)">
          <span aria-hidden="true">$</span>
          <input type="number" inputmode="numeric" min="1" step="100" data-precio value="${pr ?? ""}" placeholder="${leyendoPrecios ? "…" : "0"}" aria-label="Precio de ${p.codigo}">
        </label>
        <button type="button" class="btn-icono" data-quitar aria-label="Quitar ${p.codigo} de la venta" title="Quitar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </li>`;
    }).join("");
    pintarTotal();
    $("#venta-confirmar").disabled = !n;
    $("#venta-vaciar").hidden = !n;
  }

  async function confirmar() {
    if (!items.length) return;
    const b = $("#venta-confirmar");
    b.disabled = true; b.classList.add("cargando");
    const cliente = $("#venta-cliente").value.trim().replace(/\s+/g, " ");
    const canal = $("#venta-canal").value;
    try { localStorage.setItem(CLAVE_CANAL, canal); } catch { /* nada */ }
    const ok = await S.cambiarEstado([...items], "vendida", { cliente, canal, preciosPorId: { ...preciosEditados } });
    b.classList.remove("cargando");
    if (ok) {
      items = [];
      preciosEditados = {};
      $("#venta-cliente").value = "";
      $("#venta").hidden = true;
      document.body.classList.remove("con-venta");
    }
    pintar();
  }

  /* ---------- Eventos ---------- */
  $("#btn-vender").addEventListener("click", () => ($("#venta").hidden ? abrir() : cerrar()));
  $("#venta-cerrar").addEventListener("click", cerrar);
  $("#venta-codigo").addEventListener("submit", e => {
    e.preventDefault();
    const inp = $("#venta-cod");
    if (agregarCodigo(inp.value)) inp.value = "";
    inp.focus();
  });
  $("#venta-items").addEventListener("click", e => {
    const li = e.target.closest("[data-quitar]")?.closest("li");
    if (!li) return;
    items = items.filter(id => id !== li.dataset.id);
    delete preciosEditados[li.dataset.id];
    pintar();
    $("#venta-cod").focus();
  });
  $("#venta-items").addEventListener("input", e => {
    const inp = e.target.closest("[data-precio]");
    if (!inp) return;
    const id = inp.closest("li").dataset.id;
    const v = Math.round(Number(inp.value));
    if (inp.value.trim() === "") preciosEditados[id] = null;
    else if (Number.isFinite(v) && v > 0) preciosEditados[id] = v;
    pintarTotal();
  });
  $("#venta-items").addEventListener("focusin", e => {
    const inp = e.target.closest("[data-precio]");
    if (inp) inp.select();
  });
  $("#venta-total").addEventListener("focus", e => e.target.select());
  $("#venta-total").addEventListener("input", e => {
    const lista = items.map(pizza).filter(Boolean);
    if (!lista.length) return;
    const raw = e.target.value.trim();
    if (raw === "") {
      for (const p of lista) preciosEditados[p.id] = null;
      $("#venta-items").querySelectorAll("[data-precio]").forEach(el => { el.value = ""; });
      return;
    }
    const tot = Math.round(Number(raw));
    if (!Number.isFinite(tot) || tot < lista.length) return;
    const base = Math.floor(tot / lista.length);
    let resto = tot - base * lista.length;
    for (const p of lista) {
      const u = base + (resto > 0 ? 1 : 0);
      if (resto > 0) resto--;
      preciosEditados[p.id] = u;
      const el = $("#venta-items").querySelector(`li[data-id="${p.id}"] [data-precio]`);
      if (el) el.value = u;
    }
  });
  $("#venta-vaciar").addEventListener("click", () => { items = []; preciosEditados = {}; pintar(); $("#venta-cod").focus(); });
  $("#venta-confirmar").addEventListener("click", confirmar);
  $("#venta-cliente").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); confirmar(); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#venta").hidden && !document.querySelector(".previa:not([hidden])")) cerrar(); });

  document.addEventListener("stock:datos", pintar);
  document.addEventListener("stock:salir", () => { items = []; preciosEditados = {}; $("#venta").hidden = true; document.body.classList.remove("con-venta"); pintar(); });

  try { const c = localStorage.getItem(CLAVE_CANAL); if (c !== null) $("#venta-canal").value = c; } catch { /* nada */ }

  window.VENTA = { agregar, agregarCodigo, abrir };
  pintar();
})();
