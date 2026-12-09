# Cloud WhatsApp CRM

API de Fastify con TypeScript estricto y Prisma para MySQL. `whatsapp` valida y traduce los webhooks de Meta, `conversations` define y persiste sus eventos, y `agent` procesa mensajes en cola y genera respuestas con OpenAI.

## Desarrollo local

Requiere Node.js 24 o superior, pnpm 12.25.1 y una base de datos MySQL disponible.

```sh
pnpm install
cp .env.example .env
```

Configura `DATABASE_URL` con la conexión a MySQL, `META_WEBHOOK_VERIFY_TOKEN` con el token de verificación y `META_APP_SECRET` con el secreto de la aplicación de Meta. Para una conexión TCP con TLS verificado, agrega `?sslaccept=strict` a la URL.

```sh
pnpm db:migrate
pnpm db:generate
pnpm dev
```

La API escucha en `127.0.0.1:3000` por defecto. Usa `pnpm typecheck` después de generar el cliente. `pnpm build` genera el cliente y compila la API. `pnpm start` ejecuta la versión compilada.

## Webhook de Meta

Configura una URL pública HTTPS que termine en `/webhooks/whatsapp`, suscribe la aplicación a la cuenta de WhatsApp Business y habilita los campos `messages` y `smb_message_echoes` con Graph API v27.0. Para recibir ecos, el número debe estar habilitado para coexistencia entre WhatsApp Business App y Cloud API. [Referencia de Meta sobre ecos](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/smb_message_echoes/)

- `GET /webhooks/whatsapp` valida el modo y token de suscripción, y devuelve el challenge como texto.
- `POST /webhooks/whatsapp` verifica la firma del cuerpo original, valida el lote y confirma la recepción después de guardar los eventos de mensajes.

## Modelos

- `WhatsAppMessage` guarda mensajes entrantes y envíos manuales recibidos en `smb_message_echoes`. Conserva el payload, el WAMID, el origen y el identificador BSUID o teléfono del contacto cuando están disponibles.
- `WhatsAppMessageStatus` guarda los estados de `messages.statuses` por WAMID.
- `WhatsAppMessageChange` guarda ediciones y revocaciones del Business App, con el WAMID original y el payload del cambio.

Cada modelo deduplica reintentos y permite guardar estados o cambios que lleguen antes que el mensaje. Los futuros clientes que envíen vía Cloud API deberán guardar el mensaje con origen `CLOUD_API` y el WAMID devuelto al enviarlo. Ese WAMID permite asociar los estados que lleguen después. [Referencia de Meta sobre mensajes y estados](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/)

## Deploy a CloudPanel

En GitHub, crea estos secretos en **Settings → Secrets and variables → Actions**. `SSH_HOST` es la misma IP para ambos sitios; cada sitio usa su propio usuario, contraseña y ruta.

| Secreto | Valor |
| --- | --- |
| `SSH_HOST` | IP del servidor CloudPanel |
| `SSH_USER` | Usuario SSH del sitio |
| `SSH_PASSWORD` | Contraseña SSH del usuario |
| `SSH_PATH` | Directorio absoluto del sitio, por ejemplo `/home/usuario/htdocs/api.example.com` |
| `PANEL_SSH_USER` | Usuario SSH del sitio estático del dashboard |
| `PANEL_SSH_PASSWORD` | Contraseña SSH de ese usuario |
| `PANEL_SSH_PATH` | Raíz estática del dashboard, por ejemplo `/home/usuario/htdocs/panel.example.com` |

Cada push a `main` inicia el deploy de la API y el dashboard. También puedes ejecutarlo desde **Actions → Deploy dist to CloudPanel → Run workflow**. El workflow compila la API con Node.js 24 y empaqueta las dependencias de producción, Prisma CLI y las migraciones. Ejecuta `prisma migrate deploy` con el `.env` del sitio, publica la API en `SSH_PATH/dist/` y reinicia PM2. Después compila `apps/dashboard` y copia sus archivos estáticos a `PANEL_SSH_PATH`; el panel no necesita Node ni PM2. Ambos usuarios necesitan acceso SSH por el puerto 22 y permiso de escritura en sus respectivas rutas; el servidor debe tener `rsync`.

Para ejecutar la API, el servidor debe tener Node.js 24 o superior y el `.env` configurado en `SSH_PATH`. El usuario de MySQL indicado en `DATABASE_URL` necesita permisos para aplicar las migraciones. Para registrarlo por primera vez, ejecuta estos comandos desde el directorio del sitio con el mismo usuario SSH del deploy y con `dist/` disponible.

