# Territorios

Nueva aplicación territorial basada en `la_mesa/react_app` (React, TypeScript, Vite, Firebase y MapLibre).

## Alcance acordado

- Conservar todas las opciones y flujos actuales de la app de La Mesa.
- Integrar la funcionalidad S13 de `territorio-saravena` en esta base.
- Incorporar administración por app/territorio, una consola exclusiva de administrador absoluto y cuentas de administrador limitadas a una app.
- La cuenta absoluta inicial será `danielalejandro80vj@gmail.com`.

Esta base conserva el S13 original de La Mesa. La funcionalidad S13 de Saravena todavía debe integrarse.

## Administrador

Abre `http://localhost:5173/admin` con el servidor de desarrollo iniciado. Usa el nombre `localhost`; `127.0.0.1` no está autorizado en Firebase. El admin usa inicio de sesión con Google y guarda apps, opciones, asignaciones y auditoría en Firestore. Antes de entrar, activa Google en Firebase Authentication y revisa/despliega las reglas incluidas; sigue [la guía de configuración](docs/ADMIN_SETUP.md). Las reglas deben probarse antes de aplicarlas al proyecto compartido de La Mesa.

## Desarrollo

```sh
npm install
npm run dev
```

Consulta [el plan de unificación](docs/PLAN_UNIFICACION_MULTITERRITORIO.md) para arquitectura, permisos, fases y criterios de aceptación.
