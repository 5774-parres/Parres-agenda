# Parres Agenda

Aplicación para gestionar citas de Parres Centro Parasanitario. Los datos se guardan localmente y pueden sincronizarse entre dispositivos autenticados con Supabase.

## Configurar la sincronización

1. En Supabase, elige una región de la UE y ejecuta `supabase/schema.sql` desde el **SQL Editor** del proyecto.
2. En **Settings → API**, copia la URL del proyecto y la clave pública `anon`/`publishable`. No uses ni compartas `service_role` o la contraseña de la base de datos.
3. Abre **Ajustes y datos** en la aplicación, pega la clave pública y guarda la configuración. La URL del proyecto ya está preconfigurada.
4. Crea una cuenta desde la aplicación y confirma el correo si Supabase lo solicita. Inicia sesión con esa misma cuenta en ambos móviles.

Cada cuenta solo puede leer y modificar su propia agenda gracias a las políticas RLS del esquema. Para evitar mezclar datos, el primer inicio de sesión vincula el almacenamiento local del dispositivo a esa cuenta; usa la misma cuenta en ambos móviles. Los cambios se guardan localmente y se sincronizan al guardar, al volver a abrir la app y periódicamente mientras está visible. Si no hay conexión, los datos permanecen localmente y la app muestra el error de sincronización.

## Descargar para Android

Cada ejecución de **Build Android APK** en la pestaña **Actions** genera el artefacto `Parres-Agenda-APK`, disponible durante 30 días.

Para publicar una descarga permanente, crea y sube una etiqueta `v*` (por ejemplo, `v1.0.0`). La acción construirá el APK y lo adjuntará a una nueva versión en **Releases**. La descarga de GitHub se instala manualmente y Android puede pedir permiso para instalar aplicaciones de esa fuente.

El APK generado inicialmente es una compilación de depuración: sirve para probar e instalar directamente, pero no es la versión firmada para Google Play. Para publicar en Play Store o distribuir actualizaciones sin desinstalar la versión anterior, hace falta configurar una clave de firma de publicación.

## Aviso de privacidad

La aplicación se puede descargar públicamente. No introduzcas información clínica. La sincronización guarda nombres, teléfonos, citas, consentimientos y observaciones administrativas en el proyecto Supabase configurado; revisa la normativa de protección de datos aplicable y limita el acceso a las personas autorizadas. Mantén activadas las políticas RLS y no expongas credenciales secretas en la aplicación.