```sh
pm2 start dist/server.js --name customer-messaging-api --node-args="--env-file-if-exists=.env"
pm2 save
```

`pm2` debe estar en el `PATH` de las sesiones SSH no interactivas del usuario. Si falla una migración, el deploy termina antes de actualizar `dist/` o reiniciar PM2.

## Lectura de conversaciones

Configura `CONVERSATIONS_API_TOKEN` en el `.env` del servidor con un valor aleatorio, por ejemplo uno generado con `openssl rand -hex 32`. Reinicia la API para cargarlo. Envía el token como `Authorization: Bearer <token>` desde un cliente de confianza. El token da acceso de lectura y envío a todos los números de esta instalación.

- `GET /conversations?limit=20` devuelve los hilos ordenados por el mensaje más recientemente guardado.
- `GET /conversations/:id/messages?limit=20` devuelve el historial del hilo, con los mensajes más recientemente guardados primero. Usa el `id` que devuelve la lista.

## Aplicación móvil Android

La app está en `apps/mobile` y usa React, Vite, Capacitor 8 y componentes con el estilo shadcn/ui. La sesión inicia con una cuenta individual de administrador; no se coloca el token de Meta ni un token compartido dentro del APK. En Android, el token de sesión se guarda mediante Android Keystore. El servidor permite los orígenes nativos `https://localhost` y `capacitor://localhost`; modifica `CRM_ALLOWED_ORIGINS` si cambias el origen de Capacitor.

Antes de entrar, despliega la versión que contiene `/auth/login`; el deploy aplica la migración de `StaffUser` y `StaffSession`. Luego, desde una sesión SSH en la raíz del sitio de CloudPanel, crea una cuenta por administrador. Elige el correo y una contraseña nueva de al menos 14 caracteres; no hay credenciales predeterminadas. La contraseña se solicita sin mostrarla:

```sh
read -rp 'Correo del administrador: ' CRM_ADMIN_EMAIL
read -rsp 'Contraseña (mínimo 14 caracteres): ' CRM_ADMIN_PASSWORD; echo
export CRM_ADMIN_PASSWORD
export CRM_ADMIN_EMAIL
node --env-file-if-exists=.env dist/scripts/create-admin.js
unset CRM_ADMIN_EMAIL CRM_ADMIN_PASSWORD
```

Repite el comando con el correo distinto de cada socio. No se exponen rutas públicas de registro. En desarrollo web, Vite reenvía `/auth` y `/conversations` al CRM para evitar CORS; puedes cambiar el destino con `VITE_API_PROXY_TARGET`. Al compilar Android, `VITE_API_BASE_URL` permite elegir otro servidor. El `appId` para registrar Android en Firebase es `gt.dulcetentacion.customercrm`.

```sh
cd apps/mobile
cp .env.example .env
npm install
npm run dev
```

Para compilar y abrir Android Studio:

```sh
npm run android:add
npm run build
npm run cap:sync
npm run android:open
```

La app incluye bandeja de conversaciones y una sección **Pedidos** con listas de pendientes y registrados. Al tocar **Pedido registrado**, el pedido se conserva en MySQL y aparece en **Registrados**. Al abrir una conversación, se marca como leída para todos los administradores.

#### Notificaciones push para Android

1. Crea un proyecto Firebase, registra la app Android con el `appId` de arriba y coloca el archivo `google-services.json` en `apps/mobile/android/app/`. Ese archivo está ignorado por Git.
2. Crea una cuenta de servicio con permiso para enviar mensajes de Firebase Cloud Messaging. Guarda su JSON fuera del repositorio, por ejemplo en `/home/usuario/firebase-service-account.json`.
3. En el `.env` del VPS configura `PUSH_NOTIFICATIONS_ENABLED=true` y `FIREBASE_SERVICE_ACCOUNT_PATH=/ruta/absoluta/firebase-service-account.json`.
4. Despliega y reinicia API y worker. Cada administrador activa las notificaciones desde **Ajustes** en su dispositivo Android. Al abrir un aviso, la app abre la conversación correspondiente.

La app Android debe volver a compilarse y distribuirse después de agregar `google-services.json`. No guardes el JSON de la cuenta de servicio en el repositorio ni dentro del APK.

## Dashboard administrativo

El dashboard de escritorio está en `apps/dashboard`. Usa las mismas cuentas de administrador, conversaciones, contactos y pedidos de la API. Para ejecutarlo localmente, usa Node.js 24 y pnpm 12.25.1:

