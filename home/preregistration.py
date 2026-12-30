"""Предрегистрация команд: Google Sheet → субъекты РФ для карты на главной."""

from __future__ import annotations

import csv
import http.client
import io
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone
from functools import lru_cache, partial

from django.conf import settings
from django.core.cache import cache

from home.regions import REGIONS

# gviz/tq отдаёт CSV прямо с docs.google.com.
# Обычный /export уводит на googleusercontent.com, до которого с VPS в РФ часто
# нет маршрута (Errno 101 / timeout).
SHEET_CSV_URL = getattr(
    settings,
    "PREREG_SHEET_CSV_URL",
    "https://docs.google.com/spreadsheets/d/1rLsFf61zXNmqtmtCvOZV4cWJ6JRFrJkad6qhONyJePM/gviz/tq?tqx=out:csv&gid=305060563",
)
CACHE_KEY = "preregistration:payload:v1"
LAST_OK_KEY = "preregistration:last_ok:v1"
CACHE_TTL = getattr(settings, "PREREG_CACHE_TTL", 45)
LAST_OK_TTL = getattr(settings, "PREREG_LAST_OK_TTL", 60 * 60 * 24)

# Города / районы / короткие формы → код субъекта (без ONLINE).
CITY_ALIASES = {
    "москва": "RU-MOW",
    "г москва": "RU-MOW",
    "город москва": "RU-MOW",
    "мск": "RU-MOW",
    "санкт-петербург": "RU-SPE",
    "санкт петербург": "RU-SPE",
    "спб": "RU-SPE",
    "питер": "RU-SPE",
    "ленинград": "RU-SPE",
    "новосибирск": "RU-NVS",
    "г новосибирск": "RU-NVS",
    "искитим": "RU-NVS",
    "искитимский район": "RU-NVS",
    "бердск": "RU-NVS",
    "воронеж": "RU-VOR",
    "г воронеж": "RU-VOR",
    "южноуральск": "RU-CHE",
    "г южноуральск": "RU-CHE",
    "челябинск": "RU-CHE",
    "магнитогорск": "RU-CHE",
    "березовский": "RU-SVE",
    "г березовский": "RU-SVE",
    "верхняя пышма": "RU-SVE",
    "город верхняя пышма": "RU-SVE",
    "алапаевск": "RU-SVE",
    "г алапаевск": "RU-SVE",
    "екатеринбург": "RU-SVE",
    "екб": "RU-SVE",
    "нижний тагил": "RU-SVE",
    "казань": "RU-TA",
    "уфа": "RU-BA",
    "нижний новгород": "RU-NIZ",
    "самара": "RU-SAM",
    "ростов-на-дону": "RU-ROS",
    "ростов на дону": "RU-ROS",
    "краснодар": "RU-KDA",
    "красноярск": "RU-KYA",
    "пермь": "RU-PER",
    "воронежская обл": "RU-VOR",
    "тюмень": "RU-TYU",
    "омск": "RU-OMS",
    "томск": "RU-TOM",
    "иркутск": "RU-IRK",
    "владивосток": "RU-PRI",
    "хабаровск": "RU-KHA",
    "ярославль": "RU-YAR",
    "тула": "RU-TUL",
    "калуга": "RU-KLU",
    "рязань": "RU-RYA",
    "тверь": "RU-TVE",
    "смоленск": "RU-SMO",
    "курск": "RU-KRS",
    "белгород": "RU-BEL",
    "липецк": "RU-LIP",
    "тамбов": "RU-TAM",
    "пенза": "RU-PNZ",
    "саратов": "RU-SAR",
    "ульяновск": "RU-ULY",
    "киров": "RU-KIR",
    "ижевск": "RU-UD",
    "чебоксары": "RU-CU",
    "йошкар-ола": "RU-ME",
    "саранск": "RU-MO",
    "оренбург": "RU-ORE",
    "курган": "RU-KGN",
    "барнаул": "RU-ALT",
    "кемерово": "RU-KEM",
    "новокузнецк": "RU-KEM",
    "владимир": "RU-VLA",
    "иваново": "RU-IVA",
    "кострома": "RU-KOS",
    "вологда": "RU-VLG",
    "архангельск": "RU-ARK",
    "мурманск": "RU-MUR",
    "псков": "RU-PSK",
    "великий новгород": "RU-NGR",
    "калининград": "RU-KGD",
    "севастополь": "RU-SEV",
    "симферополь": "RU-CR",
    "ставрополь": "RU-STA",
    "сочи": "RU-KDA",
    "новороссийск": "RU-KDA",
}


def _norm(text: str) -> str:
    text = (text or "").casefold()
    text = text.replace("ё", "е")
    text = re.sub(r"[«»\"'.,;:!?()\[\]{}]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\bг\b", "г", text)
    text = re.sub(r"\bгор\b", "город", text)
    return text


