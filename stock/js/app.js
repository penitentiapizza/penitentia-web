/* =========================================================
   PENITENTIA · Stock y lotes
   Código de cada pizza: AAMMDD-XX-N
     AAMMDD = fecha del lote, XX = variedad, N = número de pizza de ese
     día y variedad (sigue contando si hacés otra tanda el mismo día).
   Vencimiento: 3 meses después de la fecha del lote.
   ========================================================= */

(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const D = window.DATOS;
  const VAR = window.VARIEDADES;
  const VAR_BASE = VAR.map(v => ({ ...v }));
  const porId = Object.fromEntries(VAR_BASE.map(v => [v.id, v]));
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pesos = n => "$ " + Number(n).toLocaleString("es-AR");

  let pizzas = [];
  let eliminados = [];   // códigos de pizzas eliminadas: nunca se reusan
  const filtro = { estado: "stock", variedad: "", texto: "" };
  const elegidas = new Set();

  /* ---------- Fechas ---------- */
  const hoyISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const fechaAR = iso => (iso ? iso.split("-").reverse().join("/") : "—");
  function sumarMeses(iso, meses) {
    const [a, m, d] = iso.split("-").map(Number);
    const ultimo = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();   // 30-nov + 3 = 28-feb, no 2-mar
    const r = new Date(Date.UTC(a, m - 1 + meses, Math.min(d, ultimo)));
    return r.toISOString().slice(0, 10);
  }
  /* Fecha local (AAAA-MM-DD) de un momento guardado en UTC, para agrupar ventas por día y mes */
  const fechaLocal = ts => { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const diasHasta = iso => Math.round((Date.parse(iso) - Date.parse(hoyISO())) / 864e5);
  const prefijo = (iso, v) => iso.slice(2).replaceAll("-", "") + "-" + porId[v].codigo;

  /* ---------- Avisos ---------- */
  let tTostada;
  function avisar(texto, accion) {
    $("#tostada-texto").textContent = texto;
    const b = $("#tostada-accion");
    b.hidden = !accion;
    b.onclick = null;
    if (accion) { b.textContent = accion.texto; b.onclick = () => { ocultarTostada(); accion.fn(); }; }
    $("#tostada").hidden = false;
    requestAnimationFrame(() => $("#tostada").classList.add("visible"));
    clearTimeout(tTostada);
    tTostada = setTimeout(ocultarTostada, accion ? 7000 : 3800);
  }
  function ocultarTostada() { $("#tostada").classList.remove("visible"); setTimeout(() => { $("#tostada").hidden = true; }, 260); }

  /* ---------- Recordar el último peso de cada variedad ---------- */
  const pesoGuardado = id => { try { return localStorage.getItem("penitentia.peso." + id); } catch { return null; } };
  const guardarPeso = (id, g) => { try { localStorage.setItem("penitentia.peso." + id, g); } catch { /* nada */ } };

  /* =========================================================
     PRODUCIR
     ========================================================= */
  function pintarVariedades() {
    $("#variedades").innerHTML = VAR.map(v => {
      const peso = pesoGuardado(v.id) ?? v.peso;
      const foto = v.foto
        ? `<img src="${v.foto}" alt="" width="480" height="282" loading="lazy">`
        : `<span class="variedad__inicial" aria-hidden="true"><img src="../img/favicon.svg" alt=""></span>`;
      return `
      <li class="variedad" data-id="${v.id}">
        <div class="variedad__foto">${foto}</div>
        <div class="variedad__info">
          <h3>${esc(v.nombre)} <span class="variedad__codigo">${v.codigo}</span></h3>
          <p>${esc(v.propuesta)}</p>
          <p class="variedad__stock" data-stock></p>
        </div>
        <div class="variedad__control">
          <div class="cantidad" role="group" aria-label="Cantidad de ${esc(v.nombre)}">
            <button type="button" data-paso="-1" aria-label="Una menos">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>
            </button>
            <input type="number" inputmode="numeric" min="1" max="200" value="1" aria-label="Cantidad" data-cantidad>
            <button type="button" data-paso="1" aria-label="Una más">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12M12 6v12"/></svg>
            </button>
          </div>
          <label class="peso">
            <input type="number" inputmode="numeric" min="1" max="5000" placeholder="—" value="${esc(peso)}" data-peso aria-label="Contenido neto de ${esc(v.nombre)} en gramos">
            <span>g</span>
          </label>
          <button type="button" class="btn btn--azul btn--generar" data-generar>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/></svg>
            <span>Generar e imprimir</span>
          </button>
        </div>
      </li>`;
    }).join("");
  }

  function pintarStockVariedades() {
    $$(".variedad").forEach(li => {
      const enStock = pizzas.filter(p => p.variedad === li.dataset.id && p.estado === "stock");
      const proxima = enStock.map(p => p.vencimiento).sort()[0];
      li.querySelector("[data-stock]").innerHTML = enStock.length
        ? `<b>${enStock.length}</b> en el freezer · la primera vence el ${fechaAR(proxima)}`
        : "Sin pizzas en el freezer";
    });
  }

  function pintarVence() { $("#vence-lote").textContent = fechaAR(sumarMeses($("#fecha-lote").value || hoyISO(), window.MESES_VENCIMIENTO)); }

  async function generar(li, boton) {
    const id = li.dataset.id;
    const cant = Math.max(1, Math.min(200, parseInt(li.querySelector("[data-cantidad]").value, 10) || 1));
    const peso = parseInt(li.querySelector("[data-peso]").value, 10) || null;
    const fecha = $("#fecha-lote").value || hoyISO();
    if (peso) guardarPeso(id, peso);

    boton.disabled = true;
    boton.classList.add("cargando");
    let creadas;
    try {
      for (let intento = 0; intento < 3 && !creadas; intento++) {
        if (intento) [pizzas, eliminados] = await Promise.all([D.listar(), D.codigosEliminados()]);   // alguien más generó en el medio: recalcular
        const pre = prefijo(fecha, id);
        const numeros = [...pizzas.map(p => p.codigo), ...eliminados]
          .filter(c => c.startsWith(pre + "-")).map(c => parseInt(c.slice(pre.length + 1), 10) || 0);
        const ultimo = Math.max(0, ...numeros);
        const nuevas = Array.from({ length: cant }, (_, i) => ({
          codigo: `${pre}-${ultimo + i + 1}`, variedad: id, fecha_lote: fecha, numero: ultimo + i + 1,
          vencimiento: sumarMeses(fecha, window.MESES_VENCIMIENTO), peso,
        }));
        try { creadas = await D.crear(nuevas); } catch (e) { if (!e.repetido) throw e; }
      }
      if (!creadas) throw new Error("No se pudo generar un código nuevo. Probá de nuevo.");
      creadas.sort((a, b) => a.numero - b.numero);
      pizzas = [...creadas, ...pizzas];
      refrescar();
      li.querySelector("[data-cantidad]").value = 1;
      const rango = creadas.length > 1 ? `${creadas[0].codigo} a ${creadas.at(-1).codigo}` : creadas[0].codigo;
      avisar(`${porId[id].nombre}: ${rango}`, { texto: "Ver etiquetas", fn: () => window.imprimirEtiquetas(creadas) });
    } catch (e) {
      avisar("No se guardó: " + e.message);
    } finally {
      boton.disabled = false;
      boton.classList.remove("cargando");
    }
    if (creadas) window.imprimirEtiquetas(creadas).catch(e => avisar("Se guardó, pero no se pudo imprimir: " + e.message));
  }

  $("#variedades").addEventListener("click", e => {
    const li = e.target.closest(".variedad");
    if (!li) return;
    const paso = e.target.closest("[data-paso]");
    if (paso) {
      const inp = li.querySelector("[data-cantidad]");
      inp.value = Math.max(1, Math.min(200, (parseInt(inp.value, 10) || 1) + Number(paso.dataset.paso)));
      actualizarBoton(li);
    }
    const gen = e.target.closest("[data-generar]");
    if (gen) generar(li, gen);
  });
  $("#variedades").addEventListener("input", e => { if (e.target.matches("[data-cantidad]")) actualizarBoton(e.target.closest(".variedad")); });
  function actualizarBoton(li) {
    const n = parseInt(li.querySelector("[data-cantidad]").value, 10) || 1;
    li.querySelector("[data-generar] span").textContent = n > 1 ? `Generar e imprimir ${n}` : "Generar e imprimir";
  }

  /* =========================================================
     STOCK
     ========================================================= */
  function estadoDe(p) {
    if (p.estado === "vendida") return { clase: "vendida", texto: "Vendida" + (p.vendida_el ? " · " + fechaAR(fechaLocal(p.vendida_el)) : "") + (p.cliente ? " · " + p.cliente : "") };
    if (p.estado === "baja") return { clase: "baja", texto: "De baja" };
    if (p.estado === "revision") return { clase: "revision", texto: "En revisión" };
    const d = diasHasta(p.vencimiento);
    if (d < 0) return { clase: "vencida", texto: "Vencida" };
    if (d <= 14) return { clase: "pronto", texto: d === 0 ? "Vence hoy" : `Vence en ${d} día${d === 1 ? "" : "s"}` };
    return { clase: "stock", texto: "En freezer" };
  }

  function pintarResumen() {
    const enStock = pizzas.filter(p => p.estado === "stock");
    $("#num-stock").textContent = enStock.length;
    const enRevision = pizzas.filter(p => p.estado === "revision").length;
    $("#num-revision").textContent = enRevision;
    $("#num-revision").hidden = !enRevision;
    $("#resumen").innerHTML = VAR.map(v => {
      const suyas = enStock.filter(p => p.variedad === v.id);
      const vencidas = suyas.filter(p => diasHasta(p.vencimiento) < 0).length;
      const activa = filtro.variedad === v.id;
      return `<button type="button" class="resumen__item${suyas.length ? "" : " resumen__item--cero"}" data-variedad="${v.id}" aria-pressed="${activa}">
        <span class="resumen__num">${suyas.length}</span>
        <span class="resumen__nombre">${esc(v.nombre)}</span>
        ${vencidas ? `<span class="resumen__alerta">${vencidas} vencida${vencidas > 1 ? "s" : ""}</span>` : ""}
      </button>`;
    }).join("");
  }

  function visibles() {
    const t = filtro.texto.trim().toUpperCase();
    return pizzas
      .filter(p => !filtro.estado || p.estado === filtro.estado)
      .filter(p => !filtro.variedad || p.variedad === filtro.variedad)
      .filter(p => !t || p.codigo.includes(t) || fechaAR(p.fecha_lote).includes(t) || (porId[p.variedad]?.nombre ?? p.variedad).toUpperCase().includes(t))
      .sort((a, b) => filtro.estado === "stock"
        ? a.vencimiento.localeCompare(b.vencimiento) || a.codigo.localeCompare(b.codigo, "es", { numeric: true })
        : b.creada_el.localeCompare(a.creada_el) || b.numero - a.numero);
  }

  function pintarTabla() {
    const lista = visibles();
    for (const id of elegidas) if (!lista.some(p => p.id === id)) elegidas.delete(id);
    $("#filas").innerHTML = lista.map(p => {
      const e = estadoDe(p);
      const REVISAR = `<button type="button" class="btn-icono" data-fila="revision" aria-label="Mandar ${p.codigo} a revisión" title="Mandar a revisión (etiqueta dudosa)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>
          </button>`;
      let acc = p.estado === "stock"
        ? `<button type="button" class="btn-fila" data-fila="vender">Vendida</button>${REVISAR}`
        : p.estado === "revision"
          ? `<button type="button" class="btn-fila" data-fila="stock">Al freezer</button>
          <button type="button" class="btn-fila btn-fila--suave" data-fila="vender">Vendida</button>`
          : `<button type="button" class="btn-fila btn-fila--suave" data-fila="stock">Deshacer</button>`;
      if (p.estado === "baja") acc += `
          <button type="button" class="btn-icono" data-fila="eliminar" aria-label="Eliminar definitivamente ${p.codigo}" title="Eliminar definitivamente">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>
          </button>`;
      return `<tr data-id="${p.id}" class="${elegidas.has(p.id) ? "elegida" : ""}">
        <td class="col-check"><input type="checkbox" ${elegidas.has(p.id) ? "checked" : ""} aria-label="Elegir ${p.codigo}"></td>
        <td class="col-codigo">${p.codigo}</td>
        <td class="col-variedad">${esc(porId[p.variedad]?.nombre ?? p.variedad)}</td>
        <td class="col-lote"><span class="sr-movil">Lote </span>${fechaAR(p.fecha_lote)}</td>
        <td class="col-vence"><span class="sr-movil">Vence </span>${fechaAR(p.vencimiento)}</td>
        <td class="col-estado"><span class="estado estado--${e.clase}">${e.texto}</span></td>
        <td class="col-acc">
          ${acc}
          <button type="button" class="btn-icono" data-fila="imprimir" aria-label="Imprimir etiqueta de ${p.codigo}" title="Imprimir etiqueta">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/></svg>
          </button>
        </td>
      </tr>`;
    }).join("");

    const vacio = $("#vacio");
    vacio.hidden = lista.length > 0;
    if (!lista.length) {
      vacio.innerHTML = pizzas.length
        ? `<p>No hay pizzas con estos filtros.</p><button type="button" class="btn-texto" data-limpiar-filtros>Ver todas</button>`
        : `<img src="../img/h-sale-azul.svg" alt="" width="1369" height="253"><p>Todavía no generaste ningún lote.</p><button type="button" class="btn btn--azul" data-ir="producir">Generar el primero</button>`;
    }
    $("#marcar-todas").checked = lista.length > 0 && lista.every(p => elegidas.has(p.id));
    pintarAcciones();
  }

  function pintarAcciones() {
    const n = elegidas.size;
    const barra = $("#acciones");
    barra.hidden = n === 0;
    $("#acciones-num").textContent = n === 1 ? "1 pizza elegida" : `${n} pizzas elegidas`;
    /* «Eliminar» sólo aparece si todas las elegidas están dadas de baja */
    $("[data-accion=eliminar]").hidden = !n || pizzas.some(p => elegidas.has(p.id) && p.estado !== "baja");
  }

  /* Borrar para siempre (sólo pizzas dadas de baja). No tiene «Deshacer», por eso pregunta antes. */
  async function eliminar(ids) {
    const lista = pizzas.filter(p => ids.includes(p.id) && p.estado === "baja");
    if (!lista.length) return;
    const que = lista.length === 1 ? `la pizza ${lista[0].codigo}` : `${lista.length} pizzas dadas de baja`;
    if (!window.confirm(`¿Eliminar definitivamente ${que}?\n\nSe borra del sistema y no se puede recuperar.`)) return;
    try {
      const borradas = await D.eliminar(lista.map(p => p.id));
      pizzas = pizzas.filter(p => !borradas.includes(p.id));
      borradas.forEach(id => elegidas.delete(id));
      eliminados.push(...lista.filter(p => borradas.includes(p.id)).map(p => p.codigo));
      refrescar();
      avisar(borradas.length === 1 ? `${lista[0].codigo} eliminada` : `${borradas.length} pizzas eliminadas`);
    } catch (e) { avisar("No se pudo eliminar: " + e.message); }
  }

  /* Precio publicado en la web en este momento para cada variedad (del catálogo, no de la web en caché) */
  async function preciosPublicados() {
    const lista = await D.catalogo.listar();
    const clave = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
    return Object.fromEntries(VAR.map(v => {
      const f = lista.find(x => x.id === (v.web || v.id)) || lista.find(x => clave(x.nombre) === clave(v.nombre))
        || lista.find(x => clave(x.nombre).startsWith(clave(v.nombre)) || clave(x.receta).startsWith(clave(v.nombre)));
      return [v.id, f && f.precio > 0 ? f.precio : null];
    }));
  }

  /* Guarda; si la base todavía no tiene alguna columna nueva (falta su SQL), guarda sin ella y lo anota */
  const columnasFaltantes = new Set();
  async function actualizarSeguro(ids, campos) {
    let resto = { ...campos };
    for (const c of columnasFaltantes) delete resto[c];
    for (let intento = 0; intento < 3; intento++) {
      try { return await D.actualizar(ids, resto); }
      catch (e) {
        const c = ["precio_venta", "cliente"].find(k => k in resto && new RegExp(k).test(e.message));
        if (!c) throw e;
        columnasFaltantes.add(c);
        delete resto[c];
      }
    }
    return D.actualizar(ids, resto);
  }

  /* opciones de venta: { cliente, canal, preciosPorId } */
  async function cambiarEstado(ids, estado, { silencio = false, cliente = null, canal = null, preciosPorId = null } = {}) {
    if (!ids.length) return false;
    const antes = pizzas.filter(p => ids.includes(p.id)).map(p => ({ id: p.id, estado: p.estado, vendida_el: p.vendida_el, canal: p.canal, precio_venta: p.precio_venta ?? null, cliente: p.cliente ?? null }));
    let precios = {}, sinPrecio = false;
    if (estado === "vendida") {
      try { precios = await preciosPublicados(); } catch { sinPrecio = true; }
    }
    try {
      let cambiadas;
      if (estado === "vendida") {
        /* Cada pizza con su precio (editado en el panel o el del catálogo): se agrupan por precio */
        const ahora = new Date().toISOString();
        const grupos = new Map();
        for (const id of ids) {
          const v = pizzas.find(p => p.id === id).variedad;
          const editado = preciosPorId && Object.prototype.hasOwnProperty.call(preciosPorId, id) ? preciosPorId[id] : undefined;
          const pr = editado !== undefined ? (editado > 0 ? Math.round(editado) : null) : (precios[v] ?? null);
          if (!pr) sinPrecio = true;
          if (!grupos.has(pr)) grupos.set(pr, []);
          grupos.get(pr).push(id);
        }
        cambiadas = [];
        for (const [pr, suyas] of grupos.entries()) {
          cambiadas.push(...await actualizarSeguro(suyas, { estado, vendida_el: ahora, canal: canal || null, cliente: cliente || null, precio_venta: pr }));
        }
      } else {
        const tenian = k => pizzas.some(p => ids.includes(p.id) && p[k] != null);
        cambiadas = await actualizarSeguro(ids, { estado, vendida_el: null, canal: null, ...(tenian("precio_venta") ? { precio_venta: null } : {}), ...(tenian("cliente") ? { cliente: null } : {}) });
      }
      const m = Object.fromEntries(cambiadas.map(p => [p.id, p]));
      pizzas = pizzas.map(p => m[p.id] ?? p);
      ids.forEach(id => elegidas.delete(id));
      refrescar();
      if (silencio) return true;
      const que = { vendida: "vendida", stock: "de vuelta en el freezer", baja: "dada de baja", revision: "en revisión" }[estado];
      let texto = ids.length === 1 ? `${m[ids[0]].codigo} ${que}` : `${ids.length} pizzas: ${que.replace("vendida", "vendidas").replace("dada", "dadas")}`;
      if (estado === "vendida") {
        const total = cambiadas.reduce((a, p) => a + (p.precio_venta || 0), 0);
        if (cliente && !columnasFaltantes.has("cliente")) texto += ` a ${cliente}`;
        if (total) texto += ` · ${pesos(total)}`;
        if (columnasFaltantes.size) texto += ` (sin ${[...columnasFaltantes].map(c => (c === "cliente" ? "cliente" : "precio")).join(" ni ")}: falta un SQL en Supabase)`;
        else if (sinPrecio) texto += " (alguna sin precio: no la encontré en el catálogo web)";
      }
      avisar(texto, { texto: "Deshacer", fn: () => deshacer(antes) });
      return true;
    } catch (e) {
      avisar("No se guardó: " + (/revision|check constraint/i.test(e.message) ? "falta actualizar la base (parte «PRECIO DE VENTA Y REVISIÓN» de supabase.sql)." : e.message));
      return false;
    }
  }

  async function deshacer(antes) {
    try {
      for (const a of antes) {
        const ahora = pizzas.find(x => x.id === a.id) || {};
        const toca = k => a[k] != null || ahora[k] != null;
        const [p] = await actualizarSeguro([a.id], { estado: a.estado, vendida_el: a.vendida_el, canal: a.canal, ...(toca("precio_venta") ? { precio_venta: a.precio_venta } : {}), ...(toca("cliente") ? { cliente: a.cliente } : {}) });
        pizzas = pizzas.map(x => (x.id === p.id ? p : x));
      }
      refrescar();
      avisar("Listo, quedó como antes.");
    } catch (e) { avisar("No se pudo deshacer: " + e.message); }
  }

  /* Cambiar a quién se vendió (desde Ventas) */
  async function cambiarCliente(id, cliente) {
    const [p] = await actualizarSeguro([id], { cliente: cliente || null });
    if (columnasFaltantes.has("cliente")) throw new Error("falta el SQL «CLIENTE» en Supabase.");
    pizzas = pizzas.map(x => (x.id === p.id ? p : x));
    refrescar();
    return p;
  }

  $("#filas").addEventListener("click", e => {
    const tr = e.target.closest("tr");
    if (!tr) return;
    const id = tr.dataset.id;
    const b = e.target.closest("[data-fila]");
    if (b) {
      if (b.dataset.fila === "imprimir") window.imprimirEtiquetas(pizzas.filter(p => p.id === id));
      else if (b.dataset.fila === "eliminar") eliminar([id]);
      else if (b.dataset.fila === "vender") window.VENTA.agregar([id]);
      else cambiarEstado([id], b.dataset.fila);
      return;
    }
    if (e.target.matches("input[type=checkbox]") || e.target.closest(".col-codigo, .col-variedad")) {
      elegidas.has(id) ? elegidas.delete(id) : elegidas.add(id);
      pintarTabla();
    }
  });
  $("#marcar-todas").addEventListener("change", e => {
    visibles().forEach(p => (e.target.checked ? elegidas.add(p.id) : elegidas.delete(p.id)));
    pintarTabla();
  });

  $("#acciones").addEventListener("click", e => {
    const b = e.target.closest("[data-accion]");
    if (!b) return;
    const ids = [...elegidas];
    const a = b.dataset.accion;
    if (a === "limpiar") { elegidas.clear(); pintarTabla(); }
    else if (a === "imprimir") window.imprimirEtiquetas(pizzas.filter(p => elegidas.has(p.id)).sort((x, y) => x.codigo.localeCompare(y.codigo, "es", { numeric: true })));
    else if (a === "vender") { window.VENTA.agregar(ids); elegidas.clear(); pintarTabla(); }
    else if (a === "eliminar") eliminar(ids);
    else cambiarEstado(ids, a);
  });

  $$("#stock .segmentos button").forEach(b => b.addEventListener("click", () => {
    filtro.estado = b.dataset.estado;
    $$("#stock .segmentos button").forEach(x => x.setAttribute("aria-pressed", x === b));
    elegidas.clear();
    pintarTabla();
  }));
  function pintarFiltroVariedades() {
    const sel = $("#filtro-variedad");
    const actual = sel.value;
    sel.innerHTML = '<option value="">Todas las variedades</option>' + VAR.map(v => `<option value="${v.id}">${esc(v.nombre)}</option>`).join("");
    if ([...sel.options].some(o => o.value === actual)) sel.value = actual;
  }
  pintarFiltroVariedades();
  $("#filtro-variedad").addEventListener("change", e => { filtro.variedad = e.target.value; pintarResumen(); pintarTabla(); });
  $("#resumen").addEventListener("click", e => {
    const b = e.target.closest("[data-variedad]");
    if (!b) return;
    filtro.variedad = filtro.variedad === b.dataset.variedad ? "" : b.dataset.variedad;
    $("#filtro-variedad").value = filtro.variedad;
    pintarResumen(); pintarTabla();
  });
  $("#buscar").addEventListener("input", e => { filtro.texto = e.target.value; pintarTabla(); });
  $("#vacio").addEventListener("click", e => {
    if (e.target.closest("[data-limpiar-filtros]")) {
      Object.assign(filtro, { estado: "", variedad: "", texto: "" });
      $("#buscar").value = ""; $("#filtro-variedad").value = "";
      $$("#stock .segmentos button").forEach(x => x.setAttribute("aria-pressed", x.dataset.estado === ""));
      pintarResumen(); pintarTabla();
    }
  });

  /* =========================================================
     NAVEGACIÓN, INGRESO, ARRANQUE
     ========================================================= */
  const GESTION = ["prepizzas", "costos", "catalogo"];   // en pantallas chicas van dentro de «Más»
  function ir(vista) {
    if (!document.getElementById(vista)?.classList.contains("vista")) vista = "inicio";
    $$(".vista").forEach(v => { v.hidden = v.id !== vista; });
    $$(".pestana[data-ir], .mas__item").forEach(p => (p.dataset.ir === vista ? p.setAttribute("aria-current", "page") : p.removeAttribute("aria-current")));
    const mas = $(".pestana--mas");
    if (GESTION.includes(vista) || (vista === "compras" && window.innerWidth <= 640)) mas.dataset.activa = "";
    else delete mas.dataset.activa;
    cerrarMas();
    try { sessionStorage.setItem("penitentia.vista", vista); } catch { /* nada */ }
    document.dispatchEvent(new CustomEvent("stock:vista", { detail: vista }));
    window.scrollTo({ top: 0 });
  }
  document.addEventListener("click", e => { const b = e.target.closest("[data-ir]"); if (b) ir(b.dataset.ir); });

  /* Menú «Más» (Prepizzas, Costos, Catálogo) cuando no entran en la barra */
  function cerrarMas() { $("#mas").hidden = true; $(".pestana--mas").setAttribute("aria-expanded", "false"); }
  $(".pestana--mas").addEventListener("click", e => {
    e.stopPropagation();
    if (!$("#mas").hidden) return cerrarMas();
    const r = e.currentTarget.getBoundingClientRect(), menu = $("#mas");
    menu.hidden = false;
    e.currentTarget.setAttribute("aria-expanded", "true");
    if (window.innerWidth > 640) { menu.style.top = r.bottom + 8 + "px"; menu.style.left = Math.max(12, Math.min(r.left, window.innerWidth - menu.offsetWidth - 12)) + "px"; }
    else { menu.style.top = ""; menu.style.left = ""; }
    menu.querySelector("button").focus();
  });
  document.addEventListener("click", e => { if (!$("#mas").hidden && !e.target.closest("#mas")) cerrarMas(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#mas").hidden) { cerrarMas(); $(".pestana--mas").focus(); } });
  window.addEventListener("resize", cerrarMas);

  /* Ir al Stock con un filtro ya puesto (desde Inicio) */
  function verStock({ estado = "stock", variedad = "", texto = "" } = {}) {
    Object.assign(filtro, { estado, variedad, texto });
    $("#buscar").value = texto; $("#filtro-variedad").value = variedad;
    $$("#stock .segmentos button").forEach(x => x.setAttribute("aria-pressed", x.dataset.estado === estado));
    elegidas.clear();
    pintarResumen(); pintarTabla();
    ir("stock");
  }

  function refrescar() {
    pintarStockVariedades(); pintarResumen(); pintarTabla();
    pintarClientes();
    document.dispatchEvent(new Event("stock:datos"));
  }

  /* Sugerencias de clientes: los que ya compraron, los más frecuentes primero */
  const clientesExtra = new Map();   // los de Prepizzas (los suma prepizzas.js)
  function clientes() {
    const n = new Map(clientesExtra);
    for (const p of pizzas) if (p.cliente) n.set(p.cliente, (n.get(p.cliente) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).map(([c]) => c);
  }
  function pintarClientes() { $("#lista-clientes").innerHTML = clientes().map(c => `<option value="${esc(c)}"></option>`).join(""); }
  function sumarClientes(lista) { clientesExtra.clear(); for (const c of lista) if (c) clientesExtra.set(c, (clientesExtra.get(c) || 0) + 1); pintarClientes(); }

  /* Lo que usan los demás archivos (inicio.js, venta.js, ventas.js, prepizzas.js) */
  window.STOCK = {
    avisar, hoyISO, fechaAR, fechaLocal, diasHasta, pesos, esc, VAR, porId,
    pizzas: () => pizzas, estadoDe, cambiarEstado, cambiarCliente, preciosPublicados, verStock, ir, clientes, sumarClientes,
    faltan: () => [...columnasFaltantes],   // columnas nuevas que la base todavía no tiene (falta su SQL)
  };

  /* ---------- Sincronizar variedades con Costos → Recetas ---------- */
  const claveTxt = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const slugTxt = s => claveTxt(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pizza";
  const verFoto = f => (!f ? "" : /^(https?:|data:|\.\.\/|\/)/.test(f) ? f : "../" + f);
  const ALERGENOS_DEF = VAR_BASE[0]?.alergenos || "ALÉRGENOS: CONTIENE TRIGO (GLUTEN) Y LECHE.";
  const HORNO_DEF = VAR_BASE[0]?.horno || "7 a 10";
  const CONECTORES = new Set(["DE", "DEL", "CON", "Y", "E", "A", "AL", "LA", "EL", "LOS", "LAS", "EN"]);

  function codigoUnico(nombre, usados) {
    const limpio = claveTxt(nombre).toUpperCase().replace(/[^A-Z0-9\s]/g, " ");
    const todas = limpio.split(/\s+/).filter(Boolean);
    const pal = todas.filter(w => !CONECTORES.has(w));
    const lista = pal.length ? pal : todas;
    const letras = lista.join("");
    const cands = [];
    if (lista.length >= 2) {
      cands.push(lista[0][0] + lista[1][0]);
      if (lista[1].length > 1) cands.push(lista[0][0] + lista[1][1]);
      if (lista[0].length > 1) cands.push(lista[0][1] + lista[1][0]);
    }
    if (letras.length >= 2) {
      cands.push(letras.slice(0, 2));
      for (let i = 2; i < letras.length; i++) cands.push(letras[0] + letras[i]);
    }
    const base1 = letras[0] || "P";
    for (let i = 2; i <= 9; i++) cands.push(base1 + i);
    for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") cands.push(base1 + ch);
    for (const c of cands) {
      if (c.length === 2 && !usados.has(c)) { usados.add(c); return c; }
    }
    let n = 1;
    while (usados.has("P" + n)) n++;
    usados.add("P" + n);
    return "P" + n;
  }

  let syncEnCurso = false, syncPendiente = false;
  async function sincronizarVariedades() {
    if ($("#sistema").hidden || !window.COSTOS?.recetas) return;
    if (syncEnCurso) { syncPendiente = true; return; }
    syncEnCurso = true;
    try {
      const [recetas, catalogo] = await Promise.all([
        window.COSTOS.recetas().catch(() => []),
        D.catalogo.listar().catch(() => []),
      ]);
      if (!recetas.length) return;

      const usadosCod = new Set(VAR_BASE.map(v => v.codigo));
      const usadosId = new Set();
      const nuevas = [];

      for (const r of recetas) {
        const nom = String(r.nombre ?? "").trim();
        if (!nom) continue;
        const cNom = claveTxt(nom);
        const sNom = slugTxt(nom);
        const cat = catalogo.find(x => claveTxt(x.receta) === cNom)
          || catalogo.find(x => claveTxt(x.nombre) === cNom || x.id === sNom);
        const base = VAR_BASE.find(v =>
          claveTxt(v.nombre) === cNom || v.id === sNom || v.web === sNom
          || (cat && (v.id === cat.id || v.web === cat.id))
        );

        let item;
        if (base) {
          item = { ...base };
          if (!item.foto && cat?.foto) item.foto = verFoto(cat.foto);
          usadosId.add(item.id);
        } else {
          let id = sNom, n = 2;
          while (usadosId.has(id)) id = `${sNom}-${n++}`;
          usadosId.add(id);
          const ingLista = Array.isArray(r.ingredientes) ? r.ingredientes.filter(Boolean) : [];
          item = {
            id,
            codigo: codigoUnico(nom, usadosCod),
            nombre: nom,
            peso: "",
            web: cat?.id || id,
            propuesta: (cat?.descripcion || "").trim() || ingLista.join(", "),
            ingredientes: ingLista.length ? ingLista.join(", ") + "." : (cat?.descripcion || "").trim(),
            foto: verFoto(cat?.foto || ""),
            alergenos: ALERGENOS_DEF,
            horno: HORNO_DEF,
          };
        }
        porId[item.id] = item;
        nuevas.push(item);
      }

      /* Mantener siempre Prepizza en Producir / Stock / Ventas aunque no sea un bloque «Receta: …» */
      const prepizzaBase = VAR_BASE.find(v => v.id === "prepizza");
      if (prepizzaBase && !usadosId.has("prepizza")) {
        const catPp = catalogo.find(x => x.id === "prepizza" || claveTxt(x.nombre) === "prepizza");
        const ppItem = { ...prepizzaBase };
        if (!ppItem.foto && catPp?.foto) ppItem.foto = verFoto(catPp.foto);
        porId[ppItem.id] = ppItem;
        nuevas.push(ppItem);
      }

      if (!nuevas.length) return;
      VAR.splice(0, VAR.length, ...nuevas);
      pintarVariedades();
      pintarFiltroVariedades();
      refrescar();
    } finally {
      syncEnCurso = false;
      if (syncPendiente) { syncPendiente = false; sincronizarVariedades(); }
    }
  }
  document.addEventListener("stock:costos", () => sincronizarVariedades());

  async function abrirSistema(sesion) {
    $("#ingreso").hidden = true;
    $("#sistema").hidden = false;
    $("#nombre-usuario").textContent = sesion.usuario;
    $("#chip-prueba").hidden = D.modo !== "prueba";
    try { [pizzas, eliminados] = await Promise.all([D.listar(), D.codigosEliminados()]); } catch (e) { avisar("No se pudieron leer las pizzas: " + e.message); }
    refrescar();
    sincronizarVariedades();
    document.dispatchEvent(new Event("stock:sesion"));
    let vista = "inicio";
    try { vista = sessionStorage.getItem("penitentia.vista") || vista; } catch { /* nada */ }
    ir(vista);
  }

  function abrirIngreso() {
    $("#sistema").hidden = true;
    $("#ingreso").hidden = false;
    $("#nota-prueba").hidden = D.modo !== "prueba";
    $("#form-ingreso [name=usuario]").focus();
  }

  $("#form-ingreso").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target;
    const err = $("#error-ingreso");
    const usuario = f.usuario.value.trim(), clave = f.clave.value;
    if (!usuario || !clave) { err.textContent = "Escribí tu usuario y tu contraseña."; err.hidden = false; return; }
    if (D.modo === "prueba" && !D.hayUsuario() && clave.length < 6) { err.textContent = "Elegí una contraseña de 6 caracteres o más."; err.hidden = false; return; }
    const btn = f.querySelector("button[type=submit]");
    btn.disabled = true; btn.classList.add("cargando");
    try {
      const s = await D.entrar(usuario, clave);
      err.hidden = true; f.reset();
      abrirSistema(s);
    } catch (ex) {
      err.textContent = ex.message; err.hidden = false;
      f.clave.select();
    } finally { btn.disabled = false; btn.classList.remove("cargando"); }
  });

  $("#btn-salir").addEventListener("click", async () => { await D.salir(); pizzas = []; eliminados = []; elegidas.clear(); document.dispatchEvent(new Event("stock:salir")); abrirIngreso(); });

  /* Arranque */
  $("#fecha-lote").value = hoyISO();
  $("#fecha-lote").max = hoyISO();
  $("#fecha-lote").addEventListener("change", pintarVence);
  pintarVariedades();
  pintarVence();

  const cfg = window.STOCK_CONFIG || {};
  if (cfg.SUPABASE_URL && !window.supabase) {
    document.body.innerHTML = '<p class="falla">No se pudo conectar con la base de datos. Revisá la conexión a internet y recargá la página.</p>';
    return;
  }
  D.sesion().then(s => (s ? abrirSistema(s) : abrirIngreso()));
})();
