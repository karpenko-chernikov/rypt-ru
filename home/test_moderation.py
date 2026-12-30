"""Тесты модерации «Доски заявок» (сеть подменена)."""

import io
import json
import re
import threading
import time
from unittest import mock

from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings

from home import moderation
from home.models import TrainingBoardBan, TrainingBoardCard, TrainingBoardPage
from home.moderation import OK, SPAM, UNAVAILABLE, UNSURE, Verdict

LLM = {
    "LLM_BASE_URL": "https://llm.test/v1/",
    "LLM_API_KEY": "key",
    "LLM_MODEL": "model",
    "LLM_TIMEOUT": 5,
}
AD = {
    "team_name": "Образцовые ребята",
    "dates": "начало ноября",
    "city": "Саратов",
    "tasks": "№6",
    "comments": "",
    "contact": "Иван, +7 (999) 888-77-66, ivan@example.com, t.me/ivan",
}
# Публичные адреса: внутренние и документационные не блокируются.
IP = "8.8.8.8"
OTHER_IP = "9.9.9.9"


def _completion(content):
    body = {"choices": [{"message": {"content": content}}]}
    return io.BytesIO(json.dumps(body).encode())


@override_settings(**LLM)
class ModerateTests(SimpleTestCase):
    def _moderate(self, content):
        with mock.patch(
            "home.moderation.urllib.request.urlopen", return_value=_completion(content)
        ) as urlopen:
            self.verdict = moderation.moderate(AD)
        self.request = urlopen.call_args.args[0]
        return self.verdict

    def test_verdicts(self):
        for status in (OK, SPAM, UNSURE):
            verdict = self._moderate(json.dumps({"verdict": status, "reason": "почему"}))
            self.assertEqual(verdict, Verdict(status, "почему"))

    def test_json_after_reasoning_and_in_code_block(self):
        content = '<think>{"verdict": "ok"}?</think>\n```json\n{"verdict": "spam"}\n```'
        self.assertEqual(self._moderate(content).status, SPAM)

    def test_request_format_and_masked_contacts(self):
        self._moderate('{"verdict": "ok"}')
        self.assertEqual(self.request.full_url, "https://llm.test/v1/chat/completions")
        self.assertEqual(self.request.get_header("Authorization"), "Bearer key")
        sent = json.loads(self.request.data)["messages"][1]["content"]
        self.assertEqual(
            json.loads(sent)["contact"], "Иван, [телефон], [email], t.me/ivan"
        )

    def test_dates_and_task_numbers_are_not_masked(self):
        for text in ("01.11.2026 - 05.11.2026", "№1, 2, 3, 4, 5, 6, 7", "10-15 ноября"):
            self.assertEqual(moderation.mask_contacts(text), text)

    def test_unusable_answer_is_not_a_rejection(self):
        for content in ("spam", "", None, '{"verdict": "ban"}', "[1]"):
            with self.assertLogs("home.training_board", "WARNING"):
                self.assertEqual(self._moderate(content).status, UNAVAILABLE)

    def test_network_error_is_not_a_rejection(self):
        with (
            mock.patch("home.moderation.urllib.request.urlopen", side_effect=OSError),
            self.assertLogs("home.training_board", "WARNING"),
        ):
            self.assertEqual(moderation.moderate(AD).status, UNAVAILABLE)

    @override_settings(LLM_TIMEOUT=0.2)
    def test_total_time_is_limited(self):
        release = threading.Event()
        started = time.monotonic()
        with (
            mock.patch(
                "home.moderation.urllib.request.urlopen",
                side_effect=lambda *a, **k: release.wait(5),
            ),
            self.assertLogs("home.training_board", "WARNING"),
        ):
            verdict = moderation.moderate(AD)
            elapsed = time.monotonic() - started
            release.set()
        self.assertEqual(verdict.status, UNAVAILABLE)
        self.assertLess(elapsed, 2)

    @override_settings(LLM_API_KEY="")
    def test_not_configured(self):
        with self.assertLogs("home.training_board", "WARNING"):
            self.assertEqual(moderation.moderate(AD).status, UNAVAILABLE)