@lru_cache(maxsize=1)
def _region_name_index() -> list[tuple[str, str]]:
    """Длинные имена субъектов → код, отсортированы от длинных к коротким."""
    items: list[tuple[str, str]] = []
    for code, name in REGIONS.items():
        if code == "ONLINE":
            continue
        n = _norm(name)
        items.append((n, code))
        # Короткие варианты: «Свердловская область» → «свердловская»
        short = re.sub(
            r"\s+(область|край|республика|автономн(ая|ый)\s+округ.*|—.*)$",
            "",
            n,
        )
        short = re.sub(r"^республика\s+", "", short)
        short = re.sub(r"\s*\(.*\)$", "", short).strip()
        if short and short != n:
            items.append((short, code))
        # «Челябинской области» / родительный
        if short.endswith("ая"):
            items.append((short[:-2] + "ой", code))
            items.append((short[:-2] + "ой области", code))
        if short.endswith("ий"):
            items.append((short[:-2] + "ого", code))
            items.append((short[:-2] + "ого края", code))
        if "челябинск" in short:
            items.append(("челябинской области", code))
        if "свердловск" in short:
            items.append(("свердловской области", code))
        if "воронежск" in short:
            items.append(("воронежской области", code))
        if "новосибирск" in short:
            items.append(("новосибирской области", code))
        if "московск" in short and code == "RU-MOS":
            items.append(("московской области", code))
    # Москва / СПб уже в CITY_ALIASES; не путать «московская» с Москвой.
    items.sort(key=lambda x: len(x[0]), reverse=True)
    return items


def resolve_region(location: str) -> str | None:
    """Свободный текст локации → ISO-код субъекта или None."""
    raw = _norm(location)
    if not raw or raw in {"рф", "россия", "russia"}:
        return None

    # Точное совпадение алиаса.
    if raw in CITY_ALIASES:
        return CITY_ALIASES[raw]

    # Содержит имя субъекта (длинные первыми).
    for needle, code in _region_name_index():
        if len(needle) < 4:
            continue
        if needle in raw:
            # «Московская область» не должна ловиться как «Москва»
            if code == "RU-MOW" and "московск" in raw:
                continue
            return code

    # Город из словаря как подстрока (длинные первыми).
    for alias, code in sorted(CITY_ALIASES.items(), key=lambda x: len(x[0]), reverse=True):
        if len(alias) < 4:
            continue
        if alias in raw:
            return code

    return None


class _IPv4HTTPSHandler(urllib.request.HTTPSHandler):
    """HTTPS только по IPv4, без подмены socket.getaddrinfo: она общая для всех
    потоков процесса, и параллельные запросы могли оставить её навсегда.

    С исходящим адресом 0.0.0.0 сокет IPv6 не создаётся, и соединение идёт
    по следующему, IPv4-адресу хоста.
    """

    def https_open(self, req):
        connection = partial(http.client.HTTPSConnection, source_address=("0.0.0.0", 0))
        return self.do_open(connection, req)


def _fetch_csv() -> str:
    """Тянем CSV. На VPS в РФ часто ломается IPv6 до Google — форсим IPv4."""
    req = urllib.request.Request(
        SHEET_CSV_URL,
        headers={"User-Agent": "rypt-ru-prereg/1.0"},
    )
    with urllib.request.build_opener(_IPv4HTTPSHandler).open(req, timeout=20) as resp:
        return resp.read().decode("utf-8-sig")


def _parse_rows(csv_text: str) -> list[dict]:
    reader = csv.reader(io.StringIO(csv_text))
    rows = list(reader)
    if not rows:
        return []
    # Пропускаем заголовок
    out: list[dict] = []
    for row in rows[1:]:
        if len(row) < 7:
            continue
        team = (row[4] or "").strip()
        school = (row[5] or "").strip()
        location = (row[6] or "").strip()
        if not team and not school:
            continue
        out.append(
            {
                "team": team or "Без названия",
                "school": school,
                "location": location,
            }
        )
    return out


def _aggregate(rows: list[dict]) -> tuple[list[dict], list[dict], int]:
    buckets: dict[str, list[dict]] = {}
    unresolved: list[dict] = []
    for row in rows:
        code = resolve_region(row["location"])
        entry = {"name": row["team"], "school": row["school"]}
        if code:
            buckets.setdefault(code, []).append(entry)
        else:
            unresolved.append({**entry, "location": row["location"]})
    regions = [
        {
            "code": code,
            "name": REGIONS.get(code, code),
            "count": len(teams),
            "teams": teams,
        }
        for code, teams in buckets.items()
    ]
    regions.sort(key=lambda r: (-r["count"], r["name"]))
    max_count = max((r["count"] for r in regions), default=0)
    return regions, unresolved, max_count


def build_payload(force: bool = False) -> dict:
    if not force:
        cached = cache.get(CACHE_KEY)
        if cached is not None:
            return cached

    try:
        csv_text = _fetch_csv()
        rows = _parse_rows(csv_text)
        regions, unresolved, max_count = _aggregate(rows)
        payload = {
            "ok": True,
            "error": None,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "total_teams": len(rows),
            "max_count": max_count,
            "regions": regions,
            "unresolved": unresolved,
        }
        cache.set(CACHE_KEY, payload, CACHE_TTL)
        cache.set(LAST_OK_KEY, payload, LAST_OK_TTL)
        return payload
    except (urllib.error.URLError, TimeoutError, OSError, UnicodeError) as exc:
        error = str(exc)
        last_ok = cache.get(LAST_OK_KEY)
        if last_ok:
            # Не затираем удачный снимок пустым ответом при сбое сети.
            stale = dict(last_ok)
            stale["ok"] = False
            stale["error"] = error
            cache.set(CACHE_KEY, stale, CACHE_TTL)
            return stale
        empty = {
            "ok": False,
            "error": error,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "total_teams": 0,
            "max_count": 0,
            "regions": [],
            "unresolved": [],
        }
        cache.set(CACHE_KEY, empty, CACHE_TTL)
        return empty
