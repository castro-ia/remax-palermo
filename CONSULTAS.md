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

## Conectar el tracker

Hoy no hay nada. Dónde engancharlo y qué necesitás:

**Dónde:** dentro de `doPost` del Apps Script, justo después de
`SpreadsheetApp.flush()` — está marcado con un comentario. Ahí la fila ya está
escrita y tenés el id de solicitud para no duplicar del otro lado.

**Qué hace falta, según a dónde quieras mandarlo:**

- **Si el tracker lee la planilla:** nada más. Decime el nombre del libro y de
  la pestaña y ajusto `HOJA` para que escriba donde el tracker ya mira.
- **Si el tracker tiene API** (Castro AI en Render): necesito la URL del
  endpoint que crea una ficha, cómo se autentica (token en header, lo mejor), y
  que acepte el id de solicitud como clave para no duplicar. El token va en las
  propiedades del script de Apps Script, **nunca en el navegador**.
- **Si no tiene API:** se puede hacer al revés, que el tracker lea la planilla
  con la API de Sheets. Para eso necesito que me digas qué permisos tiene hoy
  la cuenta del tracker sobre el Drive de Fernando.

En cualquiera de los tres casos, no asumas que el Formulario de Google ya
alimenta el tracker: no lo hace.
