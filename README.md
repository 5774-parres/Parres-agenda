# Parres Agenda

Aplicación local para gestionar citas de Parres Centro Parasanitario. Los datos se guardan en el almacenamiento local del dispositivo y no se sincronizan entre dispositivos.

## Descargar para Android

Cada ejecución de **Build Android APK** en la pestaña **Actions** genera el artefacto `Parres-Agenda-APK`, disponible durante 30 días.

Para publicar una descarga permanente, crea y sube una etiqueta `v*` (por ejemplo, `v1.0.0`). La acción construirá el APK y lo adjuntará a una nueva versión en **Releases**. La descarga de GitHub se instala manualmente y Android puede pedir permiso para instalar aplicaciones de esa fuente.

El APK generado inicialmente es una compilación de depuración: sirve para probar e instalar directamente, pero no es la versión firmada para Google Play. Para publicar en Play Store o distribuir actualizaciones sin desinstalar la versión anterior, hace falta configurar una clave de firma de publicación.

## Aviso de privacidad

La aplicación se puede descargar públicamente, pero cada instalación conserva sus datos solo en ese dispositivo. No es un sistema multiusuario, no sincroniza datos y no debe usarse para almacenar información clínica sensible.
