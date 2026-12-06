/**
 * Recibe las consultas de tasación de llamaloafer.com.ar y las guarda en una
 * planilla de Google de Fernando. Es lo que permite que la web solo diga
 * "me llegó" cuando la consulta de verdad quedó guardada.
 *
 * Por qué hace falta: GitHub Pages es hosting estático, no puede correr nada
 * del lado del servidor. El Formulario de Google sí recibe POST desde el
 * navegador, pero solo con mode:"no-cors", y esa respuesta es opaca: no se
 * puede leer el status, así que no prueba nada. Este Web App contesta JSON
 * con CORS, y eso sí se puede verificar desde la página.
 *
 * No hay ninguna credencial en el navegador: el script corre con la cuenta de
 * Fernando y la página solo conoce la URL /exec.
 *
 * ---------------------------------------------------------------------------
 * CÓMO DEJARLO ANDANDO (una vez, 5 minutos)
 *
 *  1. Abrí la planilla donde querés las consultas (puede ser la misma que ya
 *     llena el Formulario de Google, o una nueva).
 *  2. Extensiones → Apps Script. Borrá lo que haya y pegá este archivo.
 *  3. Cambiá HOJA si la pestaña no se llama "Consultas".
 *  4. Implementar → Nueva implementación → tipo "Aplicación web".
 *       Ejecutar como:        Yo (fcastro@...)
 *       Quién tiene acceso:   Cualquier persona
 *     (hace falta "cualquier persona" porque el que manda el POST es el
 *      navegador del visitante, que no está logueado con tu cuenta)
 *  5. Copiá la URL que termina en /exec.
 *  6. En index.html, pegala en ENDPOINT_CONSULTAS.
 *  7. Solo si querés que Castro AI se traiga las consultas:
 *     Configuración del proyecto → Propiedades del script → agregar
 *       CLAVE_LECTURA = una frase larga inventada por vos
 *     y escribir esa misma frase en los Ajustes de Castro AI, en el teléfono.
 *     Mientras esa propiedad no exista, nadie puede leer las consultas por GET.
 *
 * Cada vez que cambies este código hay que crear una implementación NUEVA
 * (o editar la existente y subirle la versión): si no, sigue corriendo la vieja.
 *
 * ---------------------------------------------------------------------------
 * CONTRATO CON LA PÁGINA
 *
 * Entra  (POST, cuerpo JSON como text/plain para no disparar el preflight):
 *   { id, nombre, contacto, detalle, origen, cuando }
 *
 * Sale:
 *   { ok:true,  guardado:true, duplicado:false, ref:"a1b2c3d4" }   fila nueva
 *   { ok:true,  guardado:true, duplicado:true,  ref:"a1b2c3d4" }   ya estaba
 *   { ok:false, error:"..." }                                      no se guardó
 *
 * La página solo confirma cuando llegan ok:true Y guardado:true. Cualquier
 * otra cosa —incluido no poder leer la respuesta— se trata como "no pudimos
 * confirmar el envío", con opción de reintentar.
 */

var HOJA = 'Consultas';

/* El id de solicitud es lo que evita dos fichas por la misma consulta: si el
   visitante toca dos veces, reintenta o recarga, vuelve el mismo id y acá se
   reconoce. El lock evita que dos POST casi simultáneos pasen los dos el
   control de duplicados antes de que el primero escriba. */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return responder({ ok: false, error: 'ocupado' });
  }

  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var id = String(d.id || '').trim();
    if (!id) return responder({ ok: false, error: 'falta el id de solicitud' });

    var hoja = hojaDeConsultas();
    var fila = buscarId(hoja, id);
    if (fila > 0) {
      return responder({ ok: true, guardado: true, duplicado: true, ref: id.slice(0, 8) });
    }

    hoja.appendRow([
      new Date(),                      // cuándo lo recibí yo
      id,                              // id de solicitud
      String(d.nombre   || ''),
      String(d.contacto || ''),
      String(d.detalle  || ''),
      String(d.origen   || ''),
      String(d.cuando   || ''),        // cuándo lo mandó el navegador
      'nueva'                          // estado, para el seguimiento a mano
    ]);
    SpreadsheetApp.flush();            // recién acá está escrito de verdad

    /* El tracker no se entera por acá: Castro AI guarda todo en el teléfono, no
       en un servidor, así que no hay a dónde empujarle una ficha. Se la lleva él
       solo con doGet(accion=consultas) cuando abrís la app.
       Ver CONSULTAS.md, "Conectar el tracker". */

    return responder({ ok: true, guardado: true, duplicado: false, ref: id.slice(0, 8) });

  } catch (err) {
    return responder({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/**
 * GET: dos cosas.
 *
 *   ?                              → chequeo de vida, para abrir en el navegador
 *   ?accion=consultas&clave=...    → las consultas, para que Castro AI las importe
 *       &desde=<ISO>               → opcional: solo las recibidas después de esa fecha
 *
 * Castro AI guarda sus datos en el teléfono, no en un servidor, así que no hay
 * manera de empujarle una ficha desde acá: es él el que viene a buscarlas.
 *
 * La clave NO va en el código. Se carga una vez en
 *   Configuración del proyecto → Propiedades del script → CLAVE_LECTURA
 * y se escribe también, una sola vez, en los Ajustes de Castro AI en el teléfono.
 * Sin esa propiedad cargada, leer queda deshabilitado: la URL /exec es pública y
 * acá hay nombres y teléfonos de gente.
 */
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.accion !== 'consultas') {
    return responder({ ok: true, servicio: 'consultas', hoja: HOJA });
  }

  var esperada = PropertiesService.getScriptProperties().getProperty('CLAVE_LECTURA');
  if (!esperada) {
    return responder({ ok: false, error: 'lectura deshabilitada: falta cargar CLAVE_LECTURA' });
  }
  if (String(p.clave || '') !== esperada) {
    return responder({ ok: false, error: 'clave incorrecta' });
  }

  var hoja = hojaDeConsultas();
  var ultima = hoja.getLastRow();
  var consultas = [];
  if (ultima >= 2) {
    var filas = hoja.getRange(2, 1, ultima - 1, 8).getValues();
    var desde = p.desde ? new Date(p.desde) : null;
    if (desde && isNaN(desde.getTime())) desde = null;

    for (var i = 0; i < filas.length; i++) {
      var f = filas[i];
      var recibido = f[0] instanceof Date ? f[0] : new Date(f[0]);
      if (desde && !(recibido > desde)) continue;
      consultas.push({
        id: String(f[1]),
        nombre: String(f[2]),
        contacto: String(f[3]),
        detalle: String(f[4]),
        origen: String(f[5]),
        recibido: recibido.toISOString()
      });
    }
  }

  /* 'hasta' es el reloj de esta planilla, no el del teléfono: si el celular
     está atrasado o adelantado, pedir "lo que vino después de X" seguiría
     funcionando igual. */
  return responder({ ok: true, consultas: consultas, hasta: new Date().toISOString() });
}

function hojaDeConsultas() {
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = libro.getSheetByName(HOJA);
  if (!hoja) {
    hoja = libro.insertSheet(HOJA);
    hoja.appendRow(['Recibido', 'Id de solicitud', 'Nombre', 'Contacto',
                    'Detalle', 'Origen', 'Enviado', 'Estado']);
    hoja.setFrozenRows(1);
  }
  return hoja;
}

function buscarId(hoja, id) {
  var ultima = hoja.getLastRow();
  if (ultima < 2) return 0;
  var ids = hoja.getRange(2, 2, ultima - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === id) return i + 2;
  }
  return 0;
}

function responder(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
