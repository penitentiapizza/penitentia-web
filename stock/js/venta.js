/* =========================================================
   PENITENTIA · Venta en curso
   Un panel que se arma de a una pizza o varias (una venta = un cliente):
     - por código (se escribe o se escanea), desde el botón «Vender» de
       arriba o desde Inicio;
     - con «Vendida» en cada pizza del Stock o eligiendo varias.
   Soporta medio de pago (incluido combinado Efectivo + Transferencia),
   descuentos rápidos / packs, estado del pedido (Pendiente / Preparado /
   Entregado), fiado / pendiente de pago y repetir el último pedido del cliente.
   ========================================================= */

(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const S = window.STOCK;
  const { esc, pesos, avisar } = S;

  let items = [];           // ids de pizzas
  let precios = {};         // precio publicado por variedad (se lee al abrir)
  let preciosEditados = {}; // precio editado a mano para alguna pizza en esta venta
  let descuentoTocado = false;
  let descuentoAuto = false;
  let leyendoPrecios = null;
  const DESC_DESDE = 10;
  const DESC_PCT = 10;
  const CLAVE_CANAL = "penitentia.venta.canal";
  const CLAVE_MEDIO = "penitentia.venta.medio";

  const clave = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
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

  function totalActual() {
    const lista = items.map(pizza).filter(Boolean);
    return lista.reduce((a, p) => a + (precioDe(p) || 0), 0);
  }

  function actualizarCombinado() {
    const medio = $("#venta-medio")?.value || "Transferencia / MP";
    const box = $("#venta-combinado");
    if (!box) return;
    box.hidden = medio !== "Combinado";
    if (medio !== "Combinado") return;
    const tot = totalActual();
    const ef = Math.max(0, Math.min(tot, Math.round(Number($("#venta-efectivo").value) || 0)));
    const banco = Math.max(0, tot - ef);
    $("#venta-banco-calc").textContent = pesos(banco);
  }

  function pintarTotal() {
    const lista = items.map(pizza).filter(Boolean);
    const total = totalActual();
    const inp = $("#venta-total");
    inp.disabled = !lista.length;
    if (document.activeElement !== inp) inp.value = lista.length && total ? total : "";
    actualizarCombinado();
  }

  function aplicarTotal(tot) {
    const lista = items.map(pizza).filter(Boolean);
    if (!lista.length || !Number.isFinite(tot) || tot < lista.length) return;
    const base = Math.floor(tot / lista.length);
    let resto = tot - base * lista.length;
    for (const p of lista) {
      const u = base + (resto > 0 ? 1 : 0);
      if (resto > 0) resto--;
      preciosEditados[p.id] = u;
      const el = $("#venta-items").querySelector(`li[data-id="${p.id}"] [data-precio]`);
      if (el) el.value = u;
    }
    pintarTotal();
  }

  function aplicarDescuento({ pct = null, monto = null, esAuto = false } = {}) {
    const lista = items.map(pizza).filter(Boolean);
    if (!lista.length) return;
    if (pct === 0 || monto === 0) {
      for (const p of lista) delete preciosEditados[p.id];
      $("#venta-descuento").value = "";
      descuentoAuto = false;
      if (!esAuto) pintar();
      return;
    }
    const baseBruta = lista.reduce((a, p) => a + (precios[p.variedad] || precioDe(p) || 0), 0);
    if (baseBruta <= 0) return;
    let desc = 0;
    if (pct != null) desc = Math.round(baseBruta * (pct / 100));
    else if (monto != null) desc = Math.max(0, Math.min(baseBruta - lista.length, Math.round(monto)));
    $("#venta-descuento").value = desc || "";
    descuentoAuto = esAuto;
    const nuevoTotal = Math.max(lista.length, baseBruta - desc);
    aplicarTotal(nuevoTotal);
  }

  /* Último pedido del cliente elegido (para repetir en 1 toque) */
  let ultimoPedidoVars = [];
  function actualizarUltimoCliente() {
    const box = $("#venta-ultimo");
    if (!box) return;
    const nom = clave($("#venta-cliente").value);
    if (!nom || nom.length < 2) { box.hidden = true; ultimoPedidoVars = []; return; }
    const suyas = S.pizzas()
      .filter(p => p.estado === "vendida" && p.vendida_el && clave(p.cliente) === nom)
      .sort((a, b) => b.vendida_el.localeCompare(a.vendida_el));
    if (!suyas.length) { box.hidden = true; ultimoPedidoVars = []; return; }
    const ultimaFecha = S.fechaLocal(suyas[0].vendida_el);
    const delDia = suyas.filter(p => S.fechaLocal(p.vendida_el) === ultimaFecha);
    const conteo = new Map();
    for (const p of delDia) conteo.set(p.variedad, (conteo.get(p.variedad) || 0) + 1);
    ultimoPedidoVars = [...conteo.entries()];
    const resumen = ultimoPedidoVars.map(([v, n]) => `${n}× ${S.porId[v]?.nombre ?? v}`).join(", ");
    $("#venta-ultimo-txt").textContent = `Último (${S.fechaAR(ultimaFecha).slice(0, 5)}): ${resumen}`;
    box.hidden = false;
  }

  function repetirUltimo() {
    if (!ultimoPedidoVars.length) return;
    const disponibles = S.pizzas().filter(p => p.estado === "stock" && !items.includes(p.id))
      .sort((a, b) => a.vencimiento.localeCompare(b.vencimiento));
    const aSumar = [];
    const faltantes = [];
    for (const [v, cant] of ultimoPedidoVars) {
      const candidatas = disponibles.filter(p => p.variedad === v).slice(0, cant);
      aSumar.push(...candidatas.map(p => p.id));
      if (candidatas.length < cant) faltantes.push(`${cant - candidatas.length}× ${S.porId[v]?.nombre ?? v}`);
    }
    if (aSumar.length) agregar(aSumar, { abrirPanel: true });
    if (faltantes.length) avisar(`Sin stock suficiente de: ${faltantes.join(", ")}.`);
  }

  function pintar() {
    items = items.filter(id => vendible(pizza(id)));
    const lista = items.map(pizza);
    const n = lista.length;
    if (!descuentoTocado && Object.keys(precios).length) {
      if (n >= DESC_DESDE) aplicarDescuento({ pct: DESC_PCT, esAuto: true });
      else if (descuentoAuto) aplicarDescuento({ pct: 0, esAuto: true });
    }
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
    actualizarUltimoCliente();
    $("#venta-confirmar").disabled = !n;
    $("#venta-vaciar").hidden = !n;
  }

  async function confirmar() {
    if (!items.length) return;
    const b = $("#venta-confirmar");
    b.disabled = true; b.classList.add("cargando");
    const idsConfirmadas = [...items];
    const cliente = $("#venta-cliente").value.trim().replace(/\s+/g, " ");
    const canal = $("#venta-canal").value;
    const medioPago = $("#venta-medio").value || "Transferencia / MP";
    const estadoPedido = $("#venta-estado-pedido").value || "entregado";
    const pendientePago = Boolean($("#venta-fiado").checked);
    const descuento = Math.max(0, Math.round(Number($("#venta-descuento").value) || 0));
    const tot = totalActual();
    let efectivo = 0, transferencia = 0;
    if (!pendientePago) {
      if (medioPago === "Efectivo") efectivo = tot;
      else if (medioPago === "Combinado") {
        efectivo = Math.max(0, Math.min(tot, Math.round(Number($("#venta-efectivo").value) || 0)));
        transferencia = Math.max(0, tot - efectivo);
      } else {
        transferencia = tot;
      }
    }

    try {
      localStorage.setItem(CLAVE_CANAL, canal);
      localStorage.setItem(CLAVE_MEDIO, medioPago);
    } catch { /* nada */ }

    const ok = await S.cambiarEstado(idsConfirmadas, "vendida", { cliente, canal, preciosPorId: { ...preciosEditados } });
    b.classList.remove("cargando");
    if (ok) {
      if (window.VENTAS?.registrarMetaVenta) {
        await window.VENTAS.registrarMetaVenta(idsConfirmadas, {
          medioPago,
          efectivo,
          transferencia,
          estadoPedido,
          pendientePago,
          descuento,
          cliente,
        });
      }
      items = [];
      preciosEditados = {};
      descuentoTocado = false;
      descuentoAuto = false;
      $("#venta-cliente").value = "";
      $("#venta-descuento").value = "";
      $("#venta-efectivo").value = "";
      $("#venta-fiado").checked = false;
      $("#venta-estado-pedido").value = "entregado";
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
      actualizarCombinado();
      return;
    }
    aplicarTotal(Math.round(Number(raw)));
  });

  $("#venta-cliente").addEventListener("input", actualizarUltimoCliente);
  $("#venta-repetir").addEventListener("click", repetirUltimo);
  $("#venta-medio").addEventListener("change", actualizarCombinado);
  $("#venta-efectivo").addEventListener("input", actualizarCombinado);
  $("#venta-descuento").addEventListener("input", e => {
    descuentoTocado = true;
    const raw = e.target.value.trim();
    const m = raw === "" ? 0 : Math.round(Number(raw));
    if (Number.isFinite(m) && m >= 0) aplicarDescuento({ monto: m });
  });
  document.querySelectorAll("[data-desc-pct]").forEach(btn => {
    btn.addEventListener("click", () => {
      descuentoTocado = true;
      aplicarDescuento({ pct: Number(btn.dataset.descPct) });
    });
  });

  $("#venta-vaciar").addEventListener("click", () => {
    items = []; preciosEditados = {}; descuentoTocado = false; descuentoAuto = false;
    $("#venta-descuento").value = "";
    $("#venta-efectivo").value = "";
    $("#venta-fiado").checked = false;
    pintar();
    $("#venta-cod").focus();
  });
  $("#venta-confirmar").addEventListener("click", confirmar);
  $("#venta-cliente").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); confirmar(); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#venta").hidden && !document.querySelector(".previa:not([hidden])")) cerrar(); });

  document.addEventListener("stock:datos", pintar);
  document.addEventListener("stock:salir", () => { items = []; preciosEditados = {}; descuentoTocado = false; descuentoAuto = false; $("#venta").hidden = true; document.body.classList.remove("con-venta"); pintar(); });

  try {
    const c = localStorage.getItem(CLAVE_CANAL); if (c !== null) $("#venta-canal").value = c;
    const m = localStorage.getItem(CLAVE_MEDIO); if (m !== null && [...$("#venta-medio").options].some(o => o.value === m)) $("#venta-medio").value = m;
  } catch { /* nada */ }

  window.VENTA = { agregar, agregarCodigo, abrir };
  pintar();
})();
