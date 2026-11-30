# Plan para unificar las aplicaciones territoriales

## Propósito

Preparar la evolución de **FortulTer**, **la_mesa** y **territorio-saravena** hacia una plataforma con una interfaz común, configuración central desde un panel de administración y acceso al territorio que corresponda a cada cuenta.

Este documento es una guía de trabajo. **Las apps originales y sus datos siguen intactos.**

## Estado actual del admin

- El admin inicia sesión con Google y guarda configuración, asignaciones y auditoría en Firestore.
- El correo absoluto se valida como identidad Google verificada en las reglas incluidas. Cada administrador normal se asigna a una única app con un documento de membresía.
- Google Authentication debe activarse y las reglas de Firestore deben probarse y desplegarse. Aún no se han desplegado reglas ni integrado el lector de configuración en las otras apps.

## Punto de partida observado

| Carpeta | Base técnica observada | Capacidades visibles en el código |
|---|---|---|
| `la_mesa` | React 19 + Vite + TypeScript; Firebase; MapLibre | Será la base de la nueva carpeta y se conservarán todas sus opciones. Incluye mapa, búsqueda/navegación, paneles y almacenamiento/carga de recursos para uso sin conexión. |
| `FortulTer` | Next.js 14 + React 18; Firebase; MapLibre/Leaflet | Mapa, territorios, distritos, registro, análisis, contexto territorial y una página de ajustes aún vacía. Hay configuración territorial centralizada en `src/config/territory.config.js`. |
| `territorio-saravena` | Next.js 14 + React 18; Firebase; MapLibre/Leaflet | Mapa, barra lateral, progreso territorial, autenticación anónima, modo sin conexión/PWA y actualización de datos. |

Las tres carpetas son proyectos independientes y no comparten actualmente una interfaz ni una configuración central. La nueva app se creará en una carpeta separada con la base de `la_mesa`; las carpetas originales se conservan intactas. Se mantendrán todas las opciones de `la_mesa`, pero el módulo S13 objetivo será el flujo funcional de `territorio-saravena`, integrado en la nueva base.

## Resultado objetivo

Una aplicación que:

1. Mantiene un catálogo único de funciones y opciones.
2. Permite a administradores habilitar qué funciones y elementos de navegación aparecen, globalmente o por territorio.
3. Asocia cada cuenta con una app, uno o más territorios y un rol limitado a ese alcance.
4. Después del inicio de sesión carga la configuración y los datos de la app/territorio autorizado.
5. Conserva todas las opciones de `la_mesa`, con S13 de `territorio-saravena`, además de mapas, operación de campo y uso sin conexión.

## Cuenta y alcance administrativo

- **Administrador absoluto:** `danielalejandro80vj@gmail.com` es la única cuenta con este nivel por ahora. Puede ver todas las apps registradas, sus configuraciones, actividad del panel y uso de las opciones administrativas.
- **Administrador de app:** cada administrador normal queda vinculado a una sola app y solo puede configurar esa app y sus territorios autorizados.
- **Usuarios operativos:** reciben únicamente los permisos necesarios dentro de los territorios asignados.
- La cuenta absoluta debe tener una asignación de rol protegida del lado servidor (por ejemplo, custom claim de Firebase Authentication administrado por backend). La interfaz no debe otorgarse el rol basándose solo en que el usuario escriba ese correo.
- El panel registrará auditoría de cambios y actividad administrativa: quién hizo la acción, app/territorio, opción afectada, fecha y resultado. El administrador absoluto podrá consultar esos registros desde una vista global.
- Las reglas de Firestore deben aplicar este alcance en cada lectura y escritura. Ocultar una pantalla o una opción no concede ni revoca acceso a los datos.

## Arquitectura propuesta

