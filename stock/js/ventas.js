/* =========================================================
   PENITENTIA · Ventas, Gastos, Caja, Clientes, Vencimientos y Mermas
   - Cuenta bancaria + Caja efectivo (separación por medio de pago)
   - Ventas con medio de pago, estado de pedido, fiado y aviso WhatsApp
   - Escáner de tickets/facturas (OCR en navegador con Tesseract.js)
   - Vencimientos fijos mensuales y mermas de insumos
   - Directorio de clientes con historial, teléfono/zona y saldo pendiente
   ========================================================= */

(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const S = window.STOCK;
  const D = window.DATOS;
  const { esc, pesos, fechaAR, fechaLocal, avisar } = S;
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const nombreMes = ym => { const [a, m] = ym.split("-"); return `${MESES[+m - 1][0].toUpperCase()}${MESES[+m - 1].slice(1)} ${a}`; };
  const clave = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const pesosDec = n => "$ " + Number(n).toLocaleString("es-AR", { maximumFractionDigits: 0 });
  const pesosExactos = n => {
    const v = Math.round(Number(n || 0) * 100) / 100;
    const dec = Math.abs(v - Math.trunc(v)) > 0.001 ? 2 : 0;
    return "$ " + v.toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: 2 });
  };
  const parseNumeroEs = (txt, permitirMiles = true) => {
    const s = String(txt ?? "").trim().replace(/[$\s]/g, "");
    if (!s) return NaN;
    let limpio = s;
    if (s.includes(",")) limpio = s.replace(/\./g, "").replace(",", ".");
    else if (permitirMiles && /^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) limpio = s.replace(/\./g, "");
    const n = Number(limpio);
    return Number.isFinite(n) ? n : NaN;
  };
  const CAJA_DEF = { saldo: 260349.27, desde: "2026-12-08T23:55:00.000Z" };
  const EFECTIVO_DEF = { saldo: 0, desde: "2026-12-08T23:55:00.000Z" };

  let periodo = S.hoyISO().slice(0, 7);
  let cliente = "";
  let filtroEstado = "";
  let filtroClienteDir = "";
  let editando = null;
  let editandoClienteNombre = null;
  let subTab = "resumen";
  try {
    const guardada = sessionStorage.getItem("penitentia.ventas.sub");
    if (["resumen", "ventas", "gastos", "clientes"].includes(guardada)) subTab = guardada;
  } catch { /* nada */ }
  const notificarFinanzas = () => document.dispatchEvent(new Event("stock:finanzas"));

  /* Cajas */
  let caja = { ...CAJA_DEF };
  let cajaCargada = false;
  let editandoCaja = false;

  let cajaEf = { ...EFECTIVO_DEF };
  let cajaEfCargada = false;
  let editandoEf = false;
  let pasandoEf = false;

  /* Stores sincronizados */
  let gastos = [];
  let gastosCargados = false;
  let cargandoGastos = null;

  let ventasExtra = {};
  let extraCargado = false;

  let clientesDir = [];
  let clientesCargados = false;

  let gastosFijos = [];
  let fijosCargados = false;

  let mermas = [];
  let mermasCargadas = false;

  /* Costos */
  let costosReceta = null;
  let catalogoLista = [];
  let insumosCostos = [];
  let seccionesCostos = [];
  let conceptoAuto = "";
  let cargandoCostos = null;

  async function cargarCaja(forzar = false) {
    if (cajaCargada && !forzar) return;
    if (!D?.caja?.leer) return;
    try {
      const guardada = await D.caja.leer();
      if (guardada && typeof guardada.saldo === "number") caja = guardada;
      else { caja = { ...CAJA_DEF }; D.caja.guardar(caja).catch(() => {}); }
      cajaCargada = true;
    } catch { /* queda def */ }
    if (D?.cajaEfectivo?.leer && (!cajaEfCargada || forzar)) {
      try {
        const ef = await D.cajaEfectivo.leer();
        if (ef && typeof ef.saldo === "number") cajaEf = ef;
        else cajaEf = { ...EFECTIVO_DEF };
        cajaEfCargada = true;
      } catch { /* nada */ }
    }
    notificarFinanzas();
    pintar();
  }

  async function cargarExtras(forzar = false) {
    const tareas = [];
    if (D?.ventasExtra?.leer && (!extraCargado || forzar)) {
      tareas.push(D.ventasExtra.leer().then(x => { ventasExtra = x || {}; extraCargado = true; }).catch(() => {}));
    }
    if (D?.clientes?.leer && (!clientesCargados || forzar)) {
      tareas.push(D.clientes.leer().then(x => { clientesDir = Array.isArray(x) ? x : []; clientesCargados = true; }).catch(() => {}));
    }
    if (D?.gastosFijos?.leer && (!fijosCargados || forzar)) {
      tareas.push(D.gastosFijos.leer().then(x => { gastosFijos = Array.isArray(x) ? x : []; fijosCargados = true; }).catch(() => {}));
    }
    if (D?.mermas?.leer && (!mermasCargadas || forzar)) {
      tareas.push(D.mermas.leer().then(x => { mermas = Array.isArray(x) ? x : []; mermasCargadas = true; }).catch(() => {}));
    }
    if (tareas.length) {
      await Promise.all(tareas);
      notificarFinanzas();
      pintar();
    }
  }

  async function cargarGastos(forzar = false) {
    if (cargandoGastos && !forzar) return cargandoGastos;
    if (gastosCargados && !forzar) return;
    if (!D?.gastos?.listar) return;
    cargandoGastos = (async () => {
      try {
        gastos = await D.gastos.listar();
        gastosCargados = true;
        $("#gastos-falta").hidden = true;
      } catch (err) {
        gastos = [];
        $("#gastos-falta").hidden = !err.faltaTabla;
        if (!err.faltaTabla) avisar("No se pudieron leer los gastos: " + err.message);
      } finally {
        cargandoGastos = null;
        notificarFinanzas();
        pintar();
      }
    })();
    return cargandoGastos;
  }

  async function asegurarCostos(forzar = false) {
    if (cargandoCostos && !forzar) return cargandoCostos;
    if (costosReceta !== null && !forzar) return;
    if (!window.COSTOS?.costosPorReceta) return;
    cargandoCostos = (async () => {
      try {
        const [recetas, cat, datosIns] = await Promise.all([
          window.COSTOS.costosPorReceta(),
          D?.catalogo?.listar ? D.catalogo.listar().catch(() => []) : Promise.resolve([]),
          window.COSTOS.listarInsumos ? window.COSTOS.listarInsumos().catch(() => null) : Promise.resolve(null),
        ]);
        costosReceta = recetas || {};
        catalogoLista = Array.isArray(cat) ? cat : [];
        if (datosIns) {
          insumosCostos = datosIns.insumos || [];
          seccionesCostos = datosIns.secciones || [];
          pintarSelectorInsumos();
        }
      } catch {
        costosReceta = {};
      } finally {
        cargandoCostos = null;
        pintar();
      }
    })();
    return cargandoCostos;
  }

  function pintarSelectorInsumos() {
    const sel = $("#gasto-insumo");
    if (sel) {
      const actual = sel.value;
      const tituloSec = s => (s ? s[0] + s.slice(1).toLowerCase() : "Insumos");
      const porSec = new Map();
      for (const i of insumosCostos) {
        const sec = i.seccion || "INGREDIENTES";
        if (!porSec.has(sec)) porSec.set(sec, []);
        porSec.get(sec).push(i);
      }
      let html = `<option value="">No actualizar Precios Insumos</option>`;
      for (const [sec, items] of porSec.entries()) {
        html += `<optgroup label="${esc(tituloSec(sec))}">` +
          items.map(i => `<option value="${esc(i.nombre)}">${esc(i.nombre)} (${esc(i.unidad)})</option>`).join("") +
          `</optgroup>`;
      }
      if (seccionesCostos.length || insumosCostos.length) html += `<option value="__nuevo__">+ Agregar insumo nuevo…</option>`;
      sel.innerHTML = html;
      if (actual && [...sel.options].some(o => o.value === actual)) sel.value = actual;

      const selSec = $("#gasto-insumo-seccion");
      if (selSec && seccionesCostos.length) {
        const secAct = selSec.value;
        selSec.innerHTML = seccionesCostos.map(s => `<option value="${esc(s)}">${esc(tituloSec(s))}</option>`).join("");
        if (secAct && seccionesCostos.includes(secAct)) selSec.value = secAct;
        else {
          const ing = seccionesCostos.find(s => /INGREDIENTE/i.test(s));
          if (ing) selSec.value = ing;
        }
      }
      actualizarVistaInsumo();
    }
    const dlMerma = $("#lista-insumos-merma");
    if (dlMerma) dlMerma.innerHTML = insumosCostos.map(i => `<option value="${esc(i.nombre)}"></option>`).join("");
  }

  function unidadSeleccionada() {
    const val = $("#gasto-insumo").value;
    if (val === "__nuevo__") return $("#gasto-insumo-unidad").value.trim() || "Kg";
    const ins = insumosCostos.find(x => x.nombre === val);
    return ins?.unidad || "Kg";
  }

  function actualizarVistaInsumo() {
    const sel = $("#gasto-insumo");
    if (!sel) return;
    const val = sel.value;
    const extra = $("#gasto-insumo-extra");
    const nuevo = $("#gasto-insumo-nuevo");
    const calc = $("#gasto-precio-calc");
    const btn = $("#gasto-guardar");
    extra.hidden = !val;
    nuevo.hidden = val !== "__nuevo__";
    btn.textContent = val ? "Guardar gasto y actualizar insumo" : "Guardar gasto";
    if (!val) { calc.innerHTML = ""; return; }

    const unidad = unidadSeleccionada();
    const esKg = /^kg$/i.test(unidad);
    $("#gasto-cantidad-label").textContent = esKg ? "Peso (Kg)" : `Cantidad (${unidad})`;
    $("#gasto-cantidad").placeholder = esKg ? "Ej. 2,5" : "Ej. 1";

    const monto = parseNumeroEs($("#gasto-monto").value, true);
    const cant = parseNumeroEs($("#gasto-cantidad").value, false);
    const ins = val === "__nuevo__" ? null : insumosCostos.find(x => x.nombre === val);

    if (Number.isFinite(monto) && monto > 0 && Number.isFinite(cant) && cant > 0) {
      const unit = Math.round((monto / cant) * 100) / 100;
      if (val === "__nuevo__") calc.innerHTML = `Se agregará a Precios Insumos a <b>${pesosExactos(unit)} / ${esc(unidad)}</b>`;
      else {
        const antes = ins?.precio != null ? ` <span class="gasto-precio-antes">(antes ${pesosExactos(ins.precio)})</span>` : "";
        calc.innerHTML = `Precio en Costos: <b>${pesosExactos(unit)} / ${esc(unidad)}</b>${antes}`;
      }
    } else if (ins?.precio != null) {
      calc.innerHTML = `Precio actual: <b>${pesosExactos(ins.precio)} / ${esc(unidad)}</b> · Cargá monto y ${esKg ? "peso en Kg" : "cantidad"} para actualizarlo.`;
    } else {
      calc.innerHTML = val === "__nuevo__"
        ? `Escribí el nombre en Concepto, el monto y ${esKg ? "el peso en Kg" : "la cantidad"} para agregarlo a Precios Insumos.`
        : `Cargá monto y ${esKg ? "peso en Kg" : "cantidad"} para calcular el precio por ${esc(unidad)}.`;
    }
  }

  function costoIngredientesDe(variedadId) {
    if (!costosReceta) return null;
    const entradas = Object.entries(costosReceta);
    if (!entradas.length) return null;
    const v = S.porId[variedadId];
    const cat = catalogoLista.find(x => x.id === (v?.web || variedadId))
      || catalogoLista.find(x => v && clave(x.nombre) === clave(v.nombre));
    const candidatos = [cat?.receta, cat?.nombre, v?.nombre, variedadId].filter(Boolean).map(clave);
    for (const c of candidatos) { const ex = entradas.find(([r]) => clave(r) === c); if (ex) return ex[1]; }
    for (const c of candidatos) { const pr = entradas.find(([r]) => clave(r).startsWith(c) || c.startsWith(clave(r))); if (pr) return pr[1]; }
    return null;
  }

  const vendidas = () => S.pizzas().filter(p => p.estado === "vendida" && p.vendida_el);
  const metaDe = p => ventasExtra[p.id] || {};
  const filtrarCliente = lista => lista.filter(p => !cliente || (cliente === "—" ? !p.cliente : clave(p.cliente).includes(clave(cliente))));
  const filtrarPorEstado = lista => lista.filter(p => {
    if (!filtroEstado) return true;
    const m = metaDe(p);
    if (filtroEstado === "fiado") return Boolean(m.pendientePago);
    return (m.estadoPedido || "entregado") === filtroEstado;
  });
  const delPeriodo = () => vendidas().filter(p => !periodo || fechaLocal(p.vendida_el).startsWith(periodo));
  const visibles = () => filtrarPorEstado(filtrarCliente(delPeriodo())).sort((a, b) => b.vendida_el.localeCompare(a.vendida_el));
  const gastosDelPeriodo = () => gastos.filter(g => !periodo || String(g.fecha || "").startsWith(periodo));

  /* ---------- Saldos: Cuenta Bancaria vs Caja Efectivo ---------- */
  function repartoVenta(p) {
    const m = metaDe(p);
    const pr = Number(p.precio_venta || 0);
    if (m.pendientePago) return { banco: 0, efectivo: 0 };
    if (typeof m.efectivo === "number" || typeof m.transferencia === "number") {
      return { banco: Number(m.transferencia || 0), efectivo: Number(m.efectivo || 0) };
    }
    if (m.medioPago === "Efectivo") return { banco: 0, efectivo: pr };
    return { banco: pr, efectivo: 0 };
  }

  function saldoActualCaja() {
    const desde = caja.desde || CAJA_DEF.desde;
    const ventasDespues = vendidas()
      .filter(p => p.vendida_el && p.vendida_el > desde)
      .reduce((a, p) => a + repartoVenta(p).banco, 0);
    const gastosDespues = gastos
      .filter(g => g.creado_el && g.creado_el > desde)
      .reduce((a, g) => a + Number(g.monto || 0), 0);
    return {
      actual: Math.round((Number(caja.saldo || 0) + ventasDespues - gastosDespues) * 100) / 100,
      ventasDespues,
      gastosDespues,
      fechaCorte: fechaAR(fechaLocal(desde)).slice(0, 5),
    };
  }

  function saldoActualEfectivo() {
    const desde = cajaEf.desde || EFECTIVO_DEF.desde;
    const efDespues = vendidas()
      .filter(p => p.vendida_el && p.vendida_el > desde)
      .reduce((a, p) => a + repartoVenta(p).efectivo, 0);
    return {
      actual: Math.round((Number(cajaEf.saldo || 0) + efDespues) * 100) / 100,
      efDespues,
      fechaCorte: fechaAR(fechaLocal(desde)).slice(0, 5),
    };
  }

  /* ---------- Registro de metadata al confirmar venta ---------- */
  async function registrarMetaVenta(ids, meta) {
    if (!ids.length) return;
    if (!extraCargado) await cargarExtras();
    const pizzasVendidas = ids.map(id => S.pizzas().find(p => p.id === id)).filter(Boolean);
    const total = pizzasVendidas.reduce((a, p) => a + Number(p.precio_venta || 0), 0);
    let efRest = Number(meta.efectivo || 0);
    let trRest = Number(meta.transferencia || 0);

    for (let i = 0; i < pizzasVendidas.length; i++) {
      const p = pizzasVendidas[i];
      const pr = Number(p.precio_venta || 0);
      let ef = 0, tr = 0;
      if (!meta.pendientePago) {
        if (meta.medioPago === "Efectivo") { ef = pr; }
        else if (meta.medioPago === "Combinado") {
          const ratio = total > 0 ? pr / total : 1 / pizzasVendidas.length;
          ef = i === pizzasVendidas.length - 1 ? efRest : Math.min(pr, Math.round(meta.efectivo * ratio));
          efRest = Math.max(0, efRest - ef);
          tr = Math.max(0, pr - ef);
          trRest = Math.max(0, trRest - tr);
        } else { tr = pr; }
      }
      ventasExtra[p.id] = {
        medioPago: meta.medioPago || "Transferencia / MP",
        efectivo: ef,
        transferencia: tr,
        estadoPedido: meta.estadoPedido || "entregado",
        pendientePago: Boolean(meta.pendientePago),
        descuento: i === 0 ? (meta.descuento || 0) : 0,
      };
    }

    if (meta.cliente) {
      const existe = clientesDir.some(c => clave(c.nombre) === clave(meta.cliente));
      if (!existe) clientesDir.push({ nombre: meta.cliente, telefono: "", direccion: "", nota: "" });
    }

    try {
      await Promise.all([
        D?.ventasExtra?.guardar ? D.ventasExtra.guardar(ventasExtra) : Promise.resolve(),
        meta.cliente && D?.clientes?.guardar ? D.clientes.guardar(clientesDir) : Promise.resolve(),
      ]);
    } catch { /* se reintenta */ }
    notificarFinanzas();
    pintar();
  }

  function pintarPeriodos() {
    const sel = $("#ventas-periodo");
    const meses = [...new Set([
      S.hoyISO().slice(0, 7),
      ...vendidas().map(p => fechaLocal(p.vendida_el).slice(0, 7)),
      ...gastos.map(g => String(g.fecha || "").slice(0, 7)).filter(Boolean),
    ])].sort().reverse();
    sel.innerHTML = meses.map(ym => `<option value="${ym}">${nombreMes(ym)}</option>`).join("") + `<option value="">Todo</option>`;
    sel.value = periodo;
  }

  function corte(lista, llave, nombre) {
    const g = new Map();
    for (const p of lista) { const k = llave(p); const x = g.get(k) || { n: 0, total: 0 }; x.n++; x.total += p.precio_venta || 0; g.set(k, x); }
    return [...g.entries()].sort((a, b) => b[1].n - a[1].n || b[1].total - a[1].total).map(([k, x]) => ({ k, nombre: nombre(k), ...x }));
  }

  function pintarBalance(listaVentas, listaGastos) {
    const el = $("#ventas-balance");
    const ingresos = listaVentas.reduce((a, p) => a + (p.precio_venta || 0), 0);
    const totalGastos = listaGastos.reduce((a, g) => a + Number(g.monto || 0), 0);
    const etqPeriodo = periodo ? nombreMes(periodo) : "Total acumulado";
    const subIng = listaVentas.length
      ? `${listaVentas.length} unidad${listaVentas.length > 1 ? "es" : ""}${cliente ? " (filtrado)" : ""}`
      : "Sin ventas";
    const subGas = listaGastos.length ? `${listaGastos.length} gasto${listaGastos.length > 1 ? "s" : ""}` : "Sin gastos cargados";
    const c = saldoActualCaja();
    const ef = saldoActualEfectivo();
    const movTxt = (c.ventasDespues || c.gastosDespues)
      ? ` · + ${pesosExactos(c.ventasDespues)} transf. · − ${pesosExactos(c.gastosDespues)} gastos`
      : " · sin movimientos nuevos";
    const formCaja = editandoCaja ? `
      <form class="caja-form" id="caja-form">
        <input id="caja-input" type="text" inputmode="decimal" value="${String(c.actual).replace(".", ",")}" aria-label="Nuevo saldo real de la cuenta" required>
        <button type="submit">Guardar</button>
        <button type="button" class="caja-cancelar" data-caja-cancelar>✕</button>
      </form>` : "";
    const formEf = editandoEf ? `
      <form class="caja-form" id="ef-form">
        <input id="ef-input" type="text" inputmode="decimal" value="${String(ef.actual).replace(".", ",")}" aria-label="Nuevo saldo de caja efectivo" required>
        <button type="submit">Guardar</button>
        <button type="button" class="caja-cancelar" data-ef-cancelar>✕</button>
      </form>` : (pasandoEf ? `
      <form class="caja-form" id="ef-pasar-form">
        <input id="ef-pasar-input" type="text" inputmode="decimal" value="${String(ef.actual).replace(".", ",")}" aria-label="Monto a pasar al banco" required>
        <button type="submit">Pasar a banco</button>
        <button type="button" class="caja-cancelar" data-ef-cancelar>✕</button>
      </form>` : "");

    const cardCaja = `<div class="resumen__item resumen__item--fijo resumen__item--caja">
      <div class="caja-cab">
        <span class="resumen__num">${(c.actual < 0 ? "−" : "") + pesosExactos(Math.abs(c.actual))}</span>
        ${editandoCaja ? "" : `<button type="button" class="caja-btn" data-caja-editar>Ajustar</button>`}
      </div>
      <span class="resumen__nombre">Cuenta bancaria</span>
      <span class="resumen__sub">Inicial ${pesosExactos(caja.saldo)} (${c.fechaCorte})${movTxt}</span>
      ${formCaja}
    </div>`;

    const cardEf = `<div class="resumen__item resumen__item--fijo resumen__item--ef">
      <div class="caja-cab">
        <span class="resumen__num">${(ef.actual < 0 ? "−" : "") + pesosExactos(Math.abs(ef.actual))}</span>
        ${editandoEf || pasandoEf ? "" : `<span class="caja-btns">
          ${ef.actual > 0 ? `<button type="button" class="caja-btn caja-btn--oscuro" data-ef-pasar title="Depositar efectivo en el banco">A banco</button>` : ""}
          <button type="button" class="caja-btn caja-btn--oscuro" data-ef-editar>Ajustar</button>
        </span>`}
      </div>
      <span class="resumen__nombre">Caja efectivo</span>
      <span class="resumen__sub">${ef.efDespues ? `+ ${pesosExactos(ef.efDespues)} ventas en efectivo` : "Ventas en efectivo del turno"}</span>
      ${formEf}
    </div>`;

    const card = (num, titulo, sub) => `<div class="resumen__item resumen__item--fijo">
      <span class="resumen__num">${num}</span>
      <span class="resumen__nombre">${titulo}</span>
      <span class="resumen__sub">${sub}</span>
    </div>`;

    el.innerHTML = cardCaja + cardEf + card(pesosDec(ingresos), `Ingresos · ${etqPeriodo}`, subIng) + card(pesosDec(totalGastos), `Gastos · ${etqPeriodo}`, subGas);
    const inpCaja = $("#caja-input"); if (inpCaja) { inpCaja.focus(); inpCaja.select(); }
    const inpEf = $("#ef-input") || $("#ef-pasar-input"); if (inpEf) { inpEf.focus(); inpEf.select(); }
  }

  function pintarMensual() {
    const tbody = $("#ventas-mensual"), tfoot = $("#ventas-mensual-total"), nota = $("#ventas-mensual-nota");
    const todasVentas = filtrarCliente(vendidas());
    const porMes = new Map();
    const asegurar = ym => { if (!porMes.has(ym)) porMes.set(ym, { n: 0, ingresos: 0, gastos: 0, ingTeo: 0 }); return porMes.get(ym); };
    for (const p of todasVentas) {
      const ym = fechaLocal(p.vendida_el).slice(0, 7);
      const m = asegurar(ym); m.n++; m.ingresos += p.precio_venta || 0;
      const c = costoIngredientesDe(p.variedad); if (typeof c === "number") m.ingTeo += c;
    }
    if (!cliente) for (const g of gastos) { const ym = String(g.fecha || "").slice(0, 7); if (ym) asegurar(ym).gastos += Number(g.monto || 0); }
    if (!porMes.size) { tbody.innerHTML = `<tr><td colspan="4" class="tenue">Sin ventas ni gastos registrados</td></tr>`; tfoot.innerHTML = ""; nota.textContent = ""; return; }
    const meses = [...porMes.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    let totN = 0, totIng = 0, totGas = 0, totTeo = 0;
    tbody.innerHTML = meses.map(([ym, m]) => {
      totN += m.n; totIng += m.ingresos; totGas += m.gastos; totTeo += m.ingTeo;
      return `<tr${periodo === ym ? ' class="elegida"' : ""}>
        <td><button type="button" class="fila-link" data-mes="${ym}" aria-pressed="${periodo === ym}">${nombreMes(ym)}</button></td>
        <td class="num">${m.n}</td><td class="num">${pesosDec(m.ingresos)}</td>
        <td class="num">${m.gastos ? pesosDec(m.gastos) : `<span class="tenue">$ 0</span>`}</td>
      </tr>`;
    }).join("");
    tfoot.innerHTML = `<tr><td>Total</td><td class="num">${totN}</td><td class="num">${pesosDec(totIng)}</td><td class="num">${pesosDec(totGas)}</td></tr>`;
    const teoMes = periodo && porMes.has(periodo) ? porMes.get(periodo).ingTeo : totTeo;
    if (cliente) nota.textContent = "Con filtro de cliente sólo se muestran sus ventas (los gastos son del mes completo).";
    else if (costosReceta && teoMes > 0) nota.textContent = `Totales por separado · Ref. costo teórico por recetas: ${pesosDec(Math.round(teoMes))}.`;
    else nota.textContent = "Ingresos y gastos registrados por separado.";
  }

  function pintarGastos() {
    const lista = gastosDelPeriodo();
    $("#gastos-titulo").textContent = periodo ? `Gastos de ${nombreMes(periodo).toLowerCase()}` : "Todos los gastos";
    const porCat = new Map();
    for (const g of lista) { const cat = g.categoria || "Otros"; porCat.set(cat, (porCat.get(cat) || 0) + Number(g.monto || 0)); }
    $("#gastos-cats").innerHTML = [...porCat.entries()].sort((a, b) => b[1] - a[1])
      .map(([cat, total]) => `<span class="gastos-cat">${esc(cat)} <b>${pesosDec(total)}</b></span>`).join("");
    $("#gastos-filas").innerHTML = lista.map(g => `<tr data-id="${g.id}">
      <td class="col-fecha">${fechaAR(g.fecha)}</td>
      <td class="col-concepto"><b>${esc(g.concepto)}</b><span class="gasto__meta"><span class="gasto__cat">${esc(g.categoria || "Otros")}</span>${g.nota ? esc(g.nota) : ""}</span></td>
      <td class="num col-monto">${pesosDec(g.monto)}</td>
      <td class="col-acc"><button type="button" class="btn-icono" data-gasto-borrar aria-label="Borrar gasto ${esc(g.concepto)}" title="Borrar gasto"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg></button></td>
    </tr>`).join("");
    $("#gastos-vacio").hidden = lista.length > 0;
    pintarFijos();
    pintarMermas();
  }

  function pintarFijos() {
    const ul = $("#fijos-lista"), res = $("#fijos-resumen");
    if (!ul) return;
    const mesAct = S.hoyISO().slice(0, 7);
    const diaHoy = Number(S.hoyISO().slice(8, 10));
    const pendientes = gastosFijos.filter(f => f.ultimoMesPago !== mesAct).length;
    if (res) res.textContent = gastosFijos.length ? (pendientes ? `${pendientes} pendiente${pendientes > 1 ? "s" : ""} este mes` : "Todo pago este mes") : "Sin vencimientos cargados";
    ul.innerHTML = gastosFijos.slice().sort((a, b) => a.dia - b.dia).map(f => {
      const pagado = f.ultimoMesPago === mesAct;
      const vencido = !pagado && diaHoy > f.dia;
      const est = pagado ? `<span class="estado estado--stock">Pagado</span>`
        : vencido ? `<span class="estado estado--vencida">Vencido (día ${f.dia})</span>`
        : `<span class="estado estado--pronto">Vence día ${f.dia}</span>`;
      return `<li class="fijo-item" data-id="${esc(f.id)}">
        <div class="fijo-item__info"><b>${esc(f.concepto)}</b><span>${pesosDec(f.monto)} · ${est}</span></div>
        <div class="fijo-item__acc">
          ${pagado ? "" : `<button type="button" class="btn-fila" data-fijo-pagar>Pagar y cargar</button>`}
          <button type="button" class="btn-icono btn-icono--chico" data-fijo-borrar title="Quitar" aria-label="Quitar ${esc(f.concepto)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </div>
      </li>`;
    }).join("") || `<li class="tenue">Cargá tus gastos fijos mensuales (alquiler, luz, gas, etc.) para tener recordatorio.</li>`;
  }

  function pintarMermas() {
    const ul = $("#mermas-lista"), res = $("#mermas-resumen");
    if (!ul) return;
    const delMes = mermas.filter(m => !periodo || String(m.fecha || "").startsWith(periodo));
    const totalPerdida = delMes.reduce((a, m) => a + Number(m.costo || 0), 0);
    if (res) res.textContent = delMes.length ? `${delMes.length} registro${delMes.length > 1 ? "s" : ""}${totalPerdida ? ` · ${pesosDec(totalPerdida)}` : ""}` : "Sin mermas";
    ul.innerHTML = delMes.slice(0, 15).map(m => `<li class="fijo-item" data-id="${esc(m.id)}">
      <div class="fijo-item__info"><b>${esc(m.insumo)} · ${m.cantidad} ${esc(m.unidad || "Kg")}</b><span>${fechaAR(m.fecha)}${m.motivo ? ` · ${esc(m.motivo)}` : ""}${m.costo ? ` · ${pesosDec(m.costo)}` : ""}</span></div>
      <button type="button" class="btn-icono btn-icono--chico" data-merma-borrar title="Borrar" aria-label="Borrar merma"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </li>`).join("") || `<li class="tenue">No hay mermas registradas en este período.</li>`;
  }

  /* ---------- Directorio de Clientes ---------- */
  function resumenClientes() {
    const mapa = new Map();
    const asegurar = nom => {
      const k = clave(nom);
      if (!mapa.has(k)) mapa.set(k, { nombre: nom, telefono: "", direccion: "", nota: "", pedidos: 0, total: 0, deuda: 0, deudaIds: [], ultimo: null, ultimoItems: [] });
      return mapa.get(k);
    };
    for (const c of clientesDir) {
      if (!c?.nombre) continue;
      const item = asegurar(c.nombre);
      item.telefono = c.telefono || item.telefono;
      item.direccion = c.direccion || item.direccion;
      item.nota = c.nota || item.nota;
    }
    const todas = vendidas().sort((a, b) => b.vendida_el.localeCompare(a.vendida_el));
    for (const p of todas) {
      if (!p.cliente) continue;
      const item = asegurar(p.cliente);
      item.pedidos++;
      item.total += Number(p.precio_venta || 0);
      const m = metaDe(p);
      if (m.pendientePago) { item.deuda += Number(p.precio_venta || 0); item.deudaIds.push(p.id); }
      const f = fechaLocal(p.vendida_el);
      if (!item.ultimo) { item.ultimo = f; item.ultimoItems = [p]; }
      else if (item.ultimo === f) item.ultimoItems.push(p);
    }
    return [...mapa.values()].sort((a, b) => b.deuda - a.deuda || b.pedidos - a.pedidos || a.nombre.localeCompare(b.nombre, "es"));
  }

  function pintarClientes() {
    const grid = $("#clientes-lista"), vacio = $("#clientes-vacio");
    if (!grid) return;
    const lista = resumenClientes();
    const bCli = $("#num-tab-clientes");
    const conDeuda = lista.filter(c => c.deuda > 0).length;
    if (bCli) { bCli.textContent = conDeuda || lista.length; bCli.hidden = !lista.length; }
    const q = clave(filtroClienteDir);
    const vis = lista.filter(c => !q || clave(c.nombre).includes(q) || clave(c.telefono).includes(q) || clave(c.direccion).includes(q));
    vacio.hidden = vis.length > 0;
    grid.innerHTML = vis.map(c => {
      const telLimpio = String(c.telefono || "").replace(/\D/g, "");
      const wa = telLimpio ? `https://wa.me/${telLimpio.startsWith("54") ? telLimpio : "549" + telLimpio}` : "";
      const ultTxt = c.ultimo ? `${fechaAR(c.ultimo).slice(0, 5)} · ${c.ultimoItems.length} u.` : "Sin pedidos";
      return `<article class="cliente-card${c.deuda > 0 ? " cliente-card--deuda" : ""}" data-nombre="${esc(c.nombre)}">
        <div class="cliente-card__cab">
          <h4>${esc(c.nombre)}</h4>
          ${c.deuda > 0 ? `<span class="estado estado--vencida">Debe ${pesosDec(c.deuda)}</span>` : `<span class="tenue">${c.pedidos} u.</span>`}
        </div>
        <p class="cliente-card__meta">
          ${c.telefono ? `<span>📞 ${wa ? `<a href="${wa}" target="_blank" rel="noopener">${esc(c.telefono)}</a>` : esc(c.telefono)}</span>` : ""}
          ${c.direccion ? `<span>📍 ${esc(c.direccion)}</span>` : ""}
          <span>Último: ${ultTxt}${c.total ? ` · Total ${pesosDec(c.total)}` : ""}</span>
          ${c.nota ? `<span class="tenue">${esc(c.nota)}</span>` : ""}
        </p>
        <div class="cliente-card__acc">
          ${c.deuda > 0 ? `<button type="button" class="btn-fila" data-cli-cobrar>Cobrar deuda</button>` : ""}
          <button type="button" class="btn-fila btn-fila--suave" data-cli-ventas>Ver ventas</button>
          <button type="button" class="btn-fila btn-fila--suave" data-cli-editar>Editar</button>
        </div>
      </article>`;
    }).join("");
  }

  function aplicarSubTab() {
    $$("[data-ventas-tab]").forEach(b => {
      const activa = b.dataset.ventasTab === subTab;
      b.setAttribute("aria-selected", String(activa));
      b.setAttribute("aria-pressed", String(activa));
    });
    for (const k of ["resumen", "ventas", "gastos", "clientes"]) {
      const p = $(`#ventas-panel-${k}`);
      if (p) p.hidden = k !== subTab;
    }
  }

  function irSub(tab, { enfocarGasto = false } = {}) {
    if (!["resumen", "ventas", "gastos", "clientes"].includes(tab)) tab = "resumen";
    subTab = tab;
    try { sessionStorage.setItem("penitentia.ventas.sub", subTab); } catch { /* nada */ }
    aplicarSubTab();
    if (enfocarGasto && tab === "gastos") setTimeout(() => ($("#gasto-insumo") || $("#gasto-concepto"))?.focus(), 60);
  }

  function estadoPedidoBadge(p) {
    const m = metaDe(p);
    const est = m.estadoPedido || "entregado";
    const mapa = {
      pendiente: { cls: "estado--pronto", txt: "Pendiente", sig: "preparado" },
      preparado: { cls: "estado--revision", txt: "Preparado", sig: "entregado" },
      entregado: { cls: "estado--stock", txt: "Entregado", sig: "pendiente" },
    };
    const info = mapa[est] || mapa.entregado;
    const debe = m.pendientePago ? `<button type="button" class="estado estado--vencida estado--btn" data-accion="cobrar" title="Marcar como cobrada">Debe</button>` : "";
    return `<button type="button" class="estado ${info.cls} estado--btn" data-accion="estado" title="Tocar para cambiar estado">${info.txt}</button>${debe}`;
  }

  function enlaceWaVenta(p) {
    const cli = p.cliente ? clientesDir.find(c => clave(c.nombre) === clave(p.cliente)) : null;
    const tel = cli?.telefono ? cli.telefono.replace(/\D/g, "") : "";
    const num = tel ? (tel.startsWith("54") ? tel : "549" + tel) : "";
    const nom = p.cliente ? ` ${p.cliente}` : "";
    const varNom = S.porId[p.variedad]?.nombre ?? p.variedad;
    const est = metaDe(p).estadoPedido || "entregado";
    const msg = est === "preparado"
      ? `¡Hola${nom}! Tu pedido de Penitentia (${varNom}) ya está listo para retirar o coordinar el envío.`
      : `¡Hola${nom}! Gracias por tu compra en Penitentia (${varNom}${p.precio_venta ? ` · ${pesosDec(p.precio_venta)}` : ""}). ¡Que la disfrutes crocante!`;
    return `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
  }

  function pintar() {
    if ($("#ventas").hidden) return;
    if (!cajaCargada) cargarCaja();
    if (!gastosCargados && !cargandoGastos) cargarGastos();
    if (!extraCargado) cargarExtras();
    if (costosReceta === null && !cargandoCostos) asegurarCostos();
    aplicarSubTab();
    pintarPeriodos();
    $("#ventas-falta").hidden = !S.faltan().includes("cliente");
    const base = delPeriodo();
    const lista = visibles();
    const listaGastos = gastosDelPeriodo();

    const bVentas = $("#num-tab-ventas"); if (bVentas) { bVentas.textContent = lista.length; bVentas.hidden = !lista.length; }
    const bGastos = $("#num-tab-gastos"); if (bGastos) { bGastos.textContent = listaGastos.length; bGastos.hidden = !listaGastos.length; }

    pintarBalance(lista, listaGastos);

    const cobrado = lista.reduce((a, p) => a + (p.precio_venta || 0), 0);
    const sinPrecio = lista.filter(p => !p.precio_venta).length;
    const nClientes = new Set(lista.map(p => p.cliente).filter(Boolean)).size;
    $("#ventas-total").innerHTML = lista.length
      ? `<b>${lista.length}</b> unidad${lista.length > 1 ? "es" : ""} vendida${lista.length > 1 ? "s" : ""}${cobrado ? ` · <b>${pesos(cobrado)}</b>` : ""}${nClientes ? ` · ${nClientes} cliente${nClientes > 1 ? "s" : ""}` : ""}${sinPrecio ? ` <span class="tenue">(${sinPrecio} sin precio)</span>` : ""}`
      : "";

    pintarMensual();
    pintarGastos();
    pintarClientes();

    const fila = (nombre, x, attrs = "") => `<tr${attrs}><td>${nombre}</td><td class="num">${x.n}</td><td class="num">${x.total ? pesos(x.total) : ""}</td></tr>`;
    $("#ventas-variedad").innerHTML = corte(lista, p => p.variedad, k => esc(S.porId[k]?.nombre ?? k)).map(x => fila(x.nombre, x)).join("") || `<tr><td class="tenue">Sin ventas</td></tr>`;
    $("#ventas-clientes").innerHTML = corte(base, p => p.cliente || "—", k => (k === "—" ? "Sin indicar" : esc(k))).slice(0, 12)
      .map(x => fila(`<button type="button" class="fila-link" data-cliente="${esc(x.k)}" aria-pressed="${cliente === x.k}">${x.nombre}</button>`, x, cliente === x.k ? ' class="elegida"' : "")).join("") || `<tr><td class="tenue">Sin ventas</td></tr>`;

    $("#ventas-filas").innerHTML = lista.map(p => {
      const v = S.porId[p.variedad];
      const m = metaDe(p);
      const pagoTxt = m.medioPago || "Transferencia / MP";
      const celdaCliente = editando === p.id
        ? `<input class="ventas__editar" list="lista-clientes" value="${esc(p.cliente || "")}" maxlength="80" aria-label="Cliente de ${p.codigo}" data-editar>`
        : `${p.cliente ? `<b>${esc(p.cliente)}</b>` : `<span class="tenue">Sin indicar</span>`}
           <button type="button" class="btn-icono btn-icono--chico" data-accion="cliente" aria-label="Cambiar el cliente de ${p.codigo}" title="Cambiar cliente">
             <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>
           </button>`;
      return `<tr data-id="${p.id}">
        <td class="col-fecha">${fechaAR(fechaLocal(p.vendida_el))}</td>
        <td class="col-pizza"><b>${esc(v?.nombre ?? p.variedad)}</b> <span class="tenue">${p.codigo}</span></td>
        <td class="col-cliente">${celdaCliente}</td>
        <td class="col-canal">${p.canal ? esc(p.canal) : `<span class="tenue">—</span>`}<span class="venta-pago-tag">${esc(pagoTxt)}</span></td>
        <td class="col-estado">${estadoPedidoBadge(p)}</td>
        <td class="num col-precio">${p.precio_venta ? pesos(p.precio_venta) : `<span class="tenue">—</span>`}</td>
        <td class="col-acc">
          <a class="btn-icono btn-icono--chico" href="${enlaceWaVenta(p)}" target="_blank" rel="noopener" title="Avisar por WhatsApp" aria-label="WhatsApp a ${esc(p.cliente || "cliente")}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20l1.2-4.8A8.5 8.5 0 1 1 21 11.5z"/></svg>
          </a>
          <button type="button" class="btn-fila btn-fila--suave" data-accion="anular" title="La unidad vuelve al freezer">Anular</button>
        </td>
      </tr>`;
    }).join("");

    const vacio = $("#ventas-vacio");
    vacio.hidden = lista.length > 0;
    if (!lista.length) vacio.innerHTML = cliente
      ? `<p>No hay ventas a «${esc(cliente === "—" ? "Sin indicar" : cliente)}» en este período.</p><button type="button" class="btn-texto" data-ver-todos>Ver todos los clientes</button>`
      : `<p>No hay ventas ${periodo ? "en " + nombreMes(periodo).toLowerCase() : "todavía"}.</p><button type="button" class="btn btn--azul" data-vender>Vender una pizza</button>`;
    const inp = $("#ventas-filas [data-editar]");
    if (inp) { inp.focus(); inp.select(); }
  }

  async function guardarCliente(id, valor) {
    editando = null;
    const nuevo = valor.trim().replace(/\s+/g, " ");
    const p = S.pizzas().find(x => x.id === id);
    if (!p || (p.cliente || "") === nuevo) return pintar();
    try { await S.cambiarCliente(id, nuevo); avisar(nuevo ? `${p.codigo}: vendida a ${nuevo}.` : `${p.codigo}: sin cliente.`); }
    catch (e) { avisar("No se guardó el cliente: " + e.message); pintar(); }
  }

  /* ---------- Escáner de tickets / facturas (OCR en navegador) ---------- */
  function cargarTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return new Promise((ok, mal) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      s.onload = () => ok(window.Tesseract);
      s.onerror = () => mal(new Error("No se pudo cargar el lector de tickets."));
      document.head.appendChild(s);
    });
  }

  function parsearTicket(texto) {
    const lineas = String(texto || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const todo = lineas.join("\n");

    // 1. Fecha (DD/MM/YYYY o DD/MM/YY o DD-MM-YYYY)
    let fecha = null;
    const mFecha = todo.match(/\b(\d{2})[\/\-](\d{2})[\/\-](20\d{2}|\d{2})\b/);
    if (mFecha) {
      const yy = mFecha[3].length === 2 ? "20" + mFecha[3] : mFecha[3];
      const cand = `${yy}-${mFecha[2]}-${mFecha[1]}`;
      if (!Number.isNaN(Date.parse(cand))) fecha = cand;
    }

    // 2. Monto total (priorizar línea con TOTAL / IMPORTE / A PAGAR)
    let monto = null;
    const extraerMontos = s => [...s.matchAll(/\$?\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})|\d{3,6})/g)]
      .map(m => parseNumeroEs(m[1], true)).filter(n => Number.isFinite(n) && n >= 100 && n < 50000000);
    for (const l of lineas) {
      if (/\b(total|importe|pagar|subtotal)\b/i.test(l) && !/subtotal/i.test(l)) {
        const nums = extraerMontos(l);
        if (nums.length) monto = Math.max(...nums);
      }
    }
    if (!monto) {
      const todos = extraerMontos(todo);
      if (todos.length) monto = Math.max(...todos);
    }

    // 3. Peso / Kg
    let cantidad = null;
    const mKg = todo.match(/(\d+(?:[.,]\d{1,3})?)\s*(?:kg|kilo|kilos)\b/i);
    if (mKg) cantidad = parseNumeroEs(mKg[1], false);

    // 4. Match con Precios Insumos
    let insumo = null;
    const todoCl = clave(todo);
    for (const i of insumosCostos) {
      const palabras = clave(i.nombre).split(/\s+/).filter(w => w.length >= 4);
      if (palabras.some(w => todoCl.includes(w))) { insumo = i.nombre; break; }
    }

    // 5. Comercio / concepto (primera línea legible)
    const comercio = lineas.find(l => l.length >= 4 && !/^\d+$/.test(l) && !/cuit|fecha|ticket|factura/i.test(l)) || "";
    return { fecha, monto, cantidad, insumo, comercio };
  }

  async function procesarFotoTicket(archivo) {
    const estado = $("#gasto-ocr-estado");
    const btn = $("#gasto-escanear");
    if (!archivo || !estado) return;
    estado.hidden = false;
    estado.textContent = "Leyendo ticket con OCR…";
    btn.disabled = true;
    try {
      await asegurarCostos();
      const T = await cargarTesseract();
      const res = await T.recognize(archivo, "spa+eng", {
        logger: m => { if (m.status === "recognizing text") estado.textContent = `Leyendo ticket (${Math.round((m.progress || 0) * 100)}%)…`; },
      });
      const parsed = parsearTicket(res?.data?.text || "");
      if (parsed.fecha) $("#gasto-fecha").value = parsed.fecha;
      if (parsed.monto) $("#gasto-monto").value = String(parsed.monto).replace(".", ",");
      if (parsed.insumo) {
        $("#gasto-insumo").value = parsed.insumo;
        $("#gasto-concepto").value = parsed.insumo;
        conceptoAuto = parsed.insumo;
      } else if (parsed.comercio && !$("#gasto-concepto").value.trim()) {
        $("#gasto-concepto").value = parsed.comercio.slice(0, 60);
      }
      if (parsed.cantidad) $("#gasto-cantidad").value = String(parsed.cantidad).replace(".", ",");
      if (parsed.comercio) $("#gasto-nota").value = `Ticket: ${parsed.comercio.slice(0, 60)}`;
      actualizarVistaInsumo();
      const resumen = [
        parsed.monto ? pesosExactos(parsed.monto) : null,
        parsed.fecha ? fechaAR(parsed.fecha) : null,
        parsed.insumo ? `Insumo: ${parsed.insumo}` : null,
      ].filter(Boolean).join(" · ");
      estado.textContent = resumen ? `Detectado: ${resumen}. Revisá y tocá Guardar.` : "No se detectaron datos claros; completá los campos manualmente.";
    } catch (err) {
      estado.textContent = "No se pudo leer la imagen: " + err.message;
    } finally {
      btn.disabled = false;
      $("#gasto-foto").value = "";
    }
  }

  /* ---------- Eventos: Cajas (Banco + Efectivo) ---------- */
  $("#ventas-balance").addEventListener("click", e => {
    if (e.target.closest("[data-caja-editar]")) { editandoCaja = true; pintar(); }
    if (e.target.closest("[data-caja-cancelar]")) { editandoCaja = false; pintar(); }
    if (e.target.closest("[data-ef-editar]")) { editandoEf = true; pasandoEf = false; pintar(); }
    if (e.target.closest("[data-ef-pasar]")) { pasandoEf = true; editandoEf = false; pintar(); }
    if (e.target.closest("[data-ef-cancelar]")) { editandoEf = false; pasandoEf = false; pintar(); }
  });
  $("#ventas-balance").addEventListener("submit", async e => {
    if (e.target.matches("#caja-form")) {
      e.preventDefault();
      const monto = Math.round(parseNumeroEs($("#caja-input").value, true) * 100) / 100;
      if (!Number.isFinite(monto)) { avisar("Escribí un saldo válido."); return; }
      const nueva = { saldo: monto, desde: new Date().toISOString() };
      try {
        await D.caja.guardar(nueva); caja = nueva; editandoCaja = false;
        notificarFinanzas(); pintar(); avisar(`Cuenta bancaria actualizada a ${pesosExactos(monto)}.`);
      } catch (err) { avisar("No se pudo guardar: " + err.message); }
    } else if (e.target.matches("#ef-form")) {
      e.preventDefault();
      const monto = Math.round(parseNumeroEs($("#ef-input").value, true) * 100) / 100;
      if (!Number.isFinite(monto)) { avisar("Escribí un monto válido."); return; }
      const nueva = { saldo: monto, desde: new Date().toISOString() };
      try {
        await D.cajaEfectivo.guardar(nueva); cajaEf = nueva; editandoEf = false;
        notificarFinanzas(); pintar(); avisar(`Caja efectivo actualizada a ${pesosExactos(monto)}.`);
      } catch (err) { avisar("No se pudo guardar: " + err.message); }
    } else if (e.target.matches("#ef-pasar-form")) {
      e.preventDefault();
      const monto = Math.round(parseNumeroEs($("#ef-pasar-input").value, true) * 100) / 100;
      const efAct = saldoActualEfectivo().actual;
      const bancoAct = saldoActualCaja().actual;
      if (!Number.isFinite(monto) || monto <= 0 || monto > efAct) { avisar("Indicá un monto válido disponible en efectivo."); return; }
      const ahora = new Date().toISOString();
      const nuevaEf = { saldo: Math.round((efAct - monto) * 100) / 100, desde: ahora };
      const nuevaBanco = { saldo: Math.round((bancoAct + monto) * 100) / 100, desde: ahora };
      try {
        await Promise.all([D.cajaEfectivo.guardar(nuevaEf), D.caja.guardar(nuevaBanco)]);
        cajaEf = nuevaEf; caja = nuevaBanco; pasandoEf = false;
        notificarFinanzas(); pintar(); avisar(`Pasaste ${pesosExactos(monto)} de Efectivo a Cuenta bancaria.`);
      } catch (err) { avisar("No se pudo registrar el pase: " + err.message); }
    }
  });

  /* ---------- Eventos: Gastos + OCR + Fijos + Mermas ---------- */
  $("#gasto-escanear").addEventListener("click", () => $("#gasto-foto").click());
  $("#gasto-foto").addEventListener("change", e => { const f = e.target.files?.[0]; if (f) procesarFotoTicket(f); });

  $("#gasto-insumo").addEventListener("change", () => {
    const val = $("#gasto-insumo").value, inpCon = $("#gasto-concepto"), cur = inpCon.value.trim();
    if (val && val !== "__nuevo__") {
      if (!cur || cur === conceptoAuto) { inpCon.value = val; conceptoAuto = val; }
      actualizarVistaInsumo();
      if (!$("#gasto-monto").value.trim()) $("#gasto-monto").focus(); else $("#gasto-cantidad").focus();
    } else {
      if (cur === conceptoAuto) inpCon.value = "";
      conceptoAuto = ""; actualizarVistaInsumo();
      if (val === "__nuevo__" && !inpCon.value.trim()) inpCon.focus();
    }
  });
  $("#gasto-monto").addEventListener("input", actualizarVistaInsumo);
  $("#gasto-cantidad").addEventListener("input", actualizarVistaInsumo);
  $("#gasto-insumo-unidad").addEventListener("input", actualizarVistaInsumo);

  $("#gastos-form").addEventListener("submit", async e => {
    e.preventDefault();
    const fecha = $("#gasto-fecha").value || S.hoyISO();
    const categoria = $("#gasto-categoria").value || "Insumos";
    const concepto = $("#gasto-concepto").value.trim().replace(/\s+/g, " ");
    const monto = Math.round(parseNumeroEs($("#gasto-monto").value, true) * 100) / 100;
    const nota = $("#gasto-nota").value.trim() || null;
    const insumoSel = $("#gasto-insumo").value;
    if (!concepto) { avisar("Escribí el concepto del gasto."); $("#gasto-concepto").focus(); return; }
    if (!Number.isFinite(monto) || monto <= 0) { avisar("Escribí un monto mayor a 0."); $("#gasto-monto").focus(); return; }

    let cant = null, unidad = "Kg", precioUnitario = null, notaFinal = nota;
    if (insumoSel) {
      cant = parseNumeroEs($("#gasto-cantidad").value, false);
      unidad = unidadSeleccionada();
      const esKg = /^kg$/i.test(unidad);
      if (!Number.isFinite(cant) || cant <= 0) { avisar(esKg ? "Escribí el peso en Kg." : `Escribí la cantidad en ${unidad}.`); $("#gasto-cantidad").focus(); return; }
      precioUnitario = Math.round((monto / cant) * 100) / 100;
      const detalleInsumo = `${cant.toLocaleString("es-AR", { maximumFractionDigits: 3 })} ${unidad} (${pesosExactos(precioUnitario)}/${unidad})`;
      notaFinal = nota ? `${detalleInsumo} · ${nota}` : detalleInsumo;
    }

    const btn = $("#gasto-guardar");
    btn.disabled = true; btn.classList.add("cargando");
    try {
      const nuevo = await D.gastos.crear({ fecha, categoria, concepto, monto, nota: notaFinal });
      gastos = [nuevo, ...gastos].sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.creado_el || "").localeCompare(String(a.creado_el || "")));
      if (periodo && !fecha.startsWith(periodo)) periodo = fecha.slice(0, 7);
      let msg = `Gasto guardado: ${concepto} · ${pesosDec(monto)}`;
      let accionAviso = null;
      if (insumoSel && window.COSTOS?.actualizarPrecioInsumo) {
        try {
          const res = await window.COSTOS.actualizarPrecioInsumo({
            nombre: insumoSel === "__nuevo__" ? concepto : insumoSel,
            precioUnitario, unidad, seccion: $("#gasto-insumo-seccion").value || "INGREDIENTES",
            crearSiNoExiste: insumoSel === "__nuevo__",
          });
          msg = res.accion === "creado"
            ? `Gasto guardado y «${res.nombre}» agregado a Precios Insumos (${pesosExactos(res.nuevo)}/${res.unidad}).`
            : `Gasto guardado · ${res.nombre} actualizado a ${pesosExactos(res.nuevo)}/${res.unidad} en Costos.`;
          accionAviso = { texto: "Ver en Costos", fn: () => S.ir("costos") };
        } catch (errCostos) { msg = `Gasto guardado, pero no se actualizó Precios Insumos: ${errCostos.message}`; }
      }
      $("#gasto-concepto").value = ""; $("#gasto-monto").value = ""; $("#gasto-nota").value = ""; $("#gasto-cantidad").value = ""; $("#gasto-insumo").value = "";
      $("#gasto-ocr-estado").hidden = true;
      conceptoAuto = ""; actualizarVistaInsumo(); notificarFinanzas(); pintar(); avisar(msg, accionAviso);
    } catch (err) {
      if (err.faltaTabla || /gastos/.test(err.message)) $("#gastos-falta").hidden = false;
      avisar("No se guardó el gasto: " + err.message);
    } finally { btn.disabled = false; btn.classList.remove("cargando"); }
  });

  $("#gastos-filas").addEventListener("click", async e => {
    if (!e.target.closest("[data-gasto-borrar]")) return;
    const id = e.target.closest("tr").dataset.id;
    const g = gastos.find(x => x.id === id);
    if (!g || !window.confirm(`¿Borrar este gasto?\n\n${g.concepto} · ${pesosDec(g.monto)} (${fechaAR(g.fecha)}).`)) return;
    try { await D.gastos.eliminar(id); gastos = gastos.filter(x => x.id !== id); notificarFinanzas(); pintar(); avisar("Gasto borrado"); }
    catch (err) { avisar("No se pudo borrar: " + err.message); }
  });

  $("#fijos-form").addEventListener("submit", async e => {
    e.preventDefault();
    const concepto = $("#fijo-concepto").value.trim();
    const monto = Math.round(parseNumeroEs($("#fijo-monto").value, true) * 100) / 100;
    const dia = Math.max(1, Math.min(31, parseInt($("#fijo-dia").value, 10) || 1));
    if (!concepto || !Number.isFinite(monto) || monto <= 0) { avisar("Completá concepto, monto y día."); return; }
    gastosFijos.push({ id: crypto.randomUUID(), concepto, monto, dia, ultimoMesPago: "" });
    await D.gastosFijos.guardar(gastosFijos);
    $("#fijo-concepto").value = ""; $("#fijo-monto").value = ""; $("#fijo-dia").value = "";
    notificarFinanzas(); pintarFijos(); avisar(`Vencimiento agregado: ${concepto}`);
  });

  $("#fijos-lista").addEventListener("click", async e => {
    const li = e.target.closest(".fijo-item"); if (!li) return;
    const id = li.dataset.id;
    const fijo = gastosFijos.find(f => f.id === id); if (!fijo) return;
    if (e.target.closest("[data-fijo-borrar]")) {
      gastosFijos = gastosFijos.filter(f => f.id !== id);
      await D.gastosFijos.guardar(gastosFijos);
      notificarFinanzas(); pintarFijos(); return;
    }
    if (e.target.closest("[data-fijo-pagar]")) {
      try {
        const nuevo = await D.gastos.crear({ fecha: S.hoyISO(), categoria: "Servicios y fijos", concepto: fijo.concepto, monto: fijo.monto, nota: `Vencimiento día ${fijo.dia}` });
        gastos = [nuevo, ...gastos];
        fijo.ultimoMesPago = S.hoyISO().slice(0, 7);
        await D.gastosFijos.guardar(gastosFijos);
        notificarFinanzas(); pintar(); avisar(`Pagado y cargado en Gastos: ${fijo.concepto}`);
      } catch (err) { avisar("No se pudo cargar: " + err.message); }
    }
  });

  $("#mermas-form").addEventListener("submit", async e => {
    e.preventDefault();
    const insumo = $("#merma-insumo").value.trim();
    const cantidad = parseNumeroEs($("#merma-cantidad").value, false);
    const motivo = $("#merma-motivo").value.trim();
    if (!insumo || !Number.isFinite(cantidad) || cantidad <= 0) { avisar("Indicá el insumo y la cantidad."); return; }
    const match = insumosCostos.find(i => clave(i.nombre) === clave(insumo));
    const costo = match?.precio ? Math.round(match.precio * cantidad) : 0;
    mermas.unshift({ id: crypto.randomUUID(), fecha: S.hoyISO(), insumo: match?.nombre || insumo, cantidad, unidad: match?.unidad || "Kg", costo, motivo });
    await D.mermas.guardar(mermas);
    $("#merma-insumo").value = ""; $("#merma-cantidad").value = ""; $("#merma-motivo").value = "";
    pintarMermas(); avisar("Merma registrada");
  });

  $("#mermas-lista").addEventListener("click", async e => {
    if (!e.target.closest("[data-merma-borrar]")) return;
    const id = e.target.closest(".fijo-item").dataset.id;
    mermas = mermas.filter(m => m.id !== id);
    await D.mermas.guardar(mermas);
    pintarMermas();
  });

  /* ---------- Eventos: Clientes ---------- */
  $("#clientes-buscar").addEventListener("input", e => { filtroClienteDir = e.target.value; pintarClientes(); });
  $("#cliente-nuevo-btn").addEventListener("click", () => {
    editandoClienteNombre = null;
    $("#cliente-form-titulo").textContent = "Nuevo cliente";
    $("#cli-nombre").value = ""; $("#cli-telefono").value = ""; $("#cli-direccion").value = ""; $("#cli-nota").value = "";
    $("#cliente-form").hidden = false;
    $("#cli-nombre").focus();
  });
  $("#cliente-form-cancelar").addEventListener("click", () => { $("#cliente-form").hidden = true; });
  $("#cliente-form").addEventListener("submit", async e => {
    e.preventDefault();
    const nombre = $("#cli-nombre").value.trim().replace(/\s+/g, " ");
    if (!nombre) { avisar("Escribí el nombre del cliente."); return; }
    const datos = { nombre, telefono: $("#cli-telefono").value.trim(), direccion: $("#cli-direccion").value.trim(), nota: $("#cli-nota").value.trim() };
    const k = clave(editandoClienteNombre || nombre);
    const idx = clientesDir.findIndex(c => clave(c.nombre) === k);
    if (idx >= 0) clientesDir[idx] = datos; else clientesDir.push(datos);
    await D.clientes.guardar(clientesDir);
    $("#cliente-form").hidden = true;
    pintarClientes(); avisar(`Cliente guardado: ${nombre}`);
  });

  $("#clientes-lista").addEventListener("click", async e => {
    const card = e.target.closest(".cliente-card"); if (!card) return;
    const nom = card.dataset.nombre;
    if (e.target.closest("[data-cli-ventas]")) {
      cliente = nom; $("#ventas-cliente").value = nom; irSub("ventas"); pintar(); return;
    }
    if (e.target.closest("[data-cli-editar]")) {
      const c = clientesDir.find(x => clave(x.nombre) === clave(nom)) || { nombre: nom, telefono: "", direccion: "", nota: "" };
      editandoClienteNombre = nom;
      $("#cliente-form-titulo").textContent = `Editar: ${nom}`;
      $("#cli-nombre").value = c.nombre; $("#cli-telefono").value = c.telefono || ""; $("#cli-direccion").value = c.direccion || ""; $("#cli-nota").value = c.nota || "";
      $("#cliente-form").hidden = false; $("#cli-telefono").focus(); return;
    }
    if (e.target.closest("[data-cli-cobrar]")) {
      const c = resumenClientes().find(x => clave(x.nombre) === clave(nom));
      if (!c || !c.deudaIds.length) return;
      for (const id of c.deudaIds) {
        if (ventasExtra[id]) ventasExtra[id].pendientePago = false;
      }
      await D.ventasExtra.guardar(ventasExtra);
      notificarFinanzas(); pintar(); avisar(`Cobrada deuda de ${nom} (${pesosDec(c.deuda)}).`);
    }
  });

  /* ---------- Eventos: Sub-pestañas, Ventas y CSV ---------- */
  $("#gastos-csv").addEventListener("click", () => {
    const lista = gastosDelPeriodo().slice().reverse();
    if (!lista.length) return avisar("No hay gastos para descargar.");
    const dec = n => (n == null ? "" : String(n).replace(".", ","));
    const celda = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const filas = [["Fecha", "Categoría", "Concepto", "Monto", "Nota"]].concat(lista.map(g => [fechaAR(g.fecha), g.categoria, g.concepto, dec(g.monto), g.nota]));
    const csv = "\uFEFF" + filas.map(f => f.map(celda).join(";")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `Gastos ${periodo ? nombreMes(periodo) : "todo"}.csv`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $$("[data-ventas-tab]").forEach(b => b.addEventListener("click", () => irSub(b.dataset.ventasTab)));
  $("#ventas-periodo").addEventListener("change", e => { periodo = e.target.value; pintar(); });
  $("#ventas-cliente").addEventListener("input", e => { cliente = e.target.value.trim(); pintar(); });
  $("#ventas-filtro-estado").addEventListener("change", e => { filtroEstado = e.target.value; pintar(); });
  $("#ventas-mensual").addEventListener("click", e => { const b = e.target.closest("[data-mes]"); if (!b) return; periodo = periodo === b.dataset.mes ? "" : b.dataset.mes; pintar(); });
  $("#ventas-clientes").addEventListener("click", e => {
    const b = e.target.closest("[data-cliente]"); if (!b) return;
    cliente = cliente === b.dataset.cliente ? "" : b.dataset.cliente;
    $("#ventas-cliente").value = cliente === "—" ? "" : cliente;
    if (cliente) irSub("ventas");
    pintar();
  });
  $("#ventas-vacio").addEventListener("click", e => {
    if (e.target.closest("[data-ver-todos]")) { cliente = ""; $("#ventas-cliente").value = ""; pintar(); }
    if (e.target.closest("[data-vender]")) window.VENTA.abrir();
  });
  $("#ventas-filas").addEventListener("click", async e => {
    const b = e.target.closest("[data-accion]");
    if (!b) return;
    const id = b.closest("tr").dataset.id;
    const acc = b.dataset.accion;
    if (acc === "cliente") { editando = id; pintar(); return; }
    if (acc === "estado") {
      const cur = ventasExtra[id]?.estadoPedido || "entregado";
      const sig = cur === "pendiente" ? "preparado" : cur === "preparado" ? "entregado" : "pendiente";
      ventasExtra[id] = { ...(ventasExtra[id] || {}), estadoPedido: sig };
      await D.ventasExtra.guardar(ventasExtra);
      notificarFinanzas(); pintar(); return;
    }
    if (acc === "cobrar") {
      ventasExtra[id] = { ...(ventasExtra[id] || {}), pendientePago: false };
      await D.ventasExtra.guardar(ventasExtra);
      notificarFinanzas(); pintar(); avisar("Venta marcada como cobrada."); return;
    }
    if (acc === "anular") {
      const p = S.pizzas().find(x => x.id === id);
      if (!window.confirm(`¿Anular la venta de ${p.codigo}${p.cliente ? " a " + p.cliente : ""}?\n\nLa unidad vuelve al freezer.`)) return;
      if (ventasExtra[id]) { delete ventasExtra[id]; D.ventasExtra.guardar(ventasExtra).catch(() => {}); }
      await S.cambiarEstado([id], "stock");
    }
  });
  $("#ventas-filas").addEventListener("keydown", e => {
    if (!e.target.matches("[data-editar]")) return;
    if (e.key === "Enter") { e.preventDefault(); guardarCliente(e.target.closest("tr").dataset.id, e.target.value); }
    if (e.key === "Escape") { editando = null; pintar(); }
  });
  $("#ventas-filas").addEventListener("focusout", e => {
    if (e.target.matches("[data-editar]") && editando) guardarCliente(e.target.closest("tr").dataset.id, e.target.value);
  });

  $("#ventas-csv").addEventListener("click", () => {
    const lista = visibles().slice().reverse();
    if (!lista.length) return avisar("No hay ventas para descargar.");
    const celda = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const filas = [["Fecha", "Código", "Variedad", "Cliente", "Canal", "Medio de pago", "Estado", "Precio"]]
      .concat(lista.map(p => [fechaAR(fechaLocal(p.vendida_el)), p.codigo, S.porId[p.variedad]?.nombre ?? p.variedad, p.cliente, p.canal, metaDe(p).medioPago || "Transferencia / MP", metaDe(p).estadoPedido || "entregado", p.precio_venta ?? ""]));
    const csv = "\uFEFF" + filas.map(f => f.map(celda).join(";")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `Ventas ${periodo ? nombreMes(periodo) : "todo"}${cliente ? " - " + cliente : ""}.csv`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  async function precargarGasto({ producto = "", cantidad = null, unidad = "Kg", insumo = "", nota = "" } = {}) {
    irSub("gastos");
    await asegurarCostos();
    const sel = $("#gasto-insumo");
    const buscado = clave(insumo || producto);
    const match = insumosCostos.find(i => clave(i.nombre) === buscado);
    $("#gasto-categoria").value = "Insumos"; $("#gasto-monto").value = "";
    if (match && sel) {
      sel.value = match.nombre; $("#gasto-concepto").value = match.nombre; conceptoAuto = match.nombre;
      $("#gasto-cantidad").value = cantidad != null ? String(cantidad).replace(".", ",") : "";
      $("#gasto-nota").value = nota || "";
    } else {
      if (sel) sel.value = "";
      $("#gasto-concepto").value = producto || ""; conceptoAuto = ""; $("#gasto-cantidad").value = "";
      const cantTxt = cantidad != null ? `${Number(cantidad).toLocaleString("es-AR", { maximumFractionDigits: 3 })} ${unidad}` : "";
      $("#gasto-nota").value = [cantTxt, nota].filter(Boolean).join(" · ");
    }
    actualizarVistaInsumo();
    setTimeout(() => $("#gasto-monto")?.focus(), 80);
  }

  window.VENTAS = {
    irSub,
    precargarGasto,
    registrarMetaVenta,
    asegurarDatos: () => Promise.all([cargarCaja(), cargarGastos(), cargarExtras()]),
    saldoCaja: () => ({ ...saldoActualCaja(), inicial: caja.saldo, lista: cajaCargada && gastosCargados }),
    saldoEfectivo: () => ({ ...saldoActualEfectivo(), lista: cajaEfCargada }),
    ventasExtra: () => ventasExtra,
    fijosPendientes: () => {
      const mesAct = S.hoyISO().slice(0, 7);
      return gastosFijos.filter(f => f.ultimoMesPago !== mesAct);
    },
  };

  $("#gasto-fecha").value = S.hoyISO();
  $("#gasto-fecha").max = S.hoyISO();

  document.addEventListener("stock:sesion", () => { $("#gasto-fecha").value = S.hoyISO(); cargarCaja(true); cargarGastos(true); cargarExtras(true); });
  document.addEventListener("stock:salir", () => {
    gastos = []; gastosCargados = false;
    caja = { ...CAJA_DEF }; cajaCargada = false; editandoCaja = false;
    cajaEf = { ...EFECTIVO_DEF }; cajaEfCargada = false; editandoEf = false; pasandoEf = false;
    ventasExtra = {}; extraCargado = false; clientesDir = []; clientesCargados = false;
    gastosFijos = []; fijosCargados = false; mermas = []; mermasCargadas = false;
    costosReceta = null; insumosCostos = []; seccionesCostos = []; conceptoAuto = "";
    pintarSelectorInsumos(); notificarFinanzas(); pintar();
  });
  document.addEventListener("stock:datos", pintar);
  document.addEventListener("stock:costos", () => { if (!$("#ventas").hidden) asegurarCostos(true); else costosReceta = null; });
  document.addEventListener("stock:vista", e => { if (e.detail === "ventas") { cargarCaja(); cargarGastos(); cargarExtras(); asegurarCostos(); pintar(); } });
  pintar();
})();
