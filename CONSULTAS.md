# Cómo llegan hoy las consultas, y qué cambió

## Antes

El chat de tasación guardaba la consulta en un **Formulario de Google** de
Fernando (`docs.google.com/forms/d/e/1FAIpQLSc.../formResponse`) con tres
campos: nombre, contacto y un texto largo con el resto.

El envío era `fetch(..., { mode: "no-cors" })` y **nadie miraba el resultado**:
la promesa se tiraba al piso. Dos problemas, los dos reales:

1. **«Listo, ya me llegó» se pintaba igual que si el envío hubiera fallado.**
   Era la línea siguiente al `fetch`, sin esperar nada. Y aunque se hubiera
   esperado, no alcanzaría: una respuesta `no-cors` es opaca por diseño
   —`status` 0, `ok` false siempre—, así que **no se puede verificar un
   guardado desde el navegador con ese método**. Lo único que prueba es que el
   pedido salió.

2. **Dos toques = dos fichas.** Ni el botón se deshabilitaba ni había nada que
   identificara la solicitud, así que el segundo toque mandaba un POST idéntico
   y aparecía una segunda fila en la planilla. Lo mismo pasaba con tocar
   WhatsApp y después «Dejámelo acá»: dos fichas de la misma persona.

**Integración con el tracker: no existe.** Busqué en todo el repo: los únicos
`fetch` que salen afuera son el del Formulario, la cotización del dólar
(`dolarapi.com`), el buscador de RE/MAX y los dos JSON locales. El Formulario
cae en una planilla y ahí se queda. El tracker semanal no la lee: nadie le
avisa nada. Hay que conectarlo a mano (ver abajo).

## Ahora

### La confirmación

`guardarConsulta(origen)` devuelve una promesa con un estado, y **sólo
`"guardado"` habilita decirle a la persona que llegó**:

| Estado | Cuándo | Qué ve la persona |
|---|---|---|
| `guardado` | el servicio contestó `ok:true` **y** `guardado:true` | «Listo, ya me llegó» + `Ref` |
| `sin_confirmar` | todavía no hay endpoint configurado | «No pudimos confirmar el envío» + reintentar / WhatsApp |
| `error` | red caída, timeout de 12s, HTTP ≠ 200 o JSON sin confirmación | igual que el anterior |
| `en_curso` | ya hay un envío andando | nada: se ignora |

El servicio que puede confirmar es un **Web App de Apps Script** de la cuenta
de Fernando: `scripts/apps-script-consultas.gs`. Es la solución más simple que
funciona con GitHub Pages (hosting estático, sin backend posible): corre con su
usuario, escribe en su planilla, contesta JSON con CORS. No hay ninguna
credencial en el navegador; la página solo conoce la URL `/exec`.

**Falta un paso tuyo, que yo no puedo hacer:** desplegar el Web App y pegar su
URL en `ENDPOINT_CONSULTAS` (está vacío, arriba del todo de la capa de
guardado). Las instrucciones completas están en el encabezado del `.gs`.
Mientras esté vacío, la página manda el respaldo al Formulario igual que antes
—para no perder consultas— pero **no afirma que llegó**.

### La duplicación

Tres capas, en orden de importancia:

1. **Id de solicitud.** Se genera uno por consulta (`crypto.randomUUID()`) y
   queda en `sessionStorage` hasta que el guardado se confirme. Un reintento
   —incluso después de recargar la página— manda el mismo id, y el Apps Script
   lo reconoce y contesta `duplicado:true` sin agregar una fila. Del lado del
   servidor hay un `LockService`, así que dos POST casi simultáneos no pasan
   los dos el control.
2. **Candado en memoria** (`guardando`): un segundo envío mientras hay uno
   andando devuelve `en_curso` y no hace nada.
3. **Los botones se deshabilitan** y muestran «Enviando…». Esto es lo que se
   ve, no la garantía: deshabilitar un botón no sirve si la persona recarga.

El id también viaja dentro del texto del detalle (`Ref: ...`), porque el
Formulario de Google no tiene una columna para él y **no lo toqué**. Así, si
alguna consulta cae por los dos caminos, se puede cruzar.

### Los datos no se pierden

Las respuestas siguen en los inputs ocultos y la ficha completa queda en
`sessionStorage` con su id. Si el envío falla, el chat dice «No pudimos
confirmar el envío. Tus respuestas no se perdieron: las tengo acá» y ofrece
**Reintentar el envío** o **Seguir por WhatsApp**.

### WhatsApp

El mensaje precargado quedó igual. Lo que cambió es que **abrir WhatsApp ya no
se cuenta como consulta guardada**: la ventana se abre primero (tiene que ser
dentro del mismo clic o el navegador la bloquea), y recién cuando el servicio
confirma el guardado el chat dice que quedó la copia. Si no confirma, el texto
es explícito: «Mandame el mensaje para que me llegue».

### Medición

Antes, cada clic a WhatsApp y cada consulta disparaban lo mismo
(`generate_lead` + `Lead` de Meta), así que en Analytics no se podían
distinguir. Ahora:

