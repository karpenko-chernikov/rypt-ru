# RYPT

Сайт Российского турнира юных физиков (Django + Wagtail).

## Живой сайт

| | URL |
|--|-----|
| Сайт (черновик для коллег) | https://rosypt.ru |
| Кабинет редакторов | https://rypt.folomin.com/dlya-redaktorov/vhod/ |

Боевой `rypt.ru` — после согласия Ивана. Этот репозиторий — **код**; контент и пользователи живут на сервере, не в Git. Админка Wagtail (`/redaktura/`) на сайте **недоступна** — всё редактирование через кабинет.

## Стек

- Python 3.12, Django 5.2, Wagtail 6.4
- SQLite (достаточно для текущего объёма)
- Статика: `rypt/static/` → `collectstatic` в `/static/`
- Кабинет редакторов: приложение `editor` (`/dlya-redaktorov/`)
- Публичные страницы: приложение `home`

## Локальная разработка

Если нужно крутить код у себя на машине (после `runserver` Django слушает localhost):

```bash
git clone https://github.com/karpenko-chernikov/rypt-ru.git
cd rypt-ru
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # при необходимости
# Локально обязательно dev-настройки: по умолчанию manage.py выбирает production,
# который без DJANGO_SECRET_KEY/ALLOWED_HOSTS упадёт (fail-closed).
export DJANGO_SETTINGS_MODULE=rypt.settings.dev
python manage.py migrate
python manage.py seed_site
python manage.py create_editor_invite --base-url http://127.0.0.1:8000
python manage.py runserver
```

Тогда локально: http://127.0.0.1:8000 и http://127.0.0.1:8000/dlya-redaktorov/vhod/  
Это **не** продакшен и не staging — только копия на вашем компьютере.

Первый локальный редактор — по ссылке из `create_editor_invite`. Либо:

```bash
python manage.py createsuperuser
```

## Структура проекта

| Путь | Назначение |
|------|------------|
| `home/` | Модели страниц (сезоны, новости, карта России), шаблоны, команды заполнения |
| `editor/` | Кабинет: сезоны, журнал, приглашения, регионы России |
| `rypt/` | Настройки Django, URL, статика (CSS/JS/карта) |
| `deploy/` | systemd, nginx, скрипты выкладки на VPS |
| `home/management/commands/fill_season_YYYY.py` | Заполнение сезона из архивных данных |
| `home/management/commands/fill_russia_regions.py` | Реальные региональные турниры на карте |

## Кабинет редактора

- URL: `/dlya-redaktorov/` (в меню сайта **нет** ссылки)
- Вход: `/dlya-redaktorov/vhod/`
- Новые редакторы — только по **одноразовому** приглашению:

```bash
python manage.py create_editor_invite --note "Имя" --days 7
```

Группа `Editors` даёт доступ в кабинет **без** `is_staff`.  
На живом сайте `/redaktura/` и `/django-admin/` **нет** (не монтируются в production).

### Что править в кабинете

- сезоны (текущий / прошедшие), мета, задания, сканы, результаты, IYPT, фото, материалы
- карта «Турниры в России» (`/dlya-redaktorov/rossiya/`)
- журнал правок, приглашения коллег

## Публичные разделы

Меню: Новости, Сезоны, Правила, Турниры в России, Полезные материалы, Партнёры, Контакты.

**Турниры в России** — SVG-карта субъектов (`rypt/static/maps/`), клик фиксирует карточку региона, наведение подсвечивает.

