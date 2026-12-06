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

    /* Si en algún momento querés que el tracker se entere solo, el enganche va
       acá: ya tenés la fila escrita y el id para no duplicar del otro lado.
       Ver CONSULTAS.md, "Conectar el tracker". */

    return responder({ ok: true, guardado: true, duplicado: false, ref: id.slice(0, 8) });

  } catch (err) {
    return responder({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/* Para probar a mano desde el navegador que la implementación está viva */
function doGet() {
  return responder({ ok: true, servicio: 'consultas', hoja: HOJA });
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