# Быстрый хэшер: пароль объявления здесь не проверяется.
@override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.MD5PasswordHasher"])
class BoardTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.url = TrainingBoardPage.objects.first().get_url()

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        patcher = mock.patch("home.notifications.notify_training_board_card")
        self.notify = patcher.start()
        self.addCleanup(patcher.stop)

    def post(self, verdict=SPAM, ip=IP, **overrides):
        page = self.client.get(self.url, REMOTE_ADDR=ip).content.decode()
        question = re.search(r"Сколько будет (\d+) \+ (\d+)", page)
        answer = sum(map(int, question.groups())) if question else 0
        data = {"action": "create", "password": "secret", "captcha_answer": answer}
        with (
            mock.patch(
                "home.moderation.moderate", return_value=Verdict(verdict, "причина")
            ) as self.moderate,
            self.captureOnCommitCallbacks(execute=True),
        ):
            return self.client.post(
                self.url, {**data, **AD, **overrides}, REMOTE_ADDR=ip
            )

    def page(self, ip=IP, query=""):
        return self.client.get(self.url + query, REMOTE_ADDR=ip).content.decode()

    def test_only_spam_is_held_back(self):
        for n, verdict in enumerate((OK, UNSURE, UNAVAILABLE)):
            response = self.post(verdict, team_name=f"Команда {n}")
            self.assertRedirects(response, f"{self.url}?created=1")
            self.assertIn(f"Команда {n}", self.page())
        self.assertEqual(self.notify.call_count, 3)
        self.assertEqual(TrainingBoardCard.objects.filter(status="published").count(), 3)

    def test_first_rejection_hides_ad_and_allows_another_try(self):
        response = self.post()
        self.assertRedirects(response, f"{self.url}?rejected=1")
        card = TrainingBoardCard.objects.get()
        self.assertEqual((card.status, card.ip), ("rejected", IP))
        self.assertEqual(card.moderation_note, "Похоже на спам: причина")
        self.notify.assert_not_called()

        page = self.page(query="?rejected=1")
        self.assertNotIn(AD["team_name"], page)
        self.assertIn("/contacts/", page)
        self.assertIn('name="team_name"', page)
        self.assertFalse(TrainingBoardBan.objects.exists())

    def test_second_rejection_bans_ip_forever(self):
        self.post()
        with self.assertLogs("home.training_board", "WARNING"):
            self.post(team_name="Другая реклама")
        self.assertEqual(TrainingBoardBan.objects.get().ip, IP)

        page = self.page()
        self.assertIn("Публикация объявлений с вашего адреса закрыта", page)
        self.assertIn("/contacts/", page)
        self.assertNotIn('name="team_name"', page)

        cache.clear()  # бан хранится в базе, а не в кэше
        self.post(OK, team_name="Третья попытка")
        self.moderate.assert_not_called()
        self.assertEqual(TrainingBoardCard.objects.count(), 2)

        self.assertRedirects(self.post(OK, ip=OTHER_IP), f"{self.url}?created=1")

    def test_repeated_click_is_not_a_second_rejection(self):
        self.post()
        response = self.post()
        self.assertRedirects(response, f"{self.url}?rejected=1")
        self.moderate.assert_not_called()
        self.assertEqual(TrainingBoardCard.objects.count(), 1)
        self.assertFalse(TrainingBoardBan.objects.exists())

    def test_overturned_rejection_does_not_count(self):
        self.post()
        TrainingBoardCard.objects.update(status="published")
        self.assertIn(AD["team_name"], self.page())
        self.post(team_name="Реклама")
        self.assertFalse(TrainingBoardBan.objects.exists())

    def test_internal_address_is_never_banned(self):
        for name in ("Реклама 1", "Реклама 2", "Реклама 3"):
            with self.assertLogs("home.training_board", "WARNING"):
                self.post(ip="127.0.0.1", team_name=name)
        self.assertFalse(TrainingBoardBan.objects.exists())

    def test_honeypot_is_a_text_field_and_blocks_without_moderation(self):
        page = self.page()
        field = re.search(r'<input[^>]*name="website"[^>]*>', page).group()
        self.assertIn('type="text"', field)
        self.assertEqual(page.count('name="website"'), 1)

        response = self.post(website="https://spam.example")
        self.assertContains(response, "Похоже, вы робот.")
        self.moderate.assert_not_called()
        self.assertFalse(TrainingBoardCard.objects.exists())

    def test_wrong_captcha_keeps_question_so_it_can_be_corrected(self):
        response = self.post(OK, captcha_answer="999")
        self.moderate.assert_not_called()
        shown = re.search(
            r"Сколько будет (\d+) \+ (\d+)", response.content.decode()
        ).groups()
        self.assertEqual(
            self.client.session["training_board_captcha_answer"],
            str(sum(map(int, shown))),
        )