```sh
pnpm --dir apps/dashboard install --frozen-lockfile
pnpm --dir apps/dashboard dev
```

Vite escucha en `http://localhost:5174` y reenvía las rutas de API a `VITE_API_PROXY_TARGET` (por defecto, el CRM de producción). El build usa la API de `https://crm.dulcetentaciongt.com`. Si publicas el panel en otro origen, agrega ese origen a `CRM_ALLOWED_ORIGINS` en el `.env` de la API y reinicia `customer-messaging-api`; por ejemplo, incluye `https://panel.dulcetentaciongt.com`.

En **Agente** puedes editar instrucciones, conocimiento, modelo, controles y herramientas personalizadas. El constructor permite parámetros tipados y acciones para enviar mensajes de WhatsApp o realizar solicitudes HTTPS. Los dominios HTTP deben declararse exactamente en `AGENT_HTTP_ALLOWED_HOSTS` en el entorno del API y del worker; los valores secretos se referencian como `{{secret:ENV_NAME}}` y viven solo en el `.env`. Las solicitudes tienen timeout, tamaño de respuesta limitado e idempotencia por trabajo. En **Productos** se administra el catálogo. En **Ajustes** puedes guardar la API key de OpenAI y pedir cambios por chat. El asistente prepara una propuesta validada; un administrador la revisa y publica, y queda una versión para restaurar. Las acciones ejecutables provienen de tipos implementados por el servidor; no se interpreta código arbitrario. El catálogo publicado alimenta las respuestas y el cálculo de pedidos. La configuración se guarda en MySQL.

Para cifrar la API key guardada desde **Ajustes**, genera una clave de cifrado una vez y configúrala en el `.env` privado del servidor:

```sh
openssl rand -hex 32
```

Guarda ese valor como `AGENT_SECRETS_ENCRYPTION_KEY` y conserva el mismo valor en respaldos. No lo cambies después de guardar la API key: el worker necesita descifrarla para llamar a OpenAI. La API key se guarda cifrada y nunca se devuelve al dashboard. `OPENAI_API_KEY` puede permanecer como alternativa de servidor.

### Imágenes y audios

La API guarda imágenes y audios recibidos en `storage/media/` para mostrarlos y reproducirlos dentro del chat. Intenta descargarlos en segundo plano al recibir el webhook y vuelve a intentarlo cuando un administrador los abre. Configura `WHATSAPP_MEDIA_DIR` si quieres usar otra ruta absoluta en el VPS. Esa carpeta está ignorada por Git y queda fuera del directorio `dist/`, así que los deploys no la reemplazan. Conserva esa carpeta y sus permisos al migrar el sitio o restaurar respaldos. El token de Meta permanece en el servidor. Meta permite descargar un media ID de webhook durante 7 días; por eso la descarga en segundo plano evita depender de que alguien abra el mensaje a tiempo.

Las imágenes de productos se suben desde el drawer de Productos y se sirven mediante URLs HTTPS públicas en `/product-media/`. Se guardan en `storage/product-media/`, fuera de `dist/` y de Git. Configura `AGENT_PRODUCT_MEDIA_PUBLIC_BASE_URL` con la URL pública de la API y, opcionalmente, `AGENT_PRODUCT_MEDIA_DIR` con una ruta persistente absoluta del VPS. No borres ni reemplaces esa carpeta durante despliegues; incluye las imágenes en los respaldos del sitio.

Para vincular artículos del catálogo de WhatsApp, configura `META_CATALOG_ID` junto con `META_ACCESS_TOKEN` en el `.env` del API y el worker. El token debe tener `catalog_management` para listar productos y `whatsapp_business_messaging` para enviar tarjetas. En Productos, abre un artículo y selecciona su correspondiente **Producto en Meta** usando el `retailer_id` (Content ID) del Commerce Manager. Guarda y publica el catálogo en el CRM; el agente podrá enviar la tarjeta nativa de WhatsApp cuando el cliente pida ese producto. El vínculo no copia ni modifica precios: el CRM conserva sus reglas de pedido y el catálogo de Meta sigue sincronizándose manualmente desde Commerce Manager.

### Campañas de WhatsApp

