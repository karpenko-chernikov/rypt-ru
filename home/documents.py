"""Контент раздела «Документы» (статические файлы + состав ВОК)."""

REGULATION_PDF = "docs/reglament-rypt.pdf"
CHARTER_PDF = "docs/ustav-obschestvennogo-dvizhenia.pdf"

PROTOCOLS_DESCRIPTION = (
    "Протоколы, используемые для проведения физических боёв. "
    "Версии для печати формата А4"
)

PROTOCOLS = [
    {
        "title": "Индивидуальный протокол жюри",
        "pdf": "docs/protokoly/vserostyuf-protokol-zhuri.pdf",
        "docx": "docs/protokoly/vserostyuf-protokol-zhuri.docx",
        "image": "docs/protokoly/vserostyuf-protokol-zhuri.jpg",
    },
    {
        "title": "Протокол физбоя",
        "pdf": "docs/protokoly/vserostyuf-protokol-fizboya.pdf",
        "docx": "docs/protokoly/vserostyuf-protokol-fizboya.docx",
        "image": "docs/protokoly/vserostyuf-protokol-fizboya.jpg",
    },
    {
        "title": "Протокол предпочтений (5 бой)",
        "pdf": "docs/protokoly/vserostyuf-protokol-predpochteniy-5-boy.pdf",
        "docx": "docs/protokoly/vserostyuf-protokol-predpochteniy-5-boy.docx",
        "image": "docs/protokoly/vserostyuf-protokol-predpochteniy-5-boy.jpg",
    },
    {
        "title": "Протокол предпочтений (финал)",
        "pdf": "docs/protokoly/vserostyuf-protokol-predpochteniy-final.pdf",
        "docx": "docs/protokoly/vserostyuf-protokol-predpochteniy-final.docx",
        "image": "docs/protokoly/vserostyuf-protokol-predpochteniy-final.jpg",
    },
]

VOK = {
    "title": "Действующий ВОК",
    "full_title": "Всероссийский организационный комитет",
    "note": (
        "Выбран общественным движением 01.04.2026 в Новосибирске, сроком на 2 года."
    ),
    "roles": [
        {
            "role": "Президент",
            "names": ["Карпенко-Черников Никита Евгеньевич"],
        },
        {
            "role": "Глава методической комиссии",
            "names": ["Зинкевич Александр Алексеевич"],
        },
        {
            "role": "Секретарь",
            "names": ["Голомолзин Артем Владимирович"],
        },
        {
            "role": "Члены ВОК",
            "names": [
                "Скворцов Андрей Сергеевич",
            ],
        },
    ],
}
