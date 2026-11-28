/* =========================================================
   PENITENTIA · Ventas
   Las pizzas vendidas: cuándo, a quién, por qué canal y a qué precio
   (el publicado en la web al venderla). Por mes o todo, con resumen
   mensual (facturado, costo de ingredientes y ganancia neta) y totales
   por variedad y por cliente.
   ========================================================= */

(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const S = window.STOCK;
  const D = window.DATOS;
  const { esc, pesos, fechaAR, fechaLocal, avisar } = S;
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const nombreMes = ym => { const [a, m] = ym.split("-"); return `${MESES[+m - 1][0].toUpperCase()}${MESES[+m - 1].slice(1)} ${a}`; };
  const clave = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

  let periodo = S.hoyISO().slice(0, 7);   // "2026-11" o "" para todo
  let cliente = "";
  let editando = null;

  /* Costos de ingredientes por receta (desde Costos) y catálogo (para enlazar variedad → receta) */
  let costosReceta = null;   // null = sin cargar, {} = cargado
  let catalogoLista = [];
  let cargandoCostos = null;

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

  function pintarPeriodos() {
    const sel = $("#ventas-periodo");
    const meses = [...new Set([S.hoyISO().slice(0, 7), ...vendidas().map(p => fechaLocal(p.vendida_el).slice(0, 7))])].sort().reverse();
    sel.innerHTML = meses.map(ym => `<option value="${ym}">${nombreMes(ym)}</option>`).join("") + `<option value="">Todo</option>`;
    sel.value = periodo;
  }

  function corte(lista, llave, nombre) {
    const g = new Map();
    for (const p of lista) { const k = llave(p); const x = g.get(k) || { n: 0, total: 0 }; x.n++; x.total += p.precio_venta || 0; g.set(k, x); }
    return [...g.entries()].sort((a, b) => b[1].n - a[1].n || b[1].total - a[1].total).map(([k, x]) => ({ k, nombre: nombre(k), ...x }));
  }

  function pintarMensual() {
    const tbody = $("#ventas-mensual");
    const tfoot = $("#ventas-mensual-total");
    const nota = $("#ventas-mensual-nota");
    const todas = filtrarCliente(vendidas());
    if (!todas.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="tenue">Sin ventas registradas</td></tr>`;
      tfoot.innerHTML = "";
      nota.textContent = "";
      return;
    }

    const porMes = new Map();
    let sinReceta = 0;
    const hayCostos = costosReceta && Object.keys(costosReceta).length > 0;

    for (const p of todas) {
      const ym = fechaLocal(p.vendida_el).slice(0, 7);
      const m = porMes.get(ym) || { n: 0, facturado: 0, ing: 0, conIng: 0, sinIng: 0 };
      m.n++;
      m.facturado += p.precio_venta || 0;
      const c = costoIngredientesDe(p.variedad);
      if (typeof c === "number") { m.ing += c; m.conIng++; }
      else { m.sinIng++; if (hayCostos) sinReceta++; }
      porMes.set(ym, m);
    }

    const meses = [...porMes.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    let totN = 0, totFact = 0, totIng = 0, totConIng = 0;

    tbody.innerHTML = meses.map(([ym, m]) => {
      totN += m.n; totFact += m.facturado; totIng += m.ing; totConIng += m.conIng;
      const ingRed = Math.round(m.ing);
      const queda = m.facturado - ingRed;
      const ingTxt = !costosReceta ? "…" : (m.conIng ? pesos(ingRed) : "—");
      const quedaTxt = !costosReceta ? "…" : (m.conIng ? pesos(queda) : "—");
      const clsQueda = costosReceta && m.conIng && queda < 0 ? " num ventas__queda-neg" : " num";
      return `<tr${periodo === ym ? ' class="elegida"' : ""}>
        <td><button type="button" class="fila-link" data-mes="${ym}" aria-pressed="${periodo === ym}">${nombreMes(ym)}</button></td>
        <td class="num">${m.n}</td>
        <td class="num">${pesos(m.facturado)}</td>
        <td class="num">${ingTxt}</td>
        <td class="${clsQueda}">${quedaTxt}</td>
      </tr>`;
    }).join("");

    const totIngRed = Math.round(totIng);
    const totQueda = totFact - totIngRed;
    tfoot.innerHTML = `<tr>
      <td>Total</td>
      <td class="num">${totN}</td>
      <td class="num">${pesos(totFact)}</td>
      <td class="num">${!costosReceta ? "…" : (totConIng ? pesos(totIngRed) : "—")}</td>
      <td class="${costosReceta && totConIng && totQueda < 0 ? "num ventas__queda-neg" : "num"}">${!costosReceta ? "…" : (totConIng ? pesos(totQueda) : "—")}</td>
    </tr>`;

    if (!costosReceta) nota.textContent = "Calculando costo de ingredientes…";
    else if (!hayCostos) nota.textContent = "Cargá tu planilla en Costos para descontar ingredientes.";
    else if (sinReceta) nota.textContent = `${sinReceta} pizza${sinReceta > 1 ? "s" : ""} sin receta coincidente en Costos.`;
    else nota.textContent = "Según las recetas actuales en Costos.";
  }

  function pintar() {
    if ($("#ventas").hidden) return;
    if (costosReceta === null && !cargandoCostos) asegurarCostos();
    pintarPeriodos();
    $("#ventas-falta").hidden = !S.faltan().includes("cliente");
    const base = delPeriodo();
    const lista = visibles();

    const cobrado = lista.reduce((a, p) => a + (p.precio_venta || 0), 0);
    const sinPrecio = lista.filter(p => !p.precio_venta).length;
    const nClientes = new Set(lista.map(p => p.cliente).filter(Boolean)).size;
    $("#ventas-total").innerHTML = lista.length
      ? `<b>${lista.length}</b> pizza${lista.length > 1 ? "s" : ""} vendida${lista.length > 1 ? "s" : ""}${cobrado ? ` · <b>${pesos(cobrado)}</b>` : ""}${nClientes ? ` · ${nClientes} cliente${nClientes > 1 ? "s" : ""}` : ""}${sinPrecio ? ` <span class="tenue">(${sinPrecio} sin precio)</span>` : ""}`
      : "";

    pintarMensual();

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
        <td class="col-acc"><button type="button" class="btn-fila btn-fila--suave" data-accion="anular" title="La pizza vuelve al freezer">Anular</button></td>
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

  /* ---------- Eventos ---------- */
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
      if (!window.confirm(`¿Anular la venta de ${p.codigo}${p.cliente ? " a " + p.cliente : ""}?

La pizza vuelve al freezer.`)) return;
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

  /* Descargar para Excel (CSV con ; y coma decimal) */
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

  document.addEventListener("stock:datos", pintar);
  document.addEventListener("stock:costos", () => { if (!$("#ventas").hidden) asegurarCostos(true); else costosReceta = null; });
  document.addEventListener("stock:vista", e => { if (e.detail === "ventas") { asegurarCostos(); pintar(); } });
  pintar();
})();