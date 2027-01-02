(function () {
  "use strict";

  /* El catálogo lo maneja el equipo desde /stock (se guarda en Supabase). Mientras llega se muestra
     la última versión que vio este navegador o, la primera vez, la de productos.js, que también
     queda de respaldo si la base no responde. */
  var NUBE = window.PENITENTIA_CATALOGO_NUBE || {};
  var CLAVE_CATALOGO = "penitentia-catalogo-v1";
  var PRODUCTOS = catalogoGuardado() || window.PENITENTIA_PRODUCTOS || [];
  var CONTACTO = window.PENITENTIA_CONTACTO || {};
  var CLAVE = "penitentia-pedido-v1";
  var CLAVE_DATOS = "penitentia-datos-v1";
  var ENVIO_CFG = window.PENITENTIA_ENVIO_CONFIG || null;
  var ENVIO_DEF = Number(window.PENITENTIA_ENVIO) || 4000;
  var DIA_REPARTO = window.PENITENTIA_DIA_REPARTO || "viernes";
  var envioCalc = { km: null, precio: null, fuente: "" };

  var $ = function (sel, raiz) { return (raiz || document).querySelector(sel); };
  var $$ = function (sel, raiz) { return Array.prototype.slice.call((raiz || document).querySelectorAll(sel)); };

  var formatoPesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
  var pesos = function (n) { return formatoPesos.format(n).replace(/ /g, " "); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var porId = function (id) { return PRODUCTOS.filter(function (p) { return p.id === id; })[0]; };
  // Se puede sumar al carrito si hay stock y tiene precio; sin precio se consulta por WhatsApp
  var vendible = function (p) { return p.disponible !== false && typeof p.precio === "number" && p.precio > 0; };

  /* ---------- Estado del pedido (se guarda en este navegador) ---------- */
  var pedido = leer();

  function leer() {
    try {
      var datos = JSON.parse(localStorage.getItem(CLAVE) || "{}");
      var limpio = {};
      Object.keys(datos).forEach(function (id) {
        var p = porId(id);
        if (p && vendible(p) && datos[id] > 0) limpio[id] = Math.min(99, Math.floor(datos[id]));
      });
      return limpio;
    } catch (e) { return {}; }
  }
  function guardar() {
    try { localStorage.setItem(CLAVE, JSON.stringify(pedido)); } catch (e) { /* modo privado: seguimos sin guardar */ }
  }
  function unidades() { return Object.keys(pedido).reduce(function (t, id) { return t + pedido[id]; }, 0); }
  function subtotal() { return Object.keys(pedido).reduce(function (t, id) { return t + pedido[id] * porId(id).precio; }, 0); }
  function packInfo() {
    var n = unidades();
    if (n >= 10) return { pct: 10, nombre: "Descuento 10% (10+ pizzas)" };
    return { pct: 0, nombre: "" };
  }
  function descuentoPack() {
    var info = packInfo();
    if (!info.pct) return 0;
    return Math.round(subtotal() * (info.pct / 100));
  }
  function tramoParaKm(km) {
    var tramos = (ENVIO_CFG && ENVIO_CFG.tramos) || [];
    for (var i = 0; i < tramos.length; i++) {
      if (km <= tramos[i].hastaKm) return tramos[i];
    }
    return tramos[tramos.length - 1] || { precio: ENVIO_DEF, etiqueta: "" };
  }
  function conEnvio() { var f = document.getElementById("form-pedido"); var e = f && f.querySelector('input[name="entrega"]:checked'); return !!e && e.value === "Envío"; }
  function envioActual() {
    if (!conEnvio()) return 0;
    if (typeof envioCalc.precio === "number") return envioCalc.precio;
    var sel = $("[data-envio-zona]");
    if (sel && sel.value !== "" && Number(sel.value) > 0) return Number(sel.value);
    return null;
  }
  function costoEnvio() { var e = envioActual(); return typeof e === "number" ? e : 0; }
  function total() { return Math.max(0, subtotal() - descuentoPack()) + costoEnvio(); }

  function cambiar(id, cantidad) {
    cantidad = Math.max(0, Math.min(99, cantidad));
    if (cantidad === 0) delete pedido[id]; else pedido[id] = cantidad;
    guardar();
    pintarTodo();
  }

  /* Fotos: si hay versión -480 de una -800.webp, los celulares bajan la chica */
  function chica(foto) { if (!foto) return "img/favicon.svg"; return /-800\.webp$/.test(foto) ? foto.replace(/-800\.webp$/, "-480.webp") : foto; }
  function fuente(foto) {
    if (!/-800\.webp$/.test(foto)) return 'src="' + esc(foto) + '"';
    return 'src="' + esc(foto) + '" srcset="' + esc(chica(foto)) + ' 480w, ' + esc(foto) + ' 800w" sizes="(max-width: 600px) 100vw, (max-width: 1080px) 40vw, 22vw"';
  }

  /* ---------- Catálogo desde /stock (Supabase: sólo lee lo publicado) ---------- */
  function catalogoGuardado() {
    try {
      var c = JSON.parse(localStorage.getItem(CLAVE_CATALOGO) || "null");
      return Array.isArray(c) && c.length ? c : null;
    } catch (e) { return null; }
  }
  function traerCatalogo() {
    if (!NUBE.url || !NUBE.clave || !window.fetch) return;
    var control = "AbortController" in window ? new AbortController() : null;
    var corte = setTimeout(function () { if (control) control.abort(); }, 8000);
    fetch(NUBE.url + "/rest/v1/catalogo?select=id,nombre,descripcion,precio,foto,disponible&order=orden.asc,nombre.asc", {
      headers: { apikey: NUBE.clave, Accept: "application/json" },
      cache: "no-store", signal: control ? control.signal : undefined
    })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (lista) {
        clearTimeout(corte);
        if (!Array.isArray(lista) || !lista.length) return; // vacío: queda lo que ya se ve
        var nuevo = lista.map(function (p) {
          return {
            id: String(p.id), nombre: String(p.nombre || ""), descripcion: String(p.descripcion || ""),
            precio: typeof p.precio === "number" ? p.precio : null, foto: p.foto || "", disponible: p.disponible !== false
          };
        });
        if (JSON.stringify(nuevo) === JSON.stringify(PRODUCTOS)) return;
        PRODUCTOS = nuevo;
        try { localStorage.setItem(CLAVE_CATALOGO, JSON.stringify(nuevo)); } catch (e) { /* sin almacenamiento */ }
        // El pedido sigue con los precios nuevos; se cae lo que ya no se vende
        var antes = pedido;
        pedido = leer();
        Object.keys(antes).forEach(function (id) { var p = porId(id); if (!(id in pedido) && p && vendible(p)) pedido[id] = antes[id]; });
        pintarCatalogo();
        pintarTodo();
      })
      .catch(function () { clearTimeout(corte); }); // sin conexión con la base: queda el respaldo
  }

  /* ---------- Catálogo ---------- */
  var grilla = $("#grilla");
  var seleccion = {}; // cantidad elegida en cada tarjeta antes de agregar

  function pintarCatalogo() {
    grilla.innerHTML = PRODUCTOS.map(function (p) {
      var hay = p.disponible !== false;
      var conPrecio = typeof p.precio === "number" && p.precio > 0; // sin precio: "Consultá el precio" (nunca "$ 0")
      seleccion[p.id] = seleccion[p.id] || 1;
      // Sin foto: la etiqueta azul de Penitentia, como la del freezer
      var foto = p.foto
        ? '<img ' + fuente(p.foto) + ' alt="Pizza ' + esc(p.nombre) + '" loading="lazy" decoding="async" width="800" height="470">'
        : '<img class="pizza__marca" src="img/logo-blanco.svg" alt="" width="700" height="289" loading="lazy">';
      var pie;
      if (hay && !conPrecio) {
        pie = '<p class="pizza__precio pizza__precio--consultar">Consultá el precio</p>' +
              '<a class="pizza__agregar pizza__consultar" target="_blank" rel="noopener" href="' +
                enlaceWa("¡Hola Penitentia! Quería consultar el precio de la pizza " + p.nombre + ".") + '">Consultar</a>';
      } else {
        pie = '<p class="pizza__precio' + (conPrecio ? "" : " pizza__precio--consultar") + '">' + (conPrecio ? pesos(p.precio) : "Consultá el precio") + '</p>' +
              '<div class="cantidad" role="group" aria-label="Cantidad de ' + esc(p.nombre) + '">' +
                '<button type="button" data-menos aria-label="Una menos"' + (hay ? "" : " disabled") + '>−</button>' +
                '<output data-sel>' + seleccion[p.id] + '</output>' +
                '<button type="button" data-mas aria-label="Una más"' + (hay ? "" : " disabled") + '>+</button>' +
              '</div>' +
              '<button type="button" class="pizza__agregar" data-agregar' + (hay ? "" : " disabled") + '>' +
                (hay ? "Agregar" : "Sin stock") +
              '</button>';
      }
      return (
        '<article class="pizza" data-id="' + esc(p.id) + '" data-entra>' +
          '<div class="pizza__foto' + (p.foto ? "" : " pizza__foto--etiqueta") + '">' + foto +
            '<span class="pizza__en-pedido" data-en-pedido hidden></span>' +
            '<span class="pizza__sello">' + (hay ? "Congelada" : "Sin stock") + '</span>' +
          '</div>' +
          '<div class="pizza__cuerpo">' +
            '<h3 class="pizza__nombre">' + esc(p.nombre) + '</h3>' +
            '<p class="pizza__desc">' + esc(p.descripcion) + '</p>' +
            '<div class="pizza__pie">' + pie + '</div>' +
          '</div>' +
        '</article>'
      );
    }).join("");
    pintarEstadoFichas();
  }

  function pintarEstadoFichas() {
    $$(".pizza[data-id]", grilla).forEach(function (card) {
      var q = pedido[card.getAttribute("data-id")] || 0;
      card.classList.toggle("pizza--en-pedido", q > 0);
      var badge = $("[data-en-pedido]", card);
      if (badge) {
        badge.hidden = !q;
        if (q) badge.textContent = q === 1 ? "1 en tu pedido" : q + " en tu pedido";
      }
    });
  }

  grilla.addEventListener("click", function (ev) {
    var tarjeta = ev.target.closest(".pizza");
    if (!tarjeta) return;
    var id = tarjeta.getAttribute("data-id");
    var salida = $("[data-sel]", tarjeta);
    if (!salida) return; // pizzas para consultar: el enlace abre WhatsApp solo
    if (ev.target.closest("[data-mas]")) seleccion[id] = Math.min(20, seleccion[id] + 1);
    else if (ev.target.closest("[data-menos]")) seleccion[id] = Math.max(1, seleccion[id] - 1);
    else if (ev.target.closest("[data-agregar]")) {
      cambiar(id, (pedido[id] || 0) + seleccion[id]);
      confirmarBoton(ev.target.closest("[data-agregar]"));
      avisar(seleccion[id] + " × " + porId(id).nombre + " al pedido");
      seleccion[id] = 1;
      volar(tarjeta); // la foto vuela hasta el botón del pedido y, al llegar, salta el contador
    }
    salida.textContent = seleccion[id];
  });

  function confirmarBoton(boton) {
    boton.textContent = "Sumada";
    boton.classList.add("listo");
    clearTimeout(boton._t);
    boton._t = setTimeout(function () { boton.textContent = "Agregar"; boton.classList.remove("listo"); }, 1400);
  }

  /* ---------- Carrito ---------- */
  var carrito = $("#carrito");
  var velo = $(".velo");
  var lista = $("[data-items]");
  var form = $("[data-form]");
  var ultimoFoco = null;

  function pintarCarrito() {
    var ids = Object.keys(pedido);
    var vacio = ids.length === 0;
    $("[data-vacio]").hidden = !vacio;
    form.hidden = vacio;
    $("[data-pie-carrito]").hidden = vacio;
    var itemsCab = $("[data-items-cab]");
    if (itemsCab) {
      itemsCab.hidden = vacio;
      var nTot = unidades();
      $("[data-items-resumen]").textContent = nTot + (nTot === 1 ? " pizza en tu pedido" : " pizzas en tu pedido");
    }

    lista.innerHTML = ids.map(function (id) {
      var p = porId(id), c = pedido[id];
      return (
        '<li class="item" data-id="' + esc(id) + '">' +
          '<img src="' + esc(chica(p.foto)) + '" alt="" width="64" height="64" decoding="async">' +
          '<div>' +
            '<p class="item__nombre">' + esc(p.nombre) + '</p>' +
            '<p class="item__unit">' + pesos(p.precio) + ' c/u</p>' +
            '<div class="cantidad cantidad--chica" role="group" aria-label="Cantidad de ' + esc(p.nombre) + '" style="margin-top:8px">' +
              '<button type="button" data-menos aria-label="Una menos">−</button>' +
              '<output>' + c + '</output>' +
              '<button type="button" data-mas aria-label="Una más">+</button>' +
            '</div>' +
          '</div>' +
          '<div class="item__der">' +
            '<span class="item__sub">' + pesos(p.precio * c) + '</span>' +
            '<button type="button" class="item__quitar" data-quitar>Quitar</button>' +
          '</div>' +
        '</li>'
      );
    }).join("");

    pintarTotales();
  }
  function pintarTotales() {
    $("[data-subtotal]").textContent = pesos(subtotal());
    var info = packInfo();
    var desc = descuentoPack();
    var filaDesc = $("[data-fila-descuento]");
    if (filaDesc) {
      filaDesc.hidden = !desc;
      if (desc) {
        $("[data-etiqueta-descuento]").textContent = info.nombre;
        $("[data-descuento]").textContent = "−" + pesos(desc);
      }
    }
    var avisoPack = $("[data-pack-aviso]");
    if (avisoPack) {
      if (info.pct) {
        avisoPack.hidden = false;
        avisoPack.textContent = "¡" + info.nombre + " aplicado!";
      } else {
        avisoPack.hidden = true;
      }
    }
    var env = envioActual();
    var txtEnv = "Sin cargo";
    if (conEnvio()) {
      txtEnv = typeof env === "number"
        ? pesos(env) + (envioCalc.km != null ? " (" + envioCalc.km.toFixed(1).replace(".", ",") + " km)" : "")
        : "Según distancia";
    }
    $("[data-envio]").textContent = txtEnv;
    $("[data-total]").textContent = pesos(total());
  }

  lista.addEventListener("click", function (ev) {
    var fila = ev.target.closest(".item");
    if (!fila) return;
    var id = fila.getAttribute("data-id");
    if (ev.target.closest("[data-mas]")) cambiar(id, pedido[id] + 1);
    else if (ev.target.closest("[data-menos]")) cambiar(id, pedido[id] - 1);
    else if (ev.target.closest("[data-quitar]")) cambiar(id, 0);
  });
  var btnVaciar = $("[data-vaciar-carrito]");
  if (btnVaciar) {
    btnVaciar.addEventListener("click", function () {
      if (!unidades()) return;
      pedido = {};
      guardar();
      pintarTodo();
      avisar("Carrito vaciado");
    });
  }

  var cierreT;
  function abrir() {
    clearTimeout(cierreT); // se puede reabrir a mitad del cierre sin que se esconda
    clearTimeout(temporizador);
    var toast = $("[data-toast]");
    if (toast) toast.hidden = true;
    ultimoFoco = document.activeElement;
    carrito.style.transform = "";
    pintarCarrito();
    carrito.hidden = false; velo.hidden = false;
    requestAnimationFrame(function () { carrito.classList.add("abierto"); velo.classList.add("visible"); });
    document.body.style.overflow = "hidden";
    $$("[data-abrir-carrito]").forEach(function (b) { b.setAttribute("aria-expanded", "true"); });
    setTimeout(function () { $(".cerrar", carrito).focus(); }, 60);
  }
  function cerrar() {
    carrito.classList.remove("abierto"); velo.classList.remove("visible");
    document.body.style.overflow = "";
    $$("[data-abrir-carrito]").forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
    carrito.style.transform = "";
    clearTimeout(cierreT);
    cierreT = setTimeout(function () { carrito.hidden = true; velo.hidden = true; }, 470);
    if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
  }
  $$("[data-abrir-carrito]").forEach(function (b) { b.addEventListener("click", abrir); });

  /* Hoja del celular: se arrastra 1:1 con el dedo y se cierra según hacia dónde y qué tan rápido va */
  (function () {
    var asa = $("[data-asa]", carrito);
    var celular = window.matchMedia("(max-width: 600px)");
    var inicio = null, historial = [];
    asa.addEventListener("pointerdown", function (ev) {
      if (!celular.matches || ev.target.closest(".cerrar")) return;
      asa.setPointerCapture(ev.pointerId);
      inicio = ev.clientY; historial = [{ y: ev.clientY, t: ev.timeStamp }];
      carrito.classList.add("arrastrando");
    });
    asa.addEventListener("pointermove", function (ev) {
      if (inicio === null) return;
      var dy = ev.clientY - inicio;
      // Hacia arriba resiste (borde elástico); hacia abajo sigue al dedo
      if (dy < 0) dy = -(Math.abs(dy) * 60) / (60 + Math.abs(dy));
      carrito.style.transform = "translateY(" + dy + "px)";
      historial.push({ y: ev.clientY, t: ev.timeStamp });
      if (historial.length > 5) historial.shift();
    });
    function soltar(ev) {
      if (inicio === null) return;
      var dy = Math.max(0, ev.clientY - inicio);
      var a = historial[0], b = historial[historial.length - 1];
      var vel = b.t > a.t ? (b.y - a.y) / (b.t - a.t) * 1000 : 0; // px/s
      // Proyección de inercia (misma fórmula que el scroll de iOS)
      var proyectado = dy + (vel / 1000) * .998 / (1 - .998);
      inicio = null;
      carrito.classList.remove("arrastrando");
      if (proyectado > carrito.offsetHeight * .45 || vel > 900) {
        carrito.style.transform = "translateY(100%)";
        cerrar();
      } else {
        carrito.style.transform = "";
      }
    }
    asa.addEventListener("pointerup", soltar);
    asa.addEventListener("pointercancel", soltar);
  })();
  $$("[data-cerrar-carrito]").forEach(function (b) { b.addEventListener("click", cerrar); });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && !carrito.hidden) cerrar();
    if (ev.key === "Tab" && !carrito.hidden) atraparFoco(ev);
  });
  function atraparFoco(ev) {
    var focos = $$('button, a[href], input, textarea', carrito).filter(function (el) { return el.offsetParent !== null && !el.disabled; });
    if (!focos.length) return;
    var primero = focos[0], ultimo = focos[focos.length - 1];
    if (ev.shiftKey && document.activeElement === primero) { ev.preventDefault(); ultimo.focus(); }
    else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primero.focus(); }
  }

  /* Dirección solo si elige envío; el total suma el envío según distancia desde Guaymallén */
  var campoDir = $("[data-campo-direccion]");
  var estadoEnvio = $("[data-envio-estado]");
  var zonaWrap = $("[data-envio-zona-wrap]");
  var zonaSel = $("[data-envio-zona]");
  var minEnvio = ENVIO_CFG && ENVIO_CFG.tramos && ENVIO_CFG.tramos.length ? ENVIO_CFG.tramos[0].precio : ENVIO_DEF;
  $$("[data-costo-envio]").forEach(function (el) { el.textContent = "Desde " + pesos(minEnvio); });
  $$("[data-dia-reparto]").forEach(function (el) { el.textContent = DIA_REPARTO; });

  if (zonaSel && ENVIO_CFG && ENVIO_CFG.tramos) {
    zonaSel.innerHTML = '<option value="">Elegí tu zona para calcular…</option>' +
      ENVIO_CFG.tramos.map(function (t) {
        return '<option value="' + t.precio + '">' + esc(t.etiqueta) + " — " + pesos(t.precio) + "</option>";
      }).join("");
  }

  function haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function mostrarEstadoEnvio(txt, mostrarZona) {
    if (estadoEnvio) {
      estadoEnvio.textContent = txt || "";
      estadoEnvio.hidden = !txt;
    }
    if (zonaWrap) zonaWrap.hidden = !mostrarZona;
  }

  function aplicarKm(km, fuente) {
    var kmRed = Math.round(km * 10) / 10;
    var tramo = tramoParaKm(kmRed);
    envioCalc = { km: kmRed, precio: tramo.precio, fuente: fuente };
    if (zonaSel) zonaSel.value = String(tramo.precio);
    mostrarEstadoEnvio("Distancia: " + kmRed.toFixed(1).replace(".", ",") + " km desde Guaymallén → Envío " + pesos(tramo.precio), false);
    pintarTotales();
    pintarIndicadores();
    guardarDatos();
  }

  function rutaKmDesdeCoords(lat, lon) {
    var o = (ENVIO_CFG && ENVIO_CFG.origen) || { lat: -32.9175, lon: -68.7475 };
    var url = "https://router.project-osrm.org/route/v1/driving/" + o.lon + "," + o.lat + ";" + lon + "," + lat + "?overview=false";
    var ctrl = "AbortController" in window ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, 4500);
    return fetch(url, { signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (d) {
        clearTimeout(t);
        if (d && d.routes && d.routes[0] && typeof d.routes[0].distance === "number") return d.routes[0].distance / 1000;
        throw new Error();
      })
      .catch(function () {
        clearTimeout(t);
        return haversineKm(o.lat, o.lon, lat, lon) * 1.28;
      });
  }

  function calcularPorDireccion(dirTxt) {
    var q = (dirTxt || "").trim();
    if (q.length < 4) {
      envioCalc = { km: null, precio: null, fuente: "" };
      mostrarEstadoEnvio("", false);
      pintarTotales(); pintarIndicadores();
      return Promise.resolve(false);
    }
    mostrarEstadoEnvio("Calculando distancia desde Guaymallén…", false);
    var consulta = /mendoza/i.test(q) ? q : q + ", Mendoza, Argentina";
    var url = "https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ar&viewbox=-69.15,-32.65,-68.45,-33.20&bounded=1&q=" + encodeURIComponent(consulta);
    var ctrl = "AbortController" in window ? new AbortController() : null;
    var t = setTimeout(function () { if (ctrl) ctrl.abort(); }, 5500);
    return fetch(url, { headers: { Accept: "application/json" }, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (res) {
        clearTimeout(t);
        if (!Array.isArray(res) || !res.length) throw new Error("no-match");
        return rutaKmDesdeCoords(parseFloat(res[0].lat), parseFloat(res[0].lon));
      })
      .then(function (km) {
        aplicarKm(km, "direccion");
        return true;
      })
      .catch(function () {
        clearTimeout(t);
        envioCalc = { km: null, precio: null, fuente: "" };
        mostrarEstadoEnvio("No pudimos ubicar esa dirección exacta. Elegí tu distancia aproximada:", true);
        pintarTotales(); pintarIndicadores();
        return false;
      });
  }

  var tDir;
  form.direccion.addEventListener("input", function () {
    envioCalc = { km: null, precio: null, fuente: "" };
    clearTimeout(tDir);
    var val = form.direccion.value.trim();
    if (val.length >= 6) tDir = setTimeout(function () { calcularPorDireccion(val); }, 850);
  });
  var btnCalcEnvio = $("[data-calc-envio]");
  if (btnCalcEnvio) btnCalcEnvio.addEventListener("click", function () {
    clearTimeout(tDir);
    if (!form.direccion.value.trim()) { form.direccion.focus(); return; }
    calcularPorDireccion(form.direccion.value);
  });
  var btnGeoEnvio = $("[data-geo-envio]");
  if (btnGeoEnvio) {
    if (!("geolocation" in navigator)) btnGeoEnvio.hidden = true;
    btnGeoEnvio.addEventListener("click", function () {
      mostrarEstadoEnvio("Obteniendo tu ubicación…", false);
      navigator.geolocation.getCurrentPosition(
        function (pos) {
          rutaKmDesdeCoords(pos.coords.latitude, pos.coords.longitude).then(function (km) {
            if (!form.direccion.value.trim()) form.direccion.value = "Ubicación GPS";
            aplicarKm(km, "gps");
          });
        },
        function () {
          mostrarEstadoEnvio("No pudimos acceder a tu ubicación. Elegí tu distancia aproximada:", true);
        },
        { enableHighAccuracy: false, timeout: 6000 }
      );
    });
  }
  if (zonaSel) zonaSel.addEventListener("change", function () {
    envioCalc = { km: null, precio: zonaSel.value ? Number(zonaSel.value) : null, fuente: "zona" };
    pintarTotales(); pintarIndicadores(); guardarDatos();
  });

  form.addEventListener("change", function (ev) {
    if (ev.target.name === "entrega") {
      campoDir.hidden = !conEnvio();
      if (conEnvio() && form.direccion.value.trim() && envioCalc.precio === null) calcularPorDireccion(form.direccion.value);
      pintarTotales(); pintarIndicadores();
    }
    guardarDatos();
  });
  form.addEventListener("input", guardarDatos);

  /* Los datos de entrega también quedan guardados en este navegador */
  function guardarDatos() {
    try {
      localStorage.setItem(CLAVE_DATOS, JSON.stringify({
        nombre: form.nombre.value, direccion: form.direccion.value, notas: form.notas.value,
        entrega: conEnvio() ? "Envío" : "Retiro",
        envioKm: envioCalc.km, envioPrecio: envioCalc.precio,
        zona: zonaSel ? zonaSel.value : ""
      }));
    } catch (e) { /* sin almacenamiento: seguimos igual */ }
  }
  (function leerDatos() {
    try {
      var d = JSON.parse(localStorage.getItem(CLAVE_DATOS) || "null");
      if (d) {
        form.nombre.value = d.nombre || ""; form.direccion.value = d.direccion || ""; form.notas.value = d.notas || "";
        var r = form.querySelector('input[name="entrega"][value="' + (d.entrega === "Envío" ? "Envío" : "Retiro") + '"]');
        if (r) r.checked = true;
        if (typeof d.envioPrecio === "number") {
          envioCalc = { km: typeof d.envioKm === "number" ? d.envioKm : null, precio: d.envioPrecio, fuente: "guardado" };
          if (envioCalc.km != null) mostrarEstadoEnvio("Distancia: " + envioCalc.km.toFixed(1).replace(".", ",") + " km desde Guaymallén → Envío " + pesos(envioCalc.precio), false);
        }
        if (zonaSel && d.zona) zonaSel.value = d.zona;
      }
    } catch (e) { /* datos viejos o dañados: se ignoran */ }
    campoDir.hidden = !conEnvio();
  })();

  /* ---------- Enviar a WhatsApp ---------- */
  form.addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var error = $("[data-error]");
    var nombre = form.nombre.value.trim();
    var entrega = (form.querySelector('input[name="entrega"]:checked') || {}).value || "Retiro";
    var direccion = form.direccion.value.trim();
    var notas = form.notas.value.trim();

    $$(".invalido", form).forEach(function (el) { el.classList.remove("invalido"); });
    if (!unidades()) return;
    if (!nombre) return fallar(form.nombre, "Contanos a nombre de quién va el pedido.");
    if (entrega === "Envío" && !direccion) return fallar(form.direccion, "Falta la dirección para el envío.");
    if (entrega === "Envío" && envioActual() === null) {
      await calcularPorDireccion(direccion);
      if (envioActual() === null) {
        if (zonaWrap) zonaWrap.hidden = false;
        return fallar(zonaSel || form.direccion, "Elegí tu distancia aproximada para calcular el envío.");
      }
    }
    error.hidden = true;

    var dHoy = new Date();
    dHoy.setMinutes(dHoy.getMinutes() - dHoy.getTimezoneOffset());
    var isoHoy = dHoy.toISOString().slice(0, 10);
    var esProgramado = isoHoy >= "2026-12-30" && isoHoy <= "2027-01-20";
    var lineas = [esProgramado ? "¡Hola Penitentia! Quiero *programar este pedido* para cuando vuelvan de las vacaciones (21/01):" : "¡Hola Penitentia! Quiero hacer este pedido:", "", "🍕 *Detalle*"];
    Object.keys(pedido).forEach(function (id) {
      var p = porId(id), c = pedido[id];
      lineas.push("• " + c + " × *" + p.nombre + "* (" + pesos(p.precio) + " c/u) = *" + pesos(p.precio * c) + "*");
    });
    lineas.push("", "💰 *Total*");
    lineas.push("Subtotal pizzas (" + unidades() + "): " + pesos(subtotal()));
    var descWa = descuentoPack();
    if (descWa > 0) lineas.push(packInfo().nombre + ": −" + pesos(descWa));
    var envWa = costoEnvio();
    var kmTxt = envioCalc.km != null ? " (" + envioCalc.km.toFixed(1).replace(".", ",") + " km)" : "";
    lineas.push("Envío" + (entrega === "Envío" ? kmTxt : "") + ": " + (entrega === "Envío" ? pesos(envWa) : "sin cargo (retiro)"));
    lineas.push("*TOTAL: " + pesos(total()) + "*", "", "📦 *Entrega*");
    lineas.push("Nombre: " + nombre);
    lineas.push("Entrega: " + (entrega === "Envío" ? "Envío a domicilio (Reparto: el día " + DIA_REPARTO + ") — " + direccion + kmTxt : "Retiro en domicilio"));
    if (notas) lineas.push("Comentarios: " + notas);

    window.open(enlaceWa(lineas.join("\n")), "_blank", "noopener");

    /* Vaciar el carrito sólo después de confirmar y abrir WhatsApp (mantiene nombre y dirección) */
    pedido = {};
    guardar();
    form.notas.value = "";
    guardarDatos();
    pintarTodo();
    cerrar();
    avisar("Pedido listo en WhatsApp");

    function fallar(campo, texto) {
      error.textContent = texto; error.hidden = false;
      campo.classList.add("invalido"); campo.focus();
    }
  });

  function enlaceWa(texto) {
    return "https://wa.me/" + CONTACTO.whatsapp + (texto ? "?text=" + encodeURIComponent(texto) : "");
  }

  /* ---------- Indicadores ---------- */
  var flotante = $(".flotante");
  function pintarIndicadores() {
    var n = unidades();
    $("[data-contador]").textContent = n;
    var btnCarrito = $(".btn-carrito");
    if (btnCarrito) btnCarrito.setAttribute("aria-label", "Pedido: " + n + (n === 1 ? " pizza" : " pizzas"));
    var txtFlotante = $("[data-texto-flotante]");
    if (txtFlotante) txtFlotante.textContent = "Ver pedido · " + n + (n === 1 ? " pizza" : " pizzas");
    $("[data-total-flotante]").textContent = pesos(total());
    flotante.hidden = n === 0;
    document.body.classList.toggle("con-flotante", n > 0);
  }
  function saltarContador() {
    var c = $("[data-contador]");
    c.classList.remove("salto"); void c.offsetWidth; c.classList.add("salto");
  }
  var temporizador;
  function avisar(texto) {
    var t = $("[data-toast]");
    t.textContent = texto; t.hidden = false;
    t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
    clearTimeout(temporizador);
    temporizador = setTimeout(function () { t.hidden = true; }, 2200);
  }

  function pintarTodo() {
    pintarIndicadores();
    pintarEstadoFichas();
    if (!carrito.hidden) pintarCarrito();
  }

  /* ---------- Contacto ---------- */
  $$("[data-wa]").forEach(function (a) {
    a.href = enlaceWa("¡Hola Penitentia! Quería hacerles una consulta.");
    a.target = "_blank"; a.rel = "noopener";
  });
  $$("[data-wa-visible]").forEach(function (el) { el.textContent = CONTACTO.whatsappVisible; });
  $$("[data-mail]").forEach(function (a) { a.href = "mailto:" + CONTACTO.email + "?subject=" + encodeURIComponent("Consulta desde la web"); });
  $$("[data-ig]").forEach(function (a) { a.href = "https://www.instagram.com/" + CONTACTO.instagram + "/"; });
  $$("[data-anio]").forEach(function (el) { el.textContent = new Date().getFullYear(); });

  /* Menú del celular: se despliega desde la barra y se cierra al elegir, al tocar afuera o con Escape */
  (function () {
    var boton = $("[data-menu-boton]"), menu = $("[data-menu]");
    if (!boton || !menu) return;
    function abrirMenu(si) {
      boton.setAttribute("aria-expanded", si ? "true" : "false");
      boton.setAttribute("aria-label", si ? "Cerrar menú" : "Abrir menú");
      if (si) { menu.hidden = false; requestAnimationFrame(function () { menu.classList.add("abierto"); }); }
      else { menu.classList.remove("abierto"); setTimeout(function () { if (!menu.classList.contains("abierto")) menu.hidden = true; }, 260); }
    }
    boton.addEventListener("click", function () { abrirMenu(boton.getAttribute("aria-expanded") !== "true"); });
    menu.addEventListener("click", function (ev) { if (ev.target.closest("a")) abrirMenu(false); });
    document.addEventListener("click", function (ev) { if (!ev.target.closest("#barra") && boton.getAttribute("aria-expanded") === "true") abrirMenu(false); });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && boton.getAttribute("aria-expanded") === "true") { abrirMenu(false); boton.focus(); } });
  })();

  /* Barra que se comprime: pasa de ancha a píldora centrada al bajar 48 px (y vuelve al subir a 24 px).
     Como un ancho "fit-content" no se puede animar, una copia invisible con la misma ropa (.barra__fantasma)
     mide cuánto ocupa el contenido comprimido y ese número va a --pill-ancho. */
  var barra = $("#barra"), barraIn = $(".barra__in", barra);
  (function () {
    var fantasma = barraIn.cloneNode(true);
    fantasma.className = "barra__in barra__fantasma";
    fantasma.setAttribute("aria-hidden", "true");
    $$("*", fantasma).forEach(function (el) {
      Array.prototype.slice.call(el.attributes).forEach(function (at) { if (/^(id|data-|aria-)/.test(at.name)) el.removeAttribute(at.name); });
      el.tabIndex = -1;
    });
    var menu = $(".menu-movil", fantasma); if (menu) menu.remove();
    barra.appendChild(fantasma);
    function medir() { barraIn.style.setProperty("--pill-ancho", Math.ceil(fantasma.getBoundingClientRect().width) + 2 + "px"); }
    medir();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(medir);
    if ("ResizeObserver" in window) new ResizeObserver(medir).observe(fantasma);
    else window.addEventListener("resize", medir, { passive: true });

    var compacta = false, pend = false;
    function revisar() {
      pend = false;
      var y = window.scrollY;
      if (!compacta && y >= 48) { compacta = true; barraIn.classList.add("compacta"); }
      else if (compacta && y <= 24) { compacta = false; barraIn.classList.remove("compacta"); }
    }
    window.addEventListener("scroll", function () { if (!pend) { pend = true; requestAnimationFrame(revisar); } }, { passive: true });
    revisar();
  })();

  pintarCatalogo();
  pintarTodo();
  traerCatalogo();
  prepararVida();
  irAlEnlace();

  /* Links directos (ej. penitentia.com.ar/#contacto o /hablemos): el catálogo se arma con JS
     y cambia el alto de la página, así que el salto del navegador queda corto. Se repite al cargar. */
  function irAlEnlace() {
    var id = location.hash.slice(1);
    if (!id || id === "inicio") return;
    function saltar() {
      var destino = document.getElementById(id);
      if (!destino) return;
      // Al llegar desde un link se salta directo (sin el desplazamiento suave de la página)
      var raiz = document.documentElement, antes = raiz.style.scrollBehavior;
      raiz.style.scrollBehavior = "auto";
      destino.scrollIntoView({ block: "start" });
      raiz.style.scrollBehavior = antes;
    }
    requestAnimationFrame(saltar);
    window.addEventListener("load", function () { setTimeout(saltar, 60); }, { once: true });
  }
  // Se mide después de la carga, cuando el navegador ya saltó a un #enlace
  if (document.readyState === "complete") requestAnimationFrame(prepararEntradas);
  else window.addEventListener("load", function () { requestAnimationFrame(prepararEntradas); });
  prepararVideo();

  /* ---------- Movimiento: entradas por sección ---------- */
  function prepararEntradas() {
    var quieto = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (quieto || !("IntersectionObserver" in window)) return;
    if (location.hash && location.hash !== "#inicio") return; // llegó a una sección: mostrar todo de una
    var piezas = $$("[data-entra]").filter(function (el) { return el.getBoundingClientRect().top > window.innerHeight * .92; });
    // Escalonado dentro de cada grupo (encabezado, texto, fotos, filas)
    var grupos = new Map();
    piezas.forEach(function (el) {
      var padre = el.parentElement;
      var i = grupos.get(padre) || 0;
      el.style.setProperty("--retraso", Math.min(i, 5) * 80 + "ms");
      grupos.set(padre, i + 1);
      el.classList.add("espera");
    });
    var io = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) { if (e.isIntersecting) mostrar(e.target); });
    }, { rootMargin: "0px 0px -8% 0px", threshold: .12 });
    piezas.forEach(function (el) { io.observe(el); });
    function mostrar(el) { el.classList.remove("espera"); io.unobserve(el); }
    // Red de seguridad: además del observador, revisar al hacer scroll para que nada quede oculto
    var pendiente = false;
    function revisar() {
      pendiente = false;
      var limite = window.innerHeight * .95;
      $$(".espera").forEach(function (el) { if (el.getBoundingClientRect().top < limite) mostrar(el); });
      if (!$(".espera")) window.removeEventListener("scroll", alScroll);
    }
    function alScroll() { if (!pendiente) { pendiente = true; requestAnimationFrame(revisar); setTimeout(revisar, 200); } }
    window.addEventListener("scroll", alScroll, { passive: true });
  }

  /* ---------- Capa de vida (21-oct-2026) ---------- */
  var QUIETO = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var MOUSE = window.matchMedia && matchMedia("(hover: hover) and (pointer: fine)").matches;

  /* La foto de la pizza vuela desde la ficha hasta el botón del pedido (WAAPI: arranca donde está la ficha) */
  function volar(tarjeta) {
    var foto = $(".pizza__foto", tarjeta);
    var celular = window.matchMedia("(max-width: 600px)").matches;
    var destino = celular && !flotante.hidden ? flotante : $(".btn-carrito");
    if (QUIETO || !foto || !destino || !foto.animate) { saltarContador(); return; }
    var a = foto.getBoundingClientRect(), b = destino.getBoundingClientRect();
    var g = foto.cloneNode(true);
    g.className = "vuelo";
    g.style.left = a.left + "px"; g.style.top = a.top + "px"; g.style.width = a.width + "px"; g.style.height = a.height + "px";
    document.body.appendChild(g);
    var dx = (b.left + b.width / 2) - (a.left + a.width / 2);
    var dy = (b.top + b.height / 2) - (a.top + a.height / 2);
    var anim = g.animate(
      [{ transform: "translate3d(0,0,0) scale(1)", opacity: 1 },
       { transform: "translate3d(" + dx + "px," + dy + "px,0) scale(.06)", opacity: .35 }],
      { duration: 620, easing: "cubic-bezier(.77, 0, .175, 1)", fill: "forwards" }
    );
    anim.onfinish = function () { g.remove(); saltarContador(); };
  }

  function prepararVida() {
    if (QUIETO) return;

    /* Chispas del horno: puntitos blancos que suben despacio por la sección de preparación */
    var nido = $("[data-chispas]");
    if (nido && !(navigator.connection && navigator.connection.saveData)) {
      var alto = function () { nido.style.setProperty("--h", nido.offsetHeight + 60 + "px"); };
      alto(); window.addEventListener("resize", alto, { passive: true });
      var n = window.innerWidth < 600 ? 10 : 18, html = "";
      for (var i = 0; i < n; i++) {
        var d = 9 + Math.random() * 8;
        html += '<i class="chispa" style="--x:' + (3 + Math.random() * 94).toFixed(1) + '%;--s:' + (3 + Math.random() * 4).toFixed(1) + 'px;--o:' +
                (.25 + Math.random() * .4).toFixed(2) + ';--d:' + d.toFixed(1) + 's;--r:-' + (Math.random() * d).toFixed(1) + 's;--dx:' + ((Math.random() - .5) * 90).toFixed(0) + 'px"></i>';
      }
      nido.innerHTML = html;
    }

    /* El texto de la portada se queda atrás y se apaga al bajar (solo con mouse: en el celular el scroll manda) */
    var texto = $(".portada__texto"), portada = $(".portada");
    if (MOUSE && texto && portada) {
      var pend = false;
      var mover = function () {
        pend = false;
        var y = window.scrollY, h = portada.offsetHeight;
        if (y > h) { texto.style.transform = ""; texto.style.opacity = ""; return; }
        texto.style.transform = "translate3d(0," + (y * .22).toFixed(1) + "px,0)";
        texto.style.opacity = Math.max(0, 1 - y / (h * .85)).toFixed(3);
      };
      window.addEventListener("scroll", function () { if (!pend) { pend = true; requestAnimationFrame(mover); } }, { passive: true });
      mover();
    }

    /* Foco blanco que sigue al cursor dentro de cada ficha */
    if (MOUSE && grilla) {
      grilla.addEventListener("pointermove", function (ev) {
        var ficha = ev.target.closest(".pizza");
        if (!ficha) return;
        var r = ficha.getBoundingClientRect();
        ficha.style.setProperty("--mx", (ev.clientX - r.left).toFixed(0) + "px");
        ficha.style.setProperty("--my", (ev.clientY - r.top).toFixed(0) + "px");
      }, { passive: true });
    }

    /* Lo que no está en pantalla deja de animarse (ahorra batería) */
    if ("IntersectionObserver" in window) {
      var vivas = $$(".portada, .catalogo, .preparacion, .pie, .cinta");
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { e.target.classList.toggle("fuera", !e.isIntersecting); });
      }, { rootMargin: "120px 0px" });
      vivas.forEach(function (el) { io.observe(el); });
    }
  }

  /* Los videos no se descargan hasta acercarse, corren solo cuando se ven y nunca con movimiento reducido */
  function prepararVideo() {
    var videos = $$("video[data-src]");
    if (!videos.length) return;
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return; // queda la foto fija
    var ahorro = navigator.connection && navigator.connection.saveData;
    if (ahorro) return; // modo ahorro de datos: solo la foto
    videos.forEach(function (v) {
      function cargar() { if (!v.src) { v.src = v.getAttribute("data-src"); } }
      function reproducir() { cargar(); var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      if (!("IntersectionObserver" in window)) { reproducir(); return; }
      new IntersectionObserver(function (e) {
        if (e[0].isIntersecting) reproducir(); else if (v.src) v.pause();
      }, { rootMargin: "300px 0px" }).observe(v);
    });
  }

  /* ---------- Aviso de vacaciones (30/12/2026 al 20/01/2027 inclusive) ---------- */
  (function initVacaciones() {
    var VACACIONES_ACTIVAS = true;
    if (!VACACIONES_ACTIVAS) return;
    var d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    var hoy = d.toISOString().slice(0, 10);
    if (hoy > "2027-01-20") return; // Desde el 21/01/2027 se oculta solo

    var enVacaciones = hoy >= "2026-12-30" && hoy <= "2027-01-20";
    var banner = $("#banner-vacaciones");
    var veloVac = $("#vacaciones-velo");
    var textoVac = $("#vacaciones-texto");

    if (banner) banner.hidden = false;
    if (enVacaciones && textoVac) {
      textoVac.innerHTML = "Estamos de vacaciones hasta el <strong>20 de enero</strong>. Igual podés <strong>programar tu pedido ahora</strong> y lo dejamos agendado para cuando volvamos el <strong>jueves 21 de enero</strong>.";
    }

    if (enVacaciones) {
      var btnWa = $(".btn--wa");
      var notaCarrito = $(".carrito__nota");
      if (btnWa) {
        btnWa.disabled = false;
        btnWa.lastChild.textContent = " Programar pedido por WhatsApp";
      }
      if (notaCarrito) {
        notaCarrito.textContent = "Estamos de vacaciones del 30/12 al 20/01. Podés dejar tu pedido programado por WhatsApp para el jueves 21 de enero.";
      }
    }

    if (veloVac) {
      var yaVisto = false;
      try { yaVisto = sessionStorage.getItem("penitentia-vacaciones-2027") === "1"; } catch (e) { /* nada */ }
      if (!yaVisto) {
        veloVac.hidden = false;
        document.body.style.overflow = "hidden";
      }
      function cerrarVac() {
        veloVac.hidden = true;
        document.body.style.overflow = "";
        try { sessionStorage.setItem("penitentia-vacaciones-2027", "1"); } catch (e) { /* nada */ }
      }
      $$("[data-cerrar-vacaciones]", veloVac).forEach(function (b) { b.addEventListener("click", cerrarVac); });
      veloVac.addEventListener("click", function (ev) { if (ev.target === veloVac) cerrarVac(); });
      document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !veloVac.hidden) cerrarVac(); });
    }
  })();
})();
