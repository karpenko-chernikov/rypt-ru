"""Тесты уведомлений о заявках с «Доски» (сеть подменена)."""

import io
import json
import urllib.error
from unittest import mock

from django.test import SimpleTestCase, override_settings
from django.utils import timezone

from home.models import TrainingBoardCard
from home.notifications import (
    build_training_board_message,
    notify_training_board_card,
)

TELEGRAM_LIMIT = 4096


def _units(text):
    """Длина в единицах UTF-16 — так её считает Telegram."""
    return len(text.encode("utf-16-le")) // 2


def _card(**overrides):
    fields = {
        "pk": 16,
        "team_name": "Команда",
        "dates": "ноябрь",
        "city": "Саратов",
        "tasks": "№6",
        "comments": "ищем соперников",
        "contact": "Иван, +79990000000",
        "created_at": timezone.now(),
    }
    return TrainingBoardCard(**{**fields, **overrides})


class BuildMessageTests(SimpleTestCase):
    def test_short_fields_are_not_changed(self):
        message = build_training_board_message(_card())
        self.assertIn("Комментарии: ищем соперников\n", message)
        self.assertNotIn("обрезано", message)

    def test_long_comment_fits_limit_and_keeps_contact(self):
        message = build_training_board_message(_card(comments="реклама " * 2000))
        self.assertLessEqual(_units(message), TELEGRAM_LIMIT)
        self.assertIn("обрезано", message)
        self.assertIn("Контакты: Иван, +79990000000", message)

    def test_worst_case_emoji_fits_limit(self):
        message = build_training_board_message(
            _card(
                team_name="🚀" * 200,
                dates="🚀" * 200,
                city="🚀" * 200,
                tasks="a" + "🚀" * 5000,
                comments="🚀" * 5000,
                contact="🚀" * 5000,
            )
        )
        self.assertLessEqual(_units(message), TELEGRAM_LIMIT)


@override_settings(TG_READER_URL="https://reader.test", TG_READER_TOKEN="token")
class NotifyTests(SimpleTestCase):
    def _notify_with_http_error(self, code, body):
        error = urllib.error.HTTPError(
            "https://reader.test/api/notify",
            code,
            "error",
            {},
            io.BytesIO(json.dumps(body).encode()),
        )
        with (
            mock.patch("home.notifications.urllib.request.urlopen", side_effect=error),
            self.assertLogs("home.training_board", "WARNING") as logs,
        ):
            self.assertFalse(notify_training_board_card(_card()))
        return "\n".join(logs.output)

    def test_reader_reason_is_logged(self):
        output = self._notify_with_http_error(
            503, {"detail": "Admin chat not configured"}
        )
        self.assertIn("HTTP 503 Admin chat not configured", output)

    def test_validation_error_does_not_leak_contacts_to_log(self):
        output = self._notify_with_http_error(
            422,
            {"detail": [{"msg": "String too long", "input": "Иван, +79990000000"}]},
        )
        self.assertIn("HTTP 422 String too long", output)
        self.assertNotIn("+79990000000", output)

    def test_connection_refused_is_handled(self):
        error = urllib.error.URLError(ConnectionRefusedError(111, "refused"))
        with (
            mock.patch("home.notifications.urllib.request.urlopen", side_effect=error),
            self.assertLogs("home.training_board", "WARNING"),
        ):
            self.assertFalse(notify_training_board_card(_card()))
