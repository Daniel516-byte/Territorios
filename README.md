# Territorios

Nueva aplicación territorial basada en `la_mesa/react_app` (React, TypeScript, Vite, Firebase y MapLibre).

## Alcance acordado

- Conservar todas las opciones y flujos actuales de la app de La Mesa.
- Integrar la funcionalidad S13 de `territorio-saravena` en esta base.
- Incorporar administración por app/territorio, una consola exclusiva de administrador absoluto y cuentas de administrador limitadas a una app.
- La cuenta absoluta inicial será `danielalejandro80vj@gmail.com`.

Esta base conserva el S13 original de La Mesa. La funcionalidad S13 de Saravena todavía debe integrarse.

## Administrador

Abre `http://localhost:5173/admin` con el servidor de desarrollo iniciado para ver la consola global, administrar opciones por app, asignar administradores y consultar la actividad. Esta primera versión es una vista previa: sus datos se guardan localmente en el navegador, todavía no se conecta a Firebase Authentication/Firestore ni aplica permisos reales.

## Desarrollo

```sh
npm install
npm run dev
```

Consulta [el plan de unificación](docs/PLAN_UNIFICACION_MULTITERRITORIO.md) para arquitectura, permisos, fases y criterios de aceptación.
