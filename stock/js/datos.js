/* =========================================================
   Dónde se guardan las pizzas.
   - Con claves en config.js → Supabase (usuarios reales, se ve igual en
     todos los equipos).
   - Sin claves → modo prueba, en este navegador (localStorage).
   Las dos versiones exponen lo mismo: sesion, entrar, salir, listar,
   crear, actualizar.
   ========================================================= */

(function () {
  const cfg = window.STOCK_CONFIG || {};
  const conSupabase = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase);

  /* «jere» → «jere@penitentia.com.ar»: así se entra con un usuario corto */
  const comoEmail = u => (u.includes("@") ? u : u + "@penitentia.com.ar").trim().toLowerCase();

  /* ---------- Supabase ---------- */
  function crearSupabase() {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    const tabla = () => sb.from("pizzas");
    const falla = (error) => { if (error) throw new Error(error.message); };

    return {
      modo: "nube",
      async sesion() {
        const { data } = await sb.auth.getSession();
        return data.session ? { usuario: data.session.user.email.replace("@penitentia.com.ar", "") } : null;
      },
      async entrar(usuario, clave) {
        const { error } = await sb.auth.signInWithPassword({ email: comoEmail(usuario), password: clave });
        if (error) throw new Error(/invalid/i.test(error.message) ? "Usuario o contraseña incorrectos." : error.message);
        return this.sesion();
      },
      async salir() { await sb.auth.signOut(); },
      async listar() {
        const filas = [];
        for (let desde = 0; ; desde += 1000) {
          const { data, error } = await tabla().select("*").order("creada_el", { ascending: false }).range(desde, desde + 999);
          falla(error);
          filas.push(...data);
          if (data.length < 1000) return filas;
        }
      },
      async crear(pizzas) {
        const { data, error } = await tabla().insert(pizzas).select();
        if (error && error.code === "23505") throw Object.assign(new Error("Código repetido"), { repetido: true });
        falla(error);
        return data;
      },
      async actualizar(ids, campos) {
        const { data, error } = await tabla().update(campos).in("id", ids).select();
        falla(error);
        return data;
      },
      /* Borra para siempre; sólo pizzas dadas de baja. Devuelve los id borrados. */
      async eliminar(ids) {
        const { data, error } = await tabla().delete().in("id", ids).eq("estado", "baja").select("id");
        falla(error);
        return data.map(p => p.id);
      },
      /* Códigos de pizzas eliminadas: no se vuelven a usar (la base los anota sola al borrar) */
      async codigosEliminados() {
        const codigos = [];
        for (let desde = 0; ; desde += 1000) {
          const { data, error } = await sb.from("codigos_eliminados").select("codigo").range(desde, desde + 999);
          if (error) { console.warn("Falta la tabla codigos_eliminados (ver supabase.sql):", error.message); return codigos; }
          codigos.push(...data.map(c => c.codigo));
          if (data.length < 1000) return codigos;
        }
      },

      /* Prepizzas: movimientos cargados a mano (producción, venta, pérdida) */
      prepizzas: {
        async listar() {
          const filas = [];
          for (let desde = 0; ; desde += 1000) {
            const { data, error } = await sb.from("prepizzas_movimientos").select("*")
              .order("fecha", { ascending: false }).order("creado_el", { ascending: false }).range(desde, desde + 999);
            if (error) throw Object.assign(new Error(error.message), { faltaTabla: /prepizzas_movimientos/.test(error.message) || error.code === "PGRST205" });
            filas.push(...data);
            if (data.length < 1000) return filas;
          }
        },
        async crear(m) {
          const { data, error } = await sb.from("prepizzas_movimientos").insert(m).select().single();
          falla(error);
          return data;
        },
        async eliminar(id) {
          const { error } = await sb.from("prepizzas_movimientos").delete().eq("id", id);
          falla(error);
        },
      },

      /* Gastos mensuales: compras de insumos, empaque, servicios, etc. */
      gastos: {
        async listar() {
          const filas = [];
          for (let desde = 0; ; desde += 1000) {
            const { data, error } = await sb.from("gastos").select("*")
              .order("fecha", { ascending: false }).order("creado_el", { ascending: false }).range(desde, desde + 999);
            if (error) throw Object.assign(new Error(error.message), { faltaTabla: /gastos/.test(error.message) || error.code === "PGRST205" });
            filas.push(...data);
            if (data.length < 1000) return filas;
          }
        },
        async crear(g) {
          const { data, error } = await sb.from("gastos").insert(g).select().single();
          falla(error);
          return data;
        },
        async eliminar(id) {
          const { error } = await sb.from("gastos").delete().eq("id", id);
          falla(error);
        },
      },

      /* Costos: el libro entero (pestañas con fórmulas) en una sola fila */
      costos: {
        async leer() {
          const { data, error } = await sb.from("costos_libro").select("datos, actualizado_el").eq("id", "principal").maybeSingle();
          if (error) throw Object.assign(new Error(error.message), { faltaTabla: /costos_libro/.test(error.message) || error.code === "PGRST205" });
          return data ? { ...data.datos, actualizado_el: data.actualizado_el } : null;
        },
        async guardar(datos) {
          const { error } = await sb.from("costos_libro").upsert({ id: "principal", datos, actualizado_el: new Date().toISOString() });
          falla(error);
        },
      },

      /* Caja / Cuenta bancaria: saldo base y fecha de corte (se guarda en costos_libro con id «caja») */
      caja: {
        async leer() {
          const { data, error } = await sb.from("costos_libro").select("datos, actualizado_el").eq("id", "caja").maybeSingle();
          if (error) return null;
          return data?.datos || null;
        },
        async guardar(datos) {
          const { error } = await sb.from("costos_libro").upsert({ id: "caja", datos, actualizado_el: new Date().toISOString() });
          falla(error);
        },
      },

      /* Lista de compras: productos pendientes y comprados (se guarda en costos_libro con id «compras») */
      compras: {
        async leer() {
          const { data, error } = await sb.from("costos_libro").select("datos, actualizado_el").eq("id", "compras").maybeSingle();
          if (error) return [];
          return Array.isArray(data?.datos?.items) ? data.datos.items : [];
        },
        async guardar(items) {
          const { error } = await sb.from("costos_libro").upsert({ id: "compras", datos: { items }, actualizado_el: new Date().toISOString() });
          falla(error);
        },
      },

      /* Caja efectivo, metadata de ventas (medio pago/estado/debe), clientes, gastos fijos y mermas (en costos_libro) */
      cajaEfectivo: {
        async leer() {
          const { data, error } = await sb.from("costos_libro").select("datos").eq("id", "caja_efectivo").maybeSingle();
          if (error) return null;
          return data?.datos || null;
        },
        async guardar(datos) {
          const { error } = await sb.from("costos_libro").upsert({ id: "caja_efectivo", datos, actualizado_el: new Date().toISOString() });
          falla(error);
        },
      },
      ventasExtra: {
        async leer() {
          const { data, error } = await sb.from("costos_libro").select("datos").eq("id", "ventas_extra").maybeSingle();
          if (error) return {};
          return data?.datos?.porId && typeof data.datos.porId === "object" ? data.datos.porId : {};
        },
        async guardar(porId) {
          const { error } = await sb.from("costos_libro").upsert({ id: "ventas_extra", datos: { porId }, actualizado_el: new Date().toISOString() });
          falla(error);
        },
      },
      clientes: {
        async leer() {
          const { data, error } = await sb.from("costos_libro").select("datos").eq("id", "clientes").maybeSingle();
          if (error) return [];
          return Array.isArray(data?.datos?.lista) ? data.datos.lista : [];
        },
        async guardar(lista) {
          const { error } = await sb.from("costos_libro").upsert({ id: "clientes", datos: { lista }, actualizado_el: new Date().toISOString() });
          falla(error);
        },
      },
      gastosFijos: {
        async leer() {
          const { data, error } = await sb.from("costos_libro").select("datos").eq("id", "gastos_fijos").maybeSingle();
          if (error) return [];
          return Array.isArray(data?.datos?.lista) ? data.datos.lista : [];
        },
        async guardar(lista) {
          const { error } = await sb.from("costos_libro").upsert({ id: "gastos_fijos", datos: { lista }, actualizado_el: new Date().toISOString() });
          falla(error);
        },
      },
      mermas: {
        async leer() {
          const { data, error } = await sb.from("costos_libro").select("datos").eq("id", "mermas").maybeSingle();
          if (error) return [];
          return Array.isArray(data?.datos?.lista) ? data.datos.lista : [];
        },
        async guardar(lista) {
          const { error } = await sb.from("costos_libro").upsert({ id: "mermas", datos: { lista }, actualizado_el: new Date().toISOString() });
          falla(error);
        },
      },

      /* Catálogo web: lo que ve el público en penitentia.com.ar (sólo las filas con «mostrar») */
      catalogo: {
        async listar() {
          const { data, error } = await sb.from("catalogo").select("*").order("orden").order("nombre");
          if (error) throw Object.assign(new Error(error.message), { faltaTabla: /catalogo/.test(error.message) || error.code === "PGRST205" });
          return data;
        },
        async crear(fila) {
          const { data, error } = await sb.from("catalogo").insert(fila).select().single();
          falla(error);
          return data;
        },
        async actualizar(id, campos) {
          const { data, error } = await sb.from("catalogo").update({ ...campos, actualizado_el: new Date().toISOString() }).eq("id", id).select().single();
          falla(error);
          return data;
        },
        async eliminar(id) {
          const { error } = await sb.from("catalogo").delete().eq("id", id);
          falla(error);
        },
        /* Sube las fotos (800 y 480 px) y devuelve la dirección pública de la grande */
        async subirFoto(nombre, grande, chica) {
          const bucket = sb.storage.from("catalogo");
          for (const [archivo, blob] of [[nombre, grande], chica && [nombre.replace(/-800\.(\w+)$/, "-480.$1"), chica]].filter(Boolean)) {
            const { error } = await bucket.upload(archivo, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
            falla(error);
          }
          return bucket.getPublicUrl(nombre).data.publicUrl;
        },
      },
    };
  }

  /* ---------- Modo prueba (este navegador) ---------- */
  function crearLocal() {
    const K = { pizzas: "penitentia.stock.pizzas", usuario: "penitentia.stock.usuario", sesion: "penitentia.stock.sesion", eliminados: "penitentia.stock.eliminados", prepizzas: "penitentia.stock.prepizzas", gastos: "penitentia.stock.gastos", caja: "penitentia.stock.caja", cajaEfectivo: "penitentia.stock.caja_efectivo", ventasExtra: "penitentia.stock.ventas_extra", clientes: "penitentia.stock.clientes", gastosFijos: "penitentia.stock.gastos_fijos", mermas: "penitentia.stock.mermas", compras: "penitentia.stock.compras", costos: "penitentia.stock.costos", catalogo: "penitentia.stock.catalogo" };
    const leer = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
    const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } };
    const hash = async (texto) => {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("penitentia:" + texto));
      return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
    };

    return {
      modo: "prueba",
      hayUsuario: () => Boolean(leer(K.usuario, null)),
      async sesion() {
        const s = leer(K.sesion, null);
        return s ? { usuario: s } : null;
      },
      async entrar(usuario, clave) {
        const u = usuario.trim().toLowerCase();
        const guardado = leer(K.usuario, null);
        const h = await hash(u + ":" + clave);
        if (!guardado) guardar(K.usuario, { u, h });          // la primera vez se crea el usuario
        else if (guardado.u !== u || guardado.h !== h) throw new Error("Usuario o contraseña incorrectos.");
        guardar(K.sesion, u);
        return { usuario: u };
      },
      async salir() { try { localStorage.removeItem(K.sesion); } catch { /* nada */ } },
      async listar() { return leer(K.pizzas, []); },
      async crear(pizzas) {
        const todas = leer(K.pizzas, []);
        const usados = new Set([...todas.map(p => p.codigo), ...leer(K.eliminados, [])]);
        if (pizzas.some(p => usados.has(p.codigo))) throw Object.assign(new Error("Código repetido"), { repetido: true });
        const ahora = new Date().toISOString();
        const nuevas = pizzas.map(p => ({ id: crypto.randomUUID(), estado: "stock", vendida_el: null, canal: null, nota: null, creada_el: ahora, ...p }));
        guardar(K.pizzas, [...nuevas, ...todas]);
        return nuevas;
      },
      async actualizar(ids, campos) {
        const set = new Set(ids);
        const todas = leer(K.pizzas, []).map(p => (set.has(p.id) ? { ...p, ...campos } : p));
        guardar(K.pizzas, todas);
        return todas.filter(p => set.has(p.id));
      },
      async eliminar(ids) {
        const set = new Set(ids);
        const todas = leer(K.pizzas, []);
        const borradas = todas.filter(p => set.has(p.id) && p.estado === "baja");
        guardar(K.eliminados, [...leer(K.eliminados, []), ...borradas.map(p => p.codigo)]);
        guardar(K.pizzas, todas.filter(p => !borradas.includes(p)));
        return borradas.map(p => p.id);
      },
      async codigosEliminados() { return leer(K.eliminados, []); },

      prepizzas: {
        async listar() {
          return leer(K.prepizzas, []).sort((x, y) => y.fecha.localeCompare(x.fecha) || y.creado_el.localeCompare(x.creado_el));
        },
        async crear(m) {
          const nuevo = { id: crypto.randomUUID(), creado_el: new Date().toISOString(), precio_unitario: null, canal: null, nota: null, ...m };
          guardar(K.prepizzas, [nuevo, ...leer(K.prepizzas, [])]);
          return nuevo;
        },
        async eliminar(id) { guardar(K.prepizzas, leer(K.prepizzas, []).filter(m => m.id !== id)); },
      },

      gastos: {
        async listar() {
          return leer(K.gastos, []).sort((x, y) => y.fecha.localeCompare(x.fecha) || y.creado_el.localeCompare(x.creado_el));
        },
        async crear(g) {
          const nuevo = { id: crypto.randomUUID(), creado_el: new Date().toISOString(), nota: null, ...g };
          guardar(K.gastos, [nuevo, ...leer(K.gastos, [])]);
          return nuevo;
        },
        async eliminar(id) { guardar(K.gastos, leer(K.gastos, []).filter(x => x.id !== id)); },
      },

      costos: {
        async leer() { return leer(K.costos, null); },
        async guardar(datos) {
          try { localStorage.setItem(K.costos, JSON.stringify({ ...datos, actualizado_el: new Date().toISOString() })); }
          catch { throw new Error("No hay lugar en este navegador para guardar los costos."); }
        },
      },

      caja: {
        async leer() { return leer(K.caja, null); },
        async guardar(datos) { guardar(K.caja, datos); },
      },

      compras: {
        async leer() { const v = leer(K.compras, []); return Array.isArray(v) ? v : []; },
        async guardar(items) { guardar(K.compras, items); },
      },

      cajaEfectivo: {
        async leer() { return leer(K.cajaEfectivo, null); },
        async guardar(datos) { guardar(K.cajaEfectivo, datos); },
      },
      ventasExtra: {
        async leer() { const v = leer(K.ventasExtra, {}); return v && typeof v === "object" ? v : {}; },
        async guardar(porId) { guardar(K.ventasExtra, porId); },
      },
      clientes: {
        async leer() { const v = leer(K.clientes, []); return Array.isArray(v) ? v : []; },
        async guardar(lista) { guardar(K.clientes, lista); },
      },
      gastosFijos: {
        async leer() { const v = leer(K.gastosFijos, []); return Array.isArray(v) ? v : []; },
        async guardar(lista) { guardar(K.gastosFijos, lista); },
      },
      mermas: {
        async leer() { const v = leer(K.mermas, []); return Array.isArray(v) ? v : []; },
        async guardar(lista) { guardar(K.mermas, lista); },
      },

      catalogo: {
        async listar() { return leer(K.catalogo, []).sort((x, y) => x.orden - y.orden || x.nombre.localeCompare(y.nombre)); },
        async crear(fila) {
          const todas = leer(K.catalogo, []);
          if (todas.some(f => f.id === fila.id || (fila.receta && f.receta === fila.receta))) throw new Error("Ya existe en el catálogo");
          const nueva = { receta: null, descripcion: "", precio: null, foto: "", mostrar: false, disponible: true, orden: 0, ...fila, actualizado_el: new Date().toISOString() };
          guardar(K.catalogo, [...todas, nueva]);
          return nueva;
        },
        async actualizar(id, campos) {
          const todas = leer(K.catalogo, []).map(f => (f.id === id ? { ...f, ...campos, actualizado_el: new Date().toISOString() } : f));
          guardar(K.catalogo, todas);
          return todas.find(f => f.id === id);
        },
        async eliminar(id) { guardar(K.catalogo, leer(K.catalogo, []).filter(f => f.id !== id)); },
        /* En modo prueba la foto queda en este navegador, como imagen incrustada */
        async subirFoto(nombre, grande) {
          return new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => mal(new Error("No se pudo leer la foto.")); r.readAsDataURL(grande); });
        },
      },
    };
  }

  window.DATOS = conSupabase ? crearSupabase() : crearLocal();
})();