| Qué pasó | GA4 | Meta |
|---|---|---|
| Abrió WhatsApp | `whatsapp_click` | `Contact` |
| La consulta quedó guardada (confirmado) | `generate_lead` | `Lead` |
| No se pudo confirmar | `tasacion_sin_confirmar` | — |
| Reintentó | `tasacion_reintento` | — |

Ninguno lleva nombre, teléfono ni email: solo de dónde salió el clic. No toqué
ninguna cuenta de Analytics ni de Meta, solo los eventos que manda la página.

## El aviso por mail

Cada consulta nueva te manda un mail apenas queda guardada, con el nombre, el
contacto, lo que pidió y un botón para contestarle por WhatsApp. Sale a la
cuenta que ejecuta el script (la tuya); no hay ninguna dirección escrita en el
código, que vive en un repositorio público. Si alguna vez querés que vaya a
otro lado, se carga `AVISO_EMAIL` en las propiedades del script.

Tres cosas que conviene tener claras:

- **El mail sale después de escribir la fila, y aparte.** Si Gmail falla, la
  consulta igual quedó guardada y la página igual la confirma. Para que eso no
  pase inadvertido, la columna **Aviso** de la planilla dice si el mail salió o
  por qué no.
- **Un reintento no vuelve a avisar.** Es la misma consulta, con el mismo id.
- **Un clic suelto a un botón de WhatsApp de la página no genera mail**, porque
  no es una consulta guardada: no hay nombre ni teléfono, solo un clic. Eso te
  llega como lo que es, un mensaje en WhatsApp. Lo que sí avisa es el cierre de
  la tasación guiada, las dos salidas: «que me escriba» y «seguir por
  WhatsApp». Ahí el nombre y el contacto ya están cargados.

El botón de WhatsApp del mail lo armo con el número que dejó la persona. Si
escribió el teléfono sin el código de área, el botón no aparece: prefiero eso
antes que mandarte a un chat equivocado.

**El permiso se da una sola vez.** Google no deja que un script mande mails en
tu nombre sin que lo autorices. Se hace en el editor del script: elegí la
función `probarAviso`, tocá Ejecutar y aceptá el permiso que pide. Esa misma
ejecución manda el mail de ejemplo y no escribe ninguna fila en la planilla,
así que sirve de prueba y de autorización a la vez.

Un detalle que costó encontrar: `probarAviso` manda el mail **sin** `try/catch`
a propósito. El aviso de verdad sí está envuelto —para que un fallo de Gmail no
se lleve puesta la consulta—, pero ese mismo `catch` se comía el pedido de
permiso y Google nunca lo mostraba.

## El tracker

**Ya está hecho**, en la rama `consultas-al-tracker` de `castro-ai`. Cada consulta
de tasación aparece en Castro AI como una tarea tuya para hoy, con el detalle y
el contacto.

### Por qué el teléfono las va a buscar en vez de que se las manden

Castro AI guarda todo en IndexedDB, **en tu teléfono**. El server de Render no
tiene base de datos: es un intermediario para Google Calendar, las push y el
respaldo a Drive. Así que no hay a dónde empujarle una ficha desde afuera; el
que tiene los datos es el que tiene que preguntar.

Por eso el Apps Script ahora también contesta GET:

```
GET <exec>?accion=consultas&clave=...&desde=<ISO>
→ { ok:true, consultas:[ {id, nombre, contacto, detalle, origen, recibido} ], hasta:"<ISO>" }
```

`hasta` es el reloj de la planilla, no el del celular: si el teléfono está
atrasado, igual no se saltea ninguna.

### Lo que no se duplica, y por qué

La tarea se guarda con el id `consulta-<id de solicitud>`. Como IndexedDB
guarda por id, el mismo id que evita dos filas en la planilla evita dos tareas
acá. Y una consulta que ya está cargada **no se vuelve a escribir**: si la
marcaste como hecha o le cambiaste el texto, eso es tuyo y no lo pisa una
sincronización.

Se revisa solo al abrir la app, como mucho una vez cada 10 minutos, y en
silencio: si no hay internet o falta configurarlo, no molesta.

### Lo que falta hacer vos

1. En el Apps Script: **Configuración del proyecto → Propiedades del script**,
   agregar `CLAVE_LECTURA` con una frase larga inventada por vos.
2. En Castro AI, **Ajustes → Consultas de la web**: pegar la URL `/exec` y esa
   misma frase.

Sin esa propiedad cargada, leer queda deshabilitado. No es un detalle: la URL
`/exec` tiene que ser pública para que el navegador del visitante pueda mandar
el POST, y del otro lado hay nombres y teléfonos de gente.

### Una cosa que conviene que sepas

**Castro AI no tiene contraseña.** Hoy, cualquiera que conozca la dirección de
Render ve tus KPIs y tus prelistings. Por eso la clave de las consultas la
pusimos en el teléfono y no en el código de la app: cualquier cosa que esté en
el build la puede leer el que entre. Así, el que no tenga la clave no ve las
consultas, aunque entre a la app.

Eso tapa el agujero nuevo, no el que ya estaba. Si querés cerrarlo del todo
hay que ponerle algún acceso a Castro AI, y eso es otra conversación.