Para sincronizar plantillas configura `META_WABA_ID`, `META_PHONE_NUMBER_ID` y `META_ACCESS_TOKEN`; el token necesita los permisos de administración de plantillas y envío de mensajes de WhatsApp. `META_PHONE_NUMBER_ID` debe ser el número comercial desde el que se enviarán las campañas. Ejecuta las migraciones con `pnpm db:migrate` y reinicia API y worker. En **Campañas**, sincroniza las plantillas y crea listas manuales o dinámicas. En una lista manual puedes agregar contactos existentes o nuevos por teléfono y administrar sus miembros. En una lista dinámica defines términos que deben aparecer en mensajes entrantes; el asistente solo puede sugerir esos términos y el administrador revisa y guarda la lista. Ambas modalidades muestran únicamente contactos con permiso de marketing activo al previsualizar destinatarios.

El CRM solo incluye contactos con permiso de marketing registrado desde la edición del contacto. Registra ahí la fuente del permiso; no marques consentimiento basándote únicamente en que el cliente haya escrito antes. Para lanzar, usa una plantilla de marketing aprobada, crea el borrador, revisa la audiencia y programa el envío. El worker envía como máximo una plantilla cada dos segundos entre las 9:00 y 19:00 (America/Guatemala), admite hasta 1,000 destinatarios por campaña y aplica un enfriamiento preventivo de siete días por contacto. Consulta el límite móvil de 24 horas del portafolio en Meta, reserva al menos 10% del cupo y cuenta conservadoramente los envíos salientes que conoce el CRM; si se agota, espera a que haya capacidad. Los rechazos de Meta por velocidad, calidad o plantilla pausan la campaña. La capacidad puede también consumirse con mensajes enviados desde otras herramientas; este control local no sustituye el límite que impone Meta.

El CRM atribuye una respuesta del cliente a la campaña más reciente que recibió durante los siete días anteriores y registra esa actividad dentro del historial de conversación. Cuando un administrador marca un pedido como **registrado**, se atribuye a la campaña si ocurrió después de una respuesta y dentro de los siete días siguientes; los pedidos en borrador no cuentan como compras. Las métricas muestran entregas confirmadas, respuestas, pedidos registrados e ingresos atribuidos. Configura en cada campaña un costo estimado por mensaje entregado para calcular el gasto y la relación ventas/costo. La tarifa real varía por categoría y mercado del destinatario y se cobra según entrega; el CRM no lee la factura real de Meta, así que este costo es una estimación que debes actualizar desde tu tarifa vigente.

En el historial, cada mensaje incluye `deliveryStatus`, con el último `status` y su fecha `occurredAt`. El campo es `null` para mensajes entrantes y salientes sin estado recibido. Los estados se ordenan por la fecha del evento de Meta, aunque los webhooks lleguen desordenados.

Las dos rutas responden con `items` y `nextCursor`. Para avanzar, envía el valor en `cursor` al mismo endpoint. Un cursor nulo indica que se alcanzó el final. `limit` admite de 1 a 100. El hilo se agrupa por cuenta, número comercial y BSUID. Los mensajes sin BSUID se agrupan con el teléfono disponible, por lo que un historial antiguo basado solo en teléfono puede aparecer separado.

```sh
curl -H "Authorization: Bearer $CONVERSATIONS_API_TOKEN" \
  'https://crm.dulcetentaciongt.com/conversations?limit=20'
```

## Envío de texto desde el CRM

Usa el mismo `CONVERSATIONS_API_TOKEN` de las consultas. Configura también `META_ACCESS_TOKEN` en el `.env` del servidor con un token autorizado para enviar desde el número comercial. Guarda el token de Meta únicamente en el servidor.

```sh
curl -X POST "https://crm.dulcetentaciongt.com/conversations/$CONVERSATION_ID/messages" \
  -H "Authorization: Bearer $CONVERSATIONS_API_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"text":"Hola, ¿en qué te podemos ayudar?"}'
```

La ruta acepta texto de hasta 4096 caracteres dentro de la ventana de atención de WhatsApp. Graph API v27.0 usa el BSUID cuando el hilo lo tiene y usa el teléfono para los hilos identificados solo por teléfono. Un `201` indica que Meta aceptó el mensaje y que se guardó con origen `CLOUD_API`. Los webhooks de estado indican la entrega. [Referencia de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages)

Si la API devuelve `status: "unknown"`, comprueba el resultado antes de volver a enviar el texto. Si devuelve `202` con `persisted: false`, Meta ya lo aceptó y la escritura del historial falló. El WAMID permite investigar el envío.

## Confirmación de lectura y escritura

Cuando el agente va a responder un mensaje de texto compatible, el worker marca el mensaje entrante como leído y envía el indicador «escribiendo…» antes de consultar OpenAI. Si Meta no confirma esa solicitud, el worker lo registra en el log y continúa con la respuesta. WhatsApp oculta el indicador al recibir el mensaje de respuesta o al vencer su tiempo de visualización.

