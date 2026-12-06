/* =========================================================
   Etiqueta de cada variedad, igual a las originales en Word de
   «3 - Etiquetas/1 - Mozzarella … 7 - Americana» (100 × 150 mm,
   márgenes de 4 mm), con lote, vencimiento y contenido
   neto ya escritos. Cada pizza sale en su propia hoja.
   Los íconos y el logo son las mismas imágenes de esos Word (assets/etiqueta).
   ========================================================= */

(function () {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fechaAR = iso => iso.split("-").reverse().join("/");
  const A = "assets/etiqueta/";

  function html(p, v) {
    const peso = p.peso ? esc(p.peso) : '<span class="etq__vacio"></span>';
    const bajada = v.bajada || "Pizza congelada lista para tu horno.";
    const pasos = Array.isArray(v.pasos) && v.pasos.length === 3 ? v.pasos : [
      "Conservar en freezer a -18 °C o menos. Mantener la cadena de frío. Una vez descongelada, no volver a congelar.",
      "Retirar todo el envase. Colocar la pizza congelada sobre una bandeja apta para horno y llevar a horno precalentado entre 200 y 220\u00a0°C (250\u00a0°C para una base más crujiente).",
      `Cocinar completamente antes de consumir. El tiempo depende del horno y del producto. Tiempo estimado: ${v.horno} minutos.`
    ];
    return `
<article class="etq">
  <header class="etq__cabecera">
    <img src="${A}logo.png" alt="" width="1200" height="495">
    <p>CONGELADA · A LA PIEDRA</p>
  </header>

  <h1 class="etq__sabor">${esc(v.nombre)}</h1>
  <p class="etq__bajada">${esc(bajada)}</p>

  <section class="etq__datos">
    <div><span class="etq__rotulo">Contenido neto</span><strong>${peso} g</strong></div>
    <div><span class="etq__rotulo">Lote</span><strong class="etq__lote">${esc(p.codigo)}</strong></div>
    <div><span class="etq__rotulo">Vencimiento</span><strong>${fechaAR(p.vencimiento)}</strong></div>
  </section>

  <h2 class="etq__titulo">Conservación y preparación</h2>
  <ul class="etq__pasos">
    <li><img src="${A}frio.png" alt="">${esc(pasos[0])}</li>
    <li><img src="${A}horno.png" alt="">${esc(pasos[1])}</li>
    <li><img src="${A}reloj.png" alt="">${esc(pasos[2])}</li>
  </ul>

  <aside class="etq__punto">
    <span class="etq__punto-tag">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c1.5 3 4.5 4.8 4.5 9.2a4.5 4.5 0 1 1-9 0c0-2 .8-3.6 2-5 .2 1.5 1 2.2 1.8 2.5-.3-2.5.4-4.7.7-6.7z"/><path d="M5 20h14"/></svg>
      <span>Punto<br>ideal</span>
    </span>
    <div class="etq__punto-cuerpo">
      <strong>Consumir preferentemente crocante y no blanda</strong>
      <span>Dejala en el horno hasta que la base esté firme y el borde bien dorado.</span>
    </div>
  </aside>

  <h2 class="etq__titulo">Ingredientes</h2>
  <p class="etq__ingredientes">${esc(v.ingredientes)}</p>
  <p class="etq__alergenos">${esc(v.alergenos)}</p>

  <footer class="etq__pie">
    <img class="etq__qr" src="${A}qr.png" alt="">
    <div>
      <strong>Escaneá y pedí tu próxima Penitentia.</strong>
      <p class="etq__web">penitentia.com.ar</p>
      <p class="etq__red"><img src="${A}whatsapp.png" alt=""><b>261 725 2048</b></p>
      <p class="etq__red"><img src="${A}instagram.png" alt=""><b>@penitentia.ar</b></p>
    </div>
  </footer>
</article>`;
  }

  /* El texto que no entra en una línea se achica hasta entrar (sabor y lote); en em, para seguir a --k */
  function ajustar(el, desde, minimo) {
    let t = desde;
    el.style.fontSize = t + "em";
    while (el.scrollWidth > el.clientWidth && t > minimo) { t -= .02; el.style.fontSize = t + "em"; }
  }

  /* Agranda o ajusta todo (--k) hasta que la etiqueta llene la hoja de 150 mm sin pasarse */
  const ALTO = 150 * 96 / 25.4;
  function llenar(etq) {
    let bajo = .78, alto = 1.6;
    etq.classList.add("midiendo");
    for (let i = 0; i < 12; i++) {
      const k = (bajo + alto) / 2;
      etq.style.setProperty("--k", k);
      if (etq.offsetHeight <= ALTO - 1) bajo = k; else alto = k;
    }
    etq.style.setProperty("--k", bajo.toFixed(3));
    /* Lo que sobra (los renglones crecen de a saltos) se reparte entre los 6 espacios entre bloques */
    etq.style.setProperty("--extra", Math.max(0, (ALTO - 1 - etq.offsetHeight) / 6).toFixed(2) + "px");
    etq.classList.remove("midiendo");
  }

  /* ---------- Vista previa ---------- */
  const previa = document.getElementById("previa");
  const caja = document.getElementById("impresion");
  const conMouse = window.matchMedia("(hover: hover) and (pointer: fine)");
  let volverA = null;

  /* En pantalla la etiqueta se achica para entrar en el ancho (en el papel sale a 100 × 150 mm) */
  function escalar() {
    const etq = caja.querySelector(".etq");
    if (!etq || previa.hidden) return;
    const ancho = 100 * 96 / 25.4;
    caja.style.setProperty("--escala", Math.min(1, (caja.clientWidth - 32) / ancho).toFixed(3));
  }

  function cerrar() {
    previa.hidden = true;
    document.body.classList.remove("con-previa");
    caja.innerHTML = "";
    if (volverA) volverA.focus();
  }

  /* Abre la vista previa con las etiquetas; en la compu además abre la impresión sola */
  window.imprimirEtiquetas = async function (pizzas) {
    volverA = document.activeElement;
    const porId = { ...Object.fromEntries(window.VARIEDADES.map(v => [v.id, v])), ...(window.STOCK?.porId || {}) };
    const respaldo = id => ({ nombre: id, horno: "7 a 10", ingredientes: "", alergenos: "ALÉRGENOS: CONTIENE TRIGO (GLUTEN) Y LECHE." });
    caja.style.setProperty("--escala", 1);
    caja.innerHTML = pizzas.map(p => html(p, porId[p.variedad] || respaldo(p.variedad))).join("");
    document.getElementById("t-previa").textContent = pizzas.length === 1 ? "1 etiqueta" : `${pizzas.length} etiquetas`;
    document.getElementById("previa-nota").hidden = !navigator.standalone;
    previa.hidden = false;
    document.body.classList.add("con-previa");
    previa.scrollTop = 0;
    /* Primero el nombre en una línea, después agrandar hasta llenar la hoja, y otra vez el nombre */
    caja.querySelectorAll(".etq__sabor").forEach(h => ajustar(h, 2.9375, 1.5));
    caja.querySelectorAll(".etq").forEach(llenar);
    caja.querySelectorAll(".etq__sabor").forEach(h => ajustar(h, 2.9375, 1.5));
    caja.querySelectorAll(".etq__lote").forEach(l => ajustar(l, 1.25, .875));
    escalar();
    document.getElementById("previa-imprimir").focus();
    /* Espera a que carguen el logo y los íconos, como mucho 2 segundos */
    const imagenes = Promise.all([...caja.querySelectorAll("img")].map(img => img.decode().catch(() => {})));
    await Promise.race([imagenes, new Promise(r => setTimeout(r, 2000))]);
    if (conMouse.matches && !previa.hidden) window.print();
  };

  document.getElementById("previa-imprimir").addEventListener("click", () => window.print());
  document.getElementById("previa-volver").addEventListener("click", cerrar);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !previa.hidden) cerrar(); });
  window.addEventListener("resize", escalar);
})();
