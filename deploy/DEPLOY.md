# Развёртывание на Ubuntu 22.04 + nginx

Nginx отдаёт статику (HTML/CSS/JS). Небольшой Python-сервис обрабатывает API
сохранения в `schedule.json`.

## Что установить

```bash
sudo apt update
sudo apt install -y python3 nginx
```

Дополнительных пакетов (pip, Node.js, PHP) не нужно — используется только
стандартный Python 3.

Для HTTPS (рекомендуется):

```bash
sudo apt install -y certbot python3-certbot-nginx
```

## 1. Загрузить файлы на сервер

Скопируйте в `/var/www/camp-schedule/`:

```
index.html
schedule-widget.css
schedule-widget.js
schedule.json
server.py
```

Пример с вашего компьютера:

```bash
scp index.html schedule-widget.css schedule-widget.js schedule.json server.py \
    user@your-server:/tmp/camp-schedule/

ssh user@your-server
sudo mkdir -p /var/www/camp-schedule
sudo mv /tmp/camp-schedule/* /var/www/camp-schedule/
```

## 2. Пользователь и права

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin camp-schedule

sudo chown -R www-data:camp-schedule /var/www/camp-schedule
sudo chmod 775 /var/www/camp-schedule
sudo chmod 664 /var/www/camp-schedule/schedule.json
sudo chmod 755 /var/www/camp-schedule/server.py
```

`www-data` (nginx) читает файлы, сервис `camp-schedule` пишет в `schedule.json`.

## 3. Systemd-сервис API

```bash
sudo cp deploy/camp-schedule-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now camp-schedule-api
sudo systemctl status camp-schedule-api
```

Проверка API:

```bash
curl http://127.0.0.1:8765/api/schedule
```

## 4. Nginx

```bash
sudo cp deploy/nginx-camp-schedule.conf /etc/nginx/sites-available/camp-schedule
sudo ln -s /etc/nginx/sites-available/camp-schedule /etc/nginx/sites-enabled/
```

Отредактируйте `server_name` в конфиге (ваш домен или IP).

```bash
sudo nginx -t
sudo systemctl reload nginx
```

## 5. HTTPS (опционально)

```bash
sudo certbot --nginx -d schedule.example.com
```

## 6. Защита админки

Рекомендуется вынести админку на отдельный URL и закрыть basic auth.
В конфиге nginx раскомментируйте блок `location = /admin.html`.

Создайте пароль:

```bash
sudo apt install -y apache2-utils
sudo htpasswd -c /etc/nginx/.htpasswd-camp-schedule admin
```

## Структура на сервере

```
/var/www/camp-schedule/
  index.html          — просмотр (встраивается на сайт)
  admin.html          — админка (создайте копию index.html с mode: 'admin')
  schedule-widget.css
  schedule-widget.js
  schedule.json       ← все изменения сохраняются сюда
  server.py           ← только API, слушает 127.0.0.1:8765
```

## Встраивание на основной сайт

На странице основного сайта:

```html
<link rel="stylesheet" href="https://ваш-домен.ru/schedule/schedule-widget.css">
<script src="https://ваш-домен.ru/schedule/schedule-widget.js"></script>
<div id="camp-schedule"></div>
<script>
  CampSchedule.init('#camp-schedule', {
    mode: 'view',
    days: 4,
    dataUrl: 'https://ваш-домен.ru/schedule/api/schedule'
  });
</script>
```

Если виджет и API на одном домене, достаточно `dataUrl: '/schedule/api/schedule'`.

## Обновление расписания вручную

Можно редактировать `/var/www/camp-schedule/schedule.json` напрямую —
изменения появятся после перезагрузки страницы.

## Устранение неполадок

| Проблема | Решение |
|----------|---------|
| «Ошибка загрузки» | `sudo systemctl status camp-schedule-api` |
| «Ошибка сохранения» | Права на `schedule.json` (шаг 2) |
| 502 Bad Gateway | API не запущен или неверный `proxy_pass` |
| Старые данные | Очистите кэш браузера, проверьте `schedule.json` |
| Стартовая страница nginx | См. раздел «Jino VPS» ниже |

## Jino VPS (доступ по IP:порт, проброс 49161→80)

Если открывается «Welcome to nginx», активен **дефолтный сайт**, а не расписание.

### Причина

В конфиге было `server_name schedule.example.com` — запросы на IP/домен Jino
не попадали в ваш сайт, nginx отдавал `/var/www/html/index.nginx-debian.html`.

### Исправление (на сервере по SSH)

```bash
# 1. Убедитесь, что файлы на месте
ls -la /var/www/camp-schedule/

# 2. Поставьте конфиг с default_server
sudo cp /path/to/project/deploy/nginx-jino.conf /etc/nginx/sites-available/camp-schedule

# 3. Отключите дефолтный сайт nginx
sudo rm -f /etc/nginx/sites-enabled/default

# 4. Включите сайт расписания
sudo ln -sf /etc/nginx/sites-available/camp-schedule /etc/nginx/sites-enabled/

# 5. Проверка и перезагрузка
sudo nginx -t
sudo systemctl reload nginx
```

### Проверка

```bash
curl -I http://127.0.0.1/
curl http://127.0.0.1/api/schedule
```

В браузере: `http://32d5b33b00cb.vps.myjino.ru:49161/`

### API-сервис тоже должен работать

```bash
sudo systemctl status camp-schedule-api
curl http://127.0.0.1:8765/api/schedule
```

Если API не запущен — расписание загрузится с ошибкой или пустым fallback.

### Если файлы лежат не в /var/www/camp-schedule

На Jino иногда используют домашнюю папку. Тогда в конфиге замените `root`:

```nginx
root /home/ВАШ_ПОЛЬЗОВАТЕЛЬ/camp-schedule;
```

И в `camp-schedule-api.service` — пути `WorkingDirectory` и `SCHEDULE_DATA_FILE`.
