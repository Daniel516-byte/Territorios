# Preparar el admin conectado a Firebase

## Qué hace esta versión

- Inicia sesión mediante Google y exige una cuenta con correo verificado.
- Reconoce `danielalejandro80vj@gmail.com` como administrador absoluto.
- Carga el catálogo inicial de apps en `adminApps` la primera vez que entra el administrador absoluto.
- Guarda opciones, asignaciones y auditoría en Firestore.
- Limita a cada cuenta administradora a una sola app mediante `adminDirectory/{correo}`.
- Permite que un administrador de app cambie sus módulos, pero no que invite otras cuentas ni vea las demás apps.

## Requisitos antes de usarlo

1. En Firebase Authentication del proyecto `territorios-mesa`, activar el proveedor Google y registrar los dominios donde se servirá la app.
2. Revisar `firestore.rules` y probarlo en Firebase Emulator Suite o en un proyecto de prueba. Mantiene sin cambios la regla existente de `/congregacion/{docId}` y agrega reglas para `adminApps`, `adminDirectory` y `adminAudit`.
3. Tras validar las reglas, desplegarlas a `territorios-mesa`. Este paso afecta el proyecto compartido de La Mesa.
4. Iniciar sesión con `danielalejandro80vj@gmail.com` y confirmar que la cuenta Google tenga el correo verificado. Esa primera entrada crea el catálogo inicial de apps.

Para la vista local, abrir `http://localhost:5173/admin`. `localhost` ya aparece como dominio autorizado en la configuración actual; `127.0.0.1` no aparece y Firebase rechaza el popup desde esa dirección.

La configuración local selecciona `territorios-mesa`, que ya usa La Mesa. No se han desplegado reglas ni escrito datos a Firestore desde esta tarea. FortulTer y Territorio Saravena usan otros proyectos Firebase; un solo panel aún no configura sus bases hasta que integremos en cada app el lector de `adminApps` o conectemos una API administrativa segura.

## Asignar otro administrador

1. El administrador absoluto agrega su correo verificado y elige una app.
2. La asignación se guarda en el documento `adminDirectory/{correo}`.
3. El administrador invitado entra con Google usando ese mismo correo.
4. Para retirar el acceso, se marca el documento como `disabled`; la auditoría permanece.

No se usa el valor que escribe el usuario para conceder privilegios absolutos. La comprobación se repite en las reglas de Firestore.
