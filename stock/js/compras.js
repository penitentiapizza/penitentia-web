/* =========================================================
   PENITENTIA · Lista de compras
   Checklist sincronizado entre celular y computadora:
     - Carga rápida de productos por kilo (Kg), unidad o litro (L)
     - Sugerencias y precio estimado desde Costos → Precios Insumos
     - Tildado táctil al ir comprando, copia para WhatsApp y
       paso directo a «Ventas → Gastos» con peso/cantidad precargados
   ========================================================= */

(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const S = window.STOCK;
  const D = window.DATOS;
  const { esc, avisar } = S;

  const clave = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const pesosRed = n => "$ " + Math.round(Number(n || 0)).toLocaleString("es-AR");
  const parseCant = txt => {
    const s = String(txt ?? "").trim().replace(/\s/g, "").replace(",", ".");
    if (!s) return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  };
  const fmtCant = n => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 3 });
  const fmtUnidad = (u, cant) => {
    if (/^kg$/i.test(u)) return "Kg";
    if (/^l$/i.test(u)) return "L";
    if (/^unidad$/i.test(u)) return Number(cant) === 1 ? "unidad" : "unidades";
    return u;
  };
  const fmtUnidadCorta = u => (/^unidad$/i.test(u) ? "u." : u);

  let items = [];
  let cargado = false;
  let cargando = null;
  let unidadActual = "Kg";
  let insumosCostos = [];
  let insumosCargados = false;

  function notificarBadges() {
    const pend = items.filter(x => !x.comprado).length;
    for (const id of ["#num-compras", "#num-compras-mas", "#num-compras-inicio"]) {
      const el = $(id);
      if (!el) continue;
      el.textContent = pend;
      el.hidden = pend === 0;
    }
    document.dispatchEvent(new Event("stock:compras"));
  }

  async function cargar(forzar = false) {
    if (cargando && !forzar) return cargando;
    if (cargado && !forzar) return;
    if (!D?.compras?.leer) return;
    cargando = (async () => {
      try {
        items = await D.compras.leer();
        cargado = true;
      } catch (e) {
        avisar("No se pudo leer la lista de compras: " + e.message);
      } finally {
        cargando = null;
        notificarBadges();
        pintar();
      }
    })();
    return cargando;
  }

  async function guardar(anteriores) {
    try {
      await D.compras.guardar(items);
    } catch (e) {
      if (anteriores) items = anteriores;
      notificarBadges();
      pintar();
      avisar("No se pudo guardar la lista de compras: " + e.message);
      return false;
    }
    return true;
  }

  async function asegurarInsumos(forzar = false) {
    if (insumosCargados && !forzar) return;
    if (!window.COSTOS?.listarInsumos) return;
    try {
      const res = await window.COSTOS.listarInsumos();
      insumosCostos = res?.insumos || [];
      insumosCargados = true;
      const dl = $("#lista-insumos-compras");
      if (dl) dl.innerHTML = insumosCostos.map(i => `<option value="${esc(i.nombre)}"></option>`).join("");
      pintar();
    } catch { /* opcional */ }
  }

  function insumoDe(nombre) {
    const k = clave(nombre);
    return k ? insumosCostos.find(i => clave(i.nombre) === k) || null : null;
  }

  function unidadNormalizadaDeInsumo(u) {
    if (/^kg$/i.test(u)) return "Kg";
    if (/^l$/i.test(u)) return "L";
    return "Unidad";
  }

  function setUnidad(u) {
    unidadActual = ["Kg", "Unidad", "L"].includes(u) ? u : "Kg";
    $$("[data-compra-unidad]").forEach(b => {
      const act = b.dataset.compraUnidad === unidadActual;
      b.setAttribute("aria-checked", String(act));
      b.setAttribute("aria-pressed", String(act));
    });
    const tag = $("#compra-unidad-tag");
    if (tag) tag.textContent = fmtUnidadCorta(unidadActual);
    const inp = $("#compra-cantidad");
    if (inp) {
      inp.placeholder = unidadActual === "Unidad" ? "1" : "1,5";
      if (!inp.value.trim()) inp.value = "1";
    }
  }

  function estimadoDe(item) {
    const ins = insumoDe(item.insumo || item.producto);
    if (!ins || typeof ins.precio !== "number" || ins.precio <= 0) return null;
    if (unidadNormalizadaDeInsumo(ins.unidad) !== item.unidad) return null;
    return Math.round(ins.precio * Number(item.cantidad || 0));
  }

  function pintar() {
    notificarBadges();
    const sec = $("#compras");
    if (!sec || sec.hidden) return;
    if (!cargado && !cargando) cargar();
    if (!insumosCargados) asegurarInsumos();

    const pendientes = items.filter(x => !x.comprado);
    const comprados = items.filter(x => x.comprado);

    /* Resumen superior */
    let totalEst = 0, conEst = 0;
    for (const p of pendientes) {
      const est = estimadoDe(p);
      if (est != null) { totalEst += est; conEst++; }
    }
    const chips = [
      `<span class="gastos-cat">Pendientes <b>${pendientes.length}</b></span>`,
      comprados.length ? `<span class="gastos-cat">Comprados <b>${comprados.length}</b></span>` : "",
      conEst > 0 ? `<span class="gastos-cat">Estimado ref. <b>~ ${pesosRed(totalEst)}</b></span>` : "",
    ].filter(Boolean).join("");
    $("#compras-resumen").innerHTML = chips;

    /* Lista pendiente */
    $("#compras-pendientes").innerHTML = pendientes.map(x => {
      const est = estimadoDe(x);
      const cantTxt = `${fmtCant(x.cantidad)} ${fmtUnidad(x.unidad, x.cantidad)}`;
      const meta = [
        x.nota ? esc(x.nota) : "",
        est != null ? `Ref. ~ ${pesosRed(est)}` : "",
      ].filter(Boolean).join(" · ");
      return `<li class="compra-item" data-id="${x.id}">
        <button type="button" class="compra-check" data-compra-toggle aria-label="Marcar ${esc(x.producto)} como comprado" title="Marcar comprado">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
        </button>
        <div class="compra-item__info" data-compra-toggle>
          <b>${esc(x.producto)}</b>
          ${meta ? `<span class="compra-item__meta">${meta}</span>` : ""}
        </div>
        <span class="compra-cant">${esc(cantTxt)}</span>
        <button type="button" class="btn-icono" data-compra-borrar aria-label="Quitar ${esc(x.producto)}" title="Quitar de la lista">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>
        </button>
      </li>`;
    }).join("");
    $("#compras-vacio").hidden = pendientes.length > 0;

    /* Lista comprados */
    const bloqueComp = $("#compras-bloque-comprados");
    bloqueComp.hidden = comprados.length === 0;
    $("#compras-comprados-titulo").textContent = `Comprados (${comprados.length})`;
    $("#compras-comprados").innerHTML = comprados.map(x => {
      const cantTxt = `${fmtCant(x.cantidad)} ${fmtUnidad(x.unidad, x.cantidad)}`;
      return `<li class="compra-item compra-item--hecho" data-id="${x.id}">
        <button type="button" class="compra-check compra-check--ok" data-compra-toggle aria-label="Devolver ${esc(x.producto)} a pendientes" title="Volver a pendientes">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
        </button>
        <div class="compra-item__info" data-compra-toggle>
          <b>${esc(x.producto)}</b>
          <span class="compra-item__meta">${esc(cantTxt)}${x.nota ? ` · ${esc(x.nota)}` : ""}</span>
        </div>
        <button type="button" class="btn-fila btn-fila--suave" data-compra-gasto title="Cargar este producto como gasto">Cargar gasto</button>
        <button type="button" class="btn-icono" data-compra-borrar aria-label="Quitar ${esc(x.producto)}" title="Quitar">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4h6v3"/></svg>
        </button>
      </li>`;
    }).join("");
  }

  /* ---------- Eventos del formulario ---------- */
  $$("[data-compra-unidad]").forEach(b => b.addEventListener("click", () => setUnidad(b.dataset.compraUnidad)));

  $("#compra-producto").addEventListener("change", e => {
    const ins = insumoDe(e.target.value);
    if (ins) setUnidad(unidadNormalizadaDeInsumo(ins.unidad));
  });

  $$("[data-compra-paso]").forEach(b => b.addEventListener("click", () => {
    const inp = $("#compra-cantidad");
    const cur = parseCant(inp.value);
    const paso = unidadActual === "Unidad" ? 1 : 0.5;
    const base = Number.isFinite(cur) ? cur : 0;
    const next = Math.max(unidadActual === "Unidad" ? 1 : 0.5, Math.round((base + Number(b.dataset.compraPaso) * paso) * 100) / 100);
    inp.value = String(next).replace(".", ",");
  }));

  $("#compras-form").addEventListener("submit", async e => {
    e.preventDefault();
    const producto = $("#compra-producto").value.trim().replace(/\s+/g, " ");
    const cant = parseCant($("#compra-cantidad").value);
    const nota = $("#compra-nota").value.trim().replace(/\s+/g, " ") || null;

    if (!producto) { avisar("Escribí el producto que necesitás comprar."); $("#compra-producto").focus(); return; }
    if (!Number.isFinite(cant) || cant <= 0) { avisar("Escribí una cantidad mayor a 0."); $("#compra-cantidad").focus(); return; }

    const cantLimpia = Math.round(cant * 1000) / 1000;
    const ins = insumoDe(producto);
    const anteriores = items.map(x => ({ ...x }));

    const existente = items.find(x => !x.comprado && clave(x.producto) === clave(producto) && x.unidad === unidadActual);
    let msg;
    if (existente) {
      existente.cantidad = Math.round((Number(existente.cantidad || 0) + cantLimpia) * 1000) / 1000;
      if (nota) existente.nota = existente.nota ? `${existente.nota} · ${nota}` : nota;
      msg = `Sumado a ${existente.producto}: ahora ${fmtCant(existente.cantidad)} ${fmtUnidad(existente.unidad, existente.cantidad)}.`;
    } else {
      items = [{
        id: crypto.randomUUID(),
        producto: ins ? ins.nombre : producto,
        unidad: unidadActual,
        cantidad: cantLimpia,
        nota,
        insumo: ins ? ins.nombre : null,
        comprado: false,
        creado_el: new Date().toISOString(),
      }, ...items];
      msg = `Agregado: ${ins ? ins.nombre : producto} (${fmtCant(cantLimpia)} ${fmtUnidad(unidadActual, cantLimpia)}).`;
    }

    $("#compra-producto").value = "";
    $("#compra-cantidad").value = "1";
    $("#compra-nota").value = "";
    pintar();
    const ok = await guardar(anteriores);
    if (ok) { avisar(msg); $("#compra-producto").focus(); }
  });

  /* ---------- Eventos de las listas ---------- */
  async function manejarLista(e) {
    const li = e.target.closest(".compra-item");
    if (!li) return;
    const id = li.dataset.id;
    const item = items.find(x => x.id === id);
    if (!item) return;

    if (e.target.closest("[data-compra-gasto]")) {
      S.ir("ventas");
      window.VENTAS?.precargarGasto({
        producto: item.producto,
        cantidad: item.cantidad,
        unidad: item.unidad,
        insumo: item.insumo || item.producto,
        nota: item.nota,
      });
      return;
    }

    if (e.target.closest("[data-compra-borrar]")) {
      const anteriores = items.map(x => ({ ...x }));
      items = items.filter(x => x.id !== id);
      pintar();
      await guardar(anteriores);
      return;
    }

    if (e.target.closest("[data-compra-toggle]")) {
      const anteriores = items.map(x => ({ ...x }));
      item.comprado = !item.comprado;
      pintar();
      await guardar(anteriores);
    }
  }

  $("#compras-pendientes").addEventListener("click", manejarLista);
  $("#compras-comprados").addEventListener("click", manejarLista);

  $("#compras-limpiar").addEventListener("click", async () => {
    const n = items.filter(x => x.comprado).length;
    if (!n) return;
    if (!window.confirm(`¿Limpiar ${n === 1 ? "el producto comprado" : `los ${n} productos comprados`} de la lista?`)) return;
    const anteriores = items.map(x => ({ ...x }));
    items = items.filter(x => !x.comprado);
    pintar();
    if (await guardar(anteriores)) avisar("Lista limpia.");
  });

  $("#compras-copiar").addEventListener("click", async () => {
    const pend = items.filter(x => !x.comprado);
    if (!pend.length) { avisar("No hay productos pendientes para copiar."); return; }
    const texto = "Lista de compras · Penitentia\n" + pend.map(x => {
      const cantTxt = `${fmtCant(x.cantidad)} ${fmtUnidad(x.unidad, x.cantidad)}`;
      return `• ${x.producto} — ${cantTxt}${x.nota ? ` (${x.nota})` : ""}`;
    }).join("\n");
    try {
      await navigator.clipboard.writeText(texto);
      avisar("Lista copiada (lista para pegar en WhatsApp).");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = texto; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.append(ta); ta.select();
      try { document.execCommand("copy"); avisar("Lista copiada."); }
      catch { avisar("No se pudo copiar automáticamente."); }
      ta.remove();
    }
  });

  window.COMPRAS = {
    pendientes: () => items.filter(x => !x.comprado).length,
    asegurar: () => cargar(),
  };

  setUnidad("Kg");
  document.addEventListener("stock:sesion", () => cargar(true));
  document.addEventListener("stock:salir", () => { items = []; cargado = false; insumosCostos = []; insumosCargados = false; notificarBadges(); pintar(); });
  document.addEventListener("stock:costos", () => { insumosCargados = false; if (!$("#compras").hidden) asegurarInsumos(true); });
  document.addEventListener("stock:vista", e => { if (e.detail === "compras") { cargar(); asegurarInsumos(); pintar(); } });
  pintar();
})();
