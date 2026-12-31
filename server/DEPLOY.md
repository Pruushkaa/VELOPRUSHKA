# Запуск сервера аккаунтов VELOPRUSHKA (NAS + VPS)

Бэкенд работает на чистом Node.js 22 без внешних зависимостей и занимает ~30 МБ ОЗУ.

## 1. Запуск в контейнере на NAS

Скопируй папку `server/` в контейнер на NAS (например, `~/projects/veloprushka-api`):

```bash
scp -r ./server leva-nas:~/projects/veloprushka-api
```

Зайди в контейнер и запусти:

```bash
ssh leva-nas
cd ~/projects/veloprushka-api
cp .env.example .env
# При желании поменяй INVITE_CODE в .env
docker compose up -d --build
```

Проверка работы внутри контейнера:

```bash
curl http://127.0.0.1:3000/api/health
```

## 2. Проброс наружу через VPS (89.108.88.19)

Сервис слушает `127.0.0.1:3000` внутри контейнера на NAS.
Чтобы друзья могли подключаться с телефонов:

1. **Пробрось порт с NAS на VPS** (например, через reverse SSH-туннель или WireGuard, если он уже настроен):
   ```bash
   ssh -N -R 127.0.0.1:3010:127.0.0.1:3000 user@89.108.88.19
   ```
2. **Настрой Nginx или Caddy на VPS** с HTTPS (желательно с доменом, т.к. Android/PWA любят HTTPS):
   ```nginx
   location /api/ {
       proxy_pass http://127.0.0.1:3010/api/;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       client_max_body_size 20m;
   }
   ```
3. В приложении **VELOPRUSHKA** (Настройки → Аккаунт для друзей → Адрес сервера) укажи `https://твой-домен.ru` (или задай `VITE_API_URL=https://твой-домен.ru` при сборке APK).

## 3. Где хранятся данные

- `./data/users.json` — пользователи (пароли захэшированы `scrypt`)
- `./data/snapshots/<userId>.json` — резервные копии гаража и поездок
- `./data/.jwt_secret` — автоматически сгенерированный ключ подписи токенов