**Доска заявок** — объявление перед публикацией проверяет LLM (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` в `/etc/rypt.env`, см. `home/moderation.py`):

- спам не публикуется, но сохраняется со статусом «Отклонено»; второе отклонение с того же IP закрывает публикацию с него навсегда;
- если модель не уверена, недоступна или не настроена, объявление публикуется, а в админке остаётся пометка;
- ошибку исправляют в `/redaktura/`: сменить статус объявления на «Опубликовано» и удалить запись в «Блокировках IP». Пока отклонённые объявления остаются в базе, следующее отклонение снова заблокирует этот IP.

## Заполнение контента сезонов

После `seed_site` / `import_seasons` можно прогнать нужный год:

```bash
python manage.py fill_season_2008
python manage.py fill_season_2025
# …
python manage.py fill_russia_regions
```

Команды идемпотентны по смыслу сезона: перезаписывают таблицы/поля этого года.

## Деплой (staging)

Сервер: checkout исходников в `/srv/rypt/source`, env в `/etc/rypt.env` (не в git),
сервис `rypt.service`, nginx из `deploy/nginx-rypt.conf`.

Схема прав (закрывает путь эскалации «runtime подменил код при выкладке»):

| Каталог | Владелец / режим | Назначение |
|---|---|---|
| `/srv/rypt/releases/<ts>/` | `rypt-deploy:rypt` 0750 | код + `.venv` + static конкретного релиза (runtime: r-x) |
| `/srv/rypt/current` | symlink | текущий релиз |
| `/srv/rypt/previous` | symlink | предыдущий релиз (для отката) |
| `/srv/rypt/source` | `rypt-deploy:rypt` | checkout исходников |
| `/var/lib/rypt/db` | `rypt:rypt` | SQLite |
| `/var/lib/rypt/media` | `rypt:www-data` | загрузки (nginx читает) |
| `/var/lib/rypt/tmp`, `/var/lib/rypt/pycache` | `rypt:rypt` | временные файлы |

Выкладка:

```bash
# 1) на dev-машине: положить свежие исходники в checkout на сервере
rsync -av --delete --exclude-from=deploy/rsync-exclude.txt ./ user@host:/srv/rypt/source/

# 2) на сервере:
sudo deploy/bootstrap.sh            # build как rypt-deploy, миграции как rypt
```

Откат:

```bash
sudo deploy/rollback.sh
```

Переезд со старой раскладки (`/var/www/rypt`): первый запуск `bootstrap.sh`
сам переносит `db.sqlite3*`, `media/` и `_scan_preview` в новые каталоги, после
чего старый путь становится root-owned и не используется. Если `sync_telegram`
был заведён в cron/systemd-timer по старому пути — обновите команду:

```bash
setpriv --reuid=rypt --regid=rypt --init-groups -- bash -c '
  set -a; . /etc/rypt.env; set +a
  export DJANGO_SETTINGS_MODULE=rypt.settings.production
  export PYTHONDONTWRITEBYTECODE=1 PYTHONPYCACHEPREFIX=/var/lib/rypt/pycache TMPDIR=/var/lib/rypt/tmp
  exec "$@"' _ /srv/rypt/current/.venv/bin/python /srv/rypt/current/manage.py sync_telegram
```

Переменные окружения — см. `.env.example` (в production — `/etc/rypt.env`).
Секреты (`DJANGO_SECRET_KEY`, пароли) **никогда** не коммитить.
Каталоги данных задаются через `DATABASE_PATH`, `MEDIA_ROOT`, `STATIC_ROOT`.

Production-запуск **fail-closed**: без `DJANGO_SECRET_KEY` и явного непустого
`ALLOWED_HOSTS` (без `*`) сервис не стартует. На прокси Nginx `Host` и
`X-Forwarded-Host` приводятся к каноническому `rosypt.ru`, неизвестные
хосты отбрасываются (`return 444`).

Чтобы открыть Wagtail-админку `/redaktura/` на staging (вне `DEBUG`), добавьте
в `/etc/rypt.env` строку `ENABLE_WAGTAIL_ADMIN=1` и перезапустите сервис:
`systemctl restart rypt`. Django-админка `/django-admin/` остаётся недоступной.
На боевом сайте этот флаг не ставится.

## Аналитика (Umami)

Трекинг подключается через self-hosted Umami. Переменные окружения на стороне сайта:

- `UMAMI_SCRIPT_URL` — URL скрипта, например `https://analytics.example.com/script.js`;
- `UMAMI_WEBSITE_ID` — ID сайта из админки Umami;
- `UMAMI_DOMAINS` — необязательно, ограничивает трекинг перечисленными доменами.

Пустые значения выключают трекинг. Скрипт подключается только на публичных страницах
([`rypt/templates/base.html`](rypt/templates/base.html)), кабинет редактора не трекается.

Серверная часть — каталог [`umami/`](umami/) (Docker Compose: Umami + PostgreSQL).
Запускается как на том же VPS, что и сайт, так и на отдельном (зарубежном) сервере;
подробности в [`umami/README.md`](umami/README.md).

Краткий план:

1. Развернуть `umami/` (docker compose + nginx + certbot) — см. [`umami/README.md`](umami/README.md).
2. Войти в админку Umami (по умолчанию `admin` / `umami`), сменить пароль, создать сайт и скопировать его Website ID.
3. В `/etc/rypt.env` добавить `UMAMI_SCRIPT_URL=...` и `UMAMI_WEBSITE_ID=...`, при необходимости `UMAMI_DOMAINS=...`.
4. Перезапустить сервис: `systemctl restart rypt`.

## Полезные материалы

Раздел `materials` — дерево страниц Wagtail: `MaterialsIndexPage` (индекс) → `MaterialGroupPage` (группа-заголовок) → `MaterialPage` (материал). Карточки на индексе ведут на страницы материалов. Правится локально через админку Wagtail `/redaktura/` (доступна только при `DEBUG=True`); на живом сайте этого раздела в кабинете нет.

## Лицензии сторонних ассетов

- Карта России: `rypt/static/maps/` — MIT (ArmGono/ru-svg-map)

## Зеркало Telegram-канала

Сервер сайта находится в России, где Telegram заблокирован. Поэтому чтение
канала вынесено в отдельный лёгкий сервис `reader/` (FastAPI + Telethon,
Docker), который работает на зарубежном сервере и отдаёт посты через защищённый
HTTP API с bearer-токеном. Сайт тянет оттуда командой:

```bash
python manage.py sync_telegram
```

Команда сравнивает посты с уже созданными `NewsPage` (по `telegram_message_id`),
создаёт недостающие, скачивает фото/видео в медиа и публикует. Запускать её по
расписанию (cron / systemd timer) каждые 5–10 минут.

Переменные окружения на стороне сайта: `TG_READER_URL`, `TG_READER_TOKEN`,
`TG_CHANNEL` (см. `.env.example`). Подробности reader-сервиса и его переменных —
в [`reader/README.md`](reader/README.md).
