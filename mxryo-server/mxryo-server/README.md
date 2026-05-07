# Mxryo License Server

Backend de licencias para la extensión Mxryo Clarity.

---

## Instalación

```bash
npm install
npm start
```

La primera vez que arranque verás en la consola tu **Admin Token** — guárdalo, es la contraseña para crear y gestionar keys.

---

## Deploy (Railway — gratis y fácil)

1. Crea cuenta en https://railway.app
2. "New Project" → "Deploy from GitHub repo" (sube esta carpeta)
3. Railway te da una URL tipo `https://mxryo-server.up.railway.app`
4. Pon esa URL en `mxryo-license.js` en la constante `MXRYO_VALIDATE_URL`

---

## Rutas de la API

### Crear una key (tú)
```
POST /admin/create
Authorization: Bearer <TU_ADMIN_TOKEN>
Content-Type: application/json

{ "plan": "7days" }
```

Planes disponibles: `1day`, `3days`, `7days`, `1month`, `lifetime`

Respuesta:
```json
{
  "ok": true,
  "key": "MXRYO-AB12-CD34-EF56-GH78",
  "plan": "7days",
  "expires_at": 1749000000,
  "expires_date": "15 de junio de 2025"
}
```

---

### Ver todas las keys (tú)
```
GET /admin/list
Authorization: Bearer <TU_ADMIN_TOKEN>
```

---

### Revocar una key (banear)
```
POST /admin/revoke
Authorization: Bearer <TU_ADMIN_TOKEN>

{ "key": "MXRYO-AB12-CD34-EF56-GH78" }
```

---

### Reactivar una key
```
POST /admin/activate
Authorization: Bearer <TU_ADMIN_TOKEN>

{ "key": "MXRYO-AB12-CD34-EF56-GH78" }
```

---

### Extender una key existente
```
POST /admin/extend
Authorization: Bearer <TU_ADMIN_TOKEN>

{ "key": "MXRYO-AB12-CD34-EF56-GH78", "plan": "1month" }
```

---

### Validar una key (la llama la extensión automáticamente)
```
POST /v1/license/validate

{ "key": "MXRYO-AB12-CD34-EF56-GH78" }
```

---

## Flujo completo

1. Alguien te compra una key (Gumroad, Discord, lo que uses)
2. Tú llamas a `POST /admin/create` con el plan elegido
3. Le mandas la key al comprador
4. La extensión la valida automáticamente contra tu servidor
5. Si quieres cancelarla → `POST /admin/revoke`
