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
 * EL AVISO POR MAIL
 *
 * Cada consulta nueva te manda un mail. No hace falta configurar nada: sale a
 * la cuenta que ejecuta el script (la tuya). Si alguna vez querés que vaya a
 * otra dirección, o a varias, cargá en
 *   Configuración del proyecto → Propiedades del script
 *     AVISO_EMAIL = direccion@ejemplo.com, otra@ejemplo.com
 *
 * El mail sale DESPUÉS de que la fila ya está escrita, y si falla no rompe el
 * guardado: la consulta igual queda. Para que eso no pase inadvertido, la
 * columna "Aviso" de la planilla dice si el mail salió o por qué no.
 *
 * Los duplicados (la misma consulta reintentada) no vuelven a avisar.
 *
 * Ojo con lo que el mail NO cubre: un clic suelto a un botón de WhatsApp de la
 * página no es una consulta guardada y no genera mail. Eso te llega como lo que
 * es, un mensaje en WhatsApp. Lo que sí avisa es el cierre de la tasación
 * guiada, tanto "que me escriba" como "seguir por WhatsApp": ahí ya tenés el
 * nombre y el contacto cargados, y la ficha se guarda igual.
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
var ZONA = 'America/Argentina/Buenos_Aires';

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

    var consulta = {
      id:       id,
      nombre:   String(d.nombre   || ''),
      contacto: String(d.contacto || ''),
      detalle:  String(d.detalle  || ''),
      origen:   String(d.origen   || ''),
      recibido: new Date()
    };

    hoja.appendRow([
      consulta.recibido,               // cuándo lo recibí yo
      id,                              // id de solicitud
      consulta.nombre,
      consulta.contacto,
      consulta.detalle,
      consulta.origen,
      String(d.cuando   || ''),        // cuándo lo mandó el navegador
      'nueva',                         // estado, para el seguimiento a mano
      ''                               // aviso por mail, se completa abajo
    ]);
    SpreadsheetApp.flush();            // recién acá está escrito de verdad

    /* El mail va después de que la fila ya está escrita, y aparte: si Gmail se
       queda sin cuota o falla, la consulta igual quedó guardada y la página
       igual tiene que poder confirmar. Lo que no se hace es tragarse el error:
       queda anotado en la columna Aviso de la planilla. */
    anotarAviso(hoja, hoja.getLastRow(), avisarPorMail(consulta));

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
                    'Detalle', 'Origen', 'Enviado', 'Estado', 'Aviso']);
    hoja.setFrozenRows(1);
  }
  /* La columna Aviso se agregó después, así que puede faltar en la planilla
     que ya venía andando. Se pone sola la primera vez. */
  if (hoja.getLastColumn() < 9 || !String(hoja.getRange(1, 9).getValue()).trim()) {
    hoja.getRange(1, 9).setValue('Aviso');
  }
  return hoja;
}

/* ===========================================================================
   AVISO POR MAIL

   Devuelve el texto que va a la columna Aviso: 'mandado ...' o 'FALLÓ: ...'.
   Nunca tira: avisar es importante, pero no tanto como guardar.
   =========================================================================== */

function avisarPorMail(c) {
  try {
    var mail = armarAviso(c);
    if (!mail) return 'FALLÓ: no sé a qué dirección avisarte (cargá AVISO_EMAIL)';
    MailApp.sendEmail(mail);
    return 'mandado ' + Utilities.formatDate(new Date(), ZONA, 'd/M HH:mm');
  } catch (err) {
    return 'FALLÓ: ' + String(err);
  }
}

/* Arma el mail pero no lo manda. Está separado a propósito: probarAviso() lo
   manda sin red de contención, así Google pide el permiso en vez de que el
   error se lo coma el catch de acá arriba. Devuelve null si no hay a quién. */
function armarAviso(c) {
  var para = destinatarios();
  if (!para) return null;

  var cuando = Utilities.formatDate(c.recibido, ZONA, "d/M/yyyy 'a las' HH:mm");
  var quien  = c.nombre || 'Alguien sin nombre';
  var wa     = linkWhatsApp(c.contacto);
  var planilla = SpreadsheetApp.getActiveSpreadsheet().getUrl();

  var lineas = [
    quien + ' te dejó una consulta en llamaloafer.com.ar.',
    '',
    'Contacto: ' + (c.contacto || '(no dejó)'),
    'Pidió:    ' + (etiquetaOrigen(c.origen) || '(sin dato)'),
    'Cuándo:   ' + cuando,
    '',
    c.detalle || '(sin detalle)',
    '',
    wa ? ('Contestarle por WhatsApp: ' + wa) : '',
    'Ver la planilla: ' + planilla,
    '',
    'Ref ' + c.id.slice(0, 8)
  ].filter(function (l) { return l !== ''; });

  var html =
    '<div style="font:15px/1.5 -apple-system,Segoe UI,Roboto,sans-serif;color:#111">' +
      '<p style="margin:0 0 14px"><b>' + esc(quien) + '</b> te dejó una consulta en llamaloafer.com.ar.</p>' +
      '<table cellpadding="0" cellspacing="0" style="margin:0 0 14px;font-size:15px">' +
        fila('Contacto', c.contacto || '(no dejó)') +
        fila('Pidió', etiquetaOrigen(c.origen) || '(sin dato)') +
        fila('Cuándo', cuando) +
      '</table>' +
      '<p style="margin:0 0 16px;padding:12px 14px;background:#f4f5f7;border-radius:10px">' +
        esc(c.detalle || '(sin detalle)') +
      '</p>' +
      (wa ? '<p style="margin:0 0 10px"><a href="' + wa + '" style="display:inline-block;' +
            'background:#25D366;color:#fff;text-decoration:none;padding:11px 18px;' +
            'border-radius:999px;font-weight:600">Contestarle por WhatsApp</a></p>' : '') +
      '<p style="margin:0 0 4px;font-size:13px"><a href="' + planilla + '" style="color:#555">Ver la planilla</a></p>' +
      '<p style="margin:0;font-size:12px;color:#888">Ref ' + esc(c.id.slice(0, 8)) +
        (wa ? ' · el link de WhatsApp lo armo con el número que dejó: si está incompleto, no va a abrir el chat' : '') +
      '</p>' +
    '</div>';

  return {
    to: para,
    subject: 'Consulta de la web: ' + quien + (c.contacto ? ' (' + c.contacto + ')' : ''),
    body: lineas.join('\n'),
    htmlBody: html,
    name: 'Consultas de llamaloafer'
  };
}