```text
Aplicación web única
├── Inicio de sesión y resolución de cuenta
├── Consola global (solo administrador absoluto)
│   ├── Apps registradas
│   ├── Administradores y alcance por app
│   └── Auditoría y uso de opciones del admin
├── Shell e interfaz común
├── Catálogo de funciones
├── Contexto del territorio activo
├── Módulos de producto
│   ├── Mapa y búsqueda
│   ├── Territorios y progreso
│   ├── Registro / S13
│   ├── Rutas y navegación
│   ├── Análisis e informes
│   └── Operación sin conexión
├── Panel de administración por app
└── Servicios de datos y permisos
    ├── Firebase Authentication
    └── Firestore con reglas por rol y territorio
```

### Configuración que administra el panel

- **Territorios:** identificador estable, nombre, estado, límites y centro del mapa, tema/colores, fuentes de datos, opciones sin conexión y configuración propia.
- **Funciones:** clave estable, nombre, descripción, ruta o módulo asociado y condición de disponibilidad.
- **Visibilidad:** activar/desactivar función, navegación y opciones por plataforma o territorio; ordenar elementos del menú.
- **Cuentas:** usuario, estado, rol y territorios permitidos.
- **Roles:** permisos para consultar, editar, administrar usuarios y administrar configuración.

La visibilidad controla lo que se presenta en la interfaz. **No reemplaza los permisos de acceso:** Firestore debe comprobar en sus reglas que una cuenta puede leer o modificar los datos del territorio solicitado.

### Modelo lógico inicial

Esquema conceptual, pendiente de contrastar con los datos actuales antes de implementarlo:

```text
territories/{territoryId}
  name, status, map, theme, dataSources, featureOverrides

apps/{appId}
  name, status, territoryIds[], featureOverrides

features/{featureId}
  name, route, enabledByDefault, configurable

users/{uid}
  role, status, appIds[], territoryIds[], defaultTerritoryId

adminAudit/{eventId}
  actorUid, actorEmail, appId, territoryId, action, target, createdAt, result

territories/{territoryId}/... (datos propios del territorio)
```

Los identificadores existentes (`fortul_el_progreso` y los que se encuentren para Saravena y La Mesa), las colecciones actuales y los datos de campo deben preservarse o migrarse con equivalencias documentadas. No se debe asumir que las colecciones de las tres apps tienen el mismo formato.

## Fases de trabajo

### Fase 0 — Preparar la nueva base e inventariar

- Completar una matriz de capacidades por app: mapa, capas, búsqueda, territorios, bloques, puntos, S13, navegación, análisis, informes, usuarios, ajustes, PWA y modo sin conexión.
- Identificar propietarios y formatos de datos, colecciones y documentos de Firestore, reglas, índices y proyectos Firebase.
- Revisar cuentas y forma actual de autenticación. Distinguir cuentas reales de autenticación anónima.
- Crear una carpeta/repo independiente basado en `la_mesa/react_app`, sin modificar las carpetas originales.
- Mantener todas las opciones de la app de `la_mesa` y documentar cada una en la matriz de funciones.
- Comparar el flujo S13 de Saravena con el S13 existente en la base y definir qué lógica/pantallas deben sustituirse o integrarse.
- Inventariar esquemas y reglas Firebase y acordar cómo separar apps y territorios.

**Salida:** nueva base aislada, inventario, matriz de paridad, mapa de datos y decisiones de arquitectura.

### Fase 1 — Panel de administración y configuración

- Crear acceso administrativo protegido por rol.
- Implementar catálogo de funciones y configuración de visibilidad/orden por territorio.
- Crear la consola global exclusiva del administrador absoluto para listar todas las apps y consultar actividad/uso del admin.
- Limitar cada administrador normal a una sola app y registrar sus acciones administrativas.
- Implementar administración de territorios, usuarios y asignaciones.
- Aplicar la configuración en navegación y rutas, con estados claros para funciones desactivadas.
- Actualizar reglas de Firestore para validar rol y territorio en cada operación.

**Salida:** un administrador puede configurar qué módulos ve cada territorio y qué cuentas pueden entrar.

### Fase 2 — Interfaz unificada

