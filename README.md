# Parres Agenda

Aplicación para gestionar citas de Parres Centro Parasanitario. Sin conectar el backend, los datos se guardan en el almacenamiento local del dispositivo y no se sincronizan entre dispositivos.

## Contactos y recordatorios de WhatsApp

En Android, **Elegir contacto del móvil** abre el selector del sistema y copia únicamente el nombre y el teléfono elegidos. El permiso de solo lectura se solicita al usar esta función; no se importa la agenda completa ni se solicita permiso para modificar contactos.

Los recordatorios automáticos se preparan en `backend/` y requieren desplegar `render.yaml`, conectar la aplicación desde **Ajustes y datos** y configurar las credenciales de WhatsApp Business Platform y una plantilla de mensaje aprobada por Meta. El backend envía solo a personas con consentimiento registrado y no recibe nombres completos, notas ni información del servicio. Sin estas configuraciones, no se envía ningún mensaje; el envío manual existente sigue disponible.

Consulta [`backend/README.md`](backend/README.md) para desplegar y configurar el backend. Las claves de Meta solo deben guardarse como secretos del backend, nunca en la aplicación.

## Descargar para Android

Cada ejecución de **Build Android APK** en la pestaña **Actions** genera el artefacto `Parres-Agenda-APK`, disponible durante 30 días.

Para publicar una descarga permanente, crea y sube una etiqueta `v*` (por ejemplo, `v1.0.0`). La acción construirá el APK y lo adjuntará a una nueva versión en **Releases**. La descarga de GitHub se instala manualmente y Android puede pedir permiso para instalar aplicaciones de esa fuente.

El APK generado inicialmente es una compilación de depuración: sirve para probar e instalar directamente, pero no es la versión firmada para Google Play. Para publicar en Play Store o distribuir actualizaciones sin desinstalar la versión anterior, hace falta configurar una clave de firma de publicación.

## Aviso de privacidad

La aplicación se puede descargar públicamente, pero cada instalación conserva sus datos solo en ese dispositivo. No es un sistema multiusuario, no sincroniza datos y no debe usarse para almacenar información clínica sensible.
