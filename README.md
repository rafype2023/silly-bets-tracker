# Silly Bets Tracker

Pequeña app móvil (web) para llevar apuestas con créditos entre amigos.

## Stack
- Node.js + Express
- MongoDB + Mongoose
- JWT en cookie httpOnly
- Frontend en HTML + Tailwind + JS vanilla (mobile-first)

## Variables de entorno
Copia `.env.example` a `.env` y completa:
```
MONGODB_URI=...
JWT_SECRET=una_cadena_larga_y_aleatoria
PORT=8080
ORIGIN=http://localhost:8080   # o tu dominio
INITIAL_CREDITS=100
ADMIN_USER=admin
ADMIN_PASS=admin123
```

## Desarrollo local
```
npm install
npm run seed:admin     # crea admin (usa ADMIN_USER/ADMIN_PASS)
npm run dev
```
Abre http://localhost:8080

## Endpoints principales
- `POST /auth/login` { username, password }
- `POST /auth/logout`
- `GET  /me`
- `POST /admin/create-user` (admin)
- `POST /bets` { title, description?, outcomes: [{label}...] }
- `GET  /bets`
- `POST /bets/:id/wagers` { amount, outcomeKey }
- `POST /bets/:id/settle` { winningOutcomeKey } (admin)
- `GET  /users/:id/ledger`

## Modelo de liquidación (parimutuo)
- Se reparte el *pool* total entre quienes apostaron al outcome ganador en proporción a su apuesta.
- Si no hay ganadores, se reembolsa a todos.

## Deploy en Render.com
1. Crea un nuevo **Web Service** desde tu repo.
2. Runtime: Node 18+.
3. Build command: `npm install`
4. Start command: `npm start`
5. Env Vars: `MONGODB_URI`, `JWT_SECRET`, `ORIGIN` (tu dominio), `INITIAL_CREDITS`, `ADMIN_USER`, `ADMIN_PASS`.
6. Ejecuta una vez el script de *seed* desde Render (Shell o Job): `npm run seed:admin`.

## Notas
- El registro público está deshabilitado: el admin crea usuarios.
- Todas las operaciones de créditos quedan en `Txn` (libro mayor).
- Este repo es un **starter**. Ajusta estilos, permisos y reglas según tu grupo.