- Conservar las opciones y la navegación de `la_mesa` como base de producto.
- Integrar el flujo S13 de `territorio-saravena` como módulo S13 de la nueva app.
- Crear componentes compartidos de mapa, paneles, navegación, búsqueda, estados de carga y errores.
- Llevar los módulos existentes al shell común de forma incremental, conservando sus flujos útiles.
- Hacer que la navegación lea el catálogo y la configuración del territorio.

**Salida:** las funciones integradas comparten estructura e identidad visual, sin duplicar pantallas entre territorios.

### Fase 3 — Acceso por cuenta y territorio

- Usar Firebase Authentication para identificar la cuenta.
- Resolver desde un registro confiable el rol, territorios permitidos y territorio predeterminado.
- Resolver también la app autorizada; los administradores ordinarios no pueden cambiar el `appId` para salir de su alcance.
- Cargar la configuración territorial y sus datos después de validar el acceso.
- Definir el comportamiento para una cuenta con varios territorios: selector o territorio predeterminado.
- Denegar o mostrar una salida clara cuando la cuenta esté deshabilitada, sin asignación o intente abrir un territorio no autorizado.

**Salida:** cada inicio de sesión conduce a la web/configuración del territorio permitido, sin confiar en un identificador enviado solo por el navegador.

### Fase 4 — Migración gradual y retiro de duplicados

- Mapear datos de origen a un esquema común y preparar respaldos antes de cualquier escritura o migración.
- Probar cada territorio en un entorno de prueba y comparar resultados con las apps actuales.
- Migrar por territorio, validar datos y mantener una estrategia de reversión.
- Publicar la app unificada y retirar las apps anteriores solo después de validar uso, permisos y operación sin conexión.

**Salida:** plataforma única con datos y accesos verificados para cada territorio.

## Orden recomendado para empezar

1. Completar la matriz de funciones y el mapa de datos (Fase 0).
2. Diseñar el catálogo de módulos y el modelo de cuenta/territorio.
3. Acordar roles y reglas de acceso antes de construir el panel.
4. Implementar una primera versión del panel con territorios y visibilidad de módulos.
5. Integrar una ruta de extremo a extremo: iniciar sesión → resolver cuenta → abrir territorio autorizado → mostrar solo sus módulos habilitados.
6. Repetir el flujo con los otros territorios antes de migrar datos reales.

## Criterios de aceptación

- Un administrador puede activar, desactivar y ordenar módulos por territorio.
- Solo `danielalejandro80vj@gmail.com` recibe el rol de administrador absoluto inicialmente.
- El administrador absoluto puede consultar todas las apps y la auditoría de cambios/uso del admin.
- Un administrador ordinario solo ve y configura la app que tiene asignada.
- Una función desactivada no aparece en el menú y su acceso directo queda protegido según rol/configuración.
- Una cuenta solo consulta o modifica territorios asignados; la regla también se aplica en Firestore.
- Una cuenta con un solo territorio entra directamente al territorio asignado.
- Una cuenta con varios territorios recibe el selector o territorio predeterminado acordado.
- La configuración de un territorio no altera el tema, las funciones ni los datos de otro.
- Los datos actuales tienen un mapeo y respaldo antes de cualquier migración.
- La experiencia esencial de campo y el uso sin conexión se validan por separado antes de retirar las apps existentes.

## Decisiones pendientes para la Fase 0

- Confirmar las funciones definitivas de cada aplicación y cuáles se conservarán.
- Validar en el nuevo proyecto que todas las opciones de `la_mesa` se conservaron y listar excepciones si las hubiera.
- Determinar qué pantallas, reglas de negocio y exportaciones del S13 de Saravena se deben integrar.
- Determinar si la cuenta puede pertenecer a varios territorios.
- Definir quién administra cuentas y territorios, y qué roles operativos existirán.
- Definir qué métricas de uso verá el administrador absoluto y el periodo de retención de la auditoría.
- Acordar qué configuración es global y cuál puede variar por territorio.
- Auditar reglas y esquemas de Firebase de cada proyecto antes de consolidarlos.
