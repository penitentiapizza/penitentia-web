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

  let periodo = S.hoyISO().slice(0, 7);   // "2026-12" o "" para todo
  let cliente = "";
  let editando = null;

  /* Gastos mensuales (tabla public.gastos) */
  let gastos = [];
  let gastosCargados = false;
  let cargandoGastos = null;

  /* Costos teóricos de ingredientes por receta (referencia desde Costos) */
  let costosReceta = null;   // null = sin cargar, {} = cargado
  let catalogoLista = [];
  let cargandoCostos = null;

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
        const [recetas, cat] = await Promise.all([
          window.COSTOS.costosPorReceta(),
          D?.catalogo?.listar ? D.catalogo.listar().catch(() => []) : Promise.resolve([]),
        ]);
        costosReceta = recetas || {};
        catalogoLista = Array.isArray(cat) ? cat : [];
      } catch {
        costosReceta = {};
      } finally {
        cargandoCostos = null;
        pintar();
      }
    })();
    return cargandoCostos;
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

  function pintarBalance(listaVentas, listaGastos) {
    const caja = $("#ventas-balance");
    const ingresos = listaVentas.reduce((a, p) => a + (p.precio_venta || 0), 0);
    const totalGastos = listaGastos.reduce((a, g) => a + Number(g.monto || 0), 0);
    const saldo = ingresos - totalGastos;
    const etqPeriodo = periodo ? nombreMes(periodo) : "Total acumulado";
    const subIng = listaVentas.length
      ? `${listaVentas.length} unidad${listaVentas.length > 1 ? "es" : ""}${cliente ? " (filtrado)" : ""}`
      : "Sin ventas";
    const subGas = listaGastos.length
      ? `${listaGastos.length} gasto${listaGastos.length > 1 ? "s" : ""}`
      : "Sin gastos cargados";
    const clsSaldo = saldo < 0 ? "resumen__item--saldo-neg" : "resumen__item--saldo";
    const card = (num, titulo, sub, extraCls = "") => `<div class="resumen__item resumen__item--fijo ${extraCls}">
      <span class="resumen__num">${num}</span>
      <span class="resumen__nombre">${titulo}</span>
      <span class="resumen__sub">${sub}</span>
    </div>`;
    caja.innerHTML =
      card(pesosDec(ingresos), `Ingresos · ${etqPeriodo}`, subIng) +
      card(pesosDec(totalGastos), `Gastos · ${etqPeriodo}`, subGas) +
      card((saldo < 0 ? "−" : "") + pesosDec(Math.abs(saldo)), "Saldo (Ingresos − Gastos)", saldo >= 0 ? "Caja positiva" : "Gastos mayores a ingresos", clsSaldo);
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
      tbody.innerHTML = `<tr><td colspan="5" class="tenue">Sin ventas ni gastos registrados</td></tr>`;
      tfoot.innerHTML = "";
      nota.textContent = "";
      return;
    }

    const meses = [...porMes.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    let totN = 0, totIng = 0, totGas = 0, totTeo = 0;

    tbody.innerHTML = meses.map(([ym, m]) => {
      totN += m.n; totIng += m.ingresos; totGas += m.gastos; totTeo += m.ingTeo;
      const saldo = m.ingresos - m.gastos;
      const saldoTxt = (saldo < 0 ? "−" : "") + pesosDec(Math.abs(saldo));
      return `<tr${periodo === ym ? ' class="elegida"' : ""}>
        <td><button type="button" class="fila-link" data-mes="${ym}" aria-pressed="${periodo === ym}">${nombreMes(ym)}</button></td>
        <td class="num">${m.n}</td>
        <td class="num">${pesosDec(m.ingresos)}</td>
        <td class="num">${m.gastos ? pesosDec(m.gastos) : `<span class="tenue">$ 0</span>`}</td>
        <td class="num${saldo < 0 ? " ventas__queda-neg" : ""}">${saldoTxt}</td>
      </tr>`;
    }).join("");

    const totSaldo = totIng - totGas;
    tfoot.innerHTML = `<tr>
      <td>Total</td>
      <td class="num">${totN}</td>
      <td class="num">${pesosDec(totIng)}</td>
      <td class="num">${pesosDec(totGas)}</td>
      <td class="num${totSaldo < 0 ? " ventas__queda-neg" : ""}">${(totSaldo < 0 ? "−" : "") + pesosDec(Math.abs(totSaldo))}</td>
    </tr>`;

    const teoMes = periodo && porMes.has(periodo) ? porMes.get(periodo).ingTeo : totTeo;
    if (cliente) nota.textContent = "Con filtro de cliente sólo se muestran sus ventas (los gastos son del mes completo).";
    else if (costosReceta && teoMes > 0) nota.textContent = `Flujo de caja real (Ingresos − Gastos) · Ref. costo teórico por recetas: ${pesosDec(Math.round(teoMes))}.`;
    else nota.textContent = "Flujo de caja real: Ingresos − Gastos cargados.";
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

  function pintar() {
    if ($("#ventas").hidden) return;
    if (!gastosCargados && !cargandoGastos) cargarGastos();
    if (costosReceta === null && !cargandoCostos) asegurarCostos();
    pintarPeriodos();
    $("#ventas-falta").hidden = !S.faltan().includes("cliente");
    const base = delPeriodo();
    const lista = visibles();
    const listaGastos = gastosDelPeriodo();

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

  /* ---------- Eventos: Gastos ---------- */
  $("#gastos-form").addEventListener("submit", async e => {
    e.preventDefault();
    const fecha = $("#gasto-fecha").value || S.hoyISO();
    const categoria = $("#gasto-categoria").value || "Insumos";
    const concepto = $("#gasto-concepto").value.trim().replace(/\s+/g, " ");
    const monto = Math.round(parseFloat($("#gasto-monto").value) * 100) / 100;
    const nota = $("#gasto-nota").value.trim() || null;

    if (!concepto) { avisar("Escribí el concepto del gasto."); $("#gasto-concepto").focus(); return; }
    if (!Number.isFinite(monto) || monto <= 0) { avisar("Escribí un monto mayor a 0."); $("#gasto-monto").focus(); return; }

    const btn = $("#gasto-guardar");
    btn.disabled = true; btn.classList.add("cargando");
    try {
      const nuevo = await D.gastos.crear({ fecha, categoria, concepto, monto, nota });
      gastos = [nuevo, ...gastos].sort((a, b) => b.fecha.localeCompare(a.fecha) || String(b.creado_el || "").localeCompare(String(a.creado_el || "")));
      if (periodo && !fecha.startsWith(periodo)) periodo = fecha.slice(0, 7);
      $("#gasto-concepto").value = "";
      $("#gasto-monto").value = "";
      $("#gasto-nota").value = "";
      pintar();
      avisar(`Gasto guardado: ${concepto} · ${pesosDec(monto)}`);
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

  /* ---------- Eventos: Ventas ---------- */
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

  $("#gasto-fecha").value = S.hoyISO();
  $("#gasto-fecha").max = S.hoyISO();

  document.addEventListener("stock:sesion", () => { $("#gasto-fecha").value = S.hoyISO(); cargarGastos(true); });
  document.addEventListener("stock:salir", () => { gastos = []; gastosCargados = false; pintar(); });
  document.addEventListener("stock:datos", pintar);
  document.addEventListener("stock:costos", () => { if (!$("#ventas").hidden) asegurarCostos(true); else costosReceta = null; });
  document.addEventListener("stock:vista", e => { if (e.detail === "ventas") { cargarGastos(); asegurarCostos(); pintar(); } });
  pintar();
})();