Usa `POST /conversations/:id/read` con el mismo token Bearer. Envía el WAMID de un mensaje entrante del hilo. Agrega `"typing": true` cuando empieces a redactar para que WhatsApp muestre «escribiendo…» y confirme la lectura en la misma solicitud. Para enviar solo la confirmación de lectura, omite el campo. [Confirmaciones de lectura de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/mark-message-as-read) · [Indicador de escritura de Meta](https://www.postman.com/meta/whatsapp-business-platform/request/lhf0duq/send-typing-indicator-and-read-receipt)

```sh
curl -X POST "https://crm.dulcetentaciongt.com/conversations/$CONVERSATION_ID/read" \
  -H "Authorization: Bearer $CONVERSATIONS_API_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"wamid":"wamid.ID_DEL_MENSAJE_ENTRANTE","typing":true}'
```

Al confirmar Meta la operación, la API devuelve el WAMID, `status: "read"` y el valor de `typing`.

### Limpiar el contexto del agente

El agente usa los últimos 12 mensajes de texto guardados. Para que deje de tomar en cuenta respuestas equivocadas anteriores, puedes resetear el contexto de un hilo sin borrar el historial, cambiar el estado de pausa ni eliminar pedidos:

```sh
curl -X POST "https://crm.dulcetentaciongt.com/conversations/$CONVERSATION_ID/agent/context/reset" \
  -H "Authorization: Bearer $CONVERSATIONS_API_TOKEN"
```

El siguiente mensaje del cliente inicia contexto nuevo. Si el agente estaba pausado para que responda un operador, este reset no lo reactiva; usa `POST /conversations/:id/agent` para reanudarlo explícitamente.

## Worker del agente

El worker es otro proceso Node.js del mismo proyecto. Procesa hasta cinco conversaciones en paralelo por defecto y toma el siguiente mensaje de cada hilo cuando termina el anterior. Cuando `AGENT_QUEUE_ENABLED=true`, los mensajes entrantes nuevos crean un trabajo en MySQL dentro de la misma transacción. Los ecos manuales y los estados de entrega siguen su procesamiento habitual.

El worker queda inactivo mientras `AGENT_ENABLED=false`; los mensajes permanecen en cola y no se consumen. Para habilitar respuestas, configura `OPENAI_API_KEY`, `META_ACCESS_TOKEN` y `AGENT_ENABLED=true` en el `.env` del servidor. El modelo predeterminado es `gpt-6-luna` y se puede cambiar con `AGENT_MODEL`. Reinicia el worker después de cambiar esas variables.

Para probar con un solo contacto, abre **Ajustes → Modo de prueba**, activa el interruptor y guarda un número con código de país. El worker solo genera respuestas para ese número; los demás mensajes se guardan y sus trabajos se omiten. El cambio se aplica sin reiniciar procesos. Al desactivar el modo, todos los contactos vuelven a ser elegibles.

Si quieres que el agente comparta datos bancarios cuando el cliente elija transferencia, configura el nombre, número y titular de cada cuenta en `AGENT_PAYMENT_ACCOUNT_1_NAME`, `AGENT_PAYMENT_ACCOUNT_1_NUMBER`, `AGENT_PAYMENT_ACCOUNT_1_HOLDER` y las variables equivalentes con `_2` dentro del `.env` privado del VPS.

El agente obtiene sus instrucciones y conocimiento de la configuración publicada en MySQL. Edítalos en **Agente**; los cambios entran en vigor en el siguiente mensaje sin reiniciar el worker. La configuración inicial solo contiene una indicación para completar los datos del negocio desde el dashboard. El agente incluye los últimos 12 mensajes de texto del hilo; por ahora omite mensajes que no contienen texto legible. Usa el endpoint de reset para descartar respuestas anteriores del contexto sin borrarlas del historial.

El agente tiene una herramienta para enviar la imagen configurada en **Productos** cuando le preguntan por el catálogo, precios o tamaños. Registra el WAMID en el historial y evita repetir envíos proactivos durante 24 horas. Si el cliente la solicita expresamente, puede volver a enviarla. Los registros de ejecución evitan repetir un envío cuyo resultado quedó incierto.

El envío usa un mensaje `image` con un enlace HTTPS público. Meta confirma la aceptación con un WAMID; los webhooks de estado confirman después la entrega. [Referencia de mensajes de imagen](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/image-messages).

El agente ya puede guardar pedidos aceptados en MySQL con una referencia y precios calculados por el servidor. Los pedidos de más de Q300 quedan pendientes de anticipo y no se anuncian como agendados. Para pasteles que se solicitan dentro de cuatro horas, productos fuera del catálogo y casos que requieren revisión, el agente registra el contexto, avisa al cliente y pausa el hilo hasta que un operador lo reactive.

La migración `20261203030000_customer_orders` crea las tablas de pedidos, sus productos y las solicitudes de atención humana. El workflow aplica las migraciones antes de reiniciar los procesos. El catálogo, precios y categorías se mantienen en la configuración del agente; promociones, inventario, agenda y verificación de pagos todavía no tienen integración.

Las reglas operativas están en el código y la información comercial editable está en MySQL desde el dashboard. El agente debe preguntar o derivar a un operador cuando falte información; los controles de pausa y reserva evitan enviar respuestas automáticas después de que el operador tomó el hilo. Los reintentos usan espera exponencial y un trabajo fallido queda registrado en MySQL tras agotar sus intentos.

### Primera instalación en CloudPanel

1. Espera a que termine el deploy. El workflow aplica las migraciones que crean las tablas del worker.
2. En el mismo `.env`, configura `REDIS_URL=redis://127.0.0.1:6379` y, si lo necesitas, ajusta `AGENT_WORKER_CONCURRENCY`. Redis despierta al worker mediante `redis-cli`; si Redis no está disponible, el worker consulta MySQL cada segundo.
3. Después de subir el build, registra el worker desde la raíz del sitio con el usuario SSH del deploy.

```sh
pm2 start dist/worker.js --name customer-messaging-worker \
  --node-args="--env-file=$PWD/.env" --kill-timeout 70000
pm2 save
```

4. Una vez iniciado el worker, agrega `AGENT_QUEUE_ENABLED=true` al `.env` y ejecuta `pm2 restart customer-messaging-api`. Desde ese momento, la API encola los mensajes entrantes nuevos.
5. Para activar las respuestas de IA, define `OPENAI_API_KEY` y `AGENT_ENABLED=true` en el `.env`, reinicia el worker y completa **Agente → Conocimiento** desde el dashboard. También debe estar configurado `META_ACCESS_TOKEN`. Los trabajos recibidos antes de iniciar el agente se omiten, para evitar respuestas atrasadas al activarlo.
6. Mientras validas, activa **Ajustes → Modo de prueba** y configura el número permitido. Los demás mensajes se guardan, pero sus trabajos de agente se marcan omitidos.

Los próximos deploys reinician ambos procesos si el worker ya está registrado. Usa `pm2 logs customer-messaging-worker` para verificar la ejecución de trabajos nuevos.

### Envíos del agente

El workflow aplica `20261203003000_agent_reply_guard` y `20261203020000_agent_tool_executions` al desplegar. La segunda migración registra reservas y resultados de las herramientas del agente para evitar reenvíos inciertos.

Antes de llamar a Meta, el worker verifica que aún posee el trabajo y busca respuestas humanas más recientes en el mismo hilo. La comprobación cubre los ecos de WhatsApp Business y los envíos del CRM. Si encuentra una respuesta, guarda `SUPPRESSED`. Si el operador responde después de la reserva, o su webhook aún no se ha guardado, la llamada a Meta ya puede estar en curso.

`AgentReply` tiene una reserva por trabajo. Si el proceso pierde la conexión o se interrumpe después de reservar, un reintento del worker no vuelve a llamar a Meta. Revisa los estados `SENDING` y `UNKNOWN` para determinar qué pasó antes de reenviar manualmente. Cuando Meta acepta, se conserva su WAMID y el historial vincula el mensaje saliente con el trabajo del agente.

### Control manual de una conversación

Con `AGENT_QUEUE_ENABLED=true`, una respuesta manual guardada desde WhatsApp Business o desde el CRM pausa al agente únicamente en ese hilo. Durante la pausa, el historial sigue recibiendo mensajes y el CRM puede seguir enviando. El agente omite los trabajos pendientes de ese hilo. Volver a habilitarlo solo permite responder a mensajes recibidos después de reactivarlo.

Usa el mismo token Bearer en ambas rutas:

- `GET /conversations/:id/agent` consulta si el agente está `paused` o `enabled`, y devuelve `pausedAt` y `resumedAt`.
- `POST /conversations/:id/agent` devuelve el control al agente. Envía la solicitud sin cuerpo.
