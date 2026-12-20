/*
  CATÁLOGO DE PIZZAS CONGELADAS
  ------------------------------------------------------------
  Desde el 02/11/2026 el catálogo se maneja en Acceso equipo → Catálogo
  (penitentia.com.ar/stock): los precios salen solos de Costos y las
  variedades, textos y fotos se cargan ahí. La web lo lee de Supabase.

  Esta lista queda de RESPALDO: se muestra sólo si la base no responde
  (por ejemplo, si Supabase pausó el proyecto). Conviene que no quede
  muy atrasada, pero ya no hace falta editarla para cambiar precios.
*/
window.PENITENTIA_CATALOGO_NUBE = {
  url: "https://mamluwwpypacqczwyzwc.supabase.co",
  clave: "sb_publishable_xp87_PXr1iLeiHvJRPFZAg_mX8s0p-4"   // clave pública: sólo deja leer lo publicado
};

/*
  Campos de cada pizza (en el respaldo y en la base):
  - id:          identificador único, sin espacios ni tildes.
  - nombre:      como aparece en la tarjeta y en el pedido de WhatsApp.
  - descripcion: propuesta de sabor (no reemplaza la lista de ingredientes).
  - precio:      número sin puntos ni signo $ (ej: 11600). Poné null para mostrar
                 "Consultá el precio": la pizza aparece, pero se consulta por WhatsApp.
  - foto:        ruta de la imagen dentro de la carpeta img/ (.webp o .jpg).
                 Dejala vacía ("") y se muestra la etiqueta azul de Penitentia.
                 Si el nombre termina en -800.webp y existe la versión -480.webp,
                 los celulares descargan la chica automáticamente.
  - disponible:  true para mostrarla con botón de compra, false para "Sin stock".
*/
window.PENITENTIA_PRODUCTOS = [
  {
    id: "muzzarella",
    nombre: "Mozzarella",
    descripcion: "Salsa de tomate, mozzarella, aceite de oliva y orégano.",
    precio: 8000,
    foto: "img/p-muzzarella-800.webp",
    disponible: true
  },
  {
    id: "fugazza-con-queso",
    nombre: "Fugazza con queso",
    descripcion: "Salsa de tomate, mozzarella y cebolla.",
    precio: 8800,
    foto: "img/p-fugazza-800.webp",
    disponible: true
  },
  {
    id: "provolone",
    nombre: "Provolone",
    descripcion: "Salsa de tomate, mozzarella y provolone.",
    precio: 10500,
    foto: "",
    disponible: true
  },
  {
    id: "jamon-y-morron",
    nombre: "Jamón y morrón",
    descripcion: "Salsa de tomate, mozzarella, jamón cocido y morrón.",
    precio: 11200,
    foto: "img/p-jamon-800.webp",
    disponible: true
  },
  {
    id: "agridulce",
    nombre: "Agridulce",
    descripcion: "Salsa de tomate, mozzarella, peras, miel levemente picante y queso azul.",
    precio: 10900,
    foto: "img/p-agridulce-800.webp",
    disponible: true
  },
  {
    id: "tropical",
    nombre: "Tropical",
    descripcion: "Salsa de tomate, mozzarella, ananá y jamón cocido.",
    precio: 13700,
    foto: "img/p-tropical-800.webp",
    disponible: true
  },
  {
    id: "americana",
    nombre: "Americana",
    descripcion: "Salsa de tomate, mozzarella, salchicha alemana y panceta.",
    precio: 11500,
    foto: "img/p-americana-800.webp",
    disponible: true
  },
  {
    id: "lomo-ahumado",
    nombre: "Lomo Ahumado",
    descripcion: "Salsa de tomate, mozzarella y lomo ahumado.",
    precio: 11200,
    foto: "",
    disponible: true
  }
];

/* Envío a domicilio por kilómetros desde Tapón Moyano 2100 (Guaymallén),
   calculado según consumo real de Toyota Etios XLS (1.5 nafta) + desgaste.
   El retiro en domicilio no tiene cargo. */
window.PENITENTIA_ENVIO_CONFIG = {
  origen: { lat: -32.9175, lon: -68.7475, nombre: "Tapón Moyano 2100, Guaymallén" },
  respaldo: 4000,
  tramos: [
    { hastaKm: 4, precio: 2000, etiqueta: "Hasta 4 km (Jesús Nazareno, Rodeo de la Cruz, Maipú norte)" },
    { hastaKm: 9, precio: 3000, etiqueta: "4 a 9 km (Villa Nueva, San José, Dorrego, Maipú centro)" },
    { hastaKm: 16, precio: 4000, etiqueta: "9 a 16 km (Ciudad, Sexta Sección, Godoy Cruz, Las Heras sur)" },
    { hastaKm: Infinity, precio: 6000, etiqueta: "Más de 16 km (Chacras de Coria, Luján, Las Heras norte)" }
  ]
};
window.PENITENTIA_ENVIO = 4000;

/* Día de reparto: se muestra en el catálogo, en el carrito y en el mensaje de WhatsApp */
window.PENITENTIA_DIA_REPARTO = "viernes";

/* Datos de contacto: se usan en toda la página */
window.PENITENTIA_CONTACTO = {
  whatsapp: "5492617252048",          // código país 54 + 9 + 261 7252048
  whatsappVisible: "261 725 2048",
  email: "penitentia.oficial@gmail.com",
  instagram: "penitentia.ar",
  // Ubicación: cuando la tengas, pegá el link de Google Maps y la dirección.
  // Mientras esté vacío, en penitentia.com.ar/contacto aparece como "Próximamente".
  ubicacion: "",                      // ej: "https://maps.app.goo.gl/xxxxx"
  ubicacionVisible: ""                // ej: "San Martín 1234, Mendoza"
};
