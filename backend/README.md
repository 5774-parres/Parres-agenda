# Backend de Parres Agenda

El backend guarda únicamente los datos necesarios para programar recordatorios: identificador de cita, fecha y hora, teléfono, nombre de saludo, consentimiento y preferencias de recordatorio. No recibe el nombre completo, servicio ni notas administrativas.

## Despliegue en Render

1. Crea un Blueprint de Render desde este repositorio y acepta los recursos descritos en `render.yaml`. El servicio web y PostgreSQL son recursos de pago.
2. Define `ADMIN_USERNAME` y `ADMIN_PASSWORD` como secretos del servicio. Usa una contraseña exclusiva y larga.
3. Antes de activar envíos, configura los secretos `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_LANGUAGE_CODE` y `WHATSAPP_GRAPH_API_VERSION` con los datos de Meta.
4. La plantilla aprobada debe ser del tipo adecuado para mensajes iniciados por el negocio y tener exactamente tres variables de cuerpo, en este orden: nombre de saludo, fecha y hora. Meta puede exigir una plantilla y consentimiento válidos para cada envío.
5. En la aplicación Android, abre **Ajustes y datos**, introduce la URL HTTPS del servicio Render, el usuario y la contraseña de administrador, y pulsa **Conectar y sincronizar**. La contraseña no se guarda en el dispositivo y la sesión caduca a las 12 horas.

El programador revisa la cola cada minuto, envía como máximo diez mensajes por ciclo y reintenta hasta tres veces si Meta devuelve un error. No se programan recordatorios si falta teléfono, consentimiento o fecha de consentimiento. La cancelación de una cita anula los envíos pendientes.

## Desarrollo local

Requiere Node.js 22+ y PostgreSQL. Instala dependencias con `npm ci` dentro de `backend/` y configura las variables requeridas `DATABASE_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` y `JWT_SECRET` (mínimo 32 caracteres). Inicia con `npm start`; ejecuta las pruebas con `npm test`.

Para permitir conexiones desde una interfaz web local, establece `ALLOWED_ORIGINS` con orígenes separados por comas. El backend permite por defecto los orígenes locales de Capacitor.
