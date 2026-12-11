/* =========================================================
   PENITENTIA · Ventas y Gastos
   Control mensual de ingresos y gastos:
     - Ventas de pizzas y prepizzas (cuándo, a quién, canal y precio)
     - Gastos reales cargados por mes (insumos, empaque, servicios, etc.)
     - Flujo de caja real por mes: Ingresos − Gastos = Saldo
     - Referencia informativa de costo teórico de recetas (desde Costos)
   ========================================================= */

(function () {
  const $ = (s, el = document) => el.querySelector(s);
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

  let periodo = S.hoyISO().slice(0, 7);   // "2026-12" o "" para todo
  let cliente = "";
  let editando = null;
  let subTab = "resumen";
  try {
    const guardada = sessionStorage.getItem("penitentia.ventas.sub");
    if (["resumen", "ventas", "gastos"].includes(guardada)) subTab = guardada;
  } catch { /* nada */ }
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const notificarFinanzas = () => document.dispatchEvent(new Event("stock:finanzas"));

  /* Caja / cuenta bancaria (saldo base arrastrado + movimientos posteriores al corte) */
  let caja = { ...CAJA_DEF };
  let cajaCargada = false;
  let editandoCaja = false;

  /* Gastos mensuales (tabla public.gastos) */
  let gastos = [];
  let gastosCargados = false;
  let cargandoGastos = null;

  /* Costos teóricos de ingredientes por receta e insumos (referencia desde Costos) */
  let costosReceta = null;   // null = sin cargar, {} = cargado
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
      if (guardada && typeof guardada.saldo === "number") {
        caja = guardada;
      } else {
        caja = { ...CAJA_DEF };
        D.caja.guardar(caja).catch(() => {});
      }
      cajaCargada = true;
      notificarFinanzas();
      pintar();
    } catch { /* queda CAJA_DEF */ }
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
    if (!sel) return;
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
    if (seccionesCostos.length || insumosCostos.length) {
      html += `<option value="__nuevo__">+ Agregar insumo nuevo…</option>`;
    }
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
      if (val === "__nuevo__") {
        calc.innerHTML = `Se agregará a Precios Insumos a <b>${pesosExactos(unit)} / ${esc(unidad)}</b>`;
      } else {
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
    for (const c of candidatos) {
      const exacto = entradas.find(([r]) => clave(r) === c);
      if (exacto) return exacto[1];
    }
    for (const c of candidatos) {
      const pref = entradas.find(([r]) => clave(r).startsWith(c) || c.startsWith(clave(r)));
      if (pref) return pref[1];
    }
    return null;
  }

  const vendidas = () => S.pizzas().filter(p => p.estado === "vendida" && p.vendida_el);
  const filtrarCliente = lista => lista.filter(p => !cliente || (cliente === "—" ? !p.cliente : clave(p.cliente).includes(clave(cliente))));
  const delPeriodo = () => vendidas().filter(p => !periodo || fechaLocal(p.vendida_el).startsWith(periodo));
  const visibles = () => filtrarCliente(delPeriodo()).sort((a, b) => b.vendida_el.localeCompare(a.vendida_el));
  const gastosDelPeriodo = () => gastos.filter(g => !periodo || String(g.fecha || "").startsWith(periodo));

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

  function saldoActualCaja() {
    const desde = caja.desde || CAJA_DEF.desde;
    const ventasDespues = vendidas()
      .filter(p => p.vendida_el && p.vendida_el > desde)
      .reduce((a, p) => a + (p.precio_venta || 0), 0);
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

  function pintarBalance(listaVentas, listaGastos) {
    const el = $("#ventas-balance");
    const ingresos = listaVentas.reduce((a, p) => a + (p.precio_venta || 0), 0);
    const totalGastos = listaGastos.reduce((a, g) => a + Number(g.monto || 0), 0);
    const etqPeriodo = periodo ? nombreMes(periodo) : "Total acumulado";
    const subIng = listaVentas.length
      ? `${listaVentas.length} unidad${listaVentas.length > 1 ? "es" : ""}${cliente ? " (filtrado)" : ""}`
      : "Sin ventas";
    const subGas = listaGastos.length
      ? `${listaGastos.length} gasto${listaGastos.length > 1 ? "s" : ""}`
      : "Sin gastos cargados";
    const c = saldoActualCaja();
    const movTxt = (c.ventasDespues || c.gastosDespues)
      ? ` · + ${pesosExactos(c.ventasDespues)} ventas · − ${pesosExactos(c.gastosDespues)} gastos`
      : " · sin movimientos nuevos";
    const formCaja = editandoCaja ? `
      <form class="caja-form" id="caja-form">
        <input id="caja-input" type="text" inputmode="decimal" value="${String(c.actual).replace(".", ",")}" aria-label="Nuevo saldo real de la cuenta" required>
        <button type="submit">Guardar</button>
        <button type="button" class="caja-cancelar" data-caja-cancelar>✕</button>
      </form>` : "";
    const cardCaja = `<div class="resumen__item resumen__item--fijo resumen__item--caja">
      <div class="caja-cab">
        <span class="resumen__num">${(c.actual < 0 ? "−" : "") + pesosExactos(Math.abs(c.actual))}</span>
        ${editandoCaja ? "" : `<button type="button" class="caja-btn" data-caja-editar>Ajustar</button>`}
      </div>
      <span class="resumen__nombre">Cuenta bancaria</span>
      <span class="resumen__sub">Saldo inicial ${pesosExactos(caja.saldo)} (arrastre mes ant. · ${c.fechaCorte})${movTxt}</span>
      ${formCaja}
    </div>`;
    const card = (num, titulo, sub) => `<div class="resumen__item resumen__item--fijo">
      <span class="resumen__num">${num}</span>
      <span class="resumen__nombre">${titulo}</span>
      <span class="resumen__sub">${sub}</span>
    </div>`;
    el.innerHTML =
      cardCaja +
      card(pesosDec(ingresos), `Ingresos · ${etqPeriodo}`, subIng) +
      card(pesosDec(totalGastos), `Gastos · ${etqPeriodo}`, subGas);
    const inpCaja = $("#caja-input");
    if (inpCaja) { inpCaja.focus(); inpCaja.select(); }
  }

  function pintarMensual() {
    const tbody = $("#ventas-mensual");
    const tfoot = $("#ventas-mensual-total");
    const nota = $("#ventas-mensual-nota");
    const todasVentas = filtrarCliente(vendidas());
    const porMes = new Map();
    const asegurar = ym => {
      if (!porMes.has(ym)) porMes.set(ym, { n: 0, ingresos: 0, gastos: 0, ingTeo: 0 });
      return porMes.get(ym);
    };

    for (const p of todasVentas) {
      const ym = fechaLocal(p.vendida_el).slice(0, 7);
      const m = asegurar(ym);
      m.n++;
      m.ingresos += p.precio_venta || 0;
      const c = costoIngredientesDe(p.variedad);
      if (typeof c === "number") m.ingTeo += c;
    }
    if (!cliente) {
      for (const g of gastos) {
        const ym = String(g.fecha || "").slice(0, 7);
        if (!ym) continue;
        asegurar(ym).gastos += Number(g.monto || 0);
      }
    }

    if (!porMes.size) {
      tbody.innerHTML = `<tr><td colspan="4" class="tenue">Sin ventas ni gastos registrados</td></tr>`;
      tfoot.innerHTML = "";
      nota.textContent = "";
      return;
    }

    const meses = [...porMes.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    let totN = 0, totIng = 0, totGas = 0, totTeo = 0;

    tbody.innerHTML = meses.map(([ym, m]) => {
      totN += m.n; totIng += m.ingresos; totGas += m.gastos; totTeo += m.ingTeo;
      return `<tr${periodo === ym ? ' class="elegida"' : ""}>
        <td><button type="button" class="fila-link" data-mes="${ym}" aria-pressed="${periodo === ym}">${nombreMes(ym)}</button></td>
        <td class="num">${m.n}</td>
        <td class="num">${pesosDec(m.ingresos)}</td>
        <td class="num">${m.gastos ? pesosDec(m.gastos) : `<span class="tenue">$ 0</span>`}</td>
      </tr>`;
    }).join("");

    tfoot.innerHTML = `<tr>
      <td>Total</td>
      <td class="num">${totN}</td>
      <td class="num">${pesosDec(totIng)}</td>
      <td class="num">${pesosDec(totGas)}</td>
    </tr>`;

    const teoMes = periodo && porMes.has(periodo) ? porMes.get(periodo).ingTeo : totTeo;
    if (cliente) nota.textContent = "Con filtro de cliente sólo se muestran sus ventas (los gastos son del mes completo).";
    else if (costosReceta && teoMes > 0) nota.textContent = `Totales por separado · Ref. costo teórico por recetas: ${pesosDec(Math.round(teoMes))}.`;
    else nota.textContent = "Ingresos y gastos registrados por separado.";
  }

  function pintarGastos() {
    const lista = gastosDelPeriodo();
    $("#gastos-titulo").textContent = periodo ? `Gastos de ${nombreMes(periodo).toLowerCase()}` : "Todos los gastos";

    const porCat = new Map();
    for (const g of lista) {
      const cat = g.categoria || "Otros";
      porCat.set(cat, (porCat.get(cat) || 0) + Number(g.monto || 0));
    }
    $("#gastos-cats").innerHTML = [...porCat.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([cat, total]) => `<span class="gastos-cat">${esc(cat)} <b>${pesosDec(total)}</b></span>`)
      .join("");

    $("#gastos-filas").innerHTML = lista.map(g => `<tr data-id="${g.id}">
      <td class="col-fecha">${fechaAR(g.fecha)}</td>
      <td class="col-concepto">
        <b>${esc(g.concepto)}</b>
        <span class="gasto__meta"><span class="gasto__cat">${esc(g.categoria || "Otros")}</span>${g.nota ? esc(g.nota) : ""}</span>
      </td>
      <td class="num col-monto">${pesosDec(g.monto)}</td>
      <td class="col-acc">
        <button type="button" class="btn-icono" data-gasto-borrar aria-label="Borrar gasto ${esc(g.concepto)}" title="Borrar gasto">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>
        </button>
      </td>
    </tr>`).join("");
    $("#gastos-vacio").hidden = lista.length > 0;
  }

  function aplicarSubTab() {
    $$("[data-ventas-tab]").forEach(b => {
      const activa = b.dataset.ventasTab === subTab;
      b.setAttribute("aria-selected", String(activa));
      b.setAttribute("aria-pressed", String(activa));
    });
    for (const k of ["resumen", "ventas", "gastos"]) {
      const p = $(`#ventas-panel-${k}`);
      if (p) p.hidden = k !== subTab;
    }
  }

  function irSub(tab, { enfocarGasto = false } = {}) {
    if (!["resumen", "ventas", "gastos"].includes(tab)) tab = "resumen";
    subTab = tab;
    try { sessionStorage.setItem("penitentia.ventas.sub", subTab); } catch { /* nada */ }
    aplicarSubTab();
    if (enfocarGasto && tab === "gastos") {
      setTimeout(() => {
        const el = $("#gasto-insumo") || $("#gasto-concepto");
        if (el) el.focus();
      }, 60);
    }
  }

  function pintar() {
    if ($("#ventas").hidden) return;
    if (!cajaCargada) cargarCaja();
    if (!gastosCargados && !cargandoGastos) cargarGastos();
    if (costosReceta === null && !cargandoCostos) asegurarCostos();
    aplicarSubTab();
    pintarPeriodos();
    $("#ventas-falta").hidden = !S.faltan().includes("cliente");
    const base = delPeriodo();
    const lista = visibles();
    const listaGastos = gastosDelPeriodo();

    const bVentas = $("#num-tab-ventas");
    if (bVentas) { bVentas.textContent = lista.length; bVentas.hidden = !lista.length; }
    const bGastos = $("#num-tab-gastos");
    if (bGastos) { bGastos.textContent = listaGastos.length; bGastos.hidden = !listaGastos.length; }

    pintarBalance(lista, listaGastos);

    const cobrado = lista.reduce((a, p) => a + (p.precio_venta || 0), 0);
    const sinPrecio = lista.filter(p => !p.precio_venta).length;
    const nClientes = new Set(lista.map(p => p.cliente).filter(Boolean)).size;
    $("#ventas-total").innerHTML = lista.length
      ? `<b>${lista.length}</b> unidad${lista.length > 1 ? "es" : ""} vendida${lista.length > 1 ? "s" : ""}${cobrado ? ` · <b>${pesos(cobrado)}</b>` : ""}${nClientes ? ` · ${nClientes} cliente${nClientes > 1 ? "s" : ""}` : ""}${sinPrecio ? ` <span class="tenue">(${sinPrecio} sin precio)</span>` : ""}`
      : "";

    pintarMensual();
    pintarGastos();

    const fila = (nombre, x, attrs = "") => `<tr${attrs}><td>${nombre}</td><td class="num">${x.n}</td><td class="num">${x.total ? pesos(x.total) : ""}</td></tr>`;
    $("#ventas-variedad").innerHTML = corte(lista, p => p.variedad, k => esc(S.porId[k]?.nombre ?? k)).map(x => fila(x.nombre, x)).join("")
      || `<tr><td class="tenue">Sin ventas</td></tr>`;
    $("#ventas-clientes").innerHTML = corte(base, p => p.cliente || "—", k => (k === "—" ? "Sin indicar" : esc(k))).slice(0, 12)
      .map(x => fila(`<button type="button" class="fila-link" data-cliente="${esc(x.k)}" aria-pressed="${cliente === x.k}">${x.nombre}</button>`, x, cliente === x.k ? ' class="elegida"' : "")).join("")
      || `<tr><td class="tenue">Sin ventas</td></tr>`;

    $("#ventas-filas").innerHTML = lista.map(p => {
      const v = S.porId[p.variedad];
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
        <td class="col-canal">${p.canal ? esc(p.canal) : `<span class="tenue">—</span>`}</td>
        <td class="num col-precio">${p.precio_venta ? pesos(p.precio_venta) : `<span class="tenue">—</span>`}</td>
        <td class="col-acc"><button type="button" class="btn-fila btn-fila--suave" data-accion="anular" title="La unidad vuelve al freezer">Anular</button></td>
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

  /* ---------- Eventos: Caja bancaria ---------- */
  $("#ventas-balance").addEventListener("click", e => {
    if (e.target.closest("[data-caja-editar]")) { editandoCaja = true; pintar(); }
    if (e.target.closest("[data-caja-cancelar]")) { editandoCaja = false; pintar(); }
  });
  $("#ventas-balance").addEventListener("submit", async e => {
    if (!e.target.matches("#caja-form")) return;
    e.preventDefault();
    const raw = $("#caja-input").value.trim().replace(/[$\s]/g, "");
    const limpio = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
    const monto = Math.round(parseFloat(limpio) * 100) / 100;
    if (!Number.isFinite(monto)) { avisar("Escribí un saldo válido, por ejemplo 260349,27."); return; }
    const nueva = { saldo: monto, desde: new Date().toISOString() };
    try {
      await D.caja.guardar(nueva);
      caja = nueva;
      editandoCaja = false;
      notificarFinanzas();
      pintar();
      avisar(`Saldo de cuenta actualizado a ${pesosExactos(monto)}.`);
    } catch (err) {
      avisar("No se pudo guardar el saldo: " + err.message);
    }
  });

  /* ---------- Eventos: Gastos ---------- */
  $("#gasto-insumo").addEventListener("change", () => {
    const val = $("#gasto-insumo").value;
    const inpCon = $("#gasto-concepto");
    const cur = inpCon.value.trim();
    if (val && val !== "__nuevo__") {
      if (!cur || cur === conceptoAuto) { inpCon.value = val; conceptoAuto = val; }
      actualizarVistaInsumo();
      if (!$("#gasto-monto").value.trim()) $("#gasto-monto").focus();
      else $("#gasto-cantidad").focus();
    } else {
      if (cur === conceptoAuto) inpCon.value = "";
      conceptoAuto = "";
      actualizarVistaInsumo();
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
      if (!Number.isFinite(cant) || cant <= 0) {
        avisar(esKg ? "Escribí el peso en Kg (por ejemplo 2,5)." : `Escribí la cantidad en ${unidad} (mayor a 0).`);
        $("#gasto-cantidad").focus();
        return;
      }
      precioUnitario = Math.round((monto / cant) * 100) / 100;
      if (!Number.isFinite(precioUnitario) || precioUnitario <= 0) {
        avisar("Revisá el monto y la cantidad para calcular el precio unitario.");
        $("#gasto-cantidad").focus();
        return;
      }
      const cantTxt = cant.toLocaleString("es-AR", { maximumFractionDigits: 3 });
      const detalleInsumo = `${cantTxt} ${unidad} (${pesosExactos(precioUnitario)}/${unidad})`;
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
            precioUnitario,
            unidad,
            seccion: $("#gasto-insumo-seccion").value || "INGREDIENTES",
            crearSiNoExiste: insumoSel === "__nuevo__",
          });
          msg = res.accion === "creado"
            ? `Gasto guardado y «${res.nombre}» agregado a Precios Insumos (${pesosExactos(res.nuevo)}/${res.unidad}).`
            : `Gasto guardado · ${res.nombre} actualizado a ${pesosExactos(res.nuevo)}/${res.unidad} en Costos.`;
          accionAviso = { texto: "Ver en Costos", fn: () => S.ir("costos") };
        } catch (errCostos) {
          msg = `Gasto guardado, pero no se actualizó Precios Insumos: ${errCostos.message}`;
        }
      }

      $("#gasto-concepto").value = "";
      $("#gasto-monto").value = "";
      $("#gasto-nota").value = "";
      $("#gasto-cantidad").value = "";
      $("#gasto-insumo").value = "";
      conceptoAuto = "";
      actualizarVistaInsumo();
      notificarFinanzas();
      pintar();
      avisar(msg, accionAviso);
    } catch (err) {
      if (err.faltaTabla || /gastos/.test(err.message)) $("#gastos-falta").hidden = false;
      avisar("No se guardó el gasto: " + err.message);
    } finally {
      btn.disabled = false; btn.classList.remove("cargando");
    }
  });

  $("#gastos-filas").addEventListener("click", async e => {
    if (!e.target.closest("[data-gasto-borrar]")) return;
    const id = e.target.closest("tr").dataset.id;
    const g = gastos.find(x => x.id === id);
    if (!g || !window.confirm(`¿Borrar este gasto?\n\n${g.concepto} · ${pesosDec(g.monto)} (${fechaAR(g.fecha)}).`)) return;
    try {
      await D.gastos.eliminar(id);
      gastos = gastos.filter(x => x.id !== id);
      notificarFinanzas();
      pintar();
      avisar("Gasto borrado");
    } catch (err) { avisar("No se pudo borrar: " + err.message); }
  });

  $("#gastos-csv").addEventListener("click", () => {
    const lista = gastosDelPeriodo().slice().reverse();
    if (!lista.length) return avisar("No hay gastos para descargar.");
    const dec = n => (n == null ? "" : String(n).replace(".", ","));
    const celda = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const filas = [["Fecha", "Categoría", "Concepto", "Monto", "Nota"]]
      .concat(lista.map(g => [fechaAR(g.fecha), g.categoria, g.concepto, dec(g.monto), g.nota]));
    const csv = "\uFEFF" + filas.map(f => f.map(celda).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `Gastos ${periodo ? nombreMes(periodo) : "todo"}.csv`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  /* ---------- Eventos: Sub-pestañas y Ventas ---------- */
  $$("[data-ventas-tab]").forEach(b => b.addEventListener("click", () => irSub(b.dataset.ventasTab)));
  $("#ventas-periodo").addEventListener("change", e => { periodo = e.target.value; pintar(); });
  $("#ventas-cliente").addEventListener("input", e => { cliente = e.target.value.trim(); pintar(); });
  $("#ventas-mensual").addEventListener("click", e => {
    const b = e.target.closest("[data-mes]");
    if (!b) return;
    periodo = periodo === b.dataset.mes ? "" : b.dataset.mes;
    pintar();
  });
  $("#ventas-clientes").addEventListener("click", e => {
    const b = e.target.closest("[data-cliente]");
    if (!b) return;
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
    if (b.dataset.accion === "cliente") { editando = id; pintar(); return; }
    if (b.dataset.accion === "anular") {
      const p = S.pizzas().find(x => x.id === id);
      if (!window.confirm(`¿Anular la venta de ${p.codigo}${p.cliente ? " a " + p.cliente : ""}?\n\nLa unidad vuelve al freezer.`)) return;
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

  /* Descargar ventas para Excel (CSV con ; y coma decimal) */
  $("#ventas-csv").addEventListener("click", () => {
    const lista = visibles().slice().reverse();
    if (!lista.length) return avisar("No hay ventas para descargar.");
    const celda = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const filas = [["Fecha", "Código", "Variedad", "Cliente", "Canal", "Precio"]]
      .concat(lista.map(p => [fechaAR(fechaLocal(p.vendida_el)), p.codigo, S.porId[p.variedad]?.nombre ?? p.variedad, p.cliente, p.canal, p.precio_venta ?? ""]));
    const csv = "\uFEFF" + filas.map(f => f.map(celda).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `Ventas ${periodo ? nombreMes(periodo) : "todo"}${cliente ? " - " + cliente : ""}.csv`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  async function precargarGasto({ producto = "", cantidad = null, unidad = "Kg", insumo = "", nota = "" } = {}) {
    irSub("gastos");
    await asegurarCostos();
    const sel = $("#gasto-insumo");
    const buscado = clave(insumo || producto);
    const match = insumosCostos.find(i => clave(i.nombre) === buscado);
    $("#gasto-categoria").value = "Insumos";
    $("#gasto-monto").value = "";
    if (match && sel) {
      sel.value = match.nombre;
      $("#gasto-concepto").value = match.nombre;
      conceptoAuto = match.nombre;
      $("#gasto-cantidad").value = cantidad != null ? String(cantidad).replace(".", ",") : "";
      $("#gasto-nota").value = nota || "";
    } else {
      if (sel) sel.value = "";
      $("#gasto-concepto").value = producto || "";
      conceptoAuto = "";
      $("#gasto-cantidad").value = "";
      const cantTxt = cantidad != null ? `${Number(cantidad).toLocaleString("es-AR", { maximumFractionDigits: 3 })} ${unidad}` : "";
      $("#gasto-nota").value = [cantTxt, nota].filter(Boolean).join(" · ");
    }
    actualizarVistaInsumo();
    setTimeout(() => $("#gasto-monto")?.focus(), 80);
  }

  window.VENTAS = {
    irSub,
    precargarGasto,
    asegurarDatos: () => Promise.all([cargarCaja(), cargarGastos()]),
    saldoCaja: () => ({ ...saldoActualCaja(), inicial: caja.saldo, lista: cajaCargada && gastosCargados }),
  };

  $("#gasto-fecha").value = S.hoyISO();
  $("#gasto-fecha").max = S.hoyISO();

  document.addEventListener("stock:sesion", () => { $("#gasto-fecha").value = S.hoyISO(); cargarCaja(true); cargarGastos(true); });
  document.addEventListener("stock:salir", () => {
    gastos = []; gastosCargados = false;
    caja = { ...CAJA_DEF }; cajaCargada = false; editandoCaja = false;
    costosReceta = null; insumosCostos = []; seccionesCostos = []; conceptoAuto = "";
    pintarSelectorInsumos();
    notificarFinanzas();
    pintar();
  });
  document.addEventListener("stock:datos", pintar);
  document.addEventListener("stock:costos", () => { if (!$("#ventas").hidden) asegurarCostos(true); else costosReceta = null; });
  document.addEventListener("stock:vista", e => { if (e.detail === "ventas") { cargarCaja(); cargarGastos(); asegurarCostos(); pintar(); } });
  pintar();
})();
