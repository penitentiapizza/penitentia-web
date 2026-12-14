/* =========================================================
   PENITENTIA · Inicio
   Lo del día de un vistazo:
     - KPIs en vivo: Cuenta bancaria, Caja efectivo, En freezer, Ventas del mes
     - Hallazgos y alertas del día (stock bajo, comparativa semanal, top variedad,
       pedidos pendientes / por cobrar, vencimientos fijos próximos)
     - Freezer por variedad, Para revisar y Últimas ventas
   ========================================================= */

(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const S = window.STOCK;
  const { esc, pesos, fechaAR, fechaLocal, diasHasta } = S;
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const FLECHA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  const pesosExactos = n => {
    const v = Math.round(Number(n || 0) * 100) / 100;
    const dec = Math.abs(v - Math.trunc(v)) > 0.001 ? 2 : 0;
    return "$ " + v.toLocaleString("es-AR", { minimumFractionDigits: dec, maximumFractionDigits: 2 });
  };

  function pintarHallazgos(pizzas, enFreezer, vendidasMes) {
    const sec = $("#inicio-hallazgos");
    const cont = $("#inicio-hallazgos-lista");
    if (!sec || !cont) return;
    const hoy = S.hoyISO();
    const hoyMs = Date.parse(hoy + "T12:00:00");
    const hallazgos = [];

    // 1. Comparativa últimos 7 días vs 7 días anteriores
    const vendidas = pizzas.filter(p => p.estado === "vendida" && p.vendida_el);
    let ult7 = 0, ant7 = 0, ult7Pesos = 0, ant7Pesos = 0;
    for (const p of vendidas) {
      const f = fechaLocal(p.vendida_el);
      const diff = Math.round((hoyMs - Date.parse(f + "T12:00:00")) / 864e5);
      if (diff >= 0 && diff < 7) { ult7++; ult7Pesos += p.precio_venta || 0; }
      else if (diff >= 7 && diff < 14) { ant7++; ant7Pesos += p.precio_venta || 0; }
    }
    if (ult7 || ant7) {
      const pct = ant7Pesos > 0 ? Math.round(((ult7Pesos - ant7Pesos) / ant7Pesos) * 100) : null;
      const signo = pct != null ? (pct >= 0 ? `+${pct}%` : `${pct}%`) : "";
      hallazgos.push({
        tipo: pct != null && pct < -15 ? "aviso" : "info",
        titulo: "Últimos 7 días",
        texto: `${ult7} u. (${pesos(ult7Pesos)})${signo ? ` · ${signo} vs. semana ant.` : ""}`,
        accion: "data-ir-ventas-lista",
      });
    }

    // 2. Variedad más vendida del mes
    if (vendidasMes.length) {
      const conteo = new Map();
      for (const p of vendidasMes) conteo.set(p.variedad, (conteo.get(p.variedad) || 0) + 1);
      const [topId, topN] = [...conteo.entries()].sort((a, b) => b[1] - a[1])[0];
      hallazgos.push({
        tipo: "info",
        titulo: "Más pedida del mes",
        texto: `${S.porId[topId]?.nombre ?? topId} (${topN} u.)`,
        accion: "data-ir-ventas-lista",
      });
    }

    // 3. Stock bajo en freezer (< 3 unidades, excluyendo prepizza si no hay)
    const bajas = S.VAR.filter(v => v.id !== "prepizza")
      .map(v => ({ nombre: v.nombre, n: enFreezer.filter(p => p.variedad === v.id).length }))
      .filter(x => x.n <= 2);
    if (bajas.length) {
      const sinStock = bajas.filter(x => x.n === 0).map(x => x.nombre);
      const poco = bajas.filter(x => x.n > 0).map(x => `${x.nombre} (${x.n})`);
      const partes = [];
      if (sinStock.length) partes.push(`Sin stock: ${sinStock.slice(0, 3).join(", ")}${sinStock.length > 3 ? "…" : ""}`);
      if (poco.length) partes.push(`Pocas: ${poco.slice(0, 2).join(", ")}`);
      hallazgos.push({
        tipo: "alerta",
        titulo: "Stock bajo en freezer",
        texto: partes.join(" · "),
        accion: 'data-ir="producir"',
      });
    }

    // 4. Pedidos pendientes / Por cobrar / Vencimientos fijos
    const extra = window.VENTAS?.ventasExtra ? window.VENTAS.ventasExtra() : {};
    const pendientesEntrega = vendidas.filter(p => (extra[p.id]?.estadoPedido || "entregado") !== "entregado").length;
    const porCobrar = vendidas.filter(p => extra[p.id]?.pendientePago).reduce((a, p) => a + (p.precio_venta || 0), 0);
    if (pendientesEntrega || porCobrar) {
      const parts = [];
      if (pendientesEntrega) parts.push(`${pendientesEntrega} por entregar`);
      if (porCobrar) parts.push(`${pesos(porCobrar)} por cobrar`);
      hallazgos.push({
        tipo: "alerta",
        titulo: "Seguimiento de ventas",
        texto: parts.join(" · "),
        accion: "data-ir-ventas-lista",
      });
    }

    const fijosPend = window.VENTAS?.fijosPendientes ? window.VENTAS.fijosPendientes() : [];
    const diaHoy = Number(hoy.slice(8, 10));
    const proxFijos = fijosPend.filter(f => f.dia <= diaHoy + 5);
    if (proxFijos.length) {
      hallazgos.push({
        tipo: "alerta",
        titulo: "Vencimientos fijos",
        texto: `${proxFijos.length} pendiente${proxFijos.length > 1 ? "s" : ""} (${proxFijos.map(f => f.concepto).slice(0, 2).join(", ")})`,
        accion: "data-ir-gasto",
      });
    }

    sec.hidden = !hallazgos.length;
    cont.innerHTML = hallazgos.map(h => `
      <button type="button" class="hallazgo hallazgo--${h.tipo}" ${h.accion}>
        <span class="hallazgo__tit">${esc(h.titulo)}</span>
        <span class="hallazgo__txt">${esc(h.texto)}</span>
      </button>
    `).join("");
  }

  function pintar() {
    if ($("#inicio").hidden) return;
    if (window.VENTAS?.asegurarDatos) window.VENTAS.asegurarDatos();
    const pizzas = S.pizzas();
    const hoy = S.hoyISO(), mes = hoy.slice(0, 7);
    const d = new Date(hoy + "T12:00:00");
    const dia = d.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
    $("#inicio-fecha").textContent = dia.charAt(0).toUpperCase() + dia.slice(1);

    const enFreezer = pizzas.filter(p => p.estado === "stock");
    const vendidasMes = pizzas.filter(p => p.estado === "vendida" && p.vendida_el && fechaLocal(p.vendida_el).startsWith(mes));
    const cobradoMes = vendidasMes.reduce((a, p) => a + (p.precio_venta || 0), 0);
    const nomMes = MESES[+mes.slice(5) - 1];

    /* ---------- KPIs rápidos de Inicio ---------- */
    const kpis = $("#inicio-kpis");
    if (kpis) {
      const caja = window.VENTAS?.saldoCaja ? window.VENTAS.saldoCaja() : null;
      const ef = window.VENTAS?.saldoEfectivo ? window.VENTAS.saldoEfectivo() : null;
      const saldoTxt = caja ? (caja.actual < 0 ? "−" : "") + pesosExactos(Math.abs(caja.actual)) : "—";
      const efTxt = ef ? (ef.actual < 0 ? "−" : "") + pesosExactos(Math.abs(ef.actual)) : "—";
      const subCaja = caja && (caja.ventasDespues || caja.gastosDespues)
        ? `+ ${pesosExactos(caja.ventasDespues)} transf. · − ${pesosExactos(caja.gastosDespues)} gastos`
        : "Tocá para ver caja y gastos";
      const subEf = ef && ef.efDespues ? `+ ${pesosExactos(ef.efDespues)} en efectivo` : "Caja física / efectivo";
      const conStock = new Set(enFreezer.map(p => p.variedad)).size;
      const subFreezer = enFreezer.length ? `${conStock} variedad${conStock === 1 ? "" : "es"} con stock` : "Freezer vacío";
      const subMes = vendidasMes.length ? `${vendidasMes.length} unidad${vendidasMes.length === 1 ? "" : "es"} en ${nomMes}` : `Sin ventas en ${nomMes}`;
      kpis.innerHTML = `
        <button type="button" class="resumen__item resumen__item--caja" data-ir="ventas">
          <span class="resumen__num">${saldoTxt}</span>
          <span class="resumen__nombre">Cuenta bancaria</span>
          <span class="resumen__sub">${subCaja}</span>
        </button>
        <button type="button" class="resumen__item" data-ir="ventas">
          <span class="resumen__num">${efTxt}</span>
          <span class="resumen__nombre">Caja efectivo</span>
          <span class="resumen__sub">${subEf}</span>
        </button>
        <button type="button" class="resumen__item" data-ir="stock">
          <span class="resumen__num">${enFreezer.length}</span>
          <span class="resumen__nombre">En freezer</span>
          <span class="resumen__sub">${subFreezer}</span>
        </button>
        <button type="button" class="resumen__item" data-ir-ventas-lista>
          <span class="resumen__num">${pesos(cobradoMes)}</span>
          <span class="resumen__nombre">Ventas · ${nomMes[0].toUpperCase() + nomMes.slice(1)}</span>
          <span class="resumen__sub">${subMes}</span>
        </button>`;
    }

    pintarHallazgos(pizzas, enFreezer, vendidasMes);

    /* ---------- Freezer por variedad ---------- */
    const idsEnLista = new Set(S.VAR.map(v => v.id));
    const extras = [...new Set([...enFreezer, ...vendidasMes].map(p => p.variedad).filter(id => !idsEnLista.has(id)))]
      .map(id => ({ id, nombre: S.porId[id]?.nombre ?? id }));
    $("#inicio-freezer").innerHTML = [...S.VAR, ...extras].map(v => {
      const suyas = enFreezer.filter(p => p.variedad === v.id);
      const primera = suyas.map(p => p.vencimiento).sort()[0];
      const dias = primera ? diasHasta(primera) : null;
      const corta = primera ? fechaAR(primera).slice(0, 5) : "";
      const vence = !primera ? `<span class="tenue">—</span>`
        : dias < 0 ? `<span class="estado estado--vencida" title="Venció el ${fechaAR(primera)}">Vencida ${corta}</span>`
        : dias <= 14 ? `<span class="estado estado--pronto" title="Vence el ${fechaAR(primera)}">${corta} · ${dias === 0 ? "hoy" : `${dias} día${dias === 1 ? "" : "s"}`}</span>`
        : `<span title="${fechaAR(primera)}">${corta}</span>`;
      const vendidas = vendidasMes.filter(p => p.variedad === v.id).length;
      return `<tr class="${suyas.length ? "" : "fila--cero"}">
        <td><button type="button" class="fila-link" data-variedad="${v.id}" aria-label="Ver ${esc(v.nombre)} en el stock">${esc(v.nombre)}</button></td>
        <td class="num fila__num">${suyas.length}</td>
        <td>${vence}</td>
        <td class="num">${vendidas || `<span class="tenue">0</span>`}</td>
      </tr>`;
    }).join("");
    $("#inicio-freezer-total").innerHTML = `<tr><td>Total</td><td class="num fila__num">${enFreezer.length}</td><td></td><td class="num">${vendidasMes.length}</td></tr>`;

    /* ---------- Para revisar ---------- */
    const vencidas = enFreezer.filter(p => diasHasta(p.vencimiento) < 0).length;
    const pronto = enFreezer.filter(p => { const x = diasHasta(p.vencimiento); return x >= 0 && x <= 14; }).length;
    const revision = pizzas.filter(p => p.estado === "revision").length;
    const alertas = [
      vencidas && { txt: `<b>${vencidas}</b> vencida${vencidas > 1 ? "s" : ""} en el freezer`, ir: "stock" },
      pronto && { txt: `<b>${pronto}</b> vence${pronto > 1 ? "n" : ""} en los próximos 14 días`, ir: "stock" },
      revision && { txt: `<b>${revision}</b> en revisión (etiqueta dudosa)`, ir: "revision" },
    ].filter(Boolean);
    $("#inicio-alertas").innerHTML = alertas.length
      ? alertas.map(a => `<li><button type="button" class="alerta" data-estado="${a.ir}"><span>${a.txt}</span>${FLECHA}</button></li>`).join("")
      : `<li class="alertas__ok">Todo en orden: nada vencido, por vencer ni en revisión.</li>`;

    /* ---------- Ventas del mes ---------- */
    $("#inicio-mes").textContent = MESES[+mes.slice(5) - 1];
    const cobrado = vendidasMes.reduce((a, p) => a + (p.precio_venta || 0), 0);
    const clientes = new Set(vendidasMes.map(p => p.cliente).filter(Boolean)).size;
    $("#inicio-total").innerHTML = vendidasMes.length
      ? `<b>${vendidasMes.length}</b> pizza${vendidasMes.length > 1 ? "s" : ""}${cobrado ? ` · <b>${pesos(cobrado)}</b>` : ""}${clientes ? ` · ${clientes} cliente${clientes > 1 ? "s" : ""}` : ""}`
      : "Todavía no hay ventas este mes.";
    const ultimas = pizzas.filter(p => p.estado === "vendida" && p.vendida_el).sort((a, b) => b.vendida_el.localeCompare(a.vendida_el)).slice(0, 5);
    $("#inicio-ultimas").innerHTML = ultimas.map(p => `<li>
        <span class="ultimas__fecha">${fechaAR(fechaLocal(p.vendida_el)).slice(0, 5)}</span>
        <span class="ultimas__que"><b>${esc(S.porId[p.variedad]?.nombre ?? p.variedad)}</b>${p.cliente ? ` · ${esc(p.cliente)}` : ""}</span>
        <span class="ultimas__precio">${p.precio_venta ? pesos(p.precio_venta) : ""}</span>
      </li>`).join("");
  }

  /* ---------- Eventos ---------- */
  $("#inicio").addEventListener("click", e => {
    if (e.target.closest("[data-abrir-venta]")) { window.VENTA.abrir(); return; }
    if (e.target.closest("[data-ir-gasto]")) { S.ir("ventas"); window.VENTAS?.irSub("gastos", { enfocarGasto: true }); return; }
    if (e.target.closest("[data-ir-ventas-lista]")) { S.ir("ventas"); window.VENTAS?.irSub("ventas"); return; }
  });
  $("#inicio-freezer").addEventListener("click", e => { const b = e.target.closest("[data-variedad]"); if (b) S.verStock({ variedad: b.dataset.variedad }); });
  $("#inicio-alertas").addEventListener("click", e => { const b = e.target.closest("[data-estado]"); if (b) S.verStock({ estado: b.dataset.estado }); });
  $("#inicio-vender").addEventListener("submit", e => {
    e.preventDefault();
    const inp = $("#inicio-codigo");
    if (!inp.value.trim()) { window.VENTA.abrir(); return; }
    if (window.VENTA.agregarCodigo(inp.value)) inp.value = "";
  });

  document.addEventListener("stock:datos", pintar);
  document.addEventListener("stock:finanzas", pintar);
  document.addEventListener("stock:vista", e => { if (e.detail === "inicio") pintar(); });
  pintar();
})();