/* Por defecto, el dueño de la planilla: así no hay ninguna dirección escrita
   en el código, que vive en un repositorio público. Cada manera de averiguar
   quién sos pide un permiso distinto, y pedir permisos de más por una
   comodidad no vale la pena: si ninguna anda, queda AVISO_EMAIL, que se carga
   una sola vez a mano en las propiedades del script. */
function destinatarios() {
  var prop = PropertiesService.getScriptProperties().getProperty('AVISO_EMAIL');
  if (prop && prop.trim()) return prop.trim();
  try {
    var dueno = SpreadsheetApp.getActiveSpreadsheet().getOwner();
    if (dueno && dueno.getEmail()) return dueno.getEmail();
  } catch (err) { /* hace falta el permiso de Drive */ }
  try {
    return Session.getEffectiveUser().getEmail() || '';
  } catch (err) { /* hace falta el permiso de userinfo.email */ }
  return '';
}

function anotarAviso(hoja, fila, texto) {
  try { hoja.getRange(fila, 9).setValue(texto); } catch (err) { /* no vale romper por esto */ }
}

/* "pidio que lo contacten" / "abrio WhatsApp" dicho en criollo, para no tener
   que acordarse de qué quiere decir cada uno a las siete de la mañana. */
function etiquetaOrigen(origen) {
  var o = String(origen || '').toLowerCase();
  if (o.indexOf('whatsapp') >= 0) return 'Abrió WhatsApp (puede que ya te haya escrito)';
  if (o.indexOf('contacten') >= 0) return 'Que lo contactes vos';
  if (o.indexOf('reintento') >= 0) return 'Que lo contactes vos (reintentó el envío)';
  return String(origen || '');
}

/* El contacto puede ser un mail o un teléfono, y el teléfono viene como lo
   escribió la persona. Solo armo el link si quedan los 10 dígitos de un celular
   argentino; si no, prefiero no mostrar un botón que lleva a un chat vacío. */
function linkWhatsApp(contacto) {
  var txt = String(contacto || '');
  if (txt.indexOf('@') >= 0) return '';
  var d = txt.replace(/[^0-9]/g, '');
  d = d.replace(/^54/, '').replace(/^9/, '').replace(/^0/, '');
  d = d.replace(/^(\d{2,4})15/, '$1');          // el 15 del medio, si lo dejó
  /* Ningún código de área empieza con 15: si quedó así es que escribió el
     teléfono sin el código, y prefiero no mandarte a un chat equivocado. */
  if (d.indexOf('15') === 0) return '';
  if (d.length < 10 || d.length > 11) return '';
  return 'https://wa.me/549' + d;
}

function esc(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fila(etiqueta, valor) {
  return '<tr><td style="padding:2px 14px 2px 0;color:#666">' + esc(etiqueta) + '</td>' +
         '<td style="padding:2px 0"><b>' + esc(valor) + '</b></td></tr>';
}

/* Para probar el mail sin ensuciar la planilla ni mandar una consulta inventada
   desde la web: Ejecutar → probarAviso. Escribe cero filas.

   Manda sin try/catch a propósito. La primera vez Google va a pedirte permiso
   para mandar mails en tu nombre: es acá donde se da, una sola vez. Si el
   permiso se diera dentro de avisarPorMail(), el catch se comería el pedido y
   no habría manera de concederlo. */
function probarAviso() {
  var mail = armarAviso({
    id: 'prueba00-0000-0000',
    nombre: 'PRUEBA (no es una consulta real)',
    contacto: '11 5037-9426',
    detalle: 'Departamento de 3 ambientes · Zona: Palermo · Esto es una prueba del aviso por mail.',
    origen: 'pidio que lo contacten',
    recibido: new Date()
  });
  if (!mail) throw new Error('No sé a qué dirección avisarte: cargá AVISO_EMAIL en las propiedades del script.');
  MailApp.sendEmail(mail);
  Logger.log('mandado a ' + mail.to);
  return 'mandado a ' + mail.to;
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
